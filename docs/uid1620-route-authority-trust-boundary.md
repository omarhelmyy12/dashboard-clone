# UID 1620 route-authority trust boundary

## Runtime enforcement

`server/index.js` supplies one ordered policy catalog to one registry instance. The registry creates
the actual Express boundary for each built mutating route. A capability boundary resolves the exact
captured capability and denies before invoking the effectful handler. An ownership boundary awaits its
captured ownership decision and denies before invoking the handler. Public routes are explicit. The
single unbuilt route uses a fixed terminating response that accepts no downstream handler.

Policy identity is private to a registry instance. The private `WeakSet` and wrapper maps are neither
exported nor shared. A policy created by another registry, an ordinary function with copied metadata,
or a wrapper bound to another route cannot authenticate.

## Startup measurement

`server/route-authority-registration.mjs` installs the generated boundaries and then validates exact
set equality among router registrations, ordered declarations, measured routes, and installed
boundaries. It also rejects duplicate routes, duplicate or invalid declarations, stale entries,
missing measurements, wrapper-policy disagreements, and any extra handler behind the fixed unbuilt
boundary. One disagreement makes the boot measurement unavailable; enforce mode then returns
`403 ROUTE_AUTHORITY_CLASS_MISMATCH` before any mutating route boundary or business handler runs.

Startup measurement inspects only route keys, handler cardinality, and registry-private identities. It
does not invoke capability resolution, ownership predicates, handlers, audit functions, persistence,
filesystem mutation, network access, or Odoo.

## Trusted computing boundary

The minimal trusted boundary is:

- `server/route-authority-policy.mjs`, which constructs policies and enforcing wrappers;
- `server/account-capabilities.mjs`, which resolves named account capabilities;
- `server/route-authority-registration.mjs` plus the small registration call in `server/index.js`,
  which installs and measures those wrappers against the live Express router.

The application does not claim that it can establish its own integrity after arbitrary edits to these
trusted modules. There is no self-hash, source-text parser, function-name inference, synthetic-account
sampling, or startup execution of security code.

## Independent controls

`docs/uid1620-expected-route-policy.mjs` is test-only and independently specifies every mutating
method, exact path, authority class, and exact capability. It is not imported by production. Its matrix
detects missing, duplicate, stale, extra, class-changed, and capability-changed declarations.

`docs/uid1620-trusted-boundary-mutation.mjs` externally mutates disposable copies of the trusted
implementation. It checks denial/effect ordering, capability resolver behavior, registry isolation,
measurement completeness, duplicate preservation, and fixed-unbuilt effect freedom. These are build
and review controls, not runtime guarantees against a rewritten trusted implementation.

Production source integrity is protected operationally by reviewing the exact commit, verifying the
approved artifact/checksums during controlled deployment, and confirming the deployed revision. Those
controls complement runtime registration measurement; they do not turn the application into its own
integrity oracle.
