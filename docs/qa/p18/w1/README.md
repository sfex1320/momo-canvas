# P18-W1：画布新增节点自动找空位

基线：`9410a9e`。所有改动、测试、缓存均在本工作区；未提交、未推送，未运行真实模型、OCR、ComfyUI、GPU 或原生 MOMO。

## 改动

- `src/core/nodePlacement.ts`：无 store 依赖的纯模块，按实测尺寸、媒体宽度公式与节点类型估算矩形；组成员递归换算绝对坐标。中心按距离搜索 48px 网格；单选右侧同一行优先、被占向下查找。最多尝试 2048 个点（可设上限，最大 4096），耗尽后沿锚点的固定步长落到全部节点右边界之外，连续添加不重合。
- `src/modules/canvas/SmartCanvas.tsx`：添加栏、节点快捷键共用空位查找；单选时按 `outPortType/NODE_INPUTS` 判断兼容并调用 `connectNodes`，沿用防环及重复边检查，新节点唯一选中。强制一次历史快照，添加与连线可一步撤销，快速连点各自独立。标题说明新行为；只有新节点有输入端口且类型不兼容时才提示未连线，无输入端口时静默。
- `src/core/agentEngine.ts`：`canvasCenterPos(offsetX, offsetY)` 签名不变、去掉随机数，共用空位查找；优先读取当前显示的视图变换，新空画布没有保存视图时也不会落错。
- `scripts/test-node-placement.mjs`：10 项纯函数测试，含最近网格验证、连续 10 个、组坐标、类型兼容、无端口及全 false 端口判断、上限回退。
- `scripts/qa/node-placement.mjs`：独立 Vite＋Playwright 实际界面验证，端口仅 1610–1619，watch 忽略 work/docs/src-tauri，隔离 localStorage，阻止非预览地址的请求；支持 `--baseline` 及 `MOMO_QA_FILTER`。
- `docs/使用说明/MOMO画布添加节点-使用说明.md`：同步使用说明。

未修改 `boardStore.addNode` 签名、右键光标添加、拖放落点、节点样式、添加栏布局或 Rust。

## 前后实测

| 指标 | 基线 | 修改后 |
| --- | --- | --- |
| 连点添加栏 5 次的独立位置 | 2 | 5 |
| 5 个卡片的几何相交对数 | 10 | 0 |
| 类型兼容的图片→生成图像 | 无自动连线 | 2 节点＋1 连线 |
| 一次 Ctrl+Z | — | 1 节点＋0 连线；重做回到 2＋1 |

修改后的卡片逐对核验至少保留 48px 间距；另有同一浏览器事件循环内 10 次点击，验证尺寸尚未测量时的避让。浏览器共 11 项通过，页面异常 0。本次另在隔离浏览器中逐次检查连点 5 个图片均无提示，并验证新增图片、视频、提示词、风格预设、备注时静默；视频→智能合成因类型不兼容仍提示未连线。

补查发现并修复两处视图问题：空画布的初始 fitView 会排队等待首个节点，曾将助手面板场景的中心从 x=550 移到 x=750；现在空画布不再排队，手动添加也取消未触发的初始适应。平移后切到新空画布时，助手曾用未保存的零点导致中心 x=930；改读当前显示变换后为 x=750。对应失败与复验数据见 `sidebar-before-fix.json`、`sidebar-after-fix.json`、`agent-switch-before-fix.json` 和最终 `browser-after.json`。

## 命令与结果

相关旧测试以现有 `canvas-subscription-worktree.mjs` hook 将历史固定源码根重定向至当前工作区，不读取主仓项目文件，不改断言。末轮类型检查直接调用同一个 TypeScript CLI（`node node_modules/typescript/bin/tsc --noEmit`），退出 0；最初 `npx --no-install tsc --noEmit` 也退出 0。

| 命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/test-node-placement.mjs` | 0 | 10 项通过 |
| `node scripts/qa/node-placement.mjs --baseline` | 0 | 1 项通过 |
| `node scripts/qa/node-placement.mjs` | 0 | 11 项通过 |
| `npx --no-install tsc --noEmit` | 0 | 通过 |
| `npx tsc --noEmit` | 0 | 本次复验通过；npm 提示现有 `store-dir` 配置警告 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p18-w1/dist` | 0 | 通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 154 项静态链接通过，0 失败；22 未覆盖，12 部分覆盖 |
| `node --import ./scripts/ts-resolve.mjs --import ./scripts/qa/canvas-subscription-worktree.mjs scripts/test-board-selectors.mjs` | 0 | 通过 |
| `node --import ./scripts/ts-resolve.mjs --import ./scripts/qa/canvas-subscription-worktree.mjs scripts/test-board-passive-measurement-persistence.mjs` | 0 | 通过 |
| `node --import ./scripts/ts-resolve.mjs --import ./scripts/qa/canvas-subscription-worktree.mjs scripts/test-board-explicit-revision.mjs` | 0 | 通过 |
| `node --import ./scripts/ts-resolve.mjs --import ./scripts/qa/canvas-subscription-worktree.mjs scripts/test-node-image-editing.mjs` | 0 | 通过 |
| `node --import ./scripts/ts-resolve.mjs --import ./scripts/qa/canvas-subscription-worktree.mjs scripts/test-node-image-writeback.mjs` | 1 | 基线同样退出 1，见下方说明 |
| `node --import ./scripts/ts-resolve.mjs --import ./scripts/qa/canvas-subscription-worktree.mjs scripts/test-hotkeys.mjs` | 0 | 通过 |
| `node --import ./scripts/ts-resolve.mjs --import ./scripts/qa/canvas-subscription-worktree.mjs scripts/test-canvas-wire-apply.mjs` | 1 | 基线同样退出 1，见下方说明 |

全量静态预检先完成 154 项链接，最后两处源码修正按实际依赖补检 1 项入口，补检失败 0 项；未受影响的结果复用。完整报告为 `bundle-check.json`，不代表 22 个 unsupported 或 12 个 partial 的业务断言通过。

两项既有失败没有修改或放宽断言：`test-node-image-writeback.mjs` 抽取生产写回函数时漏带 `assertMediaCurrent`，22 项均被该缺失阻断；`test-canvas-wire-apply.mjs` 的隔离桩缺少 modelMeta/settingsStore/utils 等导出，打包报 19 项错误。将本任务修改的源码在内存中恢复至基线后，两脚本仍分别退出 1，原始日志及基线日志均在 `logs/`。需主仓修复测试夹具后复跑，不能将本轮记为相关旧测试全绿。

初次并行预检负载下的部分浏览器冷加载曾超时退出 1；未把超时算作通过。最终证据全部取自完整结束的复验。基线的首个节点触发自动适应，相机可能移动一次，因此以真实几何相交判定基线缺陷；修改后的要求仍为 5 个独立位置和 48px 间距。

## 截图与后续

- `before-five-overlap.png` / `after-five-clear.png`：前后对照；后者重新截取，连续添加 5 个图片节点且无提示。
- `connected-before-undo.png` / `once-undo-node-and-edge.png`：连线及一次撤销。
- `theme-light.png` / `theme-dark.png` / `theme-black.png`：云白、深空蓝、深邃黑。
- `narrow-760.png`：760×820 窄窗口，点击空白收起既有参数面板后检查节点与连线；未修改布局。

完整业务回归、原生桌面手感由 Claude 在主仓补验。本任务不涉及 Rust 重建，也未新增需要真实 GPU/OCR/ComfyUI 的验收。证据总量小于 20MB；临时编译、缓存清理记录见 `cleanup.json`。
