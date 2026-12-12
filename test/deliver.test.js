import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  symlink,
  truncate,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { promisify } from "node:util";
import { build } from "esbuild";
import { check, deliver, readInput } from "../mcp/deliver.mjs";
import {
  exampleLibrary,
  libraryLimit,
  parseLibrary,
} from "../src/libraryFormat.js";

const cli = path.resolve(import.meta.dirname, "../mcp/cli.mjs");
const token = "12abc678".repeat(4);
const future = () => String(Date.now() + 60_000);
const run = promisify(execFile);

async function tempDir(t) {
  const dir = await realpath(
    await mkdtemp(path.join(tmpdir(), "gaoya-delivery-")),
  );
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

async function fixture(t, platform = "darwin") {
  const home = await tempDir(t);
  const appData = path.join(home, "AppData", "Roaming");
  const profile = { home, appData, platform };
  const base =
    platform === "win32"
      ? path.join(appData, "GaoYa")
      : path.join(home, "Library", "Application Support", "YunWriter");
  const inbox = path.join(base, "AgentInbox");
  const ticket = path.join(inbox, token + ".ticket");
  const dest = path.join(inbox, token + ".gaoya.json");
  const send = (value = exampleLibrary, code = token) =>
    deliver(value, code, profile);
  return { home, appData, base, inbox, ticket, dest, send };
}

for (const platform of ["darwin", "win32"]) {
  test(
    platform +
      " inbox · delivery is normalized, exclusive, idempotent and revocable",
    async (t) => {
      const { home, inbox, ticket, dest, send } = await fixture(t, platform);
      await assert.rejects(send(), /手动导入/);
      assert.deepEqual(await readdir(home), []);
      await mkdir(inbox, { recursive: true });
      await writeFile(ticket, future());
      const result = await send();
      assert.equal(result.delivered, true);
      assert.equal(result.imported, false);
      assert.equal(result.duplicate, false);
      assert.equal(result.sha256, check(exampleLibrary).info.sha256);
      const before = await stat(dest);
      assert.equal(before.size, result.bytes);
      assert.equal(before.nlink, 1);
      if (process.platform !== "win32")
        assert.equal(before.mode & 0o777, 0o600);
      assert.equal(
        (await send(JSON.stringify(exampleLibrary, null, 2))).duplicate,
        true,
      );
      await assert.rejects(
        send({ ...exampleLibrary, summary: "修改稿" }),
        /未覆盖/,
      );
      assert.equal((await stat(dest)).ino, before.ino);
      assert.deepEqual(
        JSON.parse(await readFile(dest, "utf8")),
        parseLibrary(exampleLibrary),
      );
      await unlink(ticket);
      await assert.rejects(send(), /投递码/);
      assert.deepEqual(await readdir(inbox), [path.basename(dest)]);
    },
  );
}

test("invalid ticket names, malformed expiry, invalid packages and unsupported platforms are rejected", async (t) => {
  const { inbox, ticket, send } = await fixture(t);
  await mkdir(inbox, { recursive: true });
  await writeFile(ticket, future());
  for (const code of [
    "../" + token,
    "..\\",
    token.slice(1),
    token.toUpperCase(),
    token + "\n",
    null,
    {},
  ]) {
    await assert.rejects(send(exampleLibrary, code), /32/);
  }
  for (const doc of [
    { books: [] },
    "not JSON",
    { ...exampleLibrary, version: 2 },
  ])
    await assert.rejects(send(doc));
  for (const date of [
    "",
    "1e40",
    future() + "\n",
    "0" + future(),
    Date.now() - 1,
    Date.now() + 2 * 86400000,
  ]) {
    await writeFile(ticket, String(date));
    await assert.rejects(send(), /投递码/);
  }
  await assert.rejects(
    deliver(exampleLibrary, token, { platform: "linux" }),
    /手动导入/,
  );
  assert.deepEqual(await readdir(inbox), [path.basename(ticket)]);
});

test("directory redirects, linked tickets and existing linked outputs are never followed", async (t) => {
  const { home, base, inbox, ticket, dest, send } = await fixture(t);
  const other = path.join(home, "elsewhere");
  const target = path.join(other, token + ".ticket");
  await mkdir(base, { recursive: true });
  await mkdir(other);
  await writeFile(target, future());
  await symlink(
    other,
    inbox,
    process.platform === "win32" ? "junction" : "dir",
  );
  await assert.rejects(send(), /链接/);
  assert.deepEqual(await readdir(other), [path.basename(ticket)]);
  await unlink(inbox);
  await mkdir(inbox);
  const payload = path.join(home, "valid.json");
  await writeFile(payload, check(exampleLibrary).json);
  for (const create of process.platform === "win32"
    ? [link]
    : [link, symlink]) {
    await create(target, ticket);
    await assert.rejects(send(), /链接/);
    await unlink(ticket);
    await writeFile(ticket, future());
    await create(payload, dest);
    await assert.rejects(send(), /链接/);
    if (create === link) await assert.rejects(readInput(payload), /链接/);
    await unlink(dest);
    await unlink(ticket);
  }
  assert.deepEqual(await readdir(inbox), []);
  assert.equal(await readFile(payload, "utf8"), check(exampleLibrary).json);
});

test("duplicate during another writer's atomic publish waits for the temporary link to disappear", async (t) => {
  const { inbox, ticket, dest, send } = await fixture(t);
  await mkdir(inbox, { recursive: true });
  await writeFile(ticket, future());
  const temp = path.join(inbox, ".writer.tmp");
  await writeFile(temp, check(exampleLibrary).json);
  await link(temp, dest);
  const attempt = send();
  await unlink(temp);
  assert.equal((await attempt).duplicate, true);
  assert.deepEqual((await readdir(inbox)).sort(), [
    path.basename(dest),
    path.basename(ticket),
  ]);
});

test("CLI input rejects library paths, traversals, invalid UTF-8 and oversized packages", async (t) => {
  const { home, base } = await fixture(t);
  const file = path.join(home, "data.json");
  await mkdir(base, { recursive: true });
  await writeFile(file, JSON.stringify(exampleLibrary));
  const hidden = path.join(base, "data.json");
  await writeFile(hidden, JSON.stringify(exampleLibrary));
  await assert.rejects(readInput(hidden), /书库/);
  await assert.rejects(
    readInput(path.join(home, "x") + "/../data.json"),
    /链接/,
  );
  if (process.platform !== "win32") {
    const redirect = path.join(home, "redirect.json");
    await symlink(file, redirect);
    await assert.rejects(readInput(redirect), /链接/);
  }
  await writeFile(file, Buffer.from([0xfe]));
  await assert.rejects(readInput(file), /UTF-8/);
  await truncate(file, libraryLimit + 1);
  await assert.rejects(readInput(file), /16 MiB/);
  assert.throws(() => check(" ".repeat(libraryLimit + 1)), /16/);
});

test("standalone CLI works outside project, stdin, privacy and parallel sends", async (t) => {
  const { home, appData, inbox, ticket, dest } = await fixture(
    t,
    process.platform,
  );
  const entry = path.join(home, "gaoya.cjs");
  await build({
    entryPoints: [cli],
    bundle: true,
    platform: "node",
    target: "node22",
    format: "cjs",
    outfile: entry,
    minify: true,
  });
  const env = {
    ...process.env,
    HOME: home,
    USERPROFILE: home,
    APPDATA: appData,
  };
  const invoke = async (args, input = "", expected = 0) => {
    const task = run(process.execPath, [entry, ...args], { cwd: home, env });
    task.child.stdin.end(input);
    const { stdout, stderr, code = 0 } = await task.catch((e) => e);
    for (const data of [stdout, stderr]) {
      assert(!data.includes(token));
      assert(!data.includes(path.basename(home)));
    }
    assert.equal(code, expected, stderr);
    assert.equal(code ? stdout : stderr, "");
    return JSON.parse(code ? stderr : stdout);
  };
  const doc = await invoke(["example"]);
  assert.deepEqual(doc, exampleLibrary);
  assert.equal((await invoke(["doctor"])).inboxReady, false);
  const checked = await invoke(["check", "-"], JSON.stringify(doc));
  assert.equal(checked.valid, true);
  const file = path.join(home, "示例 资料.json");
  await writeFile(file, JSON.stringify(doc));
  assert.deepEqual(await invoke(["check", file]), checked);
  assert(
    (
      await invoke(
        ["check", "-"],
        JSON.stringify({ ...doc, [token]: "secret" }),
        1,
      )
    ).error,
  );
  assert((await invoke(["check", path.join(home, token)], "", 1)).error);
  const args = ["send", file, "--ticket", token];
  await invoke([...args, "--inbox", home], "", 1);
  assert.match((await invoke(args, "", 1)).error, /手动导入/);
  if (!["win32", "darwin"].includes(process.platform)) return;
  await mkdir(inbox, { recursive: true });
  await writeFile(ticket, future());
  assert.equal((await invoke(["doctor"])).inboxReady, true);
  const results = await Promise.all(
    Array.from({ length: 6 }, () => invoke(args)),
  );
  assert.equal(results.filter((r) => !r.duplicate).length, 1);
  for (const r of results) {
    assert.equal(r.imported, false);
    assert.equal(r.sha256, checked.sha256);
  }
  const changed = JSON.stringify({ ...doc, title: token });
  const conflict = await invoke(["send", "-", "--ticket", token], changed, 1);
  assert.match(conflict.error, /未覆盖/);
  assert.deepEqual(JSON.parse(await readFile(dest, "utf8")), parseLibrary(doc));
  assert.deepEqual((await readdir(inbox)).sort(), [
    path.basename(dest),
    path.basename(ticket),
  ]);
});
