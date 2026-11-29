#!/usr/bin/env bash
# Deploy boot guard — run on the server after §7.5, before §9.
#
#   ssh <server> 'bash -s -- <expected-short-sha>' < docs/deploy-boot-guard.sh
#
# WHY THIS FILE EXISTS (instrument defect #14). The previous guard asserted `GET /me` returns 401.
# `/me` is not a route. In production a catch-all serves index.html for any non-API GET, so it returned
# 200 and HTML; in development other middleware answered with 401 and the guard went green. Its result
# tracked which MODE the server was in, not whether the server was healthy — and it would have passed
# on a completely broken deploy, because the SPA fallback answers whether or not the API is mounted.
#
# ── READING THE BOOT LOG: TWO LINES THAT ARE NOT PROBLEMS ──────────────────────────────────────
#
# `[roles] DRIFT: roles.json diverges from DEFAULT_ROLES (9): admin.actions, ceo.actions, ...`
#
#   This has appeared in EVERY boot log for the length of this project and nobody had established why.
#   It is not a fault and it is not new. roles.json carried SEVENTEEN distinct capability names while
#   DEFAULT_ROLES defines nine: the extra seven — approveHrTicket, createTicket, updateActionTicket,
#   syncTicketToOdoo, seeFinancials, seeInternalNotes, uploadDocument — existed ONLY in the live store,
#   in no guard and no UI, and predate ASSIGNABLE_ACTIONS which now filters them out of any save.
#   R-22 / UID 1528 added a boot migration that drops them once, with a backup and a per-role log.
#   AFTER THAT MIGRATION HAS RUN ONCE, the `.actions` entries stop appearing and whatever remains in
#   this line is real drift worth reading. Do not re-investigate the historical form.
#
# `[roles] UID 1528: examined N role(s) against M assignable name(s) — 0 unknown. Already normalised.`
#
#   The migration reporting that it ran and found nothing to do. Its ABSENCE is the thing to notice:
#   the line is printed on every boot precisely so that silence means "the migration did not run"
#   rather than "there was nothing to do". Those two are indistinguishable without it.
#
# THE THREE RULES THIS GUARD IS BUILT ON:
#
#   1. Assert on a route that EXISTS. Verified at the time of writing: `/integrations/odoo/data` is
#      registered and gated. If a future refactor moves it, this guard must fail loudly (it does — see
#      the content-type assertion) rather than quietly start testing the fallback.
#
#   2. Assert on a GATED route, not a public one.
#
#      ⚠ DO NOT "FIX" THIS GUARD TO USE `/integrations/odoo/me`. You will want to. It is the obvious
#      identity endpoint, it is a real route (unlike the `/me` that caused #14), the harnesses all use it
#      for readiness, and unauthenticated it returns a clean 401. Every one of those is true and it is
#      still the wrong target.
#
#      `/integrations/odoo/me` is listed in PUBLIC_INTEGRATION_PATHS (server/index.js, alongside
#      /signin and /signout) and is DELIBERATELY SESSIONLESS. Its 401 is produced by the handler
#      itself — the body is {"error":"Not authenticated."} with NO `code` field, which is the visible
#      tell. So it would return exactly that 401 with the session middleware unmounted, misconfigured,
#      or deleted. It proves the process is answering; it proves nothing about authentication.
#
#      That is #14 recurring one level down, inside #14's own remedy: the natural target, chosen for
#      good-sounding reasons, that cannot fail in the way the check exists to detect. A gated route's
#      401 proves the gate is LOADED and REJECTING, which is the only property worth asserting here.
#
#      If you need a readiness probe rather than an auth assertion, /integrations/odoo/me is correct for
#      that — the harnesses use it exactly that way. Readiness and gating are different questions; this
#      guard asks the second one.
#
#   3. Assert the response is JSON with `code:"UNAUTHENTICATED"`, not merely that the status is 401.
#      This is the anti-#14 measure: a route that has ceased to exist returns the SPA's HTML, and this
#      assertion fails on it. A bare status check cannot tell "gated" from "gone".
#
# Every check prints what it MEASURED, not just pass/fail, so a green run can be audited rather than
# trusted. Exit 1 on any failure.

set -uo pipefail
EXPECTED_SHA="${1:-}"
APP=/home/ubuntu/kozman-dashboard
BASE=http://127.0.0.1:5000
GATED=/integrations/odoo/data       # rule 1+2: exists, and requires a session
FAIL=0

ok()   { printf "  PASS  %-46s %s\n" "$1" "${2:-}"; }
bad()  { printf "  FAIL  %-46s %s\n" "$1" "${2:-}"; FAIL=1; }

# ── UID 1740: the write gate's verdict, read from THIS boot's log, and the deploy FAILS without it ──
#
# WHY A CHECK AND NOT JUST A LINE. Refusals were logged; what they never were is ENFORCED. The scheduled
# gate's skip line (`[scheduler] <job> skipped`) arrived in the same commit as the gate itself (38adb2d,
# 2026-09-12), so no scheduled refusal has ever gone unlogged. The interactive rejector is older: it has
# existed since the repository's first commit (2860155), keyed on the URL and logging nothing server-side
# (the caller got a 403); R-36 (2d5b248, 2026-09-08) re-keyed it on the database and added
# `[env-refusal] write blocked`. The week of refused writes is not dated anywhere in the repository, so
# whether its interactive refusals were logged depends on whether it fell after 2026-09-08, which the repo
# cannot settle. Either way: one more line in a log nobody reads changes nothing. A deploy that fails
# unless the boot says PERMITTED does.
#
# ASSERT PERMITTED, NOT "NOT UNSET". A wrong Odoo HOST prints a NAMED database with a different refusal
# (`database=kozmandb; ... verdict=REFUSED (ODOO_TARGET_UNAPPROVED ...)`), which a check for the unset
# marker passes straight through.
#
# COMPARE THE WHOLE LINE, NOT SUBSTRINGS. Checking for `database=kozmandb;` and `verdict=PERMITTED;` passed
# `... verdict=PERMITTED; scheduled writes will refuse.` (independent audit, 1740c). The expected line is
# a literal, pinned to the SHIPPED builder by docs/deploy-boot-guard-write-gate.test.mjs, which asserts it
# equals scheduledOdooTargetVerdictLine() for kozmandb — so a wording change fails that test, not a deploy.
# It includes the allowlist on purpose: widening the allowlist is a policy change, and must update this line.
#
# EXACTLY ONE. Zero means the line was never printed (or the log window missed the boot); two means two
# boots inside one start window, or a line printed twice — neither is a state to deploy on.
EXPECTED_WRITE_GATE_LINE='[odoo-write-gate] database=kozmandb; allowlist=[kozmandb]; verdict=PERMITTED; scheduled writes will run.'

write_gate_verdict_check() {
  local log="$1" count got
  count=$(printf '%s\n' "$log" | grep -cF '[odoo-write-gate]')
  if [ "$count" != "1" ]; then
    bad "write gate: exactly one verdict line" "$count line(s) — the boot did not state the gate's verdict exactly once"
    return
  fi
  ok "write gate: exactly one verdict line" ""
  # Keep from the marker to the end of the line, dropping the journal's timestamp/host/pid prefix.
  got=$(printf '%s\n' "$log" | grep -F '[odoo-write-gate]' | sed 's/^.*\(\[odoo-write-gate\]\)/\1/')
  if [ "$got" = "$EXPECTED_WRITE_GATE_LINE" ]; then
    ok "write gate: PERMITTED for kozmandb, whole line" ""
  else
    bad "write gate: PERMITTED for kozmandb, whole line" "got: $(printf '%.170s' "$got")"
  fi
}

# Test entry point — runs ONLY the write-gate check against a log file, exactly as the deploy run applies
# it to the journal. Used by docs/deploy-boot-guard-write-gate.test.mjs. A sha argument never takes this form.
if [ "${1:-}" = "--print-expected-write-gate-line" ]; then
  printf '%s\n' "$EXPECTED_WRITE_GATE_LINE"
  exit 0
fi
if [ "${1:-}" = "--check-write-gate-log" ]; then
  [ -r "${2:-}" ] || { echo "cannot read log file '${2:-}'"; exit 2; }
  write_gate_verdict_check "$(cat "$2")"
  if [ "$FAIL" = "0" ]; then echo "WRITE-GATE CHECK: PASS"; else echo "WRITE-GATE CHECK: FAIL"; fi
  exit $FAIL
fi

echo "=== process is alive and is the one owning the port ==="
ACTIVE=$(systemctl is-active kozman-dashboard 2>/dev/null)
[ "$ACTIVE" = "active" ] && ok "systemd active" "$ACTIVE" || bad "systemd active" "$ACTIVE"

MAINPID=$(systemctl show kozman-dashboard -p MainPID --value 2>/dev/null)
PORTPID=$(sudo ss -lptn 'sport = :5000' 2>/dev/null | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2)
if [ -n "$PORTPID" ] && [ "$MAINPID" = "$PORTPID" ]; then
  ok ":5000 owned by the service" "pid $PORTPID"
else
  # This is the EADDRINUSE trap: an OLD process can hold the port and answer every request, making a
  # failed deploy look identical to a successful one. Identity, not reachability.
  bad ":5000 owned by the service" "MainPID=$MAINPID portPID=${PORTPID:-NONE} — a stale process may be answering"
fi

NR=$(systemctl show kozman-dashboard -p NRestarts --value 2>/dev/null)
[ "$NR" = "0" ] && ok "NRestarts" "0" || bad "NRestarts" "$NR — it is crash-looping"

echo
echo "=== the API is mounted AND the session gate rejects (rules 1-3) ==="
BODY=$(curl -s "$BASE$GATED")
CODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE$GATED")
CT=$(curl -s -o /dev/null -w "%{content_type}" "$BASE$GATED")

[ "$CODE" = "401" ] && ok "$GATED status" "401" || bad "$GATED status" "$CODE (200+HTML means the SPA fallback answered — the route is GONE, not gated)"

case "$CT" in
  application/json*) ok "response is JSON" "$CT" ;;
  *)                 bad "response is JSON" "$CT — HTML here means the route does not exist (#14)" ;;
esac

case "$BODY" in
  *'"code":"UNAUTHENTICATED"'*) ok "session gate rejecting" 'code=UNAUTHENTICATED' ;;
  *)                            bad "session gate rejecting" "body=$(printf '%.60s' "$BODY")" ;;
esac

echo
echo "=== negative control — the guard can tell a real route from the fallback ==="
# If this DOESN'T return HTML, the fallback is not behaving as assumed and the assertions above are
# not resting on what they claim to rest on. A guard that cannot distinguish its two outcomes is #14.
NCT=$(curl -s -o /dev/null -w "%{content_type}" "$BASE/this-route-does-not-exist")
case "$NCT" in
  text/html*) ok "unknown path returns the SPA" "$NCT" ;;
  *)          bad "unknown path returns the SPA" "$NCT — fallback behaviour changed; re-verify rule 1" ;;
esac

echo
echo "=== the SPA is served, and it is the build we shipped ==="
ROOT=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/")
[ "$ROOT" = "200" ] && ok "GET / " "200" || bad "GET / " "$ROOT"

ASSET=$(curl -s "$BASE/" | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' | head -1)
if [ -n "$ASSET" ]; then
  ACODE=$(curl -s -o /dev/null -w "%{http_code}" "$BASE/$ASSET")
  [ "$ACODE" = "200" ] && ok "bundle referenced by index.html" "$ASSET" \
                       || bad "bundle fetches" "$ASSET -> $ACODE (index.html points at a file that is not there)"
else
  bad "bundle reference" "index.html names no asset"
fi

echo
echo "=== the tree serving is the tree we deployed ==="
STAMP=$(grep ^short= "$APP/DEPLOYED_SHA" 2>/dev/null | cut -d= -f2)
if [ -z "$EXPECTED_SHA" ]; then
  ok "DEPLOYED_SHA present" "${STAMP:-MISSING} (no expected value passed)"
elif [ "$STAMP" = "$EXPECTED_SHA" ]; then
  ok "DEPLOYED_SHA matches" "$STAMP"
else
  bad "DEPLOYED_SHA matches" "stamp=$STAMP expected=$EXPECTED_SHA"
fi

echo
echo "=== boot log — anchored to THIS service start, not a rolling window ==="
# An earlier draft used `--since -5m`. Run six minutes after the swap, that window no longer contains
# the boot at all, so every "no EADDRINUSE" check passes VACUOUSLY — green over a log it never read.
# Same family as the defects this guard exists for, found by noticing the DRIFT count had gone to 0 when
# the boot log demonstrably contained one. The window must be tied to the subject, not to the clock.
SINCE=$(systemctl show kozman-dashboard -p ActiveEnterTimestamp --value 2>/dev/null)
if [ -z "$SINCE" ]; then
  bad "boot window resolvable" "ActiveEnterTimestamp empty — cannot scope the log to this start"
  LOG=""
else
  LOG=$(sudo journalctl -u kozman-dashboard --since "$SINCE" --no-pager 2>/dev/null)
  NLINES=$(printf '%s' "$LOG" | grep -c . )
  # PRECONDITION: the log must be non-empty and must contain the listen line. Without this, every
  # absence-assertion below is unfalsifiable.
  if [ "$NLINES" -gt 0 ]; then ok "boot log captured" "$NLINES lines since $SINCE"
  else bad "boot log captured" "EMPTY — absence checks below would be vacuous"; fi
  case "$LOG" in
    *"API running on"*) ok "startup reached the listen line" "" ;;
    *)                  bad "startup reached the listen line" "the process started but never announced a listener" ;;
  esac
fi

for pat in EADDRINUSE SyntaxError "Cannot find module" "UnhandledPromiseRejection"; do
  n=$(printf '%s' "$LOG" | grep -c "$pat")
  [ "$n" = "0" ] && ok "no $pat" "" || bad "no $pat" "$n occurrence(s)"
done
echo
echo "=== the write gate's verdict — from the same boot log (UID 1740) ==="
write_gate_verdict_check "$LOG"

# Not a failure — recorded so a green run still shows it, because it is expected and pre-existing.
DRIFT=$(printf '%s' "$LOG" | grep -c "\[roles\] DRIFT" || true)
printf "  NOTE  %-46s %s\n" "roles.json DRIFT lines" "$DRIFT (expected, pre-existing, not caused by deploy)"

echo
if [ "$FAIL" = "0" ]; then echo "BOOT GUARD: PASS"; else echo "BOOT GUARD: FAIL — do not proceed to §9; roll back"; fi
exit $FAIL
