#!/usr/bin/env bash
# run_gate_symlink.sh — a gate script named through a symlinked directory must still RUN.
#
#   run_gate_symlink.sh <repo>
#
# Node resolves symlinks in import.meta.url but not in argv[1]. A script that compares
# the two unresolved to ask "am I the main module?" does nothing under a symlinked
# path, such as macOS's /var or /tmp, and exits 0. That is a gate that passes because
# it never ran. So:
#
#   A. every node script here with that test is in the table below (or is the one
#      vendored copy, which this repository may not edit);
#   B. each one, named through a symlink and given input it must refuse, fails and says
#      why. So it does when named by its real path, so the input itself is refused;
#   C. the check can fail: a script with the old comparison is named as one that
#      never ran.
#
# Needs node; degrades to a loud [SKIP] without it, as the gates it checks do.
set -u
src="$(cd "$1" && pwd -P)"
fail=0
ok()  { echo "  ok   $1"; }
bad() { echo "  FAIL $1"; fail=$((fail + 1)); }

if ! command -v node >/dev/null 2>&1; then
    echo "  [SKIP] gate_symlink: 'node' not found — nothing was checked."
    exit 0
fi

# script | the arguments it must refuse
table='scripts/check-attribution.mjs|/no-such-directory
scripts/check-open-boundary.mjs|/no-such-directory
scripts/history-scan.mjs|--repo /no-such-directory --check
tests/wasm_glue_shape.mjs|/no-such-directory/insimul.mjs'
# Copied byte for byte from @insimul/core, so it is fixed there. No gate here runs it
# as a script; check-open-boundary.mjs and history-scan.mjs import its functions.
vendored='scripts/check-pack-provenance.mjs'

tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
ln -s "$src" "$tmp/link"

# ── A. the table is whole ────────────────────────────────────────────────────

want="$(printf '%s\n%s\n' "$(printf '%s\n' "$table" | cut -d'|' -f1)" "$vendored" | sort)"
got="$(cd "$src" && grep -l 'isMain' scripts/*.mjs tests/*.mjs corebridge/tools/*.mjs 2>/dev/null | sort)"
if [ "$got" = "$want" ]; then
    ok "A: $(printf '%s\n' "$got" | wc -l | tr -d ' ') script(s) ask whether they are the main module; all are listed, 1 as vendored"
else
    bad "A: the scripts that ask whether they are the main module are not the ones listed here"
    diff <(printf '%s\n' "$want") <(printf '%s\n' "$got") | sed 's/^/       /'
fi

# ── B. each one runs through a symlink ───────────────────────────────────────

# ran <script path> <args…>: the script refused its input and said why.
ran() {
    local out
    if out="$(node "$@" 2>&1)"; then return 1; fi
    [ -n "$out" ]
}
while IFS='|' read -r script args; do
    # shellcheck disable=SC2086 — the arguments are words
    if ! ran "$src/$script" $args; then
        bad "B: $script does not refuse '$args' by its real path, so this check proves nothing about it"
    elif ran "$tmp/link/$script" $args; then
        ok "B: $script runs when named through a symlink"
    else
        bad "B: $script did NOT run when named through a symlink (it exited 0 or said nothing)"
    fi
done <<< "$table"

# ── C. negative control ──────────────────────────────────────────────────────

mkdir "$tmp/real"
cat > "$tmp/real/old.mjs" <<'JS'
import path from 'node:path';
const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname);
if (isMain) {
  console.error('refused');
  process.exit(1);
}
JS
ln -s "$tmp/real" "$tmp/old-link"
real="$(cd "$tmp/real" && pwd -P)"
if ran "$real/old.mjs" && ! ran "$tmp/old-link/old.mjs"; then
    ok "C: negative control — the old comparison runs by its real path and is caught through a symlink"
else
    bad "C: negative control FAILED — the old comparison was not caught, so check B proves nothing"
fi

if [ "$fail" -eq 0 ]; then
    echo "gate_symlink: PASS"
    exit 0
fi
echo "gate_symlink: $fail check(s) FAILED"
exit 1
