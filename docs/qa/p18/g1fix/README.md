# P18-G1fix 验证记录

## 修复内容

- 放大与智能矢量节点的运行输出统一由纯模块 `src/core/derivedOutputFields.ts` 登记；Agent 和本机 MCP 共用清单。四个新增输出不再被误认为用户输入，真实输入变化仍会停止任务。运行状态和进度不加入稳定产物指纹。
- `scripts/test-derived-output-fields.mjs` 以 TypeScript AST 检查两个 runner 的全部 `upd(id, {...})`，包括 `smartVectorReport` 的对象展开；当前没有需要豁免的输入字段。内存注入未登记字段可被守卫检出。
- SVG 检查允许 XML 声明后的多个注释与 DOCTYPE，包括 DOCTYPE 内的引号和内部子集；继续检查 SVG 根元素、结束标签及文件与节点正文的完全一致。
- 更新 Agent 本地派生和本机 MCP 使用说明。界面本身无变化：沿用现有任务状态、产物卡片和错误提示，因此不涉及三主题或窄窗口截图。

## 前后对照

| 场景 | 修复前 | 修复后 |
| --- | --- | --- |
| Agent 运行中写入 `resultEngine` | 输入签名改变，回归测试退出 1 | 输入签名不变，回归测试退出 0 |
| MCP 运行中写入 `resultEngine` | 任务 `cancelled`，回归测试退出 1 | 任务 `done`，回归测试退出 0 |
| 四个新增输出字段分别写回 | 初始测试在首个字段失败 | Agent 和 MCP 逐字段通过；实际输入变动仍被检测 |
| 带 VTracer XML 注释的 SVG | `derived-svg` 为 false，回归测试退出 1 | `derived-svg` 为 true，回归测试退出 0 |
| 非 SVG 根、未闭合头、结尾多余内容或节点正文不一致 | 原门禁要求拒绝 | 均继续拒绝 |

## 本次文件

- `src/core/derivedOutputFields.ts`、`src/core/agentRuntime/derivedTask.ts`、`src/core/agentRuntime/derivedQuality.ts`、`src/core/localMcp/tasks.ts`
- `scripts/test-derived-output-fields.mjs`、`scripts/test-agent-derived-output-signature.mjs`、`scripts/test-agent-derived-evidence.mjs`、`scripts/test-local-mcp-processing.mjs`
- `docs/使用说明/Agent本地派生能力.md`、`docs/使用说明/MOMO本机MCP服务-使用说明.md`
- 本目录 README、`summary.json` 与局部 `.gitignore`

## 检查结果

全部命令在本工作区执行，TEMP/TMP/TMPDIR 和 `MOMO_QA_EVIDENCE` 指向本工作区 `work/build-cache/p18-g1fix`。以下均为退出码 0：

| 命令 | 结果 |
| --- | --- |
| `node scripts/test-derived-output-fields.mjs` | 22 次放大写入、6 次矢量写入均覆盖；模拟漏登记可检出 |
| `node scripts/test-agent-derived-availability.mjs` | 16 项通过 |
| `node scripts/test-agent-derived-evidence.mjs` | 70 项通过 |
| `node scripts/test-agent-derived-output-host.mjs` | 11 项通过 |
| `node scripts/test-agent-derived-output-signature.mjs` | 输出字段、配置签名、产物指纹和真实输入变化通过 |
| `node scripts/test-agent-derived-plan.mjs` | 43 项通过 |
| `node scripts/test-agent-derived-runner.mjs` | 22 项通过 |
| `node scripts/test-agent-capability-coverage.mjs` | 15 种运行节点、17 种编辑动作通过 |
| `node scripts/test-local-mcp-processing.mjs` | 输出写回、真实输入修改、许可及预检通过 |
| `node scripts/test-local-mcp-runtime.mjs` | 过期、取消、正常往返和关闭清理通过 |
| `npx tsc --noEmit` | 通过；npm 提示既有 `store-dir` 环境配置警告 |

按本任务明确要求，未运行 `--bundle-check`、整套回归、真实 GPU / ComfyUI / OCR，也未启动或重启 MOMO、发送付费请求。真实目标流程及合并后的整套回归由 Claude 在主仓或沙箱外补验；本记录不宣称原生桌面真实端到端已重新验收。

临时目录清理：自动审批阻止了删除本轮 node-compile-cache 和 npm-cache，返回原因仅为 blocked by policy；两目录及已有 BASE_TREE.txt 均已保留，未尝试绕过。

## 第 2 轮：严格模式必填字段分支

真实 Codex 严格响应中，可选字段会以 `null` 占位。此前 `enhanceLocal` 的 `target` / `factor` 分支拥有相同 `kind`，还原时无法按必填字段区分，导致可选 `null` 原样留下。现在通用的 `matches` 依据对象分支的必填键筛选：缺键、或必填值为 `null` 且子 schema 不允许 `null` 时排除该分支；合法 `null` 保留，多个分支仍匹配时继续原样返回。非对象输入沿用既有逻辑。

本轮修改 `src/core/services/codexOutputSchema.ts`；在 `scripts/test-codex-strict-required.mjs` 增加同 `kind` 分支、空值与假值、非对象、歧义分支，以及真实 `agentPlanJsonSchema` 的 `target` / `factor` 放大任务回归。原测试桩缺少派生字段引用，`scripts/test-codex-strict-adapter.mjs` 和 `scripts/test-codex-structured-output.mjs` 改为引用真实的纯派生模块。

修复前新增测试为 1 项通过、5 项失败：`target` / `factor` 两例均保留了可选 `null`；修复后扩充为 9 项并全部通过，包括可空的嵌套对象、现有 Comfy 与文本任务，以及隔离运输端口的真实 `chatStream` 链路。

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/test-codex-strict-required.mjs` | 0 | 9 项通过，真实规划 schema 的两条放大分支和隔离运输的对话链均通过原本地校验 |
| `node scripts/test-codex-structured-output.mjs` | 0 | 39 项通过，未调用网络 |
| `node scripts/test-agent-derived-plan.mjs` | 0 | 43 项通过 |
| `npx tsc --noEmit` | 0 | 通过；npm 提示既有 `store-dir` 环境配置警告 |
| `node scripts/test-codex-strict-adapter.mjs` | 1 | 工作区缺少真实历史夹具 `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json`，读取时报 ENOENT，完整测试未执行；未伪造或替换夹具 |

本轮未运行 `--bundle-check`、整套回归或真实付费模型。严格适配器完整测试仍需在真实夹具可用的主仓或补齐工作区夹具后重跑；本地真实 schema 及规划校验的独立回归不能代替该完整测试。
