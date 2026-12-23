import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { isPublicAddress } from "../worker/reader/address";
import { safeFetch, type SafeFetchOptions } from "../worker/reader/safe-fetch";

const text = (body: Uint8Array) => new TextDecoder().decode(body);
const LIMIT = 100_000;
const mustNotFetch = async () => {
  throw new Error("a refused link was fetched");
};
const options = (extra: Partial<SafeFetchOptions> = {}): SafeFetchOptions => ({
  maxBytes: () => LIMIT,
  fetch: mustNotFetch,
  ...extra,
});

describe("isPublicAddress", () => {
  it.each([
    "0.0.0.0", "10.1.2.3", "100.64.0.1", "127.0.0.1", "169.254.169.254", "172.16.0.1", "172.31.255.255",
    "192.168.1.1", "198.18.0.1", "224.0.0.1", "255.255.255.255",
    "::", "::1", "fe80::1", "fc00::1", "fd12:3456::1", "ff02::1", "::ffff:127.0.0.1", "::ffff:10.0.0.1",
    "::7f00:1", "64:ff9b::a00:1", "2002:a00:1::", "2001:0:1::", "2001:db8::1", "not an address",
  ])("refuses %s", (address) => expect(isPublicAddress(address)).toBe(false));

  it.each(["8.8.8.8", "172.32.0.1", "93.184.216.34", "2606:4700::1111", "2a00:1450:4009::200e"])("allows %s", (address) =>
    expect(isPublicAddress(address)).toBe(true),
  );
});

describe("safeFetch refuses private links", () => {
  it.each([
    "http://127.0.0.1/", "http://10.0.0.1/", "http://192.168.0.1/", "http://169.254.169.254/latest/meta-data/",
    "http://2130706433/", "http://0x7f.1/", "http://017700000001/",
    "http://[::1]/", "http://[fe80::1]/", "http://[fd00::1]/", "http://[::ffff:127.0.0.1]/",
  ])("%s", async (link) => {
    await expect(safeFetch(link, options())).rejects.toMatchObject({ code: "private-address" });
  });

  it("a public name that resolves to a private address, over IPv4 or IPv6", async () => {
    for (const address of ["10.0.0.5", "::1"]) {
      const resolve = async () => [address];
      await expect(safeFetch("https://innocent.example/", options({ resolve }))).rejects.toMatchObject({
        code: "private-address",
      });
    }
  });

  it("a name where only one of several addresses is private", async () => {
    const resolve = async () => ["93.184.216.34", "192.168.0.10"];
    await expect(safeFetch("https://mixed.example/", options({ resolve }))).rejects.toMatchObject({ code: "private-address" });
  });

  it.each(["ftp://example.com/", "file:///etc/passwd", "gopher://example.com/"])("a non-http scheme: %s", async (link) => {
    await expect(safeFetch(link, options())).rejects.toMatchObject({ code: "bad-link" });
  });
});

describe("safeFetch against a real server", () => {
  let server: Server;
  let origin: string;
  const base = "http://public.example";

  // "public.example" has a public address as far as the checks can tell; the last step goes to the test server.
  const local = (extra: Partial<SafeFetchOptions> = {}) =>
    options({
      resolve: async (host) => [host === "public.example" ? "93.184.216.34" : "10.9.9.9"],
      fetch: (url, init) => {
        if (url.hostname !== "public.example") throw new Error("a refused link was fetched");
        return fetch(new URL(url.pathname, origin), init);
      },
      ...extra,
    });

  beforeAll(async () => {
    server = createServer((req, res) => {
      const redirects: Record<string, string> = {
        "/to-private": "http://10.0.0.1/secret",
        "/to-private-v6": "http://[fd00::1]/secret",
        "/to-private-name": "http://internal.example/secret",
        "/to-file": "file:///etc/passwd",
        "/loop": "/loop",
        "/once": "/ok",
      };
      const target = redirects[req.url ?? ""];
      if (target) return void res.writeHead(302, { location: target }).end();
      if (req.url === "/ok") return void res.writeHead(200, { "content-type": "text/html" }).end("hello");
      if (req.url === "/declared-big") {
        return void res.writeHead(200, { "content-length": String(LIMIT + 1) }).end(Buffer.alloc(LIMIT + 1));
      }
      if (req.url === "/streamed-big") {
        res.writeHead(200);
        const timer = setInterval(() => res.write(Buffer.alloc(20_000)), 1);
        return void res.on("close", () => clearInterval(timer));
      }
      if (req.url === "/bomb") {
        return void res.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync(Buffer.alloc(LIMIT * 50)));
      }
      if (req.url === "/gzip") return void res.writeHead(200, { "content-encoding": "gzip" }).end(gzipSync("zipped"));
      // "/slow" never answers.
    });
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server.closeAllConnections();
    server.close();
  });

  it("returns the body, following a safe redirect", async () => {
    const response = await safeFetch(`${base}/once`, local());
    expect(response).toMatchObject({ status: 200, contentType: "text/html" });
    expect(response.url.pathname).toBe("/ok");
    expect(text(response.body)).toBe("hello");
    expect(text((await safeFetch(`${base}/gzip`, local())).body)).toBe("zipped");
  });

  it.each(["/to-private", "/to-private-v6", "/to-private-name"])("refuses a redirect to a private address: %s", async (path) => {
    await expect(safeFetch(base + path, local())).rejects.toMatchObject({ code: "private-address" });
  });

  it("refuses a redirect to a non-http scheme, and an endless redirect", async () => {
    await expect(safeFetch(`${base}/to-file`, local())).rejects.toMatchObject({ code: "bad-link" });
    await expect(safeFetch(`${base}/loop`, local())).rejects.toMatchObject({ code: "unreachable" });
  });

  it.each(["/declared-big", "/streamed-big", "/bomb"])("stops an oversized response: %s", async (path) => {
    await expect(safeFetch(base + path, local())).rejects.toMatchObject({ code: "too-large" });
  });

  it("gives up on a site that never answers", async () => {
    await expect(safeFetch(`${base}/slow`, local({ timeoutMs: 200 }))).rejects.toMatchObject({ code: "timeout" });
  });

  it("can keep the beginning of an oversized body", async () => {
    const response = await safeFetch(`${base}/streamed-big`, local({ keepPartial: () => true }));
    expect(response.partial).toBe(true);
    expect(response.body.length).toBeLessThanOrEqual(LIMIT);
  });

  it("does not download a body it was told to leave", async () => {
    const response = await safeFetch(`${base}/streamed-big`, local({ maxBytes: () => 0 }));
    expect(response.body).toHaveLength(0);
  });
});
