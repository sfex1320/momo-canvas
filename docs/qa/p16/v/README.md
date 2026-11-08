# P16-V：叠放描边与回源检查

## 实施与验收计划

- [x] 用本工作区的 Node 后端保存七张真实夹具的修复前叠放及挖空结果；先复现粗描边、透明孔、层序回归。
- [x] 修正 `structured/drawing.ts` 的叠放承托范围及 `svgObjects.ts` 的填孔/顺序约束。只扩展到被上层遮挡的区域，保留下层原本可见的像素；挖空路径不变。
- [x] 在结构化管线最后用原尺寸 SVG 与原图调用 `visibleBlockDifference`，记录叠放 plan/metrics，并与同设置挖空对照。结果通过现有部件说明传到面板灰色小字，不自动换模式。
- [x] 跑修复后真实对照，保存六处四倍裁片、图层顺序和汇总 JSON；旧叠放固定基线只报告差异与证据，不擅改断言。
- [x] 跑相关单测、挖空旧版逐字节、缓存冷热逐字节验证及必要构建；记录退出码与未验证范围。

本轮由 Codex 本人实施，不委派、不启动 MOMO、不请求模型、不安装依赖、不提交或推送。临时目录为 `work/build-cache/p16-v/`，QA 端口 1660。用户随任务提供的 p16-common.md 内容为本轮通用约定；工作区没有单独同名文件。

## 根因调查

`buildDrawingSources` 的透明内区承托按整件掩码内缩 1.5px，未排除下层可见墨迹；`stackPaints` 又按外环面积排序。这使接近外轮廓的白色 `base-face` 在黑色剪影之上覆盖真实粗描边。最终优化守门只比较优化前后，无法发现两者共有的回源损失。

## 实现范围与使用入口

修改了 `src/core/vectorRebuild/structured/` 的 `drawing.ts`、`svgObjects.ts`、`render.ts`、`pipeline.ts`、`types.ts`，新增 `sourceComparison.ts`；界面仅修改 `VectorRebuildPanel.tsx`、`VectorPartsStatus.tsx` 加回源状态。另加本目录对应的八个 `scripts/*p16-v*` / `test-vector-stacked-source*` 验收脚本。未改 Rust、缓存预算、优化器算法/阈值、主色算法、挖空算法或旧测试断言。

入口保持「矢量重建 → 结构化重绘 → 文字孔洞 → 叠放」。生成后，质量小结显示灰色 `回源检查`，包含当前初次生成版本的 MAE、核心占比和同设置挖空对照；差异明显时直接提示。优化前后切换及候选保存回开保留对应说明，手动修改后需重新生成来更新报告。

- 叠放不再铺整件内缩的白/均值承托，真实色区只向被上层覆盖的孔洞延伸；白包边贴纸的真实材料底形仍保留。
- 顶面已有下层承托，不沿用挖空的 −0.2px 外扩偏置。黑色下层可填成完整底形，白/彩色边界落在原墨迹内沿。
- 填孔只看文档顺序中更高的已知材料；渐变的 `opaqueSource` 不能直接把所有孔洞填实，真正透明孔保留。
- SVG 部件按 z 升序输出，同部件底形先于上层填色。无坐标平移或重新对齐。
- 回源对照走真实、同参数挖空管线。阶段缓存仅保留对照的少量测量值，避免缓存第二套全尺寸中间结果。

## 回源定义与提示阈值

原尺寸回渲最终采用的 SVG，直接与原图比较。RGB 在共同白底合成，Alpha 独立参与差异，避免全透明像素的隐藏 RGB 误报。复用 `visibleBlockDifference`：任一 RGBA 通道差 **>48**，按半径 **max(2, ceil(容差)+1)** 的方形腐蚀，默认容差 1 即 5×5 窗口；核心占比为核心像素数 / 原图面积。

只有叠放新增 `plan.sourceComparison` 与 `metrics.sourceComparison`。挖空不加字段，保留旧逐字节合同。对照失败记录原因并显示「挖空对照未完成」，取消照常抛出，不自动切模式。

灰色提示条件为：相对同设置挖空，**核心增量 > max(16, 面积×0.002%)，或 MAE 增量 >0.5**。前者沿用已有可见块门槛，未放宽；后者补充没有 5px 腐蚀核心的细边误差。实测平面稿的抗锯齿 MAE 差约 0.028，palette 为 −0.015，sofa 为 +0.046（但核心多 506px）；画板 1 为 +0.523，会提示。阈值是全局规则，没有图片名、坐标或颜色特判。

## 真实夹具：默认选项

固定 `{tolerance:1, gradient:'auto', structureOptimize:'auto', partEngine:'geometry', computeDevice:'cpu'}`，分别跑叠放与挖空。基线 `7d4734e` 由 `git show` 构建只读 Node 包。七张、十四条结果均完成；`summary.json` 保存原始数值与 SHA。最后对每个最终 SVG 重新原尺寸回渲核对。时间包含一次真实挖空对照，本轮有独立单测并行，只用于记录，不作为纯性能基准。

<!-- results:start -->
| 图 | 模式 | MAE 前→后 | 核心占比 前→后 | 对象 前→后 | 秒 前→后 |
|---|---|---:|---:|---:|---:|
| palette | stacked | 8.4570 → 1.2324 | 2.4108% → 0.1707% | 28 → 30 | 72.9 → 163.2 |
| palette | cutout | 1.2474 → 1.2474 | 0.1704% → 0.1704% | 24 → 24 | 75.5 → 92.3 |
| sofa | stacked | 10.6043 → 5.7412 | 14.7957% → 10.4478% | 82 → 26 | 147.0 → 236.0 |
| sofa | cutout | 5.6949 → 5.6949 | 10.4417% → 10.4417% | 27 → 27 | 144.5 → 153.1 |
| board-1 | stacked | 2.0165 → 2.0171 | 0.0000% → 0.0000% | 21 → 21 | 22.7 → 63.7 |
| board-1 | cutout | 1.4945 → 1.4945 | 0.0000% → 0.0000% | 317 → 317 | 40.2 → 39.8 |
| board-2 | stacked | 2.5847 → 2.5797 | 0.0000% → 0.0000% | 37 → 37 | 24.2 → 59.0 |
| board-2 | cutout | 2.3044 → 2.3044 | 0.0000% → 0.0000% | 105 → 105 | 34.8 → 35.7 |
| board-3 | stacked | 2.2561 → 2.2588 | 0.0000% → 0.0000% | 22 → 22 | 23.3 → 64.7 |
| board-3 | cutout | 1.8059 → 1.8059 | 0.0000% → 0.0000% | 165 → 165 | 35.8 → 34.8 |
| autumn | stacked | 10.0239 → 10.1446 | 0.1799% → 0.1677% | 37 → 37 | 20.2 → 71.5 |
| autumn | cutout | 9.8888 → 9.8888 | 0.1979% → 0.1979% | 410 → 410 | 49.6 → 50.8 |
| flat | stacked | 59.3746 → 0.6349 | 34.6815% → 0.0000% | 3 → 3 | 2.1 → 3.6 |
| flat | cutout | 0.6068 → 0.6068 | 0.0000% → 0.0000% | 4 → 4 | 1.8 → 2.1 |
<!-- results:end -->

**没有把严格目标标为全通过。** 粗描边覆盖问题已修正，但默认 auto 的回源 MAE / 核心像素未实现七张都同时不差于挖空：

- palette：MAE 优于挖空 0.0150，核心多 25px（0.000302 个百分点，低于提示门槛）。x=1700、y=110…229、RGB 最大通道<60 且 Alpha>128 的纵截面：原图 17px、旧叠放 1px、新叠放 18px、挖空 17px。新增的 1px 是当前拟合/优化差异，未称逐像素同宽。
- sofa：MAE 多 0.0462，核心多 506px（0.006102 个百分点），会提示。两种模式均仍有大面积颜色近似差异，不能宣称全图质量合格。
- 画板 1 / 2 / 3：核心均为 0；MAE 分别多 0.5227 / 0.2753 / 0.4529，画板 1 会提示。
- autumn：核心少 87px，MAE 多 0.2558；平面稿 opaque-seams：核心同为 0，MAE 多 0.0281。

另用已有「优化前」快照核对：七张的优化前叠放均同时满足 MAE 与核心像素不差于默认 auto 挖空，见 `optimization-source-check.json`。残余差距主要来自既有 auto 简化；本轮按要求只增加原图检查与提示，没有为通过样本而改变结构优化策略，也不自动换模式。

## 六处裁片

以下每张按 **原图 | 修复前叠放 | 修复后叠放 | 挖空** 排列，原像素最近邻 4 倍，列间等尺寸，透明底共用灰衬。`crops.json` 保存坐标。

| 部位 | 证据 | 观察 |
|---|---|---|
| palette 顶边 | [palette-top.png](palette-top.png) | 旧版发丝线恢复为完整黑带 |
| palette 星星 | [palette-star.png](palette-star.png) | 黄色上层保留内沿黑描边 |
| palette 树 | [palette-tree.png](palette-tree.png) | 绿色上层不盖掉外侧黑线 |
| sofa 灯罩 | [sofa-lamp.png](sofa-lamp.png) | 旧版绿底覆盖黑带；新版保留黑色边缘 |
| sofa 杯子 | [sofa-cup.png](sofa-cup.png) | 杯框/把手边界保留；原图颜色细节仍有近似 |
| sofa 毯子格子 | [sofa-blanket.png](sofa-blanket.png) | 红色格子不再被下方绿色吞掉，白线连续 |

## 固定叠放旧基线：待 Claude 看图接受，不更新断言

`test-vector-structure-optimize-off-baseline.mjs` 原样保留，退出码 **1**，在第一组 stacked 的旧 SVG 字节断言失败。另用同一 `052ad4225634a7d30be839252ad0d71c5e6af423` 基线逐项补全四种情况（`legacy-baselines.json`）：

| 测试 / 原夹具 | 同位置四倍对比 | 新旧 MAE | 为什么新结果更接近原图 |
|---|---|---:|---|
| 同上，白底 128×96 的 12 块黑框蓝芯，stacked、优化 off | [legacy-opaque.png](legacy-opaque.png) | 1.3857 → 1.1445 | 蓝芯按实际色区边界绘制，消除向黑框的过度外扩；核心均为 0 |
| 同上，透明底同一 12 块黑框蓝芯，stacked、优化 off | [legacy-transparent.png](legacy-transparent.png) | 10.9626 → 0.3888 | 旧蓝承托覆盖整块部件，黑框变薄；新版保留整圈黑框与小蓝芯 |

这两张图都是 `[8,8,40,50]` 的同位置裁片，四列最后为挖空。两组 stacked 的 svg/plan/parts/metrics 均改变，尚待人工接受；**没有直接改旧基线、降低断言或放宽阈值**。同脚本两种 cutout 的四项输出全部逐字节一致。

## SVG 从下往上的实际顺序

交付 [palette-fixed.svg](palette-fixed.svg)，原尺寸 3296×2512。下表是 SVG 文档顺序，首项为黑色 `silhouette`，第二项为内沿白色 `face`，之后是上层填色。不存在本轮移除的整件白色 `base-face`。对象名沿用现有命名，实际颜色以 SVG 的 fill / gradient 为准。完整 z、id 见 `layers.json`。

<!-- layers:start -->
| 底→顶 | 对象名 / SVG id | data-role |
|---:|---|---|
| 1 | 线条_黑色_连通元素_1<br>`对象_part-other-1_线条_黑色_连通元素_1` | silhouette |
| 2 | 白色底形_白色_连通元素_1<br>`对象_part-other-1-object-2_白色底形_白色_连通元素_1` | face |
| 3 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-3_填色_蓝色_连通元素_1` | face |
| 4 | 填色_红色_连通元素_1<br>`对象_part-other-1-object-4_填色_红色_连通元素_1` | face |
| 5 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-5_填色_蓝色_连通元素_1` | face |
| 6 | 填色_黄色_连通元素_1<br>`对象_part-other-1-object-6_填色_黄色_连通元素_1` | face |
| 7 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-7_填色_蓝色_连通元素_1` | face |
| 8 | 填色_黄色_连通元素_1<br>`对象_part-other-1-object-8_填色_黄色_连通元素_1` | face |
| 9 | 填色_黄色_连通元素_1<br>`对象_part-other-1-object-9_填色_黄色_连通元素_1` | face |
| 10 | 填色_黄色_连通元素_1<br>`对象_part-other-1-object-10_填色_黄色_连通元素_1` | face |
| 11 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-11_填色_蓝色_连通元素_1` | face |
| 12 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-12_填色_蓝色_连通元素_1` | face |
| 13 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-13_填色_蓝色_连通元素_1` | face |
| 14 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-14_填色_蓝色_连通元素_1` | face |
| 15 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-15_填色_蓝色_连通元素_1` | face |
| 16 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-16_填色_蓝色_连通元素_1` | face |
| 17 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-17_填色_蓝色_连通元素_1` | face |
| 18 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-18_填色_蓝色_连通元素_1` | face |
| 19 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-19_填色_蓝色_连通元素_1` | face |
| 20 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-20_填色_蓝色_连通元素_1` | face |
| 21 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-21_填色_蓝色_连通元素_1` | face |
| 22 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-22_填色_蓝色_连通元素_1` | face |
| 23 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-23_填色_蓝色_连通元素_1` | face |
| 24 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-24_填色_蓝色_连通元素_1` | face |
| 25 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-25_填色_蓝色_连通元素_1` | face |
| 26 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-26_填色_蓝色_连通元素_1` | face |
| 27 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-27_填色_蓝色_连通元素_1` | face |
| 28 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-28_填色_蓝色_连通元素_1` | face |
| 29 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-29_填色_蓝色_连通元素_1` | face |
| 30 | 填色_蓝色_连通元素_1<br>`对象_part-other-1-object-30_填色_蓝色_连通元素_1` | face |
<!-- layers:end -->

## 测试与退出码

| 命令 | 退出码 | 结果 |
|---|---:|---|
| `node --test scripts/test-vector-stacked-source.mjs` | 0 | 10/10：半透明/全不透明粗边、优化开关、渐变黑底、透明孔、真实回源、提示门槛、保存、缓存等价和 z 顺序 |
| `node scripts/test-vector-structured-unit.mjs` | 0 | 相关矢量基础规则 |
| `node scripts/test-vector-structured-gradient.mjs` | 0 | 含 `gradient:off + cutout` 与 a6164d37 旧版逐字节一致 |
| `node scripts/test-vector-structure-optimize.mjs` | 0 | 原优化对象与可见块守门 |
| `node scripts/test-vector-structure-optimize-fallback.mjs` | 0 | 原优化异常与取消合同 |
| `node scripts/test-vector-structured-stage-cache.mjs --unit` | 0 | 原缓存失效、深拷贝、指纹、预算合同 |
| 同脚本，`MOMO_QA_FIXTURE=启航` | 0 | 容差 / 优化两项真实冷热 svg/plan/parts/metrics 逐字节一致，A→B→A 完整命中，无跳过；不是全 34 项 |
| `node scripts/test-vector-structured-parallel-fit.mjs` | 0 | 串并行全字段一致与回退；无真实 GPU |
| `node scripts/test-vector-structure-optimize-off-baseline.mjs` | 1 | 旧 stacked 固定输出失配，已逐图列证据；cutout 单独复核通过 |
| `node scripts/p16-v-baselines.mjs` | 0 | 四种旧基线逐项对比；两种 cutout 字节合同 |
| `node scripts/p16-v-audit.mjs` | 0 | 最终十四份真实 SVG 回源；七张 cutout 四项逐字节一致 |
| `node scripts/test-vector-stacked-source-ui.mjs` | 0 | 三主题、800px 窄窗、保存回开、真实 sofa 警示，0 pageerror |
| `npm run build -- --configLoader runner --outDir work/build-cache/p16-v/dist` | 0 | 类型检查与生产构建；仅已有 chunk 大小 / npm 配置提示 |
| `git diff --check` | 0 | 无空白错误 |

最初的粗边测试 **4/4 失败**（黑边变成白色），修复后通过。中途真实启航首次缓存测试退出 1（对照副本挤掉 A）；修正为仅缓存对照测量值后重跑退出 0，原预算不变。最终缓存保留约 458MB，未抬高 768MiB 上限。原始失败日志保留在临时目录，最终结果见 `cache-real/`。

三主题截图：[浅色](ui-light.png)、[深色](ui-dark.png)、[纯黑](ui-black.png)；[800px 窄窗](ui-narrow.png)；[真实 sofa 警示](ui-source-warning.png)。使用原 `vr-hint` / `var(--text-2)`，无新增样式，未改现有控件的布局样式。

未做整套回归、完整 34 项真实缓存矩阵、真实显卡 / ComfyUI / 付费模型、MOMO 原生 GUI、Illustrator 导入人工验收。未启动、强杀或重启 MOMO，未读写 AppData，未改 AGENTS.md、`.cargo/config.toml`、node_modules，未提交或推送。`.cargo/config.toml` 是工作区原有本地差异。

收尾清理 `work/build-cache/p16-v/dist`、`ui/vite-cache`、`ui/chrome-profile`、`ui/chrome-cache` 的 PowerShell 命令被自动审批拒绝（`blocked by policy`，未给更具体原因），命令未执行，未换工具或命令绕过。临时目录全部保留，释放空间 0；记录见 `cleanup.json`。

## 复跑

在本工作区设置 TEMP/TMP/TMPDIR 与 MOMO_QA_CACHE 为 `G:/Project/momo-wt/p16-v/work/build-cache/p16-v`，MOMO_QA_PORT=1660。依次运行 `p16-v-compare.mjs --before`、`p16-v-compare.mjs`、`p16-v-audit.mjs`、`p16-v-evidence.mjs`；`p16-v-regressions.mjs` 汇总直接相关单测（会如实因旧 stacked 基线返回 1）。UI 脚本使用隔离无界面 Chromium，测试服务器忽略 work/docs/src-tauri。

## V2

### 实施与验收计划

本次按用户已审定的 V2 brief 直接实施，由 Codex 本人完成，不委派。基线为 `7d4734e`，不写工作区外项目、不修改依赖、不提交或推送。临时目录统一 `work/build-cache/p16-v2`，QA 端口 1661；V1 内容及 `summary.json` 保留原样，V2 证据单独存放在 `v2/`。

- [x] 先把回源单测改为原图绝对阈值，并确认它能拒绝旧的完整挖空对照行为。
- [x] 删除叠放中的挖空递归及其独立缓存条目；保留最终 SVG 原尺寸回渲、可见块与 MAE。关闭优化或最终 SVG 未变时复用已有回渲，优化前候选仍保存自己的回源说明。
- [x] 两组 stacked 固定为已接受的新绘制输出与 V2 报告 SHA；两组 cutout 继续直接对旧树逐字节比较。
- [x] 七张真实图独占串行测量旧基线和新默认路径，记录阶段与回源检查耗时；新 SVG 必须与 V1 汇总 SHA 一致，挖空四项仍逐字节相同。
- [x] 重跑 V1 的相关单元、真实缓存验收与构建，保存三主题及窄窗口截图、退出码和实际限制。

暂定绝对提示条件为核心占比 >0.5% 或 RGB MAE >12，依据为 V1 六张正常平面稿最大核心占比 0.1707%、最大 MAE 10.1446；sofa 的 10.4478% 仍提示其相对原图的差异，修复前 palette 的 2.4108% 必须提示。条件只影响说明，不放宽优化守门、不改几何、不切换模式。

### V2 实现、固定基线与入口

- 删除 `pipeline.ts` 中的同参数挖空递归、额外挖空回渲、`source-reference:*` 缓存条目及失败状态；`SourceComparison` 仅含当前叠放的 `stacked` 原图测量与 `noticeableDifference`，没有挖空测量值。五个普通阶段条目及原缓存预算不变。
- 优化前报告直接复用管线已有的原尺寸回渲；优化后 SVG 改变时仅补一次最终回渲与原图比较，未变则沿用报告。输出命中缓存不再拟合或回渲。原图 RGB 共同白衬、Alpha 独立比较，以及通道差 >48、腐蚀半径规则均不变；未改优化器守门。
- 两组 stacked 固定为接受的完整 SVG / plan / parts / metrics SHA。先对工作区留存的 V1 只读包核验绘制四项，只有回源元数据变为 V2；记录在 [accepted-baselines.json](v2/accepted-baselines.json)。测试包含用户要求的看图接受说明；两组 cutout 仍直接对旧树 `052ad4225634a7d30be839252ad0d71c5e6af423` 四项逐字节比较，原期望未变。
- 入口仍为「矢量重建 → 结构化重绘 → 文字孔洞 → 叠放」。质量小结原位置、原 `vr-hint` 灰色小字显示回源报告；InfoTip/title 说明绝对阈值和重新生成条件。优化前后切换及保存回开使用相应版本报告；不切换模式、不改控件位置、不新增样式或全局配置。

### V2 绝对阈值的实测依据

提示条件为 **核心占比 >0.5% 或 RGB MAE >12**，都是相对原图的绝对值，不再比较挖空。六张正常平面稿的上界为 0.1707% 和 10.1446，留出约 2.9 倍核心余量及 18.3% MAE 余量；此前 palette 描边被覆盖时 2.4108% 超过核心阈值约 4.8 倍，单测明确要求提示。这是统一规则，产品没有按图片名、坐标或颜色特判。

| 图 | 核心占比 | RGB MAE | 提示 |
|---|---:|---:|---|
| palette | 0.1707% | 1.2324 | 无 |
| sofa | 10.4478% | 5.7412 | 与原图差异较大 |
| board-1 | 0.0000% | 2.0171 | 无 |
| board-2 | 0.0000% | 2.5797 | 无 |
| board-3 | 0.0000% | 2.2588 | 无 |
| autumn | 0.1677% | 10.1446 | 无 |
| flat | 0.0000% | 0.6349 | 无 |

sofa 显示「**与原图差异较大的区域约占 10.448%**，请对比颜色与描边；当前模式保持叠放」。两种模式原本均约 10% 的色彩近似问题仍存在，报告不把它归因为叠放、也不宣称全图质量通过。

### V2 修复自身与原图检查的独立耗时

[benchmark.json](v2/benchmark.json) 为本次完整原始数据。`7d4734e` 经 `git show` 只读构建；另将当前管线两处回源报告块在测试构建中精确移除，用于「修复无对照」计时，**产品没有关闭检查的开关**。这两列均不运行任何原图或挖空对照。随后再跑当前默认路径，核验 SVG 字节并单独计时原图检查两处报告块（包括复用已有回渲的优化前测量、最终一次回渲和比较）。诊断计时仅存在于只读测试包，不扩展候选保存字段。

七图在同一进程独占串行运行，没有同时跑其他构建或测试；每图顺序为旧基线、修复无对照、新默认。均为单次实际计时，JIT / GC / 调度仍会有波动，因此不能用两次总耗时相减推断回源成本，应看单独的原图检查列。

| 图 | 旧基线无对照（秒） | 修复无对照（秒） | 修复变动 | 新默认路径（秒） | 原图检查开销（秒） |
|---|---:|---:|---:|---:|---:|
| palette | 63.439 | 52.775 | -16.81% | 55.731 | 0.892 |
| sofa | 135.902 | 113.418 | -16.54% | 100.602 | 0.847 |
| board-1 | 18.272 | 16.911 | -7.45% | 16.486 | 0.077 |
| board-2 | 19.173 | 19.468 | 1.54% | 19.950 | 0.068 |
| board-3 | 19.172 | 21.269 | 10.94% | 20.408 | 0.067 |
| autumn | 17.974 | 17.895 | -0.44% | 17.433 | 0.041 |
| flat | 1.498 | 1.354 | -9.61% | 1.316 | 0.006 |

原图检查总开销 **0.006–0.892 秒**，全部低于一秒；没有再为它生成挖空结果。

**画板 3 仍有 +10.94% 的修复成本，不能写七图均不变慢。** 总耗时 19.172→21.269 秒，主要为「几何」6.279→8.109 秒（+1.831 秒），结构优化 3.116→3.734 秒（+0.618 秒），其他阶段部分抵消。保留真实内面 / 孔洞边界后的采用稿中，原像素填色路径由 8→15，源点 10,966→15,950，相关锚点 94→194，与拟合工作增加一致；这是上一轮修复的几何代价，本次不改变已接受的 SVG 来回避。未做逐函数 CPU 剖析，不能把全部波动精确归因于某个函数。分组计数与阶段值见 [board-3-fit-cost.json](v2/board-3-fit-cost.json)。

### V2 七图叠放字节合同

七张新默认输出均重新生成，并与上一轮未改动的 `summary.json` 比较；也与本次「无对照」测试构建的 SVG 逐字节比较。七项全部相同：

| 图 | 修复后 SVG SHA-256（与 V1 完全相同） |
|---|---|
| palette | `316adef5708eadecf1efd5b0fe1f55af0a80f0cfe3bacca7e67d130f7cc800b4` |
| sofa | `c2a133b9b7b2050628e7c9b0b1af467285148aa6a4e1346ac4a9d7749e85b61d` |
| board-1 | `b50dc99b32dad683797687fffd67a309e6338fdcdc43f5a5fe9f5b51e1e6c9f7` |
| board-2 | `82811a43fbbe3c07856acc8435d67630bdb1fd7d1d52ca400ab54f06689ab030` |
| board-3 | `ed7b94b580d0daf30edd0b55bdc169e75fb5d97d6ffef5506c8efa17a39bdd2b` |
| autumn | `6222f38419b1d4844be50c2c1b4ec66ee10bf3f4e5b6d910e36c40df68944182` |
| flat | `1066deee15ce6e6843dd00314f66140b9e2912e4cbe5acfeeed94d9060da76d5` |

### V2 测试、界面证据与变更文件

[verification.json](v2/verification.json) 汇总本次命令；[tests/results.json](v2/tests/results.json) 保留各单测实际运行时间。核心改动之后没有再修改产品源码；末次仅把“不生成挖空”的计数测试补齐为优化 off / auto 两种，相关 12 项重新运行退出 0。

| 命令 | 退出码 | V2结果 |
|---|---:|---|
| `node --test scripts/test-vector-stacked-source.mjs` | 0 | 12/12，覆盖优化off/auto均不额外生成挖空 |
| `node scripts/test-vector-structured-unit.mjs` | 0 | 对应原回归合同 |
| `node scripts/test-vector-structured-gradient.mjs` | 0 | 对应原回归合同 |
| `node scripts/test-vector-structure-optimize.mjs` | 0 | 对应原回归合同 |
| `node scripts/test-vector-structure-optimize-fallback.mjs` | 0 | 对应原回归合同 |
| `node scripts/test-vector-structured-stage-cache.mjs --unit` | 0 | 对应原回归合同 |
| `node scripts/test-vector-structured-parallel-fit.mjs` | 0 | 对应原回归合同 |
| `node scripts/test-vector-structure-optimize-off-baseline.mjs` | 0 | 对应原回归合同 |
| `node scripts/p16-v2-benchmark.mjs` | 0 | 七图旧基线/修复无对照/新默认，21次叠放；七份SVG SHA与V1相同 |
| `node scripts/p16-v-compare.mjs --cutout-only` | 0 | 七张当前cutout全部重新生成 |
| `node scripts/p16-v-audit.mjs` | 0 | 14份最终SVG回渲；7张stacked保持V1 SHA，7张cutout四项逐字节一致 |
| `node scripts/p16-v-baselines.mjs` | 0 | 四组原固定夹具，cutout继续严格相同；保留新旧可见指标 |
| `MOMO_QA_FIXTURE=启航 node scripts/test-vector-structured-stage-cache.mjs` | 0 | 两项真实增量/整跑与A→B→A逐字节；无跳过 |
| `node scripts/test-vector-stacked-source-ui.mjs` | 0 | 三主题、800px窄窗、保存回开、版本切换、真实sofa提示；0 pageerror |
| `npm run build -- --configLoader runner --outDir work/build-cache/p16-v2/dist` | 0 | tsc及生产构建通过；已有npm配置/chunk大小提示 |
| `git diff --check` | 0 | 无空白错误 |


相关证据：[七图审计](v2/summary.json)、[真实缓存](v2/cache-real/stage-cache-启航.json)、[界面结果](v2/ui-results.json)。三主题已逐图查看：[浅色](v2/ui-light.png)、[深色](v2/ui-dark.png)、[纯黑](v2/ui-black.png)；[800px窄窗](v2/ui-narrow.png)、[真实sofa新提示](v2/ui-source-warning.png)。回源说明为原有12px灰字，随主题取 `--text-2`，三主题均无横向溢出，窄窗说明左右边界为48…752px，候选保存回开和优化版本切换均保持正确报告。没有新增样式。

本次实际改动文件：

- `src/core/vectorRebuild/structured/pipeline.ts`
- `src/core/vectorRebuild/structured/sourceComparison.ts`
- `src/core/vectorRebuild/structured/types.ts`
- `src/modules/canvas/VectorPartsStatus.tsx`
- `scripts/test-vector-stacked-source.mjs`
- `scripts/test-vector-stacked-source-ui.mjs`
- `scripts/test-vector-structure-optimize-off-baseline.mjs`
- `scripts/p16-v2-benchmark.mjs`
- `scripts/p16-v-audit.mjs`
- `scripts/p16-v-baselines.mjs`
- `scripts/p16-v-compare.mjs`
- `scripts/p16-v-regressions.mjs`
- `scripts/p16-v-utils.mjs`
- `docs/qa/p16/v/README.md`
- `docs/qa/p16/v/v2/`

`drawing.ts`、`render.ts`、`svgObjects.ts`、`VectorRebuildPanel.tsx` 的工作树差异沿用V1；本次未重写这些已接受的绘制与面板接线。`.cargo/config.toml` 为原有本地配置，未修改。V1正文、原 `summary.json` 与六处看图证据保持原样，最新结论以本V2节为准。

最初的回源断言已实际拒绝旧实现（只应一次的几何拟合实为两次，见 [red.log](v2/logs/red.log)）。中间曾尝试在结果timings增加诊断字段，被既有候选严格校验拒绝；已撤回字段，改为只读测试包计时，未放宽保存校验。

未做完整34项真实缓存矩阵、整套回归、真实显卡/ComfyUI/付费模型、MOMO原生GUI或Illustrator导入验收。未启动、强杀或重启MOMO，未读写AppData用户数据，未安装或修改node_modules，未改AGENTS.md，未使用其他Agent/外部编码服务，未提交或推送。画板3的性能增量和sofa的颜色近似差异仍保留，不把它们写成已消除。

### V2 清理记录

已解析并核对本轮清理目标均在本工作区的 `work/build-cache/p16-v2/` 内，无链接点，也未发现源码/脚本对拟删除编译子目录的固定引用；目录清单见 [cleanup-targets.json](v2/cleanup-targets.json)。

**自动审批拒绝清理** dist、单测/缓存编译子目录、隔离浏览器缓存与一次性 mjs/cjs/harness 文件，工具仅返回 `blocked by policy`，未给更具体原因。命令未执行，未改用另一命令或工具绕过；全部临时产物仍保留，**释放空间 0 字节**。状态见 [cleanup.json](v2/cleanup.json)。代码和全部必要验收已完成，清理未完成。
