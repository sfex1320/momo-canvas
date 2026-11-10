# MOMO 本机 MCP 服务端与连接说明

2026-11 P18-G3：工作流与运行入口新增本地放大和智能矢量；放大仅开放 local、vector、hybrid、seedvr 免费方式，SeedVR2 执行前检查 ComfyUI，模型重绘需在 MOMO 内手动运行。结果查询返回实际尺寸或 SVG 资产。当前参数、示例与安全边界见 [MOMO 本机 MCP 服务使用说明](../../使用说明/MOMO本机MCP服务-使用说明.md)。

2026-10-07：本机服务端已接入设置、画布与任务审阅，默认关闭。首版公开 6 个工具；生产操作支持创建工作流与运行生图、生视频、ComfyUI。导演台提供只读查询。没有新增运行依赖。

## 连接

1. 打开 MOMO 的目标画布，进入 **设置 → MCP 工具 → 本机 MCP 服务**，开启「允许外部 Agent 连接」。
2. 等待「6 个工具 · 已就绪」，点击主按钮「复制连接指令」，粘贴给同一台电脑上的 Agent。指令自动包含地址、独立连接密钥、ZCode JSON/Codex TOML、合并配置与验证步骤，无需自己填写代码。能管理客户端配置的 Agent 可按指令添加，客户端若要求刷新或重开会话，按提示完成。
3. 也可展开「专用配置与高级设置」，点击「复制 ZCode 配置」或「复制 Codex 配置」。ZCode：设置 → MCP → 新增服务器 → 完整配置，粘贴 JSON 并启用。Codex：将 TOML 合并进自己的 `~/.codex/config.toml`，保留其他设置，再重新载入客户端 MCP 配置。配置使用本机连接密钥，不是模型 API Key；复制指令只是交给 Agent 的安装说明，本机服务只有工具真实读取成功后才算连接已验证。
4. 让外部 Agent 先调用 `momo_workspace`，按返回的真实 ID 提交任务。写入/生成会出现在 MOMO 本机审阅卡；点击「审阅并执行」后，Agent 用 `momo_task_get` 查询结果。

默认端点 `http://127.0.0.1:39881/mcp`，可更改为 1024–65535 的端口。改变端口后重新复制客户端配置。MOMO 必须保持运行；关闭服务会取消本轮外部任务并释放端口。重启软件不会续跑已提交任务。

ZCode 的完整 JSON 入口及 HTTP 请求头格式依据 [ZCode 官方 MCP 文档](https://zcode.z.ai/cn/docs/mcp-services)；复制的 Codex TOML 包含 URL 与 `http_headers.Authorization`。本轮没有改动任何外部客户端配置，也没有宣称已经连接用户的 ZCode/Codex 客户端。

## 工具与生产闭环

| 工具 | 当前行为 |
| --- | --- |
| `momo_workspace` | 当前画布、选区、节点/连线、项目 ID、图片/视频模型名称与复合键；最多 200 节点/500 连线，并返回实际节点总数 |
| `momo_node_result` | 节点状态、错误、进度、图像/视频/音频引用、文本及可解析的本机文件路径 |
| `momo_read_capability` | `director.project_summary`、`director.segment_status`、`comfy.template_list`；模板及分支 ID、参数结构，不公开其存储值 |
| `momo_submit_task` | `canvas.create_workflow` 或 `canvas.run_node`，立即返回 `taskId` 与 `awaiting_review`，不会远端自行确认 |
| `momo_task_get` | `awaiting_review` / `running` / `done` / `error` / `cancelled` 与结果 |
| `momo_task_cancel` | 拒绝待审或停止本任务，不清空全局队列 |

建立工作流允许 1–12 个提示词、便签、生图、生视频、ComfyUI、本地放大或智能矢量节点与最多 30 条连线。放大和智能矢量必须连接图片来源；连线可从已有节点出发，只能指向本次新节点。全部验证成功后一次落图，可沿用普通画布撤销。建立工作流不会立即生成。图片/视频模型缺省时冻结当前默认；指定模型必须使用工作区返回的真实复合键。

`canvas.run_node` 自动执行链开放生图、生视频、ComfyUI、本地放大和智能矢量。放大的付费模型重绘不得通过 MCP 自动运行，SeedVR2 会在执行前检查可用性。其他类型的上游请先在本机运行完成后引用其稳定结果，不自动运行未开放节点。ComfyUI 先查询模板清单，再创建指定 `templateId`/`variantId`/`params` 的节点，审阅落图后另行提交运行请求。复杂导演批量、海报拆层和任意文件写入未进入本版工具目录。

可给外部 Agent 的请求示例：

> 查询 MOMO 当前工作区。在当前画布建立提示词与生图节点，用我已配置的默认绘画模型，提示词为「白猫坐在窗边，清晨柔光」。提交带唯一 requestId 的待审任务；等待我在 MOMO 审阅。完成落图后，用返回的生图节点 ID 提交运行任务，继续等待本机审阅并查询产物。失败或取消不要自动重提。

## 执行边界

- 默认只监听 127.0.0.1，独立系统随机 Bearer token 持久存入应用 AppData 的 `local-mcp.json`。检查 Host、Origin、重复/超量头部与正文，未认证不能查询工具。
- 无状态 Streamable HTTP：JSON POST、initialize/initialized/ping/tools；GET 返回 405，不提供旧 SSE 或批量 JSON-RPC。声明支持 2025-06-18、2025-11-25，旧初始化协商最新版。
- 最多 16 个并发连接、64 项待处理调用、1 MiB 正文/16 KiB 头部；前端心跳 5 秒、短工具响应 15 秒。领取含 `expiresAt`；过期或服务端拒收时停止后续批次、取消本轮任务并停服。长模型任务只通过 taskId 查询，不占 HTTP 长等待。
- 任务固定画布/项目/选区、输入、真实参考顺序、选片、模型与模板指纹。审阅前变化拒绝执行，运行中变化或切换停止任务。只豁免本任务当前节点的正常输出，不把静态引用选片变化当正常输出。
- 不认领其他手动运行/排队，包括节点尚未显示 running 的入队锁。只有当前任务拥有的执行会被取消，取消后晚到回调不覆盖终态。`runFlow` 必须本轮完成，不能交付旧 done 的结果。
- 复用既有生图/视频的预算闸、用量记录和生成设置。MCP 不增加一层自动重试；底层仍遵循用户既有重试/备用模型设置。错误或取消后，应先核验节点/供应商结果，再决定新一次运行。
- 同一 `requestId`、同一请求在当前会话返回原 taskId；同键改内容拒绝。最多 30 项待审/运行、200 项会话记录，重启清会话且不会重跑。任务查询/工作区不提供模型密钥、认证 token、完整设置或媒体编码；错误正文和模板字段也做脱敏。

## 验证证据

| 检查 | 结果 |
| --- | --- |
| `node scripts/test-local-mcp-http.mjs` | 12 项真实 loopback HTTP 测试通过：版本/ID、通知/工具、认证/Host/Origin、报文/并发边界、队列领取/超时、停止/重启/token复用；31.51 秒 |
| `node scripts/test-local-mcp.mjs` | 真实工具/任务模块，隔离模型和 IPC：待审不生成、远端确认拒绝、requestId 防重、输入/顺序/选片保护、取消迟到、排队所有权、原子落图、媒体/模板 ID 与凭据脱敏通过 |
| `node scripts/test-local-mcp-runtime.mjs` | 真实 IPC 工作者：首笔过期不处理、complete=false 不再处理下一笔、取消/停服、正常往返、配置换行与关闭清理通过 |
| `node scripts/test-run-flow-outcome.mjs` | 真实调度函数：空输入早退、上游失败、旧结果保留但不虚报完成、真正本轮完成通过 |
| `node scripts/qa/local-mcp.mjs` | 真实 SettingsDialog/LocalMcpCard，隔离浏览器：旧设置迁移、启停/端口、复制连接指令及 JSON/TOML（含真实测试地址/密钥/验证要求）、高级设置默认收起、密钥不显示正文、旧待审保留/拒绝、light/dark/black 与 1200/850/520 窗口布局通过 |
| `pnpm build` | 类型检查与前端构建通过；已有混合导入/大 chunk 提示保留 |
| `cargo check --lib` | 通过；18 项已有未使用/命名警告，无新 MCP 警告 |

设置页证据：[云白](settings-light.png)、[深空蓝](settings-dark.png)、[深邃黑](settings-black.png)。截图使用假 token、假任务和隔离浏览器存储，没有操作用户当前软件数据或剪贴板。

本轮验证的是真实传输、真实组件与隔离执行协议；没有新增收费出图、ComfyUI 模型实跑、ZCode/Codex 客户端实际生产、原生桌面 GUI 验收或发行打包。保留当前工作区的所有既有改动。

## Illustrator MCP

Adobe 官方已为 **Illustrator (Beta)** 内置 MCP 服务，官方说明支持 40 个工具/动作，可连接 Codex、Cursor、Claude Code 等桌面 AI 工具。入口为顶栏 **MCP & Tools** 或首选项中的相应设置；「Others」可复制连接 URL 和认证 key。不能据此认定用户安装的普通正式版已经具有同一入口。

依据：[Adobe 官方功能说明](https://helpx.adobe.com/illustrator/desktop/connect-with-other-apps-and-tools/about-using-ai-tools-with-illustrator.html)、[Adobe 官方连接步骤](https://helpx.adobe.com/illustrator/desktop/connect-with-other-apps-and-tools/connect-illustrator-to-ai-tools.html)。本轮未升级、修改或连接本机 Illustrator。
