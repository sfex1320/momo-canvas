# V2：结构化 SVG 的对象层级与多余黑边

本轮在主工作区直接实施，保留 V1 和此前未提交改动；没有委派、提交、推送、建分支或 worktree，没有启动、重启、刷新或终止 MOMO/Vite/Tauri。没有 Rust 改动或真实收费调用。临时文件和构建均使用项目 G 盘目录。

## 复现与确切根因

实际运行 `duck-192.png`、`duck-2880.png` 和原始 `转矢量测试/画板 1–3.png`，未降采样。每张覆盖无部件识别的 CPU 路线和隔离单部件前景掩码路线；另有既存本机三图多部件掩码及人工校对的 parity 回归。

1. **眼睛实际属于黑底。** 修复前 `drawing.ts` 把整个部件的 `mask` 铺为黑色 `silhouette`，包括彩色身体下方；再盖上有孔的黄色等色面。眼睛等黑色区域由这些色面的 evenodd 孔洞露出同一个黑底，并非各自独立对象。拖黑色外轮廓，实际上是在拖覆盖整只鸭子的同一黑色对象，眼睛也在这个对象上。
2. **又按颜色把分离的轮廓拼接。** 旧 `render.ts` 的 `fills`、`strokes` Map 将同角色同颜色的所有 `d` 拼成一个 `<path fill-rule="evenodd">`。例如白贴纸与眼高光可进入同一条复合路径；没有逐连通元素的选择边界。evenodd 本身没有错，错误是把无关外环并入同一对象。
3. **额外黑线不是 SVG 的 stroke。** 大部分路径实际是 `fill`，`stroke="none"`。铺满部件的黑底从拟合后略收缩的白色、腮红等色面边缘露出来，形成白贴纸外圈和无描边色块的假黑边。原始主色标签没有腮红黑圈；不能把问题归咎于 Illustrator 自动添加描边。
4. **存储进一步抹平结构。** `compactResultParts` 用正则截取 `<g>…</g>` 中的路径，丢弃对象名称、角色；新增子组后这种非递归截取还会漏画。旧 `structuredSvg` 仅输出部件组，偏移用 `translate`。

修复点：`src/core/vectorRebuild/structured/drawing.ts:59`、`structured/render.ts:7`、`structured/svgObjects.ts:38`、`structuredCandidate.ts:29` 与 `:157`。修复前的三个源文件快照在 `work/build-cache/svg-structure/before-src/`；完整原始复现见 `baseline-samples.log` 和 `baseline-boards.log`。最初较宽的白环统计包括邻近合法抗锯齿，不能与最终排除了原墨迹的环带口径混用。

## 最终行为与兼容

- 普通部件按真实主色像素生成填色与墨迹；黑色不再承担整块材料底色。墨迹仍保留可变宽区域的真实双侧轮廓。
- 有多个语义部件及隐藏补全时，添加独立白色材料底形遮挡下层推断；它不是黑底或蒙版。只有一个部件时不增加此底形。
- 黑线跨像素归属边界时，仅在**原图已判为黑色的像素内部**搭接 2px，避免两条抗锯齿边在原黑线内部透底；不向白色、彩色或透明区膨胀黑线。
- 内部色面交界使用 0.2px 向外偏置减少透底暗缝；外部 Alpha 边界使用原偏置，单侧 0.3px 约束仍执行。抗锯齿 Alpha 并不逐像素等于位图，Alpha 差异在汇总中独立列出，不冒充无损像素复制。
- 透明图稿在距外部边界至少 1.5px 的原有内区增加主色承托；彩色承托排除源白色，保留白贴纸和高光。源外边界超过 98% 为白色时保留独立白贴纸底形，覆盖率读取源 Alpha，始终置底。已有材料底形不重复叠加同色底形，避免 evenodd 抵消。孔洞仍来自原部件掩码。
- 新 `interiorPaint.ts` 仅为承托采用安全折线，实测双向及两侧偏差≤0.27px，记录真实转角；可见轮廓继续使用原曲线拟合器。新增透明部件重拟合/持久化及正式并行 Worker 的承托用例。
- 同色轮廓按包含树拆成“独立外环 + 自身直接孔洞”；孔内的独立岛另成对象。绝不把两只眼睛、外轮廓或不同高光并为同一条复合路径。
- `<g>` 为部件及连续的白底形/填色/线条层；每个对象有唯一、XML 合法、可读中文 `id`。几何路线使用颜色和连通元素名称，不虚构眼睛/嘴等语义识别结果。`data-part-id` 保留原稳定部件 ID。
- 普通可见填色在下、实际墨迹在上；鞋带逐根顺序、联结口沿及隐藏补全次序保留。没有 mask、clipPath、use、外链位图或 transform；偏移展开到绝对坐标。
- `drawingPaints` 同时供引擎与持久化使用，不再解析嵌套 SVG 获取绘制数据。`structuredPng` 继续读取同一绘制列表，没有另建预览算法。
- 原图透明时不添加纸张，真实白色图案保留；原图白纸背景仍可为白纸，不强制把所有白色变透明（T2 合同）。
- 旧 schemaVersion 1 草稿仍可读取、显示、移动和导出；新增 `base-face` 角色为兼容性白名单扩展。旧草稿已有的黑底几何不会被静默改写；**需要重新结构化重绘，才能消除旧稿已经生成的假黑边**。仅重新下载旧稿只能获得对象拆分和绝对坐标，不会重新识别源像素。旧回放指纹不匹配时继续拒绝覆盖原草稿。

## 验证入口与证据

全部命令在 `G:/Project/momo智能画布` 执行，`TEMP/TMP/TMPDIR=G:/Project/momo智能画布/work/build-cache/tmp`。

| 命令 | 检查内容 | 证据 |
| --- | --- | --- |
| `npx tsc --noEmit` | 全项目类型检查 | `tsc.log` |
| `npm run build` | tsc + 正式 Vite 前端/Worker 构建 | `build.log` |
| `node scripts/test-vector-structured-{unit,panel,i3b,manual,refit,joints,corrections,automatic,parallel-fit,client,checkpoint,perf,width-perf}.mjs`（分别执行） | 36 单元断言、移动像素等价、旧稿、手动编辑、45 组部件调节、联结/校对/自动、并行、恢复、V1 数值与性能合同 | `final-*.log` |
| `node scripts/test-vector-structured-parallel-chrome.mjs` | 非透明原用例 + 新增透明承托用例；本次正式 Worker 与 Chrome 串行实现完整几何、SVG、M1 字节一致 | `test-parallel-chrome-final.log` |
| `node scripts/test-vector-structured-parity.mjs` | 三图部件/z/鞋带不变、单侧限制、隐藏补全不改变可见像素、固定 V2 几何指纹和不回退质量门 | `parity.log`、`semantic-baseline.json` |
| `node scripts/test-vector-alpha.mjs` | 透明、孔洞、白图案、半透明边与输入像素安全 | `final-alpha.log` |
| `node scripts/test-vector-svg-structure.mjs` | 8 组新断言：孔洞归属、真实两眼与外轮廓独立、旧稿/绝对坐标、名称碰撞、无描边腮红、Alpha不回退、安全折线及透明重拟合 | `objects.log` |
| `node scripts/qa/svg-structure.mjs --baseline` | 原尺寸修复前实际引擎；后续基线复跑可读取修复前只读快照 | `baseline-samples.log`、`before-metrics.json` |
| `node scripts/qa/svg-structure.mjs --only=duck-192,board-1,board-2,board-3` | 4 张图 CPU + 隔离掩码，独立渲染、回读、XML、质量门 | `after-boards.log`、`quick.log`、`after-masks-final.log`及每样本 metrics |
| `node scripts/qa/svg-structure.mjs --only=duck-2880 --cpu` / `--mask` | 2880² 原尺寸两路线 | `after-2880-final.log`、`after-2880-mask.log` |
| `node scripts/qa/svg-structure-summary.mjs --refresh-svg` | 用真实缓存候选按最终命名规则导出，并断言重导出前后像素不变；独立比对 PNG、Python XML、黑白衬底 RGB、Alpha、核心漏黑/多黑及白贴纸环带 | `summary.log`、`summary.json` |
| `node scripts/qa/svg-structure-browser.mjs` | 既有 Vite 上实际 SVG 的 3 背景 × 1024/1280/1440 截图 | `browser.log`、`preview-*.png` |

Python XML 断言使用运行时自带 Python 标准库 `xml.etree.ElementTree`，不依赖产品正则。独立栅格化使用仓库已有 `@napi-rs/canvas`。源图与导出 SVG 都参与实际渲染，不使用模型桩图。

`*-core-diff.png`：红为核心漏黑，蓝为核心多黑。`*-rgba-diff.png`：白衬 RGB 绝对差放大 4 倍，A 固定 255，仅为观察差异，并非原始 RGBA 四通道差。黑衬 RGB 与 Alpha 绝对差均在 `summary.json` 单列。环带口径为：源纯白 RGB>235、Alpha≥200、离外部前景边界≤max(3,width/192)px，并离原墨迹>1px；要求黑色覆盖为 0。

验收采用任务指定的**核心**黑像素口径；完整旧边界口径也保留在每样本 metrics 中。小黄鸭 `renderMissingBlackPixels`（包含抗锯齿混色）192px 为 9→61，2880px 为 2384→4907，这一旧边界判黑计数未下降，不能称为逐像素无损或该计数改善。对应核心漏黑均为 0，黑白衬 RGB 与 Alpha 的实际误差均下降，主笔画保留见实际图和对象测试。

`preview.html` 和九张截图是**浏览器隔离产物预览**，不是 MOMO 原生 GUI，也不是产品主题界面改动。该任务没有 UI 组件或样式改动。

## 有意更新的既有断言

1. `test-vector-structured-unit.mjs`：只统计带 `data-part-id` 的部件组，允许内部填色/线条组；原来的黑分隔线断言改为真实墨迹在色面之后绘制，仍实测分隔处为黑色。补全 fixture 所需的 `white/parts` 字段，没有降低像素断言。
2. `test-vector-structured-panel.mjs`：删除要求出现 `translate(12 5)` 的实现断言；改为无 transform，并与独立 SVG 渲染器执行同一 translate 的结果逐像素一致。
3. `test-vector-structured-parity.mjs`：全包黑底改为真实墨迹、增加材料底形与内色界搭接，原非联结几何/P2c 锚点不再是本轮正确行为。三图的新每部件完整 `paths` SHA-256、锚点、核心指标和 MAE 固定在 `semantic-baseline.json`；保留 P2c 部件/z/逐根鞋带几何、单侧约束、隐藏补全可见像素、0.005 质量门，新增对旧 I3b **漏黑像素、多黑像素、MAE均不得上升**的门。`--record-v2` 也必须先通过这些门才可记录。
4. 旧 `docs/qa/vector-structured-i3b/baseline.json` 和 V1 `scripts/fixtures/vector-structured-{perf,width-perf}.json` 没有修改。拟合器、线宽公式、源主色分类和核心指标分母没有修改；V1 数值指纹仍跑原断言。
5. `test-vector-structured-parallel-chrome.mjs` 保留原非透明用例，额外加入透明彩色内区承托，串行/正式并行 run 与 M1 仍须完整字节一致，没有降低断言。

初次结构 RED 见 `red-structure.log`；深色衬底色界的 RED 见 `red-color-seam.log`。`probe-*.log` 与 `parity-first.log` 等为调查中间结果，不是最终通过证据。一次 Chrome 并行失败来自正式 Worker 构建落后于源码；重新构建后执行最终脚本通过，没有改一致性断言。

## Illustrator 与其他未验证项

**未验证（需在 Illustrator 手动打开）**：注册表有 Illustrator.Application，运行中存在 Illustrator 进程，但只读 COM 检查未能取得实例，随后 COM 激活返回 `0x80080005 CO_E_SERVER_EXEC_FAILURE`；已有实例查询为 `0x800401E3 MK_E_UNAVAILABLE`。见 `illustrator.log`。没有得到文档对象，没有保存 AI、修改用户文档或得到可用的原生图层统计。`svg-structure-illustrator.ps1` 仅为可复跑的只读统计入口，不把脚本存在当作原生通过。

手动核对：

1. 打开 `duck-192-cpu-after.svg`（也可打开 2880 版），展开图层面板，检查部件/白色底形/填色/线条编组及中文对象名。
2. 用直接选择工具只选外轮廓黑色路径并移动；两眼、嘴、腮红和独立翅膀线留在原位，再撤销。不要使用选择整个部件组的黑箭头操作来判断路径独立性。
3. 分别选择两眼、高光及腮红；高光是白色独立对象，黑眼自身的孔洞仍可保留为复合路径；不应存在一条同时含外轮廓和两眼的复合路径。
4. 在透明网格、黑底和白底下放大看贴纸外缘、两腮；没有黑色外圈，腮红对象没有黑色 stroke。白贴纸是独立白色填充路径。
5. 可自行另存 AI 后回开检查二次编辑；本轮**未验证 AI 另存回开**。本轮也**未验证 MOMO 原生 GUI**，前端构建通过不等于原生验收或发行版已更新。

## 本轮改动文件

生产代码仅 `src/core/vectorRebuild/structured/drawing.ts`、`structured/render.ts`、新增 `structured/svgObjects.ts` 和 `structured/interiorPaint.ts`、`structuredCandidate.ts`；没有修改 `structuredRender.ts`、`structuredEditing.ts` 或 Rust。

测试修改 `scripts/test-vector-structured-unit.mjs`、`test-vector-structured-panel.mjs`、`test-vector-structured-parity.mjs`、`test-vector-structured-parallel-chrome.mjs`，新增 `test-vector-svg-structure.mjs`。新增 QA 入口 `scripts/qa/svg-structure.mjs`、`svg-structure-xml.py`、`svg-structure-summary.mjs`、`svg-structure-browser.mjs`、`svg-structure-illustrator.ps1`。本目录保存报告、固定指纹、日志、真实 SVG/PNG、差异图和截图。构建产物在 `dist/`，中间产物在 `work/build-cache/svg-structure/` 和既有测试缓存中；均未提交。

<!-- FINAL-METRICS -->

## 最终量化结果

全部 10 个原尺寸双路线样本的核心漏黑、多黑、白衬 RGB、黑衬 RGB、Alpha MAE 均通过对修复前的不回退门，跨元素复合路径为 0；小黄鸭白贴纸环带黑色覆盖均为 0。

路径数含原图本来不透明时的纸张。MAE 为 0–255 量纲。

| 样本/路线 | path 前→后 | 核心漏黑 前→后 | 核心多黑 前→后 | 白衬 RGB MAE 前→后 | 黑衬 RGB MAE 前→后 | Alpha MAE 前→后 | 环带黑像素 前→后 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| duck-192-cpu | 6→19 | 0→0 | 3→0 | 5.2164→2.9425 | 4.6225→3.2535 | 1.6654→1.0595 | 11/1083→0/1083 |
| duck-192-mask | 6→19 | 0→0 | 3→0 | 5.2164→2.9425 | 4.6225→3.2535 | 1.6654→1.0595 | 11/1083→0/1083 |
| duck-2880-cpu | 7→69 | 0→0 | 152→0 | 1.0476→0.8216 | 0.9663→0.8655 | 0.7077→0.6740 | 263/141644→0/141644 |
| duck-2880-mask | 7→69 | 0→0 | 152→0 | 1.0476→0.8216 | 0.9663→0.8655 | 0.7077→0.6740 | 263/141644→0/141644 |
| board-1-cpu | 15→125 | 2→0 | 88→0 | 2.0143→1.7543 | 2.0143→1.7543 | 0.0000→0.0000 | 0/13520→0/13520 |
| board-1-mask | 5→107 | 0→0 | 88→0 | 1.9248→1.7432 | 1.9248→1.7432 | 0.0000→0.0000 | 0/13520→0/13520 |
| board-2-cpu | 8→106 | 0→0 | 47→0 | 2.6355→2.3674 | 2.6355→2.3674 | 0.0000→0.0000 | 0/13520→0/13520 |
| board-2-mask | 5→106 | 0→0 | 47→0 | 2.5463→2.3674 | 2.5463→2.3674 | 0.0000→0.0000 | 0/13520→0/13520 |
| board-3-cpu | 8→95 | 0→0 | 172→0 | 2.3447→2.0477 | 2.3447→2.0477 | 0.0000→0.0000 | 0/13520→0/13520 |
| board-3-mask | 5→95 | 0→0 | 172→0 | 2.2688→2.0477 | 2.2688→2.0477 | 0.0000→0.0000 | 0/13520→0/13520 |

2880² 最终 CPU/单掩码实跑约 744/743 秒；没有缩图、限时冒充通过或宣称达到 30 秒性能目标。

### 真实多部件掩码 parity

| 图 | 部件/z | 鞋带根数 | 核心漏黑 | 核心多黑 | 旧 I3b MAE→新 MAE | 新 SVG path/组 |
| --- | --- | --- | --- | --- | --- | --- |
| 画板 1 | 14，原序不变 | 20 | 0 | 2 | 2.045325→1.815964 | 253/58 |
| 画板 2 | 15，原序不变 | 19 | 0 | 2 | 2.644144→2.408138 | 218/62 |
| 画板 3 | 14，原序不变 | 16 | 0 | 3 | 2.360319→2.088245 | 178/58 |

三份实际可导入导出文件为 `semantic-board-1.svg`、`semantic-board-2.svg`、`semantic-board-3.svg`。独立 XML 统计见 `semantic-structure-counts.json`；这些是 XML 统计，不是 Illustrator 原生统计。

### 每部件指纹变更说明

新每部件完整路径 SHA 固定在 `semantic-baseline.json`。普通部件的源几何改为真实主色/墨迹、增加材料底形和色界搭接，所以以下旧点数/几何指纹有意替换；不是放宽质量门。鞋带的原 P2c 逐根完整锚点/分段断言仍保留。

| 图 | 部件 ID | 旧 I3b 锚点→新锚点 | 原因 |
| --- | --- | --- | --- |
| 画板 1 | part-body-1 | 83→178 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-leg-1 | 138→212 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-leg-2 | 59→73 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-arm-1 | 116→205 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-arm-2 | 173→241 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-sock-1 | 236→275 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-sock-2 | 176→203 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-hand-1 | 138→178 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-hand-2 | 150→202 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-shoe-1 | 184→234 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-shoe-2 | 374→423 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 1 | part-shoelace-1 | 215→215 | 逐根鞋带几何保留；仅 SVG 对象容器改变 |
| 画板 1 | part-shoelace-inferred-part-shoe-2 | 148→148 | 逐根鞋带几何保留；仅 SVG 对象容器改变 |
| 画板 1 | part-text-1 | 916→1551 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-body-1 | 318→278 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-leg-1 | 62→76 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-leg-2 | 86→114 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-arm-1 | 46→61 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-arm-2 | 134→171 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-sock-1 | 185→194 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-sock-2 | 166→185 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-hand-1 | 125→143 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-hand-2 | 147→190 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-shoe-1 | 193→199 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-shoe-2 | 201→212 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-shoelace-1 | 206→206 | 逐根鞋带几何保留；仅 SVG 对象容器改变 |
| 画板 2 | part-shoelace-2 | 249→249 | 逐根鞋带几何保留；仅 SVG 对象容器改变 |
| 画板 2 | part-text-1 | 740→1074 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 2 | part-decoration-1 | 63→95 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-body-3 | 476→648 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-leg-1 | 76→105 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-leg-2 | 60→70 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-arm-1 | 49→61 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-arm-2 | 56→72 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-sock-1 | 133→153 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-sock-2 | 150→167 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-hand-1 | 112→171 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-hand-2 | 98→144 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-shoe-1 | 202→223 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-shoe-2 | 189→208 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |
| 画板 3 | part-shoelace-1 | 206→206 | 逐根鞋带几何保留；仅 SVG 对象容器改变 |
| 画板 3 | part-shoelace-2 | 214→214 | 逐根鞋带几何保留；仅 SVG 对象容器改变 |
| 画板 3 | part-text-1 | 509→758 | 真实主色/墨迹替代黑底，重建色界和材料底形，固定新完整路径 SHA |

## V2b 审计契约修复

### 复现与 V2 初版遗漏

V2 初版增加了结构属性，却没有同步 `svgAudit.ts` 的元素属性允许表；原先 `g` 仅允许 `data-part/data-z`，`path` 不允许这些 data 属性。真实产品 `runner.ts:180` 因而报 `结构化SVG校验失败：不允许属性data-part-id`，页面的 `structuredAdjustReady` 不会就绪。导出、应用和输出也共用该审计。V2 的对象/像素测试和 `preview.html` 只验证几何与栅格化，没有执行这一生产审计链路；此前这些测试通过不能证明产品生成可用。

修复前在现有 Vite `http://[::1]:1430` 复现了相同 PAGEERROR，见 [baseline-runner.log](v2b/baseline-runner.log)、[baseline-runner.json](v2b/baseline-runner.json) 和 [baseline-runner.png](v2b/baseline-runner.png)。先新增真实 Chromium DOM 审计测试再修改生产代码，RED 记录在 [red-audit.log](v2b/red-audit.log)：真实画板候选被拒，另发现旧 `data-part` 会接受实体解码后的尖括号。没有靠等待超时认定修复成功。

### 选择 A 及精确契约

采用 A：保留结构属性与 Illustrator 所需的中文 `id`，使审计契约匹配 V2 生产者。B 会要求改动全部读取者、旧稿和鞋带关系，扩大此次返工风险；本次不改 V2 几何、路径命名、渲染或结构化存储规则。

- `g` 在旧 `data-part/data-z` 上，仅增加 `data-part-id`、`data-parent-shoe`、`data-layer`。
- `path` 仅增加 `data-element`、`data-role`、`data-source-path`、`data-lace-index`、`data-over`、`data-under`。其它元素不开放这些属性，未知 `data-x` 仍拒绝；没有属性名通配放行。
- 所有获准 data 值最长 256 个 UTF-16 单元，实体解码后不得含 `<>`、C0/C1 控制字符或任何 `url(...)`；继续走原 `checkValue` 的反斜杠、外部协议和 `//` 检查。
- `data-lace-index` 须为十进制非负安全整数；`data-over/under` 须为空串（无交叉）或由空格分隔的 ID 列表，支持中文名称，不接受逗号、路径或控制分隔符。它们是结构化路径的标识，不当作 SVG 绘图引用强行要求存在同名对象。
- `auditSvg` 原有的完整解析、元数据/注释剥离、序列化与再审计流程不变；`id` 与获准 data 属性均保留。新增数据值限制没有放宽任何原审计规则。

### 结构 SVG 入口盘点

| 入口 | 实际生产/消费链 | 验证方式 |
| --- | --- | --- |
| 首次生成 | `structured/pipeline.ts:78` → `render.ts:21` 的 `layeredSvg`；runner 经 `compactStructuredResult` → `structuredCandidate.ts:157` 的 `structuredSvg` → `runner.ts:180` 审计 | 新审计回归实际引擎 + 浏览器点击生成，真实 Worker/runner |
| 部件调节/重拟合 | `structured/refit.ts:93/121` → `layeredSvg/structuredSvg`；面板 `:717` → `persistStructured(:702)` | 新审计回归、既有 refit、连续三次 structured-adjust |
| 手动编辑、移动、改名、调层 | `structured/manual.ts` / `structuredCandidate.ts:204/208/215` → 面板 `persistStructured(:702)` → 同一 `structuredSvg` | 新审计回归覆盖手动几何/移动/改名；既有 manual/panel 用例和调层的共用序列化调用链 |
| 旧稿读取/名称迁移 | `draft.ts:231–242` 先核原结构与 SVG，再按显示名称重建 `structuredSvg`；schemaVersion 1 保留 | 新审计回归往返、panel/core、vector-slim 的历史候选导出/输出 |
| 撤销/重做与候选历史 | `travelPartMove(:222)` 恢复结构快照，再走 `persistStructured`；旧候选选择直接读保留 SVG | 新审计回归、structured-adjust 的部件历史、浏览器 boardStore 复制撤销/重做 |
| 普通 SVG 导出 | 面板 `:767` 调 `auditSvg(candidate.svg)`，下载审计后的 SVG | 真实生成后不点取消预览，立即点击 SVG 下载，逐字节核对候选 |
| 文字转曲副本导出 | 面板 `:767` 改读 `candidate.outlineSvg`，仍用相同审计；结构化引擎本身未生成该可选槽 | 新 QA 隔离填入 V2 SVG，实际菜单下载并核对；不声称验证字体转曲生成 |
| 应用到原图/输出卫星节点 | 面板 `:663` → `apply.ts:37` 审计；`replace/new-node` 共用此审计后执行各自事务 | 真实浏览器输出卫星节点、原图完整不变；浏览器替换门禁与既有生命周期隔离协议分别验证 |
| 复制节点/粘贴 | `SmartCanvas.tsx:696/1393` → `boardStore.cloneNodes(:1721)` 复制候选原文；系统粘贴 `SmartCanvas.tsx:858` 只接受媒体或文本，没有另一套结构 SVG 生成器 | 浏览器真实复制输出节点、boardStore 撤销/重做后重新执行生产审计；复制后的草稿归属仍由既有打开逻辑处理 |
| 原图/版本变更 | `store.ts:103` 保留旧草稿历史；更换源图触发既有归属/哈希守卫，不重写旧 SVG | 既有 lifecycle/checkpoint；没有独立的结构 SVG 版本转码器 |

### 新增回归与浏览器证据

新增 `scripts/test-vector-svg-audit.mjs`，在 Chromium 原生 DOMParser/XMLSerializer 中执行未替换的生产 `auditSvg`。11 份真实候选包括 duck-192 CPU/掩码、画板 1–3 CPU/掩码，以及三份 `semantic-board-*.svg`；审计成功，二次审计成功，全部路径 d、路径数量和所有 `id/data-*` 的元素位置、名称、值完全一致。路径数量依次为 `125/107/106/106/95/95/19/19/253/218/178`，逐份记录见 [audit-results.json](v2b/audit-results.json)。另实际执行九个生成/编辑/持久化入口的审计。

反例覆盖错误元素上的获准属性、未知 `data-x`，以及每个精确 data 名称上的 `javascript:`、外链/内链 `url(...)`、`https:`、`//`、解码后的尖括号、换行/制表/C1 字符、257 长度；索引非整数/负数/非安全整数和错误关系列表也全部拒绝。合法的 256 长度、中文 id 和空关系列表通过。日志见 [audit.log](v2b/audit.log)。既有 `test-vector-svg-structure.mjs` 的几何/像素断言未改。

新增 `scripts/qa/vector-svg-audit-flow.mjs` 使用现有 Vite，在独立浏览器上下文加载真实 React 面板：点击生成 → 不点取消预览直接导出 SVG → 输出卫星节点。核对下载与保存候选逐字节一致，输出节点拥有同一 SVG、独立草稿身份及连线，原节点 data 完整不变；真实复制节点和撤销/重做后 SVG 仍一致并通过审计。还实际验证 `outlineSvg` 可选槽的导出菜单和浏览器替换门禁。最终 [flow-results.json](v2b/flow-results.json) 的 PAGEERROR 为空，产物为 [flow-export.svg](v2b/flow-export.svg)、[flow-output-draft.json](v2b/flow-output-draft.json)、[flow-outline-slot.svg](v2b/flow-outline-slot.svg)。

截图 `v2b/flow-{light,dark,black}-{1024,1280,1440}.png` 共九张，已逐张查看，三主题与三个宽度的预览、质量卡片和固定底栏显示正常。本次没有 UI 或样式源文件改动。QA 编写期间的 `flow-failure.*` 为错误模块路径/外部保存后未重挂面板的测试准备记录；最终通过证据以 `flow.log/flow-results.json` 为准，这些准备问题未通过修改生产组件处理。

### V2b 改动边界与未验证项

生产代码仅修改 `src/core/vectorRebuild/svgAudit.ts`，新增上述两个测试/QA 脚本，对 `scripts/qa/vector-slim.mjs` 增加三行条件等待，并追加本节和 `v2b/` 证据。V2 其它未提交成果保留，未改 UI/Rust，未提交或推送，未启动/重启桌面软件，未停止现有 Vite。类型检查、前端构建和测试均显式使用项目 G 盘 TEMP/TMP/TMPDIR；npm 缓存继承 `G:/CodexData/cache/npm`。串行回归驱动保存在 `work/build-cache/svg-structure/v2b-regressions.ps1`，复用现有 G 盘缓存。既有 QA 会按各脚本原约定更新 `docs/qa/vector-slim-20261103/` 等测试产物，命令日志集中保存在本节的 `v2b/`。

**未验证**：MOMO 原生 GUI、Illustrator 原生图层名/AI 另存回开、真实字体的原生转曲生成、发行版更新。原图替换仅有宿主边界隔离协议验证，浏览器按产品原门禁拒绝；卫星节点输出为真实浏览器/生产引擎/画布事务验证，不等同于原生桌面验收。没有新增付费模型请求。

### V2b 命令与结果

全部命令在主仓执行。每项退出码、用时和日志文件见 [regressions.json](v2b/regressions.json)（保留分别执行的完整命令，不是 shell 花括号命令）；[final-results.json](v2b/final-results.json) 汇总 26 个不同命令的最终通过结果、三次连续回归、首轮失败和当前源文件 SHA-256。

| 命令 | 结果/证据 |
| --- | --- |
| `npx tsc --noEmit` | 退出 0，0 错误；[tsc.log](v2b/tsc.log) |
| `npm run build` | 退出 0，前端与正式 Worker 产物构建成功；[build.log](v2b/build.log)。仅有 chunk 体积警告，未运行 Tauri 打包 |
| `node scripts/test-vector-svg-audit.mjs` | 5/5 测试通过；真实候选、九个生产入口、精确属性保留与攻击反例；[audit.log](v2b/audit.log) |
| `node scripts/qa/vector-svg-audit-flow.mjs` | 真实生成/直接 SVG 下载/卫星节点/复制及撤销重做通过；隔离转曲槽导出通过；[flow.log](v2b/flow.log) |
| `node scripts/test-vector-svg-structure.mjs` | 退出 0，8/8 原几何/像素断言通过；[日志](v2b/test-vector-svg-structure.log) |
| `node scripts/test-vector-structured-{unit,panel,i3b,manual,refit,client,checkpoint,parallel-fit,parallel-chrome,parity}.mjs`（逐个执行） | 全部退出 0；包含 45 组调节、正式并行 Worker 和三画板固定指纹，不改变既有断言；`v2b/test-vector-structured-*.log` |
| `node scripts/test-vector-alpha.mjs` | 退出 0；[日志](v2b/test-vector-alpha.log) |
| `node scripts/test-vector-rebuild-{ui,ui-actions,lifecycle,core}.mjs`（逐个执行） | 全部退出 0；动作 22/22、核心 23/23，宿主边界隔离范围见各日志；`v2b/test-vector-rebuild-*.log` |
| `node scripts/test-hotkeys.mjs` | 退出 0；[日志](v2b/test-hotkeys.log) |
| `node scripts/qa/structured-adjust.mjs` 连续 3 次 | 三次均退出 0，无 PAGEERROR；[第1次](v2b/structured-adjust-1.log)、[第2次](v2b/structured-adjust-2.log)、[第3次](v2b/structured-adjust-3.log)。截图及 JSON 分别在 `docs/qa/vector-slim-20261103/structured-adjust/runs/v2b-{1,2,3}/` |
| `node scripts/qa/vector-slim.mjs` | 条件等待修正后退出 0；[最终日志](v2b/qa-vector-slim-rerun.log)。首轮时序失败保留，详见下文 |
| `node scripts/qa/vector-alpha.mjs` | 退出 0；[日志](v2b/qa-vector-alpha.log) |
| `node scripts/qa/vector-merge.mjs` | 退出 0；[日志](v2b/qa-vector-merge.log) |
| `node scripts/qa/canvas-hotkeys.mjs` | 退出 0；[日志](v2b/qa-canvas-hotkeys.log) |

`vector-slim` 首轮到 `:37` 超时，见 [首轮日志](v2b/qa-vector-slim-first-failure.log) 与 [截图](v2b/vector-slim-first-failure.png)。此时导出、输出和原图不变断言已通过，也没有审计 PAGEERROR；脚本在新节点插入后立即撤销并点击替换，但面板 `apply(:654–669)` 仍在等待 `openVectorRebuild` 回读，`action(:596)` 的防重入闸会忽略后续点击。修正只让 QA 悬停“当前操作说明”，条件等待其显示“已输出为新节点，原图保留；新节点保留 PNG 与可导出的 SVG”后，再执行原来的撤销/替换及错误断言；没有固定 sleep、自动重试点击、放宽断言或改动 UI。修正后两类旧候选、18 张三主题三宽度截图、SVG/PNG 导出、卫星节点、撤销和浏览器替换拒绝均通过。该首轮失败不会在结果记录中抹除，最终检查汇总以最新一次对应命令结果为准。
