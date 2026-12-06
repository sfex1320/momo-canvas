# ux-i 智能排列交付记录

工作区：`G:/Project/momo-wt/ux-i`。未提交、未推送，未改 `SmartCanvas.tsx`，未启动用户软件、付费媒体服务或真实模型。仅使用 Codex 内置子代理辅助专项界面测试和只读审查。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/core/nodeArrange.ts` | 纯函数增加邻居矩形、邻域连线和显式换向输入；输出位置、实际方向、格数、间距与提示。按数据流→当前分布→最近邻居→原地空位→功能分栏判断；学习间距、顶边/左边/中线吸附、折格、整体避让；组及分镜限制保留 |
| `src/core/stores/boardStore.ts` | 仅排列入口及对应 import/类型：传入未选节点绝对矩形和连线；按操作加载计算模块，加载完成复核画布与选区，一次快照/撤销；返回说明，未移动时不加历史 |
| `src/modules/canvas/MultiSelectionToolbar.tsx` | 仅排列相关：工具条和快捷键共用换向与 toast；选区/画布变化重置；串行处理快速连续点击；网格按上次主轴格数转置 |
| `docs/使用说明/多选节点操作.md` | 判定优先级小表、阈值、间距、网格及再次点击换向说明 |
| `scripts/test-smart-arrange-core.mjs` | 新增 22 项纯逻辑夹具：方向、对齐、间距、顺序、锚点、碰撞、组/分镜、网格换向及文字回落 |
| `scripts/test-multi-select-core.mjs` | 保留原覆盖并新增加载期间失效验证；抽取真实 store 方法，加载边界使用真实纯模块；排列调用改为等待结果 |
| `scripts/test-smart-arrange-ui.mjs` | 新增真实 SmartCanvas/React Flow/Toasts 专项宿主，17 项检查，13 张截图；存储隔离、外网拒绝 |
| `scripts/test-multiselect-ui.mjs` | 既有宿主尊重 TEMP 和 MOMO_QA_CACHE，排列断言等待实际位置更新，固定原要求端口 1705 |

## 最终规则

- 邻域为选区外框四周各 576 个画布像素；所有未选节点仍参与碰撞，避免长行压住远处节点。祖先组、随选中组移动的后代不参与障碍与邻居统计。
- 有边默认横向数据流；邻域连线至少三分之二明显向下（纵向位移大于横向的 1.25 倍），才跟随纵向。组后代连线归并至移动的组；去重且损坏环有界。
- 无边时按中心跨度除以宽/高中位数归一化，长轴至少 0.75 个身位且达到另一轴 1.5 倍。模糊时比较最近一带（最近有效行列距离再加 96）内的邻居行列支持；再模糊则试算原地空位，最后功能分栏。
- 吸附阈值 6，与拖动一致；先试可吸且无碰撞的候选线，均受阻再沿对齐线整体移动。无吸附时保留原左上锚点，必要时向右/下寻找最近空位。
- 邻居间距中位数仅在 24–144 范围且 MAD 不超过 `max(8, 中位数/4)` 时使用；否则 48。有边下限 48。
- 无边 2–4 个单行/单列，第 5 个起折格；当前每行/列数量优先、其次邻居、缺省最多 4 个。功能回落中的长文字列也折格；数据流保留依赖层，避免折回后上游落到下游之后。
- 换向保存前次主轴格数，5/8 个节点实测 `2×4 → 4×2 → 精确恢复原位置`。功能回落成一列时按实际方向报告，避免再次点击没有变化。

## 验证命令与结果

本次进程的 `TEMP/TMP/TMPDIR` 均指定本工作区 `work/build-cache/ux-i/tmp`；Vite 缓存、证据、生产产物均在本任务目录。下表命令使用对应的 `MOMO_QA_EVIDENCE` 子目录。完整记录见 `verification.json`，结果/日志均已保留。

| 命令 | 结果 / 退出码 | 证据 |
| --- | --- | --- |
| `npx tsc --noEmit` | 通过 / 0 | `tsc.log` |
| `node scripts/test-smart-arrange-core.mjs` | 22/22 / 0 | `core.log`、`core/results.json` |
| `node scripts/test-multi-select-core.mjs` | 19/19 / 0 | `multi-core.log`、`multi-core/pure-results.json` |
| `MOMO_QA_PORT=2002 node scripts/test-smart-arrange-ui.mjs` | 17/17 / 0 | `ui-smart/run.log`、`ui-smart/results.json` |
| `MOMO_QA_PORT=1705 node scripts/test-multiselect-ui.mjs` | 20/20 / 0 | `ui-existing.log`、`ui-existing/results.json` |
| `MOMO_QA_PORT=2001 node scripts/test-group-toolbar-runtime.mjs` | 107 个断言 / 0 | `group-toolbar.log`、`group-toolbar/runtime-results.json` |
| `node scripts/test-p18-w4-bundle.mjs` | 通过 / 0 | `bundle-test.log` |
| 主包增量与计算模块按需断言 | 通过 / 0 | `bundle-budget.log` |
| `node scripts/test-run-task-coverage.mjs` | 通过 / 0；2202 异步入口、283 标记/账本、43 beginTask、8 重开映射 | `coverage.log` |
| `node scripts/test-hotkeys.mjs` | 通过 / 0 | `hotkeys.log` |
| `git diff --check` | 通过 / 0 | 无空白错误 |

生产构建使用 `vite.build`，`configFile: scripts/qa/p18-integ-build.config.mjs`、`configLoader: runner`、`cacheDir: work/build-cache/ux-i/bundle/vite`、`build.outDir: work/build-cache/ux-i/bundle/dist`，并设置 `MOMO_QA_BUNDLE_REPORT=work/build-cache/ux-i/bundle/production-bundle.json`。构建退出码 0，日志 `bundle-build.log`。包体检查使用同轮产物与报告；主包 **1,928,751 字节**，对比基线 **1,932,290** 减少 **3,539**，满足新增不超过 3,000 和总量小于 2,000,000。计算模块不在首屏静态依赖中。

没有新增长任务，无需改动长任务清单。编译输出保留既有大 chunk 提醒，npx 提示环境 `store-dir` 将来不再支持，均无错误退出。

## 截图

专项截图在 `ui-smart/`：

- 云白五类现场各前/后：`light-row-{before,after}.png`、`light-column-{before,after}.png`、`light-neighborRow-{before,after}.png`、`light-neighborColumn-{before,after}.png`、`light-verticalFlow-{before,after}.png`。
- 深空蓝、深邃黑带真实 toast：`dark-hint.png`、`black-hint.png`。
- 650 像素窄窗：`narrow-hint.png`。

`ui-smart/results.json` 保留场景 before/after 的实测矩形和网格三阶段坐标。实测提示词 290×138、生成节点 330×190；邻居间距 80，行顶边/列左边吸附正确，纵向数据流有真实可见连线。还验证冷加载时换画布/选区、冷/热快速双击、快捷键换向、选区重置、一次撤销、未选节点不动、不重叠及减少动态效果；页面异常与外网请求均为 0。主代理独立查看了邻居行、纵向流、黑主题和窄窗截图。

既有宿主三主题及窄窗截图另外保留在 `ui-existing/`（19 张）；组工具条三主题截图在 `group-toolbar/`（4 张）。

## 预期调整、审查和兼容

- 旧核心测试中「两个无边节点按功能左右摆」与新优先级冲突，现断言保留当前 `result → input` 左右顺序；仅方向模糊回落时仍验证功能分栏。其余原用例保留并通过。
- 动态加载边界是测试宿主中唯一替身，实际排列算法和 store 方法均来自生产源码。新增等待及冷加载失效测试，避免把异步计算误当同步完成。
- 中间红灯记录在 `core-red.log`、`core-edge-red.log`、`core-grid-red.log`、`core-text-red.log`，分别证明旧行为和网格/吸附/文字回落回归能够被测试捕获；最终无未解决失败。未发现需要带入交付的基线已有失败。
- 一次只读审查发现网格换向不改变位置，已修复并以纯逻辑及真实宿主复现通过；没有启动第二轮全面审查。
- 不新增节点持久化字段，不改边或 `@图N` 编号，不拆组；普通组成员返回相对父组坐标，旧图缺测量继续估算，历史损坏环有限处理。原有六种对齐、两种等距的计算、动画和减少动态效果保留。
- 按任务范围仅做浏览器真实宿主和离线验证；未启动原生桌面软件，未跑整套回归、GPU 或真实模型。没有剩余待定的本任务功能。

## 清理限制

自动审批拒绝了删除本轮 `bundle/dist`、Vite 缓存、`group-toolbar/cache` 及 `tmp` 的命令，返回 **blocked by policy**，未提供更具体原因。未换工具或命令绕过。以上构建缓存仍保留，本轮释放空间 0；日志、汇总 JSON、源指纹和截图完整保留。记录见 `cleanup.json`。
