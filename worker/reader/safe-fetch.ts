import { ReadError } from "../../shared/errors";
import { isPublicAddress, parseV4, parseV6 } from "./address";
import { lookupAddresses } from "./dns";

export interface ResponseHead {
  url: URL;
  status: number;
  contentType: string;
}

export interface SafeResponse extends ResponseHead {
  /** Decompressed body. Empty when `maxBytes` answered 0. */
  body: Uint8Array;
  /** True when `keepPartial` was set and the body was longer than allowed. */
  partial: boolean;
}

export interface SafeFetchOptions {
  /** Looks at the headers and says how many bytes of body to accept; 0 closes the connection unread. */
  maxBytes: (head: ResponseHead) => number;
  /** For an oversized body, return its beginning instead of refusing it. */
  keepPartial?: (head: ResponseHead) => boolean;
  timeoutMs?: number;
  /** Replaceable for tests only. */
  resolve?: (hostname: string) => Promise<string[]>;
  /** Replaceable for tests only. */
  fetch?: (url: URL, init: RequestInit) => Promise<Response>;
}

const MAX_REDIRECTS = 5;
const DEFAULT_TIMEOUT_MS = 15_000;
const HEADERS = {
  "user-agent": "Mozilla/5.0 (compatible; Synth/1.0; link-to-audio reader)",
  accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
  "accept-language": "en,*;q=0.5",
};

/**
 * Fetches a link that a person typed, without letting it reach private networks.
 *
 * Redirects are followed by hand, and each hop's scheme and every address it resolves to are checked.
 * Workers can't pin a connection to the checked address, so the gap between this check and the
 * connection is covered by Cloudflare itself: its edge refuses fetches to private, loopback and
 * link-local addresses at connection time. Don't run this on another host without adding pinning.
 */
export async function safeFetch(link: string | URL, options: SafeFetchOptions): Promise<SafeResponse> {
  const signal = AbortSignal.timeout(options.timeoutMs ?? DEFAULT_TIMEOUT_MS);
  const send = options.fetch ?? ((target: URL, init: RequestInit) => fetch(target, init));
  let url = new URL(link);
  try {
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      await checkAddress(url, options.resolve ?? lookupAddresses, signal);
      const response = await send(url, { redirect: "manual", signal, headers: HEADERS });
      const location = response.headers.get("location");
      if ([301, 302, 303, 307, 308].includes(response.status) && location) {
        await response.body?.cancel();
        url = new URL(location, url);
        continue;
      }
      return await readBody(url, response, options, signal);
    }
  } catch (error) {
    if (error instanceof ReadError) throw error;
    if (signal.aborted) throw new ReadError("timeout", "That site took too long to answer.");
    console.warn(`Fetching ${url.origin} failed`, error);
    throw new ReadError("unreachable", "That site couldn’t be reached. Check the link and try again.");
  }
  throw new ReadError("unreachable", "That link keeps redirecting and never arrives anywhere.");
}

async function checkAddress(url: URL, resolve: (hostname: string) => Promise<string[]>, signal: AbortSignal) {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ReadError("bad-link", "Only web links that start with http or https can be opened.");
  }
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const isAddress = parseV4(host) !== null || parseV6(host) !== null;
  const addresses = isAddress ? [host] : await abortable(resolve(host), signal);
  if (addresses.length === 0) throw new Error(`no address for ${host}`);
  if (!addresses.every(isPublicAddress)) {
    throw new ReadError("private-address", "That link points to a private network, so it can’t be opened.");
  }
}

async function readBody(
  url: URL,
  response: Response,
  options: SafeFetchOptions,
  signal: AbortSignal,
): Promise<SafeResponse> {
  const head = { url, status: response.status, contentType: (response.headers.get("content-type") ?? "").toLowerCase() };
  const limit = options.maxBytes(head);
  const reader = response.body?.getReader();
  if (limit === 0 || !reader) {
    await reader?.cancel();
    return { ...head, body: new Uint8Array(), partial: false };
  }

  // Counted after decompression, so a small compressed body can't expand past the limit.
  const chunks: Uint8Array[] = [];
  let size = 0;
  let partial = false;
  while (true) {
    const { done, value } = await abortable(reader.read(), signal);
    if (done) break;
    if (size + value.length > limit) {
      void reader.cancel().catch(() => {});
      if (!options.keepPartial?.(head)) throw new ReadError("too-large", "That page is too large to read.");
      partial = true;
      break;
    }
    size += value.length;
    chunks.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    body.set(chunk, offset);
    offset += chunk.length;
  }
  return { ...head, body, partial };
}

function abortable<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    if (signal.aborted) return abort();
    signal.addEventListener("abort", abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener("abort", abort));
  });
}
