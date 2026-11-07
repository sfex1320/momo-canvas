# P13-W17 透明图结构优化崩溃

基线树：`052ad4225634a7d30be839252ad0d71c5e6af423`。仅本工作区，本人实施，无子代理、外部编码服务、付费请求或 MOMO 启停。缓存、浏览器配置及临时文件均在 `work/build-cache/p13-optfix/`。

## 根因与修复

基线正式 Worker 的 `p13-optimize-stress.mjs --transparent-only` 退出 1，复现 `Cannot read properties of undefined (reading 'gradient')`。已在修复前增加回归，7 项中 5 项失败，包括同一个异常及优化异常直接阻断重建。

600 个透明小轮廓的诊断显示：2398 条路径的 ID 全部唯一。黑色外框的内腔与蓝色填面的外环可以有完全相同的 `d`；`mergeNearbyObjects` 的 `Map<d,path>` 后写覆盖前写，把蓝色绘制对象认作黑色内腔。具体误组：`part-text-1-silhouette-1919`（黑外框）与 `part-text-1-silhouette-1920`（蓝色绘制对象被误认的黑内腔）。因此实际色差被错拿的黑色路径绕过，绕向归一化后又无法按这两个 ID 找到两个独立外环，`compound` 为 `undefined`。

这不是整条透明图合并分支从未执行，也不是洞与外轮廓确实不存在。错误发生在同形异色环的归属。`optimize.ts` 现在用 `(role,color,gradient,d)` 查归属；不能形成复合对象的候选增加拒绝计数并跳过，原组保留。真实合法的透明外框仍能合并：精确矩形回归 4→3 对象，RGBA 逐字节相同；真实合成管线另测对象减少。渲染器无法唯一映射的同形多角色组仍保守拒绝，允许其他组继续。未改 `drawing.ts`、`render.ts` 或其他 worker 的渐变文件。

流水线在后处理边界捕获非取消异常（包括快照及结果大小检查），返回原 SVG、plan、parts、metrics；优化缓存与 compute 用浅副本，验收成功后才提交。失败记录为 `optimization.failure`，无需依赖失败阶段的 gzip 快照；候选校验、保存回开、切换函数兼容此记录。控件使用既有 `vr-hint` 灰色小字显示「结构优化未生效，已保留原结果」，不提供无效前后切换。`AbortError` 原样抛出。`types.ts` 仅同步该记录的两个字段（新增 failure、alternate 可选），无其他类型改造。

所有守门常量不变：近色 ΔE 4.5、逐对象 ΔE 6、MAE 增量 ≤1、深墨保留率 ≥95%；不放宽合并距离、轮廓容差、预算或最大 3 次收紧。

## 真实图实测

对象数按最终 SVG 的 path，锚点按 SVG 实际指令计数；MAE 为原尺寸、共同白衬底 RGB 的 0–255 平均绝对误差。每行的前后使用同一输入与选项。原始图片只读，不保存到证据目录。

| 素材 | 尺寸 | 对象前→后 | 锚点前→后 | MAE 前→后 |
|---|---|---:|---:|---:|
| 启航云形展板（真实透明） | 3840×1584 | 29→8 | 7064→686 | 9.352061→9.373191 |
| 秋日海报 | 407×709 | 125→37 | 4406→2018 | 9.712331→10.023932 |
| 新春竖牌与气球组合（真实透明） | 2192×3776 | 388→388 | 16884→16884 | 4.416254→4.416254 |
| 共创辉煌镂空相框（真实透明） | 2400×3456 | 18→10 | 1619→126 | 2.044227→2.043956 |

启航仍为 **8 对象 / 686 锚点**，秋日仍为 **37 / 2018**，与 W14 参考值完全相同；秋日两行文字各自成组、内腔、墨迹保留、移动、保存回开、冷/热会话局部再拟合及 SVG audit 全部通过。

气球和相框均使用 8 色、gradient:auto、layering:stacked、tolerance:1；启航沿用现有回归的 2 色设置，秋日沿用现有设置。三张真实透明图均经全尺寸像素扫描确认有 Alpha=0；气球为 542548 个全透明像素、7734444 个部分透明像素，相框分别为 2304930 / 5989470，二者最高 Alpha 为 254，无需伪造全不透明像素。扫描详见 alpha-scan.json。

**气球本轮没有优化收益。** 三次原有预算为 2.954545、1.477273、0.738636px；逐对象检查最初拒绝 16 / 38 / 38 条路径，退回相关对象后仍有 1 / 3 / 8 条未过检查，因此三轮都整稿保留原 SVG（字节相同，优化前后 MAE=0）。这是正常守门回退，未出现异常降级；诊断见 balloons-guard.json。气球关闭优化时已存在量化色带，主色与渐变识别未在本任务修改。相框优化前后互相比对 MAE 为 0.050814，透明内窗保留。

对比图从左到右为原图、关闭优化、自动优化：

- [气球组合](balloons-alpha-comparison.png)
- [镂空相框](frame-alpha-comparison.png)
- [启航](qihang-comparison.png)、[秋日](autumn-comparison.png)

## 验证

| 检查 | 结果 |
|---|---|
| 结构优化 + W17 异常/取消 + 颜色合并 | 42/42，退出 0 |
| 关闭优化与指定基线树对比 | 透明/不透明 × 挖空/叠放 4 组，退出 0；SVG 逐字节，plan/parts/metrics 一致（用时不作确定性比较） |
| 启航/秋日真实结构优化回归 | 退出 0，含全部既有门禁与回放检查 |
| 气球/相框原尺寸透明后处理 | 退出 0，原尺寸 MAE 守门通过，真实对象收益见上表 |
| 真实编辑器优化前后切换、退回、保存回开、分组移动、三主题 | 退出 0，无 pageerror |
| 注入真实优化栅格异常 → 候选 → 三主题提示 | 退出 0；原 SVG/指标不变，提示可见，11px、既有 text-2 颜色，无无效切换按钮 |
| tsc --noEmit | 退出 0 |
| npm run build -- --configLoader runner --outDir work/build-cache/p13-optfix/dist | 退出 0，仅既有大 chunk 提示 |
| 正式 Worker 600 轮廓透明/不透明 | 退出 0；禁止以异常降级冒充通过，run/M1 及完整几何与串行一致，透明变体覆盖 600 条底色承托 |

600 轮廓透明压力样本本轮保留 1800 对象 / 15600 锚点，三次收紧后未采用优化候选；没有异常降级。60 轮廓叠放合成图及真实相框、启航的对象减少独立证明透明优化实际生效。完整压力数字见 summary.json。

新增回归还覆盖：同形异色环不合并、透明外框安全合并 4→3 且 RGBA 完全一致、不能形成复合路径的组保留且其他安全组继续、透明合成图 180→2 对象 / 1560→300 锚点、模块故障桩抛 Error 或字符串、原缓存与 compute 不受半途修改污染、真实 gzip 压缩失败、失败记录持久化、关闭优化不进入异常桩、AbortError 向上传播。

无旧业务断言被放宽。既有 UI 脚本只将缓存/真实夹具路径改成可配置；压力脚本使用本任务端口和缓存，新增禁止异常降级冒充成功的断言。未启动 MOMO，界面均为隔离浏览器组件验收；未做原生桌面 GUI 验收。

指定的 docs/qa/p13/p13-integ/README.md 在本工作区及基线树中均不存在；使用任务给出的构建命令和现有压力脚本，不读取其他 worktree。

## 修改文件

- src/core/vectorRebuild/structured/optimize.ts：同形环归属、缺少复合对象时拒绝当前组。
- src/core/vectorRebuild/structured/pipeline.ts：可回退的后处理边界与缓存提交。
- src/core/vectorRebuild/structured/types.ts、src/core/vectorRebuild/structuredCandidate.ts：失败记录、无快照的校验与切换兼容。
- src/modules/canvas/VectorStructuredControls.tsx：灰色小字提示。
- scripts/p13-optimize-stress.mjs、scripts/vector-structure-optimize-utils.mjs、scripts/test-vector-structure-optimize-ui.mjs：任务缓存/端口/夹具可配置及压力断言。
- 新增 scripts/test-vector-structure-optimize-{fallback,alpha-real,off-baseline,fallback-ui}.mjs。
- 本证据目录：README、汇总/来源/实测 JSON 与少量 PNG；完整结果、SVG、构建产物、浏览器缓存仅在 work/build-cache/p13-optfix。

原有已编辑文件保持 CRLF；禁止触碰的 5 个渐变/渲染/绘制文件均与基线一致，SHA 与文件清单见 changes.json。未提交、未推送。

## 复跑

```powershell
$cache = Join-Path (Get-Location) 'work/build-cache/p13-optfix'
$env:TEMP=$cache; $env:TMP=$cache; $env:TMPDIR=$cache
$env:MOMO_QA_CACHE=$cache
$env:MOMO_QA_PORT='1477'
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_EVIDENCE=Join-Path (Get-Location) 'docs/qa/p13/p13-optfix'
npm run build -- --configLoader runner --outDir work/build-cache/p13-optfix/dist
$env:MOMO_QA_DIST=Join-Path $cache 'dist'
node scripts/p13-optimize-stress.mjs
node --test scripts/test-vector-structure-optimize-fallback.mjs scripts/test-vector-structure-optimize.mjs scripts/test-vector-color-merge.mjs
node scripts/test-vector-structure-optimize-real.mjs
node scripts/test-vector-structure-optimize-alpha-real.mjs
node scripts/test-vector-structure-optimize-off-baseline.mjs
node scripts/test-vector-structure-optimize-fallback-ui.mjs
$env:MOMO_QA_REAL_CACHE=$cache # autumn-compact.json 所在的真实回归缓存目录
node scripts/test-vector-structure-optimize-ui.mjs
```
