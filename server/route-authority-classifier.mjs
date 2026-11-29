// UID 1620 compatibility boundary.
//
// Runtime authority classification deliberately no longer parses JavaScript source. The former
// classifier tried to infer enforcement from reachable function names, sampled guard behaviour, and
// maintained an effect blacklist. Those are not security boundaries: a call can be ignored, a sampled
// check can special-case the probe, and an effect list is necessarily incomplete.
//
// Live classification now belongs to route-authority-policy.mjs. Each registry instance's private identity verifies
// that each Express route's first effect boundary is the wrapper constructed from that route's exact
// declarative policy. This file remains only so operational syntax checks and older tooling fail with a
// clear migration result instead of silently falling back to the unsafe heuristic.

export const ROUTE_AUTHORITY_SOURCE_CLASSIFICATION_REMOVED = true;
