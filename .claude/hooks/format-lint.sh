#!/usr/bin/env bash
# PostToolUse(Edit/Write): delegate single-file format and lint to scripts/gate.sh.
# Exit 2 shows lint errors to Claude (the edit stays).
f=$(jq -r '.tool_input.file_path // empty')
cd "$CLAUDE_PROJECT_DIR" || exit 0
[ -n "$f" ] && [ -f "$f" ] || exit 0
"$CLAUDE_PROJECT_DIR/scripts/gate.sh" format "$f" || exit 2
exit 0
