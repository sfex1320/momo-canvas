两个浏览器测试的夹具初始化问题已修复，产品代码、业务断言与原 CRLF 不变。只修改 `scripts/test-enhance-visibility.mjs` 和 `scripts/test-enhance-seedvr-video.mjs`；均在节点注入前完成真实 `board.init()`，注入时使用 `loaded:true`。

| 命令 | 修前退出码 / 耗时 | 修后退出码 / 耗时 |
| --- | --- | --- |
| `node scripts/test-enhance-visibility.mjs` | 1 / 17,832 ms；首个检查前失败 | 0 / 35,721 ms；10 项通过 |
| `node scripts/test-enhance-seedvr-video.mjs` | 1 / 36,484 ms；9/10 通过 | 0 / 35,601 ms；10 项通过 |

实际修前共同错误为 `Cannot read properties of undefined (reading 'data')`。调用链为 `runFlow → runSequence → loadAgentRuns → readAgentLedgerBoards → boardStore 注册的回调 → await board.init()`。旧夹具绕过 App 启动，直接注入节点且 `loaded:false`；首次空存储初始化随后把节点、边与活动画布替换成新空画布。对应产品位置：`runner.ts:3618`、`agentRuntime/store.ts:316`、`agentRuntime/boardLedger.ts:8`、`boardStore.ts:2001`、`boardStore.ts:819` 与 `884`。

图片测试还需要独立的原生存储桩适配，不能只改时序。`init-only-attempt/visibility` 保留了节点但仍超时的结果；诊断显示旧桩未处理 `plugin:resources|close`。临时副本仅补 close 后，又得到真实错误“任务记录保存后核对不一致，原记录尚未移除”（见 `diagnostic/close-only`）。新账本会关闭、重开存储并校验写后读回，旧桩 `get` 恒为 null。最终仅用页面 Map 按路径/key 保留克隆值，处理 set/get/close；未接原生文件、未跳过任何断言。

受控延迟本地浏览器夹具三项通过（`controlled-delay/controlled-delay-summary.json`）：

- `inject-before-init`：boards 读取阻塞约 326 ms 时节点尚在；放行后节点被空初始化替换。
- `init-before-inject`：先完成 init，再注入 `loaded:true`；任务账本加载后保留同一节点。
- `actual-App-loading-gate`：真实 App 组件的 boards 读取阻塞约 399 ms 时，画布与添加按钮计数均为 0，双击不能添加节点；放行后，画布和账本都已就绪，再快速添加生成图像节点，账本再次加载后同一节点仍在。无页面异常和外网请求。已查看加载态与快速添加截图。

正常 App 的 `Promise.all` 包含 `board.init()`，再等待 `loadAgentRuns()`，最后才 `setReady(true)`；`!ready` 分支仅显示加载标记（`App.tsx:303`、`309`、`328`、`342`、`414`）。本夹具未复现正常入口已显示后快速操作被覆盖。风险前提仍是嵌入片段组件或程序调用在首次 init 未完成前直接写 store。建议新测试/非 App 入口先 await init；不能仅设 loaded 或固定等待毫秒数。这次无证据要求修改产品。此结论限浏览器组件、受控空内存存储；未运行原生 Tauri 或真实大画布/磁盘延迟。

完整汇总见 `browser-summary.json`；实际补丁见 `browser-tests.diff`。`fixture-verification.json` 以基线 `854c19b3` 检查只存在预期夹具变更，57 条含 assert 的原始源码行逐字一致，两个文件均无裸 LF。两个 `node --check` 与限定文件 `git diff --check` 均退出 0。

测试只使用 QA 端口 2340、2341、2342（限制 2340–2344），TEMP/TMP/TMPDIR、Vite 缓存和浏览器 profile 全在 G 盘。沿用测试原有只读 Playwright/预装 Chromium；未安装依赖、未下载浏览器、未读写 AppData，未连接真实 ComfyUI/GPU/OCR/付费服务，未启动 MOMO。`dependency-preflight` 仅保留最初人为限制依赖路径导致的 MODULE_NOT_FOUND，不计为修前产品失败。

可在项目根目录运行 `node docs/qa/p19/intfix3/browser/controlled-delay/reproduce.mjs` 重现延迟夹具。临时缓存暂留 `work/build-cache/p19-intfix3/browser` 供主端独立验收；最终验收后由主端统一清理本轮目录。未提交、未推送、未递归派发。