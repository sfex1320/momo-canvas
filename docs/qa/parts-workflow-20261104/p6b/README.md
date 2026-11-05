# P6b 拆件识别核心验收 · 2026-11-04

本轮直接在主仓白名单内实施，无委派、无提交或推送、无新增依赖、无 Rust 改动、无真实模型请求；未启动、强杀或重启 MOMO。浏览器全部为后台无头 QA。原有未提交修改保留，起始源码/测试在 [before/source](before/source/)。P6c 继续负责界面与结构化字段编辑，本轮只提供核心 API 和兼容的 description 文本。

## 改动文件

- `src/core/partsDetect.ts`：连接/范围双掩码、递归拆分、前景包围检查与浅色边界归属。
- `src/core/quickElements.ts`：先本地后单次 AI 的混合框选、1024 JPEG 识图副本、自动填 spec、命名保护与阶段秒数；复用原停止/草稿守卫。
- `src/core/partsPrompt.ts`（新）：纯函数 `composeItemPrompt`。
- `src/core/quickElementRules.ts`：spec 重绘文本、文字原文、条件指纹和组合件描述。
- `src/core/types.ts`：仅 `QuickElementItem.spec` 一个可选字段。
- `AGENTS.md`：仅新增顶部 P6b 一行，后文与起始快照逐字节相同。
- 原测试：`scripts/test-parts-detect.mjs`、`scripts/qa/parts-detect.mjs`、`scripts/test-quick-elements.mjs`、`scripts/test-quick-elements-runtime.mjs`。
- 新测试/工具：`scripts/qa/parts-detect-fixtures.mjs`、`scripts/test-parts-recognition-runtime.mjs`、`scripts/test-parts-p6b-suite.mjs`。
- 本证据目录。所有构建/缓存/浏览器临时文件位于 G 盘；复用 G 盘项目依赖与 Vite 缓存，C 盘既有 Playwright 依赖只读。

## 算法与参数

1. 边缘取样、底色中位数、70 分位噪声、纯色判定与原 P1a 相同。透明边缘超过 60% 使用 Alpha；否则 RGB 取逐通道最大绝对差。噪声大于 28 或边缘吻合率低于 78% 拒绝本地检测。
2. **范围掩码**维持 `max(32,min(36,noise+8))`，保留浅色边界；**连接掩码**用 `max(64,范围阈值)`，排除浅灰外轮廓/阴影。透明底两者都用 Alpha≥16。真实白底为 `[254,254,254]`，两阈值为 32 / 64。
3. 网格长边≤1600，最大池化保留细线。连接掩码以长边 0.6% 四舍五入作方形膨胀后8连通。原稿半径9、半尺寸4、双尺寸降采样后10；保留既有 `mergeRadius` 可选参数。
4. 连通块外框超过网格面积25%，或外框超过2.5%且强前景填充率低于12%，把该块局部掩码的半径逐次减半重算，最低1。已拆分的组用多源等距扩展分配浅边，扩展不会重连组。新合成测试验证大块会拆成两件；四版真实总稿由双掩码直接分开，无需触发递归。
5. 范围掩码用同半径连通以补回断续细边：仅有一个强前景归属时补给该组；有多个归属时保留分离。无强归属的浅色外环保留到包围检查。这一步恢复旧截图“1”领奖台的浅灰边框，避免仅保留金色数字。
6. 包含合并先检查真实 fgBox 包含，再从内件中心沿32个外扩方向寻找外件的范围前景。至少16个方向命中且四象限均有证据才合并；仅外接框包含不成立。闭合边框内数字仍合并，L形大框内独立件不再被吞。
7. 前景面积与 fgBox 回扫原始像素，未使用膨胀面积。沿用0.05%最小面积、长边1.2%上下文边距、行列排序与48件上限。少量可能包围正文的细框先保留到包围合并，再做最小面积过滤。

原算法在真实总稿为12件，首框占图约52.09%，吞并左半张；[失败框图](red/real/original.png)及[原始结果](red/real/real-sheet.json)已保留。参数探测原算法的阈值/半径对比见 [probe-thresholds.json](probe-thresholds.json)：64阈值能在0.6%半径分开21件，而80及以上开始丢失浅边锚点，因此使用严格连接＋宽松范围，未修改夹具。

## 真实总稿与变体

| 版本 | 尺寸 | 检出 | 最大单框 |
|---|---|---:|---:|
| PNG 原稿 | 1448×1086 | 21 | 20.46% |
| JPEG 质量80 | 1448×1086 | 21 | 20.46% |
| 0.5倍 | 724×543 | 21 | 20.39% |
| 2倍 | 2896×2172 | 21 | 20.44% |

全部满足关键件分开、标题完整、三草/三领奖台独立、PLAY/爆炸线/速度线分开和单框≤30%。四版编号均按预期1–21对应，无额外碎件。**逐件名称、全部精确框与四张标注图见 [检出表](detection-table.md)**；检测在浏览器解码真实 PNG/JPEG 后执行，没有替换为模拟像素。

旧截图仍21件，标题、路牌完整各一件，另新增浅灰领奖台完整性断言：[标注图](after/screenshot/detect-mengchong.png)、[坐标与诊断](after/screenshot/detect-mengchong.json)。截图里的右下界面角标保留，不能恢复其遮挡像素。

## AI 路线与请求大小

- 点击 AI 识别时先在原总稿像素上运行 `detectSheetParts`；`uniform && parts.length >= 1` 时固定使用本地框，仅上传一张编号叠框图，由 AI 逐件补名称、角色、文字和结构化描述。
- 其余情况（含均匀底但零件数为0）上传无框总稿，由 AI 同时给0..1框与描述。有效项最多48。
- 两条路线都只调用一次 `chatStream`，不自动补跑、换模型或串行请求第二轮语义。本地框选按钮仍为零模型请求；已有框走 `describeQuickElements` 时一次请求，保留两张缩小的总稿/编号图。
- 所有识图副本先白底合成，长边≤1024，JPEG质量0.85；编号按归一化框画到副本。源图、`sourceSize`、裁片、高清重绘的完整参考均不缩小。
- 进度为“本地检测 / 上传识别 / 解析 · 已用 N 秒”，等待模型每秒更新，完成/异常/停止均清理计时器。两路均验证停止、换图、改版、切画布的迟到保护。

真实原稿识图的改前输入为1448×1086 PNG **1,587,170字节**；改后单张编号JPEG为1024×768 **178,011字节**，减少约88.8%。这是图片二进制大小，非包含Base64/文字的HTTP总大小。改前代码直接传 `assetToDataUrl(sourceSrc)`，原字节来自真实夹具；改后由浏览器解码实际请求副本核验尺寸和字节，[记录](after/runtime/recognition/request-bytes.json)。未测真实模型耗时或命名准确性，桩模型仅验证调用次数、协议与写回。

## spec 与组合

```ts
spec?: {
  appearance: string; colors: string; shape: string; material: string;
  text: string; completion: string; extra: string; source: 'ai' | 'user';
}
```

两条识图系统提示与 AI 命名均要求返回 `name/role/text/appearance/colors/shape/material/completion/extra`；每个描述字段约60字内，只描述本件，读不清文字留空、不猜字。非法或缺失字段为空串，非法角色回退装饰，非法框/索引被忽略，重复索引只认首个。返回 spec 自动设为 `source:'ai'`，部分编号缺席时保留本地框并填空 spec。

`source:'user'` 始终不覆盖；名称不再是“部件 N”或默认组合名、description 已手改时也不覆盖，沿用 P1b 的保守判断。编号前移和默认组合名称仍允许命名。自动生成的 `description` 同步为兼容文本；新重绘以 spec 为准。

`composeItemPrompt(item)` 以固定顺序组合非空字段，示例：

```text
外观：短腿柯基，吐舌奔跑
色彩：橙黄、奶白与黑
形状：圆润侧身轮廓
材质：平涂、深色描边
补齐要求：补齐尾部轮廓
用户补充：保留耳部粉色
```

text非空时另有“文字原文：…”一行。无 spec 时直接返回旧 description，旧请求与指纹逐字节不变；有 spec 时组合文本替代 description，全部七字段及 source 追加到指纹。组合件汇集各件描述，避免只继承第一件 spec。

## 测试与证据

最终八项命令退出码均为0，结果见 [after/commands.json](after/commands.json)。基线 [before/commands.json](before/commands.json)，原始输出位于两目录的同名log。本轮实际差异（相对起始快照）见 [task-review.diff](task-review.diff)，最终源码/测试哈希及范围证明见 [source-sha256.json](source-sha256.json)。

| 命令 | 改前退出码 / 通过数 | 改后退出码 / 通过数 |
|---|---|---|
| `node scripts/test-parts-detect.mjs` | 0 / 13 | 0 / 20 |
| `node scripts/qa/parts-detect.mjs` | 0 / 4 | 0 / 5 |
| `node scripts/test-quick-elements.mjs` | 0 / 19 | 0 / 23 |
| `node scripts/test-quick-elements-runtime.mjs` | 0 / 121 | 0 / 146 |
| `node scripts/test-parts-text-vector-runtime.mjs` | 0 / 54 | 0 / 54 |
| `node scripts/test-parts-cross-origin.mjs` | 0 / 17 | 0 / 17 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 1门禁 | 0 / 1门禁 |
| `npm run build` | 0 / 1门禁 | 0 / 1门禁 |

运行时121项=主执行器58＋文字/矢量42＋SVG文字12＋分层TIF9；本轮另加P6b识图核心25项，合计146。直接运行文字/矢量命令的54项包含42＋12，因此表中存在按要求重复的回归范围，不作跨命令独立用例数累加。类型/构建按各1门禁列出。

先观察失败再修复的记录：真实总稿12件 [red-detect.log](red-detect.log)、缺组合函数 [red-rules.log](red-rules.log)、旧AI16上限/无混合框 [red-runtime.log](red-runtime.log)、浅灰领奖台缩成数字 [red-screenshot-podium.log](red-screenshot-podium.log)。未降低件数、分离或像素断言。

首次基线浏览器在Vite冷编译时导航30秒超时，日志 [runtime-cold.log](before/runtime-cold.log)、[runtime-cold-retry.log](before/runtime-cold-retry.log)；仅把测试初始导航等待改为120秒，重跑基线通过，业务断言和请求时限未放宽。首轮改后因混合路线增加第二行，“重绘本件”选择器不再唯一，已明确选择首件继续原交付回归，保留 [初轮日志](after/runtime-initial.log)。

复现：

```powershell
$env:TEMP='G:/Project/momo智能画布/work/build-cache/tmp'
$env:TMP=$env:TEMP; $env:TMPDIR=$env:TEMP
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
node scripts/test-parts-p6b-suite.mjs after
```

该脚本仅启动隔离Vite QA服务，退出时关闭自建服务；不运行tauri dev或操作用户应用。构建仍有既存的大chunk提示，未改构建门禁或拆包配置。
