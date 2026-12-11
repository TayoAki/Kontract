// Links Kontract downloads on the server (a notice's attachments, the
// documents a state or local bid page links to) must be public web
// addresses: never this machine, a private network or Railway's internal
// one, where the docs service lives.

const PRIVATE_V4 = [/^10\./, /^127\./, /^0\./, /^169\.254\./, /^192\.168\./, /^172\.(1[6-9]|2\d|3[01])\./, /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./];

/** True for an http(s) address on a public host name or public IP. */
export function isPublicUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (u.username || u.password) return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || /\.(localhost|local|internal|lan|home|corp)$/.test(host) || !host.includes(".") && !host.includes(":")) return false;
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return !PRIVATE_V4.some((re) => re.test(host));
  if (host.includes(":")) {
    // IPv6 literals: loopback, link-local and unique-local. IPv4-mapped ones
    // (the URL parser writes ::ffff:127.0.0.1 as ::ffff:7f00:1) are refused
    // outright: no document is published at one.
    return !(host === "::" || host === "::1" || /^(fe8|fe9|fea|feb|fc|fd)/.test(host) || /^::ffff:/.test(host) || /^::\d/.test(host));
  }
  return true;
}
