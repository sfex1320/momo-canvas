# P9f 真实复测修正记录

白名单内的生产修正已落地。指定的 22 条命令中，最终 20 条退出 0；`test-poster-mask-pipeline.mjs` 受本会话 Python 访问限制阻塞，`test-node-feedback-ui.mjs` 仍被白名单外既有的初始化取消缺陷拦截，不能标记整轮验收通过。未委派、未提交或推送、未发真实模型请求、未启动或重启 MOMO，未修改 Rust/Python worker、账户或模型配置。

完整的逐命令改前/改后退出码与通过数在 [commands.md](commands.md)，机器记录及首轮改后结果在 [command-comparison.json](command-comparison.json)，所有命令日志位于 [logs](logs/)。通过数按脚本的检查项或检查组记录，运行时包含它显式运行的子回归；编译与构建没有断言计数。不能把日志里的“通过：”行数当作包含子回归的完整数量。

1. 同行合并：`src/core/partsTextSheet.ts:19` 放宽到 `gap >= -0.35 × max(字高)`，高度比 0.75、中线/基线 0.3 和最大间隙 1.2 的阈值保留。T6 的 Happy 轴对齐框高 54px、Year 39px，直接比较仍会误拒绝；横排字高改用四边形短边约 50px，消除倾斜包围盒的增高。合并后仍取并集框。真实六行现在得到 `2027` 和 `Happy Year Of The Sheep`，英文仅一个 PosterText，并集 `[165,267,485,55]`、字号 49.5。上下近邻、过深重叠及原高度/基线/方向/间隙反例全部保留。

2. 低置信度：`partsTextSheet.ts:45` 在合并前过滤 `<0.6`，`null` 与恰好 0.6 保留；`partsText.ts:78`、`:134` 分别保存总稿/结果来源的原 OCR 行至 `textConversion.ignored`。总稿行换回总稿像素坐标。`types.ts:578` 只新增该可选字段。`partsText.ts:148` 的恢复不重复 OCR，重新本地取色、使用独立 ID、追加未校对且未确认字体的文字，保留已有人工校对，清除旧候选与渲染缓存。`PartTextControls.tsx:17` 共用于 P9c/P4 的计数和恢复按钮。真实 0.554 的“2”加两条正常行得到 2＋1，恢复后 3 条；两种来源运行时均验证。旧稿无 ignored 继续工作。

3. 旋转：`partsTextSheet.ts:65` 的 ±90° 拉丁行按 sx 缩放字号、行高、字距与基线，位置仍逐轴映射。旧“旋转仍按 y 轴”断言按本轮明确要求改为 45.2，并覆盖正负 90°、58.76 行高、4.52 字距、40.68 基线。横排/中文竖排旧断言保留。

4. 原文剔除：`partsPrompt.ts:6` 新增 `； ; ， , 、` 和全角空格分隔；剔除后仅剩空白或标点时返回空串，继续使用调用处原有“独立底板或装饰”回退。真实全角分号案例的请求不含“共赴新程”“再启新篇”“Happy”，保留“竖幅”。只作用于发送文本；既有指纹函数、源字段和旧指纹逐字节兼容断言未改。

5. 去字蒙版：`poster/originalSplit.ts:6` 导出 `textRepairPadding(text)=max(2,round(0.12×min(框宽,框高)))`，输入为当前蒙版空间的框。`partsText.ts:164` 将映射后的文字与同空间邻字传入；`originalSplit.ts:33` 的补底与原字裁切共用同一张外扩蒙版。邻字按其原多边形外扩 2px 扣除；先二值化目标，再扣邻字的任一覆盖像素，包含小数坐标的抗锯齿边缘。空/超过 90% 的错误规则保留。6 组回归覆盖 4px 发光、10px 近邻、小数边缘保护、逐像素还原及原确认/报错守卫。真实 LaMa worker 本轮无法启动，不能将合成像素验证称为本机 LaMa 视觉验收。

6. 接缝：`poster/modelRepair.ts:40` 导出 `harmonizeRepairPatch`，返回候选副本、平均 ΔRGB 与校正幅度诊断。边界带使用截断的精确欧氏距离，`r=max(3,round(0.006×长边))`；粗网格长边不超过 256，每格逐通道取中值。固定边界格，SOR 松弛因子 1.85、最多 400 轮、变化阈值 0.025，无采样图像边缘按零通量处理，校正钳制 ±64。双线性上采样后只改两图 Alpha 均大于 0 的 RGB，Alpha 不动。`f=max(2,round(0.004×长边))` 范围内按 smoothstep 向原图过渡，第一圈内侧像素沿用原图 RGB。只接入显式 `operation='repair'` 的非替换路径；replace/regenerate 与旧缺省 operation 路径保留。`mergeRepairPixels` 函数未改。尺寸提示与“已按边界色调校正（平均 ΔRGB …）”追加并存。

| 离线检查 | 改前 | 改后 | 结果 |
|---|---:|---:|---|
| 平滑偏移＋噪声，内外各 3px 环带均差 | 12.5641 | 0.0649 | ≤3 |
| 错位深色带，相邻边界像素绝对跳变 | 20.4327 | 0.1823 | 未恶化，场幅度≤62.335 |
| T6 source＋缩放 raw＋mask，同上 3px 环带指标 | 5.5299 | 0.2415 | 降低 95.63%，要求≥60% |
| Chromium 4096²，50%面积蒙版 | — | 1024.9ms | <1500ms |
| 蒙版外变更字节 / Alpha 变更 | — | 0 / 0 | 通过 |

实图在 Node 的现有 `@napi-rs/canvas` 运行时按 1667×1102 缩放 raw 后验证；性能在 Headless Chromium 151 测量，r=25、f=16。T6 的 r=10、f=7。完整数值与环带像素数见 [seam-results.json](seam-results.json)。结构错位例的全局环带均差另为 0.0578→0.8863：正负局部跳变会相互抵消，因此该反例按逐对绝对跳变衡量局部接缝，原始环带数据仍保留；真实夹具和渐变例始终使用指定环带指标。色调与边缘过渡改善不等于消除模型原始结构漂移，裁图仍可见部分纹理/轮廓差异。

7. 旧界面检查逐项映射如下，原有其余断言保留。

| 旧断言/定位 | 新断言/定位 |
|---|---|
| `.dialog-error` 出现且位于视口中心 | `.poster-dialog .panel-notice[data-tone="error"]` 出现、在面板内且为 absolute 浮层，文字正确 |
| 同一运行错误反馈 | 同时检查写入报错中心、6 秒自动消失后日志仍保留 |
| `.dialog-error .error-feedback-close` 手动关闭 | 精确“关闭提示”按钮关闭，草稿保留且提示移除 |
| 快捷键三轮使用 `[aria-label="关闭元素拆解"]` | 源码真实 `[aria-label="关闭拆件重绘"]`，三轮仍检查让位、关闭、删除与撤销；203/206→206/206 |

节点提示脚本实际已通过上述新提示检查，但继续到旧的“换原图取消旧准备请求”失败：`PosterRebuildPanel.tsx:113` 的初始化 effect 清理是空函数。其改前哈希与最终主仓哈希一致，不是本轮改动。该文件明确不在本轮白名单，未修改；已提出 [一行清理补丁](preparation-fix-proposal.patch) 并请求扩展范围。仅在内存构建中应用提议补丁可通过 36 项，见 [提议补丁专用结果](preparation-proposal-only-results.json)，这不是主仓通过证据。主仓脚本实际退出 1、通过前 10 项，见 [实际失败记录](node-feedback-actual-failure.json)。

手动海报首轮改后出现 7 项失败，根因是 Vite HMR 使动态导入和面板读取两份不同的 comfyStore。探针同时记录 `comfyStore.ts?t=...` 与无时间戳 URL，测试 store 为 ok、界面仍为未检测，见 [探针](manual-hmr-store-probe.json)。`scripts/qa/poster-flow.tsx` 现在暴露组件实际使用的 store，`poster-manual-flow.mjs` 使用它建立同一个在线桩；138 条断言均未放宽，最终 138/138，初次失败日志保留。

检索补充回归的原始清单在 [regression-discovery.txt](regression-discovery.txt)。`run-task-coverage.json` 为数据清单，不是可执行脚本。其余全部运行：

| 补充命令 | 退出码 | 实际结果 |
|---|---:|---|
| `node scripts/test-poster-pipeline.mjs` | 0→0 | 改前/改后均 1 组通过 |
| `node scripts/qa/poster-complete-deliver.mjs --export-only` | 0 | 5 套旧素材 PSD/PDF 结构导出通过；只导出，无模型调用 |
| `node scripts/qa/poster-products-repair.mjs check` | 0 | 0/21，旧保存请求与当前生产提示词不符，不能计为通过 |
| `node scripts/qa/poster-repair-roundtrip.mjs` | 0 | 0/20，本会话指定 Python 无法启动，不能计为通过 |

额外以改前 modelRepair 快照和改后实现捕获 21 件 replace 请求，逐字全部相同，均与旧记录不符，见 [请求哈希对照](legacy-product-request-comparison.json)。没有改写旧请求使其假通过。历史数据复制到 G 盘缓存再运行；两个历史脚本仅增加可选输出目录环境变量，默认行为不变，原 `.codex` 数据与旧证据不写回。完整内部失败见 [extra-results.json](extra-results.json)。

Python 报错为 `No Python at .../uv/python/cpython-3.11.15-windows-x86_64-none/python.exe`，该基础解释器路径在本会话不可访问；保留用户指定的 `MOMO_QA_PYTHON`，未更换解释器、调整权限或修改 venv。mask-pipeline 改前/改后均退出 1、0 项通过。其余环境变量与 G 盘缓存位置在 command-comparison.json 中记录。

改动清单共 18 个项目文件（7 个生产文件、10 个测试/夹具文件、AGENTS.md 顶部一行），另新增本目录证据，详见 [文件清单](files.md)、[source-manifest.json](source-manifest.json) 与仅相对改前快照的 [task-only.diff](task-only.diff)。范围外已跟踪源码/测试哈希变化为 0。构建和临时文件在 G 盘 `work/build-cache/`；大批截图、PSD/PDF 与执行用 bundle 均留在 `work/build-cache/qa/p9f/`，不放 docs。

关键图在 [images](images/)：

- `real-comparison.jpg`：原图 / 旧合回 / 新合回；另有 before/after 独立裁图。
- `synthetic-before/after.png`、`structure-before/after.png`：合成偏移与结构错位。
- `glow-original/cleared/reconstructed.png`：发光覆盖与还原；`neighbor-original/upper-layer/reconstructed.png`：邻字保护与还原。
- `ignored-sheet-light/dark/black.png`：三主题忽略计数与恢复按钮；`restored-sheet-light.png`：恢复后的低置信度未确认文字。
- `panel-notice-light/dark/black.png`：主仓实际面板浮动错误提示。

本轮没有 Photoshop 原生回开、MOMO 原生桌面验收或新模型出图；只报告离线像素、真实 React 隔离组件、现有文件导出、类型与前端构建结果。
