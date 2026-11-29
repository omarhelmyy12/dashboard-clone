// R-1 (UID 1345) — Email Center visibility: match the address, not a substring.
//
// Pure-function assertions, no server and no DOM: what can be wrong is the matching rule, and that is a
// function of data. A DOM assertion here would mostly be testing React.
//
// BOTH DIRECTIONS ARE REQUIRED (brief): a user with a divergent login must see their own mail, and a
// user whose login is a substring of another's address must NOT see that person's mail.
//
// BOTH CALL SITES: App.jsx now calls this one function from both filters, so the sites are asserted by
// construction. The last two rows verify that claim against the source rather than assuming it — an
// extraction that leaves one site behind is exactly the failure this batch is guarding against.
//
// Run: node docs/email-visibility-matrix.mjs
// At base (eb50c3d) src/lib/emailVisibility.js does not exist, so every row FAILS rather than crashing.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
let mod = null, importError = "";
try { mod = await import(pathToFileURL(path.join(ROOT, "src/lib/emailVisibility.js")).href); }
catch (e) { importError = e.message.slice(0, 60); }

const results = [];
const check = (n, want, got, note = "") =>
  results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

const match = (email, user, projects = []) => {
  if (!mod) return "<module missing: " + importError + ">";
  return mod.emailMatchesUser(email, user, projects);
};

// ── the real measured case, de-identified: the admin login is a suffix of every <first>.<company>@
//    address in the firm. Real addresses live in docs/live-data-changes.md, not in a fixture. ────────
const ADMIN = { name: "Acme Administrator", login: "acme@example.test" };
const PEER = { name: "Rowan Acme", login: "rowan.acme@example.test" };

const mailToPeer = { sender: "Rowan Acme", senderEmail: "rowan.acme@example.test",
                      email: "rowan.acme@example.test", clientName: "Internal", subject: "x" };
const mailToAdmin = { sender: "Acme Administrator", senderEmail: "acme@example.test",
                      email: "acme@example.test", clientName: "Internal", subject: "x" };

// OVER-MATCH — the serious direction. MEASURED as real: 3 pairs on a live account.
check("OVER  admin does NOT see the colleague's mail", false, match(mailToPeer, ADMIN),
  "acme@ is a suffix of rowan.acme@");
check("OVER  colleague still sees her own", true, match(mailToPeer, PEER), "equality still matches");
check("OVER  admin still sees admin's own", true, match(mailToAdmin, ADMIN), "no under-match introduced");

// UNDER-MATCH — the direction the brief names first.
const SHORTLOGIN = { name: "Sam Short", login: "h.short@example.test" };
const mailToShort = { sender: "Client", senderEmail: "h.short@example.test",
                           email: "h.short@example.test", clientName: "Orion" };
const mailToLong  = { sender: "Client", senderEmail: "sam.short@example.test",
                           email: "sam.short@example.test", clientName: "Orion" };
check("UNDER short-login user sees his own mail", true, match(mailToShort, SHORTLOGIN), "the divergent-login case");
check("UNDER short-login user does NOT see the long address", false, match(mailToLong, SHORTLOGIN),
  "h.short@ != sam.short@ — a different address is a different person");

// ── the branches that must keep working ───────────────────────────────────────────────────────────
check("NAME  matches on assignedTo", true,
  match({ assignedTo: "Sam Short, Other Person", email: "x@y.test" }, SHORTLOGIN),
  "substring is the INTENDED semantic for names");
check("NAME  no false match on an unrelated name", false,
  match({ assignedTo: "Other Person", email: "x@y.test" }, SHORTLOGIN));
check("PROJ  matches a linked project", true,
  match({ linkedProject: "Audit au-2026-001", email: "x@y.test" }, SHORTLOGIN, ["audit au-2026-001"]));
check("PROJ  no match on an unlisted project", false,
  match({ linkedProject: "Audit au-2026-009", email: "x@y.test" }, SHORTLOGIN, ["audit au-2026-001"]));

// ── discriminations ───────────────────────────────────────────────────────────────────────────────
check("case-insensitive on the address", true,
  match({ email: "H.Short@Example.test" }, SHORTLOGIN), "a real login on this deployment is stored mixed-case");
check("whitespace around the address tolerated", true, match({ email: "  h.short@example.test " }, SHORTLOGIN));
check("empty login never matches everything", false,
  match({ email: "someone@else.test", sender: "X" }, { name: "", login: "" }),
  "'' is a substring of every string — the old code guarded this, so must this");
check("senderEmail alone is enough", true, match({ senderEmail: "h.short@example.test" }, SHORTLOGIN));
check("address in a NAME field does not match", false,
  match({ clientName: "h.short@example.test" }, SHORTLOGIN),
  "an address in a name field is not an addressee");
check("no fields at all does not throw", false, match({}, SHORTLOGIN));
check("null email does not throw", false, match(null, SHORTLOGIN));

// ── helper-level assertions ───────────────────────────────────────────────────────────────────────
check("emailAddresses dedups email==senderEmail", 1,
  mod ? mod.emailAddresses({ email: "a@b.test", senderEmail: "a@b.test" }).length : -1,
  "live mode sets both to the same value");
check("emailAddresses excludes name fields", 0,
  mod ? mod.emailAddresses({ sender: "Rowan Acme", clientName: "Acme" }).length : -1);

// ── BOTH CALL SITES actually use it (asserted against source, not assumed) ────────────────────────
const APP = fs.readFileSync(path.join(ROOT, "src/App.jsx"), "utf8");
check("no `text.includes(login)` remains in App.jsx", 0,
  (APP.match(/text\.includes\(login\)/g) || []).length, "the defect, gone from both sites");
check("both filters call emailMatchesUser", 2,
  (APP.match(/emailMatchesUser\(/g) || []).length, "one per call site");

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) {
  if (r.ok) pass++;
  console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 44)} want=${pad(r.want, 8)} got=${pad(r.got, 8)} ${r.note}`);
}
console.log(`\n${pass}/${results.length} passed  (node ${process.version})${mod ? "" : "  [module absent — base run]"}`);
process.exit(pass === results.length ? 0 : 1);
