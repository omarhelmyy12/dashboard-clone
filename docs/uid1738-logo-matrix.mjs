// UID 1738 — the company logo must reach a production render.
//
// WHY THIS EXISTS. The logo was "missing from the production UI" and the asset was never missing:
// `public/kozman-logo.png` is 303 KB, ships into `dist/`, and serves 200. What withheld it was a STRING
// EQUALITY. `companyBrand()` returns the raw Odoo company name unless it matches /benchmark/i, so the
// sidebar receives "KOZMAN & CO"; the component rendered the image only when `brandName === "Kozman"`
// exactly, and fell through to a text wordmark for every real company name.
//
// THE REASON NOBODY SAW IT LOCALLY, AND IT IS THE POINT OF THIS FILE. In dev no company data loads, so
// `companyBrand(undefined)` returns the literal "Kozman" fallback — which is EXACTLY the string the old
// check required. A default that satisfies the condition it is tested against makes a broken branch look
// healthy to everyone who only runs it locally. A test that renders with the default would have stayed
// green through the entire defect, so every row below renders with the names production actually sends.
//
// WHAT IS ASSERTED, AND WHAT IS NOT:
//   - The REAL component is compiled and rendered (esbuild -> react-dom/server). Not a copy, not a regex
//     over the source: a copy drifts, and a regex tests the file rather than the render.
//   - The resolved src is FETCHED over HTTP and must return 200 with image bytes. "The tag is present"
//     is not the property; "a client sees the logo" is.
//   - The failed-image fallback's RUNTIME behaviour needs a real image load failure, which react-dom's
//     server renderer cannot produce. This file asserts the handler is WIRED and that the fallback
//     branch renders a wordmark; the visual behaviour is browser-verified separately and that split is
//     stated in the branch record rather than left implied.
//
// Run: node docs/uid1738-logo-matrix.mjs
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { fileURLToPath } from "node:url";
import * as esbuild from "esbuild";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const results = [];
const check = (name, want, got) => {
  const ok = JSON.stringify(want) === JSON.stringify(got);
  results.push({ name, ok, want, got });
  console.log(`  ${ok ? "PASS" : "FAIL"}  ${name}`);
  if (!ok) console.log(`        want ${JSON.stringify(want)}\n        got  ${JSON.stringify(got)}`);
};
class CouldNotLook extends Error {}

// ── compile the REAL component ──────────────────────────────────────────────────────────────────
// Compiled INSIDE the project tree: a temp file in the OS temp dir cannot resolve `react` from
// this project's node_modules, which fails as a module-resolution error rather than a finding.
const outfile = path.join(APP, `.uid1738-logo-compiled-${process.pid}.mjs`);
await esbuild.build({
  entryPoints: [path.join(APP, "src/components/KozmanLogo.jsx")],
  outfile, bundle: true, format: "esm", platform: "node", jsx: "automatic",
  external: ["react", "react-dom", "react/jsx-runtime"],
  loader: { ".css": "empty" }, logLevel: "silent",
  // `import.meta.env` is a Vite injection and is undefined under plain Node, so the component would
  // throw on BASE_URL rather than render. Defined to "/" — the value Vite itself substitutes for this
  // project's config — so what renders here is what the shipped bundle renders.
  define: { "import.meta.env.BASE_URL": '"/"' },
});
// Scratch must not survive a throw: this harness compiles into the shared working tree, and a failed
// run that leaves a file behind is the class of defect this project has already paid for once.
process.on("exit", () => { try { fs.rmSync(outfile, { force: true }); } catch {} });
const { default: KozmanLogo } = await import(`file://${outfile.split(path.sep).join("/")}`);
const { renderToStaticMarkup } = await import("react-dom/server");
const { createElement } = await import("react");
const render = (brandName) => renderToStaticMarkup(createElement(KozmanLogo, { brandName }));

const shows = (html) => (/<img\b/.test(html) ? "image" : /kozmanLogo--wordmark/.test(html) ? "wordmark" : "none");
const srcOf = (html) => (/<img[^>]*\bsrc="([^"]+)"/.exec(html) || [])[1] || null;

// ── THE DEFECT, AS A ROW ────────────────────────────────────────────────────────────────────────
// Every string here is one `companyBrand()` can actually return. If the exact-literal comparison is
// restored, the first two go to "wordmark" and this row goes red — which is the whole requirement.
const PRODUCTION_BRANDS = ["KOZMAN & CO", "Kozman & Co.", "Kozman & Co", "kozman & co.", "Kozman"];
check("every brand name production can send renders the LOGO, not a wordmark",
  PRODUCTION_BRANDS.map((b) => [b, "image"]),
  PRODUCTION_BRANDS.map((b) => [b, shows(render(b))]));

// The dev-only fallback on its own must never be the thing that makes this suite pass. Asserted as its
// own row so a future narrowing that leaves ONLY "Kozman" working is still visibly a regression.
check("the dev fallback 'Kozman' is NOT the only string that works (it was, and that hid the defect)",
  { workingBrands: 5 },
  { workingBrands: PRODUCTION_BRANDS.filter((b) => shows(render(b)) === "image").length });

// A genuinely different brand must still get its wordmark — otherwise the fix is "always show Kozman",
// which would be a different defect wearing the fix's name.
check("a different brand keeps its own wordmark",
  [["Benchmark", "wordmark"], ["Benchmark Consultancy", "wordmark"], ["Acme Audit", "wordmark"]],
  [["Benchmark", shows(render("Benchmark"))], ["Benchmark Consultancy", shows(render("Benchmark Consultancy"))],
   ["Acme Audit", shows(render("Acme Audit"))]]);

// ── THE RENDERED CHECK: the src must actually SERVE ─────────────────────────────────────────────
const src = srcOf(render("KOZMAN & CO"));
check("the rendered image carries a src at all", true, typeof src === "string" && src.length > 0);

// Serve the real public/ directory and fetch what the component asked for. Presence of a tag proves
// nothing; a client either receives image bytes or sees a broken icon.
const publicDir = path.join(APP, "public");
const server = http.createServer((req, res) => {
  const rel = decodeURIComponent(new URL(req.url, "http://x").pathname).replace(/^\/+/, "");
  const file = path.join(publicDir, rel);
  if (!file.startsWith(publicDir) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.statusCode = 404; res.end("not found"); return;
  }
  res.statusCode = 200;
  res.setHeader("content-type", rel.endsWith(".png") ? "image/png" : "application/octet-stream");
  res.end(fs.readFileSync(file));
});
await new Promise((r, j) => { server.once("error", j); server.listen(0, "127.0.0.1", r); });
const port = server.address().port;

try {
  // WHEN THE DEFECT IS PRESENT THERE IS NO src AT ALL, and an earlier version of this harness threw on
  // `src.startsWith(...)` at exactly that point — reporting a crash where it owed a verdict. A harness
  // that dies mid-run says "could not look", which is not the same as "failed", and the difference is
  // the one this project keeps paying for. The rows below now report rather than throw.
  if (!src) {
    check("the resolved src returns 200 AND real PNG bytes (not a 404 page, not an empty file)",
      { status: 200, png: true, nonTrivialBytes: true }, { status: "NO src RENDERED", png: false, nonTrivialBytes: false });
  } else {
  // BASE_URL is "/" in this build, so the resolved path is served from the public root exactly as the
  // shipped app serves it.
  const res = await fetch(`http://127.0.0.1:${port}${src.startsWith("/") ? src : "/" + src}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const isPng = buf.length > 8 && buf[0] === 0x89 && buf.toString("latin1", 1, 4) === "PNG";
  check("the resolved src returns 200 AND real PNG bytes (not a 404 page, not an empty file)",
    { status: 200, png: true, nonTrivialBytes: true },
    { status: res.status, png: isPng, nonTrivialBytes: buf.length > 1024 });
  }

  // The negative side of the same instrument: if this harness would report 200 for a path that does not
  // exist, the row above proves nothing. A control that cannot fail is not a control.
  const missing = await fetch(`http://127.0.0.1:${port}/definitely-not-a-real-asset.png`);
  check("CONTROL — a missing asset is observed as 404 by this same fetch (the check can fail)",
    404, missing.status);
} finally {
  server.close();
}

// ── THE FAILED-IMAGE FALLBACK ───────────────────────────────────────────────────────────────────
// A missing asset must degrade to the wordmark, never to a broken-image icon in front of a client.
// react-dom/server cannot fire an image load error, so what is asserted here is that the handler is
// WIRED to the element. The rendered consequence is browser-verified; see the branch record.
const markup = render("KOZMAN & CO");
const sourceText = fs.readFileSync(path.join(APP, "src/components/KozmanLogo.jsx"), "utf8");
check("the image element has an onError handler wired (source), and a wordmark fallback branch exists",
  { onErrorWired: true, fallbackBranch: true },
  { onErrorWired: /onError=/.test(sourceText), fallbackBranch: /kozmanLogo--fallback/.test(sourceText) });

// The fallback branch must itself be a wordmark — if it rendered another <img>, the degrade path would
// reproduce the very failure it exists to avoid.
const fallbackBlock = (/imageFailed\s*\)\s*\{([\s\S]*?)\n\s*\}/.exec(sourceText) || [])[1] || "";
check("the fallback branch renders a wordmark and contains no <img>",
  { wordmark: true, noImg: true },
  { wordmark: /kozmanLogo--wordmark/.test(fallbackBlock), noImg: !/<img/.test(fallbackBlock) });

fs.rmSync(outfile, { force: true });   // never leave scratch in a shared tree

const failed = results.filter((r) => !r.ok).length;
console.log(`\n  ${results.length - failed}/${results.length} passed\n`);
console.log("  The real component was compiled with esbuild and rendered with react-dom/server.");
console.log("  The resolved src was fetched over HTTP from the real public/ directory.");
process.exit(failed ? 1 : 0);
