#!/usr/bin/env bash
# R-35 — READ BACK EVERY STORE IN DATA_DIR, NOT A HAND-MAINTAINED LIST OF TWO.
#
# WHY THIS EXISTS. `cp -a "$DATA_DIR" "$ROLLBACK/"` copies the whole directory, so every store is in the
# rollback target — including ones added after the runbook was written. The read-back verification did
# not follow: it named `accounts.json` and `roles.json`, so every other store was copied and never
# checked. A list a human maintains is the same shape as the four defects this project has already
# recorded; the fix is to stop maintaining a list.
#
# NOTHING FOUND IS NOT SUCCESS. If the glob matches no store, that is a failure to look — a mistyped
# DATA_DIR, a directory that did not exist, a permission error — and it exits 3, not 0. A verification
# that reports "all clean" over an empty set is the reassuring direction and it is how this gets missed.
#
# EXIT CODES, distinct on purpose:
#   0  every store read back
#   1  at least one store failed (named, with the reason)
#   3  could not look (no directory, or no *.json in it) — never conflated with 0
#   2  usage
#
# USAGE, one per loop in the runbook:
#   docs/deploy-store-readback.sh verify  "$DATA_DIR"                 # after the swap, before declaring done
#   docs/deploy-store-readback.sh compare "$DATA_DIR" "$ROLLBACK/data" # after cp -a, before touching anything
#
# `compare` is byte-for-byte against the copy, so a truncated or partially-written store is caught where
# it matters — before the thing it is a rollback for has been changed.

set -u

usage() {
  echo "usage: $0 verify <DATA_DIR>" >&2
  echo "       $0 compare <DATA_DIR> <BACKUP_DIR>" >&2
  exit 2
}

# Parse with the same runtime that will read these files in anger. `test -s` would accept a truncated
# store and a half-written array; "it exists and is non-empty" is not "it reads back".
#
# THE REASON IS THE NODE ERROR'S OWN FIRST LINE, not the first line of what node printed. Letting the
# stack through reported `<anonymous_script>:1` as the reason a store failed — measured — which tells a
# deploy operator nothing at 2am. The probe catches and prints the message itself.
#
# AND IT RETURNS THE REASON ON STDOUT rather than through a shared temp file. /tmp/.readback.err was
# one path for every store and every concurrent run: a stale one from an earlier failure would be
# reported against a later store, which is a wrong answer in the confusing direction.
parses() {
  node -e '
    const fs = require("fs");
    try {
      const v = JSON.parse(fs.readFileSync(process.argv[1], "utf8"));
      if (v === null || typeof v !== "object") {
        console.log("top level is " + (v === null ? "null" : typeof v) + ", expected an object or array");
        process.exit(1);
      }
      console.log(String(Array.isArray(v) ? v.length : Object.keys(v).length));
    } catch (err) {
      console.log(String(err.message).split("\n")[0]);
      process.exit(1);
    }
  ' "$1" 2>&1
}

stores_in() {
  # -maxdepth 1 so DATA_DIR/backups/ is not walked: those are copies, they are not the live stores, and
  # a stale one failing would report a defect in something nothing reads.
  find "$1" -maxdepth 1 -type f -name '*.json' 2>/dev/null | sort
}

cmd="${1:-}"
case "$cmd" in
  verify)
    [ $# -eq 2 ] || usage
    dir="$2"
    if [ ! -d "$dir" ]; then echo "COULD NOT LOOK — $dir is not a directory" >&2; exit 3; fi
    list=$(stores_in "$dir")
    if [ -z "$list" ]; then echo "COULD NOT LOOK — no *.json in $dir. An empty verification is not a clean one." >&2; exit 3; fi
    bad=0; n=0
    while IFS= read -r f; do
      n=$((n + 1))
      if out=$(parses "$f"); then
        printf '  ok    %-28s %s record(s)\n' "$(basename "$f")" "$out"
      else
        bad=$((bad + 1))
        printf '  FAIL  %-28s %s\n' "$(basename "$f")" "$out"
      fi
    done <<EOF
$list
EOF
    echo "  $((n - bad)) of $n store(s) read back in $dir"
    [ "$bad" -eq 0 ] || exit 1
    ;;

  compare)
    [ $# -eq 3 ] || usage
    src="$2"; dst="$3"
    if [ ! -d "$src" ]; then echo "COULD NOT LOOK — $src is not a directory" >&2; exit 3; fi
    if [ ! -d "$dst" ]; then echo "COULD NOT LOOK — $dst is not a directory" >&2; exit 3; fi
    list=$(stores_in "$src")
    if [ -z "$list" ]; then echo "COULD NOT LOOK — no *.json in $src. An empty comparison is not a clean one." >&2; exit 3; fi
    bad=0; n=0
    while IFS= read -r f; do
      n=$((n + 1))
      b="$(basename "$f")"
      if [ ! -f "$dst/$b" ]; then
        bad=$((bad + 1)); printf '  FAIL  %-28s not in the rollback copy at all\n' "$b"
      elif ! cmp -s "$f" "$dst/$b"; then
        bad=$((bad + 1))
        printf '  FAIL  %-28s copy differs (%s vs %s bytes)\n' "$b" "$(wc -c <"$f" | tr -d ' ')" "$(wc -c <"$dst/$b" | tr -d ' ')"
      else
        printf '  ok    %-28s identical in the copy\n' "$b"
      fi
    done <<EOF
$list
EOF
    # A store present in the COPY but not in the source is reported too. It means the copy is from a
    # different tree than the one being rolled back to, and that is worth knowing before relying on it.
    while IFS= read -r f; do
      [ -n "$f" ] || continue
      b="$(basename "$f")"
      [ -f "$src/$b" ] || printf '  note  %-28s in the copy but not in %s\n' "$b" "$src"
    done <<EOF
$(stores_in "$dst")
EOF
    echo "  $((n - bad)) of $n store(s) match the copy in $dst"
    [ "$bad" -eq 0 ] || exit 1
    ;;

  *) usage ;;
esac
