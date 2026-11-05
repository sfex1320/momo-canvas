# P11-W3 图层组工具条与成员标题

工作区 `G:/Project/momo-wt/p11-w3`，分支 `codex/p11-w3`，基线 `780fb665d930e01db1b7dcdfb5a5c68e120117e5`。没有提交、推送、依赖安装、宿主启动/重启、收费生成或 AppData 写入。

## 前后差异

| 项目 | 原实现 | 本次实现 |
| --- | --- | --- |
| 组工具条 | 左对齐、独立实线边框、无模糊、仅淡入 | 复用 `mnode-toolbar`，组框上方居中，38px 容器，blur(14px) saturate(1.3)、inset 描边和主题阴影，同一滑入动效 |
| 操作按钮 | 26px 图标按钮、11.5px 文字、样式各自定义 | 图标按钮 28×28 圆形，文字使用 `nt-btn`，28px/12.5px/600；保留 `gn-action` 供既有交互定位 |
| 倍率/排布下拉 | 表单输入框外观，长说明成为菜单表头 | 共用透明 28px 工具条胶囊，触发器和选项均有图标；说明通过新增可选 `triggerTitle` 放在实际按钮上 |
| 操作分区 | 无分隔 | 组特有操作和存模板/删除之间使用 `nt-sep` |
| 组标题/命名 | 标题无固定行高，模板名称输入 24px | 标题行 28px；命名输入复用 `input nt-prompt`，28px 胶囊，增加无障碍名称 |
| 图层组成员标题 | 普通图片标题常显，叠在组内 | 默认隐藏，只显示当前悬停或选中的成员标题；标题位于图片内侧顶部胶囊，与上方工具条分离 |
| 普通组/分镜组 | 原有标题行为 | 普通组标题保持常显；`storyTile` 的 `no-head` 仍完全隐藏标题；普通组和分镜组共用更新后的工具条 |

成员关系在 NodeShell 通过父节点 `layerGroup` 的布尔选择器读取，不订阅整个节点数组，不因父组选择而集体显标题。无需修改 ImageNode 或拆件组装数据。

## 检查结果

| 命令 | 结果 | 证据 |
| --- | --- | --- |
| `node scripts/test-group-toolbar-runtime.mjs` | 退出 0，101 项断言，三主题计算样式对照、按钮/下拉 28px、居中、说明、倍率写回、标题显隐、分镜兼容、普通组恢复、命名 Escape、旧 PopSelect 表头兼容 | `runtime-results.json`、`runtime.log` |
| `node_modules/.bin/tsc.cmd --noEmit` | 退出 0 | `tsc.log`、`build-results.json` |
| `npm run build -- --configLoader runner --outDir work/build-cache/p11-w3/dist` | 退出 0；存在 Vite 大包体等构建提示，未作为失败 | `build.log`、`build-results.json` |
| `node scripts/qa/group-interactions.mjs after --verify` | 退出 0，46 项检查，先由 Chromium 预热页面 | `group-interactions-checks.json`、`group-interactions.log` |
| `node scripts/qa/canvas-hotkeys.mjs` | 退出 0，206 项检查，无页面异常 | `canvas-hotkeys-results.json`、`canvas-hotkeys.log` |
| `node scripts/test-node-feedback-ui.mjs` | 退出 0，36 项检查 | `node-feedback-ui-result.json`、`node-feedback.log` |
| `scripts/test-canvas-drag-perf-runtime.mjs` | 退出 0，渲染订阅、剪刀计算、P95 和页面异常检查均通过；上游换图、增连线、跨行排序集成检查通过 | `canvas-drag-results.json`、`canvas-drag.log` |
| `node scripts/test-board-selectors.mjs` | 退出 0，32 项检查 | `board-selectors.log` |
| `git diff --check` | 退出 0 | 最终工作区检查 |

`summary.json` 保存最终源码 SHA256、检查计数和四个性能场景的实测 P95。`regression-results.json` 保存回归命令参数、退出码和耗时。

测试先在原实现上运行，`runtime-red.log` 记录「组工具条复用标准容器」断言按预期失败，页面无异常。最终测试全部退出 0，没有需要豁免的既有失败。第一次性能采样与构建同时进行，单场景 P95 为 17.6ms；构建结束后单独复测，四场景 P95 均低于 16ms。首次原始结果保存在 `work/build-cache/p11-w3/canvas-drag-initial.json`，本目录保留最后单独采样的完整结果。

## 三主题截图

本目录仅保留以下三张截图。左侧为图层组和三个测试图片成员，右侧为实际 NodeShell 样式对照；使用离线 SVG 几何图案，不代表模型或真实客户素材验收。

- [浅色](group-toolbar-light.png)：组被选中，成员均未悬停，标题全部隐藏。
- [深色](group-toolbar-dark.png)：组被选中，悬停「星顶三角主题牌」，仅该成员的内侧标题和工具条出现，二者不相交。
- [黑色](group-toolbar-black.png)：恢复未悬停状态，核验中性色令牌、描边和阴影。

## 复现

在本 worktree 的 PowerShell 中执行，既有 `node_modules` junction 保持只读：

```powershell
$env:TEMP='G:/Project/momo-wt/p11-w3/work/build-cache/p11-w3'
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
node scripts/test-group-toolbar-runtime.mjs
node scripts/test-group-toolbar-regressions.mjs
& ./node_modules/.bin/tsc.cmd --noEmit
npm run build -- --configLoader runner --outDir work/build-cache/p11-w3/dist
```

两个新增脚本只使用端口 1433；每阶段关闭自己的浏览器和服务器再启动下一项。Vite `server.watch.ignored` 显式包含 `**/work/**`、`**/docs/**`、`**/src-tauri/**`，缓存位于本工作区 G 盘。没有全局注入 `MOMO_QA_URL`。

回归入口保持旧断言不变，通过既有环境参数将截图/夹具输出放到 `work/build-cache/p11-w3/`。旧拖动脚本写死证据目录，因此在该缓存目录生成只替换输出路径的脚本副本再运行；未修改旧脚本或生产性能代码。所有浏览器场景使用隔离浏览器存储；节点反馈脚本沿用自己的隔离服务桩。

## 改动文件

- `src/modules/canvas/nodes/GroupNode.tsx`
- `src/modules/canvas/canvas.css`（仅组工具条、组标题、成员标题与命名输入相关规则）
- `src/modules/canvas/NodeShell.tsx`（仅父组标题条件及类名）
- `src/ui/PopSelect.tsx`（新增可选触发器悬停提示，原 `title` 行为不变）
- `scripts/test-group-toolbar-runtime.mjs`
- `scripts/test-group-toolbar-regressions.mjs`
- `docs/qa/group-toolbar-20261105/`

未修改 Rust/Python、项目指令、依赖或其他工作区。验收范围是隔离 Chromium 中的真实组件与构建，未进行原生 MOMO GUI 操作。
