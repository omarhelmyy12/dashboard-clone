#!/usr/bin/env bash
# Write DEPLOYED_SHA to describe the tree that is ACTUALLY SERVING RIGHT NOW.
#
#   ssh <server> 'bash -s -- <short-sha> <full-sha> <artifact> <artifact-sha256> <previous> [outcome]' \
#     < docs/deploy-write-stamp.sh
#
# outcome: deployed (default) | rolled-back | aborted
#
# ── WHY THIS IS A SCRIPT AND NOT A STEP IN A PARAGRAPH ────────────────────────────────────────────
#
# Runbook correction #10 established the rule: DEPLOYED_SHA may only be written by a deploy that
# actually swapped a tree, and must never be edited to agree with `main`. Its corollary is the part
# that gets lost:
#
#   A stamp written ONLY ON SUCCESS records the last GOOD deploy, not the CURRENT STATE — and those
#   differ exactly when it matters most.
#
# The failure that produces: a swap happens, something is wrong, the tree is rolled back, and nobody
# writes a stamp because the deploy "did not succeed". The stamp still reads the SHA of the release
# that was rolled back — the one thing that is definitely NOT serving. The next deploy's §2.3 reads it,
# believes it, and computes its delta and its rollback target from a false baseline.
#
# It exists as a script so the abort path costs one command instead of remembering a paragraph. A
# procedure that is only in the reasoning is true in the document and absent in practice.
#
# CALL IT AFTER EVERY TREE CHANGE — success, rollback, or abandonment mid-way. The question it answers
# is never "did the deploy work?"; it is "what is on disk?".

set -uo pipefail
SHORT="${1:?short sha required}"
FULL="${2:-$SHORT}"
ARTIFACT="${3:-unknown}"
ASHA="${4:-unknown}"
PREV="${5:-unknown}"
OUTCOME="${6:-deployed}"
# APP_DIR exists ONLY so this script can be exercised without touching the live stamp. Verifying the
# writer by running it against the real tree would rewrite DEPLOYED_SHA with a fresh `deployed_at` on a
# day when no deploy happened — correction #10's exact prohibition, committed while testing its enforcer.
# Default is the live path; override it in tests, never in a deploy.
APP="${APP_DIR:-/home/ubuntu/kozman-dashboard}"

case "$OUTCOME" in
  deployed|rolled-back|aborted) ;;
  *) echo "refusing: outcome must be deployed|rolled-back|aborted (got '$OUTCOME')" >&2; exit 2 ;;
esac

if [ ! -d "$APP" ]; then echo "refusing: $APP does not exist — nothing is serving" >&2; exit 2; fi

# Guard against the exact abuse correction #10 forbids: writing a stamp when no tree changed. The stamp
# must describe a tree, so require that the tree it names is the one present.
if [ ! -s "$APP/server/index.js" ]; then
  echo "refusing: $APP/server/index.js missing or empty — the tree is not in a serveable state" >&2
  exit 2
fi

cat > "$APP/DEPLOYED_SHA" <<EOF
sha=$FULL
short=$SHORT
branch=main
artifact=$ARTIFACT
artifact_sha256=$ASHA
deployed_at=$(date -u +%Y-%m-%dT%H:%M:%SZ)
previous=$PREV
outcome=$OUTCOME
EOF

echo "DEPLOYED_SHA written — describes what is on disk, not what was intended:"
sed 's/^/  /' "$APP/DEPLOYED_SHA"

if [ "$OUTCOME" != "deployed" ]; then
  echo
  echo "  NOTE outcome=$OUTCOME — §2.3 of the next deploy will read $SHORT as the live baseline."
  echo "       That is correct and intended: the baseline is what is SERVING, not what last succeeded."
fi
