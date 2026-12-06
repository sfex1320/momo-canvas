# ux-a 多选节点交付

工作区：`G:/Project/momo-wt/ux-a`。未提交、未推送；未启动或操作用户应用，未调用真实模型、付费媒体服务或原生 GPU。QA 使用 1705–1709，构建缓存与临时文件均在本工作区的 G 盘目录。

## 改动

| 文件 | 内容 |
| --- | --- |
| `src/core/multiConnect.ts` | 纯批量连线计划、组输出判断、按画布绝对位置 y→x 排序、逐边重复/自连/端口/循环校验 |
| `src/core/nodeArrange.ts` | 实际测量尺寸、拓扑分层、功能分组与图片网格、八种对齐分布、组与分镜保护、最近空位整体避让 |
| `src/core/stores/boardStore.ts` | 批量连线和快速添加原子事务、排列、保留内部边的整体复制；各自一次撤销 |
| `src/core/multiSelectActions.ts` | 纯组合能力表、依赖运行顺序；可运行类型仍由引擎唯一清单传入 |
| `src/core/multiSelectRuntime.ts` | 共用运行入口、图片/视频/文本批量保存、图片成组收录、本地去噪/尺寸新节点与本地并发门 |
| `src/core/multiSelectReverse.ts` | 默认对话视觉模型、逐图反推、替换/追加、任务取消、来源与正文所有权守卫、用量与错误记录 |
| `src/modules/canvas/MultiSelectionToolbar.tsx` | 唯一多选工具条、更多菜单、反推卡片和本地编辑卡片；约 200ms 排列过渡 |
| `src/modules/canvas/MultiSelectionConnect.tsx` | 冻结起拖选区、同源预检与提交、N 个节点预览提示；未选起点仍走原单连入口 |
| `src/modules/canvas/multiSelection.css` | 三主题令牌样式、窄窗菜单、反推卡片、减少动效 |
| `src/modules/canvas/SmartCanvas.tsx` | 最少连接回调、工具条挂载、回车共用批量入口、智能排列快捷键接线 |
| `src/modules/canvas/NodeShell.tsx` | 多选时隐藏各节点工具条，保持组件挂载和单选行为 |
| `src/modules/canvas/AddNodeMenu.tsx` | 快速添加冻结多选来源、原画布检查、一次添加并接线 |
| `src/modules/canvas/BatchEnhancePopover.tsx` | 可选 `localOnly`，多选工具条不展示付费模型重绘，既有入口默认不变 |
| `src/core/stores/uiStore.ts` | 仅扩展快速添加的来源 ID 集合与画布 ID 类型 |
| `src/core/types.ts` | 仅快捷键类型、中文标签、默认值三处登记 `smartArrange` |
| `src/modules/settings/tabs/HotkeysTab.tsx` | 智能排列纳入画布操作组；默认 Ctrl+Alt+A，可改绑，既有绑定冲突不抢占 |
| `scripts/test-multi-select-core.mjs` | 18 项排列/连线/真实 store 方法及撤销事务检查 |
| `scripts/test-multiselect-reverse.mjs` | 15 项视觉门、写入、所有权、取消、空响应、用量及错误替身检查 |
| `scripts/test-ux-a-multi-actions.mjs` | 7 项组合表和依赖顺序检查 |
| `scripts/test-ux-a-multi-runtime.mjs` | 8 项运行、保存、收录、本地新节点和取消替身检查 |
| `scripts/test-multiselect-ui.mjs` | 20 项真实画布界面检查，19 张截图，内存存储与对话替身，阻断外部请求 |
| `scripts/test-group-toolbar-runtime.mjs` | 保留旧样式/业务断言，改为分别单选比较，补多选唯一工具条与组/节点原工具条隐藏 |
| `scripts/qa/canvas-hotkeys-scopes.mjs` | 旧 AST 事件测试桩适配复制/运行新入口并补智能排列作用域检查 |
| `docs/使用说明/多选节点操作.md` | 操作入口、组合→动作表、排序、保存、排列规则、反推与兼容说明 |

范围外最小改动的理由：`uiStore.ts` 仅承载快速菜单冻结的来源集合，避免菜单期间改选区影响接线；`types.ts` 与 `HotkeysTab.tsx` 是任务明确要求的可配置快捷键登记；`BatchEnhancePopover.tsx` 的可选参数确保新多选入口不展示付费编辑。未修改 GenConfigPanel、NodeEditMenu、nodeEdit、Workspace、添加坞或 RunChips。

## 验证命令及结果

| 命令 | 最终结果 / 退出码 | 证据 |
| --- | --- | --- |
| `npx tsc --noEmit` | 通过 / 0 | `tsc-final.log`、`tsc-result.json` |
| `node scripts/test-multi-select-core.mjs` | 18/18 / 0 | `test-multi-select-core-final.log`、`core/pure-results.json` |
| `node scripts/test-multiselect-reverse.mjs` | 15/15 / 0 | `test-multiselect-reverse-final.log`、`reverse/results.json` |
| `node scripts/test-ux-a-multi-actions.mjs` | 7/7 / 0 | `test-ux-a-multi-actions-final.log` |
| `node scripts/test-ux-a-multi-runtime.mjs` | 8/8 / 0 | `test-ux-a-multi-runtime-final.log` |
| `node scripts/test-multiselect-ui.mjs` | 20/20 / 0；页面异常、控制台错误、外部请求均 0 | `ui-final.log`、`ui/results.json` |
| `node --check scripts/test-multiselect-ui.mjs` | 通过 / 0 | UI 验收说明 |
| `node scripts/test-hotkeys.mjs` | 通过 / 0 | `test-hotkeys.log` |
| `node scripts/test-node-placement.mjs` | 通过 / 0 | `test-node-placement.log` |
| `node scripts/test-board-explicit-revision.mjs` | 通过 / 0 | `test-board-explicit-revision.log` |
| `node scripts/test-board-selectors.mjs` | 通过 / 0 | `test-board-selectors.log` |
| `node scripts/test-board-passive-measurement-persistence.mjs` | 通过 / 0 | `test-board-passive-measurement-persistence.log` |
| `node scripts/test-board-running-save.mjs` | 通过 / 0 | `test-board-running-save.log` |
| `node scripts/test-canvas-wire-apply.mjs` | 通过 / 0 | `test-canvas-wire-apply.log` |
| `node scripts/test-enhance-batch.mjs` | 通过 / 0 | `test-enhance-batch.log` |
| `node scripts/test-enhance-batch-runtime.mjs` | 通过 / 0 | `test-enhance-batch-runtime.log` |
| `node scripts/test-group-toolbar-runtime.mjs` | 107 条断言 / 0 | `regressions/group-toolbar/run.log`、`runtime-results.json` |
| `node scripts/test-flow-edge-drag-runtime.mjs` | 36 条断言 / 0 | `regressions/flow-edge-drag/run.log`、`edge-runtime-after.json` |
| `node scripts/test-enhance-batch-ui.mjs` | 8 项 / 0 | `regressions/enhance-batch-ui/run.log`、`browser.json` |
| `node scripts/test-group-toolbar-regressions.mjs browser` | 建组交互子项 0；快捷键浏览器行为通过，末尾旧 AST 桩退出 1，已针对修复并单独复验，见下方记录 | `group-interactions-regression.log`、`regressions/group-interactions/` |
| `node work/build-cache/ux-a/run-hotkey-scopes.mjs` | 修复后的失败作用域独立复验 75/75，覆盖全部 74 个快捷键动作 / 0 | `hotkey-scopes-final.log`、`regressions/canvas-hotkeys-scope/scope-results.json` |
| `node scripts/test-chat-vision.mjs` | 15/15 / 0 | `reverse/README.md` 及该目录日志 |
| `node scripts/test-gpt-image-26-vision.mjs` | 8 项 / 0；实际 GIF/SVG 预处理 | `reverse/README.md` 及该目录日志 |
| `node scripts/test-prompt-output.mjs` | 通过 / 0 | `reverse/README.md` 及该目录日志 |
| `git diff --check` | 通过 / 0 | 最后复核 |

核心历史测试覆盖：输出/反向多连、重复/自连/显式和组隐式循环跳过、排序、一次撤销重做、快速添加跨板保护、排列独立历史、副本内部边与整体避让。布局覆盖链式、分叉合并、混合功能、两节点有边/无边、实测尺寸、组整体、同组未选兄弟避让、分镜保护及不重叠/锚点检查。

新增及既有测试均未发现未解决的产品失败。中间失败与处理：首次 tsc 在并行实现 store 接口尚未落地时退出 1，接口落地后最终退出 0；UI 夹具的依赖发现、端口类名、助手初始化及拖线截图移动鼠标等问题已修正，旧失败图保留以供审查；既有快捷键 AST 桩因新入口变化失败，保留原断言并补齐桩后针对性复验。没有把这些中间失败登记为基线已知失败或静默跳过。

快捷键复验只重新执行失败的 AST 作用域；前一轮已通过的真实浏览器快捷键、Ctrl 多选、Alt 拖动复制、删除撤销和建组交互，在产品代码未变化的前提下复用原日志，未机械重跑。75 项作用域检查由主代理独立再次运行退出 0。

## 界面证据

- 三主题：`ui/{light,dark,black}-{toolbar,align,reverse,arrange-before,arrange-after}.png`，共 15 张。
- 窄窗口且真实助手打开：`ui/narrow-agent-toolbar.png`、`ui/narrow-agent-more.png`，根工具条、scrollWidth 与更多按钮右缘均验边界。
- 跟随与下翻：`ui/toolbar-below-selection.png`。
- 实际拖线及 N 个节点提示：`ui/connect-preview.png`。
- 最终源数据：`ui/results.json`，包含 20 项全部通过、19 张截图。主代理独立查看了窄窗口、深空蓝反推卡及连线预览。

## 兼容与边界

旧画布不需要迁移数据；未选起点的拖线仍走原单连入口，单选工具条不变。原程序化 onConnect/connectNodes、Alt 拖动复制保持既有语义。新快捷键通过现有默认值归一化兼容旧绑定；组成员相对位置保留，分镜组成员不单独排列。快捷键和工具条共用运行入口，已有上游结果由 runFlow 复用。

多选组合→操作的完整表见 `docs/使用说明/多选节点操作.md`。连接按绝对 y、再 x 建边，沿用组输出口径，影响下游 @图N。多图反推逐图生成后按图号分段，保留每张图的描述，不自动连线或创建生成节点。

「统一模型」按要求待定，未实现。真实视觉模型效果、原生文件夹保存、本机去噪/GPU 和原生桌面手感未实测，本轮分别使用替身、隔离浏览器或现有接口验收；未跑整套回归、Rust 构建及发行打包。浏览器的保存成功仅表示已发起下载。

## 清理限制

收尾尝试清理本轮 UI/Vite/Node 临时缓存时，执行审批拒绝了带目录校验和链接检查的 PowerShell 清理命令，返回 `blocked by policy`，未提供更具体说明。命令未执行，未释放空间；按固定策略未换命令、工具或权限方式绕过。缓存与证据仍全部留在 `work/build-cache/ux-a/`，未触碰用户应用、共享依赖或工作区外目录。日志、截图和结果 JSON 均保留。
