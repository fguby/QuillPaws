import assert from "node:assert/strict";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { isBuiltin } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { strToU8, zipSync } from "fflate";
import {
  exampleLibrary,
  libraryJSONSchema,
  parseLibrary,
} from "../src/libraryFormat.js";

const root = path.resolve(import.meta.dirname, "..");
const read = (file) => readFile(path.join(root, file), "utf8");
const pretty = (data) => JSON.stringify(data, null, 2) + "\n";

async function notices(inputs) {
  const folders = new Set();
  for (const file of Object.keys(inputs)) {
    const pkg = file.match(/^(.*\bnode_modules\/(?:@[^/]+\/)?[^/]+)\//);
    if (pkg) folders.add(pkg[1]);
  }
  const entries = [];
  for (const dir of [...folders].sort()) {
    const pkg = JSON.parse(await read(path.join(dir, "package.json")));
    const files = (await readdir(path.join(root, dir))).filter((name) =>
      /^(licen[cs]e|notice|copying)([.-]|$)/i.test(name),
    );
    const texts = await Promise.all(
      files.map((file) => read(path.join(dir, file))),
    );
    entries.push(
      [pkg.name + " " + pkg.version, pkg.license, ...texts].join("\n"),
    );
  }
  return entries.join("\n" + "-".repeat(60) + "\n");
}

export async function bundleServer(out, { zip = false } = {}) {
  const bundled = await build({
    absWorkingDir: root,
    entryPoints: ["mcp/server.mjs"],
    target: "node22",
    platform: "node",
    bundle: true,
    format: "cjs",
    write: false,
    metafile: true,
    minify: true,
    legalComments: "eof",
  });
  for (const { imports } of Object.values(bundled.metafile.outputs)) {
    for (const item of imports)
      assert(isBuiltin(item.path), "Unexpected dependency " + item.path);
  }
  const files = {
    "gaoya-mcp.cjs": bundled.outputFiles[0].contents,
    "README.md": await read("docs/mcp.md"),
    "example.gaoya.json": pretty(parseLibrary(exampleLibrary)),
    "gaoya.library.schema.json": pretty(libraryJSONSchema),
    "ThirdPartyNotices.txt": await notices(bundled.metafile.inputs),
  };
  await mkdir(out, { recursive: true });
  for (const [name, data] of Object.entries(files))
    await writeFile(path.join(out, name), data);
  if (zip) {
    // Set UTF-8 filename flags on every archive member, including on macOS.
    const entries = Object.fromEntries(
      Object.entries(files).map(([name, data]) => [
        path.basename(out) + "/" + name,
        typeof data === "string" ? strToU8(data) : data,
      ]),
    );
    await writeFile(out + ".zip", zipSync(entries, { level: 8 }));
  }
  return path.join(out, "gaoya-mcp.cjs");
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  console.log(
    await bundleServer(path.join(root, "release", "稿芽资料库-MCP"), {
      zip: true,
    }),
  );
