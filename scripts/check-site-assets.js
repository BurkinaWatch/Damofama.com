import { execFileSync } from "node:child_process";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const publicRoot = path.join(projectRoot, "client", "public");
const sourceFiles = [
  "client/src/pages/Gallery.tsx",
  "client/src/components/Logo.tsx",
  "client/src/pages/Live.tsx",
  "server/seed.ts",
];
const assetPattern = /["'`]((?:\/site-assets\/)[^"'`]+)["'`]/g;
const imageExtensionPattern = /\.(?:avif|gif|jpe?g|png|svg|webp)(?:[?#].*)?$/i;

async function main() {
  const references = [];

  for (const relativeSource of sourceFiles) {
    const source = await readFile(path.join(projectRoot, relativeSource), "utf8");
    let match;
    let sourceReferenceCount = 0;

    while ((match = assetPattern.exec(source)) !== null) {
      if (!imageExtensionPattern.test(match[1])) continue;
      sourceReferenceCount += 1;
      references.push({ source: relativeSource, url: match[1] });
    }

    if (sourceReferenceCount === 0) {
      throw new Error(`No /site-assets/ image references found in ${relativeSource}`);
    }
  }

  const missing = [];
  const untracked = new Set();

  for (const { source, url } of references) {
    const assetPath = path.resolve(publicRoot, `.${url}`);
    if (!assetPath.startsWith(`${publicRoot}${path.sep}`)) {
      missing.push(`${source}: invalid asset path ${url}`);
      continue;
    }

    try {
      if (!(await stat(assetPath)).isFile()) {
        missing.push(`${source}: ${url} (not a file)`);
        continue;
      }
    } catch {
      missing.push(`${source}: ${url} (expected ${path.relative(projectRoot, assetPath)})`);
      continue;
    }

    try {
      execFileSync("git", ["ls-files", "--error-unmatch", "--", path.relative(projectRoot, assetPath)], {
        cwd: projectRoot,
        stdio: "ignore",
      });
    } catch {
      // Source archives may not include Git metadata; file existence is still checked above.
      try {
        execFileSync("git", ["rev-parse", "--is-inside-work-tree"], {
          cwd: projectRoot,
          stdio: "ignore",
        });
        untracked.add(path.relative(projectRoot, assetPath));
      } catch {
        // No Git worktree is available in this build environment.
      }
    }
  }

  if (missing.length > 0 || untracked.size > 0) {
    if (missing.length > 0) {
      console.error("Missing site assets:");
      for (const item of missing) console.error(`  - ${item}`);
    }
    if (untracked.size > 0) {
      console.error("Site assets are not tracked by Git:");
      for (const item of untracked) console.error(`  - ${item}`);
    }
    process.exitCode = 1;
    return;
  }

  console.log(`Checked ${references.length} site asset references across ${sourceFiles.length} source files.`);
}

main().catch((error) => {
  console.error("Site asset validation failed:", error.message);
  process.exitCode = 1;
});
