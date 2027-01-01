import { readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { createWindowsUpdaterManifest } from "../src/lib/updater-manifest.ts";

const [assetDirectory = "release-assets"] = process.argv.slice(2);
const tag = process.env.TAG;
const repository = process.env.GH_REPO;

if (!tag || !repository) {
  throw new Error("TAG and GH_REPO environment variables are required");
}

const files = await readdir(assetDirectory);

async function findArtifact(extension) {
  const matches = files.filter(
    (fileName) => fileName.endsWith(extension) && !fileName.endsWith(".sig"),
  );
  if (matches.length !== 1) {
    throw new Error(`Expected one ${extension} updater artifact, found ${matches.length}`);
  }
  const fileName = matches[0];
  const signature = await readFile(join(assetDirectory, `${fileName}.sig`), "utf8");
  return { fileName, signature };
}

const manifest = createWindowsUpdaterManifest({
  tag,
  repository,
  publishedAt: new Date().toISOString(),
  nsis: await findArtifact(".exe"),
  msi: await findArtifact(".msi"),
});

await writeFile(
  join(assetDirectory, "latest.json"),
  `${JSON.stringify(manifest, null, 2)}\n`,
  "utf8",
);
console.log(`Created signed updater manifest for ${tag}`);
