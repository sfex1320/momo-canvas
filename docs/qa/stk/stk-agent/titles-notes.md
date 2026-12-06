# stk-agent：任务卡、说明与截图

已补齐生图任务卡的输出标题：静态透明图显示「生成图片 · 透明背景」，GIF显示「生成动图 · N 帧」（缺省9帧），SVG显示「生成矢量图（SVG）」。计划与成果继续共用 `agentTaskDisplayTitle`，普通静态图原目标摘要不变。无效旧GIF帧数只显示名称，不臆造帧数。

`AgentRunFeed` 的「详细记录」只读取实际图片请求记录中的可选 `sentParameters`；未提交任务、没有该字段的旧记录不从计划补造。参数细节不占主卡片或移动控件。

规划与总控共用3行 `AGENT_IMAGE_GENERATION_RULES`，包括按 `imageFeatures` 选模、透明素材优先原生透明、GIF限制、纯文字单张SVG和每个角色任务重复连接同一参考图。`goal.read_capability` 读取生图时返回此说明。表情、贴纸、图标、GIF、SVG关键词使对应参数说明按需展开；索引仍不授予执行权限。

## 文件

- `src/core/agentRuntime/taskDisplayTitle.ts`
- `src/core/agentRuntime/imageGenerationRules.ts`（新）
- `src/core/agentRuntime/goalReadCapability.ts`
- `src/core/agentRuntime/capabilityDemand.ts`
- `src/modules/agent/AgentRunFeed.tsx`
- `docs/使用说明/MOMO创作助手-能力清单.md`
- `scripts/test-agent-task-display-title.mjs`
- `scripts/test-stk-agent-titles-ui.mjs`（新）

## 验证

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node scripts/test-agent-task-display-title.mjs`（实现前） | 1 | 新增「生成动图」断言按预期失败：实际仍为「生成图片」 |
| `node scripts/test-agent-task-display-title.mjs`（最终） | 0 | 新旧标题、能力读取规则、表情/GIF/SVG说明按需展开、数据不被展示函数改写通过；16种可运行类型、14种派生能力、9种编辑操作 |
| `node scripts/test-agent-ctx-capabilities.mjs` | 0 | 20通过，0失败 |
| `node scripts/test-agent-ctx-read-tool.mjs` | 0 | 3通过，0失败，0外部调用 |
| `node scripts/test-agent-planreq-capability-negation.mjs` | 0 | 66通过，0失败 |
| `node scripts/test-stk-agent-titles-ui.mjs` | 0 | 真实任务卡组件，透明/GIF/SVG计划与成果标题、实际提交参数、三主题及窄窗口；9张截图，0页面错误、0外部请求 |
| `node scripts/run-p13-integ.mjs test-agent-task-display-title.mjs test-agent-ctx-capabilities.mjs test-agent-ctx-read-tool.mjs test-agent-planreq-capability-negation.mjs` | 1 | 驱动前置检查拒绝：此子任务仅获2860–2863，少于全速12路要求的12个端口，未进入业务测试；随后上述4项独立直跑均通过 |

所有进程的 TEMP/TMP/TMPDIR 位于 `work/build-cache/stk-agent`；截图使用端口2860，新UI测试只校验 `MOMO_QA_PORT` 合法性，不内置端口段。自建Vite忽略work/docs/src-tauri。测试证据从 `MOMO_QA_EVIDENCE` 写入本任务目录。未新增异步产品入口。

## 断言与截图

未修改或放宽已有断言。`test-agent-task-display-title.mjs` 只新增透明/GIF/SVG标题、缺省9帧、无效旧参数不冒充结果、只读展示、共用规划说明和关键词展开断言。旧图像、视频和文字摘要规则仍由原精确断言核验。

截图与机器结果见 `titles-ui/summary.json`，包括 `completed-{light,dark,black,narrow}.png`、`running-{light,dark,black,narrow}.png` 和 `completed-parameters.png`。已人工查看云白、深空蓝、深邃黑、窄窗口及参数展开图；没有横向溢出。截图为隔离内存夹具中的合成笑脸预览，用于界面验收，不是真实模型输出或模型能力证明。

本子任务不运行真实模型、桌面MOMO、付费请求或整套回归。最终类型检查、构建、bundle-check及主任务其余回归由协调Agent统一执行；真实OpenAI图像效果与模型计费需主仓后续补验。

## 后续：MCP 测试只读设置桩补齐

`localMcp/tasks.ts` 新增只读 `flattenCard` / `providersOfRole` 后，`test-local-mcp.mjs` 和 `test-local-mcp-processing.mjs` 原样执行均退出1，原因仅为旧 settings mock 缺少这两个导出。两项测试现从工作区 `settingsStore.ts` 的 AST 取出真实 `injectLocalGgufProviders`、`flattenCard`、`providersOfRole`，并接实际纯函数 `flattenModelCard`；本地ASR/GGUF状态留在隔离空快照，旧 `resolveModelCard` 与所有执行/IPC mock 不变。mock模块设置 `resolveDir` 以解析工作区纯模块。没有改动、删除或放宽已有断言，也没有将新参数校验置空。

| 检查 | 原始退出码 | 修复后退出码 |
|---|---:|---:|
| `node scripts/test-local-mcp.mjs` | 1，缺只读导出 | 0 |
| `node scripts/test-local-mcp-processing.mjs` | 1，缺只读导出 | 0 |
| `node scripts/test-local-mcp-runtime.mjs` | 0 | 无需修改 |
| `node scripts/test-local-mcp-http.mjs` | 1，缺 `src-tauri/target/debug/deps` | 未执行原生测试；该脚本只编译Rust协议测试，无JS导出桩可补，未读取主仓产物或建立Rust构建 |
| `git diff --check`（两个修改脚本） | — | 0 |

只有 `scripts/test-local-mcp.mjs` 和 `scripts/test-local-mcp-processing.mjs` 被修改；runtime/http脚本保持原样。中间一次修复试跑因mock namespace未设置解析目录退出1，补 `resolveDir` 后上述两项通过。机器汇总见 `titles-ui/mcp-fixtures/summary.json`。各次进程的TEMP/TMP/TMPDIR均在本工作区G盘缓存，未启用任何模型、IPC、真实ComfyUI或付费调用。
