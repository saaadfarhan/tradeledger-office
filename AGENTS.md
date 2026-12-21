# Migration Guidelines (Electron -> Tauri 2)

- Always check `docs/tauri-migration-inventory.md` and `src/types.ts` for exact method names, signatures, and DTO shapes.
- Port ONLY the explicitly requested commands/domain per task; leave unrelated Tauri stubs in `src/api/officeBridge.ts` throwing their "not yet implemented" errors.
- Tauri is the only desktop runtime; Electron compatibility was removed. Preserve read-only legacy data migration in Rust and do not modify source user data.
- Do not modify or delete existing Electron user data files unless explicitly asked.
- Update `docs/tauri-migration-inventory.md` as commands are ported.
- If `pnpm` or `node` is not found in default `PATH`, prepend `/home/saad/.nvm/versions/node/v24.22.1/bin:/home/saad/.local/share/pnpm/bin` to `PATH`.
- Use `ast-grep` via shell for symbol, handler, and pattern lookups instead of Serena.
- Do not call `serena.initial_instructions` or `context7` unless explicitly requested in the prompt.

<!-- AUTO-ROUTING:START -->
## Auto-Generated Routing
- DTOs/signatures: `src/types.ts`
- Migration inventory: `docs/tauri-migration-inventory.md`
- Unported Tauri bridge fallback: `src/api/officeBridge.ts` (`Tauri handler not yet implemented: ${methodName}`).
- Active modified files:
  - AGENTS.md
  - README.md
  - docs/tauri-migration-inventory.md
  - package.json
  - pnpm-lock.yaml
  - pnpm-workspace.yaml
  - scripts/approve-installation.cjs
  - scripts/bootstrap-security.cjs
  - scripts/create-owner-bootstrap-key.cjs
  - scripts/seed-demo.cjs
  - scripts/seed-database.cjs
  - src-tauri/bootstrap-owner-public.pem
  - src-tauri/src/lib.rs
  - src/api/officeBridge.ts
  - src/types.ts
  - src/features/reports/ReportsPage.tsx
  - src/app/App.tsx
  - src/components/layout/PageHeader.tsx
  - src/features/auth/SignInPage.tsx
  - src/features/challans/ChallanCostUtility.tsx
  - src/features/challans/ChallanPage.tsx
  - src/features/cheques/ChequePage.tsx
  - src/features/company/CompanyProfilePage.tsx
  - src/features/dashboard/DashboardPage.tsx
  - src/index.css
<!-- AUTO-ROUTING:END -->
