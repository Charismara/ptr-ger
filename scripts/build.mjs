/**
 * Builds the Foundry module bundle: bundles src/index.ts (including the
 * TypeScript sources) into a single module.mjs at the repository root,
 * which is what module.json references.
 */
import esbuild from "esbuild";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

const result = await esbuild.build({
  entryPoints: [path.join(root, "src/index.ts")],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "es2022",
  outfile: path.join(root, "module.mjs"),
  minify: true,
  keepNames: true,
  sourcemap: false,
  legalComments: "none",
});

if (result.errors.length > 0) {
  process.exit(1);
}
console.log("Built module.mjs");
