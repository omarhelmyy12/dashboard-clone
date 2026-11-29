# 1721 — `npm audit --omit=dev`: reachable advisories fixed, the rest mapped (t2/b4-atomic-and-deps)

Run on 30 Sep 2026 against the lockfile of `d5ad84f` (every dependency is a production dependency in
`package.json`, so `--omit=dev` covers the whole tree). Rule applied: upgrade only what the **deployed server**
reaches (`node server/index.js` serving the built `dist/`), and never across a major version.

**Before:** 14 packages flagged (2 low, 2 moderate, 8 high, 2 critical).
**After:** 9 flagged (1 low, 2 moderate, 4 high, 2 critical). Of those, only nodemailer is reached, and its two
remaining advisories need the 10.x major (on the Parked sheet). The other eight are build or dev tooling.

| Package (path) | Sev. | Reached by the deployed server? | Result |
|---|---|---|---|
| axios (direct) | high | Yes: every Odoo call | **Fixed**: 1.15.2 → 1.20.0 (minor). Brings `https-proxy-agent` 5.0.1 and `agent-base` 6.0.2 |
| form-data (axios) | high | Loaded by axios; the server sends no multipart | **Fixed**: 4.0.5 → 4.0.6 |
| nodemailer (direct) | high | Yes: invite and reset mail when SMTP is set | **Partly fixed**: 9.0.1 → 9.1.1 clears 4 of 6. **Needs decision**: GHSA-6vj9-mwq6-2f5v and GHSA-8vvx-rff5-p5rq need ≥ 10.0.2 (major) |
| body-parser (express) | low | Yes (`express.json`); the flaw needs an invalid `limit` (the app sets "60mb") | **Fixed**: 2.2.2 → 2.3.0 (in express's range) |
| ip-address (express-rate-limit) | high | Yes (the limiters' IPv6 key); the flagged classifiers are not what the key uses | **Fixed**: 10.2.0 → 10.7.2 |
| qs (express, body-parser) | moderate | No: Express 5's default query parser is node's own; no urlencoded bodies | Not reachable; moved to 6.16.0 anyway as body-parser's dependency |
| shell-quote (concurrently) | critical | No: `npm run dev` only | **Not reachable**, left |
| concurrently (direct) | critical | No: `npm run dev` only | **Not reachable**, left |
| vite (direct) | high | No: build and dev server; both advisories are Windows dev-server issues | **Not reachable** in production, left. A developer running the dev server on Windows is exposed (6.4.3+ is a minor, see the Parked sheet) |
| postcss (vite) | high | No: build time | **Not reachable**, left |
| nanoid (postcss) | high | No: build time | **Not reachable**, left |
| browserslist (@babel/core) | high | No: build time | **Not reachable**, left |
| baseline-browser-mapping (browserslist) | moderate | No: build time | **Not reachable**, left |
| @babel/core (@vitejs/plugin-react) | low | No: build time | **Not reachable**, left |

## What changed in the tree

- `package.json`: `axios` `^1.15.2` → `^1.20.0`, `nodemailer` `^9.0.1` → `^9.1.1`. Nothing else.
- `package-lock.json`: axios, form-data, nodemailer, body-parser (and its `type-is`, `content-type`, `hasown`,
  `side-channel` in-range bumps), ip-address, qs; `https-proxy-agent` and `agent-base` added under axios.

## For the deploy

The lockfile changed, so the deploy runbook's "check `package-lock.json` against live" step **will stop by design**
for this branch: its deploy has to run `npm ci` on the host (Parked sheet). Nothing here was deployed.
