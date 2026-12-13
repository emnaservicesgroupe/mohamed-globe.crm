#!/bin/bash
cd "$(dirname "$0")"
export PATH="$(ls -d "$HOME"/.nvm/versions/node/v2*/bin 2>/dev/null | tail -1):/opt/homebrew/bin:/usr/local/bin:$PATH"
[ -d node_modules ] || npm ci
node scripts/local.mjs --practice
