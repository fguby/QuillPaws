import { lstat, mkdir, realpath, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import path from "node:path";

const suffix = ".gaoya.json";
const reserved =
  /^(?:con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³]|conin\$|conout\$|clock\$)(?:\s*\.|$)/i;
const forbidden = /[<>:"/\\|?*%\p{Cc}\p{Cf}]/u;

export function exportName(name, title) {
  let stem;
  if (name === undefined) {
    // A title can contain punctuation and is never interpreted as a path.
    stem =
      Array.from(title.normalize("NFC"), (c) => (forbidden.test(c) ? "_" : c))
        .slice(0, 48)
        .join("")
        .replace(/^[.\s]+|[.\s]+$/gu, "") || "GaoYa";
    if (reserved.test(stem)) stem = "_" + stem;
  } else {
    stem = name.normalize("NFC").replace(/\.gaoya\.json$/i, "");
    if (
      !stem ||
      forbidden.test(stem) ||
      reserved.test(stem) ||
      /^[.\s]|[.\s]$/u.test(stem) ||
      Buffer.byteLength(stem) > 200
    )
      throw Error(
        "请提供简短文件名，不含路径或特殊字符。 Use a short filename without a path or special characters.",
      );
  }
  return stem + suffix;
}

export function outsideLibrary(dir) {
  const normalized =
    dir.normalize("NFC").replaceAll("\\", "/").toLowerCase() + "/";
  const protectedPaths = [
    "/library/application support/yunwriter/",
    "/appdata/roaming/gaoya/",
    "/appdata/local/gaoya/",
  ];
  if (process.env.APPDATA)
    protectedPaths.push(
      path
        .join(process.env.APPDATA, "GaoYa")
        .normalize("NFC")
        .replaceAll("\\", "/")
        .toLowerCase() + "/",
    );
  if (protectedPaths.some((item) => normalized.includes(item)))
    throw Error("稿芽书库目录禁止访问。 The GaoYa workspace is off limits.");
}

export function outputDirectory(raw = path.join(homedir(), "GaoYa-Exports")) {
  if (
    !path.isAbsolute(raw) ||
    /[\x00-\x1f]/.test(raw) ||
    /^[\\/]{2}/.test(raw) ||
    (process.platform === "win32" && !/^[A-Za-z]:[\\/]/.test(raw))
  )
    throw Error("请指定本地绝对路径。 Use an absolute local directory path.");
  let dir = path.resolve(raw);
  // macOS uses these two OS-level aliases for temporary paths.
  if (process.platform === "darwin")
    dir = dir.replace(/^\/(tmp|var)(?=\/|$)/, "/private/$1");
  const root = path.parse(dir).root;
  if (
    dir === root ||
    dir
      .slice(root.length)
      .split(path.sep)
      .some((part) => /[:\\]|[ .]$/.test(part))
  )
    throw Error("导出目录无效。 Invalid export directory.");
  outsideLibrary(dir);
  return dir;
}

async function ensureDirectory(dir) {
  // Avoid recursive mkdir following a junction into the workspace and creating
  // children there. Reject redirects even if the final path looks legitimate.
  let current = path.parse(dir).root;
  for (const part of dir.slice(current.length).split(path.sep)) {
    current = path.join(current, part);
    let stat;
    try {
      stat = await lstat(current);
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
      try {
        await mkdir(current, { mode: 0o700 });
      } catch (other) {
        if (other.code !== "EEXIST") throw other;
      }
      stat = await lstat(current);
    }
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw Error(
        "导出目录不能经过链接或文件。 Use a directory without symlinks or junctions.",
      );
  }
  const canonical = await realpath(dir);
  outsideLibrary(canonical);
  if (path.relative(dir.normalize("NFC"), canonical.normalize("NFC")))
    throw Error("导出目录已改变。 The output path was redirected.");
}

export async function writeLibrary(directory, requestedName, title, json) {
  const dir = outputDirectory(directory);
  const file = path.join(dir, exportName(requestedName, title));
  if (path.dirname(file) !== dir) throw Error("非法路径。 Invalid file path.");
  try {
    await ensureDirectory(dir);
    // Exclusive creation rejects existing files, including dangling symlinks,
    // and resolves concurrent requests without a check-then-write race.
    await writeFile(file, json, { flag: "wx", mode: 0o600, flush: true });
    return file;
  } catch (error) {
    if (!error.code) throw error;
    if (error.code === "EEXIST")
      throw Error(
        "文件已存在，未覆盖。请换用其他文件名。 File exists. Choose a different fileName.",
      );
    throw Error(
      "无法写入导出目录，请检查权限和可用空间。 Check directory permissions and free space.",
    );
  }
}
