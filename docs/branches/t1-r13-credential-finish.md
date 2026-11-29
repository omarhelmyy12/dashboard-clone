# Branch — R-13: finishing the credential backstop

**Base:** `main` @ `e713e00` — fetched and confirmed. One docs-only commit ahead of the deployed
`5c94cad`, as the brief said.
**Branch:** `t1/r13-credential-finish`, pushed the day it was created.
Request: `T1-builder-brief-R13-credential-finish.md`. Six tickets — 1432, 1433, 1434, 1435, 1437, 1438.

Frozen tips checked before and after: `b1ac8d6` · `a20935b` · `cf4d54e` · `dc5b764` · `4455928` ·
`3228e76` — all unmoved.

**Harness:** `docs/credential-finish-matrix.mjs` — **64/64 on branch, 36/64 at base.**

**No credential is printed anywhere in this work.** The harness sets `ODOO_PASSWORD` to a sentinel it
invents, shaped so its raw and JSON-escaped forms differ — the property that defeated three layers of
substring filter on the probe. Every assertion greps recorded output for that sentinel and its encodings.

---

## Line numbers verified at the tip

`SECRET_ENV_KEYS` :37 · `secretForms` :44 · `constructedText` :68 · the write hook :97 · the process
handlers :115 · the leak-probe routes :8281 · the last-resort handler :8342. All as found; none had moved
since R-12, which is itself worth recording — the two previous rounds both cited line numbers that had.

---

## R-1 — `constructedText` is not an allowlist (UID 1432)

**The brief offered two options. I took the second: stop calling it the primary control.** Not because
narrowing is hard, but because narrowing does not work either, and shipping a narrower filter under the
same name would have re-told the same story with a smaller number.

The filter is `[^\x20-\x7E]` — it strips **non-printable** characters, and every encoding of a text secret
is printable ASCII. The audit measured all nine passing through intact, the raw value included.

**Why the tempting repair fails too.** The R-10 probe's filter was `[^A-Za-z0-9 .,:;()\[\]/_@-]`, and it
genuinely did mangle base64 by excluding `+` and `=`. But a hex-encoded secret is `[0-9a-f]`, and a
credential like an API key is usually `[A-Za-z0-9]` — **both survive the narrow filter as well**. It
caught base64 by an accident of alphabet, not by a property.

**The generalisation: no character-class filter can separate a secret from legitimate text, because a
secret has no distinguishing shape.** It has a distinguishing *value*. So the control that does the work
is the write hook, matching against values this process actually holds, and `constructedText` is
documented as what it is — control-character stripping and a length bound, both worth having, neither a
secret control.

**Named honestly in the code**, where the false claim lived. The comment now states what the function
does and says why narrowing was rejected, so the next person does not "fix" it back.

### Both directions, since narrowing was considered

Legitimate diagnostic text — paths, ids, route paths — is asserted to survive, because a filter that
mangles diagnostics makes the log useless and gets widened again by whoever needs it next.

### The honest edge, stated rather than implied

**A secret this process has never held is not caught by value matching, because there is no value to
match.** It is covered only by the constructed-message rule (an error becomes a string we build, never a
serialisation that can reach `err.config.data`), the length bound, and the convention. That is the
residual, and it is the answer to the brief's question about which control handles an unknown secret:
none of the ones added here.

---

## R-2 — the split write and the encodings (UID 1433)

### The split write is the structural one

Two `process.stdout.write` calls, each carrying half. A per-chunk hook inspects each in isolation, matches
neither, and the whole secret lands on stdout.

**Detection alone would not have fixed it.** By the time the completing chunk arrives, the first half has
already been written. So the hook now **holds back** trailing bytes — when, and only when, they are a
prefix of some known form. Ordinary log text ends mid-prefix essentially never, so nothing is delayed in
the normal case; the held region is bounded above by the longest form, which is what keeps a rolling tail
from being a memory leak on a busy stream.

Proven at three different boundaries — halves, thirds, and a split three characters in — so the result is
not a hold-back tuned to one offset.

### Canonical form, not a longer list

`base64` was caught and `base64url` was not, two characters apart. Adding `base64url` to the list would
leave the next variant open, so the matcher now **decodes** instead: percent-decoding, JSON unescaping,
base64/base64url runs and hex runs, applied to `CANON_DEPTH` passes, searching each result for the raw
secret. `base64url` needs no entry — it decodes to the same bytes as `base64`, and so does any composition
of transforms within the depth searched.

**Ten forms, and the tenth is the point.** The nine are the audit's; the tenth — base64url of the
percent-encoded form — was chosen here, after the matcher was written, and was on nobody's list. A
detector proven only against the cases it was built for is proven against a list.

### A defect this found in my own first implementation

The JSON derivation was originally `JSON.parse(`"${src.replace(/"/g, '\\"')}"`)`. It corrupted **exactly**
the input that mattered: in a double-escaped string the quote is already preceded by a backslash, so
escaping every quote again produces `\\"` and the parse throws or yields something else. Measured result:
the double-JSON form passed while all nine others were caught — one row red in a field of green, which is
the only reason it was visible at all. Replaced with a left-to-right scanner, which has no dependence on
what the surrounding text happens to contain.

### The bounds, stated as bounds

Derivation reads at most the first 16 KB of a write and at most 24 encoded runs per pass, to depth 2. The
cheap literal pass always sees the whole text. **A secret encoded three transforms deep, or sitting past
16 KB inside a single write, is not found by decoding** — only by a literal form appearing. That is the
edge of this control and it is written next to the constants.

---

## R-3 — the counter is visible off the stream it suppressed (UID 1434)

**Two sinks, because neither is sufficient alone.** `/health` gains a `credentialWriteBlocks` field:
pollable by whatever already watches the service, but in-memory, so a restart erases it and a block that
fired then rolled over would leave nothing. The audit ledger gains a `security` entry: durable, and the
artefact an operator actually reviews, but nobody polls it. Together they answer both "is this happening
now" and "did it ever happen".

**The blocked text is recorded to neither.** The count and the fact are the signal; the payload is the
thing being suppressed, and writing it to the ledger would move the leak rather than close it. Asserted:
no form of the sentinel appears in `/health` or in `audit-log.json`.

**Two ordering problems, both real.** `appendAudit` and the stores it touches are declared far below the
hook, so during module evaluation they are in their temporal dead zone — blocks are counted immediately
and recorded once there is somewhere to record them, with the `listen` callback draining anything from
boot. And `saveAuditLog` can `console.error`, which re-enters the write hook; without a re-entrancy guard
a failing ledger write would recurse until the stack ran out.

---

## R-4 — two falsified completeness claims (UID 1435)

Both rewritten to describe what the code does:

- the hook's *"if a secret is about to reach stdout or stderr by ANY path, the write is stopped"* — the
  word doing the damage was **any**. It now states the behaviour and names the bounds.
- the allowlist's *"mangled whether or not its exact form was enumerated"* — replaced by the measurement
  that falsified it, and by why narrowing would not have rescued it.

**The lesson is narrower than "don't claim completeness", and worth keeping in that narrower form: the
author disclaimed completeness in the branch document and asserted it twice in the code, in the same
change.** The prose was written to be read by a reviewer; the comments were written while making the thing
work. The discipline has to reach the place where the claim is cheapest to make.

---

## R-5 — a fatal boot error must exit (UID 1438)

**The dividing line is `listen`, and here is how I decided it.**

R-12 made the process handlers non-fatal so one request's unhandled rejection could not take the server
down for everyone. That gain is real and is preserved — asserted directly: after `listen`, a rejection
carrying the secret is scrubbed, logged, and the server still answers.

Applied *before* the server is serving, the same rule produced something worse than a crash. A bad Azure
config throws during module evaluation, the handler swallows it, and the process continues having never
called `listen`.

**Measured at base, and it is not what the audit assumed.** Base does not idle — it exits **0**. Nothing
kept the event loop alive, so Node ended the process cleanly and reported success for a boot that never
served. That is arguably worse than idling: a supervisor configured `Restart=on-failure` sees a clean exit
and does not restart.

So the rule is: pre-`listen`, scrub, say plainly that the process cannot serve, and **exit 1**. Post-
`listen`, scrub and continue.

**Why `listen` and not the severity of the error.** "Fatal" is a judgement, and severity is the wrong axis
— the same `TypeError` is a startup failure at second 0 and one request's bug at second 300. `listen` is
the point where *anything is depending on the process*. Before it, no work is in flight and no caller is
attached, so exiting costs nothing and lets the supervisor act. After it, exiting punishes every other
caller for one request's failure. The question is not how bad the error is; it is whether anyone is
relying on the process yet.

The held stdout tail is discarded rather than flushed on the way out — it is at most one form-length, it
is held precisely because it might begin a secret, and emitting it to save a fragment of a log line is the
wrong trade.

---

## R-6 — the `NODE_ENV` qualifier (UID 1437)

Corrected **in place** in `docs/branches/t1-r12-credential-backstop.md`, as a marked correction above the
original paragraph rather than an edit of it — removing the sentence would hide the mistake that produced
it.

**Every reproduction now reports its mode.** The harness prints `NODE_ENV` at the top of every run and
carries the mode in the row label of every response-shape assertion (`R2[production] truncated: no
DOCTYPE`). It also prints why `COOKIE_SECURE=false` is set, since production otherwise forces a Secure
cookie that loopback HTTP drops, turning every gated row into a 401 — the same class of harness/production
divergence, one variable over.

---

## A vacuity this harness found in itself

Run against base, three split rows and five encoding rows went **green** — because base has no split-write
route and no `b64url`/`hex`/`json2` forms, so the request 404'd or silently fell back to `raw`. **Every
assertion passed while the leak was never attempted.**

That is R-12's unfalsifiable write-hook row returning in a new costume, and it would have been reported as
a clean base comparison. Each provocation now proves it happened before its result counts: the route must
return 200, and for an encoding the probe must *declare* it can emit that form. The probe echoes back the
form it was asked for even when it falls back, so the echo proves nothing — refused rather than guessed.

**Consequence for how base is read.** At base those rows now fail as *not provoked*, not as *leaked* —
base cannot demonstrate its own gap through its own routes, because the route that performs a split write
is part of the fix. The non-vacuous evidence for the gap is the fail-when-disabled runs below, which
provoke the leak on a tree that *has* the probes and then remove the control.

---

## Three defects the fail-when-disabled runs found in this round's own instruments

None of these were found by review. Each was found by running a control's disable token and reading a
result that did not make sense.

**1 — `surface` disabled only half of what it names.** With `R12_DISABLE=surface` the ledger row failed
and the `/health` rows still passed, because the counter kept incrementing and the field kept being
served. A disable token that removes less than its name claims makes the control look like it owns less
than it does, and the run reports 63/64 where the honest number is lower. `/health` now omits the field
under that token, so `surface` removes both sinks.

**2 — the harness died instead of reporting.** With `R12_DISABLE=process` the server dies on the unhandled
rejection, which is exactly what removing the handlers should do. One `fetch` further down was unguarded,
so it rejected, took the harness with it, and the run produced **no rows at all** — not a failure, an
absence. In the loop over all seven tokens that absence read as a blank section, which is easy to skim
past as "nothing to report". **A suite that measures a process dying has to outlive it**, or its
measurement is a crash report. Every request is now guarded, and there is an explicit row recording
whether the server was still alive to be asked.

**3 — the decoder ran on every write.** Not a correctness defect but a real cost: `containsSecret` sits on
the path of every write to stdout and stderr, and derivation was unconditional. A single regex test now
decides whether decoding could find anything at all — a derivation needs a percent sign, a backslash, or a
long run from the base64/hex alphabets, and with none of the three present the decoders can only return
their input. An ordinary log line costs one test rather than four scans and up to 48 buffer decodes.

## Fail-when-disabled — each control, and the rows it owns

`R12_DISABLE` is honoured **only when `R12_LEAK_PROBE=1`**, so setting it alone in a deployment disables
nothing. The env names keep their `R12_` prefix on purpose: `docs/deploy-bundle-gate.sh` refuses a deploy
whose `.env` defines either of them, and renaming here without renaming there would leave the gate
checking for a key nothing sets — a check that cannot fail.

Clean branch run: **65/65**. Each token below removes one control and nothing else.

| Disabled | | What fails, and only this |
|---|---|---|
| `tail` | 55/65 | all three split rows — **the secret lands whole**, `want=false got=true` |
| `canon` | 56/65 | the three COMPOSED forms: `json2`, `b64json`, `b64url_of_uri` |
| `surface` | 62/65 | the `/health` field, the count, and the ledger record — all three |
| `hook` | 36/65 | every encoding row and every split row |
| `process` | 57/65 | the post-`listen` rows, then everything downstream of a dead server |
| `exit` | 64/65 | exactly one row: the pre-`listen` exit code. Post-`listen` survives |
| `handler` | 58/65 | the response-shape rows |

**`tail` and `canon` are the two that matter**, because they provoke the leak on a tree that *has* the
probe routes and then remove the control — so the control is the only variable, which is not true of the
base comparison.

**`canon` owns less than the brief assumed, and the number says so.** Only the three composed forms fail
without it: `base64url` and `hex` are also in the enumerated list, so they are caught either way. The
decoder earns its place on compositions — `base64` of the JSON form, `base64url` of the percent-encoded
form — which is exactly where an enumeration cannot follow, because the set of compositions is infinite
while a list is not.

**`process` turns out to be a secrecy control as well as an availability one.** Without the handlers, the
row `R5 post-listen nothing reached the output` fails with `raw` — Node's own default unhandled-rejection
printer emits the reason, and the reason carries the credential. R-12 justified those handlers on
availability grounds; this measures a second reason they have to exist.

**`exit` at 64/65 is the tightest result here** and the one worth trusting most: removing only the
pre-`listen` exit rule fails only the pre-`listen` row, and the post-`listen` availability property still
passes in the same run. The two halves of R-5 are independent, and the fix to one did not cost the other.

## The mode, measured rather than assumed (R-6 again)

`MODE=development` also gives **65/65**. Stated because R-12's central error was a claim that held in one
mode and not the other: R-13's controls are `NODE_ENV`-independent, and that is now a measurement rather
than an expectation. The mode appears in the row labels either way, so a future reader does not have to
take this paragraph's word for it.

---

## What this is not

It is not a claim that a credential can no longer be printed. It is a set of bounded controls, with the
bounds written next to them, under a convention that still has to be followed — and the convention is
still the primary control for a value this process does not hold.
