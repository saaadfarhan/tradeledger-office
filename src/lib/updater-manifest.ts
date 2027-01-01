type InstallerArtifact = {
  fileName: string;
  signature: string;
};

function validateArtifact(
  artifact: InstallerArtifact,
  extension: ".exe" | ".msi",
  version: string,
) {
  if (!artifact.fileName.endsWith(extension) || /[/\\]/.test(artifact.fileName)) {
    throw new Error(`Invalid ${extension} updater artifact name`);
  }
  if (!artifact.fileName.includes(version)) {
    throw new Error(`Updater artifact version does not match ${version}`);
  }
  const signature = artifact.signature.trim();
  if (!signature) throw new Error(`Missing signature for ${artifact.fileName}`);
  return signature;
}

export function createWindowsUpdaterManifest({
  tag,
  repository,
  publishedAt,
  nsis,
  msi,
}: {
  tag: string;
  repository: string;
  publishedAt: string;
  nsis: InstallerArtifact;
  msi: InstallerArtifact;
}) {
  const version = tag.replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new Error(`Invalid release tag: ${tag}`);
  }
  if (!/^[\w.-]+\/[\w.-]+$/.test(repository)) {
    throw new Error(`Invalid GitHub repository: ${repository}`);
  }

  const releaseUrl = `https://github.com/${repository}/releases/download/v${version}`;
  const nsisSignature = validateArtifact(nsis, ".exe", version);
  const msiSignature = validateArtifact(msi, ".msi", version);

  return {
    version,
    notes: `TradeLedger Office v${version}`,
    pub_date: publishedAt,
    platforms: {
      "windows-x86_64-nsis": {
        signature: nsisSignature,
        url: `${releaseUrl}/${encodeURIComponent(nsis.fileName)}`,
      },
      "windows-x86_64-msi": {
        signature: msiSignature,
        url: `${releaseUrl}/${encodeURIComponent(msi.fileName)}`,
      },
    },
  };
}
