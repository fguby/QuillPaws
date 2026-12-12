import { createHash, randomUUID } from "node:crypto";
import {
  closeSync,
  constants,
  fsyncSync,
  fstatSync,
  linkSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import {
  libraryGroups,
  libraryLimit,
  parseLibrary,
} from "../src/libraryFormat.js";
import { outsideLibrary } from "./output.mjs";

const manual =
  "也可将 .gaoya.json 文件手动导入稿芽。 You can also import the package manually.";
const unavailable =
  "请在同一台电脑的稿芽中打开目标作品，获取有效投递码。 Open the book in GaoYa and get a fresh ticket. " +
  manual;
const unsafe =
  "目录或文件不安全，请使用无链接的本地普通文件。 Use a regular local file without symlinks, junctions or hard links.";
const tooLarge = "资料包不可超过 16 MiB。 Package exceeds 16 MiB.";
const flags = (constants.O_NOFOLLOW || 0) | (constants.O_NONBLOCK || 0);
const day = 86400000;
const stat = (file) => lstatSync(file, { bigint: true });
const same = (a, b) => a.dev === b.dev && a.ino === b.ino;
const regular = (s) => s.isFile() && s.nlink === 1n;

// Only controlled messages reach CLI/MCP responses. Native errors include paths
// and, in the inbox, the ticket itself.
export class DeliveryError extends Error {}

export function check(value) {
  let library;
  try {
    library = parseLibrary(value);
  } catch (error) {
    // Unknown JSON keys are caller-controlled and may contain sensitive text.
    throw new DeliveryError(
      error.message
        .replace(/含未知字段[\s\S]*/u, "含未知字段。")
        .slice(0, 1000),
    );
  }
  const json = JSON.stringify(library);
  const bytes = Buffer.byteLength(json);
  if (bytes > libraryLimit) throw new DeliveryError(tooLarge);
  const info = {
    valid: true,
    title: library.title,
    counts: Object.fromEntries(
      Object.keys(libraryGroups).map((key) => [key, library[key].length]),
    ),
    bytes,
    sha256: createHash("sha256").update(json).digest("hex"),
  };
  return { json, info };
}

export function receipt({ valid, counts, bytes, sha256 }) {
  return { valid, counts, bytes, sha256 };
}

function localPath(raw) {
  if (
    !raw ||
    /^[\\/]{2}|[\x00-\x1f]/.test(raw) ||
    raw.split(/[\\/]/).includes("..") ||
    (process.platform === "win32" && /^[A-Za-z]:(?![\\/])/.test(raw))
  )
    throw new DeliveryError(unsafe);
  let file = path.resolve(raw);
  if (process.platform === "darwin")
    file = file.replace(/^\/(tmp|var)(?=\/|$)/, "/private/$1");
  const root = path.parse(file).root;
  if (
    (process.platform === "win32" && !/^[A-Za-z]:[\\/]$/.test(root)) ||
    file
      .slice(root.length)
      .split(path.sep)
      .some(
        (part) =>
          /[:\\]|[ .]$/.test(part) ||
          /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$)(?:\s*\.|$)/i.test(
            part,
          ),
      )
  )
    throw new DeliveryError(unsafe);
  return file;
}

function canonical(file) {
  const actual = realpathSync.native(file).normalize("NFC");
  if (path.relative(file.normalize("NFC"), actual))
    throw new DeliveryError(unsafe);
}

// Never create the inbox or enumerate its contents. Verify every parent,
// including the OS-provided profile path, before touching a leaf.
function directory(dir, expected) {
  let current = path.parse(dir).root;
  let record;
  for (const part of dir.slice(current.length).split(path.sep)) {
    current = path.join(current, part);
    record = stat(current);
    if (!record.isDirectory() || record.isSymbolicLink())
      throw new DeliveryError(unsafe);
  }
  canonical(dir);
  if (expected && !same(expected, record)) throw new DeliveryError(unsafe);
  return record;
}

function read(file, max, parent) {
  const dir = path.dirname(file);
  const before = directory(dir, parent);
  const entry = stat(file);
  if (!regular(entry)) throw new DeliveryError(unsafe);
  canonical(file);
  if (entry.size > BigInt(max))
    throw new DeliveryError(max === libraryLimit ? tooLarge : unavailable);
  const fd = openSync(file, constants.O_RDONLY | flags);
  try {
    const opened = fstatSync(fd, { bigint: true });
    directory(dir, before);
    if (!regular(opened) || !same(entry, opened) || entry.size !== opened.size)
      throw new DeliveryError(unsafe);
    const data = Buffer.alloc(Number(opened.size));
    for (let offset = 0; offset < data.length;) {
      const bytes = readSync(fd, data, offset, data.length - offset);
      if (!bytes) throw new DeliveryError(unsafe);
      offset += bytes;
    }
    directory(dir, before);
    const after = stat(file);
    if (
      !regular(after) ||
      !same(opened, after) ||
      opened.size !== after.size ||
      opened.ctimeNs !== after.ctimeNs ||
      opened.mtimeNs !== after.mtimeNs
    )
      throw new DeliveryError(unsafe);
    return data;
  } finally {
    closeSync(fd);
  }
}

export async function readInput(name) {
  let data;
  try {
    if (name === "-") {
      const chunks = [];
      let bytes = 0;
      for await (const chunk of process.stdin) {
        bytes += chunk.length;
        if (bytes > libraryLimit) throw new DeliveryError(tooLarge);
        chunks.push(chunk);
      }
      data = Buffer.concat(chunks);
    } else {
      const file = localPath(name);
      outsideLibrary(file);
      if (/^(?:workspace[.-]|provider\.)/i.test(path.basename(file)))
        throw new DeliveryError(unsafe);
      data = read(file, libraryLimit);
    }
  } catch (error) {
    if (error instanceof DeliveryError) throw error;
    throw new DeliveryError(
      "无法读取资料包，请使用书库之外的本地文件。 Use a readable file outside the app workspace.",
    );
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(data);
  } catch {
    throw new DeliveryError("请提供 UTF-8 编码的资料包。 Use UTF-8.");
  }
}

// Platform paths may be injected by isolated tests, never by tool arguments.
function inbox({
  platform = process.platform,
  home = homedir(),
  appData = process.env.APPDATA,
} = {}) {
  if (platform !== "darwin" && platform !== "win32")
    throw new DeliveryError(manual);
  const profile = platform === "darwin" ? home : appData;
  if (!profile || !path.isAbsolute(profile))
    throw new DeliveryError(unavailable);
  const app =
    platform === "darwin" ? "Library/Application Support/YunWriter" : "GaoYa";
  return path.join(localPath(profile), app, "AgentInbox");
}

export function doctor() {
  const result = {
    node: process.versions.node,
    platform: process.platform,
    supported: ["win32", "darwin"].includes(process.platform),
  };
  try {
    directory(inbox());
    return {
      ...result,
      inboxReady: true,
      message:
        "收件目录可用，投递时仍需有效投递码。 A valid ticket is required.",
    };
  } catch {
    return {
      ...result,
      inboxReady: false,
      message: result.supported ? unavailable : manual,
    };
  }
}

function expiry(dir, parent, ticket) {
  const text = read(path.join(dir, ticket + ".ticket"), 20, parent).toString(
    "utf8",
  );
  const now = Date.now();
  if (!/^\d{13}$/.test(text) || +text <= now || +text > now + day)
    throw new DeliveryError(unavailable);
  return text;
}

async function publish(dir, ticket, json) {
  const parent = directory(dir);
  const expires = expiry(dir, parent, ticket);
  const dest = path.join(dir, ticket + ".gaoya.json");
  const temp = path.join(dir, "." + randomUUID() + ".tmp");
  const fd = openSync(
    temp,
    constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | flags,
    0o600,
  );
  let owned;
  try {
    try {
      owned = fstatSync(fd, { bigint: true });
      directory(dir, parent);
      if (!regular(owned)) throw new DeliveryError(unsafe);
      writeFileSync(fd, json);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    if (expiry(dir, parent, ticket) !== expires)
      throw new DeliveryError(unavailable);
    const ready = stat(temp);
    if (!regular(ready) || !same(ready, owned)) throw new DeliveryError(unsafe);
    // Publish a complete file atomically, without rename's overwrite behavior.
    // If hard links are unavailable fail closed, never fall back to copying.
    try {
      linkSync(temp, dest);
      return false;
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  } finally {
    directory(dir, parent);
    if (owned && same(stat(temp), owned)) unlinkSync(temp);
  }

  // A concurrent publisher may be between link and unlink. Give it a
  // bounded chance to finish, but never read a multiply linked file.
  for (const ms of [2, 8, 24]) {
    directory(dir, parent);
    if (stat(dest).nlink !== 2n) break;
    await delay(ms);
  }
  if (expiry(dir, parent, ticket) !== expires)
    throw new DeliveryError(unavailable);
  if (read(dest, libraryLimit, parent).equals(Buffer.from(json))) return true;
  throw new DeliveryError(
    "此投递码已收到不同的资料包，未覆盖。请获取新投递码。 Another package exists. Get a new ticket.",
  );
}

export async function deliver(value, ticket, platformPaths) {
  if (typeof ticket !== "string" || !/^[0-9a-f]{32}$/.test(ticket))
    throw new DeliveryError(
      "投递码须为 32 位小写十六进制字符。 Expected a 32-character lowercase hex ticket. " +
        manual,
    );
  const { info, json } = check(value);
  try {
    const duplicate = await publish(inbox(platformPaths), ticket, json);
    return { ...receipt(info), delivered: true, duplicate, imported: false };
  } catch (error) {
    if (error instanceof DeliveryError) throw error;
    if (error.code === "ENOENT") throw new DeliveryError(unavailable);
    throw new DeliveryError(
      "无法投递，请检查收件目录权限和文件系统。 Check inbox permissions and filesystem support. " +
        manual,
    );
  }
}
