# ux-c 交付说明

工作区：`G:/Project/momo-wt/ux-c`。未提交、未推送；未启动或重启用户软件，未调用外部编码服务、真实模型或付费服务。所有本轮构建、缓存、TEMP/TMP/TMPDIR 和截图均在本工作区 `work/build-cache/ux-c/`。

## 根因与行为

### 运行条误开创作助手

实际链路：运行条 / 完成 toast「查看」→ `navigateRun` → 切画布、选节点、fitView → `task.reopen()`。提示词工具的 `llmTextTransform` 已登记正确的 nodeId/boardId，却同时登记了 `reopen:()=>setAgentOpen(true)`。所以不是选中 Agent 节点的副作用，也不是任务没有归属；是定位完成后执行了错误回调。`genPanelSuppressed:false` 是跳转后重新显示被 Esc 收起的底部参数面板的既有行为，与两个侧栏无关。

源头移除提示词工具的错误回调；节点导航保留助手与生成记录的开合状态，并恢复显示底部参数面板。ux-c-fix1 按审查恢复 `SmartCanvas` 的 `task.reopen?.()`，位置和时机与原来一致：选中和 fitView 完成、打开对应编辑器后，清空导航请求前。精细蒙版等带节点的合法回调继续执行，无节点全局助手和批量任务保持原入口。运行条和 toast 共用同一导航链路。`navigation.md` 是首轮历史记录，其中拦截节点回调、保持生成栏抑制状态的结论已由本次审查修正，以本 README 为准。

逐项核对 `rg -n 'reopen' src`：`PrecisionCutout` 的 quick/poster 回调设置具体 `precisionNavigation`，其他情形调用传入的 `onReopen`；两个传入点 `QuickElementsPanel` / `PosterRebuildPanel` 只恢复目标部件/图层。`studio/jobCenter` 透传 `target.reopen`，现有调用方没有提供打开助手或生成记录的回调。`enhanceBatchRuntime` 的无节点批次回调聚焦当前放大节点。`agentEngine` 两处打开助手的回调均属无节点全局助手任务；`Titlebar` 报错分析、`localAsrStore` 安装、`vectorPartsStore` 校验/安装分别回到报错或设置。未发现其他带 nodeId 的助手/生成记录开合回调，无需追加登记处改动。

### 添加坞只有图标

旧代码确实使用了画布卡片宽度，未发现重复扣除助手或小地图宽度。错误在空间判定合同：`fits()` 要求居中的完整添加坞与左下视图条必须在同一行；只要左缘碰撞就设置 `data-density=icons`，并用 CSS 隐藏全部名称、把按钮从 60px 缩为 32px。因此“画布比完整添加坞宽”仍会进图标档：旧代码实际还隐含要求左右对称预留整条左下控件的空间。

已在旧代码上复现：1600×900 打开助手时画布宽 1176px，足够放下约 1125px 的完整添加坞，旧代码仍降为 677px 图标坞。新规则红测有 5 个布局场景失败，见 `before.log`、`before/narrow-results.json`。与原图同为 3011×2000 物理像素的 150% 缩放检查中，CSS 视口为 2007×1333，画布宽 1583px（物理约 2375px）、完整坞宽 1125px；居中左缘 237px 会碰到右缘 377px 的左下条，应该让左下条上移。此缩放场景与图4的物理画布宽度接近；不据此断言原设备具体缩放值。

现在添加坞以 CSS 固定居中和原底距，始终保留 60px 按钮、图标与名称。只在真实水平冲突时，左下运行/撤销/重做/缩放条作为整体上移至添加坞上方，保留 8px 令牌间距，解除即回位。小地图按添加坞与左下条的最终位置避让；画布比完整添加坞还窄时仅添加坞自身横向滚动。上移先落在安全行再做 4px 短动效，避免穿过添加坞，遵守系统减少动态效果偏好。

布局通过 ResizeObserver 在绘制前按卡片实测，响应助手、生成记录、窗口大小及 split/overlay 切换；不重置密度再读尺寸，样式只在值变化时写入。未给 `.canvas-wrap` 增加 transform/filter/contain/container-type/z-index/isolation。Workspace、生成栏、系统监控与 RunChips 的既有边界规则保留。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/core/runner.ts` | 删除提示词工具错误的助手回调，仅一行；这是允许范围外的必要源头修复，未调整 runner 其他行为。 |
| `src/core/stores/uiStore.ts` | ux-c-fix1 恢复节点导航的 `genPanelSuppressed:false`；两个侧栏状态保留。该文件已回到 HEAD，无剩余 git diff。 |
| `src/modules/canvas/SmartCanvas.tsx` | ux-c-fix1 仅恢复 runNavigation effect 尾部的 `task.reopen?.()`；首轮添加坞布局接线完整保留，未动多选、连线或其他逻辑。 |
| `src/modules/canvas/useCanvasDockLayout.ts` | 新的独立布局 hook：实测完整尺寸、左下条和小地图避让。 |
| `src/modules/canvas/canvas.css` | 删除图标密度与压缩档；完整坞居中、滚动、左下条安全上移短动效。 |
| `scripts/test-workspace-state.mjs` | 实际提示词登记表达式与节点导航状态回归。 |
| `scripts/test-run-chips-runtime.mjs` | 真实运行条/toast、跨画布与侧栏状态矩阵；ux-c-fix1 调整生成栏复位断言，新增带 nodeId/editor 的精细蒙版目标图层回调恰好一次、且在选中/打开编辑器后执行的用例（助手开/关两种状态）。 |
| `scripts/test-p19-narrow.mjs` | 更新旧隐藏名称断言；真实小地图、逐帧碰撞、缩窄顺序、18种主题/窗口/助手矩阵、物理像素缩放截图。 |
| `AGENTS.md` | 仅更新 2026-11-13 布局条目。 |

## 验证命令与退出码

以下表格是首轮验证记录；ux-c-fix1 的同补丁独立复跑结果列在后文。

QA 端口使用 1740–1744。浏览器测试只使用隔离 localStorage/IndexedDB，外部服务边界受控，不接触用户项目数据。

| 命令 | 最终结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| `npx tsc --noEmit` | 无类型错误；只有 npm 既有 store-dir 环境提示 | 0 | `tsc-final.log` |
| `node node_modules/vite/bin/vite.js build --configLoader runner --config scripts/qa/p18-integ-build.config.mjs --outDir work/build-cache/ux-c/dist` | 生产构建成功；保留既有分块提示 | 0 | `build-final.log`、`production-bundle.json` |
| `node scripts/test-p18-w4-bundle.mjs` | 主包 1,891,592 字节，小于 2,000,000；产物字节与归属核对通过 | 0 | `bundle.log` |
| `node scripts/test-p19-narrow.mjs` | 20项通过，0失败，23张截图，逐帧工具条两两不相交 | 0 | `after.log`、`after/narrow-results.json` |
| `node scripts/test-run-chips-runtime.mjs` | 独立复核31项通过，5种导航状态、0页面异常 | 0 | `navigation-review.log`、`navigation-review/runtime-results.json` |
| `node scripts/test-workspace-state.mjs` | 独立复核9项通过 | 0 | `state-review.log`、`state-review/summary.json` |
| `node scripts/test-hotkeys.mjs` | 实际事件函数与快捷键路由通过 | 0 | `hotkeys.log` |
| `node scripts/test-run-task-coverage.mjs` | 2183异步入口、280长任务标记、41个beginTask、8类编辑器归属通过 | 0 | `coverage.log`、`coverage/` |
| `node scripts/test-svg-draw-ui.mjs` | 真实助手/画布SVG链路、三主题与窄窗口通过 | 0 | `svg-ui.log`、`svg-ui/summary.json` |
| `node scripts/test-agent-panel-layout.mjs` | 16项通过，0异常与外部请求 | 0 | `agent-layout.log`、`agent-layout/summary.json` |
| `node scripts/test-onboarding-errors.mjs` | 4项通过（子任务执行，已审查实际记录） | 0 | `navigation-onboarding/` |
| `git diff --check` | 通过 | 0 | 最终命令结果 |

首轮红测曾观察到 `{agent:true,reopens:1,suppressed:false}`；其中助手被错误打开是根因，但对合法回调及底部参数面板的旧断言已被审查退回并在 ux-c-fix1 修正。状态和源头登记红测也退出1。布局旧代码红测5项失败。首轮迭代期间两项测试设置失败已纠正：独立导航首跑缺 `MOMO_QA_NODE_MODULES`，补齐后复跑；150%截图首次被 Playwright 原 viewport 覆盖，改用 CDP 按设备像素截图后尺寸断言通过。本次未跑整套回归、真实模型/GPU或原生桌面验收，符合 worker 测试范围。

## 截图与兼容

`after/ux-c-{light,dark,black}-{wide,medium,narrow}-assistant-{open,closed}.png` 是18张要求矩阵：3011×2000、1600×1000、800×900。另有3张1014×551三主题截图、1张1600×900截图及 `after/ux-c-light-3011x2000-scale150.png`。已查看宽、中、窄和高DPI代表图；各场景自动验证所有入口名称可见、按钮60px、固定底距、居中、工具条/小地图两两不重叠。窗口从3011逐步缩至360后恢复，左下条先上移再出现横向滚动，恢复即回位。助手开关在完整坞放得下时不改变坞宽度，800px侧栏退回覆盖。

旧画布和旧节点无需迁移，没有变更数据格式；合法节点任务回调恢复，提示词工具在源头不再登记助手回调。单独挂载画布的测试宿主继续使用原铺满定位。窄窗口的侧栏仍按既有规则覆盖画布，不把覆盖视为卡片自身宽度缩小。

## ux-c-fix1 审查返修（2026-11-16）

本次仅修改两处生产恢复、两份相关测试及本 README。没有改动添加坞 hook/CSS、`test-p19-narrow`、`runner.ts`、`AGENTS.md` 或其他已有改动。新增证据在 `fix1/`，日志为 `fix1-*.log`；进程临时目录使用本工作区 `work/build-cache/ux-c/tmp`，浏览器测试内部指定的缓存同样全部位于本目录。

修复前两项必要红测分别退出 1：`fix1-state-red.log` 显示 `genPanelSuppressed` 仍为 true；恢复该字段后，`fix1-navigation-red.log` 显示精细蒙版回调未执行（reopens=0，目标为空）。迭代期间额外尝试观察 `precisionNavigation` 常驻值及直接等待蒙版弹窗，隔离宿主下请求被消费、弹窗等待超时；最终用例按本任务的回调合同验证真实运行条、真实节点导航与编辑器打开顺序，不把该瞬时请求值当常驻状态。

| 命令 | 结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| `npx tsc --noEmit` | 无类型错误，仅既有 npm store-dir 提示 | 0 | `fix1-tsc.log` |
| `node scripts/test-run-chips-runtime.mjs` | 32 项通过，5 种提示词节点导航状态、2 种合法节点回调状态、0 页面异常 | 0 | `fix1-navigation.log`、`fix1/navigation/runtime-results.json` |
| `node scripts/test-workspace-state.mjs` | 9 项通过，含实际提示词登记与三个侧栏状态下底部参数面板复位 | 0 | `fix1-state.log`、`fix1/state/summary.json` |
| `node scripts/test-p19-narrow.mjs` | 20 项通过，0 失败，23 张截图 | 0 | `fix1-narrow.log`、`fix1/narrow/narrow-results.json` |
| `node scripts/test-hotkeys.mjs` | 实际事件函数与快捷键路由通过 | 0 | `fix1-hotkeys.log` |
| `node scripts/test-run-task-coverage.mjs` | 2183 异步入口、280 长任务标记、41 个 beginTask、8 类编辑器映射通过 | 0 | `fix1-coverage.log`、`fix1/coverage/` |
| `node scripts/test-onboarding-errors.mjs` | 4 项通过 | 0 | `fix1-onboarding.log`、`fix1/onboarding/` |
| `node scripts/test-svg-draw-ui.mjs` | 真实 SVG 链路、三主题与窄窗口通过 | 0 | `fix1-svg-ui.log`、`fix1/svg-ui/summary.json` |
| `node scripts/test-agent-panel-layout.mjs` | 16 项通过，0 异常与外部请求 | 0 | `fix1-agent-layout.log`、`fix1/agent-layout/summary.json` |
| `node node_modules/vite/bin/vite.js build --configLoader runner --config scripts/qa/p18-integ-build.config.mjs --outDir work/build-cache/ux-c/fix1/dist` | 生产构建成功，保留既有分块提示 | 0 | `fix1-build.log`、`fix1/production-bundle.json` |
| `node scripts/test-p18-w4-bundle.mjs` | 主包 1,891,627 字节，小于 2,000,000，产物及归属核对通过 | 0 | `fix1-bundle.log` |
| `git diff --check` | 通过 | 0 | 最终独立命令输出 |

三主题与窄窗口新截图在 `fix1/narrow/`、`fix1/svg-ui/` 和 `fix1/agent-layout/`，未改变添加坞布局与样式。未执行整套回归、原生桌面及真实模型/GPU测试；无相关环境或费用调用。

上述最终检查全部退出 0，没有未解决的新失败；红测与测试设置迭代的退出 1 分开记录，不计作通过。

本次新建的 `fix1/dist` 与五个 `fix1-*-cache` 目录已完成绝对路径、无链接及无代码引用预检，清单在 `fix1-cleanup-plan.json`，共 111,015,818 字节。删除命令被自动审批审查以 `blocked by policy` 拒绝，未执行、未换工具重试，释放 0 字节；目录暂存。没有清理首轮缓存、共享依赖或用户数据。

## 清理

保留上述日志、JSON、README和截图。尝试在检查绝对路径和链接点后删除本轮 dist、Vite/Chromium/Node临时缓存，但自动审批审查拒绝执行，返回原因仅为 `blocked by policy`。未换工具或命令重试，清理未完成、释放0字节；预定清单见 `cleanup.json`。不修改共享 node_modules、既有构建缓存和用户软件进程。
