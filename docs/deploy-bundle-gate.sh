#!/usr/bin/env bash
# Deploy bundle gate — run on the server against the tree about to serve, before the swap.
#
#   ssh <server> 'bash -s -- <tree-path> [env-path]' < docs/deploy-bundle-gate.sh
#
# ── WHY THIS REPLACES THE GREP IN THE RUNBOOK (correction #12) ────────────────────────────────────
#
# The runbook's §5 gate was:
#
#   grep -rniE "ODOO_API_KEY|ODOO_PASSWORD|SMTP|SESSION_SECRET" dist/    # expect empty
#
# It hit on every deploy of this app, and the hits were product copy: "SMTP host", "Email (SMTP) for
# invites". Four matches, none of them a credential, identical on the already-deployed artifact. A gate
# that fires on every run is a gate people learn to wave through, and the next real hit goes with it.
#
# But dropping SMTP from the alternation only fixes the false positive. The deeper problem is that
# NAMES CANNOT TELL YOU A VALUE LEAKED. Vite inlines VALUES, not identifiers. A bundle can carry the
# live API key with the string "ODOO_API_KEY" nowhere in it, and the name grep reports clean.
#
# So the primary check greps the tree for the ACTUAL VALUES held in .env, on the host that already
# holds them. Nothing is printed but a count. The name grep is kept as a cheap second check, because
# an env key name appearing in a bundle is still worth a look — it is just not the question.
#
# ── THE CONTROL ───────────────────────────────────────────────────────────────────────────────────
#
# A grep against a path that does not exist returns zero matches and reads exactly like a clean tree.
# So before trusting any zero, this asserts a string it KNOWS is present actually matches. Without
# that, a typo in the tree path turns this gate green on a bundle it never opened.
#
# ── VALUES SHORTER THAN THE FLOOR ─────────────────────────────────────────────────────────────────
#
# A short secret is skipped and SAID to be skipped, never silently. A 3-character value would match
# inside minified identifiers everywhere and produce a false STOP; a value that short is a separate
# problem, and the gate says so rather than pretending to have checked it.

set -u
TREE="${1:?tree path required}"
ENVF="${2:-$TREE/.env}"
FLOOR=8
FAIL=0
PROBE_TOTAL=""
PROBE_VARS=""
GATE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(dirname "$GATE_DIR")"

ok()   { printf "  PASS  %-40s %s\n" "$1" "${2:-}"; }
bad()  { printf "  FAIL  %-40s %s\n" "$1" "${2:-}"; FAIL=1; }
note() { printf "  NOTE  %-40s %s\n" "$1" "${2:-}"; }
# R-17 (UID 1472) — A THIRD OUTCOME. "Could not check" is not a pass and must not be able to read as
# one, so it gets its own marker rather than sharing NOTE with incidental commentary.
#
# Defined HERE, beside the others, because the first version of this change defined it further down and
# the definition never landed: the gate then emitted seven `skip: command not found` lines to stderr for
# an unset credential and STILL EXITED 0. A missing helper is indistinguishable from a passing check when
# only the exit code is read — the same shape as UID 1466, produced while fixing it.
skip() { printf "  SKIP  %-40s %s\n" "$1" "${2:-}"; }

if [ ! -d "$TREE" ]; then echo "refusing: $TREE is not a directory"; exit 2; fi
SCOPE=""
for d in dist server package.json package-lock.json; do [ -e "$TREE/$d" ] && SCOPE="$SCOPE $TREE/$d"; done
if [ -z "$SCOPE" ]; then echo "refusing: nothing to scan under $TREE"; exit 2; fi

echo "=== control — this gate can actually see the tree ==="
# "express" is in package.json of every build of this app. If THIS returns zero, every zero below is
# meaningless and the run must be treated as not having happened.
CTRL=$(grep -r -F -o -- "express" $SCOPE 2>/dev/null | wc -l)
if [ "$CTRL" -gt 0 ]; then ok "control string is found" "$CTRL occurrence(s) — greps are reaching the tree"
else bad "control string is found" "0 — the scan path is wrong; every result below is vacuous"; fi

echo
echo "=== primary — the VALUES in .env must not appear in the artifact ==="
# ── R-17 (UID 1471) — THE EXTRACTOR IS DELETED, NOT CORRECTED ────────────────────────────────────
#
# This used to pull the value out with its own logic:
#
#   v=$(grep -E "^${k}=" "$ENVF" | head -1 | sed -e "s/^${k}=//" | tr -d "\"'")
#
# Seven .env shapes defeated it, in two grades. Four made the value read as empty, so the scan was
# SKIPPED — a hole. Three handed it the WRONG STRING, which it then searched for, did not find, and
# reported as PASS while the real secret sat in dist/ verbatim. The second grade is the serious one: a
# gate that skips leaves a gap, but a gate that affirms having looked at the wrong thing MANUFACTURES
# CONFIDENCE. Its output did not say "I could not check"; it said "I checked and it is clean".
#
# The likeliest trigger was the most ordinary edit anyone makes to a credential file — annotating the
# line with a rotation date — and `.env.example` line 26 actively steers toward the second failing shape
# by telling operators to quote any value containing '#'.
#
# THE BRIEF OFFERED A COMPARISON: have dotenv emit name+length and refuse when the extractor disagrees.
# That works, and it was rejected as a stepping stone. A comparison keeps two parsers and makes their
# disagreement loud; deleting one keeps a single answer and leaves nothing to disagree. The gate already
# has a canonical parser available for exactly this reason, so the value comes from dotenv and the scan
# happens where the value already is.
#
# THE VALUE NEVER LEAVES THE NODE PROCESS. The scan runs inside it and only name, length and hit-count
# come back, so no state of this gate can put a secret into output that gets read, pasted and logged.
# That also removes the shell-quoting hazard of passing a credential through `grep -F -- "$v"`.
#
# THREE STATES, and the middle one is why UID 1472 exists (three controls on this project have made a
# positive statement about something they never examined):
#   CHECKED   the value was loaded, scanned, and is absent from the artifact
#   SKIPPED   the key is genuinely unset, empty, or below the floor — NOT a pass, and printed as its own
#             outcome so it can never be read as one
#   REFUSED   the value is present in the artifact, or the file could not be evaluated
VAL_OUT=$(node -e '
const fs = require("fs"), path = require("path");
const [envPath, tree, repoRoot, floorStr, ...scan] = process.argv.slice(1);
const FLOOR = Number(floorStr);
let dotenv = null;
for (const r of [tree, repoRoot]) {
  const p = path.join(r, "node_modules", "dotenv", "lib", "main.js");
  if (fs.existsSync(p)) { dotenv = require(p); break; }
}
if (!dotenv) { console.log("ERR|no-dotenv|looked in " + [tree, repoRoot].join(", ")); process.exit(0); }
let parsed;
try { parsed = dotenv.parse(fs.readFileSync(envPath)); }
catch (e) { console.log("ERR|read|" + (e.code || String(e.message).slice(0, 60))); process.exit(0); }

// Every file in scope, read once. Bounded by the artifact, which is a few hundred files.
const files = [];
const walk = (p) => {
  let st; try { st = fs.statSync(p); } catch { return; }
  if (st.isDirectory()) { for (const e of fs.readdirSync(p)) walk(path.join(p, e)); return; }
  files.push(p);
};
for (const s of scan) walk(s);
const blobs = files.map((f) => { try { return fs.readFileSync(f, "utf8"); } catch { return ""; } });
const countIn = (needle) => blobs.reduce((n, b) => n + (b.split(needle).length - 1), 0);

// R-18 (UID 1479) -- THE NEEDLE IS DECODED; THE HAYSTACK IS ENCODED.
//
// dotenv hands back the decoded value. The artifact holds whatever the BUNDLER emitted, and esbuild
// escapes a backslash in a string literal at every minify/charset combination -- measured against
// esbuild 0.25.12 at Vite 6 settings, not a hand-rolled emitter. So a credential containing a backslash
// was in the bundle AND RECOVERABLE while a search for the decoded value found nothing, and the gate
// said "checked, clean". Mirror image of R-17, same output.
//
// BOTH FORMS, not one. A value can reach the bundle raw (copied as data, read at runtime) or escaped
// (inlined as a source literal), so searching only the emitted form trades one blind spot for another.
const emittedForm = (v) => JSON.stringify(v).slice(1, -1);
const countBoth = (v) => {
  const raw = countIn(v);
  const enc = emittedForm(v) === v ? 0 : countIn(emittedForm(v));
  return { raw, enc, total: raw + enc };
};

for (const k of ["ODOO_API_KEY", "ODOO_PASSWORD", "SESSION_SECRET", "AZURE_CLIENT_SECRET",
                 "ADMIN_PASSWORD", "SMTP_PASS", "SMTP_PASSWORD"]) {
  const v = parsed[k];
  if (v === undefined) { console.log("KEY|" + k + "|unset|0|0|0"); continue; }
  if (String(v).length === 0) { console.log("KEY|" + k + "|empty|0|0|0"); continue; }
  if (String(v).length < FLOOR) { console.log("KEY|" + k + "|short|" + String(v).length + "|0|0"); continue; }
  const c = countBoth(String(v));
  console.log("KEY|" + k + "|scanned|" + String(v).length + "|" + c.total + "|" + c.enc);
}
// R-18 (UID 1477) -- ONE INVOCATION. The switch check used to run its own node/dotenv block. The two
// could not disagree about CONTENT (identical roots, order and parse call) but they disagreed about
// ANOMALY POLICY: one stderr line from a NODE_OPTIONS preload made this block refuse while the other
// tolerated it via `tail -1` and passed. Two evaluators of the same file with different tolerances is
// the same shape both rounds deleted, one layer out. One parse, one answer, one policy.
const all = Object.keys(parsed);
console.log("PROBE|" + all.length + "|" + all.filter((k) => /^R[0-9]+_/.test(k)).join(","));
console.log("FILES|" + files.length);
' "$ENVF" "$TREE" "$REPO_ROOT" "$FLOOR" $SCOPE 2>&1)

# THE ANOMALY POLICY, stated once and applied to everything this block returns: any line that is not
# part of the expected grammar REFUSES. Not tolerated, not filtered away. An evaluator that emitted
# something unexpected has not been understood, and a gate that shrugs at output it cannot parse is the
# "could not check, reported clean" shape again. `2>&1` is kept so a stray stderr line reaches this test
# rather than vanishing.
if [ -n "$VAL_OUT" ] && printf "%s
" "$VAL_OUT" | grep -qvE "^(KEY|FILES|PROBE|ERR)\|"; then
  bad "the value scan produced only expected output"       "unrecognised line(s) — refusing rather than filtering: $(printf "%s" "$VAL_OUT" | grep -vE "^(KEY|FILES|PROBE|ERR)\|" | head -1 | cut -c1-70)"
fi

case "$VAL_OUT" in
  ERR\|no-dotenv\|*) bad "dotenv is resolvable for the value scan" "$(printf "%s" "$VAL_OUT" | cut -d"|" -f3-)" ;;
  # R-18: these two messages were R-16's and lived in the second node block. Deleting that block took
  # them with it and `deploy-gate-shapes.mjs` went red — which is why BOTH harnesses have to run
  # against this script, and why "the rebase applied cleanly" was never the same as "the merge is
  # right". A file that is ABSENT and one that cannot be READ are different facts for an operator.
  ERR\|read\|ENOENT*) bad "the .env could be read" "NOT FOUND: $ENVF" ;;
  ERR\|read\|*)       bad "the .env could be read" "UNREADABLE: $ENVF ($(printf "%s" "$VAL_OUT" | cut -d"|" -f3))" ;;
  KEY\|*)
    # R-18 (UID 1476) — HERE-STRING, NOT A PIPELINE. `cmd | while` runs the loop in a SUBSHELL, so
    # bad()'s FAIL=1 was set in a child and lost on exit: a row printed
    # `FAIL S3_SECRET 1 OCCURRENCE(S) ... STOP, and rotate it` and the script still ended
    # `BUNDLE GATE: PASS`. Unreachable with today's seven names, and live the moment a watched key
    # contains a digit -- where the triggering edit is ADDING A CREDENTIAL TO THE WATCHED LIST, which
    # looks entirely safe.
    while IFS="|" read -r tag name state len hits enc; do
      case "$tag" in
        KEY)
          case "$state" in
            unset)   skip "$name" "not set in .env — NOT CHECKED" ;;
            empty)   skip "$name" "set but empty — NOT CHECKED" ;;
            short)   skip "$name" "length $len is below the $FLOOR-char floor — NOT CHECKED" ;;
            scanned)
              if [ "$hits" = "0" ]; then ok "$name" "checked (length $len), 0 occurrences"
              elif [ "${enc:-0}" = "0" ]; then
                bad "$name" "$hits OCCURRENCE(S) of the loaded value — it reached the artifact. STOP, and rotate it."
              else
                bad "$name" "$hits OCCURRENCE(S), $enc as the bundler-escaped form — it reached the artifact. STOP, and rotate it."
              fi ;;
            *) bad "$name" "unrecognised state '$state'" ;;
          esac ;;
        FILES) note "files scanned" "$name" ;;
        PROBE) PROBE_TOTAL="$name"; PROBE_VARS="$(printf "%s" "$state" | tr "," " ")" ;;
      esac
    done <<< "$VAL_OUT"
    # The grep re-derivation that used to live here is DELETED. It existed only to compensate for the
    # lost FAIL, and it modelled a key name as [A-Z_]+ -- a regex describing this script's OWN output,
    # which is the same defect one layer further out, and it covered one of the two bad arms.
    ;;
  *) bad "the value scan ran at all" "unexpected output: $(printf "%.90s" "$VAL_OUT")" ;;
esac

echo
echo "=== second, cheap — env key NAMES, CLIENT BUNDLE ONLY (SMTP deliberately not in this list) ==="
# Scoped to dist/, and that scope is load-bearing. server/index.js reads process.env.ODOO_API_KEY and
# its siblings by name, as it must; running this check over the server source fails on correct code.
# Caught by widening the scope and watching it go red on a tree that was already serving safely.
# R-19 (UID 1486) — A BUNDLE, NOT A DIRECTORY. This tested `-d "$TREE/dist"`, so an EMPTY dist/ read as
# checked-and-clean: the directory existed, the greps found nothing in it, and every row said PASS.
# R-18 closed the missing-dist/ case and stopped one step short — "the folder is there" and "there is
# something to scan" are different facts, and only the second is evidence.
if [ -n "$(find "$TREE/dist" -type f -print -quit 2>/dev/null)" ]; then
  for p in ODOO_API_KEY ODOO_PASSWORD SESSION_SECRET; do
    n=$(grep -r -F -o -- "$p" "$TREE/dist" 2>/dev/null | wc -l)
    [ "$n" -eq 0 ] && ok "$p (in dist/)" "0" || bad "$p (in dist/)" "$n occurrence(s)"
  done
else
  bad "a dist/ with files exists to check" "no bundle under $TREE/dist — a bundle gate with no bundle has checked nothing"
fi

echo
echo "=== development artifacts must not ship ==="
for p in jsxDEV kozman-dev-role-override DEV_ROLE_OPTIONS; do
  n=$(grep -r -F -o -- "$p" $SCOPE 2>/dev/null | wc -l)
  [ "$n" -eq 0 ] && ok "$p" "0" || bad "$p" "$n occurrence(s) — this is a development build"
done

echo
echo "=== probe and disable switches ship but must be inert ==="
PROBE=$(grep -r -oE -- "__r1[0-9]+_" "$TREE/server" 2>/dev/null | wc -l)
note "probe routes in server/" "$PROBE reference(s) — gated behind their own env flags"
# ── R-14b (UID 1449) — MATCH THE FAMILY, NOT A LIST ──────────────────────────────────────────────
#
# This read `^R12_(LEAK_PROBE|DISABLE)=`. R-14 then added R14_DISABLE — which turns off six capability
# gates and the store neutralisation — and its comment claimed this script covered it. It did not: the
# name was never added, and nobody noticed because a gate that only ever passes looks exactly like a
# gate that cannot fail.
#
# The finding IS the maintenance obligation not being met, so the fix cannot be another name on the
# list. This matches any R<n>_ round-scoped switch, so R15_ is covered before it is written. Round
# numbers are predictable; remembering to edit a second file is not.
# ── R-15 (UID 1455) — ANCHOR IT THE WAY THE PARSER DOES ─────────────────────────────────────────
# `^R[0-9]+_[A-Z_]+=` let five shapes through, each of which dotenv loads as exactly the variable the
# server reads: a leading space, a leading tab, `export KEY=`, an indented `export`, and spaces around
# the `=`. `export` is a common .env idiom, which is what makes this more than pedantry.
#
# The finding was not the five shapes. It was that the gate's model of a .env file was NARROWER than the
# model of the parser that actually reads it — and a gate whose model is narrower than the loader's is
# wrong in the direction that lets things through. `docs/deploy-gate-shapes.mjs` now feeds each shape to
# REAL dotenv and to this gate and asserts they agree, so the two models are checked against each other
# rather than one being assumed to describe the other.
#
# Measured as matching on: quoted values, single-quoted values, a trailing `# comment`, a multi-line
# quoted value, and CRLF endings. Commented-out, lowercase and hyphenated keys are loaded by neither.
# R-15b — A UTF-8 BOM IS STRIPPED FIRST, AT EVERY LINE START AND NOT ONLY THE FIRST.
#
# Three invisible bytes (EF BB BF) sat before `^`, so the anchor matched nothing and the switch went
# through. It is what a Windows editor writes on "save as UTF-8 with BOM" — nobody types it and nobody
# sees it in a diff. Proven end to end: one BOM'd line took two probe routes from 404 to 200 while a
# control route stayed 404.
#
# dotenv strips the BOM wherever it appears at a line start, not just on line 1, so this does too — a
# fix that handled only the first line would have closed half the hole and looked closed.
# ── R-16 (UID 1465) — THE GATE NO LONGER HAS A MODEL OF A .env FILE ─────────────────────────────
#
# The three comment blocks above are the history of one mistake made twice. First this matched a NAME
# LIST and R-14 added a variable nobody added here. Then it matched the FAMILY but modelled a .env line
# as "key at column zero", and five typed shapes plus a UTF-8 BOM went through. Both drifts ran the same
# direction — narrower than dotenv — which is the direction that lets things through, and that is not
# luck: a regex written from examples covers the examples someone thought of; a parser covers the format.
#
# So the regex is gone. This hands the file to dotenv, asks what it LOADED, and refuses on any returned
# key in the watched family. It no longer describes the format; it reads the result.
#
# THE COUPLING THIS CREATES, STATED RATHER THAN DISCOVERED LATER: the gate's behaviour is now defined by
# the INSTALLED dotenv version. A dotenv upgrade changes what the gate accepts, in lockstep with what the
# server accepts — which is the entire point, because they can no longer disagree. It is a known coupling,
# not a surprise, and `docs/deploy-gate-shapes.mjs` is what would show it moving.
#
# WHICH dotenv: the one in the TREE being gated, so the gate evaluates the .env the way THAT tree will.
# Falling back to the gate's own repo only so the shapes harness can run against a scratch tree.
# GATE_DIR / REPO_ROOT are defined once at the top of this file. The rebase of R-17 onto R-16
# left a second identical definition here; removed rather than kept, because a duplicated
# resolution is one edit away from being two different resolutions.
# R-18 (UID 1477) — RENDERED FROM THE SINGLE INVOCATION ABOVE. This used to be a second node/dotenv
# block. It is gone: the same parse now answers both questions, so the two checks cannot develop
# different tolerances for the same file.
if [ -n "$PROBE_TOTAL" ]; then
  if [ -n "$PROBE_VARS" ]; then
    bad "no R<n>_ vars in what dotenv LOADS" "PRESENT: $PROBE_VARS — must not be set in a deployment"
  else
    ok "no R<n>_ vars in what dotenv LOADS" "$PROBE_TOTAL key(s) loaded, none watched"
  fi
else
  # No PROBE line means the value scan did not complete, and it has already refused above with its own
  # reason. Saying so here too, rather than staying silent, so this section never reads as clean.
  bad "the R<n>_ check ran at all" "the .env was never evaluated — see the failure above"
fi

PROBE_DIST=$(grep -r -F -o -- "__r12_" "$TREE/dist" 2>/dev/null | wc -l)
[ "$PROBE_DIST" -eq 0 ] && ok "probe routes absent from dist/" "0" || bad "probe routes absent from dist/" "$PROBE_DIST"

echo
# Sizes come from stat, never from a listing: `ls -l | awk '{print $5}'` reads the GROUP as the size
# whenever the owner name contains a space, and reports a plausible-looking number for a file it never
# measured. Parse machine output, never a human-formatted rendering.
echo "=== what was scanned ==="
for f in $SCOPE; do
  if [ -d "$f" ]; then printf "  %-28s %s files\n" "$(basename "$f")/" "$(find "$f" -type f | wc -l)"
  else printf "  %-28s %s bytes\n" "$(basename "$f")" "$(stat -c %s "$f")"; fi
done

echo
if [ "$FAIL" = "0" ]; then echo "BUNDLE GATE: PASS"; else echo "BUNDLE GATE: FAIL — do not swap"; fi
exit $FAIL
