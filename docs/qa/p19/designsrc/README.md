# P19 designsrc：图库拖入图片的设计来源

- 工作区：`G:/Project/momo-wt/p19-designsrc`；基线：`cffff687`（snap14）。
- 界面无变化：仍由创作助手调用 `canvas.read_design_context` 后创建品牌设计，未增加控件或改变交付方式，因此没有新增三主题或窄窗口截图。
- 未读 AppData、未启动或重启 MOMO、未发送真实请求、未改 Rust、未安装依赖、未提交或推送。

## 修改与选择规则

1. `src/core/agentRuntime/conversationDesign.ts`：对当前画布 `type === "image"` 且 `src` 以 `data:` 开头的节点，使用现有 `hashDataUrl`，与图库记录的 `contentHash` 匹配。节点哈希预先计算一次；仍要求记录未删除、`kind === "image"`、路径扩展名为 PNG。
2. 同一非空 `contentHash` 只保留一条记录。属于当前画布、或由节点 ID / 原始路径 / `assetUrl(path)` 直接引用的记录处于同一优先级，优先于仅通过内容匹配的记录；同级取 `createdAt` 最大值，时间相同保留图库原顺序。旧记录没有内容哈希时，仅对同路径去重，不猜测不同路径的文件内容。各内容组保留第一次出现的位置，去重后再限制 40 项。
3. 原 `sourceStamp`、当前用户原文、选区、画布、对话、取消及单次领取守卫保留。对本次选用的内联来源额外保存匹配节点的语义快照，未选中的来源换图或删除也拒绝旧决定；未用于本次设计的其他内联图片变化不会扩大冻结范围。
4. `scripts/test-agent-conversation-design.mjs`：桩补充真实 `hashDataUrl` 导出与解析目录，适配生产模块的新导入；没有改动或放宽既有断言。
5. 新增 `scripts/test-agent-design-context-dataurl.mjs`：自包含 PNG、真实来源工具和领取守卫，隔离原生 IO；不监听端口，不写死端口段，证据写入 `MOMO_QA_EVIDENCE`。
6. 使用说明：`docs/使用说明/品牌设计素材.md`。

## 后续链路审计

- `designDelivery.ts` 的 `prepareAgentDesignBinding` 按选定素材 ID 查图库，读取 `fetchBytes(a.path)`，没有来源所属画布过滤，无须补哈希。
- `assertDesignSourceSnapshot` / `preparingGuard` 的 ID、路径、未删除及图片类型检查用于冻结来源一致性，不是来源发现。提交、渲染和复验仍读取原图库路径并检查真实文件 SHA、尺寸和字体，全部保留。
- 交付阶段的 board / node / group 检查保护本次产物归属，不允许用哈希替代。其余 `design*.ts` 未发现第二处按画布或路径发现来源的过滤。因此只改上述发现入口，未改 `designDelivery.ts` 或其他 worker 负责的文件。

## 验证

新测试在修复前复现：两个未选中 dataURL 节点的来源清单为 `[]`，预期 `['logo', 'photo']`；修复后为这两个原图库 ID。同内容副本由多条收敛为 1 条；40 项上限在去重后执行。新测试共 13 项，覆盖优先级、最新记录、过滤、旧匹配、换图/删除与领取后的继续守卫。

| 检查 | 结果 | 退出码 |
| --- | --- | --- |
| `test-agent-design-context-dataurl.mjs` | 13/13 | 0 |
| `test-agent-conversation-design.mjs` | 13/13 | 0 |
| `test-agent-conversation-runtime.mjs` | 30/30 | 0 |
| `test-agent-conversation-decision-scope.mjs` | 45/45 | 0 |
| `test-agent-design-variant-rework.mjs` | 缺历史夹具（前两项协议断言通过后中断） | 1 |
| `test-agent-design-delivery-lifecycle.mjs` | 缺历史夹具，未进入业务断言 | 1 |
| `npx --no-install tsc --noEmit` | 通过 | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-designsrc/dist` | 通过；Vite 构建 29.76 秒 | 0 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 562 passed、0 failed；182 unsupported，90 partial；482.212 秒 | 0 |
| `git diff --check` | 通过 | 0 |

四个完整通过的脚本共 101 项检查。静态打包预检不会执行整套业务断言；unsupported 表示该入口无法静态预检，partial 表示只覆盖部分构建调用，不能计为业务验证通过。构建保留 chunk 体积、静态/动态导入提示，既有对话测试有 CJS `import.meta` 提示，均未作为错误退出。

所有进程的 `TEMP/TMP/TMPDIR` 均指向本工作区 `work/build-cache/p19-designsrc`；测试证据通过 `MOMO_QA_EVIDENCE` 指到其独立子目录，完成后复制到本目录 `evidence/`。预检设置 `MOMO_QA_PORT=2680`、`MOMO_QA_PORT_START=2680`、`MOMO_QA_PORT_END=2699`，使用默认全速模式；新测试自身不监听端口。依赖沿用只读 `node_modules`，没有安装。

逐项结果与退出码见 `summary.json`，日志和红灯/绿灯结果在 `evidence/`。`bundle-summary.json` 保留每个入口的结论、错误及局限，只省略重复的 inputs 列表；原始完整报告保存在 `bundle-summary.full.json.gz`，原始 SHA-256 记录在精简报告中。

两项既有测试依赖的历史夹具不在本工作区：

- `test-agent-design-variant-rework.mjs`：`work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json`。
- `test-agent-design-delivery-lifecycle.mjs`：`work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json`。

已尝试运行，均因 `ENOENT` 退出 1，不能计为通过。提供的 `work/build-cache/agent-native-fixtures/` 只有 `agent-runtime.json`、`comfy-templates.json`，没有这两份历史夹具；未读取外部项目寻找替代，也未修改测试断言。请 Claude 在主仓补齐原夹具后重跑这两项，再做新画布 T22 的真实桌面链路验收。本 worker 未执行整套业务回归、真实模型、显卡、ComfyUI 或 OCR/Python 测试。

无需增删 `p18-integ-outside.json` 的排除/预期失败登记，两个缺夹具问题应恢复环境后重跑。

## 临时产物

完整证据已另存，本目录合计约 1.37 MiB。清理 `work/build-cache/p19-designsrc` 的 PowerShell 操作在进程启动前被自动审批策略拒绝，返回 `blocked by policy`，未给出更细原因；没有改用其他工具或命令绕过。该目录保留 862 个文件、34,194,963 字节（32.61 MiB），本轮未释放这部分空间。请主仓接收后在允许的环境中清理；未清理工作树、依赖、共享缓存或测试夹具。
