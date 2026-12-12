# QuillPaws · 稿芽资料同步

把整理好的小说资料送进同一台电脑上的稿芽工作区，预览后由作者确认。支持稿芽 1.8 或以上版本的 macOS 与 Windows 桌面端。也能离线生成通用资料包。这个仓库只包含可分发的 Agent Skill、命令行和 MCP 工具。

## 安装 Skill

在稿芽的「用 Agent 整理资料」中选择作品，复制口令给你信任的本机 Agent。也可以通过当前 Agent 的 Skill 安装器从本仓库选择 [skills/gaoya-sync](skills/gaoya-sync) 目录，保留全部文件。使用 GitHub 安装时仓库名为 `fguby/QuillPaws`，目录为 `skills/gaoya-sync`。支持 Agent Skills 的客户端可按各自的技能发现方式加载。不要把书稿或投递码上传到这里。

从仓库根目录验证，使用 Node.js 22 以上版本，无需安装 npm 依赖。

~~~sh
node skills/gaoya-sync/scripts/gaoya.cjs doctor
node skills/gaoya-sync/scripts/gaoya.cjs check skills/gaoya-sync/references/example.gaoya.json
~~~

示例请求

> 请使用 $gaoya-sync，把我提供的前三章整理成稿芽资料包。核对人物出场顺序、伏笔和章节摘要，先给我看结果。等我确认后，用我从稿芽复制的投递码发送。

## 同步方式

- **同机投递**。稿芽生成最长有效 24 小时的一次性投递码，绑定目标作品。Agent 只将通过校验的包放入本机收件目录。投递码属于临时凭证，命令参数可能会出现在本机进程列表和工具日志中。不要把它发送到公共频道。建议在支持的本地 MCP 客户端使用 gaoya_sync。
- **预览入库**。选择「作为参考资料」或「并入本书设定」，确认后才写入对应作品。成功送达仅表示等待作者确认。切换到其他机器、没有投递码或当前平台不支持时，可手动导入 .gaoya.json。
- **隐私**。本工具不需要模型密钥、登录、网络监听或读取书库。作者主动发给外部 Agent 的原稿仍受该服务的数据处理规则约束。
- **MCP 接入**。见 [MCP 配置与资料包规范](docs/mcp.md)。支持获取格式、校验、导出和本机投递四个工具。

## 从源码构建

使用 Node.js 22 或以上版本，在仓库根目录运行以下命令。两份发行文件为 `dist/gaoya-sync.skill` 和 `dist/gaoya-library-mcp.zip`。

~~~sh
npm ci --ignore-scripts
npm test
npm run build
~~~

The local CLI and stdio MCP server validate fiction reference packages and deliver them to a single-use inbox for manual approval in GaoYa. No account, cloud endpoint or API key is required. See [the protocol guide](docs/mcp.md) for the bilingual specification.
