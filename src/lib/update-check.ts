const RELEASES_API_URL =
  "https://api.github.com/repos/saaadfarhan/tradeledger-office/releases/latest";
const RELEASE_PAGE_URL =
  "https://github.com/saaadfarhan/tradeledger-office/releases/tag";

export const UPDATE_CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000;
export const UPDATE_RETRY_INTERVAL_MS = 60 * 60 * 1000;

export function nextUpdateCheckAt(now: number, succeeded: boolean): number {
  return now + (succeeded ? UPDATE_CHECK_INTERVAL_MS : UPDATE_RETRY_INTERVAL_MS);
}

function versionParts(value: string): [number, number, number] {
  const match = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(value.trim());
  if (!match) throw new Error(`Unsupported release version: ${value}`);
  return [Number(match[1]), Number(match[2]), Number(match[3])];
}

export function isNewerVersion(latest: string, current: string): boolean {
  const latestParts = versionParts(latest);
  const currentParts = versionParts(current);
  for (let index = 0; index < latestParts.length; index += 1) {
    if (latestParts[index] !== currentParts[index]) {
      return latestParts[index] > currentParts[index];
    }
  }
  return false;
}

export async function checkForLatestRelease(currentVersion: string) {
  const response = await fetch(RELEASES_API_URL, {
    headers: { Accept: "application/vnd.github+json" },
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`GitHub release check failed (${response.status})`);
  }
  const release: unknown = await response.json();
  if (
    !release ||
    typeof release !== "object" ||
    !("tag_name" in release) ||
    typeof release.tag_name !== "string"
  ) {
    throw new Error("GitHub returned an invalid latest release");
  }
  const version = release.tag_name.replace(/^v/, "");
  if (!isNewerVersion(version, currentVersion)) return null;
  return {
    version,
    url: `${RELEASE_PAGE_URL}/${encodeURIComponent(`v${version}`)}`,
  };
}
