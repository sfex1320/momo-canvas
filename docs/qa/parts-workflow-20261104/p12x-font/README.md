# P12x-W3：拆件 OCR 字体匹配质量

## 2026-11-05 R5 续跑修正（当前结论）

保留中断前代码和 R4 的 28 项单元测试；本轮补真实字体、真实 OCR 框、生产渲染器像素验收与预览，另修复长文本提示重复追加。本人执行，无子 Agent/外部代码服务，无提交/推送，无 MOMO 启动，无 AppData 写入。后文“历史校准记录”及无 `r5-` 前缀日志属于修正前证据，不能当本轮最终结果；尤其历史 ToneOZ 候选和两行不同字体已被本节覆盖。

### 六项实现与常量

1. **全文覆盖**：`partFontCoversText(font,text)` 检查所有不重复非空白 Unicode 字符，中文和拉丁相同，不因字体名字直接放行。`PART_FONT_GLYPH_LIMIT=512`，超限检查前 512 个并在提示中说明；重复导出前保护不会重复追加此提示。无 document 返回 true。每个字在 48px Canvas 比较 `"字体", serif` 对 `serif` 和 `"字体", sans-serif` 对 `sans-serif`，两组都逐字节相同才判缺字。`PART_FONT_GLYPH_CACHE_LIMIT=32768` 的 LRU 按 family、PostScript 名、登记字重、样式、字符存覆盖结果和墨迹高度比。
   自动匹配只对覆盖该行全文的字体按距离排序；缺字字体不进入展示候选。未达到距离阈值时，中文先 SimSun/宋体，再其他覆盖全文的中文字体，拉丁先 Times；兜底同样核验字形和墨迹。不存在覆盖全文字体时保留安全字体中距离最近的一项，明确列出缺字与 PDF/方框风险。`ensurePartTextFont` 对旧稿、手动条目的已选字体也做同样保护，替换兜底会写提示，保留字号和位置。
2. **同件一致化**：逐行匹配后，按横/竖方向和旋转方向分别处理，再按原字号升序分簇；相邻字号比不超过 `PART_FONT_CLUSTER_SIZE_RATIO=1.4` 时连入同簇（允许相邻归一链）。未被阈值接受的行借用簇内距离最小、且覆盖本行全文的已接受字体，提示“与同组文字保持一致”；已接受行及各行候选列表不变。整簇没有接受行仍各自走宋体/Times 兜底；不跨件。本轮真实大框标题恰属整簇均未接受，因此两行均为宋体，并非必须出现借用提示。
3. **登记字重**：名字推断只用于候选的 400/700 两档排序；写入 `PosterText.fontWeight` 始终为 `f.weight ?? 400`。单独的“中”限定为独立字重或“中等/中体”结尾，“中文”不会被推断成 500。登记 400 的 Medium、登记 300 的“粗体”均按登记值写入。
4. **排除特殊字库**：名字命中 ToneOZ、Pinyin/拼音/注音、Zhuyin、Bopomofo、Ruby、Furigana 及 Wingdings/Webdings/Symbol/Dingbats/Icon/Emoji/Barcode，不进候选和兜底（注入覆盖桩也不能绕过）。独立实测每字 `actualBoundingBoxAscent + actualBoundingBoxDescent`，超过 `PART_FONT_MAX_INK_HEIGHT_RATIO=1.25` 倍字号同样排除，能拦截名字无注音标记的异常字库。
5. **墨迹贴框**：仅读取 `fitPosterText`、`partsText.ts` 与 `poster/export.ts` 的生产渲染规则，未改 `partsTextSheet.ts`。自动匹配及一致化后，使用登记样式/字重、字距、行高、对齐、基线、逐字竖排与局部旋转实测墨迹包围框，以 `min(框宽/墨迹宽,框高/墨迹高)` 等比调整字号。`PART_FONT_FIT_MIN_SCALE=0.05`、`PART_FONT_FIT_MAX_SCALE=4`；基线/行高按比例变化，字距保留并复测（最多 6 次收缩），平移使墨迹居中。字号向下取一位小数，其他值保留一位。只在 `autoMatchPartFonts` 调用；旧稿 `ensurePartTextFont`、人工编辑及恢复忽略行时保留的已有条目不做自动贴框。
   验收从生产 `renderText` 输出的真实 Alpha 逐像素求框（包括抗锯齿非零 Alpha），而非复制拟合公式自证；`PART_FONT_FIT_TOLERANCE_PX=2`、`PART_FONT_TITLE_MIN_AREA_RATIO=0.55`。另测中文逐字竖排、两列、拉丁 ±90°、30° 旋转及非零字距。
6. **PDF 差异**：详见下节。Canvas 检查不能代替 PDF 对实际 face 的核验，本轮没有改 Rust。

匹配沿用 24 候选、按风格配额、许可偏好权重 0.85/0.93、距离阈值 0.78 与 64 行匹配 LRU。字符扫描每 `PART_FONT_SCAN_BATCH=4` 个字体让出一次主线程，每个候选的图像比较前仍让出并核验取消；避免 Windows 定时器粒度导致每登记字体等待一次。覆盖检测先于整行墨迹检测，缺字立刻跳过；探针 Canvas 使用 `willReadFrequently:true`，避免反复 GPU 读回。缓存键包含文案、框、方向、字号、字距、行高和候选登记属性。`textLayout.ts` 的可选 orientation 分支保持，海报精修原三参数调用及结果与 a42e4cb2 逐字节一致。

### 真实字体与用户标题

本机 Local Font Access 字体，无安装/下载/模型调用。真实 Arial 配“秋日限定美好”检测为缺字，配 AUTUMN 为覆盖；SimSun 配该中文全文为覆盖，未被默认回退误判。ToneOZ-Pinyin-WenKai Light/Medium/Regular 在 48px 下均为 ascent=58、descent=5，比例 **1.3125 > 1.25**；三者通过名字与独立度量两条路径分别被排除，均非候选或兜底。运行时完整数据见 `r5-font-runtime/results.json`。

使用题给 OCR 原框，不将此前更紧的手工框替代 OCR 框。初始字号分别为 77.4、86.4（框高×0.9），字号比属于同簇；两行都未达 0.78，所以共同回退宋体 400。

| 文案 | OCR 框 [x,y,w,h] | 最终字体/登记字重 | 字号/行高/基线 | 最终墨迹框 | 墨迹面积/原框 |
| --- | --- | --- | --- | --- | ---: |
| 秋日 | [44,210,142,86] | SimSun / 400 | 79.0 / 94.8 / 67.2 | [44,217,141,72] | 83.13% |
| 限定美好 | [49,291,297,96] | SimSun / 400 | 76.6 / 91.9 / 65.1 | [49,304,297,71] | 73.96% |

平移分别为 [41.0,213.8]、[41.1,301.4]，相对墨迹左侧承载不是文字原点，不能用原点是否小于 OCR x 来判越框。两行墨迹均在框内且居中；字号增减由宽高共同决定，未识别原海报的精确书法字体。

审阅图：[title-preview.png](title-preview.png)，407×709。测试裁取夹具 `[0,0,407,709]`，以右侧空白纸纹条覆盖旧标题后绘制最终文字，防止原字叠加；这是确定性排字预览，**不是 LaMa 修补效果证明**。原始坏图仅只读查看，没有复制或修改工作区外文件。

### PDF 核验为何与浏览器不一致（只读调查）

`src-tauri/src/export.rs:504–546` 的真实链路：`fontdb.load_system_fonts()` → 声明的 family 必须存在 → `select_font` 仅按 family + weight/style/stretch 查询具体 face → usvg 排字 → 任何 `select_fallback(ch,used,db)` 调用都直接记录“字体 … 缺少字形 … 不允许替换字体”，返回 None → `Tree::from_str` 后取错误并阻止整个 PDF。它**不是**直接遍历 cmap 后逐字抛错；报错名来自 `used.first()`，没有输出实际文件、face index 或本次 glyph id。

浏览器 CSS 字体解析、DirectWrite/Chromium 排字与逐字自动回退是另一条链。能显示一个字，不证明 PDF 选到的同族 face 能由 fontdb/usvg/rustybuzz 正确使用；CSS 也没有锁定 `fontPostScriptName` 对应的文件/face。双回退 Canvas 能发现常见静默回退（本次真实 Arial 负例通过），仍不能认证精确 face、TTC 索引、cmap/GSUB/GPOS 或 PDF 子集嵌入兼容。

本轮通过 `queryLocalFonts().blob()` 读取本机 **ToneOZ-Pinyin-WenKai-Medium** 的实际字节并检查 sfnt/cmap。该文件 19,629,864 字节，maxp 声明 65,518 个 glyph，单 sfnt 签名 `00 01 00 00`，不是 TTC。平台 0/3 和 3/1 的基础 format 4 对“限定美好”的 GID 都是 **59015、20126、44082、18716**，均非零且小于 glyph 总数。format 14 是变体选择器表，不能因其中没有基础字就判缺字。故**现有证据排除了“这个本机浏览器字体文件基础 cmap 本来没有限”和“该文件选错 TTC face”两种解释**；原 Rust 过程是否加载同一文件不能由这个浏览器 blob 代证。

可确认的差异根因是：浏览器可回退的排字结果与 Rust 禁止回退的实际 face/排字核验并非同一条件。对于原始那次 ToneOZ 失败，现有输入没有完整 SVG、Rust 实际 face 路径/index 和 shaping 输出，不能唯一归因为选错 face、cmap 实现或 GSUB；本轮不臆称已修复 Rust/复现其内部缺字。结论：**Canvas 检查不足以保证 PDF 成功**。后续 PDF 导出处应在本次导出副本上按同一 Rust 引擎核验实际 face 与全文，再以明确的字体回退提示处理，保留严格核验，不放行缺字或静默栅格化；具体改动由主任务安排。

### 本轮验证与范围

最新验收入口 `r5-run-validation.mjs`，清单与退出码 `r5-validation.json`，日志均为 `r5-*`；保留 R4、首轮错误与历史全部证据。运行时使用 `MOMO_QA_PORT=1443`；TEMP/TMP/TMPDIR、Node 编译缓存、Vite 缓存与 build 输出均在 `work/build-cache/p12x-font`。本轮新用例先暴露了长文本提示重复，再通过修复；首轮真实标题测试错误要求出现“同组借用”提示，已按题定“整簇均未接受仍兜底”规则修正断言，不放宽同字体、字形排除、面积或像素框验收。

OCR 自动链路中两条旧断言随需求更正：固定初始化字号 18.9 改为最终字号、行高、基线一位小数、界面值一致及生产渲染墨迹在原框内；1410 个不存在的 Private 字体不能再凑满 24 候选，改为严格等于只含真实登记字体的候选数，且不得含 Private、总数≤24。保留 timer 响应、LRU 命中及所有长任务≤50ms 的门槛。初次长任务验收实际出现 50–54ms，日志 `r5-ocr-auto-longtask-before-fix.log`；修正覆盖检测顺序及 Canvas 读回后 durations=[]、ticks=1111、缓存命中、2 个真实候选，见最终 OCR results.json。没有放宽性能门槛。

本机横/竖排样本仍不是精确字体识别认证。当前 20 例中 17 例同风格，三个偏差为 FangSong 400 竖排→Alimama DongFangDaKai、Times New Roman 700 横排→Noto Sans Georgian、Arial 400 横排→Noto Kufi Arabic；楷→黑和黑→宋为 0。正样本最大距离 0.704876，三种负例最小 0.826391，阈值 0.78 全接正样本并拒绝全部负例。保留候选人工调整入口，不声称原稿字库复原或客户盲测通过。

对照 R4 的 `untouched.json`，`partsText.ts`、`partsAssembly.ts`、`partsTextSheet.ts`、Rust `export.rs` 哈希全部一致。`textLayout.ts` 沿用中断前实现。当前续跑仅修改 `partsFontMatch.ts`、两份 font-match 测试、OCR 自动链路测试与本证据目录；其他 worker 和此前已有改动均保留。

### R5 最终验收

2026-11-05 最终八项均退出 0；`r5-validation.json` 将每项最后一次验收绑定同一份 `partsFontMatch.ts` SHA-256：`d9d323522c83cd86bbce2ba2805a48864a9e9a34884d66d10bba4d987383c0c3`。失败历史指向各自保留的日志，没有用最终成功日志覆盖失败记录。`r5-scope-review.json`、`r5-review.diff` 与 `r5-base-stat.txt` 为只读基线比较及禁改文件哈希证据；没有暂存/重置索引。

| 检查 | 最终结果 | 最终日志 |
| --- | --- | --- |
| `test-parts-font-match.mjs` | 29 项，退出 0 | `r5-unit-verified.log` |
| `test-parts-font-match-runtime.mjs` | 2083 本机登记字体；20 横/竖样本、2 标题、5 几何、真实覆盖/ToneOZ 度量与 cmap、海报不变；退出 0 | `r5-font-runtime-verified.log` |
| `test-parts-ocr-auto-runtime.mjs` | 22 项，退出 0；1417 字体压力未记录到长任务 | `r5-ocr-auto-verified.log` |
| `test-parts-text-sheet-runtime.mjs` | 30 项，退出 0 | `r5-text-sheet-verified.log` |
| `test-parts-text-vector-runtime.mjs` | 49 项及嵌套 SVG 几何/总稿回归，退出 0 | `r5-text-vector-verified.log` |
| `test-poster-psd.mjs` | 混合原生文字 PSD 结构及拒绝路径，退出 0 | `r5-poster-psd-verified.log` |
| `node node_modules/typescript/bin/tsc --noEmit` | 退出 0 | `r5-tsc-verified.log` |
| `node node_modules/vite/bin/vite.js build --configLoader runner --outDir work/build-cache/p12x-font/dist` | 退出 0；保留既有大 chunk 提示 | `r5-build-verified.log` |

未做 Rust PDF 内部缺字的原过程重放、原生 MOMO/Photoshop GUI 或付费模型调用。PDF 前端 payload/原生文字语义通过不等于已经验证 ToneOZ 的 Rust PDF 可导出；本轮明确排除了该系列，且保留后续 PDF 端精确 face 核验/回退任务。

## 历史校准记录（修正前，以下不代表 R5 最终字体行为）

本轮由 Codex 本人执行，未使用子 Agent、外部代码服务或付费模型；没有安装、下载或打包字体，没有启动 MOMO。代码范围限于 partsFontMatch.ts、textLayout.ts 的可选竖排分支及指定测试脚本。

## 算法与常量

- `partFontBaseFamily`：忽略大小写、空格、下划线与连接符，剥离 Black/Bold/Light/Medium/Thin/Regular/DemiLight/Normal/Semibold/DemiBold/Heavy/ExtraLight/UltraLight/ExtraBold/Book/Hairline、Italic/Oblique 和中文粗细字重后缀。同家族最多保留最接近 400、700 的两个登记项；两档相同时只保留一个。优先普通样式，避免用斜体代替直体。
- `partFontStyle`：按登记字体的 family、PostScript 名和 label 分类。中文为宋/明、楷、书法/手写/行草隶魏篆、黑、其他；拉丁为衬线、无衬线、手写、其他。未知命名不推断为黑体。站酷小薇归宋，得意黑和站酷酷黑归黑；站酷前缀本身不表示书法。
- `PART_FONT_STYLE_QUOTAS`：中文宋 6、楷 4、书法 6、黑 6、其他 2；拉丁衬线 8、无衬线 8、手写 6、其他 2。名额按字体数计，常规/粗档成对入池。每类先开源再免费商用；该类完全没有这两类字体时才使用其他本机字体。某类不足的名额轮流借给仍有候选的类别。`PART_FONT_LIMIT=24`。
- 保留 `PART_FONT_OPEN_WEIGHT=0.85`、`PART_FONT_FREE_WEIGHT=0.93`；距离乘权重后排序。它们表示候选选择偏好，不是字体许可认证，也不表示识别出了原稿字体。
- `PART_FONT_MAX_DISTANCE=0.78`：最佳加权距离超过阈值（或比对失败）使用 `partFontFallback`，中文宋体、拉丁 Times；前提是本机已登记。没有首选兜底时沿用现有本机支持字体兜底。候选清单不丢弃，提示保持“候选、可调整”。
- `matchPosterFonts` 新增可选第 4 参数 `{orientation}`，只有拆件传入。竖排按 Unicode 字符逐字排布、列从右向左，按字号归一字距与列距；横排和海报精修原三参数分支保持原代码。运行时将无参数结果与基线 `a42e4cb2` 同图、同字体比较，JSON 逐字节一致（包括传入含 vertical 字段但未显式开启选项的文字）。
- 每个候选比较前 `setTimeout(0)` 让出主线程并检查取消；缓存保留 64 项并按命中提升 LRU。键含原图、文字、原框、方向、字号、字距、行距、候选登记名/家族/字重/样式/许可偏好。已付费结果指纹与 `partsText.ts` 未改。

## 本机与校准实验

Chromium `queryLocalFonts()` 返回 2083 个登记项、806 个 family（与任务背景的 1417 条登记口径不同）；纯函数测试另用恰好 1417 条模拟登记表，包含 Noto Sans CJK、Noto Sans S Chinese、MiSans、HarmonyOS 独立字重族。原稿字体均先核对本机登记，再执行 `document.fonts.check` 与字形差异探测。缺字/不存在记录到 skipped，本轮 skipped=0。宋体可能恰好是浏览器缺省中文回退，所以字形探测增加已登记黑体对照，避免误报宋体缺失。

以 SimSun、KaiTi、SimHei、FangSong、Microsoft YaHei、Times New Roman、Arial 渲染“秋日限定美好”或“GINKGO AUTUMN”，字号 64，竖排步长 76；可用的常规与 700 粗体均跑横/竖两种方向。原图按真实字形边界紧裁，再走完整 24 候选、许可加权、自动采用/兜底链路。共 20 例。直接同字体自匹配距离另存 `directDistance`；它验证像素比较和排字，不用来代替实际候选池结果。

校准正样本最佳加权距离上界 0.704876；空白、规则条纹、确定性噪点三种负例的最佳距离下界 0.850000。二者中点 0.777438，四舍五入为 0.78。保持原许可加权；本轮没有通过放松阈值去接受用户标题。

| 阈值 | 接受自匹配样本 | 接受负例 |
| --- | ---: | ---: |
| 0.6 | 17/20 | 0/3 |
| 0.7 | 19/20 | 0/3 |
| 0.75 | 20/20 | 0/3 |
| 0.78 | 20/20 | 0/3 |
| 0.8 | 20/20 | 0/3 |
| 0.85 | 20/20 | 1/3 |
| 0.9 | 20/20 | 1/3 |

这个阈值仅由本机小样本校准，不是普适识别准确率或置信度。负例三例均自动回退 SimSun，原候选保留。

## 混淆矩阵

| 原稿风格/方向 | 选中风格及次数 |
| --- | --- |
| song / 横 | song × 2 |
| song / 竖 | song × 1，kai × 1 |
| kai / 横 | kai × 1 |
| kai / 竖 | kai × 1 |
| hei / 横 | hei × 3 |
| hei / 竖 | hei × 3 |
| serif / 横 | serif × 2 |
| serif / 竖 | serif × 2 |
| sans / 横 | sans × 1，other × 1 |
| sans / 竖 | sans × 2 |

同风格 18/20。楷体→黑体为 0，黑体→宋体为 0（横排、竖排与粗标题均检查）。具体未达同风格项：

- FangSong 400 竖排 → Alimama DongFangDaKai（kai），距离 0.704876；原稿风格 song。
- Arial 400 横排 → Noto Kufi Arabic（other），距离 0.473582；原稿风格 sans。

不声称 100% 风格匹配。候选池受本机字体、按名称分类和开源优先约束；例如非拉丁脚本字体名可能带有可显示拉丁字形，但名称只能归“其他”。

## 用户毛笔标题

夹具：`work/build-cache/p12x-font/fixtures/autumn-poster-screenshot.png`，截图原像素手工框，不调用 OCR/模型。

| 标题/手工框 [x,y,w,h] | 前三候选（字重、类别、加权距离） | 自动行为 |
| --- | --- | --- |
| 秋日 / [49,217,130,72] | ChillLongCangKaiShu 400 / kai / 0.876397<br>ChillLongCangKaiShu 700 / kai / 0.904283<br>ToneOZ-Pinyin-WenKai-Regular 400 / kai / 0.969067 | 超过阈值，宋体兜底，保留候选 |
| 限定美好 / [58,296,284,80] | ChillLongCangKaiShu 700 / kai / 0.730537<br>ChillLongCangKaiShu 400 / kai / 0.759504<br>ZCOOL Addict 01 400 / other / 0.813015 | 采用最接近候选，可调整 |

两行前 3 个候选均非黑体。秋日首选距离仍偏大，因此执行用户要求的宋体兜底；限定美好采用寒蝉龙藏楷书粗档。它们只是外观候选，不能认定原稿确实使用这些字体。背景纹理、抗锯齿、字距、人工书写和透视会影响灰度边缘距离；竖排仍压缩到既有 128×48 签名，较长段落可能损失细节。未做客户盲测、PS 原生字体替换验收或原稿字库溯源。

## 新增许可候选的来源

- 寒蝉龙藏楷书：作者仓库 https://github.com/Warren2060/ChillCalligraphy ，OFL-1.1；加入开源候选名表，只选择本机既有字体。
- 阿里妈妈东方大楷：阿里云开发者社区官方介绍 https://developer.aliyun.com/article/1248345 说明免费永久商用；归免费商用，未将它标为 OFL。其他原有许可偏好沿用原逻辑，字体名启发式不代替实际授权文件。

## 测试与范围记录

测试环境 `MOMO_QA_PORT=1443`，TEMP/TMP/TMPDIR 与 Vite 缓存均在本工作区 `work/build-cache/p12x-font`。详情见 `validation.json`、各项 `.log` 和子目录 `results.json`。

- 初始新增断言确实失败：同一 Noto Sans CJK 8 档、MiSans 7 档挤占候选（当时测试退出 1）。修复后检查每基础家族 ≤2、所有风格、开源/免费/本机补位、400/700、阈值中/拉丁兜底、竖排传参、缓存及海报不传新参数。
- 旧 `test-parts-font-match.mjs` 的“全局第一个必须 Noto/Inter”改为候选包含它们，并增加按风格的许可优先断言；分风格配额不再保证全局首个字体，但保留完整扫描与 24 上限检查。
- `test-parts-ocr-auto-runtime.mjs` 的实心矩形模拟中文原稿，旧断言强制 Noto/WenKai 与新增距离阈值冲突。现在严格要求 SimSun 兜底、Noto/WenKai 候选仍保留、兜底候选可调整提示；确认、颜色、字号和其他生成/清底/导出断言保留。
- 同脚本 PSD 断言发现 P11 图层组内文字被根层计数漏掉：使用基线 partsFontMatch.ts 也复现 `0 !== 2`，见 `ocr-baseline.log`。改为递归读取组内文字层，仍严格要求 2 条，另新增逐条文字内容和 PostScript 字体名断言；未放宽 PSD 原生文字验收。
- 同脚本原端口 1432 改为 `MOMO_QA_PORT ?? 1432`，本次缓存改至 p12x-font，避免其他 worker 冲突。
- `test-poster-psd.mjs` 原写入只读 junction 的 `node_modules/.cache` 改到工作区 G 盘缓存；PSD 结构和字体断言不变。
- text-sheet、text-vector 源码未修改；其证据仅保存到本轮目录。所有测试只用隔离桩与本机字体，没有真实付费生成。

最终退出码如下；首轮 OCR 旧断言失败日志、基线 PSD 复现日志均保留为返工证据。

## 最终检查

| 检查 | 退出码 |
| --- | ---: |
| unit | 0 |
| font-runtime | 0 |
| ocr-auto | 0 |
| text-sheet | 0 |
| text-vector | 0 |
| poster-psd | 0 |
| tsc | 0 |
| build | 0 |

纯函数 15 项、OCR 自动链路 21 项、总稿文字 30 项、文字矢量 49 项通过。字体运行时 20 例，18 例同风格；要求禁止的楷→黑、黑→宋均为 0。海报无参数路径与基线结果逐字节一致。`npm run build -- --configLoader runner --outDir work/build-cache/p12x-font/dist` 退出 0；仅有既有的大 chunk 提示。

本轮实改 6 个源/测试文件见 `scope-review.json` 和 `review.diff`；partsText.ts、quickElementRules.ts、text-sheet/text-vector 测试相对基线未变（忽略换行符）。未提交、未推送。未通过脚本：无。质量局限：上述 2 个风格误配以及“秋日”标题距离偏大仍保留，不作为通过的字体复原认定。
