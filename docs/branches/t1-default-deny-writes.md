# T1 — default-deny on writes: retire the property instead of improving the enumerator

Branch `t1/default-deny-writes`, from `main` at `72c1d5c` (after the Settings merge). **Built by this lane;
audited twice by others; merged to `main` by fast-forward with the commit that carries this correction.**
The second audit's candidate patch is **not** part of the merge (§0).

| commit | what |
|---|---|
| `77155ed` | first push: a write backstop for scoped staff, derived from `ROUTE_AUTHORITY` |
| `915c710` | the reissued brief answered: public/unbuilt, the seven templates driven, the design comparison |
| `c239dfc` | **five fail-open forms closed** that the operator's "cannot fail open" condition surfaced |
| `b43d1e7`, `fd28a85` | the positive drive for signed-out callers and clients, the eight-subject drive, the sweep; **audited: merge once one boundary is closed** |
| `6b7a1c9` | **the verbs:** every method but GET, HEAD and OPTIONS is a write; HEAD gets the GET's read check |
| `43782ed`, `1eb81e8` | the verb and HEAD rows, two new mutants, a preflight row in the positive drive |
| `fb5c7fd` | the record for the verb round |
| `1229c81`, `0c6da8c` | the second audit (on `claude/new-session-uubzzo`): **merge**; refuted the old claims 3 and 4 of §0 |
| this commit | the record corrected: those two claims removed, and §0 restated as the property that holds |

---

## 0 — A miss on a write means DENIED, by declaration key

That is the property this round delivers, and the next round starts from it, not from the shorter "a miss
means DENIED". **A write** is every method except GET, HEAD and OPTIONS. **A miss** is a write the router
will not dispatch to the one registration of a key declared in `ROUTE_AUTHORITY`. **By declaration key**
means the check compares `METHOD path`, not handlers: a different handler registered at a declared key, in
place of the declared one, is the declared route as far as the check can tell (below). The read side still
asks an open question, whether the path is on a list, so the sentence is not true of reads.

**Claimed** (each with its evidence in §8):

1. **Undeclared paths are refused.** Any request under the guarded prefixes whose method is **not GET, HEAD
   or OPTIONS**, from any caller but a firm-wide account, is refused (`403 SCOPE_FORBIDDEN_WRITE`) unless the
   router will dispatch it to **the one registration of a route declared in `ROUTE_AUTHORITY`**. It makes no
   difference which form the write was registered in, **or under which verb**.
2. **HEAD gets the GET's read check.** Express runs the GET handler for a HEAD, so a HEAD the read check
   would refuse as a GET is refused, and the handler does not run.
3. **Legitimate writes still work**, for scoped staff, clients and signed-out callers, judged on their
   effects, including the CORS preflight a browser sends before a JSON write (§8).

**Removed after the second audit, which refuted both:** the claim that a shadow at a declared path is
refused whatever its form, and the claim that no misclassification lets a request through. Both are false
for a handler swapped in at a declared key (first item below). The forms listed in §6 and §7 are still
refused, as measured there.

**Not claimed, and recorded as such:**

- **A handler swapped in at a declared key gets through.** Replace the declared registration, with another
  registration under the same verb or with an Express `app.all()`, and the replacement is the one
  registration of a declared key: every test in §5 passes. The second audit measured a same-verb
  replacement of `POST notifications/read`: scoped staff got 200 and the mail host on this branch, on the
  base, and with the auditor's candidate patch applied.
  - **It is not an authority bypass.** The route-authority registry installs the declared route's own
    boundary on any layer whose key matches (§10), so the replacement sits behind the same check as the
    route it replaced. A scoped account without `signoffMonthlyClosing` got `403 CAPABILITY_DISABLED` from an
    `app.all()` over `closing-signoffs`. The leak is a handler swapped in on a route the caller could
    already reach.
  - **At boot** (measured for this correction, predictions written first): a same-verb replacement prints
    `0` on both startup lines. An `app.all()` replacement is named on both, but for its extra verbs
    (`28 undeclared write verb(s)`, and `undeclared 3` in the route-authority census), not as a
    replacement of the POST.
  - **The auditor's candidate patch is not merged.** It refuses a layer that also answers undeclared write
    verbs. That closes the `app.all()` case and not the same-verb one: it narrows the problem without
    closing it. A key cannot tell two handlers apart; closing this needs the check to confirm the dispatched
    layer IS the one the registry installed the boundary on. That is for a later round.
- **Reads are outside this round.** The staff read check asks whether the path is on `STAFF_READ_ALLOWED`,
  so a rogue GET at a listed path is reached. The second audit planted GETs at `roles` and `data`: scoped
  staff received the mail host, on this branch and on the base. The harm that started this round
  reproduces there with GET instead of POST. Not measured by this lane.
- **Middleware on an already-declared path is NOT covered.** It is a gap, not a covered case, and has its
  own section (§9). The matrix keeps rows that WANT that leak.
- **Firm-wide accounts are exempt**, and that needs looking at again once round 1b lands (§10).
- **Writes outside the guarded prefixes are outside this backstop's scope.** One matrix row wants that
  leak too (§10).

## 1 — Why this round exists

A guarded-route list was replaced by a parser; **the parser missed a form**. The parser was replaced by
asking the router; **the router walk missed a different form**, and its own traversal control tested four
shapes and not that one. An unguarded Settings route injected in the missed form was absent from both views
of the route dump, the boot census printed `undeclared 0`, the guarded-set suite reported green — **and a
non-Administrator POSTed it and received the mail host.**

**A fourth enumerator would miss a fifth form.** So this round does not improve the thing that lists what
to guard. It adds a default-deny where a guard can be forgotten.

## 2 — The position before (`72c1d5c`)

`staffScopeDeny`, mounted over `/integrations` and every `PROTECTED_PREFIXES` entry, was a default-deny
backstop for **reads** only: a non-firm-wide account's GET is refused unless it is on `STAFF_READ_ALLOWED`.
Its fifth line was `if (req.method !== "GET") return next();`. **So writes had no backstop at all.** The same
inversion already existed for clients (`clientDefaultDeny`, `CLIENT_ALLOWED_ROUTES`); writes were the one
axis without it.

## 3 — What was established before anything was built

- **71 non-GET routes**, all inside the guarded prefixes (70 under `/integrations`, 1 under `/nexora-ai`).
  No mutating route lives outside them. `ROUTE_AUTHORITY` and the router agree 71/71 in both directions.
- **Seven role templates lack `firmWideAccess`**: `staff_basic`, `staff_senior`, `staff_oversight`,
  `operations_manager`, `crm_executive`, `brand_partnerships`, `business_operations`.
- **56 of the 71 are reachable by at least one of them today**, and 29 are refused only by a capability the
  operator can grant from Settings. A hand-written list would have broken 31 route patterns and frozen
  every future grant.
- A claim from that enumeration was corrected before it misled: *"every route already has an authority
  boundary installed, so a backstop is nearly worthless."* The census that says so is computed from the
  same walk that missed the injected route. **A completeness claim computed from an enumeration cannot
  certify it.**

## 4 — The operator's decisions

- **Derive the allowed set from `ROUTE_AUTHORITY`**, not a hand-written list (2026-09-21).
- **Keep asking the router** (2026-09-21), over matchers compiled from the keys. The measured comparison is
  in §11. In the operator's words: matching an incoming path against the declared set "cannot tell a
  declared route from a rogue handler registered at the same path, so shadows would leak"; asking the router
  refuses them before the rogue handler runs, "and when it's wrong it refuses loudly rather than letting
  something through. That is the property a default-deny exists for." The brief prescribed the mechanism;
  the requirement is what binds. The second audit found where that holds: asking the router tells a rogue
  registered BESIDE the declared route from the declared one, but not a rogue that REPLACES it at the same
  key (§0).
- **Record the middleware gap and ticket it; no response filter** (2026-09-21). "For writes, the damage is
  usually the change, not the response. A filter that replaces the response after the rogue handler has
  run leaves the change in place and tells the caller it was refused."
- **The middleware census passes** (2026-09-21), under the property as stated in §9 — see there for why the
  first wording of that test must not be reused.

## 5 — The check, exactly (`6b7a1c9`)

`staffScopeDeny` (server/index.js:3129), mounted at :3153 and on each protected prefix:

- **What is a write:** every method **except GET, HEAD and OPTIONS** (`READ_METHODS`, :3098). The write
  methods are deliberately not listed. The set used to be four verbs, Node delivers 35, and Express 5 routes
  all of them but CONNECT, which Node hands to a `connect` event the server does not listen for (measured by
  the second audit). The next verb nobody listed would have been the next leak (§7, the sixth form).
- **Who:** every write **except a firm-wide account's**: scoped staff, clients, and callers with no account.
  On a public path (sign-in, reset, invite) `requireAccount` is skipped, so nobody there has an account, a
  signed-in member of staff included.
- **Reads:** GET **and HEAD** meet the staff read allowlist, because Express runs the GET handler for a HEAD.
  OPTIONS passes: the CORS preflight answers it before this layer, with no work and no data (§9).
- **What passes** (`landsOnDeclaredWrite`, :3100), all of:
  1. walking the top-level router stack with the **router's own two tests, in the router's order** —
     `route._handlesMethod(method)` and `layer.match(path)` — the first route layer found is the one the
     router will dispatch to;
  2. that route is not a `route.all()` registration (its methods record names no verb);
  3. its path is a string (an array or a RegExp cannot be named by a declared key — and a one-element array
     would stringify to one);
  4. `METHOD path` is a key of `ROUTE_AUTHORITY`;
  5. **exactly one** top-level route layer has that path string and handles that method.
- **Anything else is refused** with `403 SCOPE_FORBIDDEN_WRITE`. A declared write passes straight to its own
  capability or ownership boundary, unchanged.
- **Two startup lines, both printed positively with their counts:**
  - `[default-deny] writes: every request … whose method is not GET, HEAD or OPTIONS … must reach the one
    registration of one of 71 declared route(s) … HEAD gets the GET's read check.` (:12663)
  - `[default-deny] boot: N write registration(s) no non-firm-wide write can pass: …` (:12856). This names
    every `route.all()`, every array or RegExp write path, and every key registered more than once. Since
    the verb round it also names every undeclared write under a verb the route-authority census does not
    count: that census counts only POST, PUT, PATCH and DELETE (`MUTATING_METHODS`), so such a
    registration was otherwise invisible at boot.
  - **A clean boot prints `0`** (measured on `6b7a1c9`).

## 6 — Why deciding at request time does not share the route dump's blind spots

The route dump also "asked the router", and it missed path-mounted middleware, chained definitions, array
paths, regular-expression paths and mounted sub-routers. **Its question was OPEN: "which routes exist?"** To
answer it, it listed each top-level layer by what that layer records about itself. Each missed form records
itself differently: middleware has no route, a sub-router keeps its routes in a nested stack, an array or
RegExp path is not a string, and a chained definition puts several verbs on one layer. A form it did not
understand was a route it never listed, and a route nobody listed was a route nobody guarded. **A miss meant
ALLOWED.**

**This check asks a CLOSED question, per request: "will the router dispatch THIS request to the one
registration of a DECLARED route?"** It does not need to understand a form in order to refuse it. A form it
cannot represent as a declared key cannot answer yes: it has no top-level route layer, or its path is not a
declared string, or its key is not unique. **A miss on a write means DENIED, by declaration key.** Measured,
one row per form (§8), each on
fix and base, each graded on whether a planted canary reached the caller:

| the dump's blind form, and more | how the check answers | scoped staff, fix | at base |
|---|---|---|---|
| F1 path-mounted middleware (the auditor's form) | no route layer | refused | leaked |
| F2 pathless middleware that routes itself | no route layer | refused | leaked |
| F3 a mounted sub-application | no top-level route layer | refused | leaked |
| F8 a mounted sub-router | no top-level route layer | refused | leaked |
| F5 a chained definition `app.route(p).get().post()` | a route layer with an undeclared key | refused | leaked |
| F6 an array path, hit at its second entry | not a string path | refused | leaked |
| F7 a RegExp path | not a string path | refused | leaked |
| F4 a plain undeclared `app.post` | undeclared key | refused | leaked |
| F9 `app.all()` at an undeclared path | undeclared key (Express registers it once per verb) | refused | leaked |
| S1 a literal under a declared `:param`, ahead of it | the router's first match is the undeclared literal | refused | leaked |
| S2 a second `app.post` at the exact declared key | two registrations | refused | leaked |
| S3 the same as a chained `app.route().post()` | two registrations | refused | leaked |
| S6 `app.all()` at the exact declared path | two registrations (per verb) | refused | leaked |
| S4 a one-element array equal to a declared key | not a string path | refused | leaked |
| S5 a RegExp covering a declared path | not a string path | refused | leaked |
| S7 `app.route(p).all()` ahead of a declared route | a `route.all()` | refused | leaked |
| S8 `app.route(p).all()` REPLACING a declared registration | a `route.all()` | refused | leaked |
| V1–V4 `app.search/propfind/lock/mkcol()` at undeclared paths | a write (not GET, HEAD or OPTIONS) with an undeclared key | refused | leaked |
| V5 `app.all()` at an undeclared path, fired with SEARCH | a write with an undeclared key | refused | leaked |
| VP `app.search()` under a public path pattern, signed out | a write with an undeclared key | refused | leaked |
| D1–D4 the same verbs at declared paths; D5 S6's `app.all()` fired with SEARCH | a write whose key no declaration names | refused | leaked |
| N1/N2 a made-up method (`FROBNICATE`), undeclared and declared paths | never reaches Express: Node's parser answers 400 | 400 | 400 (the same) |

**Not in this table, because it gets through:** a replacement AT the declared key rather than a
registration beside it (§0). S6 is refused because the declared registration is still there, so the key is
registered twice; S8 is refused because a `route.all()` is refused outright. Take the declared registration
away, and an Express `app.all()` or a same-verb registration is the one registration of that key.

**A verb is a form too.** The route dump's form list was not the only enumeration in play: the write check
itself enumerated four verbs, and the verb rows are what that cost at `fd28a85` (§7). The made-up method is
measured rather than assumed. Node's parser refuses any method outside its 35 and is case-sensitive (`get`,
`Post` and `search` get 400 too), so the method a request reaches Express with is always one of those 35
spellings.

**What it does not see:** a non-route layer that answers a request itself before the router reaches the
declared route. That is the gap in §9, and it is recorded as a gap.

## 7 — Where the check's view can differ from the router's, and six ways the pushed builds failed open

**Where the views differ, the check refuses.** This is not the claim that nothing gets through: a handler
swapped in at a declared key gets through without the views differing at all (the last row, and §0). The
check walks the same top-level stack, in the same order,
with the same two functions the router calls, so the route layer it finds IS the route layer the router
dispatches to, with the exceptions listed below. It passes only when that layer is a unique, string-path,
non-`route.all()` registration of a declared key. The ways its view can differ from the router's:

| where the views can differ | which way it fails | measured |
|---|---|---|
| a declared route registered where the top-level walk cannot see it (sub-router, sub-app) | **closed**: no route found, 403; the census names it `STALE declaration (no such route)` | M1: 403, nothing written, flag present; the Administrator still creates the to-do (the route works) |
| a `route.all()` in place of a declared registration | **closed**: 403; the boot line names it `ALL …` | S8 |
| a second registration of a declared key, in either order | **closed**: 403 to every non-firm-wide caller; `DUPLICATE route registration` and `(registered N times)` at boot | S2, S3, S6 |
| an array or RegExp registration at a declared path | **closed**: 403; `(array or RegExp path …)` at boot, and `DUPLICATE` for a one-element array | S4, S5 |
| a path the router matches differently from `req.baseUrl + req.path` (double slash, encoded letters) | **closed**: the router gives 404 at base, the check gives 403 | drive controls C5, C6 |
| a `layer.match()` that throws (malformed encoding) | **closed**: treated as no match; the router itself answers with the error handler | code-read |
| a method that is neither a read nor a declared verb (SEARCH, PROPFIND, …) | **closed**: it is a write, and no declared key names it, so 403; the boot line names any such registration | V1–V5, VP, D1–D5 |
| a method Node does not know, or in the wrong case | **closed**: Node's parser answers 400 before Express | N1, N2 (and measured on a bare Express app) |
| **a non-route layer answering first** | **open** — this is not a route misclassification: it is the §9 gap | G1, G2 want the leak |
| **a handler at a declared key in place of the declared registration** (same verb, or Express `app.all()`) | **open** — the views do not differ: the check finds the layer the router dispatches to, and its key is declared. A key cannot say whose handler it is (§0) | the second audit; no row in this matrix |

**Assumption, named:** nothing between the backstop and the routes rewrites `req.url` or `req.method`.
Searched: no URL rewriting, no method override, no `.use()` of a router, no sub-app, no `route.all()` in the
server today. If one is added, the router could dispatch somewhere the check did not look.

**Meeting this condition found five ways the pushed build (`915c710`) failed open.** Measured before any
change: 20 matrix rows red on `915c710`, exactly as predicted in writing. Each handed the planted mail host
to a caller who should have been refused:

1. **An undeclared write under a public path pattern** (`password-reset/[^/]+`) reached **anonymous callers
   and signed-in staff**. No account is loaded on public paths, and the backstop exempted callers without
   one. (P1)
2. **A second registration of an exact declared key** passed as declared while the router ran the rogue one
   first — as `app.post`, as a chained `app.route()`, and as Express's `app.all()`. (S2, S3, S6)
3. **A one-element array path** stringified to a declared key. (S4)
4. **`app.route(p).all()` ahead of a declared route.** The pushed check tested `route.methods[verb]`, which a
   `route.all()` does not carry, so it looked past that layer to the declared one behind it. It had
   re-derived the router's method test instead of asking the router. (S7)
5. **A shadow of a client-allowed route** reached clients, who were exempt. (C1)

**All five closed in `c239dfc`.** One correction on the way, stated because it changed a row: I first
attributed the S6 leak to `app.all()` being skipped by the method test. It is not skipped. Express's
`app.all()` registers the handler once for every verb, so it is a per-verb duplicate, and the uniqueness
test refuses it. The form a `methods[verb]` test misses is `app.route(p).all()`, now S7 and S8.

**The sixth, found by the independent audit of `fd28a85`: the verbs.** The write set was four verbs
(`STAFF_WRITE_METHODS`). Node delivers 35 methods and Express 5 routes all of them but CONNECT. A request under any
other verb never entered the write check, and for scoped staff it fell through
`if (req.method !== "GET") return next()`, the line that existed for HEAD and OPTIONS. The auditor planted an
`app.search()` under `/integrations`: **200 and the mail host** to a scoped staff account, where the same
handler as `app.post` got 403. An `app.all()` at an undeclared path answered SEARCH with 200. It leaked on
the base too, so it was not a regression, but the recorded limits named only HEAD and OPTIONS.

**Closed in `6b7a1c9`.** The write methods are no longer enumerated: the safe methods are the short, known
list (GET, HEAD, OPTIONS), and everything else is a write. **HEAD now gets the GET's read check**, because
Express runs the GET handler for it. On the base and on `fd28a85`, a HEAD to a GET that the read check
refuses returned 200, and the handler ran (measured by the handler recording each run). On the fix it gets
403, and the handler does not run. OPTIONS is unchanged.

**Why the read check alone would not have closed the verbs:** the staff read allowlist matches PATHS, not
methods. With only the HEAD change, a SEARCH from scoped staff at `personal-tasks`, `support/tickets` or
`closing-signoffs` (all allowlisted read paths) would pass the read check and reach a rogue handler there.
The `verbs-enumerated` mutant shows exactly that (§8).

## 8 — Evidence

**`docs/default-deny-writes-matrix.mjs` — FIX 137/137, BASE 67 red, and 26 red on `fd28a85`, each count
exactly as predicted in writing.** It has two scenarios, each booted on a copy of each tree:
- **Scenario A:** F1–F9, P1, V1–V5, VP and N1 at undeclared paths; X1 outside the prefixes; H1 (HEAD); the
  legitimate writes, including a HEAD to an allowed read.
- **Scenario B:** S1–S8, C1, D1–D5 and N2 at declared paths; M1; and the gap rows G1/G2. These are injected
  right after the backstop's mount, ahead of every declared route.

Verb requests are sent with a raw `http.request`, because `fetch()` normalises some methods and refuses
others.

Grading rules:
- **Reach first:** the Administrator, who is exempt, receives the canary from every injected route. S4 is
  the exception: the registry installs the declared route's owner check on it, so its reach is shown by its
  owner on the base and by the path-type mutant.
- **Effect over status:** a refusal row is graded on the canary, and a legitimate write on the record it
  leaves.
- **Startup flags** are checked on the fix for every shadow, for M1, and for the SEARCH registration V1.
- **HEAD is graded on the handler running, not on the status.** The planted GET records every run, and the
  row asks whether the count moved.
- **The made-up method has reach too:** an any-method middleware is planted, the Administrator reaches it
  with POST, and FROBNICATE still gets Node's 400.

History: on `915c710` there were 20 red, as predicted (and the BOOT row, which failed there only because the
startup line was later renamed). On `fd28a85` there were 26 red, as predicted: V1–V5, VP, D1–D5, H1, and the
V1 flag.

**The independent auditor's probes** (`docs/default-deny-probes/` on `claude/new-session-ia9nec` at
`3f30f2c`), each run with `P_APP` set to the base, to `fd28a85` and to the fix. The routes they call were
not in the auditor's commit; they were reconstructed from what the probes expect and injected into a copy
before `listen()`.

| probe | base 72c1d5c | fd28a85 | fix 6b7a1c9 |
|---|---|---|---|
| p2 verb form, the SEARCH probe | 4/10: a scoped account gets 200 and the canary | 6/10: **a scoped account gets 200 and the canary** | 9/10: **a scoped account gets 403, no canary**; `app.all()` with SEARCH 403; the startup line names the `app.all()` plant |
| p1 legitimate traffic | 16/16 | 16/16 | 16/16 |
| p3 startup line, clean / planted | 0/3, 1/11 (no such line) | 3/3, 11/11 | 3/3, 11/11 |

p2's remaining row, V0b, fails on every tree for the same reason. It wants the backstop's code for a
signed-out POST to `audit-plant-post`, but that is not a public path, so `requireAccount` refuses it first
with 401 `UNAUTHENTICATED`. Nothing leaks on any tree. It is an expectation in the probe, and the probe is
the auditor's, so it is left as written. For the same reason, the signed-out SEARCH rows show 401 on every
tree. The signed-out verb case that does reach the backstop is a verb under a PUBLIC path pattern (VP in the
matrix), and that leaked on `fd28a85`.

**`docs/default-deny-writes-mutants.mjs` — 11/11 killed on their exact predicted classes** (`1eb81e8`), with
the baseline green first. Each check has a row that only it refuses:

| mutant | predicted = observed red |
|---|---|
| backstop removed; allow-everything | all 31 refusal classes (C1, F1–F9, M1, P1, S1–S8, V1–V5, VP, D1–D5) |
| declared-key test dropped | F4, F5, F9, P1, S1, C1, and every verb row (V1–V5, VP, D1–D5) |
| uniqueness test dropped | S2, S3, S6 |
| `route.all()` test dropped | S8 |
| path-type test dropped | S4 |
| the pushed method test (`methods[verb]`) restored | S7 |
| anonymous exemption restored | P1, VP |
| client exemption restored | C1 |
| **verbs enumerated again** (the four) | every verb row (V1–V5, VP, D1–D5) and the V1 startup flag. **Not** N1/N2 (Node refuses those whatever this code says) |
| **HEAD skips the read check again** | H1 only |

**A prediction miss, recorded:** on its first run, `backstop removed` also turned LEGIT and GAP red. That
mutant was written as `if (false) {` around the write branch. Since HEAD joined the read check, anything past
the write branch meets the READ check, so it graded writes as reads instead of removing the backstop. For
example, a scoped account's POST to `notifications/read`, which is not a read path, was refused. That is a
different defect: a lockout, not a missing backstop. The mutant now restores exactly the pre-round
behaviour (writes pass straight through). The other ten were killed exactly as predicted on that first run.

**`docs/default-deny-legit-writes.mjs` — FIX 29/29, BASE 29/29: the callers this round newly covers still
write.** A backstop that refuses sign-in locks out everyone, the operator included. So each flow runs end to
end, the way the real person would run it, against a loopback Odoo and a **local SMTP sink**: invite and
reset tokens travel only by email, so the drive reads them out of the captured mail. Every row is judged on
its effect:

| flow | the effect that grades it |
|---|---|
| **sign-in**: the Administrator, a staff_basic, a client | `/me` then returns that account's email |
| **invite completion**: the Administrator invites; the invitee validates and completes, signed out | exactly one mail carries `?invite=`; the store goes `invited → active` with `inviteUsedAt`; the invitee signs in |
| **forgot-password request**, signed out | the generic 200; one mail carries `?reset=`; the stored hash is sha256 of the mailed token |
| **reset completion**, signed out | a new stored hash, the reset fields cleared; the OLD password 401s, the NEW one signs in |
| **the client's writes**: message, attachment, submit-completion | Odoo `message_post` on that task; `ir.attachment` create; a `source:"client"` approval and the submission note |
| **sign-out**: client and staff | `/me` 200 before, 200 on sign-out, 401 after |
| **the CORS preflight** before a JSON POST (added in the verb round) | 204, with POST among the allowed methods |

No response anywhere in the drive carried `SCOPE_FORBIDDEN_WRITE`. **It can fail**, and both mutants were
predicted in writing before they ran:

| mutant (one edit in `staffScopeDeny`) | predicted | observed |
|---|---|---|
| **lockout**: the write check also refuses callers with no account | every row red except the preflight: the public writes are refused, so no session ever opens | 1/29, every value as predicted |
| **clients**: the write check refuses every client write | the 10 client-write rows red, 19 green (client sign-out stays green: it is a public path, so no account is attached) | 19/29, exactly those rows |

**The verb round re-ran it** (brief: "prove it rather than assume it"). The legitimate flows use only GET,
POST, PUT, PATCH, DELETE and OPTIONS, and with the preflight row added the result is FIX 29/29, BASE 29/29.
The eight-subject drive below was re-run as well: still 568/568, 0 regressions.

**Found on the way, pre-existing, and NOT caused by this round: a client cannot delete its own document
under the live roles, on main as well as here.** `CLIENT_ALLOWED_ROUTES` lists `DELETE /attachments/:id`,
and its comment says a client may remove a document it uploaded. Two layers after the backstop refuse it:
- the page-capability gate requires `viewProjects`, and its client exemption covers only the three POSTs;
- the route's own declared authority requires `assignEmployees`, which no live client role holds.

The drive keeps two rows for it:
- **with the live roles**, the delete passes the backstop and is refused by its own gate (403
  `CAPABILITY_DISABLED`, nothing archived). The row wants today's behaviour, so a product change forces this
  record to change;
- **with those two capabilities granted**, it lands, as an ARCHIVE (Odoo `ir.attachment` write,
  `res_id 0`), and the task stays open.

Whether clients are meant to delete is a product question for the operator, outside this round.

**`docs/default-deny-seven-templates-run.mjs` — 568/568: every declared write, as every scoped template and
a client.** Eight subjects × 71 declared non-GET routes, base vs fix, on the live role snapshot:
- **568 pairs identical** in status, code and outcome;
- **568 identical in effect** (every store file's hash, every Odoo write);
- **0 regressions**, and a second run repeated all 1264 rows and controls exactly.

The per-subject counts (COMPLETE / REACHED / refused by the route's own gate) are the same on both trees:

| subject | COMPLETE | REACHED | refused by own gate |
|---|---|---|---|
| staff_basic | 14 | 2 | 55 |
| staff_senior | 21 | 5 | 45 |
| staff_oversight | 19 | 3 | 49 |
| operations_manager | 19 | 4 | 48 |
| crm_executive | 27 | 10 | 34 |
| brand_partnerships | 20 | 7 | 44 |
| business_operations | 18 | 3 | 50 |
| client | 6 | 2 | 63 |

- **The client's six:** sign-in, sign-out, the reset request, and its task message, attachment and
  submit-completion. Its fixture now includes a service template that puts the task in the collection
  phase. Without that template, those three writes were refused by their own handler on both trees, and
  "the client lost nothing" would have been true of routes it never reached (an independent re-run caught
  this).
- **Guards:** the startup line is present on the fix only. An undeclared write is refused by the backstop
  on the fix and not on the base, for every staff subject (for the client, `clientDefaultDeny` refuses it
  first on both). Coverage is 71/71 on every run.
- **Mutation-graded earlier:** refusing the `personal-tasks` routes gave exactly the 21 regressions
  predicted.
- **What it cannot show:** 19 routes are refused by their own gate for every scoped template.

**Regression sweep: every suite that boots the server** (69; this round's own `default-deny-*` suites are run
separately above). It ran on a clean detached worktree at `c239dfc`, so writing this record could not
dirty the tree under test, and each failure was re-run on `72c1d5c`.
- **41 pass**, among them the suites nearest this change: `invite-link-matrix` 26/26,
  `password-reset-links-matrix` 23/23, `t1-portal-write-matrix` 35/35, `settings-admin-only-matrix`
  210/210, `r30-phase2-gate-matrix` 37/37, and `uid1620-runtime-authority-class-matrix` 120/120.
- **27 fail identically on the base** (same exit code and same last line): pre-existing, not this round's.
  `client-blockers`, `clientid-bypass-forms`, `clientid-write-sites`, `deploy-auto-monthly-preflight`,
  `deploy-store-readback`, `evidence-delete`, `gates-neutralisation`, `live-readcheck`, `normaliser`,
  `odoo-ilike-cert`, `r22-capability-vocabulary`, `r22b-drift-repair`, `r30-vocabulary-partition`,
  `rbac-stage1`, `rbac-stage2`, `reopen-visibility`, `stage1-runtime-claims`, `t1-audit-remediation`,
  `t1-phase-model`, `t1-portal-categories`, `t1-portal-read-enforcement`, `t1-provisioning`,
  `t1-r1-attachment-delete`, `t1-r7-round-trip`, `tenancy-key`, `uid1701-support-center-browser`,
  `uid1739-company-scope-probes`.
- **1 differed in the sweep: `r32-persistence-mutation`.** It hit the 15-minute cap on the fix and crashed
  on the base while the machine was also running this round's drives. Re-run uncapped, one tree at a time,
  it is **identical on both: 22/23 PROTECTED**. The 23rd, `no-save-on-push`, is UNMEASURED on both: that
  mutant is anchored on text that exists at no commit, the pre-existing gap already recorded below. The
  runs took 11m36s (fix) and 10m25s (base). The sweep's timeout and crash did not reproduce.

**Net: no suite regressed.** Each difference between fix and base traces to this round's intended
behaviour, and the two suites that had encoded the old hole were corrected in the first push (below).

**Re-run for the verb round, on a clean worktree at `43782ed`:** 69 suites, **no suite differs between fix
and base**. Every failure matches the base exactly: the same 27 pre-existing ones, plus
`r32-persistence-mutation` at 22/23 on both trees, this time within its cap. Two suites that passed in the
previous sweep failed there on BOTH trees:
- `credential-finish-matrix` hit its 5-minute cap;
- `invite-link-matrix` found its mock port 5141 taken.

Both runs coincided with the mutants and drives sharing the machine. Re-run one at a time, both pass on both
trees: 65/65 and 26/26. The result is 41 pass and 28 fail identically on the base: nothing regressed.

**Retained from the first push.** Enforce mode does not cover the routeless forms either: measured on the
base with `ROUTE_AUTHORITY_MODE=enforce`, F1–F3 still leaked, because `routeAuthorityAudit` acts only when a
request lands on an undeclared route layer. And two suites had encoded the hole as their baseline and were
corrected to grade the property instead:
- **`r30-phase2-gate-matrix`**: the report-mode row now wants `SCOPE_FORBIDDEN_WRITE`, which is positive
  proof that report mode passed the request on.
- **`uid1620-runtime-authority-class-matrix`**: its no-route rows accept only a 404 or a
  `SCOPE_FORBIDDEN_WRITE`.

**Pre-existing, flagged and left alone:** `r32-persistence-mutation`'s `no-save-on-push` mutant is anchored
on text that exists at no commit.

## 9 — The gap: middleware on an already-declared path

**This is NOT covered.** The check reasons about which ROUTE the router will reach. A middleware registered
on a declared route's path, or a pathless one that routes itself onto it, runs before that route and can
answer the request itself. The check sees the declared route and lets the request through. Measured on the
fix:
- **G1:** `app.use("/integrations/odoo/closing-signoffs", …)`. Scoped staff received the canary.
- **G2:** a pathless `app.use` routing `DELETE /integrations/odoo/personal-tasks/5` to itself. Scoped staff
  received the canary.
- It also leaked under `ROUTE_AUTHORITY_MODE=enforce` with a clean census (`undeclared 0; stale 0;
  measurement=ready`).

**The property that matters, stated correctly:** *no layer except a declared route's own handler does that
route's work or answers it with success.* **Do not reuse the first wording of this test** ("each piece of
path-mounted middleware calls next rather than responding"). Guards are supposed to answer: a sign-in gate
answers 401, a capability gate answers 403, CORS answers a preflight, the error handler answers an error.
Under that wording over twenty correct layers fail, and none of them is exposure.

**Today's exposure is zero.** Measured on `915c710` by a middleware census (the harness is at
`scratchpad/mw-census/`, not in the repo):
- **Coverage:** the searched list (17 `app.use` sites, 27 registrations in development, 29 in production)
  and the runtime list reconciled one to one. Every one of the 71 declared writes was fired as the
  Administrator, staff_basic, operations_manager, a client and anonymous, in development and production,
  in report mode and enforce mode: 852 requests.
- **Always call next:** helmet, the JSON body parser, sessions, the route-authority audit in report mode,
  and static files for writes.
- **Answer only to refuse:** the sign-in gates (401); the admin-capability matcher, `clientDefaultDeny`,
  this backstop, and the feature and page gates (403); the route-authority audit in enforce mode (403).
- **Answer, but not a write's work:** CORS answers every `OPTIONS` preflight with 204, carrying no data. The
  production SPA fallback answers `GET` only. The error handler answers errors.
- **No layer answered any declared write with success or a redirect.** None wrote to the store or called
  Odoo. The only write a layer makes itself is the session store saving the caller's own session file.

**The rows that want the leak are kept on purpose.** G1 and G2 (and X1, §10) pass only while the leak
exists. Closing the gap turns them red, and that forces this record to change.

**The requirement for the follow-up round:** a rogue layer on a declared path must be **stopped from
running at all**, not have its output filtered afterwards. A response filter was considered and rejected
(§4): it leaves a write that happened recorded as one that did not. How to meet the requirement is left to
that round.

## 10 — Known limits

- **Firm-wide accounts are exempt**, as on the read side. A firm-wide account can reach an undeclared write
  (the matrix uses the Administrator for exactly that, to show reach). **Round 1b
  (`t1/round1b-cross-company-writes`, not merged) makes `firmWideAccess` company-scoped**, bounding a
  holder to its own company record by record. This exemption tests `isFirmWideRole(account)` and knows
  nothing of companies, so after round 1b a company-scoped firm-wide account (today Hani, Dina, and the
  dormant Dalia, as well as the Administrator) still passes this backstop for undeclared writes. **The
  exemption needs looking at again once round 1b lands.**
- **Writes outside the guarded prefixes** meet no backstop and no `requireAccount`. None exists today
  (every one of the 71 is inside). **X1** (`app.post("/zz-outside-leak")`) wants that leak, so widening the
  mount turns it red.
- **What counts as a write, as of the verb round:** every method except GET, HEAD and OPTIONS. The write
  methods are not listed, so a verb nobody thought of is a write by default. Node itself refuses any method
  outside its 35, and any method in the wrong case, with 400 before Express (measured).
- **HEAD** gets the GET's read check, and is refused where the GET would be. The GET handler does not run.
  (Before `6b7a1c9`, a HEAD skipped the read check and ran the handler; it returned only headers, but the
  handler ran.)
- **OPTIONS** passes this layer untouched. The CORS preflight answers every OPTIONS with 204 before any
  sign-in, with no work and no data (§9); the positive drive grades a preflight.
- **The route-authority census counts only four verbs** (`MUTATING_METHODS`: POST, PUT, PATCH, DELETE). A
  write registered under any other verb is invisible to it: it prints no "undeclared" line, and enforce mode
  does not refuse it. This backstop is the only layer that refuses such a write, and the default-deny startup
  line is what names it at boot. Widening the census is outside this round.
- **A declared route mounted on a sub-router is refused** to non-firm-wide callers (M1): loud, and named at
  boot, never silent.
- **The route-authority registry installs a declared route's boundary on ANY layer whose key string matches
  it**, including a rogue one-element array (observed on S4). The backstop refuses such layers, but the
  registry's "installed" count can include a rogue registration. The same fact bounds the §0 gap: a
  handler swapped in at a declared key still sits behind that key's boundary, so it reaches only callers
  the declared route would have admitted.
- **The positive drives cannot speak for routes no subject completes.** 19 of the 71 are refused by their
  own gate for every scoped template on both trees.
- **Outside this round:** the scrubbing error handler, commented "registered last", sits before about ten
  declared write routes, so their errors fall to Express's default handler. It came up in the census and
  has been raised as its own task.
- **Outside this round:** a client cannot delete its own document under the live roles, on main too (§8).
  That is a product question, and the positive drive has a row that pins today's behaviour.

## 11 — The design comparison (for the record; decided in §4)

Measured on `77155ed` by `docs/default-deny-design-comparison.mjs`. That is now a historical instrument:
its anchors changed, so reproduce it on `915c710`.

| case | ask the router (kept) | matchers compiled from the keys |
|---|---|---|
| F1–F4 at undeclared paths | refused | refused |
| public and unbuilt declarations | pass to their own handlers | identical |
| an undeclared literal ahead of a declared `:param` (five cases) | **refused** | **LEAKED** |
| a declared route moved onto a sub-router | **refused** (loud, `STALE`) | passed, but ran without its installed authority boundary |
| middleware at a declared path | LEAKED | LEAKED (§9) |

**How public and unbuilt declarations behave now:**
- **Public.** Each of the five public writes (sign-in, sign-out, reset request, reset completion, invite
  completion) is a unique declared registration, so it passes to its own handler. The write check covers
  callers with no account since `c239dfc`, which is what closed P1.
- **Unbuilt.** `POST /nexora-ai/chat` is declared, so it passes to the fixed, effect-free handler the
  registry checks it is bound to. Enforcing "unbuilt" is the boot census's job, not the backstop's.

## 12 — Audits, and what the next round inherits

**The second audit** (`1229c81`, then `0c6da8c` on `claude/new-session-uubzzo`): **merge.** It confirmed
claims 1, 2 and the legitimate-writes claim, the verb fix, the census (1420 requests, 0 violations), and
the eleven mutants on predictions it wrote first. It refuted the old claims 3 and 4 (removed, §0). It also
corrected its own first report: the `app.all()` replacement it found is a handler swapped in on a route the
caller could already reach, not an authority bypass, and its candidate patch narrows the problem without
closing it. **What it did not re-run:** the 69-suite sweep, and the rendered SPA path. **The weakest
remaining property**, in its words and adopted here: "a miss means DENIED" is true only of writes, and only
by declaration key.

**What the second audit's brief said, kept for the record:** this lane built it and cannot audit it. The first independent audit (`3f30f2c`) found the verbs, and
disclosed that the incident this branch answers was its own earlier finding. It stopped before three of its
six attacks. The operator has asked for the next audit to be by someone with no connection to the original
report, covering **the verb fix plus those three:**

- **The positive rows, one by one.** For each row in `default-deny-legit-writes.mjs` and in the matrix's
  LEGIT class, check that it grades an effect a refusal could not fake, and that it would go red under the
  lockout it is meant to catch.
- **The census (§9).** Re-derive the middleware list by search and at runtime, and check the property as
  stated there. Do not use the first wording of that test.
- **The mutants (§8).** For each, confirm the edit landed, that its predicted rows are the ONLY rows that
  check refuses, and that the prediction was not fitted to the result. Two predictions were revised during
  this branch, and both are recorded: the S4 reach correction in the first round, and the `backstop removed`
  mechanism in the verb round.

Standing attacks, as before:

- **The closed question.** Find a write, by any caller but a firm-wide account, under the guarded prefixes,
  that reaches a handler which is not the one registration of a declared route. The matrix has 17 route
  forms plus the verbs; the claim is that neither the form nor the verb matters for a registration BESIDE
  the declared route. **Excluded, and recorded as gaps:** middleware answering on a declared path (§9), and
  a handler that replaces the declared registration at its key (§0).
- **The verbs.** Is there any method Node delivers to Express that is not GET, HEAD or OPTIONS and still
  passes? Does anything rewrite `req.method` between the backstop and the routes?
- **The case analysis in §7.** Find a way for the check's view of "the route the router will dispatch to"
  to differ from the router's that is NOT in that table, and show which way it fails.
- **`req.baseUrl + req.path` against the router's own pathname**, for every guarded prefix.
- **The population.** Who has no account on a guarded path (public paths only?), and is every legitimate
  write by such a caller declared?
- **The legitimate-traffic claim.** Re-derive every write the client (the SPA and the portal) actually
  sends, from `src/`, and confirm none is refused.
- **Order.** The backstop protects only what is registered after it. Confirm nothing that writes is
  registered before `app.use("/integrations", staffScopeDeny)`.
