#!/bin/sh
# Optional pre-commit hook (no dependency of the project):
#   1. refuses staged files under the internal folders that are never published,
#   2. scans the staged changes for secrets with gitleaks, when it is installed.
# Install it once in your clone:
#   ln -s "$PWD/scripts/pre-commit-secret-scan.sh" "$(git rev-parse --git-path hooks)/pre-commit"
# Bypassing it (git commit --no-verify) is possible, but the CI scans the full history again.
set -eu

blocked=$(git diff --cached --name-only --diff-filter=ACMR |
  grep -E '^(plan|memory|design|resources|screenShots_sevDesk|\.claude)/|^CLAUDE\.md$' || true)
if [ -n "$blocked" ]; then
  echo "pre-commit: these files are internal working material and are never committed:" >&2
  printf '%s\n' "$blocked" | sed 's/^/  /' >&2
  echo "Unstage them with: git restore --staged <file>" >&2
  exit 1
fi

if ! command -v gitleaks >/dev/null 2>&1; then
  cat >&2 <<'MSG'
pre-commit: gitleaks is not installed – staged changes were NOT scanned for secrets.
Install it (one binary, MIT licence) from https://github.com/gitleaks/gitleaks/releases or with
your package manager (e.g. `brew install gitleaks`), then commit again.
MSG
  exit 0
fi

root=$(git rev-parse --show-toplevel)
exec gitleaks git --pre-commit --staged --redact --no-banner --config "$root/.gitleaks.toml" "$root"
