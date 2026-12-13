# Third-party notices

TradeLedger Office bundles the following design assets.

## Selawik

- Files: `src/assets/fonts/selawik-*.woff2`
- Copyright 2015, Microsoft Corporation, with Reserved Font Name Selawik.
- Licensed under the **SIL Open Font License, Version 1.1**.
- Source: https://github.com/microsoft/Selawik
- Selawik is Microsoft's open, metric-compatible substitute for Segoe UI. It is
  used on platforms where Segoe UI is not installed. Windows uses the locally
  installed Segoe UI family.

The full OFL text is available at https://scripts.sil.org/OFL.

## Fluent System Icons

- Package: `@fluentui/react-icons`
- Copyright Microsoft Corporation.
- Licensed under the **MIT License**.
- Source: https://github.com/microsoft/fluentui-system-icons

Used as SVG icons through `src/components/ui/mdl2-icon.tsx`. The previous
Segoe MDL2 Assets webfont is no longer referenced by the application, so
Microsoft font binaries are not redistributed in the production bundle.

## Other dependencies

React, Tauri, Base UI, Tailwind CSS, and the remaining packages are licensed
under their respective MIT/Apache-2.0 terms. See `pnpm-lock.yaml` and each
package's license file.
