// Activity-marker primitives, extracted so the harness exercises THE SHIPPED CODE rather than a copy.
//
// R-15 (UID 1312): these rows were previously source-read — a grep asserting the fix was present, which
// cannot tell a working escape from a broken one. Testing a re-implementation would be worse: it proves
// the test's copy behaves, not the server's. One module, imported by both, is the only arrangement where
// a green row is about the code that runs.
const MARKER_ESCAPE = { "%": "%25", "|": "%7C", "=": "%3D" };
const escapeMarkerValue = (v) => String(v ?? "").replace(/[%|=]/g, (c) => MARKER_ESCAPE[c]);
const unescapeMarkerValue = (v) => String(v ?? "").replace(/%(25|7C|3D)/gi, (_m, h) => ({ 25: "%", "7C": "|", "3D": "=" }[h.toUpperCase()]));
function activityMarker(meta) {
  const f = escapeMarkerValue;
  return `[[KZACT|t=${f(meta.type || "note")}|v=${f(meta.visibility || "internal")}|f=${f(meta.followupDue || "")}|e=${meta.edited ? 1 : 0}|d=${meta.deleted ? 1 : 0}]]`;
}
function buildActivityBody(meta, text) {
  const token = activityMarker(meta);
  // The caller's text must not be able to forge a SECOND marker: parseActMeta splits the captured group
  // on "|" and "=", so an injected [[KZACT|v=public|...]] inside the text is a candidate for changing how
  // the entry is classified. Broken here rather than at the sink, because at the sink this token is
  // indistinguishable from the legitimate one this function just built. (Delta audit, class member (e) —
  // flagged there as unassessed; this closes it by construction rather than by assessing it.)
  return `${token} ${String(text || "").replace(/\[\[KZACT/gi, "[ [KZACT")}`;
}
// A DUPLICATE KEY IS A PARSE FAILURE, NOT A SILENT OVERRIDE. Last-key-wins is what turned an injected
// `|v=shared` into an authoritative value; a marker carrying the same key twice is malformed however it
// got that way, and saying so is the only reading that cannot be steered. Returns null, and every
// consumer's null path resolves to `internal` — the deny side.
//
// ONE PARSER, because there were two: parseActivityMessage inlined the same split-and-assign loop, so a
// fix applied here would have left the read path forgeable. The shape of that bug is the reason the
// helper now exists rather than the loop being repeated.
function parseMarkerFields(group) {
  const meta = {};
  for (const pair of String(group).split("|")) {
    const [k, ...rest] = pair.split("=");
    if (Object.prototype.hasOwnProperty.call(meta, k)) return null;   // duplicate key ⇒ malformed
    meta[k] = unescapeMarkerValue(rest.join("="));
  }
  return meta;
}

export { MARKER_ESCAPE, escapeMarkerValue, unescapeMarkerValue, activityMarker, buildActivityBody, parseMarkerFields };
