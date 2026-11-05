# P9a 拆件面板交互修复

指定的 13 条回归命令最终均退出 0；新增 `test-parts-p9a-runtime.mjs` 18 项通过，额外组装纯函数 13 项通过。全部在隔离浏览器和本地响应桩中执行，无真实模型请求。没有启动、强杀或重启 MOMO，没有改 Rust、安装依赖、提交或推送。

完整命令前后对照见 [commands.md](commands.md)，退出码、真实通过数与日志路径见 [command-comparison.json](command-comparison.json)。子套件通过数已计入对应父命令，不把重复执行累计成额外覆盖。主仓有既有未提交改动，审查使用本轮开始时保存的文件副本，不使用 HEAD 冒充本轮基线。

**改动文件**

| 文件 | 本轮改动 |
|---|---|
| `src/core/quickElementRules.ts` | 共用就绪、未完成重试判断；旧输入指纹不变 |
| `src/core/quickElements.ts` | 空重试提示，发布/PNG包过滤就绪件，超清连接复用就绪规则 |
| `src/core/partsAssembly.ts` | 仅就绪过滤：预览、准备、原生文字准备、指纹、组装有效性与各出口共用选择集 |
| `src/core/modelMeta.ts` | 只新增 `normalizeImageSize`；原 `normalizeGptImageSize` 算法未修改 |
| `src/core/planarSheet.ts` | 所选倍数进入尺寸与报价身份；记忆比例/档位/倍数，兼容 Banana 档位 |
| `src/core/stores/uiStore.ts` | 导出的 `pushError` 包装透传现有静默选项 |
| `src/modules/canvas/QuickElementsPanel.tsx` | 放行、四态与角标、进度恢复、流程工具栏、勾选、删除、撤销、提示及快捷键 |
| `src/modules/canvas/parts/AssembleStep.tsx` | 顶部跳过清单，可跳回③定位 |
| `src/modules/canvas/parts/ExportStep.tsx` | 矢量状态清单与实际就绪导出集一致 |
| `src/modules/canvas/parts/PartItemPopover.tsx` | 检查、接受低像素均为可选标记 |
| `src/modules/canvas/parts/PartsBatchPopover.tsx` | 接入识图模型 |
| `src/modules/canvas/parts/PlanarStep.tsx` | 比例格、档位、倍数、手改/等比锁、顶部提示 |
| `src/modules/canvas/quickElements.css` | 令牌样式、紧凑工具栏/行、跳过清单、尺寸格 |
| `src/modules/canvas/PosterRebuildPanel.tsx` | 仅 ErrorNotice 的位置、语气及静默记录，不改海报流程 |
| `src/ui/ErrorNotice.tsx`、`src/ui/errorNotice.css` | 可选自动消失、悬停暂停、×、Esc 与面板提示条 |
| `AGENTS.md` | 顶部新增一行 2026-11-05 P9a |

测试文件改动：`test-quick-elements.mjs`、`test-image-size.mjs`、`test-quick-elements-runtime.mjs`、`test-parts-popover-runtime.mjs`、`test-planar-step-runtime.mjs`、`test-parts-assemble.mjs`、`test-photoshop-tiff-runtime.mjs`；新增 `test-parts-p9a-runtime.mjs`、`qa/parts-p9a.html`、`qa/parts-p9a.tsx`、`qa/run-parts-p9a.mjs`、`qa/report-parts-p9a.mjs`。文件 SHA256 清单见 [review/changed-files.json](review/changed-files.json)，相对本轮基线的实际差异见 [review/source.patch](review/source.patch)。其他源码文件未由本轮修改。

**就绪与出口**

| 规则 | 原行为 | 新行为 |
|---|---|---|
| 单件就绪 | 当前指纹＋透明底＋reviewed＋达标或接受降档 | 结果存在＋当前指纹＋Alpha 非 empty |
| ③→④ | 所有勾选件全部就绪 | 勾选件至少一件就绪 |
| 不透明/只有半透明、低像素 | 阻断 | 保留真实元数据，显示「无透明底」「低于目标像素」 |
| reviewed / allowLowerResolution | 参与放行 | 仅为用户可选记录 |
| 未就绪件 | 可能阻断其他件 | ④明确列出并跳过；点击回③选中，缺结果时显示原图范围 |

已核查的调用方：

- `QuickElementsPanel` 的步骤导航、继续组装、底栏计数、发布及下载入口。
- `quoteQuickElements` 的失败重试选择；没有目标时明确提示「没有需要重试的件」。
- `publishQuickElements`、`downloadQuickElements` 仅处理就绪目标；`connectQuickElementEnhance` 使用同一有效结果条件。
- `preparePartsAssembly`、`partsPreviewLayers`、`assembleParts` 原有像素放置路径继续过滤就绪件；补齐 `partsAssemblyFingerprint`、`partsAssemblyCurrent` 与原生文字准备的一致性。
- `partsExportData`、`exportParts` 共用就绪选择集，覆盖 PSD、Photoshop 分层 TIF、印刷 RGB/CMYK TIF、ZIP、SVG、PDF；格式实现未改。
- `AssembleStep`、`ExportStep`、`PartTextControls` 及 `partsText.task` 通过共用规则继承新放行条件。文字处理自身的校对/字体等约束保留。

任务成功、失败或停止后恢复「已选 N · 就绪 M」。本次重绘只报告本次目标的失败；成功组装或单件重绘不会重弹跳过件、未参与件的旧失败。

**提示接口**

```ts
type ErrorNoticeProps = {
  message: string;
  onClose: () => void;
  className?: string;
  loading?: boolean;
  autoHideMs?: number;
  tone?: 'info' | 'error';
};
```

显式 `tone="info"` 默认 3000ms，`tone="error"` 默认 6000ms；`autoHideMs` 可覆盖，0 禁止自动消失。悬停扣除已经过的时间并暂停，移开后续计。新调用显示 ×；不传两个新属性的旧调用继续保持原布局、「关闭」按钮与常驻行为。拆件、①和海报精修使用面板顶部居中的占位提示条，操作区不被覆盖，不抢焦点。Esc 先收起提示。校验用 info；运行失败用 error 并 `pushError(source, message, {silent:true})` 写报错中心。静默包装的默认行为不变。

`job.planError` 按 job.id 和最近错误值记忆，关闭重开不会重复提示同值；新值再次提示。

**工具栏、勾选与删除**

工具栏位于②整行可用宽度：①框选〔本地免费主按钮＋PopSelect 的 AI 识别选项〕→②调整〔添加、合并(N)、删除〕→③命名〔AI命名与描述〕→末尾清空。下拉选项带图标，识图模型在批量设置。已有框时明确说明要先清空。三主题×1280/1440 的 7 个按钮全部同排，实测顶部 y=167；更窄窗口在完整分组间自然换行，无横向滚动。

清单支持全选/反选/取消和 N/M 计数。指针捕获期间，以起点切换后的值涂过各行；键盘空格独立切换。行点击、Shift 合并选择与批量勾选互不混用。

行悬停/焦点内显示删除。Delete/Backspace 只在面板焦点内、非输入类元素中生效，优先删除 Shift 选择，否则当前件。清空先显示同 `qe-confirm` 骨架的确认条。两种删除均保留 5000ms 撤销，恢复顺序、原结果、历史与选择，预览框同步；恢复时保留未删除件的当前值。添加按现有「部件 N」最大 N+1，只在 detection 缺省时设置 manual。

**尺寸计算**

比例格外层为 `gp-scope`，使用 `gp-grid/gp-cell/gp-seg` 与 ArIcon；第一格跟随原图，随后为 GPT_RATIOS / BANANA_ASPECTS / familyPresets 推导的比例。分辨率段使用 1K/2K/4K（Banana 使用 BANANA_SIZES），并显示该比例的尺寸。倍数为 8/16/32/64，低于家族最小值禁用并给出原因。

选择比例 r、档位面积 A 后，初始宽高为 `sqrt(A*r)`、`sqrt(A/r)`，再经过 `normalizeImageSize`。1K=1024²、2K=2048²、4K=3840×2160；原生 Banana 4K 使用 4096² 后按家族长边约束缩小。OpenAI Banana 沿用原适配器的 gptSize 档位换算，再应用所选倍数。

GPT 强制至少16倍数（纯函数传8也按16），比例 1:3–3:1、长边≤3840、总像素≤8,294,400、短边≥256；32/64仍满足全部硬约束。默认/8/16 的 GPT 新接口结果与原 P7 函数在 1500 组旧输入上逐字一致。其余家族使用原有长边上限：Banana/Seedream/通用4096，FLUX/可图2048，Qwen1664。FLUX 最小16，其余通用最小8；OpenAI Banana 受其兼容通道约束至少16。

手动宽高保留 NumberInput 与等比锁，失焦按所选倍数对齐。`multiple/resolution/ratio/aspect` 随最新总稿元数据恢复，旧稿缺字段时仍按原宽高估档。修改任何尺寸选择使报价失效。原生 Gemini 通道仍只发送模型支持的比例/档位，实际回包由原链路记录；本轮不声称真实模型输出已验证。

**截图与证据**

[截图索引](screenshots.md)列出清单角标、②工具栏、①尺寸格、提示条、④跳过清单共30张（三主题×1280/1440）。[截图浏览页](screenshots.html)可逐张打开原图。最终截图与几何数据在 [runtime-final-complete/results.json](runtime-final-complete/results.json)，该套件18项通过；额外组装纯函数见 [assembly-unit/results.json](assembly-unit/results.json)。

基线与中途失败原样保留：

- `before/05` 在改动前已有 1 个尺寸夹具失败：期望384×256，但 P8 已按有前景总稿的紧框比例得到528×256。改为均匀总稿以单独验证合法化，384×256断言保留；P8 紧框比例测试未放宽。
- `after/03` 的 TIFF 隔离测试因 ExportStep 新增规则导入而缺少桌面依赖桩。只给其空部件夹具补充该边界桩，所有 TIFF 路径、清理和取消断言保留；真实就绪过滤由单测和 P9a 运行时验证。
- `after/11` 与源码 HMR 并发执行时读取到暂时未挂载的画布；稳定源码复跑 `after-r2/11` 原断言163项全部通过。
- `red-runtime.log`、`red-quick-elements.log`、`red-image-size.log` 记录初始问题；`red-skipped-failure.log`、`red-unrelated-failure.log` 记录旧失败误报。连续反向拖选曾暴露旧点击计时清理冲突，已在生产代码去除该计时路径，并加入双向拖选和空格切换断言。

最终审查停止条件已满足：需求覆盖、必要回归通过、无未解决的实质问题。证据仅覆盖本地逻辑、隔离真实组件、协议响应桩、导出和前端构建；没有新增真实模型、原生桌面或 Photoshop GUI 验收。
