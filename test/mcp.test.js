import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { unzipSync } from "fflate";
import { bundleServer } from "../mcp/build.mjs";
import { outputDirectory, writeLibrary } from "../mcp/output.mjs";
import {
  exampleLibrary,
  libraryJSONSchema,
  parseLibrary,
} from "../src/libraryFormat.js";

const source = path.resolve(import.meta.dirname, "../mcp/server.mjs");
const minimal = {
  format: "gaoya.library",
  version: 1,
  title: "潮声",
  summary: "序章",
};

async function fixture(t) {
  const temp = await realpath(
    await mkdtemp(path.join(os.tmpdir(), "gaoya-mcp-")),
  );
  t.after(() => rm(temp, { recursive: true, force: true }));
  return temp;
}

async function connect(t, cwd, { entry = source, output, env = {} } = {}) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: output ? [entry, "--output-dir", output] : [entry],
    env: {
      HOME: cwd,
      USERPROFILE: cwd,
      APPDATA: path.join(cwd, "AppData", "Roaming"),
      ...env,
    },
    cwd,
  });
  const client = new Client({ name: "gaoya-stdio-test", version: "1.0.0" });
  t.after(() => client.close());
  await client.connect(transport);
  assert.equal(client.getServerVersion().name, "gaoya-library");
  assert(client.getServerCapabilities().tools);
  const call = (name, args) => client.callTool({ name, arguments: args });
  return { client, call };
}

test("MCP stdio discovers bilingual tools and returns the app's schema and working example", async (t) => {
  const temp = await fixture(t);
  const { client, call } = await connect(t, temp);
  const { tools } = await client.listTools();
  assert.deepEqual(
    tools.map((tool) => tool.name),
    ["gaoya_get_format", "gaoya_validate", "gaoya_export", "gaoya_sync"],
  );
  assert.deepEqual(
    tools.map((tool) => tool.annotations.readOnlyHint),
    [true, true, false, false],
  );
  for (const tool of tools) {
    assert.match(tool.description, /[\p{Script=Han}]/u);
    assert.match(tool.description, /[A-Za-z]{4}/);
    assert.equal(tool.inputSchema.additionalProperties, false);
  }
  const format = await call("gaoya_get_format");
  assert.deepEqual(format.structuredContent.schema, libraryJSONSchema);
  assert.deepEqual(format.structuredContent.example, exampleLibrary);
  assert.deepEqual(
    JSON.parse(format.content[0].text),
    format.structuredContent,
  );
  const result = await call("gaoya_validate", { document: exampleLibrary });
  assert(!result.isError);
  assert.equal(
    result.structuredContent.counts.characters,
    exampleLibrary.characters.length,
  );
  assert.deepEqual(await readdir(temp), []);
});

test("MCP sync accepts only a ticket and inline data, leaves import to the author", async (t) => {
  const temp = await fixture(t);
  const ticket = "ab46".repeat(8);
  const dir = path.join(
    temp,
    process.platform === "win32"
      ? "AppData/Roaming/GaoYa/AgentInbox"
      : "Library/Application Support/YunWriter/AgentInbox",
  );
  const { call } = await connect(t, temp, {
    entry: await bundleServer(path.join(temp, "tools")),
    output: path.join(temp, "unused"),
  });
  const send = (params = {}) =>
    call("gaoya_sync", { document: minimal, ticket, ...params });
  const noSecrets = (result) => {
    assert(!JSON.stringify(result).includes(ticket));
    assert(!JSON.stringify(result).includes(path.basename(temp)));
  };
  for (const args of [
    {},
    { ticket: "../" + ticket },
    { directory: temp },
    { document: { books: [] } },
  ]) {
    const result = await send(args);
    assert(result.isError);
    noSecrets(result);
  }
  assert.deepEqual(await readdir(temp), ["tools"]);
  if (!["win32", "darwin"].includes(process.platform)) return;
  await mkdir(dir, { recursive: true });
  await writeFile(
    path.join(dir, ticket + ".ticket"),
    String(Date.now() + 60_000),
  );
  const valid = (await call("gaoya_validate", { document: minimal }))
    .structuredContent;
  for (const duplicate of [false, true]) {
    const result = await send();
    noSecrets(result);
    assert(!result.isError);
    const info = result.structuredContent;
    assert.equal(info.delivered, true);
    assert.equal(info.imported, false);
    assert.equal(info.duplicate, duplicate);
    assert.equal(info.sha256, valid.sha256);
  }
  const conflict = await send({ document: exampleLibrary });
  noSecrets(conflict);
  assert(conflict.isError);
  const stored = await readFile(path.join(dir, ticket + ".gaoya.json"), "utf8");
  assert.deepEqual(JSON.parse(stored), parseLibrary(minimal));
});

test("invalid data, backup documents and paths are rejected before any file access", async (t) => {
  const temp = await fixture(t);
  const { call } = await connect(t, temp, {
    output: path.join(temp, "exports"),
  });
  const invalid = [
    { schema: 1, books: [] },
    "/tmp/book.json",
    "bad JSON",
    { ...minimal, version: 2 },
    {
      ...minimal,
      memories: [{ character: "未声明", content: "雪", chapter: 1 }],
    },
    { ...minimal, chapters: [{ chapter: 0, summary: "无效章节" }] },
    {
      ...minimal,
      threads: [
        { name: "伏笔", content: "线索", chapter: 4, resolvedChapter: 2 },
      ],
    },
    {
      ...exampleLibrary,
      relationships: [
        exampleLibrary.relationships[0],
        {
          from: exampleLibrary.relationships[0].to,
          to: exampleLibrary.relationships[0].from,
          label: "师徒",
        },
      ],
    },
  ];
  for (const document of invalid) {
    for (const tool of ["gaoya_validate", "gaoya_export"]) {
      const result = await call(tool, { document });
      assert(result.isError);
      assert.equal(result.structuredContent.valid, false);
    }
  }
  for (const fileName of [
    "../out",
    "..\\out",
    "E:\\out",
    "/out",
    "\\\\host\\share",
    "%2e%2e%2f",
    "..",
    ".gaoya.json",
    "NUL",
    "con.txt",
    "LPT1",
    "name:stream",
    "x\u0000y",
    "x ",
    "a".repeat(201),
  ]) {
    const result = await call("gaoya_export", { document: minimal, fileName });
    assert(result.isError, fileName);
  }
  const redirected = await call("gaoya_export", {
    document: minimal,
    outputDir: temp,
  });
  assert(redirected.isError);
  assert.deepEqual(await readdir(temp), []);
});

test("CLI takes priority over environment, UTF-8 round-trip, no overwrites under concurrent calls", async (t) => {
  const temp = await fixture(t);
  const dir = path.join(temp, "临时 目录", "组包");
  const { call } = await connect(t, temp, {
    output: dir,
    env: { GAOYA_OUTPUT_DIR: path.join(temp, "ignored") },
  });
  const document = JSON.stringify(minimal);
  const validate = await call("gaoya_validate", { document });
  const results = await Promise.all(
    [0, 1].map(() =>
      call("gaoya_export", { document, fileName: "潮声.gaoya.json" }),
    ),
  );
  assert.equal(results.filter((r) => r.isError).length, 1);
  const exported = results.find((r) => !r.isError).structuredContent;
  const file = path.join(dir, "潮声.gaoya.json");
  assert.equal(exported.file, file);
  assert.equal(exported.imported, false);
  const bytes = await readFile(file);
  assert.deepEqual(JSON.parse(bytes), parseLibrary(minimal));
  assert.equal(bytes.length, exported.bytes);
  assert.equal(
    createHash("sha256").update(bytes).digest("hex"),
    validate.structuredContent.sha256,
  );
  const overwrite = await call("gaoya_export", {
    document: exampleLibrary,
    fileName: "潮声",
  });
  assert(overwrite.isError);
  assert.deepEqual(await readFile(file), bytes);
  assert.deepEqual(await readdir(temp), ["临时 目录"]);
});

test("Mac and Windows workspace paths and symlink escapes cannot be export destinations", async (t) => {
  const temp = await fixture(t);
  for (const dir of [
    "Library/Application Support/YunWriter/child",
    "AppData/Roaming/GaoYa",
    "APPDATA/ROAMING/gaoya/nested",
    "AppData/Local/GaoYa",
  ]) {
    assert.throws(() => outputDirectory(path.join(temp, dir)), /书库/);
  }
  assert.throws(() => outputDirectory("relative/path"));
  const target = path.join(temp, "target"),
    redirect = path.join(temp, "link");
  await mkdir(target);
  await symlink(
    target,
    redirect,
    process.platform === "win32" ? "junction" : "dir",
  );
  await assert.rejects(
    writeLibrary(path.join(redirect, "child"), "a", "a", "{}"),
    /链接/,
  );
  assert.deepEqual(await readdir(target), []);
  if (process.platform !== "win32") {
    const file = path.join(temp, "test.txt");
    await writeFile(file, "preserve");
    await symlink(file, path.join(target, "a.gaoya.json"));
    await assert.rejects(writeLibrary(target, "a", "a", "{}"), /存在/);
    assert.equal(await readFile(file, "utf8"), "preserve");
  }
});

test("packaged stdio server runs outside project without node_modules, environment sets destination", async (t) => {
  const temp = await fixture(t);
  const dist = path.join(temp, "distribution");
  const exe = await bundleServer(dist);
  const dir = path.join(temp, "exports");
  const { call } = await connect(t, temp, {
    entry: exe,
    env: { GAOYA_OUTPUT_DIR: dir },
  });
  const document = await readFile(
    path.join(dist, "example.gaoya.json"),
    "utf8",
  );
  const result = await call("gaoya_export", { document });
  assert(!result.isError);
  assert.equal(
    result.structuredContent.file,
    path.join(dir, exampleLibrary.title + ".gaoya.json"),
  );
  assert.deepEqual(
    parseLibrary(await readFile(result.structuredContent.file, "utf8")),
    parseLibrary(exampleLibrary),
  );
  const instructions = await readFile(path.join(dist, "README.md"), "utf8");
  const [mac, windows, example] = Array.from(
    instructions.matchAll(/~~~json\n([\s\S]*?)\n~~~/g),
    (m) => JSON.parse(m[1]),
  );
  assert(path.posix.isAbsolute(mac.mcpServers["gaoya-library"].args[0]));
  assert(path.win32.isAbsolute(windows.mcpServers["gaoya-library"].args[0]));
  assert(
    !(await call("gaoya_validate", { document: example.document })).isError,
  );
});
