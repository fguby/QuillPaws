import { build } from "esbuild";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { bundleServer } from "./mcp/build.mjs";
import { libraryJSONSchema, exampleLibrary } from "./src/libraryFormat.js";
import { zipSync } from "fflate";
import { createHash } from "node:crypto";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const folder = path.join(root, "skills", "gaoya-sync");
const out = path.join(root, "dist");
await mkdir(out, { recursive: true });
const bundle = await build({
  absWorkingDir: root,
  entryPoints: ["mcp/cli.mjs"],
  write: false,
  bundle: true,
  platform: "node",
  target: "node22",
  format: "cjs",
  minify: true,
  legalComments: "eof",
});
await writeFile(
  path.join(folder, "scripts/gaoya.cjs"),
  bundle.outputFiles[0].contents,
);
await writeFile(
  path.join(folder, "references/Zod-LICENSE.txt"),
  await readFile(path.join(root, "node_modules/zod/LICENSE")),
);
for (const [key, data] of Object.entries({
  "gaoya.library.schema": libraryJSONSchema,
  "example.gaoya": exampleLibrary,
})) {
  await writeFile(
    path.join(folder, "references", key + ".json"),
    JSON.stringify(data, null, 2) + "\n",
  );
}
// Keep a strict manifest. Never include local exports or working files.
const included = [
  "SKILL.md",
  "agents/openai.yaml",
  "references/format.md",
  "references/example.gaoya.json",
  "references/gaoya.library.schema.json",
  "references/Zod-LICENSE.txt",
  "scripts/gaoya.cjs",
];
const entries = {};
for (const key of included)
  entries["gaoya-sync/" + key] = await readFile(path.join(folder, key));
const zip = zipSync(entries, {
  level: 8,
  mtime: new Date("2024-01-01T00:00:00"),
});
await writeFile(path.join(out, "gaoya-sync.skill"), zip);
console.log(
  "gaoya-sync.skill SHA-256",
  createHash("sha256").update(zip).digest("hex"),
);
await bundleServer(path.join(out, "gaoya-library-mcp"), { zip: true });
