// UID 1738 — grade docs/uid1738-logo-matrix.mjs by breaking one property at a time.
//
// A row that has only ever been green is not evidence. Each probe below restores a specific defect and
// asserts the matrix goes RED and names the right rows; the tree is restored after every probe and the
// restoration is verified, not assumed.
//
// Run: node docs/uid1738-logo-probes.mjs
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const APP = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const SUBJECT = path.join(APP, "src/components/KozmanLogo.jsx");
const MATRIX = path.join(APP, "docs/uid1738-logo-matrix.mjs");
const ORIGINAL = fs.readFileSync(SUBJECT, "utf8");
process.on("exit", () => { try { fs.writeFileSync(SUBJECT, ORIGINAL); } catch {} });

const PROBES = [
  {
    id: "exact-literal-restored",
    what: "the original defect: brandName === \"Kozman\" string equality",
    find: /const isKozman = .*;/,
    to: 'const isKozman = brandName === "Kozman";',
    owns: [/renders the LOGO, not a wordmark/, /is NOT the only string that works/],
  },
  {
    id: "onerror-removed",
    what: "the failed-image handler is dropped, so a broken asset shows a broken-image icon",
    find: / onError=\{\(\) => setImageFailed\(true\)\}/,
    to: "",
    owns: [/onError handler wired/],
  },
  {
    id: "fallback-renders-img",
    what: "the degrade path renders another <img> — reproducing the failure it exists to avoid",
    find: /return <div className="kozmanLogo kozmanLogo--wordmark kozmanLogo--fallback"[\s\S]*?<\/div>;/,
    to: 'return <div className="kozmanLogo kozmanLogo--fallback"><img src="/broken.png" alt="x" /></div>;',
    owns: [/fallback branch renders a wordmark/],
  },
];

let failures = 0;
for (const p of PROBES) {
  console.log(`\n=== ${p.id} — ${p.what}`);
  if (!p.find.test(ORIGINAL)) {
    console.log("  UNMEASURED — anchor not found; the probe never applied, which is NOT a pass");
    failures += 1; continue;
  }
  fs.writeFileSync(SUBJECT, ORIGINAL.replace(p.find, p.to));
  const r = spawnSync(process.execPath, [MATRIX], { encoding: "utf8", cwd: APP });
  fs.writeFileSync(SUBJECT, ORIGINAL);
  const restored = fs.readFileSync(SUBJECT, "utf8") === ORIGINAL;

  const out = `${r.stdout || ""}${r.stderr || ""}`;
  const red = out.split("\n").filter((l) => /^\s*FAIL\s/.test(l));
  const missed = p.owns.filter((re) => !red.some((l) => re.test(l)));
  const crashed = r.status !== 1;   // 1 = reported failures; anything else is a crash or a false green

  const ok = !crashed && missed.length === 0 && restored;
  console.log(`  matrix exit=${r.status}  red rows=${red.length}  restored=${restored}`);
  red.forEach((l) => console.log(`    ${l.trim().slice(0, 96)}`));
  if (crashed) console.log("  !! the matrix did not exit 1 — a crash or a false green, not a graded failure");
  if (missed.length) console.log(`  !! ${missed.length} owned row(s) stayed green: ${missed.map(String).join(", ")}`);
  if (!restored) console.log("  !! SUBJECT NOT RESTORED");
  console.log(`  ${ok ? "GRADED" : "NOT GRADED"}`);
  if (!ok) failures += 1;
}

console.log(`\n${PROBES.length - failures}/${PROBES.length} probes graded`);
console.log(`subject restored byte-identical: ${fs.readFileSync(SUBJECT, "utf8") === ORIGINAL}`);
process.exit(failures ? 1 : 0);
