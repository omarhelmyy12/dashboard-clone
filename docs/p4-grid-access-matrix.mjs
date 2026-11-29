// P4.1 — page-access grid. canAccessPage must not let a custom per-user allowedPages set silently
// REVOKE a role's Closings (a role-based management view), while the custom set still restricts every
// other page as intended. Pure-function test — no server, no Odoo.
//
// Run (branch):        node docs/p4-grid-access-matrix.mjs
// Run against parent:  COMMIT FIRST, then compare — and verify the restore.
//                        git hash-object src/lib/permissions.js          # record the blob
//                        git checkout <parent> -- src/lib/permissions.js
//                        node docs/p4-grid-access-matrix.mjs             # the "custom set keeps
//                                                                       # Closings" checks must FAIL
//                        git checkout HEAD -- src/lib/permissions.js
//                        git hash-object src/lib/permissions.js          # MUST equal the first hash
//
//                      The last line is not optional. This file previously described the same procedure
//                      WITHOUT it, and that omission is what produced a commit containing only a harness
//                      over an unchanged tree: the restore silently took the file back to the parent, the
//                      suite passed over code that had never changed, and nothing said so. Compare the
//                      blob, or the failure is invisible exactly when it happens.
import { canAccessPage } from "../src/lib/permissions.js";

const results = [];
const check = (name, want, got) => results.push({ name, want: String(want), got: String(got), ok: String(want) === String(got) });
const user = (roleKey, allowedPages = null) => ({ roleKey, allowedPages });

// ── Baseline: role default (no custom page set) ─────────────────────────────────────────────────────
check("coo (default) sees Closings", true, canAccessPage(user("coo"), "closings"));
check("senior (default) sees Closings", true, canAccessPage(user("senior"), "closings"));
check("employee (default) does NOT see Closings", false, canAccessPage(user("employee"), "closings"));

// ── THE BUG: a custom allowedPages set must NOT revoke a role's Closings ────────────────────────────
check("coo + custom pages KEEPS Closings", true, canAccessPage(user("coo", ["email"]), "closings"));         // parent: false
check("senior + custom pages KEEPS Closings", true, canAccessPage(user("senior", ["projects"]), "closings")); // parent: false
check("manager + custom pages KEEPS Closings", true, canAccessPage(user("manager", ["email"]), "closings"));  // parent: false
check("cfo + custom pages KEEPS Closings", true, canAccessPage(user("cfo", ["insights"]), "closings"));        // parent: false
// A role that never had Closings still doesn't get it via a custom set (no over-grant).
check("employee + custom pages still NO Closings", false, canAccessPage(user("employee", ["projects"]), "closings"));

// ── Both directions: the custom set still WORKS as an override (fix didn't break it) ────────────────
check("coo + [email]: email granted", true, canAccessPage(user("coo", ["email"]), "email"));
check("coo + [email]: crm NOT granted (still restricts)", false, canAccessPage(user("coo", ["email"]), "crm"));
check("coo + [email]: dashboard always on", true, canAccessPage(user("coo", ["email"]), "dashboard"));
check("coo + [email]: org always on", true, canAccessPage(user("coo", ["email"]), "org"));
check("coo + [email]: contacts still internal-granted", true, canAccessPage(user("coo", ["email"]), "contacts"));

// ── Escape hatch unaffected ─────────────────────────────────────────────────────────────────────────
check("admin + custom pages sees Closings", true, canAccessPage(user("admin", ["email"]), "closings"));
check("ceo + custom pages sees Closings", true, canAccessPage(user("ceo", ["projects"]), "closings"));

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.name, 46)} want=${pad(r.want, 6)} got=${r.got}`); }
console.log(`\n${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
