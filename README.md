# TradeLedger Office

TradeLedger Office v0.3.1 - Simplified Mode is a desktop application for office operations and simple Udhaar tracking, including company accounts, inventory, challans, vouchers, cheques, and reports. Cash and bank accounts are maintained in the Chart of Accounts. It is not a full accounting suite.

The current desktop runtime is Tauri 2. The interface uses React, TypeScript, Vite, and Tailwind CSS, with a Rust and SQLite backend. A legacy Java Swing implementation is kept under [`java-app/`](java-app/).

The interface follows the Windows 10 UWP/Metro design language; see [`DESIGN.md`](DESIGN.md) for tokens, typography, adaptive layout, and component rules, and [`THIRD_PARTY_NOTICES.md`](THIRD_PARTY_NOTICES.md) for bundled font and icon licences.

## What it includes

- Company profile and printable company branding
- Chart of Accounts, including cash and bank sub-accounts, items, stock locations, and opening balances
- Purchase and sales challans, stock transfers, vouchers, payments, and cheque tracking
- Challans record stock and party activity; they do not create accounting vouchers
- Simple Journal, Payment, and Receipt voucher entry, without bill-wise allocations
- Simple Aging Report with Party, Total, Paid, and Remaining; no due-date calculations or aging buckets
- Ledgers, trial balance, inventory, and other reports with CSV export where available
- User accounts, page permissions, and an audit log
- Local SQLite backups, data export, and database integrity checks
- In-app SQLite restore with schema/integrity validation and a safety backup
- Separate before/after snapshots for edited and deleted accounting and stock records
- Non-blocking warnings for possible duplicate voucher postings and challan amount differences
- Optional shared-office access with one computer hosting the database

## Development

Requirements: Node.js 24, pnpm, Rust 1.90 or newer, and the native dependencies required by [Tauri 2](https://v2.tauri.app/start/prerequisites/).

```sh
pnpm install
pnpm dev
```

This starts the Tauri desktop app.

Run the automated checks and production build with:

```sh
pnpm test
pnpm build
```

To create a fictional showcase database and launch the Tauri app against it:

```sh
pnpm seed
pnpm dev:seed
```

The seed database contains fictional company and party accounts, multi-brand and multi-category items, dated openings across three locations, purchases, discounted sales, service lines, stock transfers, journal/payment/receipt vouchers, and pending, cleared, and bounced cheques. These records provide data for all seven sidebar reports: Party Ledger, Stock Ledger, Stock Ledger Item Wise, Party Wise Item Detail, Sales Profitability Report, Stock Valuation Summary, and Aging Report. It contains no login account. Run `pnpm seed -- --reset` to recreate only the showcase database; this does not remove application backups. To seed a separate file, pass its path, for example `pnpm seed -- ./build/report-demo.sqlite`. Do not point the seed command at an office database.

Close any running development app before starting the seed app. `pnpm dev:seed` points Tauri directly at `build/showcase-data.sqlite`, even when the normal local database already exists. If Vite reports that port 5173 is occupied, stop the earlier dev command with Ctrl+C before retrying.

## First administrator activation

The first administrator must be approved once for each new installation. This protects the first account from being claimed by someone who can access the computer before the owner.

1. Open TradeLedger Office. On the activation screen, enter the intended first administrator name and choose **Save approval request**. Save the JSON request file.
2. Send that request file to the company owner through a trusted channel. The owner needs the Ed25519 private key paired with the public key built into this app at `src-tauri/bootstrap-owner-public.pem`. The current development workspace has that matching key at `owner-secrets/bootstrap-owner-private.pem`; the folder is ignored by Git. Keep the key private and move it to protected storage outside the repository for ongoing use.
3. On the owner’s computer, run this command with Node.js 24. The request and approval paths can be changed as needed:

   ```sh
   node scripts/approve-installation.cjs tradeledger-installation-request.json /secure/location/bootstrap-owner-private.pem tradeledger-approval.json
   ```

   If signing from this development workspace before moving the key, use `owner-secrets/bootstrap-owner-private.pem` as the second argument. Do not run `pnpm bootstrap:keygen` for this app: it already has a public key, and a new key would not match it.

4. Return `tradeledger-approval.json` to the same office computer. On the activation screen, enter the same administrator name, select the approval file, and choose **Import approval**.
5. Create the first administrator account with a sign-in password. The approval is tied to this installation and administrator name and is valid for 72 hours after it is signed.

The app repository contains the public key only. It cannot create a matching private key. If the owner does not have the existing matching private key, contact the person who prepared the app build or its owner; generating a new key will not approve this build. Keep the private key outside the repository and never send it with the request or approval. Later installations also need approvals signed by that same owner key. This is a one-time installation activation, not a paid product license.

For local development, `pnpm dev` opens the same activation flow. `pnpm seed` creates showcase data but deliberately does not create or bypass administrator activation. On first Tauri launch, the app may import legacy Electron database/configuration files when its own database is absent; it reads/copies them without changing the source files.

## Shared office

Shared-office mode keeps one SQLite database on the host computer. Client computers connect over HTTPS using an administrator-issued device credential, the server address, and a verified certificate fingerprint. Each operator uses an individual account.

The host must remain powered on, signed in, running the app, and connected to the office network. Clients do not maintain separate editable databases or merge offline changes. Use a trusted private network or approved VPN; do not expose the server directly to the public internet. Protect the host account and make regular backups. The live SQLite file is not encrypted by the app, and a person with administrator access to the host computer can access its local files.

## Build packages

Build Tauri packages on the target operating system:

```sh
pnpm package:win
```

Build an AppImage on Linux:

```sh
pnpm package:linux
```

Tauri packages are written under `src-tauri/target/release/bundle/`. Verify data persistence on the target operating system before using the app with office records.

## Codeberg Actions (Forgejo)

Forgejo Actions workflows live in `.forgejo/workflows/`. Enable Actions for the repository under **Settings → Units → Overview**.

- `build.yml` runs frontend tests/build and can optionally package the Windows installer. It runs on pushes to `main`, pull requests, and manual dispatches.
- `release.yml` runs when a tag matching `v*` is pushed (for example `v0.2.0`). It builds the Windows package, uploads it as a workflow artifact, and creates/updates the Codeberg Release with `forgejo-release`.

Jobs that run on Linux use the runner label `docker` by default. That matches a local Forgejo runner configured with a label such as `"docker:docker://node:22-bookworm"`. To use Codeberg's hosted runners instead, set the repository variable `LINUX_RUNNER` to `codeberg-medium`. The jobs install their system packages inside the job container and work both as root and with `sudo`.

Windows builds are opt-in until the repository variable `WINDOWS_RUNNER` is set to a runner label:

- To build Windows packages on the local Linux runner shown above, set `WINDOWS_RUNNER` to `docker`. Because the runner has `capacity: 1`, its jobs run one after another.
- On a Windows runner, the workflow builds the NSIS installer (`-setup.exe`) and MSI natively.
- On a Linux runner, it cross-compiles the NSIS installer with `cargo-xwin` and `nsis`, and automatically provisions the Windows static OpenSSL headers and libraries needed by this project. Wine is **not** required for this build path; it is only useful if you want to run or smoke-test the produced Windows executable on Linux. MSI and signed Windows builds still require a native Windows runner.

Tag releases should match the version in `package.json` and `src-tauri/tauri.conf.json`; bump those files before pushing the tag.

## Project status and limits

### Version 0.3.1: Simplified Mode — Office Operations + Simple Udhaar

The office workflow is **Challan → Simple Payment / Receipt → Cheque Record**. Saving a challan records its stock movement and party details only; no voucher is created automatically. Payment and Receipt are simple voucher entries, with no bill selection or per-bill partial/paid status. Cheque status changes update the cheque record only and do not reverse payment records or modify challans.

The Aging Report summarizes each party as **Party, Total, Paid, Remaining**. The Due Date field may be recorded on a challan for reference, but it is not used in calculations. There are no Days Overdue values, Overdue Only toggle, or aging buckets. TradeLedger Office is not a full accounting suite; review report meaning and totals against authorized office records before official use.

The sidebar exposes Party Ledger, Stock Ledger, Stock Ledger Item Wise, Party Wise Item Detail, Sales Profitability Report, Stock Valuation Summary, and Aging Report. Shared-office clients depend on the host remaining on, and offline changes do not merge. The live database file is not encrypted by the app. There is no forgot-password flow. Verified legacy data migration and other accounting workflows may still need office review; keep approved records and regular backups authoritative.

Database Tools can restore a separate SQLite file after checking its schema version, SQLite integrity, and foreign-key references. Restore first creates a timestamped safety backup in the configured backup folder. In shared-office mode, restore is available only on the host; remote clients cannot invoke it. The portable JSON export is a data export, not a full backup. The opening-balance check is informational and does not prevent use when the totals differ.

The Audit Log shows the latest 1,000 sign-in, data, access, and database-tool events. Its Change log and Data dependencies tabs each have a filter. Data dependencies combines enforced foreign keys with app-level account, challan, voucher, allocation, item, and stock references, showing stored and currently resolved row counts. Audit events record actions and record identifiers; they do not keep before/after snapshots or restore old values. Possible manual-voucher duplicates and challan amount differences are logged as warnings; they do not block saves or alter saved amounts.

The Java Swing application is retained for reference. Its source, tests, and scripts are under `java-app/`; it is not used by the desktop package. Run its tests with `./java-app/scripts/test.sh` or launch it with `./java-app/scripts/run.sh`.
