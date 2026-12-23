import { generateKeyPairSync, sign } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isOwner } from "../worker/access";

const owner = generateKeyPairSync("rsa", { modulusLength: 2048 });
const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 });
const now = Date.UTC(2026, 0, 1);
const settings = {
  OWNER_EMAIL: "Owner@Example.com",
  ACCESS_TEAM_DOMAIN: "https://team.cloudflareaccess.com/",
  ACCESS_AUD: "app-tag",
};
const goodClaims = {
  iss: "https://team.cloudflareaccess.com",
  aud: ["app-tag"],
  exp: now / 1000 + 60,
  email: "owner@example.com",
};

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
function pass(claims: object = {}, head: object = {}, key = owner.privateKey) {
  const signed = `${encode({ alg: "RS256", kid: "k1", ...head })}.${encode({ ...goodClaims, ...claims })}`;
  return `${signed}.${sign("sha256", Buffer.from(signed), key).toString("base64url")}`;
}
const request = (token?: string) =>
  new Request("https://synth.example/owner/login", token ? { headers: { "cf-access-jwt-assertion": token } } : {});

describe("isOwner", () => {
  beforeEach(() => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal("fetch", async (url: string) => {
      expect(url).toBe("https://team.cloudflareaccess.com/cdn-cgi/access/certs");
      return Response.json({ keys: [{ ...owner.publicKey.export({ format: "jwk" }), kid: "k1" }] });
    });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it("lets the owner in, whatever the capitals in the address", async () => {
    expect(await isOwner(request(pass()), settings, now)).toBe(true);
  });

  it.each([
    ["no pass", undefined],
    ["nonsense", "a.b.c"],
    ["another email", pass({ email: "someone@example.com" })],
    ["no email", pass({ email: undefined })],
    ["an expired pass", pass({ exp: now / 1000 - 1 })],
    ["a pass for another app", pass({ aud: ["other"] })],
    ["another team's pass", pass({ iss: "https://evil.cloudflareaccess.com" })],
    ["a forged signature", pass({}, {}, stranger.privateKey)],
    ["an unknown key", pass({}, { kid: "k2" })],
    ["an unsigned pass", pass({}, { alg: "none" })],
  ])("refuses %s", async (_name, token) => {
    expect(await isOwner(request(token), settings, now)).toBe(false);
  });

  it.each(["OWNER_EMAIL", "ACCESS_TEAM_DOMAIN", "ACCESS_AUD"])("refuses everyone while %s is not set", async (name) => {
    expect(await isOwner(request(pass()), { ...settings, [name]: undefined }, now)).toBe(false);
  });
});
