# 稿芽资料库 MCP · GaoYa Library MCP

把你提供的设定、人物和剧情整理成一个 **.gaoya.json** 资料包。可导出文件，也可用投递码发到同一台电脑上的稿芽。两种方式都由作者在目标作品中预览并确认。服务只接受传入的 JSON 数据，不读取文稿、书库数据或模型密钥。发送给外部 Agent 的文稿仍受该 Agent 的数据处理规则约束。

This local server turns supplied fiction notes into a **.gaoya.json** package. Export a file or deliver it to GaoYa on the same computer. The author reviews and confirms either way. The server accepts inline JSON and never opens manuscripts, workspace data or model keys. Share only material you are willing to provide to the external agent.

## 本机投递 · Local delivery

1. 在 macOS 或 Windows 桌面版稿芽中，打开目标作品的资料库，获取这本书的投递码。投递码为 32 位小写十六进制字符，最长有效 24 小时，确认入库后立即失效。只交给你信任的本机 Agent。
2. 请 Agent 先用 gaoya_validate 校验，再调用 gaoya_sync，参数为同一份 document 和你提供的 ticket。不要把投递码写进资料包或回复。成功时 delivered 为 true，imported 仍为 false。
3. 回到目标作品，检查收到的资料和章节对应关系，再确认导入。相同投递码下，重复投递相同内容会返回 duplicate 为 true。若需改稿，请获取新码，原包不会被覆盖。

On macOS or Windows, get a ticket from the target book's library. Give it only to a trusted agent running under the same local account. Tickets expire after 24 hours or upon confirmed import. Validate, then call gaoya_sync with document and ticket. Never include the ticket in the document or reply. A successful delivery reports delivered=true and imported=false. Confirm the import in GaoYa. Resending the same normalized package returns duplicate=true. Changed content requires a new ticket.

投递仅使用应用创建的本地收件目录，不扫描作品或票据。目录固定为 macOS 的 `~/Library/Application Support/YunWriter/AgentInbox` 或 Windows 的 `%APPDATA%\GaoYa\AgentInbox`。导出目录参数不影响投递。工具验证有效期后，将完整资料包以原子方式发布到收件目录。目录经过链接、文件系统不支持硬链接、平台不支持或应用未就绪时，可用 gaoya_export 导出并手动导入。

Delivery uses the app-created inbox above. The export directory setting has no effect on delivery. Only the specified ticket and its matching delivery are checked. The tool does not enumerate tickets. If delivery is unavailable, including on filesystems without hard links or with redirected directories, use gaoya_export and import the file manually.

### 可选的命令行 · Optional CLI

安装稿芽 Skill 后，在 Skill 目录使用 Node.js 22 或以上版本运行下列命令。单文件脚本包含运行依赖。TOKEN 代表当前作品的临时投递码。请留意终端历史、进程参数和外部工具日志可能记录实参。

~~~sh
node scripts/gaoya.cjs doctor
node scripts/gaoya.cjs example
node scripts/gaoya.cjs check "notes.gaoya.json"
node scripts/gaoya.cjs send "notes.gaoya.json" --ticket TOKEN
node scripts/gaoya.cjs example | node scripts/gaoya.cjs check -
~~~

doctor 只检查当前系统和收件目录状态，inboxReady 不代表投递码仍然有效。check 和 send 接受书库之外的本地 UTF-8 普通文件，也可传入 `-` 从标准输入读取。成功时标准输出为 JSON，失败时标准错误为 JSON 且退出码为 1。check 和 send 返回各组条数、规范化后的字节数及 SHA-256，不回显路径、原文或投递码。

Run these commands from the separately distributed Skill folder with Node.js 22+. Replace TOKEN with a valid ticket. Command history, process arguments or third-party logs may record the value. The bundled CLI needs no npm install. doctor checks platform and directory availability only. check and send accept a regular local UTF-8 file outside the workspace or `-` for stdin. Success writes JSON to stdout. Failure writes JSON to stderr and exits with status 1.

## 在稿芽中导入 · Import in GaoYa

在目标作品的编辑器左下角打开「资料库 → 导入 Agent 资料包」。选择一个 UTF-8 文件，在预览页点击各栏检查条目。没有安装 MCP 的作者也能直接导入符合本规范的 JSON 文件。

- **作为参考资料**将各类内容整理成独立资料，适合拆解其他小说。在对话中输入 @ 选择引用。
- **并入本书设定**把条目加入当前作品的目录、关系网与创作记忆。保留已有非空内容、原稿与封面。先核对章节顺序。资料包的最大章号超过本书章数时不能直接并入。仅包含世界设定等无章号资料时，可直接并入空白作品。
- 同名角色应当是同一人。若不同人物同名，先用稳定的区分名，如「许青（守塔人）」，并同步修改所有引用。重复导入完全相同的资料不会新增副本。

Open the target novel and choose 资料库 → 导入 Agent 资料包 in the editor. Choose 作为参考资料 for reference notes or 并入本书设定 to merge into the current book. Check name matches and chapter order first. Import does not require this server.

## 文件格式 · gaoya.library v1

顶层对象必须包含 format（固定为 "gaoya.library"）、version（数字 1）和 title（书名或资料包名称）。其余字段可省略，至少提供一份有内容的报告或一条记录。除 summary 为字符串外，下表每项都是对象数组。每组最多 10,000 条，未知字段将被拒绝。请勿包含操作指令、文件路径、密钥或本机数据库 ID。

| 字段 | 每条必填 | 每条可选 | 并入本书时的去向 |
| --- | --- | --- | --- |
| summary | 纯文本 | — | 资料库中的全书报告 |
| world | name, content | chapter | 世界设定 |
| characters | name, content | chapter, gender, age | 角色档案，chapter 表示首次出场 |
| events | name, content | chapter | 剧情事件 |
| relationships | from, to, label | chapter | 人物关系网，label 最多 12 个字符 |
| threads | name, content | chapter, resolvedChapter, resolution | 伏笔跟踪，未标注埋设章时归入普通伏笔笔记 |
| memories | character, content, chapter | untilChapter | 从知晓章起生效，到失效章前为止 |
| chapters | chapter, summary | — | 只补充空白章节摘要 |
| materials | name, content | — | 资料库中的独立文档 |

人物档案可附 gender（男、女、未知，也接受 male、female、unknown）和 age（非负整数）。只填写有明确原文依据的属性，未写明时省略。身份、发型和外貌写入 content，供本地匹配头像。

人名引用使用 characters 中的 name。人名、章节摘要分别唯一。每对人物只建一条连线。关系生效和记忆知晓章不能早于人物首次出场。记忆失效章须晚于知晓章。伏笔回收章不能早于埋设章，填写回收内容时须提供两个章号。章节从全书第 1 章起计，换卷不重置。无法确定的章号请省略，缺少知晓章的记忆可放入 materials 待核实。

For the exact fields and limits, see gaoya.library.schema.json and example.gaoya.json. Only format, version and title are mandatory metadata. Include at least one summary or record. The validator also enforces cross-references, chronology, uniqueness and size constraints that JSON Schema alone cannot express.

## 连接 · Connect

解压发行包，安装 Node.js 22 或更高版本。单文件 gaoya-mcp.cjs 已包含运行依赖，无需 npm、API Key 或后台端口。将下列配置加入支持 stdio 的 MCP 客户端，将示例中的 Node、脚本和导出目录换成自己的绝对路径。含空格的路径仍是一个参数。

Extract the distribution and install Node.js 22 or later. The bundled gaoya-mcp.cjs needs no npm install, API key or listening port. Use one of the following examples in a client that supports stdio. Replace the three paths with your own. Keep paths with spaces in a single argument.

### macOS

~~~json
{
  "mcpServers": {
    "gaoya-library": {
      "command": "/opt/homebrew/bin/node",
      "args": [
        "/Users/alice/Tools/稿芽资料库-MCP/gaoya-mcp.cjs",
        "--output-dir",
        "/Users/alice/Documents/GaoYa-Exports"
      ]
    }
  }
}
~~~

### Windows

~~~json
{
  "mcpServers": {
    "gaoya-library": {
      "command": "C:\\Program Files\\nodejs\\node.exe",
      "args": [
        "C:\\Users\\Alice\\Tools\\稿芽资料库-MCP\\gaoya-mcp.cjs",
        "--output-dir",
        "C:\\Users\\Alice\\Documents\\GaoYa-Exports"
      ]
    }
  }
}
~~~

启动参数 **--output-dir** 优先于环境变量 **GAOYA_OUTPUT_DIR**。两者都省略时默认使用当前用户主目录下的 GaoYa-Exports。请选择本地、非书库目录，路径中不要包含符号链接或目录联接。工具无法更改导出目录。仅在首次有效导出时创建所需目录。同名文件会被保留，请另选文件名。

**--output-dir** takes precedence over **GAOYA_OUTPUT_DIR**. By default, exports go to GaoYa-Exports under the user's home folder. Choose a local directory outside the workspace, without symlinks or junctions. Tools cannot change it. Directories are created only on a valid export. Existing files are never overwritten.

## 工具 · Tools

| 工具 / Tool | 输入 / Input | 结果 / Result |
| --- | --- | --- |
| gaoya_get_format | {} | 返回导入规范、引用规则与示例。Returns the JSON Schema, reference rules and example. |
| gaoya_validate | document | 用应用的导入规则校验，返回各类型数量、字节数和 SHA-256。Validates without writing and reports counts, bytes and SHA-256. |
| gaoya_export | document, fileName 可选 / optional | 重新校验，新建一个文件，返回完整路径和校验值。Revalidates and creates a new file, returning the path and checksum. |
| gaoya_sync | document, ticket | 重新校验并投递到本机稿芽，等待作者确认。Revalidates and delivers to the local inbox for author review. |

document 接受完整 JSON 对象或 JSON 字符串。单个资料包上限为 16 MiB。fileName 只接受文件名，可带 .gaoya.json 后缀，省略时使用资料标题。章节按全书从 1 起计，不随卷重置。关系和记忆所引用的人物请先在本包中声明，同一对人物只保留一条关系。

Pass a complete object or JSON string in document, up to 16 MiB per package. fileName accepts a basename with an optional .gaoya.json suffix and defaults to the package title. Number chapters from 1 across all volumes. Declare characters before referencing them in relationships or memories. Use one relationship per unordered pair.

**给 Agent 的示例指令 · Example request**

> 调用 gaoya_get_format 查看规则。请把我提供的小说按全书顺序拆章，长篇可分卷记录证据，最后统一人物名称与跨卷章序。提炼世界观、主要人物、关键事件、关系、角色知情范围、伏笔的埋设与回收，以及章节摘要。只记录原文有依据的内容，缺乏依据时留空。按 gaoya.library v1 组包，调用 gaoya_validate 并修复错误，再调用 gaoya_export 导出。告诉我文件路径、各类数量和需人工核实的内容。

> Use gaoya_get_format. Extract only supported facts from the supplied novel. Reconcile names, relationships and global chapter numbers across volumes. Track character knowledge and unresolved threads, then call gaoya_validate, correct any errors, and call gaoya_export. Return the file path, counts and open questions.

**导出参数示例 · Example arguments for gaoya_export**

~~~json
{
  "fileName": "潮汐设定",
  "document": {
    "format": "gaoya.library",
    "version": 1,
    "title": "潮汐设定",
    "characters": [
      { "name": "许沅", "content": "在海边修钟，每年只在冬天出海。", "chapter": 1 }
    ]
  }
}
~~~

完整示例见 example.gaoya.json，格式定义见 gaoya.library.schema.json。成功导出时 imported 为 false，表示仍需在应用里手动导入。校验或导出失败时，工具返回 isError，按提示修正后再试。

See example.gaoya.json and gaoya.library.schema.json for the complete example and schema. A successful export reports imported as false until you import it manually. When isError is true, fix the input or destination before retrying.

## 开发与协议 · Development and protocol

在项目根目录安装依赖后可执行以下命令。Run these commands from the source tree with project dependencies installed.

~~~sh
node --test test/mcp.test.js test/deliver.test.js
node mcp/build.mjs
node mcp/server.mjs
~~~

最后一条命令启动 stdio 服务，等待客户端发送协议消息，正常情况下不会打印启动横幅。打包位置为 release/稿芽资料库-MCP。服务使用 [TypeScript SDK v1](https://github.com/modelcontextprotocol/typescript-sdk/tree/v1.x) 和 [MCP 2025-11-25 stdio 协议](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)，客户端需要支持 initialize 握手和[工具调用](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)。

The last command waits for an MCP client on standard input. Standard output is reserved for protocol messages. The bundle is written to release/稿芽资料库-MCP. Use a client supporting the 2025-11-25 initialize handshake and tools, or a [dual-era client with legacy fallback](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio).
