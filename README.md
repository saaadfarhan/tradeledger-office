# TradeLedger Office

TradeLedger Office v0.3.1 - Simplified Mode is a desktop application for office operations and simple Udhaar tracking, including company accounts, inventory, challans, vouchers, cheques, and reports. Cash and bank accounts are maintained in the Chart of Accounts. It is not a full accounting suite.

The current desktop runtime is Tauri 2. The interface uses React, TypeScript, Vite, and Tailwind CSS, with a Rust and SQLite backend. The previous Electron runtime remains available as a compatibility path while existing installations move to Tauri. A legacy Java Swing implementation is kept under [`java-app/`](java-app/).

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

This starts the Tauri desktop app. To run the legacy Electron app during transition, use `pnpm dev:electron`.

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

The seed database contains sample company, account, inventory, challan, voucher, transfer, and cheque records. It does not include a login account; use the normal first-administrator approval and setup process. `pnpm seed -- --reset` recreates the showcase database and deletes the app’s backup folder for the current operating system. Use it only when you intend to remove those local backups. The seed script can also target a separate test database; see `scripts/seed-demo.cjs` for the command syntax.

## First administrator approval

Before a local installation can create its first administrator or sign in, the company owner must approve that installation:

1. On the company computer, enter the administrator name and save the approval request from the sign-in page.
2. Give the request file to the owner through a trusted channel.
3. The owner signs it using the private key kept outside the app and repository:

   ```sh
   node scripts/approve-installation.cjs tradeledger-installation-request.json /path/to/bootstrap-owner-private.pem tradeledger-approval.json
   ```

4. Return the approval file to the company computer and import it. The signature is valid for that installation and administrator name, and expires after 72 hours.

The app package contains the matching public key at `electron/bootstrap-owner-public.pem`. Do not commit, package, or share the private key. Losing that private key means existing builds cannot accept grants signed by a replacement key. On first Tauri launch, the app can import the existing Electron SQLite database and compatible configuration files when the Tauri database does not yet exist; it leaves the source files untouched.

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

Tauri packages are written under `src-tauri/target/release/bundle/`. Electron compatibility packages can still be built with `pnpm package:electron:win` or `pnpm package:electron:linux`; those are written to `build-electron/`. Verify data persistence on the target operating system before using the app with office records.

## Codeberg Actions (Forgejo)

Forgejo Actions workflows live in `.forgejo/workflows/`. Enable Actions for the repository under **Settings → Units → Overview**.

- `build.yml` runs frontend tests/build, packages the Linux AppImage, and can optionally package the Windows installer. It runs on pushes to `main`, pull requests, and manual dispatches.
- `release.yml` runs when a tag matching `v*` is pushed (for example `v0.2.0`). It builds the packages, uploads them as workflow artifacts, and creates/updates the Codeberg Release with `forgejo-release`.

Linux jobs use the runner label `docker` by default. That matches a local Forgejo runner configured with a label such as `"docker:docker://node:22-bookworm"`. To use Codeberg's hosted runners instead, set the repository variable `LINUX_RUNNER` to `codeberg-medium`. The jobs install their system packages inside the job container and work both as root and with `sudo`.

Windows builds are opt-in until the repository variable `WINDOWS_RUNNER` is set to a runner label:

- To build Windows packages on the local Linux runner shown above, set `WINDOWS_RUNNER` to `docker`. Because the runner has `capacity: 1`, its jobs run one after another.
- On a Windows runner, the workflow builds the NSIS installer (`-setup.exe`) and MSI natively.
- On a Linux runner, it cross-compiles the NSIS installer with `cargo-xwin` and `nsis`, and automatically provisions the Windows static OpenSSL headers and libraries needed by this project. Wine is **not** required for this build path; it is only useful if you want to run or smoke-test the produced Windows executable on Linux. MSI and signed Windows builds still require a native Windows runner.

Tag releases should match the version in `package.json` and `src-tauri/tauri.conf.json`; bump those files before pushing the tag.

## Project status and limits

### Version 0.3.1: Simplified Mode — Office Operations + Simple Udhaar

The office workflow is **Challan → Simple Payment / Receipt → Cheque Record**. Saving a challan records its stock movement and party details only; no voucher is created automatically. Payment and Receipt are simple voucher entries, with no bill selection or per-bill partial/paid status. Cheque status changes update the cheque record only and do not reverse payment records or modify challans.

The Aging Report summarizes each party as **Party, Total, Paid, Remaining**. The Due Date field may be recorded on a challan for reference, but it is not used in calculations. There are no Days Overdue values, Overdue Only toggle, or aging buckets. TradeLedger Office is not a full accounting suite; review report meaning and totals against authorized office records before official use.

Only three reports are reachable: Party Ledger, Stock Ledger, and Aging Report. Other reports are intentionally disabled per client request; this is not a bug. Shared-office clients depend on the host remaining on, and offline changes do not merge. The live database file is not encrypted by the app. There is no forgot-password flow. Verified legacy data migration and other accounting workflows may still need office review; keep approved records and regular backups authoritative.

Database Tools can restore a separate SQLite file after checking its schema version, SQLite integrity, and foreign-key references. Restore first creates a timestamped safety backup in the configured backup folder. In shared-office mode, restore is available only on the host; remote clients cannot invoke it. The portable JSON export is a data export, not a full backup. The opening-balance check is informational and does not prevent use when the totals differ.

The existing audit log display is unchanged. Edits and deletes of accounts, items, vouchers, challans, cheques, voucher/challan lines, and stock movement/transfer records also create before/after JSON snapshots in a separate SQLite table. Possible manual-voucher duplicates and challan amount differences are logged as warnings; they do not block saves or alter saved amounts.

The Java Swing application is retained for reference. Its source, tests, and scripts are under `java-app/`; it is not used by the desktop package. Run its tests with `./java-app/scripts/test.sh` or launch it with `./java-app/scripts/run.sh`.
