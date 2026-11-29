// THE ONE CHECK every docs/ script applies to the Odoo address it hands a server (F1, new CRM round 1a audit).
//
// A script in docs/ once read a real .env from a hard-coded path on the builder's machine and logged in to the
// Odoo host it named. The exclusion that was supposed to stop it lived in prose, so running every docs/*.mjs
// at once fired it. The rule is now code: every docs/ script that sets ODOO_URL passes the value through
// loopbackOdooUrl(), which refuses any address whose host is not loopback, before anything can use it. The
// census (docs/odoo-loopback-census.mjs) fails if a script sets ODOO_URL without it, and the sweep runner
// (docs/run-suites.mjs) runs that census first and runs nothing if it fails.
//
// Neither Odoo host is a sandbox. An UNSET value is refused too: a server started with no ODOO_URL falls back
// to the real test host, so "unset" is as dangerous as a wrong host.

// Loopback is the whole of 127.0.0.0/8 (a harness uses 127.0.0.2 as a second, distinct loopback host),
// "localhost", and IPv6 ::1. WHATWG URL parsing canonicalises the host first, so 0x7f.1, 2130706433 and
// 127.1 all arrive here as a dotted quad and are judged by what they are, not how they were spelled.
const LOOPBACK_V4 = /^127\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)\.(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
export const LOOPBACK_NAMES = Object.freeze(["localhost", "[::1]"]);

export function isLoopbackOdooUrl(value) {
  if (typeof value !== "string" || !value.trim()) return false;
  let url;
  try { url = new URL(value); } catch { return false; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  return LOOPBACK_V4.test(url.hostname) || LOOPBACK_NAMES.includes(url.hostname);
}

// Returns the value unchanged when its host is loopback; otherwise throws before the value can be used.
export function loopbackOdooUrl(value) {
  if (isLoopbackOdooUrl(value)) return value;
  let host = "(unparseable)";
  try { host = new URL(String(value)).hostname || "(none)"; } catch {}
  throw new Error(`[odoo-loopback] refused ODOO_URL ${value === undefined ? "(unset)" : `with host ${JSON.stringify(host)}`}: `
    + "a docs/ script may only point a server at a loopback Odoo mock. Neither Odoo host is a sandbox.");
}
