# P18-W11 分区放大与模型角标

工作区：`G:/Project/momo-wt/p18-w11`；基线：`9410a9e`。没有提交或推送，没有修改 Rust、启动 MOMO、访问用户 AppData 或发送真实付费请求。全部构建、缓存与临时文件位于本工作区 G 盘。

## 实现

- 新增 `hybrid`：原尺寸局部少色拟合残差、方差、逐颜色通道梯度与方向一致性分区，形态学清理后在平面区内羽化。连续区采用同一次本地放大结果，平面区用现有主色/拟合/回渲管线。
- 平面蒙版内回评，然后对合成缩回原尺寸的全图回评。MAE≤12、RMSE≤26、腐蚀后大色差核心≤0.5%、Alpha MAE≤4 原样沿用。额外检查接缝新增色差均值≤8、峰值≤48。平面不足 5% 或回评失败直接采用已经完成的本地结果，不再推理；本地回退结果保留原生产质量门禁。
- 分区和合成像素计算在独立 Worker。主线程提供 Worker 入口，正式产物的 Worker 可独立运行，不引用应用入口。取消时终止像素 Worker，几何管线沿用已有取消机制。
- 节点显示占比、采用/回退说明、耗时与两级指标；「分区详情」浮层显示黑白蒙版及可滚动报告。蒙版高度限制为 112px，避免竖长海报撑破浮层。浏览器中该方式灰显、运行按钮禁用并提示桌面版。
- `ENHANCE_ENGINES` 位于 `src/core/types.ts`，作为方式清单的唯一来源，含 value、label、desc、icon 和 desktopOnly，供批量入口复用。旧节点仍缺省为 local。
- 模型结果角标显示「模型重绘」/「模型重绘 + 本地」，隐藏本地段分数。悬停明确说明该分数只评估相对模型输出的本地段；结果方式独立记录，不随待运行参数切换误改角标。

## 文件清单

| 文件 | 改动 |
| --- | --- |
| `src/core/enhanceHybrid.ts`（新） | 分区、合成、蒙版与接缝指标、回评/回退、Worker 像素任务 |
| `src/core/enhanceVector.ts` | 仅末尾新增复用导出，原有函数内容保持不变 |
| `src/core/runner.ts` | hybrid 分支、一次本地结果复用、格式转换、结果元数据、模型评分说明 |
| `src/core/types.ts` | hybrid 类型、统一方式清单、结果字段 |
| `src/core/enhanceEstimate.ts` | 分区额外内存与时间预估 |
| `src/modules/canvas/EditPanels.tsx` | 方式入口、高级颜色、状态与浏览器禁用 |
| `src/modules/canvas/nodes/EnhanceLocalNode.tsx` | 蒙版浮层、报告与模型角标 |
| `docs/使用说明/MOMO超清增强-使用说明.md` | 五种方式、使用步骤、回退与评分含义 |
| `scripts/p18-hybrid-real.mjs`（新） | 给定原图与真实本地 PNG 的实图复核工具 |
| `scripts/test-enhance-hybrid.mjs`（新） | 12 项纯函数/离线管线测试 |
| `scripts/test-enhance-hybrid-runtime.mjs`（新） | 10 项真实节点/面板/runner 离线桩测试及截图 |
| `scripts/test-enhance-hybrid-worker.mjs`（新） | 5 项正式 Worker 产物的真实浏览器执行测试 |

## 验证

各项命令、耗时、退出码在同名子目录的 `command-result.json`，实际输出在 `command.log`；最终汇总见 `summary.json`。没有执行整套业务回归。

| 检查 | 最终退出码 | 范围 |
| --- | --- | --- |
| `test-enhance-hybrid.mjs` | 0 | 12 项；色块/渐变/照片噪声拼贴、等亮度色相渐变、Alpha、蒙版回评、接缝、两路合成、退回、取消、竖长图取整 |
| `test-enhance-hybrid-runtime.mjs` | 0 | 10 项；一次本地调用、JPEG/TIFF、DPI、退回门禁、清理旧状态、取消、角标、灰显、布局与截图 |
| `test-enhance-hybrid-worker.mjs` | 0 | 5 项；正式构建 Worker 的分区、合成、回评、接缝与取消；无监听 |
| `test-enhance-engines.mjs` | 0 | 本地、SeedVR2 与矢量真实组件/runner；ComfyUI 为 HTTP 桩 |
| `test-enhance-visibility.mjs` | 0 | 旧本地路线、门禁与参数/报告可见性 |
| `test-enhance-vector.mjs` | 0 | 既有离线矢量行为 |
| `test-enhance-vector-precheck.mjs` | 0 | 既有预检与回评 |
| `test-enhance-model.mjs` | 0 | 既有付费方式；绘画与原生 IPC 均为桩 |
| `test-enhance-seedvr.mjs` | 0 | SeedVR2 协议、像素与取消；无真实 ComfyUI/显卡 |
| `tsc --noEmit` | 0 | 独立类型检查；正式 build 另含 tsc |
| `npm run build -- --configLoader runner --outDir work/build-cache/p18-w11/dist` | 0 | 正式构建，含独立分区 Worker |
| `run-p13-integ.mjs --bundle-check` | 0 | 静态链接检查，不执行业务断言；不能代替整套回归 |
| `p18-hybrid-real.mjs` CLI 冒烟、`--help` | 0 | 合成图与最近邻替代本地结果，验证参数、PNG、原尺寸蒙版和报告；不是实图质量验收 |
| `git diff --check` | 0 | 原有文件保留 CRLF，无空白错误 |

端口仅使用 1730–1739。engines/visibility 的 `--no-listen` 初轮卡在页面传输且未执行断言，已用 1731/1732 的本地 HTTP 重跑通过；旧结果归档为 `before-*`。打包预检最初因默认 12 并发需要 12 个端口而在调度前退出 1，随后保持 full 档并设 `MOMO_QA_JOBS=10`，适配授权的 10 个端口；不修改驱动或降低断言。

## 前后实测

以下全部为离线合成图，像素放大以最近邻代替，不代表 Rust 实图效果。

| 项目 | 修正前 | 修正后 |
| --- | --- | --- |
| 模型结果角标 | `保真 100` | `模型重绘 + 本地`，无分数，带范围说明 |
| 等亮度反向色彩渐变 | 被误判为平面 | 按 RGB 各通道梯度判为连续区 |
| 拼贴接缝新增色差峰值 | 72.929 | 1.399；门槛保持 48 |
| 拼贴接缝新增色差均值 | 1.275 | 0.020；门槛保持 8 |
| 拼贴全图回评 | MAE 0.393 / RMSE 5.490 / 核心 0% | MAE 0.362 / RMSE 5.450 / 核心 0% |
| 拼贴分区与采用 | 平面 33%，因接缝退回 | 平面 32% / 连续 68%，采用合成；连续区内部逐字节保留像素分支 |
| 17×101 → 22×128 合法尺寸 | 比例判断误拒绝 | 按目标长边分别取整，通过 |
| 窄窗口竖长蒙版 | 高约 845px | 高度≤112px，报告独立滚动 |

拼贴输入、最近邻结果、合成图、蒙版与指标见 [unit](unit/)；CLI 输出见 [cli](cli/)。

## 截图

- 方式下拉：[云白](runtime/hybrid-engines-light.png)、[深空蓝](runtime/hybrid-engines-dark.png)、[深邃黑](runtime/hybrid-engines-black.png)、[窄窗口](runtime/hybrid-engines-narrow.png)。
- 分区摘要与详情：[云白](runtime/hybrid-result-light.png)、[深空蓝](runtime/hybrid-result-dark.png)、[深邃黑](runtime/hybrid-result-black.png)、[窄窗口](runtime/hybrid-result-narrow.png)、[竖长蒙版](runtime/hybrid-tall-mask-narrow.png)。
- 模型角标：[云白](runtime/model-badge-light.png)、[深空蓝](runtime/model-badge-dark.png)、[深邃黑](runtime/model-badge-black.png)、[窄窗口](runtime/model-badge-narrow.png)。
- [浏览器灰显与桌面版提示](runtime/hybrid-browser-disabled.png)。截图来自真实组件和离线桩，不是模型生成效果证明。

## 主仓补验

需要 Claude 在主仓用 `sr_bench` 的真实本地放大 PNG，对毕业海报、秋日海报、启航分别执行并看图：

```text
node scripts/p18-hybrid-real.mjs --source 原图路径 --local 真实本地放大结果.png --out docs/qa/p18/w11/real/样本名
```

输入、输出必须在当前项目内。可用 `--color-count 8|16|24|32`，不传为自动。工具不执行 Rust，不伪造本地结果，也不重试或调用收费服务；报告记录两个输入的 SHA-256 和路径，需结合 `sr_bench` 日志核验来源。

输出：`output.png`、原尺寸 `mask.png`、`mask-preview.png`、`report.json`、`report.txt`。正常回退也是一次成功的工具执行（退出 0），必须查看 `usedLocal`、回退原因及回评指标，不能把退出码当成分区采用或画质通过。

未执行：三张真实 Rust 放大图质量验收、真实 GPU/ComfyUI/OCR、原生桌面体验、整套业务回归。没有声称这些已通过。

## 缓存清理

本轮临时缓存与测试构建目录已清理，释放 35.0 MiB；共享 node_modules 条目数 27 → 27。保留 `work/build-cache/p18-w11/dist`，因为正式 Worker 验收脚本直接读取它；夹具、源码和共享依赖没有清理。详见 `cleanup.json`。
