// Runs the built app on this computer, exactly as Cloudflare would, with a stand-in for its email sign-in:
// "Sign in" lets you straight in. The stand-in signs real passes with a throwaway key, so the app's own
// check of them is the same code as online. None of this file is part of what gets deployed.
import { spawn } from "node:child_process";
import { generateKeyPairSync, randomUUID, sign } from "node:crypto";
import { createServer, request } from "node:http";

const PORT = Number(process.env.PORT ?? 8787);
const APP_PORT = PORT + 1;
const ORIGIN = `http://localhost:${PORT}`;
const EMAIL = "owner@localhost";
const AUDIENCE = randomUUID();
const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

const encode = (value) => Buffer.from(JSON.stringify(value)).toString("base64url");
function pass() {
  const claims = { iss: ORIGIN, aud: [AUDIENCE], email: EMAIL, exp: Math.floor(Date.now() / 1000) + 3600 };
  const signed = `${encode({ alg: "RS256", kid: "local" })}.${encode(claims)}`;
  return `${signed}.${sign("sha256", Buffer.from(signed), privateKey).toString("base64url")}`;
}

const server = createServer((req, res) => {
  if (req.url === "/cdn-cgi/access/certs") {
    res.setHeader("content-type", "application/json");
    return res.end(JSON.stringify({ keys: [{ ...publicKey.export({ format: "jwk" }), kid: "local" }] }));
  }
  const headers = { ...req.headers };
  delete headers["cf-access-jwt-assertion"];
  const signingIn = req.url === "/owner/login";
  if (req.url.startsWith("/owner/")) {
    const signedIn = signingIn || /(^|; )signed_in=1/.test(req.headers.cookie ?? "");
    if (!signedIn) return res.writeHead(302, { location: `${ORIGIN}/owner/login` }).end();
    headers["cf-access-jwt-assertion"] = pass();
  }
  const forward = request({ host: "127.0.0.1", port: APP_PORT, path: req.url, method: req.method, headers }, (answer) => {
    const cookie = signingIn ? { "set-cookie": "signed_in=1; Path=/; HttpOnly; Max-Age=2592000" } : {};
    res.writeHead(answer.statusCode, { ...answer.headers, ...cookie });
    answer.pipe(res);
  });
  forward.on("error", () => res.writeHead(502).end("The app is still starting. Try again in a moment."));
  req.pipe(forward);
});
server.listen(PORT, () => console.log(`\nSynth is at ${ORIGIN}\n`));

const settings = { OWNER_EMAIL: EMAIL, ACCESS_TEAM_DOMAIN: ORIGIN, ACCESS_AUD: AUDIENCE, ...pick(process.env, "VISITORS_SEE_LINKS") };
const vars = Object.entries(settings).flatMap(([name, value]) => ["--var", `${name}:${value}`]);
const app = spawn("npx", ["wrangler", "dev", "--port", String(APP_PORT), "--ip", "127.0.0.1", "--host", `localhost:${PORT}`, "--local-protocol", "http", ...vars], {
  stdio: "inherit",
  shell: process.platform === "win32",
});
const stop = () => app.kill();
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
app.on("exit", (code) => process.exit(code ?? 0));

function pick(from, ...names) {
  return Object.fromEntries(names.filter((name) => from[name]).map((name) => [name, from[name]]));
}
