# T4 基础描摹、高保真描摹与旧智能矢量质量评估（2026-11-02）

本轮在主仓后台执行，没有委派、提交、推送、创建分支/worktree，未启动或重启 MOMO。真实引擎为随程序 VTracer、受约束 worker，以及基于原 Inkvec 六项补丁追加本轮修复的本地 CPU 引擎。没有收费生成、模型下载或服务商切换。

**模式结论：基础描摹由可调的智能矢量取代；高保真描摹保留；旧智能矢量保留并在 T5 迁入矢量重建。** 本轮不调整入口列表，不重写历史候选。所有产品候选仍按原规则为 `NEEDS_REVIEW / FAIL`，不把执行成功改成质量 PASS。

[逐图前后 SVG、独立 PNG、差异图、四倍局部和全部指标](matrix.md) · [旧智能矢量三档对照](legacy-smart-comparison.md) · [机器统计](summary.json) · [源图与哈希](source-manifest.json) · [最终引擎与 SHA256](after-runtime.json)

[实际改动文件清单与范围说明](changed-files.md)（含22项源码/脚本/资源指纹，不把其他会话的既有改动认领为本轮工作）。

默认高保真 τ2 的三张画板黑区白点为 **608/84/273 → 0/0/0**；15 图合计 **965 → 0**。τ1 合计 **903 → 0**。duck 2880/192 的原 T2 确证内部 Alpha 丢失为 **695/4 → 0/0**，所有30组最终高保真候选均通过原门。独立 Skia 又验证30组均无实色内部透明针孔、无源3×3连续黑区白点；14项真实细线/孔洞/白图案/色块/弱Alpha回归通过。基本/智能默认仍有7个黑区白点，未以重命名或改指标掩盖其限制。

另有 [T3五个真实降级产物对照](t3-comparison.md)：原尺寸 duck 的 **695个补方块路径已移除**，总 path 数 **1617 → 936**，命令近似锚点 **169016 → 135518**；192 副本总 path 数 **26 → 21**。T3原目录未覆写，T4所有降级均直接来自原生连通轮廓。

![修前修后缩略对比：原图、基础前后、高保真默认档前后](contact-sheet.png)

## 复现与根因

1. **Alpha 不是一个阈值就能代替的背景。** 原 Inkvec 虽接收 `--native-alpha`，感知色盘仍把很弱的墨色当 clear（上游 `native.rs` 的 `CLEAR_INK_ALPHA=0.02`），CLI `pipeline.rs::face_transparency` 又把 Alpha `<0.05` 的面视作透明。本轮原始直连复现：duck-2880 有 **695** 个、duck-192 有 **4** 个原图 3×3 同 RGBA、Alpha>0 的内部像素在 SVG/resvg 中变全透明；画板 1 的透明内部门本来通过，其主要缺陷是白色而非透明碎片。证据为 `before/results.json` 和 [低 Alpha 实色回归修前失败](alpha-red.log)：6240 != 0。
2. **仅修透明判定仍不够。** 第一版原生低 Alpha 标签使合成夹具通过，但原尺寸 duck 仍丢 315 个确证内部像素，见 [after-alpha-native.log](after-alpha-native.log)。这些低对比边界经过亚像素优化和 MDL 拟合后收缩或被简化，1/255 Alpha 的覆盖再舍入到零。最终保留的是**整片确证弱实色连通面的原始共边轮廓**：锁定原测量接点，共线点合并，避免对此类面用感知误差省略边界。正常实色曲线仍走原拟合器。
3. **黑区白点还有另一条根因。** 默认 `--min-area 0` 保留了没有原色支持的小亮色分区；残差雕刻、混合像素归属之后，部分原图连续黑区仍被分给白/亮灰墨色。它们最终是真实的白色三角路径或错误孔形，不是低分辨率截图。小分区按原像素支持重归属后，τ1 的画板 1/2/3 黑区白点从 601/63/239 大幅减少；剩余点的原像素定位见 [中间残点](intermediate-after/remaining-defects.json)。进一步在**建平面图之前**保护原图 3×3 完全不透明连续黑区的墨色归属，画板 1/3 实际恢复 149/88 个错误亮色标签；同图默认 τ2 独立重渲染残点归零，见 [单独消融结果](dark-core-experiments/metrics.json)。此保护明确跳过半透明像素，且只从原有暗色盘选最近原色，不增加黑色设计元素。
4. **基础描摹的限制来自原管线。** `vector_rebuild.rs` 固定 `poster/color/stacked/balanced`，旧 `runVectorize` 没有上游分析图时的默认最终配置也是这一套。修前和首轮修后的两组 15 张样图，基础与智能默认的 SVG 各自 **15/15 逐字节相同**。大图 VTracer balanced 有工作像素上限，duck 2880 实际追踪至 1334 再用 viewBox 恢复画幅；彩色 VTracer 对非零 Alpha 像素主要按 RGB/色键处理，不能把它当原生连续 Alpha 引擎。细线样图约 0.52 的 Alpha IoU，以及弱 Alpha 样图被实化，是路径/透明表示的限制。
5. **不是预览 PNG 分辨率导致的白点。** Rust 预览是原尺寸 resvg；当前 `VectorRebuildPanel.tsx:486` 直接生成审计后 SVG Blob，旧 `VectorizeNode.tsx:17`、`:42` 也直接显示 SVG并绕过位图缩略。独立 `@napi-rs/canvas`/Skia 对 SVG 原尺寸和四倍局部重渲染同样出现缺口。四倍局部使用嵌套 SVG 保留原 viewBox/坐标变换，未把低分辨率 PNG 放大冒充矢量验证。

实际补丁和对应上游上下文在 [inkvec-native-alpha-planes.patch](../../../tools/vector/worker/patches/inkvec-native-alpha-planes.patch)。补丁生成与安装入口见后文。没有改默认 tau、没有开启一刀切去小孔、没有默认换 cutout，没有关闭所有渐变。消融记录中，调小 tau、增加 underlap、禁用吸收/残差雕刻/同色合并都没有稳定消除错误；直接提高 min-area 会删真小结构，未作为最终策略。各阶段失败、拒绝的方案均保留日志和产物，不算最终通过。

## 改动与行为

- `src-tauri/src/vector_rebuild.rs`：**删除 `recover_quick_alpha`、调用、旧测试及补方块 issue 文案**。降级直接返回原生 Inkvec 的真实路径，并继续经过原 T2 Alpha 门。没有根据重渲染缺失坐标追加任何 1×1 方块。T3/T3b 的同引擎透明保色、仅几何门禁降级、取消/资源错误不换引擎、实际引擎标注和不伪造共边文档均保留。新增真实三管线矩阵及测试输出目录/样图过滤开关，避免覆盖 T3 证据。
- `tools/vector/worker/patches/inkvec-native-alpha-planes.patch`：弱实色原 RGBA 连通分区、clear 只判真正零 Alpha、整片弱轮廓保留、小分区原色支持检查、完全不透明黑区归属保护。它修改锁定上游的 trace/pipeline 层，输出仍是 path、rect、circle 等可编辑几何；无 image/base64 位图嵌入。
- 构建/安装脚本：复用原锁定提交和既有六项补丁、原 G 盘 target，生成第七项补丁的源码清单和二进制 SHA。安装前独立重读全部源码、工件和补丁 SHA；保留原来源带接口能力字段。源代码缓存与暂存目录均在 `work/build-cache/`，没有直接改官方源码、Cargo.lock、许可证或全局设置。
- `scripts/test-vector-rebuild-core.mjs`：新增两种历史模式规范化回归，逐项核对历史 SVG、预览资源引用、选择、版本和背景偏好。`draft.ts` 的原兼容读取继续使用，没有因建议取消入口而提前迁移或丢弃数据。
- 生成脚本、独立渲染/消融/报告脚本及本目录证据。**范围外唯一必要产物是** `src-tauri/resources/vector/inkvec.exe`、`runtime.json`、`patch-provenance.json` 和其清单引用的第七项 patch：这是使运行时实际使用修复、且通过原 SHA 门禁所必需的引擎交付。资源按项目既有规则不入 Git；本轮没有把资源缺省安装器或其他产品模块顺手改造。

T2 的透明背景、白色图案、用户输出背景选项、输出为新节点、原图/版本安全继续使用原合同。旧 SVG 不自动批量改写，需要重新运行才产生新候选。

## 样图、指标与证据范围

`node scripts/generate-trace-quality-samples.mjs` 在 `work/build-cache/vector-samples/` 维护 15 张固定 PNG：duck 2880/192、画板 1/2/3、透明 Logo、白底 Logo、透明白字贴纸、六条细线、环形孔、五色色块、纯白透明图案、O/A、相邻黑/黄/白块、Alpha 1–5 实色。真实输入仅复制，原文件及实际像素不修改；哈希列在 `source-manifest.json`，报告生成器重新核对全部源文件。

修前 90 组：原五档 ×15，加高保真真实默认 τ2 ×15。`inkvec-quality` 列是快速降级的 τ1，`inkvec-default` 列是同一引擎手动默认 τ2，不能混淆。最终汇总 60 组：基础、智能默认、高保真 τ1/τ2各 15。最后一次只改变 Inkvec，30 组高保真重新实跑；30 组未变 VTracer 复用首轮修后实跑产物，并证明 VTracer/评分源码无 diff、同源前后 SVG 逐字节相同，见 [复用证据](reuse-evidence.json)。不把复用耗时或缓存命中说成新执行。

所有组都有 SVG、resvg 原尺寸 PNG、独立 Skia PNG、RGB/Alpha 差异图、四倍 SVG 局部、路径数/命令数和观察耗时。`matrix.md` 给出指标定义：Alpha≥128 的覆盖 IoU、漏黑/多黑率、源 3×3 连续黑区的白点、白底 RGB 均误差（不是 ΔE）、路径及命令锚点近似数。不能用缩略 IoU 代替细节检查，不能把命令数等同去重共享锚点。

**T2 权威内部门读取 image 解码后的原 RGBA，所有高保真整图与降级仍执行同一门槛。** Skia 对极弱 Alpha 解预乘时会合并原本不同的 RGB，因此其 `interiorLoss` 还会包含许多原门未确证的弱孤点；两者均记录，未以换分母掩盖。稀疏 Alpha1–5 噪点/抗锯齿边缘仍有丢失告警，不宣称所有透明渐变和每个弱孤点均被精确复原。原尺寸 duck 的弱 Alpha 告警保留在实际候选及 quick-regression 质量 issue 中。

## 执行命令

统一 `TEMP/TMP/TMPDIR=G:/Project/momo智能画布/work/build-cache/tmp`；实际目录记录在 [build-storage.json](build-storage.json)。没有执行 `tauri dev`、`tauri build` 或启动桌面 exe。

|命令/参数|验收及日志|
|---|---|
|`node scripts/generate-trace-quality-samples.mjs`|15 张，源图哈希在报告中复核。真实 duck 源像素来自 T3 已保存的 `duck-2880.png`，不伪造可从几何参数重新生成这张客户样图。|
|`TRACE_PHASE=before cargo test --manifest-path src-tauri/Cargo.toml trace_quality_matrix --offline --locked -- --ignored --nocapture`|75 组真实管线对照，[before-native.log](before-native.log)。默认 τ2 另以保存的旧二进制执行 `TRACE_PHASE=before-default TRACE_MODES=inkvec-default TRACE_INKVEC=.../before-inkvec.exe`，见 [before-default-native.log](before-default-native.log)。|
|`scripts/build-trace-quality-inkvec.ps1 -StageDirectory .../trace-quality-inkvec-final-stage3`|离线源码构建，完整补丁链与源码清单核对，[inkvec-final3-build.log](inkvec-final3-build.log)。复用已有 G 盘 target，未安装依赖。|
|`TRACE_STAGE=.../trace-quality-inkvec-final-stage3 node scripts/install-trace-quality-inkvec.mjs`|全部 SHA 与源码复核后更新项目引擎资源，[install-resource-final.log](install-resource-final.log)。|
|`TRACE_PHASE=after TRACE_MODES=inkvec-quality,inkvec-default cargo test ... trace_quality_matrix --offline --locked -- --ignored --nocapture`|最终工件的 30 组高保真；全部必须产出，且原 T2 内部 Alpha 门不得失败，[after-native-final.log](after-native-final.log)。此前完整 60 组日志 [after-native.log](after-native.log) 仅作中间对照。|
|`cargo test --manifest-path src-tauri/Cargo.toml vector_rebuild --offline --locked`|[cargo-final.log](cargo-final.log)。默认忽略项不当通过，矩阵/取消另显式运行。|
|`cargo test ... quick_native_matrix --offline --locked -- --ignored --nocapture`|首轮完整 22 组 [quick-native-final.log](quick-native-final.log)；最后仅新增黑区保护后，以 `QUICK_VECTOR_FILTER=duck,duck-192,board-1` 重跑全部 5 个实际降级及 1 个 worker 对照，[quick-native-final2.log](quick-native-final2.log)。其余 16 组只走未变受约束 worker，逐个核同一 helper SHA 后复用。|
|`cargo test ... quick_native_cancel_worker_and_fallback --offline --locked -- --ignored --nocapture`|真实 Windows Job/降级阶段取消，[cancel-final.log](cancel-final.log)。|
|`node scripts/test-inkvec-native-alpha-quality.mjs`|原修前红灯 [alpha-red.log](alpha-red.log)；最终低 Alpha 实色及半透明黑面 Alpha 64/128/192/240 对照 [alpha-final.log](alpha-final.log)。|
|`node scripts/test-vector-alpha-native.mjs`|真实引擎、透明孔/白图案/输入安全，[alpha-native-final.log](alpha-native-final.log)。|
|`node scripts/test-vector-rebuild-native.mjs`|最终3/3，真实二进制旗标与当前资源 SHA；[native-identity-final.log](native-identity-final.log)。|
|`node scripts/test-vector-rebuild-core.mjs`|30/30，含历史模式兼容，[core-compatibility.log](core-compatibility.log)。|
|`node scripts/test-vector-rebuild-lifecycle.mjs`|50 项，通过新节点/取消/降级凭据/原图版本安全等合同，[final-lifecycle.log](final-lifecycle.log)。|
|`node scripts/test-vector-rebuild-ui.mjs`|静态合同与真实 DOM 通过，[final-ui.log](final-ui.log)。|
|`node scripts/qa/vector-alpha.mjs`|既有1430 Vite，9 项浏览器透明/原图安全，未关闭该服务，[browser-alpha.log](browser-alpha.log)。|
|`QUICK_VECTOR_EVIDENCE_DIR=.../trace-quality-20261102/quick-regression node scripts/qa/quick-vectorize.mjs`|22/22最终真实原生产物交给真实 runner、React 面板、预览与 SVG 导出，0 pageerror；宿主协议隔离，系统对话框仍未验证。[browser-quick-final.log](browser-quick-final.log)。本轮仅给既有脚本增加独立证据目录参数，源夹具仍读T3原目录。|
|`node scripts/qa/trace-quality-reuse-unchanged.mjs`、`TRACE_PHASE=after node scripts/qa/trace-quality.mjs`|复用逐项核验；独立 Skia 必须无实色透明针孔、无连续黑区白点。日志与机器统计见本目录。|
|`node scripts/test-trace-quality-fixtures.mjs`|真实 SVG 的六线连通、O/A/环形孔、白图案、五色核心与低 Alpha；[fixture-results.json](fixture-results.json)。|
|`node scripts/qa/trace-quality-report.mjs`|复核 15 张原图与全部候选数量，生成对比册与统计，[report.log](report.log)。|
|`node scripts/qa/trace-quality-t3-comparison.mjs`|5个T3真实降级与最终工件对照；旧目录只读，[t3-comparison.log](t3-comparison.log)。|
|`node scripts/qa/trace-quality-export-audit.mjs`|22份浏览器真实SVG导出的绘制结构/全部属性/路径相同、Alpha逐像素相同、预乘RGB差≤1；[export-audit.json](export-audit.json)。|
|`npx tsc --noEmit`|退出0、0类型错误，[tsc.log](tsc.log)。有既有 npm 环境配置提示。|
|`pnpm build` 的已安装入口|`node C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/pnpm/bin/pnpm.cjs --config.verify-deps-before-run=false build`，实际执行项目 `tsc && vite build`，退出0；[build.log](build.log)。PATH 没有 pnpm，未下载替代工具；只有既有大 chunk 警告。|

最终原生旗标/资源测试另以当前 SHA 重跑3/3通过，见 [native-identity-final.log](native-identity-final.log)。导出审计起初要求RGBA哈希完全相等，duck仅5个颜色通道差1级、Alpha无差异；**同一原SVG重复渲染也有同样5个通道差异**，见 [export-diagnostic.json](export-diagnostic.json)。因此最终同时严格核XML绘制结构/属性、逐像素Alpha，并把Skia自身的1级预乘颜色舍入单列记录；没有把黑区白点或透明丢失阈值放宽。最初哈希失败日志保留在 `export-audit-initial-failure.log`。

## 去留与 T5 兼容建议

|对象|明确结论|理由与 T5 处理|
|---|---|---|
|基础描摹 `vtracer-baseline`|**由智能矢量取代独立入口**|默认与旧智能完全重复，固定预设对细线与弱 Alpha 的局限不能靠预览修复。T5 可沿用旧 engine key、缺参数时冻结为原 poster/color/stacked/balanced/precision2/geometry=false；或显式别名迁移。不要把旧稿回退到新的默认引擎，也不要丢掉原参数/历史资源。|
|高保真描摹 `inkvec-quality`|**保留**|连续 Alpha、白图案、细线及色彩接近度显著优于默认 VTracer；原生标签/轮廓修复去掉碎片补丁。仍需人工审阅，复杂原图不是语义几何重建。|
|旧智能矢量节点 `vectorize`|**保留能力，在 T5 并入参数化描摹**|preset、precision、speckle、geometry、质量多候选有用途，但 high-fidelity 不总优于 balanced，cutout 也不总优于 stacked。不要把它的默认重命名当一次质量提升，不默认推广 cutout。|

建议最终模式列表：**结构化重绘、快速转矢量、高保真描摹、智能矢量（VTracer 可调）**。前两项沿用 T2/T3 结果；基础固定入口不再单列。当前代码仍保留原两种描摹 key 和原 `draft.ts` 读取合同；本轮尚未删除入口，因此不提前进行有行为变化的迁移。新增兼容测试已验证两种历史稿的候选、资源引用和背景设置保留，T5 实际调整列表时必须继续运行。

## 未验证与剩余边界

**未验证**：Tauri 原生 GUI、真实桌面 IPC/资产目录写入、系统导出对话框、Illustrator/CorelDRAW 实际打开编辑、已安装发行版同步，以及本次新引擎在独立高清参考/来源带路线上的完整原生端验收。保留既有来源带 manifest 能力不等于重新宣称该路线质量通过。

**未验证**：任意照片、全部商业 Logo、任意透明渐变/极弱孤点及全缩放率下的视觉精度。本矩阵的黑区白点与 Alpha 门是明确样图/阈值下的结论，外轮廓亚像素误差、少量灰阶近似与复杂纹理仍需审阅。源图弱 Alpha 的真实告警没有被移除；通过内部门不等于每个 Alpha 位点精确复原。

**未完全解决**：画板黑条在四倍局部仍可见少量细灰线/暗部小碎片，见 `after/board-1-inkvec-default-zoom.png`。主要亮白缺口已消除，但“连续黑区零白点”不等于完全平涂、零灰阶接缝或设计级节点简化；不据此宣称可直接商用或整个模式已经终验。基础/智能默认的原生连续Alpha限制也保留，其去留按上述T5结论处理。

Claude 桌面收尾需在安全时重建/重启 Rust 宿主（本轮未执行），核候选版本含本目录 `after-runtime.json` 的新 SHA；导入同一原图重新运行，观察白/黑底和 SVG 放大，确认无 recovery 组、透明白图案/孔洞保持、降级可见、输出新节点不改原图，导出后在目标矢量软件检查路径和编辑。前端构建通过不等于已同步桌面发行版，也不等于原生 GUI 功能验收。
