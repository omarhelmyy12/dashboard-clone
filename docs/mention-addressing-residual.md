# Ticket — an @mention that cannot be resolved should not be delivered by name

Raised from the third audit of `t1/settings-admin-only` (§12 of `docs/branches/t1-settings-admin-only.md`).
**Not fixed there:** it changes what an @mention does, and that branch is a gate. This is the write-side
change that closes the last hole in *"a personal notification reaches only the person it was addressed
to"*.

## The state after that branch

A mention resolves the display name to an account id **at write time** when exactly one ACTIVE account
carries the name, and the row is addressed by id from then on. Two cases still store `targetAccountId:
null` and stay addressed by NAME:

1. **the name matches no active account** — a typo, or somebody who has left;
2. **the name matches more than one** — resolution refuses to guess, which is right.

A name-addressed row is read with `addressedByLegacyName`, which requires the name to match **and** the row
to predate nothing: an account that took the name after the row was written does not receive it (the
rename clock, and now the creation stamp).

## What is left, exactly

**Two active accounts sharing a display name both receive a mention of that name.** Neither renamed into
it and neither was created after the row, so no bound excludes either. The mentioner intended one of them.

There is no *silent* growth: the row decays out of the tray after 90 days or 200 entries, applied on every
push and again at load. But unlike the audit ledger's, the tray's name-addressed population is not closed —
every ambiguous or unknown mention mints a new one.

## Proposed change

- **Store an unresolvable or ambiguous mention unaddressed** (no `targetUser` delivery), so it reaches
  nobody personally rather than everybody who shares the name.
- **Tell the person who wrote it.** The route already returns a body; it should say which mentions
  resolved and which did not, so "I @mentioned them and they never saw it" is visible at the moment it
  happens rather than discovered later.
- **Decide what the UI does with a name that matches two people** — the mention picker is the right place
  to prevent the ambiguity, rather than resolving it after the fact.

## How to grade it

The same way the branch graded F1: **drive a real message and read `notifications.json`.** The rows belong
in the `MENTION` class of `docs/settings-identity-and-recovery-matrix.mjs`, which already creates the
ambiguous state (two active accounts named `SIR senior`) and asserts what the write stored.
