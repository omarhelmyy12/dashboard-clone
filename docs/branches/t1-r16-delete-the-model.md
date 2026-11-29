# Branch — R-16: delete the gate's model (UID 1465)

**Base:** `main` @ `a560248` (deployed) — fetched and confirmed.
**Branch:** `t1/r16-delete-the-model`. One item.

**Harness:** `docs/deploy-gate-shapes.mjs` — **68/68 on branch, 65/68 at base.**

---

## What changed

The regex is gone. The gate hands `.env` to **dotenv's own `parse`** and refuses on any returned key
matching `R[0-9]+_`. It no longer describes the format; it reads the result.

```
before   sed 's/BOM//g' | grep -oE "^[[:space:]]*(export[[:space:]]+)?R[0-9]+_[A-Z_]+[[:space:]]*="
after    dotenv.parse(readFileSync(envPath))  →  Object.keys(...).filter(k => /^R[0-9]+_/.test(k))
```

The family test is unchanged — that part was never the problem. What is deleted is the gate's private
answer to *"what is a line in a `.env` file"*, which had been maintained separately from the parser that
actually answers it, and had drifted twice, narrower each time, in the direction that lets things through.

**dotenv is resolved from the TREE being gated**, so the gate evaluates the file the way *that tree* will,
falling back to the gate's own repo only so the shapes harness can run against a scratch tree.

**The loader equivalence was re-measured at this tip**, because the whole argument rests on it:
`server/index.js:8` is `import "dotenv/config"`, `dotenv` is a production dependency at `^17.4.2`, the
unit runs a bare `node server/index.js`, and `EnvironmentFile` is empty. No `--env-file` anywhere.

---

## The coupling this creates, stated rather than discovered later

**The gate's behaviour is now defined by the installed dotenv version.** A dotenv upgrade changes what
the gate accepts.

That is the point rather than a side effect: gate and server now move together and cannot disagree about
what a `.env` file means. But it is a real coupling and it should be known. A dotenv major that changed,
say, how `export` or quoting is handled would change what this refuses — **silently, and correctly**,
because the server's behaviour would have changed identically. `docs/deploy-gate-shapes.mjs` is what
would make that movement visible, since every shape asserts what dotenv loaded alongside what the gate
did.

---

## The harness's purpose changed rather than expired

Once the gate *is* dotenv, "gate and dotenv agree" is true by construction and every shape row looks
tautological. **They are not to be deleted on that basis**, and the file now says so at the top:

> Their purpose changed rather than expired: they now assert that the gate **has not been reimplemented
> as a regex**. A future edit that reintroduces text-matching — for speed, to drop the node dependency,
> to avoid resolving dotenv — fails these rows, and that reversion is precisely the regression worth
> catching, because it is how this check drifted twice already.

**Nine parser-only shapes added**, of the kind nobody writes a regex for: a quoted value containing `=`,
a quoted value containing `#`, a key defined twice, an escaped newline in a value, `#` immediately after
a value with no space, a whitespace-only line before the key, an empty value — and two that must **not**
refuse: a watched name appearing inside another key's value, and `R14X_DISABLE`, which merely starts
similarly. Both directions, because a regex written to catch the first seven would plausibly have caught
the last two as well.

---

## The failure mode that replaces the old one

Deleting the model admits a new class: the gate can now fail because the file cannot be read or dotenv
cannot be resolved. **A gate that cannot evaluate the file has not found it clean.** The old gate
reported a missing `.env` as clean, because grep on a missing file is simply empty — "nothing matched"
and "nothing was read" are different facts and now read differently.

| Case | Result |
|---|---|
| watched key, plainest form | refuses, names the variable, and is **not** reported as a read error |
| missing `.env` | refuses, **names the file** |
| `.env` is a directory | refuses as UNREADABLE, distinguishably from NOT FOUND |
| dotenv unresolvable | refuses, listing where it looked |

**Every row asserts on the message, not the exit code.** Mapping any non-zero exit to "refused correctly"
is UID 1466 — it cannot tell a refusal from a crash, and it turned `command not found` into a green row
on the last deploy. Each case must refuse for its *own* stated reason, and the watched-key row is the
must-pass baseline the others are distinguishable from.

### One thing not proven, and not faked

**`dotenv.parse` does not throw on file content.** Measured across an unterminated quote, invalid UTF-8
bytes, a NUL byte, a 200 KB single line, pure garbage and a binary blob — all parse to an object. It
throws only on `null`/`undefined` input, which a successful `readFileSync` cannot produce.

So the gate's parse-failure branch **cannot be reached by writing a malformed file**. The branch is kept
for a future dotenv that does throw, and the harness carries an explicit row saying it is unproven rather
than a fabricated case that cannot occur.

---

## Base comparison — and what it actually shows

**65/68 at `a560248`, 68/68 on branch.** The three that move are the failure modes: a missing `.env` was
refused but not distinguishably, and a `.env` that is a directory **passed the old gate entirely**.

**The shape rows do not discriminate, and that is expected.** R-15 had already made the regex agree with
dotenv on all twenty, and the nine new parser-only shapes happen to be caught by that regex too. So the
shapes cannot demonstrate this change — they exist to catch its *reversal*. Saying that plainly matters
more than a larger delta would: a reader comparing 65 to 68 should not conclude the shapes are what
improved.

---

## What this rehearses — UID 1450

Asked for, so: the authorization version is the same move and it is **harder in one specific way**.

Here the second model could be deleted because a canonical answer already existed in the process —
dotenv was right there, and the fix was to stop paraphrasing it. **For 1450 there is no equivalent
oracle.** Three overlapping lists (`ADMIN_INTEGRATION_MATCHERS`, the in-handler `accountCan` calls, the
`rejectUnless*` helpers) are not paraphrases of a single authority; they are three partial authorities,
and no one of them is the parser.

So "make the scheme ask rather than remember" needs something to ask. The nearest structural equivalent
is **deny-by-default at the router**: a mutating route is refused unless it has declared a capability, so
the question becomes "what did this route declare" and the answer lives in exactly one place — with the
route. That inverts the maintenance obligation the way this change did: forgetting produces a refusal
rather than an opening.

**The cost is different in kind.** This round was one script and a harness. That one touches 56 routes,
needs the capability vocabulary revised first (UIDs 1460/1461/1462 — three routes currently have no
correct capability to name, which is how `manageRoles` came to guard the mail configuration), and its
failure mode during rollout is a working route starting to 403. It wants staging behind a flag that
reports what *would* have been refused before anything is.
