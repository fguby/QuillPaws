// Shared by the renderer, the extraction pipeline and the standalone MCP server.
// No paths, active document IDs, code, rich-text objects or credentials are read.
import { z } from "./schema.js";

export const libraryLimit = 16 * 1024 * 1024;
export const libraryGroups = {
  world: "世界设定",
  characters: "角色档案",
  events: "剧情事件",
  relationships: "人物关系",
  threads: "伏笔",
  memories: "角色记忆",
  chapters: "章节摘要",
  materials: "资料",
};
const string = (max) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((t) => !t.includes("\0"), "含有无效字符");
const name = string(110).refine((t) => !/[\n\r]/u.test(t), "名称不能换行");
const content = string(50000);
const chapter = z
  .int()
  .positive()
  .max(1000000)
  .describe("全书顺序号，从第 1 章开始计数，分卷后不重置");
const fact = z.strictObject({ name, content, chapter: chapter.optional() });
const list = (row) => z.array(row).max(10000).default([]);
const base = z.strictObject({
  format: z.literal("gaoya.library"),
  version: z.literal(1),
  title: string(150),
  summary: content.optional().describe("全书提炼报告"),
  world: list(fact),
  characters: list(
    fact.extend({
      gender: z
        .enum(["男", "女", "未知", "male", "female", "unknown"])
        .optional()
        .describe("仅依据原著明确的人物性别，未知时省略"),
      age: z
        .int()
        .nonnegative()
        .optional()
        .describe("仅填写原著明示的实际年龄，未知时省略"),
    }),
  ),
  events: list(fact),
  relationships: list(
    z.strictObject({
      from: name,
      to: name,
      label: string(12).refine((t) => !/[\n\r]/.test(t), "关系名不能换行"),
      chapter: chapter.optional(),
    }),
  ),
  threads: list(
    z.strictObject({
      name,
      content,
      chapter: chapter.optional(),
      resolvedChapter: chapter.optional(),
      resolution: content.optional(),
    }),
  ),
  memories: list(
    z.strictObject({
      character: name,
      content,
      chapter,
      untilChapter: chapter.optional(),
    }),
  ),
  chapters: list(z.strictObject({ chapter, summary: content })),
  materials: list(z.strictObject({ name, content: string(500000) })),
});
export const librarySchema = base.superRefine((v, ctx) => {
  const error = (path, message) =>
    ctx.addIssue({ code: "custom", path, message });
  const groups = Object.keys(libraryGroups);
  if (!v.summary && !groups.some((key) => v[key].length))
    error([], "资料包为空，请至少填写一项资料。");
  for (const type of ["characters", "chapters"]) {
    const used = new Set();
    v[type].forEach((item, i) => {
      const key = item.name?.normalize("NFC") ?? item.chapter;
      if (used.has(key))
        error(
          [type, i],
          type === "characters"
            ? "角色名重复，请合并同名档案。"
            : "同一章节只能有一条摘要。",
        );
      used.add(key);
    });
  }
  const cast = new Map(v.characters.map((p) => [p.name, p.chapter || 1]));
  const links = new Set();
  v.relationships.forEach(({ from, to, chapter }, i) => {
    const key = JSON.stringify([from, to].sort());
    if (from === to || !cast.has(from) || !cast.has(to))
      error(["relationships", i], "连线两端必须是人物表里两位不同的角色。");
    if (chapter && chapter < Math.max(cast.get(from), cast.get(to)))
      error(["relationships", i], "人物关系不能早于两位角色首次出场。");
    if (links.has(key))
      error(["relationships", i], "同一对人物只能有一条关系。");
    links.add(key);
  });
  v.threads.forEach((t, i) => {
    if (t.resolvedChapter && (!t.chapter || t.resolvedChapter < t.chapter))
      error(["threads", i], "回收伏笔须标明埋设章，且不能早于埋设章。");
    if (t.resolution && !t.resolvedChapter)
      error(["threads", i], "已填写回收内容，请标明回收章节。");
  });
  v.memories.forEach((m, i) => {
    if (!cast.has(m.character) || m.chapter < cast.get(m.character))
      error(["memories", i], "请声明角色，且记忆不能早于角色首次出场。");
    if (m.untilChapter && m.untilChapter <= m.chapter)
      error(["memories", i], "失效章必须晚于知晓章。");
  });
});
export const libraryJSONSchema = {
  ...z.toJSONSchema(base, { io: "input", target: "draft-07" }),
  title: "稿芽通用资料库 v1",
  description:
    "UTF-8，人物按唯一名称引用，每对人物只能有一条关系。章节按全书次序从 1 开始。至少包含一条非空资料。",
};
export function parseLibrary(value) {
  let source = value;
  if (typeof value === "string") {
    if (new TextEncoder().encode(value).length > libraryLimit)
      throw Error("单个资料包不可超过 16 MB。");
    try {
      source = JSON.parse(value.replace(/^\uFEFF/, ""));
    } catch {
      throw Error("请使用 UTF-8 编码的有效 JSON 资料包。");
    }
  }
  if (source?.book || source?.books)
    throw Error("这是作品或工作区备份。单本作品请在首页选择「导入作品」。");
  if (source?.format !== "gaoya.library" || source?.version !== 1)
    throw Error("无法识别资料格式，请使用 gaoya.library 第 1 版。");
  const result = librarySchema.safeParse(source);
  if (!result.success) {
    const errors = result.error.issues.slice(0, 4).map((issue) => {
      const field = issue.path.join(".");
      const reason =
        issue.code === "custom"
          ? issue.message
          : issue.code === "unrecognized_keys"
            ? "含未知字段 " + issue.keys.join("、")
            : issue.code === "too_big"
              ? "长度或数值不能超过 " + issue.maximum
              : "缺少必填内容，或格式、长度不符合要求";
      return (field ? "「" + field + "」" : "") + reason;
    });
    throw Error(errors.join("。"));
  }
  if (
    typeof value !== "string" &&
    new TextEncoder().encode(JSON.stringify(result.data)).length > libraryLimit
  )
    throw Error("单个资料包不可超过 16 MB。");
  return result.data;
}
export const exampleLibrary = {
  format: "gaoya.library",
  version: 1,
  title: "不落的雪",
  summary: "北城停雪的第一夜，修钟师叶迟与守塔人许青找回了昨日的钟声。",
  world: [
    {
      name: "钟塔与降雪",
      content: "每逢整点，钟塔会替城里的人存下一段记忆。",
      chapter: 1,
    },
  ],
  characters: [
    { name: "叶迟", content: "在城南修钟，习惯先拨慢一分钟。", chapter: 1 },
    { name: "许青", content: "守塔人，记得每一场雪停下的时辰。", chapter: 1 },
  ],
  events: [
    {
      name: "停雪之夜",
      content: "叶迟在钟摆下拾到一只老旧的铜铃。",
      chapter: 1,
    },
  ],
  relationships: [{ from: "许青", to: "叶迟", label: "师徒", chapter: 1 }],
  threads: [
    {
      name: "不响的铜铃",
      content: "铜铃内壁刻着尚未到来的日期。",
      chapter: 1,
      resolvedChapter: 2,
      resolution: "在刻下的日期，两人听见了昨日的钟声。",
    },
  ],
  memories: [
    {
      character: "叶迟",
      content: "许青交给我的铜铃不能在整点摇响。",
      chapter: 1,
      untilChapter: 2,
    },
  ],
  chapters: [
    { chapter: 1, summary: "叶迟进塔，在钟摆下拾到铜铃。" },
    { chapter: 2, summary: "铃声找回了昨日丢失的记忆。" },
  ],
  materials: [
    {
      name: "文风观察",
      content: "以钟摆和落雪记录时间，人物的秘密通过动作显露。",
    },
  ],
};
