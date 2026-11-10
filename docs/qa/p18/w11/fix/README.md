# P18-W11 真实海报渐变误判修正

工作区 `G:/Project/momo-wt/p18-w11`。由本 worker 直接完成，未派发 Agent，未提交或推送，未改 Rust、未启动或重启 MOMO、未访问 AppData、未请求付费模型。原有未提交改动保留；本轮以任务白名单为边界。

**分区放大目前在这三类海报上没有收益。** 三张最终输出均退回同一次真实本地结果，解码后 RGBA 完全一致。建议后续在方式列表标为「实验」，或者暂不展示；本轮没有放宽任何既有门槛，也没有为采用分区而写样本特判。入口命名调整超出本轮精确白名单，交由主仓决定。

## 修正

- `segmentHybrid` 改为原尺寸逐像素 9×9 滑动窗：8 级量化后的前四主色覆盖至少 90%，主色拟合 RMS 不超过 2 级，并同时具有锐边支撑或大块纯色。删除低方差绕过少色拟合的分支。
- 对 5px 均值图在 32/64/128px 跨度上作五点一阶拟合，使用二阶残差排除浅渐变。整数化产生的零梯度、1 级抖动不会再把缓慢连续变化投票为纯色。
- 蒙版逐像素跟随内容边缘；在边界内羽化并保留本地支撑，画幅最外 2px 沿用本地，避免 SVG 画幅抗锯齿生成透明细边。斜边平移 3px 后，蒙版对应平移，差值小于 0.0001。
- `composeHybrid` 仍为纯函数，保留预乘 Alpha 和两端点原字节语义。新 `measureHybridArtifacts` 也是纯函数，正式 Worker 与离线脚本共用；旧平面区/全图 MAE、RMSE、腐蚀核心、Alpha 和接缝门槛均保留。
- 新守门比较最终合成与已完成的本地图。8/16px 多尺度块均值使用最大通道差；任意坐标扫描持续台阶，不依赖旧分区格点。排除本地已有锐边的 2px 抗锯齿支撑和透明隐藏 RGB。
- 回退仍直接复用本地图，不重复推理。结果摘要显示「接缝/色带/块边」等短原因，全部原因、数值和未执行项写入详情，避免长摘要遮住窄窗口里的详情入口。
- `p18-hybrid-real.mjs` 增加高清原稿 PSNR 硬门、三联裁切、分离大图与证据目录。高清原稿仅允许同宽、最多相差末行 1px；不缩放、移动或调色。PSNR 下降超过 0.3dB 时 CLI 退出 1，不能把工具退出 0 视为分区被采用。

### 新守门阈值与实测依据

代码注释和 `HYBRID_ARTIFACT_LIMITS` 保留阈值及依据。低频统计是多尺度窗口的加权覆盖统计，不是独立像素数量；边缘统计只计蒙版内原本平滑的邻接对。

| 项目 | 门槛 | 实测 |
| --- | --- | --- |
| 8/16px 低频最大通道均差 | 加权均值 ≤1.5；峰值 ≤12；均差 >3 的覆盖比例 ≤1% | 修正前启航：7.899 / 51.562 / 83.127%，拒绝 |
| 新增台阶 | 本地梯度 ≤2、新增差 ≥2.5、持续 ≥8px；占比 ≤0.2%、峰值 ≤8 | 单通道 3 级矩形：旧 MAE <1，低频均值 1.296，持续边占比 0.836%，由块边门拒绝 |
| 合成色带 | 同上，不使用样本名分支 | 正负 5 级红色横带：低频均值 3.940，拒绝；已有真实锐边抗锯齿通过 |
| 浅渐变 | 必须留给连续区 | 横向/纵向斜率 0.04、0.12、0.4，加 1 级抖动：平面占比均为 0；径向渐变通过 |

完整原始数据：[calibration/summary.json](calibration/summary.json)、[artifacts/summary.json](artifacts/summary.json)。修正前启航由本轮重新运行旧代码复现：PSNR 33.558573 dB，本地 38.243914 dB，下降 4.685341 dB；新守门对该旧结果明确拒绝。

## 三张真实数据与看图结论

真实本地图来自用户复制到工作区的 P14 Rust 新管线输出；本轮只读这些 PNG，没有运行 Rust 或用最近邻冒充真实本地结果。原图、本地图、高清原稿的路径、尺寸、SHA-256 均在各自 `report.json`。

| 图 | 平面占比：修正前 → 修正后 | 最终路线与原因 | 看图结论 |
| --- | --- | --- | --- |
| 毕业海报 | 50.834% → 0.00658% | 不足 5%，直接采用本地，不执行矢量/合成守门 | 天空连续、铭牌与箱体没有新增色块；卡片细字保持本地结果。源图细字不可辨识，不宣称文字可读性通过 |
| 秋日海报 | 60.978% → 28.056% | 退回本地；接缝峰值 82>48，低频均值 2.579>1.5、峰值 152>12、超差覆盖 19.002%>1%，新增块边峰值 23>8 | 「秋日」笔画、米色背景和框外纯白区与本地一致；蒙版沿画框/文字/花卉轮廓细化，未保留旧 16px 棋盘格。候选未采用 |
| 启航 | 53.083% → 0.99806% | 不足 5%，直接采用本地，不执行矢量/合成守门 | 天空大部分为连续区，白色主要留在外侧近纯黑区。渐变裁切中没有旧分区新增的矩形块和横带，最终与本地逐字节相同 |

启航高清原稿 3840×1584，只裁去原稿最后一行，与输出 3840×1583 左上对齐。8-bit RGB 全图 PSNR：**本地 38.243914 dB，最终分区 38.243914 dB，下降 0 dB，满足最多下降 0.3 dB 的硬指标**。MSE 均为 9.7429156138。毕业和秋日没有高清原稿，不报告它们相对高清原稿的 PSNR。

每一张都已人工看过以下三联图和蒙版；中列是真实本地结果，右列是最终分区结果，退回时明确标注。毕业/秋日的左列为输入源图放大查看；启航左列为高清原稿。启航夹具本身没有文字，不能凭空提供文字质量验收；其 `text` 裁切明确标为「此源无文字，以外轮廓作细边参考」。

| 图 | 文字或细节 | 渐变 | 平面候选 | 蒙版与报告 |
| --- | --- | --- | --- | --- |
| 毕业 | [卡片细字](real/graduation/crop-text.png) | [天空](real/graduation/crop-gradient.png) | [铭牌](real/graduation/crop-flat.png) | [原尺寸蒙版](real/graduation/mask.png)、[报告](real/graduation/report.json) |
| 秋日 | [秋日](real/autumn/crop-text.png) | [米色背景](real/autumn/crop-gradient.png) | [纯白区](real/autumn/crop-flat.png) | [原尺寸蒙版](real/autumn/mask.png)、[报告](real/autumn/report.json) |
| 启航 | [外轮廓，无文字](real/qihang/crop-text.png) | [红紫蓝渐变](real/qihang/crop-gradient.png) | [近黑平面](real/qihang/crop-flat.png) | [原尺寸蒙版](real/qihang/mask.png)、[报告与 PSNR](real/qihang/report.json) |

## 界面与入口

现有「超清放大 → 方式 → 分区放大」入口不变。结果摘要显示采用/回退和短原因；点击「分区详情 · 查看蒙版」或悬停查看全部指标。平面不足 5% 时，未执行的指标明确写为未执行，不伪报通过。

本轮没有修改控件位置、样式、方式清单或 `runner.ts`；仅核心返回的报告文案变化，并验证既有组件能展示新原因。遵照本次精确白名单，使用说明写在本记录，未另改 `docs/使用说明/` 或界面文件。建议主仓后续统一补上「实验」标记及对应正式使用说明。

真实组件加载秋日实测报告，原生 IPC 与模型均为离线桩：
[云白](runtime/hybrid-artifact-fallback-light.png)、[深空蓝](runtime/hybrid-artifact-fallback-dark.png)、[深邃黑](runtime/hybrid-artifact-fallback-black.png)、[760px 窄窗口](runtime/hybrid-artifact-fallback-narrow.png)。均已人工查看；浮层和底栏未超出视口，低频/块边原因可见，详情可滚动。不是原生桌面 GUI 验收。

运行该实图报告的界面附加用例时设 `MOMO_QA_REAL_HYBRID_REPORT=docs/qa/p18/w11/fix/real/autumn/report.json`，再运行 runtime 脚本；未设置时只跑原有离线桩用例。Worker 脚本缺省读取 `work/build-cache/p18-w11fix/dist`，先执行本页的正式构建命令，避免读取上一轮旧 Worker；也可用 `MOMO_QA_DIST` 显式指定。

## 本轮修改文件

- `src/core/enhanceHybrid.ts`：分区、纯守门、Worker 指标与回退摘要。
- `scripts/test-enhance-hybrid-artifacts.mjs`：新增 8 项纯函数/隔离管线测试。
- `scripts/test-enhance-hybrid-real-cli.mjs`：新增 2 项验收 CLI 硬门测试，合成数据单独标注。
- `scripts/test-enhance-hybrid-worker.mjs`：正式构建 Worker 的新守门与纯函数结果一致。
- `scripts/test-enhance-hybrid-runtime.mjs`：加载实图报告的三主题/窄窗口验证。
- `scripts/p18-hybrid-real.mjs`：PSNR、三处三联裁切、分离大图目录。
- `docs/qa/p18/w11/README.md` 与本 `fix/`：本轮状态、报告和截图。

`enhanceVector.ts`、`runner.ts`、types、既有 UI 和正式使用说明中的上一轮改动均保留；与本轮开始后的保全哈希核验一致。

## 检查与复现

各命令的实际日志和退出码在同名子目录 `command.log` / `command-result.json`。总表见 [summary.json](summary.json)。业务断言仅跑本任务相关项，没有运行整套业务回归。

| 检查 | 退出码与范围 |
| --- | --- |
| `node scripts/test-enhance-hybrid-artifacts.mjs` | 0，8/8 |
| `node scripts/test-enhance-hybrid.mjs` | 0，12/12，原断言未放宽 |
| `node scripts/test-enhance-hybrid-real-cli.mjs` | 0，2/2；正确场景子进程退出 0，故意低于原稿的场景子进程退出 1，证明硬门会失败 |
| `node scripts/test-enhance-hybrid-runtime.mjs` | 0，11/11；含真实回退报告四种布局 |
| `node scripts/test-enhance-hybrid-worker.mjs` | 0，5/5；读取本轮正式构建，含取消 |
| `node scripts/p18-hybrid-real.mjs ...` | 三张均 0；全部 `usedLocal:true`，不是三张采用成功 |
| `npx tsc --noEmit` | 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p18-w11fix/dist` | 0；仅有既有分块体积/动静态导入提示 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0；157 项通过、0 项失败、19 项不支持、11 项部分覆盖；最终记录见 `bundle-final/command-result.json`，只查打包，不执行真实 OCR/显卡或业务断言 |

```powershell
$env:TEMP = "$PWD/work/build-cache/p18-w11fix/recheck"
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
$env:MOMO_QA_CACHE = $env:TEMP
$env:MOMO_QA_EVIDENCE = "$PWD/docs/qa/p18/w11/fix/recheck"
node scripts/p18-hybrid-real.mjs --source work/build-cache/p14/upscale-fixtures/09-qihang-1024.jpg --local work/build-cache/p14/upscale-results/new/09-qihang-1024.png --gt work/build-cache/p14/upscale-fixtures/gt/09-qihang-gt.png --regions docs/qa/p18/w11/fix/real/qihang/regions.json --out docs/qa/p18/w11/fix/recheck --pixel-out work/build-cache/p18-w11fix/recheck
```

所有临时文件、构建、浏览器隔离目录均在本工作区 G 盘。QA 使用 1730–1739；浏览器测试是 headless 进程内路由，没有控制用户桌面。证据目录不保存三张重复的全尺寸本地图，大图输出独立位于 `work/build-cache/p18-w11fix/real/<样本>/output.png`；它们是可重现的本地副本，源输入保留在 P14 夹具目录。

清理未完成：已对本轮临时目录做绝对路径、目录归属和重解析点检查的删除命令，被自动审批审核以 `blocked by policy` 拒绝，进程未启动。没有换命令、工具或权限模式绕过；`work/build-cache/p18-w11fix` 全部保留。详情见 [cleanup.json](cleanup.json)。主仓后续清理时保留 Worker 脚本直接读取的 `dist` 和用户要求的 `real` 三张最终输出。

未做：真实 GPU/ComfyUI/OCR、付费请求、原生桌面体验、整套业务回归。Claude 合入主仓后按总门禁跑一次整套回归，并在原生桌面复核结果摘要、蒙版详情和取消；不需要为本修正重跑 Rust 或付费出图。
