# Safe Improvements Report

Review/build date: 2026-11-23. No real database, backup, export, secret, or credential file was opened or changed. Automated database tests use temporary files created by the tests.

## Task 0 — Baseline

- Ran the existing test command and `pnpm exec tsc --noEmit` using Node/pnpm from `/home/saad/.nvm/versions/node/v24.22.1/bin` because those commands were not on `PATH`.
- The first sandboxed test run could not bind the loopback address used by shared-office tests (`EPERM`). Reran the suite with the required loopback access; this passed after two pre-existing database test failures were resolved.
- Baseline had 32 passing tests after repair. TypeScript passed.
- Updated the opening-stock test to reflect the current rule that brand/category are not item fields. Removed an opening-stock update call to a missing helper; editing an opening record now continues without attempting to persist item brand/category values.
- Files: `electron/database.cjs`, `electron/database.test.cjs`.
- Baseline corrections were verified by the complete test command and type check.

## Task 1 — Security housekeeping

- Added `.aws/` to `.gitignore`; `owner-secrets/` was already ignored.
- `git ls-files -- .aws owner-secrets` returned zero tracked paths. Folder contents were not displayed or inspected.
- Files: `.gitignore`.
- Tests/type check passed after this task.

## Task 2 — Audit snapshots

- Added the `audit_snapshots` table. It stores JSON before/after row values for updates/deletes to accounts, items, vouchers and voucher lines, challans and challan lines, cheques, stock movements, and stock transfers.
- SQLite triggers create snapshots; they are separate from `audit_events`, so the existing audit-log display remains unchanged. The trigger records the active account actor when available.
- Added a store-level snapshot reader for automated tests; no renderer or new UI entry exposes snapshot contents.
- Added coverage for update/delete snapshots and actor attribution.
- Files: `electron/database.cjs`, `electron/database.test.cjs`.
- Tests/type check passed after this task.

## Task 3 — Duplicate-posting warning

- Added a pure advisory matcher for manual `VOUCHER` and `JOURNAL VOUCHER` records. It checks same-party/date/amount matches against saved challans and cleared cheques.
- On successful save, the app shows dismissible warning toasts. The save continues and the matcher does not block or modify values. Payment/receipt entries are outside this advisory.
- Added tests for matches, non-matches, and excluded payment/receipt types.
- Files: `src/lib/duplicate-posting-warning.ts`, `src/lib/duplicate-posting-warning.test.ts`, `src/app/App.tsx`.
- Tests/type check passed after this task.

## Task 4 — Opening-balance check

- Added debit total, credit total, and signed difference to the existing database verification response and its current results card. The result does not affect the verification pass/fail state or block actions.
- No report, report catalog entry, report calculation, or report/print output was changed.
- Added an imbalanced-opening test proving the displayed data is read-only and does not fail SQLite verification.
- Files: `electron/database.cjs`, `electron/database.test.cjs`, `src/types.ts`, `src/features/database/DatabaseToolsPage.tsx`.
- Tests/type check passed after this task.

## Task 5 — Bank opening-balance investigation (no calculation change)

### Finding

`banks.opening_balance` is stored and edited in the Banks master, but the Cash Book/Bank Book calculation does not read it. Bank Book chooses chart-of-account codes by account description or cleared-cheque mapping, then initializes each selected code’s running balance from `accounts.openingBalance` and `accounts.openingBalanceSide`.

- Schema: `electron/database.cjs:57-61` defines the bank opening balance and ledger-account mapping.
- Bank list/save: `electron/database.cjs:953-974` reads and writes the bank opening amount.
- Banks UI: `src/features/masters/MasterPages.tsx:509-524` displays the bank opening balance and mapped ledger account.
- Report source: `src/features/reports/ReportsPage.tsx:1701-1723` chooses Cash Book/Bank Book accounts and initializes balances from `accounts`; it does not read the bank opening amount.

### Proposed fix for review

Keep the chart-of-accounts opening balance as the authoritative ledger opening amount unless the business explicitly defines the bank field as authoritative. If `banks.opening_balance` is intended to drive Bank Book, define a one-time reconciliation/migration to the mapped account’s opening balance and then use only that canonical ledger amount. Do not add the two amounts together: that can double count an opening balance when both fields are populated. No report calculation was changed.

Files changed: none for this investigation. Tests/type check passed after the investigation checkpoint.

## Task 6 — Item brand/category startup behavior

- Removed the startup migration statement that cleared brand/category values from existing item rows. Startup still copies existing non-empty values into the additive assignment tables, but leaves the original item row intact. No placeholder values are generated by startup.
- Added a test that opens an old-schema database twice, checking existing values and blanks remain unchanged and no `Unbranded`/`Uncategorized` values are inserted.
- Files: `electron/database.cjs`, `electron/database.test.cjs`.
- Tests/type check passed after this task.

## Task 7 — In-app restore

- Added a host-only Database Tools restore action, protected by the existing administrator and admin-tools unlock checks. Remote clients are rejected in the renderer/main and host operation paths.
- Restore validates `PRAGMA user_version`, required tables, SQLite integrity, and foreign-key references before replacement. It asks for confirmation, creates a timestamped safety backup in the configured backup folder, stages the selected file beside the active file, replaces the active file, and restores the previous database if post-replacement validation fails. If the computer was hosting shared access, the host stops and attempts to restart it around the operation.
- Successful restore writes a `DATABASE_RESTORE` audit event. JSON export is relabeled as “Data export, not a full backup.”
- Added tests for successful replacement, corrupted-file rejection without changing active data, and rollback after an injected post-swap failure.
- Files: `electron/database.cjs`, `electron/database-restore.test.cjs`, `electron/main.cjs`, `electron/preload.cjs`, `src/types.ts`, `src/features/database/DatabaseToolsPage.tsx`.
- Tests/type check passed after this task.

## Task 8 — Challan amount warning

- Posting or editing a challan now records `CHALLAN_AMOUNT_WARNING` when an accepted line amount differs from gross minus discount by more than the existing floating tolerance. It does not reject or change the amount.
- Added a test covering a new and edited challan, confirming the supplied amounts persist and warnings appear in the existing audit events.
- Files: `electron/database.cjs`, `electron/database.test.cjs`.
- Tests/type check passed after this task.

## Task 9 — Documentation and final verification

- Updated README and TODO documentation for restore, snapshots, non-blocking warnings, the informational opening-balance check, and remaining known gaps.
- Files: `README.md`, `TODO.md`, `FIX_REPORT.md`.
- Final verification: `pnpm test` passed **42/42**; `pnpm exec tsc --noEmit` passed; `pnpm build` passed and produced the Vite production bundle.
- The test suite required loopback access for shared-office tests; it passed when rerun with that access.

## Unverified / not done

- Windows installer build and restore behavior on Windows 10 were not run. The same-directory rename/rollback path was tested on this Linux environment only.
- Restore with an older external database file whose `user_version` is not the current version is deliberately rejected; no legacy backup conversion was added.
- Actual Electron file-picker dialogs, safety-backup directory permissions, and shared-host stop/restart were not exercised interactively.
- No existing report calculation, report catalog, print output, or saved database was intentionally changed.
- Existing unstaged work was present before this task. It was stashed to create `fix/safe-improvements`, then restored to preserve it; task-specific changes were isolated from unrelated files for the final change commit. Any pre-existing modifications not listed under the tasks remain outside this report’s scope.
