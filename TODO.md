# TradeLedger Office — project context and TODOs

## Current scope

TradeLedger Office is a desktop accounting and inventory app built with Electron, React, TypeScript, and SQLite. It supports company records, a chart of accounts, items, purchase and sales challans, stock movements and transfers, journal/payment/receipt vouchers, cheque tracking, user permissions, shared-office access, backups, database restore, audit history, global search, and a dashboard.

The app exposes exactly three reports: Party Ledger, Stock Report, and Aging Report. Voucher entries must balance debits and credits. Challans and cleared cheques affect some reports through calculated entries rather than a unified persistent accounting ledger. Stock on hand is movement-based; the app does not calculate FIFO or average cost or automatically post cost of goods sold.

SQLite is stored on the office host in shared-office mode. Clients do not merge offline edits. The database is not encrypted by the app. Restore checks database integrity and requires a database stamped with the current schema version; Windows restore behavior still needs testing. Before/after audit snapshots exist for selected record edits and deletions, but have no retention policy.

Current working changes include a reorganized Database Tools layout, a report print-table border fix, more specific item-deletion messages, location creation from applicable selectors, Enter-to-save on the last dialog input, cleared drafts after “Save and Add Another,” and removal of account classification fields from the editable Account model. Reports now infer statement classification from the account hierarchy and identify parties through the Party parent group and transaction references. Old SQLite columns remain only for database compatibility.

## Completed workflow improvements

- [x] Enter moves through text inputs in Brands/Categories forms; Enter on the last field submits where the dialog provides a save action.
- [x] Location select fields can add a shared location in challans, opening stock, transfers, and item quantity entry when the user has Locations permission.
- [x] Enter on the final input in a dialog invokes its enabled Save action where no later form control exists.
- [x] Remove Account Type, Cash / Bank, and Statement Type from the editable Account model and account editor.
- [x] Clear the draft fields after Save and Add Another in master records, challans, opening stock, and cheques. Voucher entry already reset its draft.

## Remaining workflow improvements

- [ ] Consider adding location creation to other free-text location entry points if those are converted to select fields.

## Known product gaps

- [ ] Implement invoice-level payment allocation and due-date-based aging, or clarify the current Aging Report’s scope.
- [ ] Decide and implement an inventory costing policy (FIFO or average cost) and related cost-of-goods-sold posting if required.
- [ ] Define a unified posting and settlement model for challans, vouchers, and cleared cheques; the duplicate-posting warning is advisory only.
- [ ] Decide how long audit snapshots should be retained and implement a safe retention policy if needed.
- [ ] Define whether offline shared-office edits should be supported; conflict-free merging is not implemented.
- [ ] Test Windows NSIS installation, database persistence, backup, restore, and rollback on Windows.
- [ ] Confirm whether bank opening balances should come from the Banks records or mapped Chart of Accounts balances before changing report calculations.

## Completed safe improvements

- [x] Store before/after snapshots for edits and deletes of vouchers, challans, cheques, accounts, items, and stock records.
- [x] Show a dismissible, non-blocking warning for manual vouchers matching a challan or cleared cheque by party, date, and amount.
- [x] Show opening debit/credit totals and any difference in the existing database verification result.
- [x] Preserve existing item brand/category values during startup migration without writing placeholder values.
- [x] Restore a validated SQLite database on the local host after taking a safety backup, with rollback handling.
- [x] Log challan line amount differences as warnings without changing or rejecting saved values.

## Verification record

A fresh clone at commit `86cbcd5` passed `pnpm install --frozen-lockfile`, `pnpm exec tsc --noEmit`, `pnpm test` (42 tests), and `pnpm build` on Debian. The current uncommitted changes pass `pnpm exec tsc --noEmit`; tests and manual UI workflow checks have not been run. Windows behavior remains unverified.
