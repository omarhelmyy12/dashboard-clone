// Task panel: chat vs activity split. Chat messages are tagged with a leading 💬, work updates with 📝.
// Everything else (system/log notes, legacy messages, documents) is treated as Activity.
export const isChatterMsg = (m) => /^\s*💬/u.test((m && m.body) || "");
// A genuine WORK UPDATE (tagged 📝) — the ONLY message kind that counts as completion evidence.
// System/log notes (assignment, creation) are untagged and 💬 chatter is communication only; neither counts.
export const isWorkUpdateMsg = (m) => /^\s*📝/u.test((m && m.body) || "");
export const stripMsgMarker = (b) => String(b || "").replace(/^\s*(?:💬|📝)\s*/u, "");
// A client-facing REQUIREMENT is badged on the TASK NAME by the server: 📎 = a document satisfies it,
// 💬 = a note satisfies it, 💬📎 = EITHER satisfies it (server REQUIREMENT_BADGE). All three begin with a
// badge glyph, so the portal's data-collection list must match ALL of them. The old `name.startsWith("📎")`
// silently dropped 💬 (message) and 💬📎 (either) — the latter exactly the "either satisfies" case the
// portal promises the client. (#1140 / T1.4)
export const isRequirementTask = (name) => /^\s*[💬📎]/u.test(String(name || ""));
