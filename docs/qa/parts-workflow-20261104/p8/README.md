# P8：真实全流程问题修复 · 2026-11-04

已完成用户指定的 P8 范围。只修改三个生产文件、七个测试/QA脚本、AGENTS.md 顶部一行及本目录。没有修改界面、Rust、导出或依赖；未委派、提交、推送、请求真实模型或启动/重启 MOMO。所有新增缓存、临时文件、构建与证据均在 G 盘；已有 C 盘浏览器运行库只读复用。

## 检出结果

| 夹具 | 原图 | JPEG80 | 0.5倍 | 2倍 |
|---|---:|---:|---:|---:|
| a 萌宠总稿 | 21 | 21 | 21 | 21 |
| b Gongfu Sunburst | 10 | 10 | 10 | 10 |
| c Gongfu Flare | 5 | 5 | 5 | 5 |
| d 萌宠截图裁区 | 21 | 21 | 21 | 21 |

全部16组通过完整分组、紧框无80%碎片重叠及各自的必须条件。a保留P6b的全部逐件锚点、独立件与19–23件/单框≤30%断言；b主背景板为整块，三角牌与其云朵合为一件，其余八件独立，单框≤30%；c上半叠合体完整保留为一件、竖幅与下方三云独立；d标题、路牌和1号领奖台浅灰外框均完整，并保留原截图1209×1652尺寸断言。c、d不施加通用30%上限。

- [16张标注图总览](after/parts-detect/overview.png)（红色为裁片框，绿色为紧框）。
- [最终16组框、源尺寸、诊断和人工锚点映射](after-fixture-metadata/parts-detect/fixtures.json)；同目录有逐图PNG。
- [简明统计与最大框面积](fixture-summary.json)。原截图仍按 x=58、y=905、914×685 原样裁切，未清除右下角标。

## 算法与参数

生产算法不读取夹具名称、人工坐标或expected JSON；人工锚点仅位于测试中。

1. 保留边缘长边0.6%采样、RGB中位底色、色差70分位noise，以及Alpha≥16与均匀背景检查。范围阈值改为 `max(10,min(32,2×noise+8))`；连接阈值改为 `max(20,范围阈值+8)`，移除固定64。相对底色的通道差跨度须大于noise+6，或色差须大于连接阈值3倍，才作为连接种子；浅灰阴影主要进入范围掩码，浅粉浅紫能进入连接掩码。
2. 网格长边仍≤1600，最大池化保细线，最终边界和面积仍回扫原像素。0.6%半径只用于初始分层分组，所有组都继续拆到长边0.2%的小半径（本批1–3格），不再只拆“大块”。弱边恢复沿用相同小半径，种子外扩仅小半径+1格。
3. 对相接的大矩形面板，填封闭孔后求最大实心矩形。仅当候选框超过整图30%、矩形面积≥该分量前景一半、宽高分别≥网格20%，且矩形外仅有一个面积>0.05%的有效邻件时分开；边框收回2格。否则保留叠合体。因此Sunburst的相接组合牌/主面板分开，Flare的多个突出部保持一体。此处30%是几何分析入口，不是拒绝大框的通用上限。
4. 浅边范围内，若其他种子总量<网格0.05%且主种子>其8倍，微小深色岛归主件，避免缩放后一个小岛让整条浅灰边失去归属。范围填充率>94%并且每一行/列均≥90%时，可恢复完整浅色矩形，保留内部文字；逐行/列检查阻止薄桥把两件实心物体合并。新增浅色渐变矩形与深色内字合成回归。
5. 前景面积≤整图0.4%的卫星件按真实前景边缘距离并入最近且不小于它的件，距离上限为 `min(长边×1.2%, max(短边×40%,长边×8%))`（后两项为卫星自身尺寸）。不以外接框相交代替像素邻近，开放L形内部的独立件仍保留。
6. 原“前景包围才合并”规则保留：32方向中≥16次命中，四象限均有证据；仅外接框包含不能吞件。原面积过滤、1.2%裁片边距、排序与48件上限保留。

初始单纯降低阈值会把Sunburst的物理接触误并，并把萌宠短线拆开；腐蚀标记试验会将Flare拆出内部碎片，因此未采用。探针、失败标注与日志均留在本目录的red/probe/research相关路径，未覆盖P1–P7。最终入口为现有两条检测测试脚本。

## 可疑结果回退

纯函数 `partsDetectionSuspicious` 位于partsDetect.ts：

- 任一前景紧框与另一紧框的交集占自身≥80%（无fgBox退回box），判为碎片；80%边界保留浮点容差。
- 件数≥3且任一裁片框面积>60%，判为可疑大框。
- 其他结果保持本地框。正常大叠合体不因超过30%被拒绝。

混合路线可疑时不使用本地编号框，直接上传一张≤1024 JPEG，让同一次AI请求同时返回框与描述。没有先命名再补框的第二次请求。纯函数覆盖80%/60%边界、两件大框例外及外扩框重叠；桩运行时分别验证内部碎片与60%大框回退，同时保留正常21件本地框路线。

## 超比例与比例保真

`quickElementRequest` 对GPT及经当前比例限制换算尺寸的家族，只补请求画布的短边，目标在1/2.95–2.95之间。短边向上取整；档位16像素取整若再次超出余量，再向外补短边。原生Gemini按现有9:16–21:9枚举边界补齐。原有resolveImageSize、gptSize、normalizeGptImageSize均未修改。

以下为“原尺寸”配置的请求与P7合法化后的实际GPT尺寸；2K/4K完整18组见[request-sizes.json](request-sizes.json)。

| 原件紧框 | 补齐后的请求画布 | 实际GPT尺寸 |
|---|---|---|
| 530×140 | 530×180 | 752×256 |
| 505×140 | 505×172 | 752×256 |
| 140×530 | 180×530 | 256×752 |
| 420×140 | 420×143 | 752×256 |
| 140×420 | 143×420 | 256×752 |
| 505×168 | 505×172 | 752×256 |

超宽提示追加“本件为扁长素材，主体完整居中，多余区域保持透明”，超高使用“细长”；另说明只沿长轴贴边，不拉伸填满补区。参考裁片仍保留上下文，组装继续按Alpha对位。

尺寸来源顺序为：

1. 运行时复用总稿原像素裁片，使用现有导出 `sheetReferenceBounds` 扫描紧框（底色仍由总稿像素判断）。
2. 无可靠底色/有效前景时使用fgBox。
3. 最后使用box。

原像素裁片不缩放、未更换为紧框裁片。扫描采用实际裁片的[0,0,1,1]半开范围，避免浮点总稿坐标ceil多读一列。完整回归曾发现60×60裁片被扫描成61×60、使4K变为2896×2864；生产代码修复后保留并通过原2880×2880断言，没有放宽断言。

新提示词为：“本件外轮廓须铺满画布：最左、最右、最上、最下各贴近画布边缘（约留 1% 透明边），严格保持图2中本件的外轮廓宽高比例，不缩小、不加额外边距。”原“四周保留少量空白”句已删除。运行时用530×140、140×530、450×300实心原像素，并故意提供不准fgBox，验证请求优先跟随像素紧框、超宽不失败及实际发送的新提示词。

`quickElementFingerprint` 函数正文与改动前逐字节一致，SHA256为 `dcad4970fd4b10b2439b7a8f54bc78661fce23d6ae2d4c84d659ee67f8f30cb4`。新紧框、画布补齐及提示词更新不使旧结果失效。imageAutoSize.ts、modelMeta.ts、partsAssemble.ts哈希均与起始快照一致，详见[source-sha256.json](source-sha256.json)。

## 全部命令：改动前与最终

| 命令 | 改动前：退出码 / 通过数 | 最终：退出码 / 通过数 | 最终证据 |
|---|---|---|---|
| node scripts/test-parts-detect.mjs | 0 / 20 | 0 / 33 | [日志](after-fixture-metadata/test-parts-detect.log) |
| node scripts/qa/parts-detect.mjs | 0 / 5 | 0 / 16 | [日志](after-fixture-metadata/parts-detect.log) |
| node scripts/test-quick-elements.mjs | 0 / 24 | 0 / 47 | [日志](after/test-quick-elements.log) |
| node scripts/test-quick-elements-runtime.mjs | 0 / 146 | 0 / 151 | [日志](after-request-fix/test-quick-elements-runtime.log) |
| node scripts/test-parts-popover-runtime.mjs | 0 / 26 | 0 / 26 | [日志](after/test-parts-popover-runtime.log) |
| node scripts/test-parts-cross-origin.mjs | 0 / 17 | 0 / 17 | [日志](after-cross-origin.log) |
| node scripts/test-parts-assemble.mjs | 0 / 13 | 0 / 13 | [日志](after/test-parts-assemble.log) |
| node scripts/test-image-size.mjs | 0 / 7 | 0 / 7 | [日志](after/test-image-size.log) |
| node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json | 0 / 检查通过 | 0 / 检查通过 | [日志](after-request-fix/tsc.log) |
| npm run build | 0 / 检查通过 | 0 / 检查通过 | [日志](after-request-fix/build.log) |


通过数口径：检测为17个合成用例＋16组真实夹具；QA脚本每组含该夹具全部必须断言。运行时合计为各子套件汇总：改动前58＋42＋12＋9＋25=146，最终61＋42＋12＋9＋27=151。早期runner仅统计“通过：”日志行，原commands.json中136/141属于打印行数；[verification.json](verification.json)据原始子套件汇总更正为实际通过数，原日志未改写。

原有基线十条均退出0。加入新测试后，旧检测在16组中仅5组通过、超比例/提示词/紧框/回退规则测试失败，见[red-detect.log](red-detect.log)、[red-quick.log](red-quick.log)、[red-pale-panel.log](red-pale-panel.log)。首次完整after保留了4K尺寸断言失败；after-request-fix重验运行时、类型和构建，after-cross-origin重验新增裁片读取路径，after-fixture-metadata重验检测及截图原尺寸断言。其他已通过且行为未变化的检查直接复用，不进行第二轮全量测试。前端构建仍有既有Vite分块提示，退出码0。

## 改动文件

| 文件 | 本轮改动 |
|---|---|
| src/core/partsDetect.ts | 自适应连接/范围、小半径分层、相接面板、卫星与可疑判定 |
| src/core/quickElementRules.ts | 紧框尺寸入口、超比例补画布与新提示词；指纹原样 |
| src/core/quickElements.ts | 可疑结果单次AI回退；原像素裁片紧框与共用总稿读取 |
| scripts/test-parts-detect.mjs | 保留原合成/萌宠条件，增加浅色渐变用例和16组夹具 |
| scripts/qa/parts-detect.mjs | 四张夹具及变体的标注与逐组验收 |
| scripts/qa/parts-detect-p8-fixtures.mjs | 新增共用浏览器解码、变体、人工锚点及碎片检查 |
| scripts/test-quick-elements.mjs | 18个尺寸边界、其他家族、紧框、提示词与可疑纯函数 |
| scripts/test-quick-elements-runtime.mjs | 三个像素紧框/超比例/提示词桩模型用例 |
| scripts/test-parts-recognition-runtime.mjs | 内部碎片及大框回退，两种情况各一次请求 |
| scripts/qa/run-parts-p8.mjs | 独立QA服务、G盘环境、起始快照及前后日志 |
| AGENTS.md | 顶部仅追加P8一行 |
| docs/qa/parts-workflow-20261104/p8/ | 计划、起始快照、日志、标注、差异和报告 |

[本轮差异](review/task-review.diff)以P8起始文件为基准，保留主仓原有未提交内容。新增recognition测试的两个局部增量直接见脚本中P8段；核心与交付测试哈希在[source-sha256.json](source-sha256.json)。历史探针脚本放在research，记录中间实现的实验过程；它们不是最终回归入口。

## 复现与验证边界

在项目目录执行：

```powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
node scripts/qa/run-parts-p8.mjs repeat-new-name
```

runner拒绝覆盖已有证据目录；只启动自己的无头QA服务，结束时关闭该服务。真实模型出图、文字正确率、生成件轮廓的实际保真度及原生MOMO/Photoshop全流程，仍由Claude后续真实复测验证。本轮证明检测、请求尺寸、提示词、单次回退和既有组装回归，不把桩输出当真实模型质量证明。
