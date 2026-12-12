import { check, deliver, DeliveryError } from "./deliver.mjs";
import { parseArgs } from "node:util";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  exampleLibrary,
  libraryJSONSchema,
  libraryLimit,
} from "../src/libraryFormat.js";
import { writeLibrary } from "./output.mjs";

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  openWorldHint: false,
  idempotentHint: true,
};
const document = z
  .union([z.record(z.string(), z.unknown()), z.string()])
  .describe(
    "完整的 gaoya.library v1 对象或 JSON 文本，不能是文件路径。 A complete gaoya.library v1 object or JSON string, never a path.",
  );

function response(data, isError = false) {
  return {
    content: [{ type: "text", text: JSON.stringify(data) }],
    structuredContent: data,
    isError,
  };
}

function invalid(error) {
  return response(
    {
      valid: false,
      error: "资料校验失败。 Invalid library. " + error.message.slice(0, 1000),
    },
    true,
  );
}

async function main() {
  const { values } = parseArgs({
    options: { "output-dir": { type: "string" } },
  });
  const directory = values["output-dir"] ?? process.env.GAOYA_OUTPUT_DIR;
  const server = new McpServer(
    { name: "gaoya-library", version: "1.0.0" },
    {
      maxToolInputElements: 600_000,
      instructions:
        "先获取规范，再校验。按用户要求导出，或使用用户提供的投递码发送到本机稿芽，由用户确认入库。 " +
        "Get the format, validate, then export or deliver with a user-provided ticket. The author confirms import in GaoYa.",
    },
  );
  server.registerTool(
    "gaoya_get_format",
    {
      title: "获取格式与示例 · Format and example",
      description:
        "获取稿芽资料库 v1 的 JSON Schema、示例及引用规则。 " +
        "Get the GaoYa library v1 JSON Schema, example and reference rules.",
      inputSchema: z.strictObject({}),
      annotations: readOnly,
    },
    async () =>
      response({
        schema: libraryJSONSchema,
        example: exampleLibrary,
        maxBytes: libraryLimit,
        rules: [
          "至少填写一项资料或报告。 Provide at least one nonempty entry or summary.",
          "章节按全书从 1 起编号，不随卷重置。 Chapters are one-based across the entire book.",
          "gender、age 仅在明确时填写，身份外貌写入 content。 Supply only confirmed gender and age, with appearance in content.",
          "人名与章节摘要均不可重复。 Use unique character names and one summary per chapter.",
          "关系与记忆引用的人名必须出现在本包人物表中。 Declare all referenced characters in this package.",
          "每对人物只有一条关系，反向也算同一对。 Include one relationship per unordered pair.",
          "关系生效章不能早于两个角色首次出场。 A dated relationship requires both characters to have appeared.",
          "记忆不能早于角色首次出场，失效章须晚于知晓章。 Memories start on or after the character's debut and expire later.",
          "回收伏笔须注明埋设章和回收章。 A resolved thread needs both a starting and a non-earlier resolution chapter.",
          "在稿芽中确认导入，默认作为参考资料。并入本书设定时须核对章节。 " +
            "Confirm import in GaoYa as reference by default. Check chapter numbers before merging into a book.",
        ],
      }),
  );
  server.registerTool(
    "gaoya_validate",
    {
      title: "校验资料 · Validate library",
      description:
        "按稿芽导入规则校验资料，返回各类型数量和校验值，不写文件。 " +
        "Validate with GaoYa's importer and return section counts and a checksum without writing a file.",
      inputSchema: z.strictObject({ document }),
      annotations: readOnly,
    },
    async ({ document }) => {
      try {
        return response(check(document).info);
      } catch (error) {
        return invalid(error);
      }
    },
  );
  server.registerTool(
    "gaoya_export",
    {
      title: "导出资料包 · Export library",
      description:
        "重新校验并在预设目录新建一个 .gaoya.json 文件，不覆盖文件，不读写应用书库。 " +
        "Validate and create one .gaoya.json file in the configured folder. " +
        "Never overwrites files or accesses the app workspace.",
      inputSchema: z.strictObject({
        document,
        fileName: z
          .string()
          .optional()
          .describe(
            "可选文件名，不含目录。省略时使用资料标题。 Optional filename only, defaults to the title.",
          ),
      }),
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        openWorldHint: false,
        idempotentHint: false,
      },
    },
    async ({ document, fileName }) => {
      let result;
      try {
        result = check(document);
      } catch (error) {
        return invalid(error);
      }
      try {
        const file = await writeLibrary(
          directory,
          fileName,
          result.info.title,
          result.json,
        );
        return response({ ...result.info, file, imported: false });
      } catch (error) {
        return response({ exported: false, error: error.message }, true);
      }
    },
  );
  server.registerTool(
    "gaoya_sync",
    {
      title: "投递到稿芽 · Deliver to GaoYa",
      description:
        "按用户要求将资料包投递到本机稿芽。只使用用户提供的投递码，不回显投递码。由作者确认入库。 " +
        "Deliver locally with a user-provided ticket. Never echo the ticket. The author confirms import in GaoYa.",
      inputSchema: z.strictObject({
        document,
        ticket: z.string().describe("目标作品的 32 位小写十六进制投递码。 The book's 32-character lowercase hex ticket."),
      }),
      annotations: { ...readOnly, readOnlyHint: false },
    },
    async ({ document, ticket }) => {
      try {
        return response(await deliver(document, ticket));
      } catch (error) {
        const reason = error instanceof DeliveryError ? error.message : "投递失败。 Delivery failed.";
        return response({ delivered: false, imported: false, error: reason }, true);
      }
    },
  );
  // Account for JSON string escaping inside the outer JSON-RPC message.
  await server.connect(
    new StdioServerTransport(process.stdin, process.stdout, {
      maxBufferSize: 2 * libraryLimit + 1024 * 1024,
    }),
  );
}

main().catch(() => {
  console.error(
    "启动失败，请检查参数。 Usage: node gaoya-mcp.cjs [--output-dir <absolute-directory>]",
  );
  process.exitCode = 1;
});
