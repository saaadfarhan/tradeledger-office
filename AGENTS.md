# Migration Guidelines (Electron -> Tauri 2)

- Always check `docs/tauri-migration-inventory.md` and `src/types.ts` for exact method names, signatures, and DTO shapes.
- Port ONLY the explicitly requested commands/domain per task; leave unrelated Tauri stubs in `src/api/officeBridge.ts` throwing their "not yet implemented" errors.
- Keep Electron pass-through behavior in `src/api/officeBridge.ts` intact.
- Do not modify or delete existing Electron user data files unless explicitly asked.
- Update `docs/tauri-migration-inventory.md` as commands are ported.
- If `pnpm` or `node` is not found in default `PATH`, prepend `/home/saad/.nvm/versions/node/v24.22.1/bin:/home/saad/.local/share/pnpm/bin` to `PATH`.
- Use `ast-grep` via shell for symbol, handler, and pattern lookups instead of Serena.
- Do not call `serena.initial_instructions` or `context7` unless explicitly requested in the prompt.

<!-- AUTO-ROUTING:START -->
## Auto-Generated Routing
- DTOs/signatures: `src/types.ts`
- Migration inventory: `docs/tauri-migration-inventory.md`
- Unported Tauri bridge fallback: `src/api/officeBridge.ts:215` (`Tauri handler not yet implemented: ${methodName}`).
- Active modified files:
  - docs/tauri-migration-inventory.md
  - electron/database.cjs
  - electron/database.test.cjs
  - electron/main.cjs
  - electron/preload.cjs
  - src-tauri/src/lib.rs
  - src/api/officeBridge.ts
<!-- AUTO-ROUTING:END -->
