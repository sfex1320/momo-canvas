# P12x-W8 r2：是否明显比宋体更接近

基线：d4f97e40397c67d59ec4c31f3040acb0a0294df9。工作区：G:/Project/momo-wt/p12x-fontpdf。本轮本人直接完成，无子智能体、外部编码服务和模型请求；未启动 MOMO、未写 AppData、未提交或推送。构建、缓存及 TEMP/TMP/TMPDIR 均在 work/build-cache/p12x-fontpdf，隔离浏览器端口 1448。

## 结果

**两行真实 OCR 标题均选中寒蝉龙藏楷书粗体（ChillLongCangKaiShu_Bold，700）**。七个指定脚本、tsc 和 build 均退出 0。180 个自匹配正例的接受率保持 180/180；宋类原稿 36/36 保持宋类，黑体→宋类、楷体→黑类、Times→手写类均为 0。结果仍是可调整的近似候选，不能据此认定原稿字体身份。

证据：[本轮汇总](r2/results.json)、[完整字体实验](r2/runtime/results.json)、[单测](r2/unit/results.json)、[日志](r2/logs/)、[本轮补丁](r2/task.patch)、[改动文件及 SHA256](r2/changed-files.json)。[入场快照](r2/before/)及原有证据保留。补丁与本轮入场快照比较，不混入工作区已有修改，不写 Git index。

## 判定与缓存

1. tightInk 判定 hasInk:false 时，一律兜底，包括有已接受同簇文字的情况，空白不被一致化覆盖。
2. 最近候选的加权距离 ≤ PART_FONT_MAX_DISTANCE=0.73，直接接受。
3. 超过 0.73 时，仅在候选距离 ≤ PART_FONT_REJECT_DISTANCE=0.90 且 ≤ 兜底未加权距离 − PART_FONT_FALLBACK_MARGIN=0.05 时接受；其他情况使用 partFontFallback 选出的宋体或 Times。
4. 保留原方向/旋转、相邻字号 1.4 倍分簇和已有接受行不改写的规则。未接受的有墨迹行仍可沿用同簇距离最小且覆盖全文的字体；相对接受行也能带动同簇。直接接受上限不改变这条既有一致化规则。

兜底未加权距离与候选一起进入原 64 项 LRU；兜底不在许可候选池时单独测一次，在池内时复用原始结果，不把兜底额外塞进候选列表。缓存键包含兜底 face，替换时失效。扫描每 4 项让出主线程，每个字体（含额外兜底）比较前也让出主线程。42 项单测涵盖缓存命中、兜底 face 变化、未加权比较、改善恰为 0.05、拒绝上限、相对接受的一致化和空白保护。

| 状态 | 提示 |
|---|---|
| 绝对或相对接受 | 字体候选：字体名（可调整） |
| 同簇带动 | 与同组文字保持一致，字体候选：字体名（可调整） |
| 兜底 | 未找到更接近的字体，已用兜底：字体名（可调整） |

## 用户标题与前五候选

素材：work/build-cache/p12x-fontpdf/fixtures/autumn-poster-crop.png（407×709）。真实 OCR 框：秋日 [44,210,142,86]，限定美好 [49,291,297,96]。

| 文本 | 类型 / 排名 | PostScript 名称 | 字重 | 距离 |
|---|---|---|---:|---:|
| 秋日 | 兜底（未加权） | SimSun | 400 | 1.210704 |
| 秋日 | 候选 1（加权） | ChillLongCangKaiShu_Bold | 700 | 0.814675 |
| 秋日 | 候选 2（加权） | ChillLongCangKaiShu_Regular | 400 | 0.858799 |
| 秋日 | 候选 3（加权） | ZCOOLKuaiLe | 400 | 0.957295 |
| 秋日 | 候选 4（加权） | NotoSansCJK-Regular | 400 | 0.958908 |
| 秋日 | 候选 5（加权） | SourceHanSansCN-Normal | 400 | 0.958908 |
| 限定美好 | 兜底（未加权） | SimSun | 400 | 0.979786 |
| 限定美好 | 候选 1（加权） | ChillLongCangKaiShu_Bold | 700 | 0.783876 |
| 限定美好 | 候选 2（加权） | ChillLongCangKaiShu_Regular | 400 | 0.793241 |
| 限定美好 | 候选 3（加权） | SourceHanSerifCN-Bold | 700 | 0.814438 |
| 限定美好 | 候选 4（加权） | Noto-Serif-SC-Bold | 700 | 0.815373 |
| 限定美好 | 候选 5（加权） | xiaowei | 400 | 0.820183 |

| 文本 | 比兜底改善 | 最终字号 | 色值 | 真实墨迹框 | 墨迹 / OCR 框面积 |
|---|---:|---:|---|---|---:|
| 秋日 | 0.396029 | 78.8 | #381603 | [45,223,141,60] | 0.692761 |
| 限定美好 | 0.195910 | 73.2 | #391603 | [50,307,295,64] | 0.662177 |

两行由各自相对判定直接接受，没有借一致化硬凑。[title-preview.png](title-preview.png) 已更新并查看，使用生产 sampleTextColor、fitPartText 与 renderText。仅用原图右侧纸色条覆盖旧标题供排字审阅，属于审阅合成，非 LaMa 去字或成品质量验收。

## 拒绝上限与负例

保持上一轮紧框的 0.73 绝对阈值。本机实测 2083 项字体登记、806 个 family，不下载字体。7 个家族、10 个实际可用 face × 横/竖 × 四边 0%/8%/15% 留白 × 白底/纸色/低噪点，共 180 正例。正例最大距离 0.693005，新旧规则均接受 180/180。空白、条纹和确定性噪点各 9 种变化，共 27 负例。

相对改善边界采用任务建议的 0.05。真实标题最大候选距离 0.814675；无结构噪点最近候选距离 0.923242～0.939845，虽比 SimSun 的 1.235936～1.252922 更近，仍应由绝对上限拒绝。取 **0.90**：在本组应接受样本之上、噪点最小值之下的最大一位小数档。该上限是本组数据的保守选择，不是普适质量保证。

| 拒绝上限 | 接受正例 / 180 | 接受标题 / 2 | 接受空白 / 9 | 接受条纹 / 9 | 接受噪点 / 9 |
|---:|---:|---:|---:|---:|---:|
| 0.85 | 180 | 2 | 0 | 9 | 0 |
| 0.87 | 180 | 2 | 0 | 9 | 0 |
| 0.90 | 180 | 2 | 0 | 9 | 0 |
| 0.92 | 180 | 2 | 0 | 9 | 0 |
| 0.95 | 180 | 2 | 0 | 9 | 9 |
| 1.00 | 180 | 2 | 0 | 9 | 9 |

| 负例 | 最近候选（加权） | SimSun（未加权） | hasInk | 接受数 | 最终字体 |
|---|---:|---:|---|---:|---|
| 空白 | 0.850000～0.850000 | 1.000000～1.000000 | false | 0/9 | SimSun |
| 条纹 | 0.761973～0.770267 | 1.020096～1.029260 | true | 9/9 | zcoolwenyiti |
| 噪点 | 0.923242～0.939845 | 1.235936～1.252922 | true | 0/9 | SimSun |

**条纹 9/9 确实被相对规则接受**，不能沿用上轮“27 个负例全部拒绝”的结论。此路径前置 OCR 已确认文字；该实验说明字形距离不能承担文字/非文字鉴别。空白 9/9 因无墨迹回退；噪点 9/9 超过 0.90 回退。

## 风格对照与边界

| 来源风格 / 方向 | 实际所选风格及次数 |
|---|---|
| song / 横 | song: 18 |
| song / 竖 | song: 18 |
| kai / 横 | song: 9 |
| kai / 竖 | song: 9 |
| hei / 横 | hei: 27 |
| hei / 竖 | hei: 27 |
| serif / 横 | sans: 3；serif: 9；other: 6 |
| serif / 竖 | serif: 9；sans: 9 |
| sans / 横 | sans: 15；other: 3 |
| sans / 竖 | sans: 18 |

对应断言：宋类原稿保持宋类 36/36；楷体→黑类 0/18；黑体→宋类 0/54；Times New Roman 的 GINKGO AUTUMN →手写类 0/36。楷体仍有 18 条选到宋类 xiaowei，拉丁风格也存在混淆；接受率不等于风格识别准确率。

## 保留的紧框与 PDF 回退

紧框的背景中位色、Otsu、色差下限 16、投影比例 0.015、面积比例 0.04/0.97、相邻抗锯齿与旋转处理均保留；字号、位置拟合和颜色不改。textLayout.ts 仅为启用 tightInk 的结果补充可选 hasInk。不传参数 / 显式 tightInk:false 与基线 d4f97e40 的返回 JSON 逐字节一致；±90°、竖排、多列及旋转排字的既有断言继续通过。

PDF 生产实现未编辑，本轮重新执行指定缺字回退控制流的四组回归。上轮[原生证据](pdf/native-results.json)与[成功 PDF](pdf/native-attempt-2.pdf)保留，本轮未重跑原生转换、未启动宿主。最多三次重试、同家族排除、导出副本换字、job 不变、非缺字错误不重试和临时文件清理均保留。

## 指定检查

| 命令 | 退出码 | 日志 |
|---|---:|---|
| test-parts-font-match.mjs | 0 | [日志](r2/logs/unit-after.log) |
| test-parts-font-match-runtime.mjs | 0 | [日志](r2/logs/font-runtime.log) |
| test-parts-pdf-font-fallback.mjs | 0 | [日志](r2/logs/pdf-fallback.log) |
| test-parts-ocr-auto-runtime.mjs | 0 | [日志](r2/logs/ocr-auto.log) |
| test-parts-text-sheet-runtime.mjs | 0 | [日志](r2/logs/text-sheet.log) |
| test-parts-text-vector-runtime.mjs | 0 | [日志](r2/logs/text-vector.log) |
| test-poster-psd.mjs | 0 | [日志](r2/logs/poster-psd.log) |
| tsc --noEmit | 0 | [日志](r2/logs/tsc.log) |
| build --configLoader runner --outDir work/build-cache/p12x-fontpdf/dist | 0 | [日志](r2/logs/build.log) |

OCR 夹具中文为矩形条，实测仍回退 SimSun；该字体断言保留。仅将旧“兜底候选”文案断言改为“未找到更接近的字体，已用兜底”，以区分三种提示；颜色、确认和贴框几何断言保留。

先补断言再实现：[单测修正前](r2/logs/unit-before.log)与[真实标题修正前](r2/logs/font-runtime-before.log)均确实因应接受楷体却选 SimSun 退出 1；最终对应日志均退出 0。OCR 的[旧文案断言失败](r2/logs/ocr-auto-before-assertion-update.log)也保留。

所有浏览器测试使用本地隔离服务并阻止外部网络，逐个复用 1448。原 cache-hook.mjs 只将旧测试缓存重定向到本任务 G 盘目录，不改变输入或断言。pnpm 不在 PATH，使用已有 package.json 的相同 npm build 脚本；不安装依赖、不改锁文件。构建有既有大 chunk 提示及继承的 npm store-dir 配置提示，实际退出 0。

## 本轮改动与复现

生产文件：src/core/partsFontMatch.ts；src/core/poster/textLayout.ts（仅可选字段）。测试：scripts/test-parts-font-match.mjs、scripts/test-parts-font-match-runtime.mjs、scripts/test-parts-ocr-auto-runtime.mjs。其余改动仅本证据目录。

进程环境：TEMP/TMP/TMPDIR=G:/Project/momo-wt/p12x-fontpdf/work/build-cache/p12x-fontpdf；MOMO_QA_PORT=1448；MOMO_QA_NODE_MODULES=C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules。各测试分别设置 MOMO_QA_EVIDENCE 到 r2 下独立子目录。

字体实验：node scripts/test-parts-font-match-runtime.mjs。旧 OCR / text-sheet / text-vector / PSD 测试使用 node --import ./docs/qa/parts-workflow-20261104/p12x-fontpdf/cache-hook.mjs scripts/对应文件。类型检查：node node_modules/typescript/bin/tsc --noEmit。构建：npm.cmd run build -- --configLoader runner --outDir work/build-cache/p12x-fontpdf/dist。
