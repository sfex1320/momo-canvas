# P18-G3 本机 MCP 放大与智能矢量

基线：`9410a9e`。实现扩展了 MCP 工作流字段校验、图片上游检查、免费方式限制、SeedVR2 预检、运行时写回保护与结果查询；设置页展示处理结果，并更新连接指令和使用说明。放大与矢量节点原有 runner/组件未改，未运行真实模型、真实 ComfyUI 或桌面应用。

测试和证据使用本工作区 `work/build-cache/p18-g3` 及本目录。新测试在实现前退出 1，原因是旧版拒绝 `enhanceLocal`；实现后退出 0。它使用桩 runner 检查提交、字段与上游拒绝、模型重绘拒绝、运行/查询、正常写回、输入变化停止及 SeedVR2 预检。矢量放大不适用时，原测试确认任务只返回笼统失败，修正后直接节点和上游节点均返回具体原因。

| 检查 | 退出码 / 结果 |
| --- | --- |
| `node scripts/test-local-mcp-processing.mjs` | 0；纯文字 ComfyUI 和不适用原因用例均在各自修正前按预期失败 1 |
| `node scripts/test-local-mcp.mjs` | 0 |
| `node scripts/test-local-mcp-runtime.mjs` | 0；含连接指令新增节点与付费边界断言 |
| `node scripts/test-run-flow-outcome.mjs` | 0；真实流程调度的空输入、上游失败和本轮完成语义 |
| `npx --no-install tsc --noEmit` | 0 |
| `node scripts/test-local-mcp-http.mjs` | 1：本工作区缺少 `src-tauri/target/debug/deps` 和 serde_json 的编译依赖，尚未运行 HTTP 断言 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 最终版本运行中，端口 1900–1909、10 个并发槽；首次因端口槽不足被拒，两次预检因后续源码修正而主动停止 |
| `node scripts/qa/local-mcp.mjs` | 0；真实设置页、隔离浏览器，三主题 1200/850/520 宽、复制指令、放大/SVG 状态与不适用原因。首次在并发预检时加载超时，重跑仅延长等待时限，断言不变 |
| `git diff --check` | 0 |

涉及文件：`src/core/localMcp/{processing,tasks,tools,runtime}.ts`、`src/modules/settings/LocalMcpCard.tsx`、`scripts/test-local-mcp-{processing,runtime}.mjs`、`scripts/qa/local-mcp.mjs`、`docs/使用说明/MOMO本机MCP服务-使用说明.md`、`docs/qa/local-mcp-20261007/README.md` 与本目录。桩 runner 的放大结果为 3840×2160，矢量结果为 SVG 资产和 12 条路径；这些值仅验证返回协议，不代表真实图片处理。

设置页示例：[云白结果](results-light-850.png)、[深空蓝结果](results-dark-850.png)、[深邃黑结果](results-black-850.png)、[窄窗口](results-black-520.png)。
