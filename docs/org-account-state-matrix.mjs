// R-2 — the Organization sidebar's account-state derivation.
//
// This one needs no server and no mock: the derivation is a pure function, so it is asserted directly
// rather than through a rendered DOM. That is deliberate — a DOM assertion here would be testing React,
// and the thing that can actually be wrong is the join and what it is willing to claim.
//
// Run: node docs/org-account-state-matrix.mjs
// At base (c766784) src/lib/orgAccountState.js does not exist, so every row FAILS rather than crashing.
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
let mod = null, importError = "";
try { mod = await import(pathToFileURL(path.join(ROOT, "src/lib/orgAccountState.js")).href); }
catch (e) { importError = e.message; }

const results = [];
const check = (n, want, got, note = "") => results.push({ n, want: String(want), got: String(got), ok: String(want) === String(got), note });

// employee.userId is a res.users id — the same kind of id the roster now carries as odooUserId.
const EMP = (o) => ({ id: 1, name: "Hazem Ibrahim", userId: 39, ...o });
const ACC = (o) => ({ id: 1, name: "Hazem Ibrahim", email: "h.ibrahim@x.test", status: "active", odooUserId: 39, odooUserLink: "resolved", ...o });

const call = (emp, accts) => {
  if (!mod) return { state: "<module missing: " + importError.slice(0, 40) + ">", canInvite: null };
  return mod.orgAccountState(emp, accts);
};

// ── the three states that are facts about the person ─────────────────────────────────────────────
check("ACTIVE  linked account, signed in", "active", call(EMP(), [ACC()]).state, "join on uid");
check("ACTIVE  offers no invite control", false, call(EMP(), [ACC()]).canInvite, "out of scope until SMTP");
check("INVITED linked account, token out", "invited", call(EMP(), [ACC({ status: "invited" })]).state);
check("INVITED offers the link control", true, call(EMP(), [ACC({ status: "invited" })]).canInvite, "reissue, not create");
check("NONE    employee with no account", "none", call(EMP({ userId: 60 }), [ACC()]).state, "30 of 42 are this");
check("NONE    offers create-and-invite", true, call(EMP({ userId: 60 }), [ACC()]).canInvite);

// ── the two that are NOT facts about the person, and must not read as "go ahead" ──────────────────
check("UNKNOWN any unavailable poisons the join", "unknown",
  call(EMP({ userId: 60 }), [ACC({ odooUserId: null, odooUserLink: "unavailable" })]).state, "roster incomplete");
check("UNKNOWN suppresses invite", false,
  call(EMP({ userId: 60 }), [ACC({ odooUserId: null, odooUserLink: "unavailable" })]).canInvite, "we do not KNOW");
check("UNKNOWN says reload rather than act", true,
  /reload/i.test(call(EMP({ userId: 60 }), [ACC({ odooUserId: null, odooUserLink: "unavailable" })]).reason || ""), "transient, self-healing");

check("AMBIGUOUS same-name account suppresses", "ambiguous",
  call(EMP({ userId: 60, name: "Twin Person" }), [ACC({ name: "Twin Person", odooUserId: null, odooUserLink: "ambiguous" })]).state);
check("AMBIGUOUS suppresses invite", false,
  call(EMP({ userId: 60, name: "Twin Person" }), [ACC({ name: "Twin Person", odooUserId: null, odooUserLink: "ambiguous" })]).canInvite, "creating would pick a person");
check("AMBIGUOUS reason differs from unknown", true,
  /duplicate|more than one/i.test(call(EMP({ userId: 60, name: "Twin Person" }), [ACC({ name: "Twin Person", odooUserId: null, odooUserLink: "ambiguous" })]).reason || ""),
  "different remedy, different words");

// ── the discriminations that matter ──────────────────────────────────────────────────────────────
// An ambiguous account belonging to SOMEONE ELSE must not suppress this person's invite.
check("AMBIGUOUS for another person does NOT block", "none",
  call(EMP({ userId: 60, name: "Hazem Ibrahim" }), [ACC({ name: "Someone Else", odooUserId: null, odooUserLink: "ambiguous" })]).state,
  "only a same-name ambiguity is a candidate");
// unavailable outranks ambiguous: if we could not fetch, we cannot even trust the ambiguity list.
check("UNKNOWN outranks AMBIGUOUS", "unknown",
  call(EMP({ userId: 60, name: "Twin Person" }), [
    ACC({ name: "Twin Person", odooUserId: null, odooUserLink: "ambiguous" }),
    ACC({ id: 2, odooUserId: null, odooUserLink: "unavailable" }),
  ]).state, "an incomplete roster is the weaker claim");
// An unmatched account is NOT hunted for — it has no key that ties it here without guessing.
check("UNMATCHED elsewhere leaves this person NONE", "none",
  call(EMP({ userId: 60 }), [ACC({ odooUserId: null, odooUserLink: "unmatched" })]).state,
  "actionable in the members list, not here");
// An employee with no Odoo user at all still resolves to a usable state rather than throwing.
check("employee with no userId is NONE", "none", call(EMP({ userId: null }), [ACC()]).state, "tolerated, not an error");

// ── R-3c: `client` is ABSENT from the Organization surface, not merely defaulted away from ────────
const ROLES = [{ roleKey: "manager", role: "Manager" }, { roleKey: "employee", role: "Employee" }, { roleKey: "client", role: "Client" }];
const offer = (opts) => (mod ? mod.offerableRoleOptions(ROLES, opts).map((o) => o.roleKey) : ["<module missing>"]);
check("R3c client ABSENT from the org surface", false, offer({ fromOrg: true }).includes("client"), JSON.stringify(offer({ fromOrg: true })));
check("R3c staff roles still offered there", true, offer({ fromOrg: true }).includes("employee") && offer({ fromOrg: true }).includes("manager"));
check("R3c members list still offers client", true, offer({ fromOrg: false }).includes("client"), "provisioning stays possible where clientId lives");

const pad = (s, n) => (s + " ".repeat(n)).slice(0, n);
let pass = 0;
for (const r of results) { if (r.ok) pass++; console.log(`  ${r.ok ? "PASS" : "FAIL"}  ${pad(r.n, 44)} want=${pad(r.want, 10)} got=${pad(r.got, 10)} ${r.note}`); }
console.log(`\n${pass}/${results.length} passed  (node ${process.version})${mod ? "" : "  [module absent — this is the base run]"}`);
process.exit(pass === results.length ? 0 : 1);
