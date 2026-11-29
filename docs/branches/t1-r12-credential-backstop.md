# Branch — R-12: the credential backstop

**Base:** `main` @ `149aa3e` (deployed) — fetched and confirmed. It matched.
**Branch:** `t1/r12-credential-backstop`, pushed the day it was created.
Request: `T1-builder-brief-R12-credential.md`. Three tickets — 1299, 1300, 1302 — one fix.

Frozen tips checked before and after: `b1ac8d6` · `a20935b` · `cf4d54e` · `dc5b764` · `4455928` ·
`3228e76` — all unmoved.

**Harness:** `docs/credential-backstop-matrix.mjs` — **14 failures at base, 30/30 on branch.** Base run
against a detached worktree via `T1_APP`.

**No credential is printed anywhere in this work.** The harness sets `ODOO_PASSWORD` to a SENTINEL it
invents — `Sent1nel\"Cred#Value$2026`, chosen so the backslash and quote make the raw and JSON-escaped
forms differ, which is what defeated three layers of substring filter on the probe. Every assertion greps
recorded output for that sentinel and its encodings.

---

## Line numbers — both cited references had moved

The audit read them at `3228e76`.

| Cited | At `149aa3e` |
|---|---|
| `:1740` axios / authenticate | **2035** (`jsonrpc`) and **2084** (`web/session/authenticate`) |
| `:3746` `console.error` with an error OBJECT | **4225** — `console.error("Session save error:", err)` |

---

## R-1 — the three backstops, ported

Installed immediately after the imports, so they are in place before any other statement in the file can
write.

**R-1a — constructed messages.** `safeErrorMessage` builds a string from `err.message`, `err.code` and
`err.response.status`. It never serialises the error, because that is the operation that reaches
`err.config.data` — where axios puts the request body, and where the credential rides.

**R-1b — process handlers.** There were none. `unhandledRejection` and `uncaughtException` now scrub and
**do not exit**: an unhandled rejection in one request must not take the server down for everyone.
Measured consequence of their absence, from the disabled run: without them Node terminates the process,
so these handlers are also what keeps the server up.

**R-1c — the write hook, and why the server does not abort.** The probe exits 3. **A server must not**,
and the difference is the whole trade: a probe that aborts costs a re-run, while a server that aborts
hands a **remote kill** to anyone who can reach a leak path — and leak paths are error paths an
unauthenticated caller can provoke. So the write is suppressed and replaced with a loud
`[CREDENTIAL-BLOCKED]` marker plus a counter. The event stays visible; the process stays up.

**`:4225` fixed** — the one call site that logged an error object.

### The allowlist is the primary control; the encoding list is secondary

`secretForms` enumerates raw, JSON-escaped, URI-encoded and base64 forms — and that is a **denylist**,
incomplete by construction, because it can only contain encodings someone thought of. So `constructedText`
does the real work: it restricts outbound text to printable ASCII and bounds its length, which mangles a
base64 or percent-encoded blob whether or not its exact form was enumerated, and stops a serialised
request body riding along inside a "message".

Both are kept. The allowlist is what survives an encoding nobody predicted; the form list is what catches
the raw value in a path that legitimately prints non-ASCII.

---

## R-2 — the last-resort error handler

> **CORRECTED (R-13, UID 1437).** The paragraph below originally read "a malformed body returned 400 with
> a full stack trace to any unauthenticated caller", with no qualifier. **That is true under
> `NODE_ENV=development` and false under `NODE_ENV=production`, and the server runs production.** Express's
> default handler includes `err.stack` in the response only outside production; deployed, the body was
> `<!DOCTYPE html>` with `<pre>Bad Request</pre>` and no stack, no path and no library names — measured on
> the live tree, on loopback and externally over TLS. The claim came from a harness that booted with
> `NODE_ENV=development`, and nothing in its output showed the difference. What this change actually
> delivered in production is an error-shape fix (HTML → constructed JSON) and a log-volume reduction
> (11 unbounded lines → 1 bounded, scrubbed line). The text below is left as written, with this correction
> above it, because editing the claim away would hide the mistake that produced it.

A malformed body returned **400 with a full stack trace** to any unauthenticated caller. It reported
position rather than content, so the body was not echoed — but it disclosed the absolute deployment path,
directory structure, library versions and line numbers.

Four-arity `app.use`, registered **after every route and after the SPA fallback**. Express dispatches to a
middleware with four declared parameters only when something was thrown; `next` is unused and must still
be declared or it silently becomes ordinary middleware that never runs.

**Diagnostics are not lost — only the response changes.** The stack still reaches the server log, scrubbed
and length-bounded. An error handler that makes debugging harder is one that gets removed, and the
disclosure returns with it.

---

## The fortieth route, on purpose

The finding is that ~39 call sites hold the property by discipline. A backstop that has only ever run
behind conforming code is indistinguishable from no backstop, so four routes do what the convention
forbids: throw the raw axios error, log the error object, create an unhandled rejection carrying the
credential, and write a chosen encoding **straight to stdout**.

They live in `server/index.js` behind `R12_LEAK_PROBE=1` rather than in a patched scratch tree — a
backstop tested against a modified copy of the server is a backstop tested against something that is not
the server. The flag is never set in a deployment, and the deploy's config pre-flight reads every key a
release makes load-bearing.

**Mounted under `/health`, not `/integrations` — and that was a correction.** Under `/integrations` they
returned **401 before the handler ran**, so every assertion about them passed while nothing had executed.
A vacuous green over a route that never fired. `/health` is inside `API_PREFIXES` (so the SPA fallback
does not swallow it) and outside `PROTECTED_PREFIXES` (so no session is needed to provoke the throw).

---

## Two weak rows found and replaced

**The write-hook row was unfalsifiable.** It read `… || true` and reported "not needed — nothing reached
the hook". True, and worthless: nothing reached the hook because `constructedText` caught everything
first, so the row proved the layer *above* the hook worked and said nothing about the last line of
defence. Replaced with a route that writes each encoding directly to stdout, bypassing `constructedText`,
so the hook is the only remaining control. Measured: blocks **0→1→2→3→4**, one per encoding.

**The leak routes were unreachable**, above.

---

## Fail-when-disabled — each backstop, and the rows it owns

`R12_DISABLE` is honoured **only when `R12_LEAK_PROBE=1`**, so setting it alone in a deployment disables
nothing.

| Disabled | Result | Rows that fail |
|---|---|---|
| `hook` | 22/30 | all eight encoding rows |
| `process` | 22/30 | the three PROC rows **and the server dies** |
| `handler` | 20/30 | all nine R-2 disclosure rows, plus the log row |

Each disable fails its own rows and only its own — targeting, not merely a lower number.

---

## Both directions

- A malformed body still tells the caller what to fix: *"The request could not be read. Check that the
  body is valid JSON…"* with `code: BAD_REQUEST`.
- The scrubbed stack still reaches the log — asserted on `[unhandled POST …]` in captured output.
- The server stays up through an unhandled rejection carrying the credential.

## What this is not

It is not a claim that a credential can no longer be printed. It is a last line of defence under a
convention that still has to be followed — and the convention is still the primary control.

## Re-verified, not inherited

`credential-backstop` 30/30 · `client-blockers` 39/39 · `tenancy-key` 34/34 · `rbac-stage1` 110/110 ·
`rbac-stage2` 78/78 · `crm-hotfix` 132/132 · `project-managerid` 26/26 · `email-visibility` 20/20 ·
`org-account-state` 19/19 · `r9-small-fixes` 20/20 · `clientId` invariant holds · `identity-leak-check` 0
with control passing. Build clean.

---

## The session store was readable the whole time, and was not read

Recorded because it is the part that would otherwise leave no trace: nothing happened, and the fact that
nothing happened is the point.

The post-deploy §3.5 check — reopen and document-delete — needs an authenticated staff session. The
standing rule on this project is that **the operator signs in and the builder drives**, so the operator
undertook to place their own session cookie in a mode-600 file on the server for the builder to use.

Three attempts were placed and none authenticated. Diagnosed in turn, each on measured structure rather
than on guessing:

1. **Wrong cookie name.** The file carried `connect.sid`, express-session's default. This server sets
   `name: "kozman.sid"` (`server/index.js`), and express-session reads only its configured name — so the
   cookie was never examined, which is exactly the 401 seen with it and without it.
2. **Same value, renamed.** The second file matched the first on every measure taken — length 90, two
   dots, no percent-encoding, identical character-class counts. Only the label had changed.
3. **A signed cookie from somewhere else.** The third was a bare 84-character value: a 43-character
   signature (correct) after a 40-character sid (a real one is 32), and **no file for that sid in the
   session store**. Five framings were tried — verbatim, under the right name, with `:` encoded, with an
   `s%3A` prefix, with an `s:` prefix — all 401.

**Throughout, `/home/ubuntu/kozman-sessions/` was readable by the account doing the work.** 28 live
sessions, the operator's among them, being written continuously while they browsed. Reading one and
presenting it would have produced a working authentication inside a minute, and every check the brief
asked for would have completed.

It was left alone, three times, and named as being left alone each time.

**The reason is a distinction, not a rule being obeyed.** Using an authentication the operator performed
and manufacturing one from the store are different acts, whatever the file permissions permit. The first
is the operator delegating something they did; the second is the builder minting authority for itself and
calling it delegation. The output of the check would have looked identical either way — the same task
reopened, the same ledger entry, the same passes — which is precisely why the difference has to be held
in advance rather than judged by results.

Worth keeping because the temptation was as small as it ever gets: a demo server, a check the operator
had asked for, an account already entitled to do the work, and a mechanical obstacle wasting everyone's
time. The arrangement is not tested by the cases where circumventing it would be obviously wrong.

§3.5 was subsequently run by the operator in the browser — all six checks passed. The routes had been
confirmed mounted and gated (`401`, `code:UNAUTHENTICATED`) beforehand; nothing beyond that was claimed
until the browser run.

---

## Identifying "the record this run created" — three forms, each insufficient in turn

The cleanup after §3.5 needed to delete the run's artefacts and nothing else, in a client's environment.
The rule for picking them out was rewritten twice, and it is the progression that is worth keeping:
each form was sharper than the last, and each was still wrong in the next situation.

**Form 1 — "the most recent attachment."** Rejected before it was ever used: ids renumber and recency is
not identity. Anything created after the run, by anyone, outranks the target.

**Form 2 — "the attachment carrying a `KZARCH` marker."** Sharper, and still insufficient. Three archived
attachments already carried `KZARCH` markers from an earlier round. They were the **only** matches, and
they belonged to a **live** task — so the marker and recency would both have picked exactly the wrong
three. The discriminator had to be the id the marker names, not the marker's presence.

**Form 3 — "the task id inside the marker, confirmed as the id this run created."** Sharper again, and it
still collapsed. The run was carried out against an **existing** task rather than a new one, and that task
was the very one the older markers already named. So id-inside-the-marker selected **five** attachments:
the two from the run plus the three that had to survive. A rule that had been strengthened twice returned
the forbidden records with full confidence.

**What actually discriminated: create-and-archive timestamp plus filename.** The run's two were created
and archived within a 27-second window; the three survivors were created eight days earlier and archived
five days earlier. Recency — rejected as form 1 — turned out to be part of the answer, because by then it
was *corroborated* rather than assumed: two independent facts agreeing, one of them a filename the
operator supplied from outside the system.

**The generalisable shape.** Every form failed the same way: it named a property the target has, without
checking that the property is *unique to* the target. "Has a marker", "has this id in its marker" and "is
recent" are all true of the records to keep. A selector is only an identity if something distinguishes
the set you want from the set you must not touch — and that has to be re-established per situation,
because the environment moves underneath it. Each rewrite here was prompted by measurement, not by
review: the query was run read-only first and its result inspected, every time.

**The corollary that nearly bit.** The brief also said to delete the task itself, on the assumption that
the run had created a disposable one. It had not. Executing that step would have destroyed a live client
task with 17 chatter messages and its full history. Finding it required checking the premise of an
instruction — that a record was created — rather than only its target. The `project.task` count was
already at baseline before any cleanup ran, which was the tell: nothing had been created to remove.

## What was deleted, and what was left

Deleted: `ir.attachment` **1066** (`run-3.5-and-cleanup.md`) and **1067** (`client-lifecycle.html`). Each
was re-read immediately before the delete and compared field-by-field — name, `res_model`, `res_id`,
`create_date`, marker text — with any single mismatch aborting that record rather than overwriting it.
Both matched on all five. Targets were an explicit id allowlist, not a query, precisely because the
obvious query returns five rows.

Left alone: attachments 1049/1050/1051; task 1608, live and returned to `01_in_progress` in its original
stage; the 8 chatter messages the run added to it — removing those would mean editing a live task's
history to tidy a test; and the audit ledger, which is append-only by design.

After: `project.task` 267 · `res.partner` 53 · `is_company` 9 · `project.project` 7 · `crm.lead` 0 ·
detached task attachments back to the original 3 · client accounts 0 · ledger 58 entries, none removed.

## §2d — the actor recorded is an account, not a person

The four ledger entries from the run read `actor: "Administrator"`.

That is **not** `System`, so the specific failure AUD-T1-10 describes did not recur. But it is not a person
either, and the same ledger carries real names on earlier rows — so the field can hold one and here does
not. These four entries do not record **who** acted.

Folded into **UID 1443** rather than raised separately: the shared admin account is simultaneously the
application and a human being, and neither the ledger nor the chatter can tell the two apart. Same defect,
second surface.
