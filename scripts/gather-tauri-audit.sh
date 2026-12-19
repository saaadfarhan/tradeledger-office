#!/usr/bin/env bash
set -euo pipefail

DOMAIN="${1:-all}"
ROOT="$(git rev-parse --show-toplevel 2>/dev/null || pwd)"
cd "$ROOT"

echo "## Repo & Routing"
git status -s || true
wc -l AGENTS.md 2>/dev/null || true
sed -n '/<!-- AUTO-ROUTING:START -->/,/<!-- AUTO-ROUTING:END -->/p' AGENTS.md 2>/dev/null || true

echo "## Bridge Fallbacks & Invoke Map"
ast-grep run -p 'throw new Error($MSG)' src/api/officeBridge.ts 2>/dev/null || true
rg -n 'invoke(Mutation)?\("[^"]+"|methodName === "[^"]+"' src/api/officeBridge.ts || true

echo "## Rust Commands & Handler"
rg -n 'tauri::command\(\s*rename\s*=\s*"[^"]+"' src-tauri/src/lib.rs || true
rg -n 'invoke_handler\(tauri::generate_handler!\[[^\]]+\]\)' src-tauri/src/lib.rs || true

echo "## Drift (Rust rename vs officeBridge literals/keys)"
comm -23 \
  <(rg -o 'tauri::command\(\s*rename\s*=\s*"[^"]+"' src-tauri/src/lib.rs | sed -E 's/.*"([^"]+)"/\1/' | sort -u) \
  <(rg -o '"[a-z]+:[a-z0-9:_-]+"' src/api/officeBridge.ts | tr -d '"' | sort -u) || true

echo "## Types & Inventory"
rg -n 'export (interface|type) ' src/types.ts || true
if [ "$DOMAIN" = "all" ]; then
  rg -n '^\|\s*`' docs/tauri-migration-inventory.md || true
else
  rg -n -i "$DOMAIN" docs/tauri-migration-inventory.md || true
fi

echo "## Domain Call Sites & Rust Signatures ($DOMAIN)"
if [ "$DOMAIN" = "all" ]; then
  rg -n 'officeBridge\.[a-zA-Z0-9_]+\.[a-zA-Z0-9_]+' src/app/App.tsx || true
else
  rg -n -i "(officeBridge\.${DOMAIN}\.|${DOMAIN}:[a-z0-9:_-]+|${DOMAIN}_[a-z0-9_]+)" src/app/App.tsx src/api/officeBridge.ts || true
  rg -n -A 4 -i "tauri::command\(\s*rename\s*=\s*\"${DOMAIN}(:|\" )" src-tauri/src/lib.rs || true
fi
