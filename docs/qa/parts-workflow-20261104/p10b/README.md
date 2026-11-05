# P10b 拆件蒙版方式

已完成。主仓 `G:/Project/momo智能画布`，分支 `codex/poster-tools`，基线 HEAD `13ae4fb`；保留进入任务前的未提交改动。未委派，未提交或推送，未启动、重启或强杀原生 MOMO，未发真实模型请求，未改 Rust/Python、依赖或全局配置。

## 行为与审查

- `item.mask` 缺省为自动轮廓；不进入 `QuickElementConfig` 或重绘指纹。实际应用参数存入 `result.mask`，原始重绘始终保留。
- 自动方式沿用原 `cleanPartPixels` 与总稿轮廓保护，已透明件直接跳过；形状方式允许处理已透明件，始终从 `rawSrc` 重做并收录 `${attempt}:${id}:mask`；不抠底直接恢复 `rawSrc`。全部处理结果重新检查 Alpha，并保留原 `inputFingerprint`。
- 纯函数 `shapeMaskPixels` 采用 Alpha 外框、短边百分比内缩、矩形/圆角矩形/椭圆/居中正圆；原 Alpha 乘覆盖率，羽化向内过渡，0px 羽化仍有 1px 抗锯齿。椭圆边带求欧氏距离，内部 RGBA 不变。
- 逐件、批量侧窗提供六个手绘图标选项及 NumberInput 参数。参数与提示快捷按钮只修改设置；点击应用后才处理。虚线预览只更新 SVG 几何，深邃黑主题增加主题色轮廓阴影。
- 行角标以实际结果为准：不抠底显示「整图」，形状显示名称；P9a 放行规则不变。批量结果汇总自动、不抠底、形状和跳过已透明的数量。
- `inspectResult` 共用一次结果像素读取；近色占比与透明状态合并进原 Alpha 扫描。具名阈值为各通道背景差 ≤24，或欧氏边缘色距离 ≤24 的像素占比 ≥50%；任何非满不透明像素都阻止满屏提示。提示不切换模式、不自动应用。
- 未改文字/矢量失效规则。结果来源变化继续由现有 `baseSrc`、节点 `src`、组装指纹守卫管理；自动/整图/形状的放置继续使用 `alphaBounds`。两处 PNG 素材包的 `素材信息.json` 均记录蒙版。
- 指纹内层缓存改为 `WeakMap<QuickElementItem,string>`。同一 job 的 1000 次临时 item 回归及实现弱引用断言通过。

## 验证

30 个独立命令最终全部退出 0；逐条命令、环境、耗时与日志见 [verification.json](verification.json) 及 `regressions-*.json`。构建及测试临时目录为 `work/build-cache/qa/p10b/tmp`，依赖/产物/浏览器缓存均复用 G 盘目录。

| 检查 | 结果 |
| --- | --- |
| `test-parts-mask.mjs` | 8 组；72 组参数像素检查及 4 组 2K 面积检查 |
| `test-parts-mask-runtime.mjs` | 8 组；逐件/批量、提示不应用、指纹、④放行、PSD 像素框、ZIP 元数据 |
| `test-quick-elements*` | 规则与真实执行器全部通过 |
| 拆件 assemble/detect/clean/export/cross-origin | 全部通过；原 auto 实图回归 35 项 |
| 拆件 text-color/text-sheet/text-vector/svg-text/recognition | 纯函数与运行时全部通过 |
| 拆件 fingerprint/perf/popover/p9a | 全部通过；含临时 item 缓存和 P10a 性能 |
| Photoshop TIFF、planar step、node feedback、canvas hotkeys | 全部通过 |
| 历史套件补充：真实总稿变体、planar-ui、poster PSD/overlay | 全部通过 |
| `tsc --noEmit`、`npm run build`、差异格式检查 | 全部通过 |

历史 p5b/p6b/p6c 的 `*-suite` 是重复调度入口，本轮展开为组成检查，复用同一补丁下的类型/构建/运行时结果；补充检查也逐项执行，不覆盖旧证据目录。环境无 pnpm，构建改用现有 npm 执行同一个 package.json build 脚本。planar-ui 首轮冷模块加载超过其 10 秒导航时限，清理时出现 route disposed；预热同一隔离 Vite 后原脚本及断言全部通过，未更改测试时限或生产代码。首次日志分别保留在 `logs/build-initial-tool.log`、`logs/planar-ui-cold-start.log`。

面积误差按 Alpha 面积与几何面积比较：无羽化/默认羽化的全部几何组合，以及 2K 图上的上限羽化/内缩/圆角，最大误差 **1.296%**，低于 1.5%。小图的 8px 内侧羽化按设计缩减面积，其测量值也完整记录；形外 Alpha、保守内区每像素 RGBA、抗锯齿、原 Alpha 相乘与输入不变均独立检查。见 [mask-pixels.json](mask-pixels.json)。

P10a 同场景 120 帧拖动：中位 **0.1ms**，最大 **0.7ms**，GC 后堆增量 **82540 B**，持久化 job **17944 B**，面板额外提交 **0**。全部阈值及过期/恢复集成断言通过，见 [perf-after.json](perf-after.json)。性能脚本只在 G 盘副本改写证据输出目录，测试逻辑不变。

## 真实夹具校准

总稿：`work/build-cache/parts-fixtures/real-sheet-gongfu-sunburst.png`，uniform 背景由生产 `detectSheetParts` 取得。下表包含 8 张真实重绘及 T6 的原始/近底色压平变体；透明原件均不提示，压平后均提示，未修改阈值来迎合个案。逐件边缘色、透明状态、背景匹配、近色占比和判定共 18 条记录见 [mask-pixels.json](mask-pixels.json)。

| 真实产物 | 原件近边缘色占比 | 压平近边缘色占比 | 原件/压平提示 |
| --- | ---: | ---: | --- |
| redraw-p01.png | 0.32% | 53.06% | 否 / 是 |
| redraw-p02.png | 29.45% | 33.56% | 否 / 是 |
| redraw-p02v2.png | 4.41% | 8.19% | 否 / 是 |
| redraw-p03v2.png | 1.87% | 22.38% | 否 / 是 |
| redraw-p04.png | 44.79% | 46.27% | 否 / 是 |
| redraw-p08.png | 3.24% | 32.83% | 否 / 是 |
| redraw-p09.png | 0.49% | 37.00% | 否 / 是 |
| redraw-p10.png | 63.53% | 65.56% | 否 / 是 |
| T6/notext-p02.png | 3.94% | 10.03% | 否 / 是 |

T6 的 `notext-p02.png` 实际仍有透明像素，因此原件不提示；其近底色压平变体命中背景色条件。另有 24/25 色差、恰好 50%/低于 50%、单个 Alpha=254 像素等阈值边界检查。

## 修改文件

- 核心：`src/core/types.ts`、新增 `partsMask.ts`、`quickElementRules.ts`、`quickElements.ts`、`partsAssembly.ts`。
- 界面：`src/modules/canvas/QuickElementsPanel.tsx`、`parts/PartItemPopover.tsx`、`parts/PartsBatchPopover.tsx`、新增 `parts/PartMaskControls.tsx`、`quickElements.css`、`src/ui/icons.tsx`（仅新增六图标）。
- 测试：新增 `scripts/test-parts-mask.mjs`、`scripts/test-parts-mask-runtime.mjs`；`test-parts-fingerprint.mjs` 补弱引用回归及证据目录环境覆盖；`test-quick-elements-runtime.mjs`、`test-parts-popover-runtime.mjs` 仅同步按钮/汇总选择器。
- `AGENTS.md` 只在顶部新增 P10b 一行；本证据目录保存 README、日志、结果、基线及差异。

完整文件摘要见 [changed-files.json](changed-files.json)，相对进入任务时状态的差异见 [changes.diff](changes.diff)。白名单外没有新增跟踪文件改动，原有未提交文件仍保留。

## 截图与边界

只保留三张 1280px 代表图：[云白](mask-light-1280.png)、[深空蓝](mask-dark-1280.png)、[深邃黑](mask-black-1280.png)。其余截图、ZIP、夹具与缓存位于 `work/build-cache/qa/p10b/`。

本轮验证是纯 Node、headless Chromium、PSD 编码回读及既有 TIFF/PDF/SVG 导出协议回归；没有原生 GUI 或 Photoshop 人工回开，不将协议与像素检查称为真实模型质量验收。
