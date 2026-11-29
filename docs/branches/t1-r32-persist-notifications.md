# R-32 — persist notifications (1616)

**Branch:** `t1/r32-persist-notifications` off `main` @ `d0a6854`. **Closes 1616.**

`notifications` was a plain in-memory array. Thirteen deploys have emptied the tray for every user, and
nothing recorded that they had. It now loads from `DATA_DIR/notifications.json` at boot and writes on
every mutation, through `writeStoreFile` — the same boundary every other store uses.

---

## Three premises measured before anything was built

Measuring the premise first is a standing step. All three of these were wrong, and two of them change
what the round had to do.

### 1. A retention rule already existed

> *"Nothing currently deletes a notification, because nothing had to."*

`pushNotification` ended with `if (notifications.length > 200) notifications.length = 200;`. **The count
cap has been there all along.** It never *bound*, because a restart emptied the array long before 200
entries accumulated — which is a different statement from "nothing prunes it".

This matters for the round because the brief's framing ("persisting removes the only thing that was
pruning it") implied a rule had to be invented from nothing. The actual work was smaller and sharper:
keep the existing count cap, add the one rule persistence genuinely creates — **age** — and move both
into a single function so the load path and the push path cannot disagree.

### 2. The automation dedupe was already on disk, not in memory

> *"The dedupe currently relies on `seen` state that also lived in memory — check whether it did."*

**It did not.** `runAutomations` ends `if (changed) saveAutomations();` → `writeStoreFile(AUTOMATIONS_PATH,
automations)`, and `seen` is a field on each rule inside that store. It has been persisted since it was
written. Same for the other sweep that can fire more than once: `runMonthlyEngagements` dedupes on
`eng.generatedPeriods`, persisted through `saveEngagements()`.

Both are proven by restart, not by reading: the `DEDUPE` rows seed each store, boot twice, and assert the
state came back unchanged.

### 3. `runOverdueScan` has no dedupe at all — and never did

The digest push is unconditional. Two scans in a day produce two identical digests, restart or not. This
is **not** caused by persistence and is not fixed here, but persistence makes it *visible* for the first
time: previously a restart erased the evidence.

It does not breach acceptance 4. The scan is not run at boot — `scheduleDailyOverdueScan` sets a timer for
the next 09:00 — so a restart cannot re-fire it. What can is `POST /notifications/scan-overdue`, on demand,
which duplicated before this round exactly as much as it does after.

**Worth its own ticket, stated in both directions:** dedupe the digest on a persisted "last digest date",
or leave it, on the grounds that a digest is a daily summary and firing the scan manually twice is a
request for a second summary. I lean to the second; I have not acted on either.

---

## What was built

**One store, one write path.** `saveNotifications()` is the only function that writes the file, and it
calls `writeStoreFile`. Two call sites mutate the array — `pushNotification` and
`POST /notifications/read` — and both call it. The mark-read route saves only when `marked > 0`, so a
polling client that marks nothing does not rewrite the file on every tick.

**Load before anything can push.** Placed after `backupStoreFile` (the malformed branch needs it — the
same ordering constraint R-25/1550 hit on `roles.json`) and at module scope, so it runs before
`app.listen` and therefore before any route or scheduler. That is asserted at runtime rather than assumed:
the loader records `notifications.length` on entry, splices the file's entries in *after* anything already
there, and logs loudly if it was non-zero.

**`const notifications` is kept, deliberately.** The loader splices rather than rebinds, so every existing
reader and writer keeps pointing at the same object. Rebinding would work today and break silently the
first time something captures the array.

### Retention — the rule, stated

| rule | value | status |
|---|---|---|
| count | newest **200** | **pre-existing**, unchanged, moved into `retainNotifications()` |
| age | **90 days** | **new** — before this round an entry could not get old |

Applied in one function, called on load *and* on every push. A load that prunes writes the result back, so
the file matches memory from that instant rather than from whenever the next push happens.

**An entry whose `createdAt` is unparseable is kept, not dropped.** Retention must never be the route by
which a record is lost because its timestamp is malformed; such an entry still falls off the count cap
normally.

**And this is where mutation grading earned its place.** I first wrote that as an explicit
`Number.isFinite(t) &&` guard inside `retainNotifications`, with a comment explaining why it mattered. The
mutant that inverts it graded **UNTESTED** — no row went red. The cause was not a gap in the matrix: **the
guard was unreachable.** Neither caller can deliver an unparseable date — the loader's per-entry normaliser
repairs `createdAt` before retention runs, and `pushNotification` stamps `new Date().toISOString()`. The
guard was asserting a property the structure already enforced upstream, which reads as a tested branch and
is not one.

Removed. `NaN < cutoff` is false, so the behaviour is identical and now arises from ordinary JS semantics
rather than from a branch nothing can exercise. The mutant was re-pointed at the limb that genuinely owns
the observable property — the normaliser — where it grades PROTECTED. The matrix row was renamed for the
same reason: it had been crediting retention for something the normaliser does.

### Malformed and absent

Absent is a first boot: one log line, no backup, no file written until something happens.

Malformed follows R-25 — **back up, then refuse, and the order is the whole point.** Refusing alone would
be fail-open here, because the next `pushNotification` overwrites the file. The copy is taken first, and
if the copy fails the log says the original is *about to be lost* rather than reporting a clean refusal.

Rows are also repaired individually, so one bad row does not cost the tray. A non-boolean `read` resolves
to **unread** — the conservative direction; the permissive one would silently hide a notification nobody
has seen.

### Three more the diff review turned up, all created by persistence itself

None of these could exist before this round, because there was no file to read.

**The spread was unbounded.** `notifications.splice(pushedEarly, 0, ...clean)` passes one argument per
entry. A large enough file exceeds the engine's argument limit and **throws — at boot, from inside the
function whose entire job is to survive a bad file.** Retention would have discarded everything past the
count cap moments later, so the surplus is now dropped *before* the spread. Exercised with a 200,000-entry
file, which boots clean and lands 200 on disk.

**Duplicate ids on disk.** Two entries sharing an id are marked read together, because
`POST /notifications/read` marks *by id*. Exactly the corruption the sequence-resume fix above prevents,
arriving by a different route. A second occurrence is reassigned above the max; a well-formed file is
untouched.

**A message read from disk skipped neutralisation.** `pushNotification` runs every message through
`neutraliseForLedger` at a derived bound — the long comment above it calls the tray "the fourth record
writer" and exists precisely to close that class. Loading from disk opened a new way in that skipped it,
so a hand-edited or corrupted file was the one route to the tray with no character class and no bound.
**One writer with an exemption is not one writer.** Loaded messages now go through the same call, and a
message the neutraliser changes is counted as a repair like any other field.

### One thing the brief did not ask for, created by persistence itself

**The id sequence has to resume above the highest id on disk.** Left at 1, the first notification after a
restart collides with a persisted id, and `POST /notifications/read` marks *by id* — so marking the new
one read would mark the old one read too. Graded by the `no-seq-resume` mutant.

---

## What could not be driven, and how it is covered instead

**All 26 `pushNotification` call sites are unreachable without Odoo.** Every one sits behind
`hasOdooConfig() && odooBaseUrl().includes(ODOO_TEST_SERVER_HOST)` or behind an `executeOdoo` call. This
was measured by mapping every site to its enclosing route or function, not assumed.

So the save path is exercised end-to-end through `POST /notifications/read` — a real route, a real
mutation, a real write, verified across a real restart. The push site's own save is covered by a **row
labelled STATIC**, which reads the source and asserts the push calls the same single function the runtime
rows proved works. **That row is weaker than the others and is labelled so; it is not a runtime proof.**

---

## A defect in my own harness, found mid-round

The first full run showed a clean-looking picture: the log-based and disk-based rows passed, the tray-read
rows failed. The cause was that the fixture booted `NODE_ENV=production`, the session cookie is
`secure: isProd || COOKIE_SECURE`, and a secure cookie is withheld over plain http. Sign-in returned
**200** and set nothing; every tray read came back 401.

**Six rows read `(body.notifications || []).length` and reported `0`** — a perfectly convincing empty
tray. One of them was the BASE row asserting *"three on disk, and the tray shows none"*, which **passed,
for entirely the wrong reason.**

Fixed structurally rather than per row: every tray read now goes through one helper that raises
*could-not-look* unless the response is HTTP 200 with an array and a numeric `unread`. A failure to look
and a finding do not share an exit code.

Two smaller harness errors, both mine, both fixed: the dedupe row seeded an automation id that
`DEFAULT_AUTOMATIONS` discards on merge (so it measured the default, not the seed), and the first-boot row
asserted `DATA_DIR/backups` was *absent* — the tree's state, not the property I own, and other stores back
up on a first boot. It now asserts no **notification** backup was taken, and reports the offending
filenames rather than a count.

---

## UID 1614 — does this make a per-account `read` harder or easier?

**Marginally harder, and the scaffolding it needs is now built.**

Harder: `read` is now a persisted field, so moving to per-recipient state requires a store migration that
would previously have cost nothing (there was no store). A global `read: true` cannot be attributed to any
account, so the migration has to choose, and the honest choice is `readBy: []` — everyone sees it unread
once — rather than inventing a reader.

Easier, and not trivially: the loader already has a per-entry normaliser, a backup-before-first-writer
path, and a tested malformed branch. That is exactly the machinery such a migration needs, and it did not
exist at `d0a6854`. The id-sequence fix above also matters more for 1614 than for this round — per-account
read state keys on the entry id, and colliding ids would corrupt it silently.

**Not entrenched.** `read` is written in exactly two places and normalised in one.

---

## Runbook — the backup step covers this file, but does not verify it

`cp -a "$D" "$BD"` copies `DATA_DIR` recursively, so `notifications.json` is **in the rollback target**
from the next deploy onward. Confirmed by reading the script, and the STATIC row asserts the file is
written into `DATA_DIR` rather than anywhere else.

**But the read-back verification is a hand-maintained list of two files** — `accounts.json` and
`roles.json` — in both the size-comparison loop and the parse loop. A new store is copied and never
verified, and this is the same shape as the R-8 finding: a call-site *list* where the structure should be
enumerated. **Proposed runbook correction #15: iterate every `*.json` in `DATA_DIR` in both loops rather
than naming files.** Not applied here — the runbook is the operator's.

---

## The identity sweep — two new LEAK rows, and why neither is cleaned

Both R-32 harnesses are in scope automatically (`docs/*.mjs`, R-28). Both register **`addr=0 local=0
seg=1`**, and the matched token is **`mark`** — the English verb, in `mark-read`, on the route literally
named `POST /notifications/read` whose response field is `marked`.

**Named rather than cleaned, in both available directions:**

- *Not* added to `GENERIC`. The checker's own comment warns that widening the filter blinds a channel, and
  `mark` is a given name as well as a verb — adding it would blind the segment channel to a real person.
  Widening a blind list so my own files pass is the wrong direction regardless of the token.
- *Not* renamed in the harness. "Mark read" is the operation's actual name in the route, the response
  field, and the UI. Contorting the vocabulary to satisfy a false positive makes the harness less faithful
  to what it tests.

**So: two seg-only false positives, declared.** The checker was already red at `d0a6854` (92 hits in
scope, per-channel controls passing) and that is UID 1381 / R-24's lane, not this one.

---

## Results

| instrument | result |
|---|---|
| `docs/r32-notification-persistence-matrix.mjs` | **59/59, exit 0** |
| `docs/r32-persistence-mutation.mjs` | **15/15 PROTECTED, exit 0** |

Every limb of the fix is graded: no mutant survives, and each turns red **the specific rows it owns**
rather than reddening the matrix generally. Two grades that were not PROTECTED on earlier passes were both
defects in the *mutants*, and both are recorded in the harness at the site:

- `UNMEASURED ×2` — find strings written with `\n` against a CRLF file matched zero times. A find that
  matches nothing mutates nothing and the matrix stays green, which would grade **PROTECTED and mean the
  exact opposite**. The site assertion is what caught it.
- `WRONG-ROW ×2` — one mutant threw from *inside* the try block it was meant to defeat, so it only changed
  the refusal text; the other named two owned rows when the matrix halts on the first could-not-look, so
  the second could never be recorded.

The BASE rows run `d0a6854:server/index.js`, materialised into `server/` so `__dirname`, cwd and
`node_modules` resolution are identical to the real entry point, and swept on exit.

**The failing state at `d0a6854`, measured against the real base server:**

| | at `d0a6854` | on this branch |
|---|---|---|
| three notifications seeded on disk | tray shows **0** — the file is never read | tray shows **3** |
| a session, a mark-read, a shutdown | the file is **byte-identical** — never written | read state on disk |
| no file present, normal shutdown | **no file is ever created** | written on first mutation |

Every boot ran against a fresh temp `DATA_DIR` with `SESSION_DIR` isolated and `ODOO_URL` pinned to an
unreachable port. Neither Odoo host was contacted; the real store was untouched.
