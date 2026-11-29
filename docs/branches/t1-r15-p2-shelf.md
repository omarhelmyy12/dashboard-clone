# Branch — R-15: the P2 shelf

**Base:** `main` @ `60f4f90` (deployed) — fetched and confirmed.
**Branch:** `t1/r15-p2-shelf`. Three items: UID 1455, UID 1453, and making 1307/1312 re-derivable.

---

## R-1 (UID 1455) — the deploy gate's model of a `.env` file

`^R[0-9]+_[A-Z_]+=` let five shapes through, each loaded by dotenv as exactly the variable the server
reads: a leading space, a leading tab, `export KEY=`, an indented `export`, and spaces around the `=`.
Anchored with `[[:space:]]*` and an optional `export` prefix. **30/35 → 35/35.**

`docs/deploy-gate-shapes.mjs` feeds each shape to **real dotenv** and to the gate and asserts the two
**agree**, rather than testing the gate against my own idea of a `.env` file — the finding was that the
gate's model was narrower than the parser's, so a fix checked only against my model would reproduce the
same class. The premise is measured too: `import "dotenv/config"`, no `--env-file`, no `EnvironmentFile`
in the unit, so dotenv really is the loader.

Measured as already matching: quoted and single-quoted values, a trailing `# comment`, a multi-line
quoted value, CRLF endings. Loaded by neither: commented-out, lowercase and hyphenated keys.

### R-15b — and then a sixth shape, from an editor rather than a keyboard

A **UTF-8 BOM** on line 1 — what a Windows editor writes on "save as UTF-8 with BOM". Three invisible
bytes sit before `^`, so the anchor matches nothing. dotenv strips them and loads the key. Proven end to
end: one BOM'd line took `/health/__r12_write` and `/health/__r13_split` from 404 to 200 while a control
route stayed 404.

**And a second hole nobody predicted: dotenv strips the BOM at ANY line start, not only the first.** A
BOM before line 3 is loaded just as cleanly. A fix that handled line 1 alone would have closed half the
hole and read as closed — so the strip is global, and both positions are asserted separately.

**UTF-16 is not a hole, and that is measured rather than assumed.** dotenv reads the buffer as UTF-8, so
a UTF-16 `.env` parses to nothing and defines no variable at all. "The gate is blind to a BOM" would
otherwise imply an exposure here that does not exist. **41/41.**

---

## The class-ending fix is not a better regex

**Recorded for the next round rather than done in this one**, because it is a design change and this
round was three small items.

The gate has now drifted **twice**, and narrower each time:

1. It matched `^R12_(LEAK_PROBE|DISABLE)=` — a **name list**. R-14 added `R14_DISABLE` and nobody edited
   the second file. Fixed by matching the *family*, `^R[0-9]+_`.
2. It matched the family but modelled a `.env` line as "key at column zero". Five typed shapes and then
   a BOM slipped past. Fixed by widening the anchor.

Each fix was correct and each left the same thing in place: **the gate has its own model of what a `.env`
file is, expressed as a regex, and that model is maintained separately from the parser that actually
reads the file.** Every drift so far has been in the same direction — the gate's model narrower than
dotenv's — which is the direction that lets things through. That is not a coincidence: a regex written
from examples covers the examples someone thought of, and a parser covers the format.

**The fix that ends the class is to delete the model.** Do not match `.env` text at all: hand the file to
dotenv, ask what it loaded, and refuse if any key it returns matches the watched family. The check then
inherits every rule dotenv has — BOM handling, `export`, quoting, multi-line values, comments, whatever
version 18 adds — because it is no longer describing the format, it is reading the result.

The shapes harness stays either way. It becomes the proof that gate and parser agree, which is cheap once
they are the same code path, and it is what would catch the change if someone later reintroduces a regex.

**The reason to write this down now**: the next drift will look like the last two — a shape nobody
thought of, one more character class, another green run. The correct response to a third instance is not
a third patch.

---

## R-2 (UID 1453) — `clientName` is write-once, not a neutralisation gap

**No route writes `clientName`.** It is set once at engagement creation as `clientName: lead.name` inside
`recordPendingEngagements`, where the lead is read back **from Odoo**, reached through the CRM lifecycle
path. It never comes from a request body.

So the ticket is *"`clientName` is write-once at creation, sourced from Odoo"* — the alternative outcome
the brief anticipated — rather than a store the neutralisation misses. `PUT /engagements/:id` returning
200 without touching the field was measured in R-14b, and that red row was the evidence.

**Limit:** the trigger path is traced by code-read, not driven. Driving it needs a mock returning a lead
with a hostile name and an onboarding stage, and that is not built.

---

## R-3 — 1307 and 1312 re-derivable

The **1307** rows were already behavioural: a fake-flag payload denied and `🏴󠁧󠁢󠁳󠁣󠁴󠁿` surviving, both driven
through the wire to the store. Both directions, because a validator that denies everything passes the
first row alone.

The **1312** rows were source greps, which cannot tell a working escape from a broken one. The marker
primitives are extracted to `server/activity-marker.js` and imported by both the server and the harness.
Testing a re-implementation would prove the test's copy behaves; **one module is the only arrangement
where a green row is about the code that runs.**

Seven rows, including the one that matters — a duplicate key is a parse failure, because last-key-wins
was the *mechanism* of the forgery — and a control asserting a clean marker still parses, or the
duplicate-key row passes for free.

**Limit:** these rows cannot run at `60f4f90`; the module they import does not exist there, so the import
throws rather than failing cleanly. The escape behaviour itself was proven base-vs-branch in R-14
(12/28 → 28/28).
