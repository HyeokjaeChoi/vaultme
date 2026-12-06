#!/usr/bin/env bash
# Stop: when code or its config changed (working tree or this branch), typecheck and lint must pass before Claude ends its turn.
# Exit 2 makes Claude continue and fix. Delegates actual checks to scripts/gate.sh check.
cd "$CLAUDE_PROJECT_DIR" || exit 0
[ -f package.json ] || exit 0
paths=('*.ts' '*.tsx' '*.js' '*.mjs' '*.cjs' '*package.json' '*tsconfig*.json' '*eslint.config.*')
base=$(git merge-base HEAD origin/main 2>/dev/null)
{ git status --porcelain -- "${paths[@]}"; [ -n "$base" ] && git diff --name-only "$base" HEAD -- "${paths[@]}"; } | grep -q . || exit 0
"$CLAUDE_PROJECT_DIR/scripts/gate.sh" check || exit 2
exit 0
