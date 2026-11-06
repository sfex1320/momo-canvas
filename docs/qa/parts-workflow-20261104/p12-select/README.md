# P12-T1 拆件统一选择

基线：`0e45d1d`，工作区 `G:/Project/momo-wt/p12-select`。本轮由 Codex 本人实施，无委派、真实模型请求、原生应用启动、AppData 写入、提交或推送。

## 实现与操作规则

面板仅有一个有序 `selectionIds`，末项为主选中；批量勾选仍使用原有 `item.selected`。合并、删除、画面高亮、列表高亮和计数都消费同一个集合。④图层面板未改。

| 操作 | ②画面 / ③原图只读预览 | 右侧列表 |
| --- | --- | --- |
| 单击 | 独选；空白清空 | 独选并设范围锚点 |
| Shift 单击 | 加入 / 移出 | 锚点到当前连续范围 |
| Ctrl / Cmd 单击 | 加入 / 移出 | 加入 / 移出 |
| Alt 单击 | 按面积循环重叠框 | 原有单击 |
| 空白拖动 | 相交框选 | 不变 |
| Shift 拖动 | 任意起点追加橡皮筋框选 | 不变 |
| 拖动已选框 | ②全部未锁定件同位移；③只读 | 不变 |
| 方向键 / Shift 方向键 | ②全部未锁定件移动 1 / 10 源像素；③只读 | 同左 |
| Ctrl / Cmd+A、Esc | 全选、清空 | 同左 |
| Delete、Ctrl / Cmd+E | 删除选择（5秒撤销）、合并选择 | 同左 |

主选中显示四角手柄，其他选择使用相同高亮。整组位移按共同边界限幅保持相对位置，锁定件不动并显示灰色提示。含锁定件合并使用内联提示。输入控件、弹窗保持自己的键盘操作，焦点在面板外时不接管选择快捷键。

`PosterPlanOverlay.selection` 是可选能力；未传此属性的海报精修、文字定位及④组装仍进入原手势路径。指纹输入与就绪逻辑未改，批量框移动松手一次写回。

## 测试与证据

- `red.log`：修改前真实面板复现先 A 后 Shift B，实际合并集合仅 B，断言失败。
- `selection-runtime.json` / `selection.log`：本轮 14 项选择交互、性能与三主题截图结果。
- `tsc.log`、`build.log`、`build-results.json` 与 `regressions.json`：类型、构建和全部指定回归的退出码；逐项结果 JSON 与日志在本目录。

最终结论：本轮选择专项 14/14、全部 8 组指定回归、tsc 和生产构建均退出 0，无遗留失败。补强后的性能采样覆盖 Ctrl 切换、单框/双框往返移动、相交框选及 Shift 追加，并断言 36 次真实移动写回；478 个交互帧的主线程工作量 P95 6.10 ms、最大 12.30 ms，低于 16 ms 门槛。三主题截图各 1 张，已人工检查主/次选择、锁标和列表同步。

## 旧断言更新理由

仅更新两份旧脚本中依赖旧选择语义的步骤；其他检查保持原断言：

1. `test-parts-popover-runtime.mjs` 的预览/清单互通检查：先普通点击选中标题，再 Shift 点画面装饰；列表的加入/移出改用 Ctrl。列表 Shift 已改为连续范围，不能再作为切换选择使用。批量勾选不改变选择的断言保留。
2. 同脚本的合并检查：原断言“合并后专用合并集合为空”改为“统一集合有 1 件，且主选中为合并结果”。仍检查两件描述、名称、数量和原批量勾选状态。
3. 同脚本的 Esc 检查：用普通点击＋Ctrl 构造两件选择，打开其中已选件的设置；第一下 Esc 关闭设置并保留两件，第二下清空统一选择并保留面板。
4. 同脚本的三主题合并截图准备：改用普通点击＋Ctrl 建立同样两件选择，截图数量与几何断言不变。
5. `test-parts-panel-perf-runtime.mjs` 的 Shift 场景：先点击第 1 行固定范围锚点，再 Shift 依次点击第 2～10 行，仍严格检查恰有 10 件。Esc 会清空整个统一选择，随后显式重选第 1 行，以沿用进度渲染检查原来的活动行前提；秒级进度、渲染次数和内存阈值不变。

续跑发现的实质回归：P9a 最后一个海报提示检查在选择为空时因拆件全局 Esc 捕获而失败。捕获现在只在确有选择时提前处理，空选择继续交给共享提示；未修改海报组件或旧断言。修复后 P9a 18 项通过。

`baseline/` 保留上轮诊断日志；其中多项在装载/下载或旧选择前提处中断，不能作为完整基线验收。本轮以指定测试实际退出 0 为准，不把历史中断记为通过。

## 最终验收结果

| 命令 / 原脚本 | 退出码 | 结果 |
| --- | --- | --- |
| `node node_modules/typescript/bin/tsc --noEmit` | 0 | 无类型错误 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p12-select/dist` | 0 | 生产构建成功；保留现有打包体积/动态导入警告 |
| `test-parts-selection-runtime.mjs` | 0 | 14 项，478 帧；P95 6.10 ms |
| `test-parts-popover-runtime.mjs` | 0 | 27 项 |
| `test-parts-p9a-runtime.mjs` | 0 | 18 项 |
| `test-parts-box-lock-runtime.mjs` | 0 | 6 项 |
| `test-parts-panel-perf-runtime.mjs` | 0 | 单行勾选、进度隔离、交互目标全部为 true |
| `test-quick-elements-runtime.mjs` | 0 | 主测试 67 项；其调用的文字/矢量 49、TIF 9、识图 27 项均通过 |
| `test-poster-overlay-runtime.mjs` | 0 | 8 项；海报仍走原单选/拖动/比例约束路径 |
| `test-poster-p9e-runtime.mjs` | 0 | 24 项 |
| `test-parts-recognition-runtime.mjs` | 0 | 27 项 |
| `git diff --check` | 0 | 无补丁空白错误；已编辑文件保持工作区 CRLF |

P12 性能口径为同一显示帧中输入事件、React 提交和强制布局所用的主线程时间之和，排除等待 vsync；不代表原生桌面显示帧率。旧 panel-perf 的“生成期间切换原图/结果”场景 P95 为 29.5 ms，该场景不在原有 interactionP95 门槛内，保留完整数据，不外推所有场景均低于 16 ms。P12 的真实拖动/框选专项满足本任务门槛。

## 复现方式与落点

在此工作区的 PowerShell 中执行（依赖只读复用，不安装）：

```powershell
$env:TEMP = Join-Path $PWD 'work/build-cache/p12-select'
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:NODE_COMPILE_CACHE = Join-Path $env:TEMP 'node-compile-cache'
$env:NPM_CONFIG_CACHE = Join-Path $env:TEMP 'npm-cache'
$env:MOMO_QA_NODE_MODULES = 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PYTHON = 'C:/Users/96311/AppData/Roaming/site.jinpengi.momo/poster/runtime/Scripts/python.exe'
node node_modules/typescript/bin/tsc --noEmit
npm.cmd run build -- --configLoader runner --outDir work/build-cache/p12-select/dist
node scripts/test-parts-selection-runtime.mjs
node scripts/test-parts-selection-regressions.mjs
```

回归驱动在本工作区的 G 盘缓存中生成旧脚本的临时执行副本，仅适配证据/缓存落点、QA 1431 端口和隔离 Vite 配置；除上节说明的选择语义前提外，原有断言不变。Vite 限定 optimizeDeps 入口并忽略 work/docs/src-tauri，不全局注入 MOMO_QA_URL。子脚本原有二进制/组件宿主仍使用其本地随机端口。原始回归截图留在缓存，交付证据目录仅保留 P12 三张。

本轮补完仅修正空选择时的 Esc 捕获，并加强性能测试；保留上轮核心实现与现有证据。新增基线脚本属于上轮诊断工具，本轮未执行源码切换；不以其历史失败替代最终验收。核心指纹、就绪判定、quickElements.ts、quickElementRules.ts、partsAssembly.ts、AssemblyLayers.tsx 均未改。全程使用隔离 Chromium/本地桩，没有启动、关闭或重启 MOMO，没有真实模型请求，也未操作原生 GUI 或 Photoshop。

## 改动文件

- 选择与交互：QuickElementsPanel.tsx、PosterPlanOverlay.tsx。
- 展示与提示：parts/PartsPreview.tsx、parts/PartRow.tsx、parts/PartsStepToolbar.tsx、quickElements.css。
- 新测试/驱动：scripts/test-parts-selection-runtime.mjs、test-parts-selection-regressions.mjs、test-parts-selection-baseline.mjs；调整两份旧测试：test-parts-popover-runtime.mjs、test-parts-panel-perf-runtime.mjs。
- 本证据目录：README、日志、结果 JSON、三主题截图及最终源码摘要。完整路径和 SHA256 见 verification.json。
