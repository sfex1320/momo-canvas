# P15-U7 三种放大方式

本次仅在指定工作区由 Codex 本人实施，不派发、不提交、不推送。基线为 `f5802c704d5d6c1cb7aa64ed2df1eeebad8efe22`；已存在的 U3–U6 与复核修改不属于本次改动。未找到独立 CLAUDE.md 或 p15-common.md，通用约定以本次用户附文为准。

## 实施与验收计划

- [x] 测量八张原图的廉价主色误差与分块平均色差，固定有数据依据的预检/提醒常量；不改变 U6 四项门禁或结构化算法。
- [x] 以 PreviewImage 合同红灯起步，再接 SeedVR2 临时结果、阶段耗时、60 秒加载文案与缓存检查。
- [x] `EnhanceLocalData` 只加可选字段；`runEnhanceLocal` 按方式分支，空白只补跑本地一次，矢量拒绝正常结束且不入报错中心；PNG/SVG 同组收录。
- [x] 放大底栏新增方式，保留原控件次序，按方式显示有效高级参数、状态与说明；沿用摘要悬停详情。
- [x] 运行三个原有专项、新增引擎专项、八图 CPU 夹具、构建；保存三主题与窄窗口截图并逐张查看，记录实际退出码和限制。

## 固定约束

不改 Rust、全局设置或结构化矢量算法，不安装依赖、不启动 MOMO/真实 ComfyUI、不读取 AppData、不访问工作区外项目。QA 端口 1640；所有任务临时目录位于 `work/build-cache/p15-u7`。设计按任务给定的现有 PopSelect、gp-foot、主题令牌实施，不另建 Figma 设计。

## 实现与改动文件

| 文件 | 本轮改动 |
| --- | --- |
| `src/core/types.ts` | 仅 EnhanceLocalData 增加可选 engine、seedvrDitModel、vectorColorCount、blockedReason。 |
| `src/core/runner.ts` | 仅 runEnhanceLocal 与新增内部辅助函数：分流、一次空白回退、正常适用性拒绝、输出落盘、PNG/SVG 分组收录与完整报告。SeedVR2 支持 PNG/JPEG/TIFF 容器，矢量固定 PNG＋SVG。 |
| `src/core/enhanceSeedvr.ts` | 可用性按 host 复用 60 秒缓存；观察到的阶段计时；加载超过 60 秒提示，120 秒疑似预热仅用于结果。 |
| `src/core/enhanceSeedvrWorkflow.ts` | SaveImage 改 PreviewImage。已有 comfy.ts 的 viewUrl 原样保留 type=temp，无需修改服务层。 |
| `src/core/enhanceVector.ts` | 新增预检入口、常量、指标与颜色提醒；U6 四项门禁不变。 |
| `src/core/enhanceEstimate.ts` | 仅新增主色预检估计及独立 Worker 入口，原本地资源估算函数不改。将 Worker 单独打包，避免加载应用主入口的副作用。 |
| `src/modules/canvas/EditPanels.tsx` | 仅放大部分：方式、分方式高级参数、连接/启动状态、灰字提示。 |
| `src/modules/canvas/nodes/EnhanceLocalNode.tsx`、`canvas.css` | 方式标题、无结果时的适用性提示、摘要与悬停详情、限定放大区域的换行布局。 |
| `docs/使用说明/MOMO超清增强-使用说明.md` | 三种方式、准备环境、首次运行、回退、筛查、颜色提醒与报告。 |
| 三个原测试脚本 | SeedVR2 伪服务同步 PreviewImage/type=temp 和计时断言；矢量补预检/色偏合同；三脚本允许用环境变量指定本轮缓存与证据目录。 |
| 四个新测试脚本 | `test-enhance-engines.mjs`、`test-enhance-vector-precheck.mjs`、`test-enhance-vector-colors.mjs`、`test-enhance-worker.mjs`。 |

`.cargo/config.toml`、AGENTS.md、Rust、enhanceSeedvrPixels.ts 与 services/comfy.ts 的已有改动未触碰，不计入本轮。

## 快速预检选择与固定阈值

选择只做廉价主色阶段，不做缩图后的完整几何拟合：照片的大量曲线会把几何与结构优化再次变成耗时来源。长边 ≤384 的副本用精确面积平均缩小，透明 RGB 先按 Alpha 加权；原始像素仍完整进入后续结构化管线。浏览器使用独立 Worker，可立即取消；Node 后端调用同一估计函数。小于 128 长边的图不做早拒绝，直接完整回评。

预检固定自动色板，不随输出颜色数调整。拒绝条件为：**最小候选 Lab MSE >12，并且（量化 RGB MAE >12 或稳定像素占比 <50%）**。没有满足组合条件的继续完整回评。Lab MSE 12 位于四张合适平面图最大值 3.855 与照片最小值 17.140 之间；火星的 MAE 只有 6.279，单看 RGB 误差会漏掉，稳定像素占比 44.87% 可补足。总稿保持放行预检，再由完整门禁拒绝。

初步整数采样候选曾让跳伞达到 MAE 14.87；改成精确面积采样后实际只有 12.537。已据实际采样重新测量并固定上述阈值，没有按图片名称分支。初始探针保存在 precheck-probe.json；最终数值以 precheck-calibration.json 为准。这只是八图的保守筛查，不是通用照片分类器。

| 原图 | 预检尺寸 | RGB MAE | 最小 Lab MSE | 稳定像素占比 | CPU 秒 | 预检 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 画板1 | 384×384 | 3.846 | 0.0047 | 85.74% | 2.356 | 放行 |
| 画板2 | 384×384 | 4.325 | 0.0155 | 86.48% | 1.502 | 放行 |
| 画板3 | 384×384 | 4.379 | 0.0023 | 84.62% | 2.243 | 放行 |
| 秋日海报 | 220×384 | 11.771 | 3.8555 | 64.37% | 3.218 | 放行 |
| 总稿1024 | 384×192 | 10.295 | 58.6384 | 59.81% | 3.598 | 放行，完整回评拒绝 |
| 火星 | 384×384 | 6.279 | 20.1345 | 44.87% | 2.700 | 拒绝 |
| 地铁 | 384×384 | 15.072 | 38.1852 | 61.77% | 4.119 | 拒绝 |
| 跳伞 | 384×218 | 12.537 | 17.1397 | 65.71% | 2.608 | 拒绝 |

原有完整门禁仍为 MAE≤12、RMSE≤26、核心色差占比≤0.005、Alpha MAE≤4，一项超出即拒绝。

## 大面积颜色偏移提醒

按**原图尺寸**划分 32×32 像素块（边缘块按实际面积计），比较白衬色下每块 RGB 三通道平均值，三通道平均绝对差 **>8** 的块覆盖总图面积 **>10%** 才提醒。均差先在块内汇总后取绝对值，剔除高频边缘噪声；此指标只提醒，不参与四项门禁。阈值让线稿最高 1.85% 与秋日 41.55% 有明显间隔。

| 原图 | 块平均差>8 的面积 | 最大块平均差 | 提醒 |
| --- | ---: | ---: | --- |
| 画板1 | 0.284% | 10.037 | 否 |
| 画板2 | 1.847% | 9.910 | 否 |
| 画板3 | 1.421% | 10.810 | 否 |
| 秋日海报 | 41.548% | 27.305 | 是，仍放行 |
| 总稿1024 | 38.867% | 107.984 | 是，原门禁拒绝 |
| 火星 | 45.215% | 42.872 | 是，仅诊断 |
| 地铁 | 47.656% | 31.976 | 是，预检已拒绝 |
| 跳伞 | 35.882% | 37.553 | 是，预检已拒绝 |

完整记录见 color-calibration.json，带每份 SVG SHA-256 与来源。六份复用本轮完整夹具实际生成的 SVG；地铁另做完整诊断；火星完整管线仍触发既有 20MB 预算，指标取同一管线真实生成的未优化 SVG，**不是可交付结果**。这两个额外完整诊断只用于校准，不会在用户预检拒绝后执行。

## 截图与验证边界

`engines-{light,dark,black,narrow}.png` 为方式菜单；`seedvr-online-*`、`seedvr-offline-*`、`vector-blocked-*`、`vector-result-*` 覆盖三主题与 760×780 窄窗口。另有加载提示和窄窗口高级参数图。布局坐标见 layouts.json。矩阵中的部分文字/时间使用布局桩，实际运行测试另外保存真实组件＋伪服务结果；截图不是 GPU 推理质量或真实耗时证明。

SeedVR2 伪服务实际走 HTTP、上传、WebSocket、history、type=temp 下载、PNG 解码、空白检测与取消；仅本地模型、磁盘落盘和启动器为桩。JPEG 在浏览器真实编码；TIFF 只验证既有 Rust 命令参数，不宣称真实 TIFF 编码通过。矢量引擎测试使用实际本地结构化算法与离线栅格后端，完整拒绝/色偏用后端可控偏差复现。真实 CPU 八图另测，不依靠 UI 桩。

未做真实 GPU、真实 ComfyUI、原生桌面 GUI 或整套回归，未发付费模型请求。原 `--fixtures` 中总稿「应适用」断言是 U6 已知失败，按要求保持原断言，不为凑全绿放宽标准；该图仍被正确拒绝。

首次基线/红灯试跑沿用原脚本在本工作区 G 盘的 p15-u5/p15-u6 默认缓存与证据路径，曾重写 `docs/qa/p15/u5/summary.json` 与 `docs/qa/p15/u6/unit.json`；后续全部显式重定向到 u7，最终验收以本目录为准。未把这些运行摘要冒充原始留存证据。

## 最终命令与退出码

| 检查 | 退出码 | 实际结果 |
| --- | ---: | --- |
| node scripts/test-enhance-seedvr.mjs | 0 | 28/28；PreviewImage、type=temp、阶段计时与取消 |
| node scripts/test-enhance-vector.mjs | 0 | 16/16；同一最终矢量代码又在 --fixtures 中通过全部核心合同 |
| node scripts/test-enhance-visibility.mjs | 0 | 10/10；原本地界面与报告兼容 |
| node scripts/test-enhance-engines.mjs | 0 | 15/15；含回退、模型选择、JPEG 编码、TIFF 命令、60/120 秒、分组入库及三主题/窄窗口 |
| node scripts/test-enhance-vector.mjs --fixtures | 1 | 23/24（核心16/16＋夹具7/8）；仅 U6 已知总稿适用性断言失败，原断言保留 |
| node scripts/test-enhance-vector-precheck.mjs | 0 | 八图；三照片 2.700 / 4.119 / 2.608 秒拦下；四平面无误拦 |
| node scripts/test-enhance-vector-colors.mjs | 0 | 八图原尺寸分块色差；火星明确标为预算超限诊断 |
| node scripts/test-enhance-worker.mjs | 0 | 实际构建 Worker 3.237 秒拒绝跳伞；只读该 Worker JS，不加载应用入口 |
| npm run build -- --configLoader runner --outDir work/build-cache/p15-u7/dist | 0 | tsc＋Vite；保留既有大包、动态/静态导入等警告 |
| git diff --check（本轮文件） | 0 | 无空白错误 |

完整日志、命令记录和汇总见 summary.json 与 *-command.json。独立预检测量和最终夹具运行均在其他构建/测试结束后单进程执行。颜色诊断复用的六份 SVG 已逐一核对 SHA-256，与最终夹具输出一致。

实现前 PreviewImage 合同失败见 seedvr-red.log（退出 1）。最初预检候选未拦住跳伞的记录在 precheck-probe.json 与后续精确采样记录中；已经按实测固定最终组合阈值。三主题与窄窗口五类状态已逐图检查，控件、状态、启动按钮、摘要无裁切。

复现时设置 TEMP/TMP/TMPDIR 到本工作区 work/build-cache/p15-u7，MOMO_QA_PORT=1640。跑三个旧脚本时另设 MOMO_QA_CACHE 为该目录下的专项子目录、MOMO_QA_EVIDENCE 为 docs/qa/p15/u7 下同名子目录。构建不安装依赖；夹具和 Node 栅格后端均用工作区已有文件。

## 缓存清理状态

自动审批拒绝了本轮 work/build-cache/p15-u7 的递归清理命令，返回原因仅为 blocked by policy。命令未执行，释放空间 0B；已停止清理，没有通过其他工具、命令或权限模式绕过。构建与测试缓存保留于本工作区 G 盘，详见 cleanup.json。复现 Worker 测试时须先运行构建；颜色标定优先复用 --fixtures 生成的本轮 SVG。
