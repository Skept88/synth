/**
 * Says whether an IP address belongs to the ordinary public internet.
 * Ranges come from the IANA special-purpose address registries.
 */
const BLOCKED_V4: [string, number][] = [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
];

/** Special parts of 2000::/3; some of them can carry a private IPv4 address inside. */
const BLOCKED_V6: [string, number][] = [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
];

export function isPublicAddress(address: string): boolean {
  const v4 = parseV4(address);
  if (v4 !== null) return !BLOCKED_V4.some(([net, bits]) => inRange(v4, parseV4(net)!, bits, 32));
  const v6 = parseV6(address);
  if (v6 === null) return false;
  // Only 2000::/3 is public; this leaves out loopback, link-local, private and IPv4-mapped addresses.
  if (!inRange(v6, parseV6("2000::")!, 3, 128)) return false;
  return !BLOCKED_V6.some(([net, bits]) => inRange(v6, parseV6(net)!, bits, 128));
}

const inRange = (address: bigint, net: bigint, bits: number, size: number) =>
  address >> BigInt(size - bits) === net >> BigInt(size - bits);

export function parseV4(text: string): bigint | null {
  const parts = text.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part) && Number(part) <= 255)) return null;
  return parts.reduce((value, part) => value * 256n + BigInt(part), 0n);
}

export function parseV6(text: string): bigint | null {
  if (!text.includes(":")) return null;
  let host: string;
  try {
    // The URL parser checks the address and writes it in its one normal form.
    host = new URL(`http://[${text}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const [head, tail] = host.split("::");
  const left = head ? head.split(":") : [];
  const right = tail ? tail.split(":") : [];
  const groups = tail === undefined ? left : [...left, ...Array(8 - left.length - right.length).fill("0"), ...right];
  return groups.reduce((value, group) => value * 65536n + BigInt(`0x${group}`), 0n);
}
