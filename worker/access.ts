/** Checks the signed pass that Cloudflare Access adds to a request once its owner has signed in by email. */

interface AccessSettings {
  OWNER_EMAIL?: string;
  ACCESS_TEAM_DOMAIN?: string;
  ACCESS_AUD?: string;
}

type SigningKey = JsonWebKey & { kid?: string };

const KEYS_LIFETIME_MS = 60 * 60 * 1000;
let cachedKeys: { url: string; keys: SigningKey[]; fetchedAt: number } | null = null;

export async function isOwner(request: Request, settings: AccessSettings, now = Date.now()): Promise<boolean> {
  const { OWNER_EMAIL, ACCESS_TEAM_DOMAIN, ACCESS_AUD } = settings;
  const token = request.headers.get("cf-access-jwt-assertion");
  // Nobody is the owner until all three settings are in place.
  if (!OWNER_EMAIL || !ACCESS_TEAM_DOMAIN || !ACCESS_AUD || !token) return false;
  const issuer = ACCESS_TEAM_DOMAIN.replace(/\/+$/, "");

  try {
    const [head, payload, signature] = token.split(".");
    const { alg, kid } = decodeJson(head);
    if (alg !== "RS256" || typeof kid !== "string") return false;
    const jwk = await signingKey(`${issuer}/cdn-cgi/access/certs`, kid, now);
    if (!jwk) return false;
    const algorithm = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" };
    const key = await crypto.subtle.importKey("jwk", jwk, algorithm, false, ["verify"]);
    const signed = new TextEncoder().encode(`${head}.${payload}`);
    if (!(await crypto.subtle.verify(algorithm, key, decodeBytes(signature), signed))) return false;

    const claims = decodeJson(payload);
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    return (
      claims.iss === issuer &&
      audiences.includes(ACCESS_AUD) &&
      typeof claims.exp === "number" &&
      claims.exp * 1000 > now &&
      typeof claims.email === "string" &&
      claims.email.toLowerCase() === OWNER_EMAIL.trim().toLowerCase()
    );
  } catch (error) {
    console.error("Checking the sign-in failed", error);
    return false;
  }
}

/** Access changes its keys every few weeks, so an unknown key id triggers one fresh download. */
async function signingKey(url: string, kid: string, now: number): Promise<SigningKey | undefined> {
  const fresh = cachedKeys?.url === url && now - cachedKeys.fetchedAt < KEYS_LIFETIME_MS;
  const known = fresh ? cachedKeys?.keys.find((key) => key.kid === kid) : undefined;
  if (known) return known;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Access keys answered ${response.status}`);
  const { keys } = (await response.json()) as { keys: SigningKey[] };
  cachedKeys = { url, keys, fetchedAt: now };
  return keys.find((key) => key.kid === kid);
}

function decodeBytes(part: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(part.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
}

const decodeJson = (part: string): Record<string, unknown> => JSON.parse(new TextDecoder().decode(decodeBytes(part)));
