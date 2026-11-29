# Branch — R-18: the reporter and the haystack

**Continued on `t1/r17-value-extractor`**, fix-forward from `3657122`. `main` is `6677bc4` and this
branch is on it.

**Harnesses:** `deploy-gate-values.mjs` **85/85** · `deploy-gate-shapes.mjs` **68/68**.

---

## R-1 — the sentinel could not exhibit the class (UID 1480)

Done first, and proven first.

`Sent1nel-Cred-Value-2026-it's-here` contains **no character a bundler must escape**. Measured:
`JSON.stringify(S).slice(1,-1) === S`, 34 chars both ways. So the bundle held the raw value verbatim, the
premise row passed trivially, and **no number of added shapes could ever have surfaced the encoding
class** — the subject was not encodable.

A harness can only find defects its fixture can exhibit.

New sentinel: `Sent1nel\Cred-`+"`"+`V${a}lue-2026-it's-here`. The **backslash** is the one that is measured;
backtick and `${` are cheap additions and are **not** claimed as separately proven.

**Proven failing at `3657122` before the gate was touched** — every shape's `gate REFUSES` row went red
with a recoverable credential in `dist/`. That ordering is what makes R-2's green meaningful.

---

## R-2 — the encoded haystack (UID 1479)

The needle was dotenv's **decoded** value; the haystack is the artifact's **encoded** bytes.

**Verified against the real bundler**, esbuild 0.25.12 at Vite 6 settings, all four combinations:

| | raw value present | escaped form present |
|---|---|---|
| `minify=false charset=ascii` | no | **yes** |
| `minify=false charset=utf8` | no | **yes** |
| `minify=true charset=ascii` | no | **yes** |
| `minify=true charset=utf8` | no | **yes** |

The gate now searches **both** forms — raw and `JSON.stringify(v).slice(1,-1)` — because a value can reach
the bundle raw (copied as data) or escaped (inlined as a literal), and searching only the emitted form
trades one blind spot for another. The refusal message names which form was found.

**Recoverability, not presence.** The fixture reconstructs the credential from the emitted literal rather
than asserting a substring appears — that reconstruction is what makes it a leak. The dirty state is
produced *by esbuild*, so the bytes on disk are the bytes a real build writes; a hand-rolled emitter
produced three phantom findings for the auditor and is not used anywhere here.

### `:98` is now true

`CHECKED   the value was loaded, scanned, and is absent from the artifact` — it now means what it says,
for the encoding esbuild produces. **The bounded version, stated rather than implied:** it is absent in
its decoded form and in the form this bundler emits. A different bundler, or a transform that re-encodes
further (base64 in a data URI, say), is not covered and is not claimed to be.

---

## R-3 — the lost FAIL (UID 1476)

`printf … | while` runs the loop in a **subshell**, so `bad()`'s `FAIL=1` was set in a child and discarded.
A row printed `FAIL S3_SECRET 1 OCCURRENCE(S) … STOP, and rotate it` and the script still ended
`BUNDLE GATE: PASS`.

`done <<< "$VAL_OUT"` keeps the loop in this shell and closes both arms. **The compensating `grep` is
deleted** — it modelled a key name as `[A-Z_]+`, which is a regex describing this script's *own* output:
the same defect one layer further out, and it covered one of the two bad arms.

Proven behaviourally with a watched name containing a digit: the `FAIL` row prints **and** the gate exits
non-zero **and** it does not say PASS.

**Unreachable with today's seven names** — and the triggering edit is *adding a credential to the watched
list*, which looks entirely safe.

---

## R-4 — one invocation, one policy (UID 1477)

The two `node -e` blocks could not disagree about content, but they disagreed about **anomaly policy**:
one stderr line from a `NODE_OPTIONS` preload made the value block refuse while the switch block
tolerated it via `tail -1` and passed. One file, two verdicts.

Now **one invocation** answers both questions from one parse. The policy, stated once and applied to
everything the block returns:

> Any line outside the expected grammar **refuses**. Not tolerated, not filtered away. An evaluator that
> emitted something unexpected has not been understood, and a gate that shrugs at output it cannot parse
> is "could not check, reported clean" again. `2>&1` is kept so a stray stderr line reaches the test
> rather than vanishing.

**No `dist/` now refuses** rather than printing `NOTE … name check skipped` and ending `BUNDLE GATE:
PASS`. A bundle gate with no bundle has checked nothing.

---

## A regression I introduced, caught by the other harness

Deleting the second node block **took R-16's `NOT FOUND` / `UNREADABLE` messages with it**, and
`deploy-gate-shapes.mjs` went from 68/68 to 65/68. A missing `.env` and an unreadable one collapsed into
one message.

Restored in the unified block. **This is the concrete reason both harnesses must run against this
script**, and why "the rebase applied cleanly" was never the same as "the merge is right" — the two cover
different sections and each is blind to the other's.

A second, smaller one: `PRESENT:$PROBE_VARS` lost the space R-16's harness asserts on. One character, one
red row, found by running it rather than by reading it.

---

## The fifth instance — said rather than fixed quietly

The brief asked. Every weakness in this gate has been **in what surrounds the parsing**: a regex
describing the node block's own output, an assumption about the artifact's encoding, two blocks
disagreeing about unexpected output, a sibling on the wrong marker. **Here is a fifth, and it is mine:**

**The harness's own fixture was the model.** UID 1480 is not a defect in the gate at all — it is a defect
in the thing that certifies the gate. The sentinel was a model of "what a credential looks like",
maintained separately from what credentials actually are, and it was narrower. Same direction as every
other drift on this project: narrower than reality, in the direction that lets things through.

That makes the pattern broader than "the gate keeps models". **The test kept one too**, and a fixture
that cannot exhibit a class certifies its absence just as confidently as a gate that cannot see it. Four
rounds hardened the parser; the fixture had never been examined.

**What I would take from it:** when a control and its test are both written by the same hand in the same
round, the fixture inherits the author's model of the threat. The check that would have caught this early
is cheap — *can this fixture even represent the failure I am claiming to exclude?* — and it is not a
question any amount of adding shapes answers.

---

## Stated as limits

- **The bundler coverage is esbuild at Vite 6's settings**, measured across minify × charset. Another
  bundler, or a further transform, is out of scope and not claimed.
- **Backtick and `${` are additions, not proofs.** Only the backslash is measured as defeating the old
  search.
- The gate runs **from the repo**, never the deployed tree — `docs/` is not in the artifact.
