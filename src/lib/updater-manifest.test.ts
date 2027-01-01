import assert from "node:assert/strict";
import test from "node:test";
import { createWindowsUpdaterManifest } from "./updater-manifest.ts";

test("updater manifest maps signed NSIS and MSI artifacts to their targets", () => {
  const manifest = createWindowsUpdaterManifest({
    tag: "v0.2.8",
    repository: "saaadfarhan/tradeledger-office",
    publishedAt: "2027-01-01T00:00:00.000Z",
    nsis: { fileName: "TradeLedger.Office_0.2.8_x64-setup.exe", signature: " nsis-signature " },
    msi: { fileName: "TradeLedger.Office_0.2.8_x64_en-US.msi", signature: "msi-signature" },
  });

  assert.equal(manifest.version, "0.2.8");
  assert.equal(
    manifest.platforms["windows-x86_64-nsis"].url,
    "https://github.com/saaadfarhan/tradeledger-office/releases/download/v0.2.8/TradeLedger.Office_0.2.8_x64-setup.exe",
  );
  assert.equal(manifest.platforms["windows-x86_64-nsis"].signature, "nsis-signature");
  assert.equal(
    manifest.platforms["windows-x86_64-msi"].url,
    "https://github.com/saaadfarhan/tradeledger-office/releases/download/v0.2.8/TradeLedger.Office_0.2.8_x64_en-US.msi",
  );
  assert.equal(manifest.platforms["windows-x86_64-msi"].signature, "msi-signature");
});

test("updater manifest rejects unsigned or malformed release artifacts", () => {
  const base = {
    tag: "v0.2.8",
    repository: "saaadfarhan/tradeledger-office",
    publishedAt: "2027-01-01T00:00:00.000Z",
    nsis: { fileName: "TradeLedger_0.2.8.exe", signature: "nsis-signature" },
    msi: { fileName: "TradeLedger_0.2.8.msi", signature: "msi-signature" },
  };

  assert.throws(
    () => createWindowsUpdaterManifest({ ...base, nsis: { ...base.nsis, signature: " " } }),
    /Missing signature/,
  );
  assert.throws(
    () => createWindowsUpdaterManifest({ ...base, tag: "latest" }),
    /Invalid release tag/,
  );
  assert.throws(
    () => createWindowsUpdaterManifest({ ...base, tag: "v0.2.9" }),
    /Updater artifact version does not match/,
  );
});
