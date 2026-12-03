#!/usr/bin/env bash
# Repository hygiene: nothing left behind by the work of building it. Runs in CI on every
# pull request. Each problem is printed as `✗ <rule>: <where>`.
#
#   scripts/check-hygiene.sh             the rules that hold at every commit
#   scripts/check-hygiene.sh --release   also the end state of a released repository
#
# HYGIENE_ROOT points the check at another repository (the tests use it).
set -euo pipefail
release=0
[[ "${1:-}" == "--release" ]] && release=1
cd "${HYGIENE_ROOT:-$(dirname "$0")/..}"

fail=0
problem() {
  local rule=$1 hit
  shift
  while IFS= read -r hit; do
    [[ -n $hit ]] && echo "✗ $rule: $hit" && fail=1
  done <<<"$*"
  return 0
}

# Tracked files and new ones not ignored, that still exist.
files=$(git ls-files -co --exclude-standard | while IFS= read -r f; do [[ -f $f ]] && echo "$f"; done)
# This script and its test name the things they look for.
own='^(scripts/check-hygiene\.sh|tests/unit/hygiene\.test\.ts)$'
pick() { echo "$files" | grep -vE "$own" | grep -E "$1" || true; }
# grep over a list of files, printing file:line:text; quiet when the list is empty.
search() {
  local pattern=$1 list=$2
  [[ -z $list ]] && return 0
  echo "$list" | tr '\n' '\0' | xargs -0 grep -nHE -- "$pattern" || true
}

script=$(pick '\.(ts|tsx|js|mjs|cjs)$')
text=$(pick '(\.(ts|tsx|js|mjs|cjs|css|sh|sql|yml|yaml|json|md|toml|html)|(^|/)Dockerfile|\.env\.example)$' | grep -v '^pnpm-lock\.yaml$' || true)

# top-level: only the paths a reader expects at the root.
allowed='README.md CLAUDE.md ARCHITECTURE.md LICENSE SECURITY.md CHANGELOG.md package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json budgets.json Dockerfile docker-compose.yml .env.example eslint.config.mjs .github apps packages dev docs scripts tests .gitignore .dockerignore .prettierrc.json .prettierignore .githooks'
((release)) || allowed="$allowed .claude"
for top in $(echo "$files" | cut -d/ -f1 | sort -u); do
  [[ " $allowed " == *" $top "* ]] || problem top-level "$top"
done

# stray-file: editor, merge and backup leftovers, scratch directories, OS files.
problem stray-file "$(pick '(\.orig|\.rej|\.bak|\.swp|~|\.tmp|\.log|\.DS_Store|Thumbs\.db)$|(^|/)(scratch|tmp|spike|notes-wip)/')"

# large-file and binary.
while IFS= read -r f; do
  [[ -s $f ]] || continue
  size=$(wc -c <"$f")
  if ((size > 524288)) && [[ $f != pnpm-lock.yaml && $f != apps/web/public/geo/* ]]; then
    problem large-file "$f ($((size / 1024)) KB)"
  fi
  if ! grep -Iq '' "$f"; then
    case "$f" in
      apps/web/public/geo/*) ;;
      apps/web/public/*.png | apps/web/public/*.jpg | apps/web/public/*.webp | apps/web/public/*.avif | apps/web/public/*.ico | apps/web/public/*.woff2 | apps/web/public/geo/*.bin) ;;
      apps/web/app/*.png | apps/web/app/*.ico) ;;
      tests/visual/*.png | .github/assets/*.png | .github/assets/*.jpg) ;;
      *) problem binary "$f" ;;
    esac
  fi
done <<<"$files"

# debug-output.
problem debug-output "$(search 'console\.(log|debug|trace)\(|^[[:space:]]*debugger;?[[:space:]]*$' "$script")"

# todo-marker: work left to do is written as TODO(M<n>), and removed by that milestone.
markers=$(search '\b(TODO|FIXME|XXX|HACK)\b' "$text")
((release)) || markers=$(echo "$markers" | sed -E 's/TODO\(M([0-9]+|<n>)\)//g' | grep -E '\b(TODO|FIXME|XXX|HACK)\b' || true)
problem todo-marker "$markers"

# commented-out-code.
problem commented-out-code "$(search '^[[:space:]]*//[[:space:]]*((const|let|var|import|export|return|await|function)[[:space:]].*[;{(]|(if|for|while) \(.*\{|[A-Za-z_.]+\(.*\);)[[:space:]]*$' "$script")"

# skipped-test: a skipped test says why, with `reason:` on that line or the next three.
skipped=$(pick '^tests/.*\.(ts|tsx|mjs)$' | while IFS= read -r f; do
  awk -v file="$f" '
    { line[NR] = $0 }
    END {
      for (i = 1; i <= NR; i++) {
        if (line[i] !~ /\.(skip|fixme|todo)\(|(^|[^A-Za-z])(xit|xtest|xdescribe)\(/) continue
        if ((line[i] line[i + 1] line[i + 2] line[i + 3]) !~ /reason:/) print file ":" i ":" line[i]
      }
    }' "$f"
done)
problem skipped-test "$skipped"

# unpinned-action: every action is pinned to a commit. The one exception is the shared CI
# pipeline (prabhask5/standards), which the managed ci.yml follows at `main` by design.
problem unpinned-action "$(search 'uses:' "$(pick '^\.github/.*\.ya?ml$')" | grep -vE 'uses:[[:space:]]*(\./|[^[:space:]]+@[0-9a-f]{40}([[:space:]]|$)|prabhask5/standards/\.github/workflows/pipeline\.yml@main([[:space:]]|$))' || true)"

# personal-data: no real addresses or paths of the machine the code was written on.
# (An image named for its pixel density, `tile@2x.webp`, is not an address.)
people=$(echo "$text" | grep -v '^LICENSE$' || true)
emails=$(search '[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}' "$people" |
  grep -vE '@([A-Za-z0-9-]+\.)*example\.(com|org|net)|@[a-z0-9-]+\.local([^a-z]|$)|noreply|git@github\.com|@[0-9]x[.-]' || true)
homes=$(search '(/Users/|/home/)[A-Za-z0-9._-]+' "$people" | grep -vE '/home/node([^A-Za-z0-9._-]|$)' || true)
problem personal-data "$emails"$'\n'"$homes"

# test-location: CI only runs tests under tests/.
problem test-location "$(echo "$files" | grep -E '\.(test|spec)\.[^/]+$' | grep -v '^tests/' || true)"

if ((release)); then
  problem release-leftover "$(echo "$files" | grep -E '^(docs/milestones\.md|docs/agent-workflow\.md|\.claude/)' || true)"
  spec=$(echo "$files" | grep -E '^docs/spec/.*\.md$' || true)
  problem unticked-box "$(search '^[[:space:]]*- \[ \]' "$spec")"
  # (The section that describes this very check is not held to it.)
  problem build-wording "$(search '\bM[0-9]+\b|[Mm]ilestone' "$(echo "$spec" | grep -v '21-public-readiness' || true)")"
fi

((fail)) && exit 1
echo "ok"
