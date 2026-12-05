#!/usr/bin/env bash
# Local quality gates. One script holds the checks.
# Git hooks (.githooks/*), Claude Code hooks (.claude/hooks/*), and local runs all call this script.
#
#   scripts/gate.sh fast           repo rules + lint-staged on staged files (pre-commit)
#   scripts/gate.sh rules          repo rules only (docs-only pre-push)
#   scripts/gate.sh check          changed-package typecheck + lint via Turbo (Claude Stop hook)
#   scripts/gate.sh full           repo rules + prettier check + turbo typecheck/lint/test (pre-push)
#   scripts/gate.sh format <file>  prettier + eslint --fix on one edited file (Claude PostToolUse)
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

format_file() {
  local f="${1:-}"
  [ -n "$f" ] && [ -f "$f" ] || return 0
  case "$f" in
    *.ts | *.tsx | *.js | *.mjs | *.cjs | *.json | *.yml | *.yaml)
      pnpm exec prettier --write --log-level warn "$f" >&2
      ;;
    *)
      return 0
      ;;
  esac
  case "$f" in
    */apps/*.ts | */apps/*.tsx | */apps/*.js | */apps/*.mjs | apps/*.ts | apps/*.tsx | apps/*.js | apps/*.mjs | \
    */packages/*.ts | */packages/*.tsx | */packages/*.js | */packages/*.mjs | packages/*.ts | packages/*.tsx | packages/*.js | packages/*.mjs)
      local out
      out=$(pnpm exec eslint --max-warnings=0 --fix "$f" 2>&1) || {
        echo "$out" | tail -30 >&2
        return 1
      }
      ;;
  esac
}

case "${1:-}" in
  rules)
    "$ROOT/scripts/check-repo-rules.sh"
    ;;
  fast)
    "$ROOT/scripts/check-repo-rules.sh"
    if [ -f "$ROOT/package.json" ]; then
      pnpm exec lint-staged --quiet
    fi
    ;;
  format)
    shift
    format_file "${1:-}"
    ;;
  check)
    [ -f "$ROOT/package.json" ] || exit 0
    out=$(pnpm turbo run typecheck lint --output-logs=errors-only 2>&1) || {
      echo "$out" | tail -40 >&2
      exit 1
    }
    ;;
  full)
    "$ROOT/scripts/check-repo-rules.sh"
    if [ ! -f "$ROOT/package.json" ]; then
      echo "gate(full): no package.json yet, skipping typecheck lint test" >&2
      exit 0
    fi
    pnpm exec prettier --check .
    pnpm turbo run typecheck lint test
    ;;
  *)
    echo "usage: scripts/gate.sh fast|rules|check|full|format <file>" >&2
    exit 1
    ;;
esac
