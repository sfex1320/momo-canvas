# P17-A2：真实 OCR 验收检查修正与框外像素定位

本轮只修改三个 P12 真实验收脚本；产品代码、`supplementPartTextLines`、阈值及绘画桩的 P16 契约均未修改。界面无变化，因为改动仅在 QA 度量与环境预检中。未提交、未推送，未调用外部 Agent、Python、付费模型、GPU 或 ComfyUI。

## 修改

- `scripts/p12-text-real-native.mjs`：`MOMO_QA_PDFTOTEXT ?? 'C:/Program Files/Git/mingw64/bin/pdftotext.exe'`，编译前检查存在；E2E 真实环境预检也列出该工具。
- `scripts/p12-text-real-browser.mjs`：清字只取有效 editable 部件的 `texts`，排除 ignored/dismissed。原图文字框外圈中值决定深/浅极性，前后固定同一极性；透明原生文字层按 Alpha 取实际墨迹紧框。
- 源行先限定几何重叠，再规范化后精确匹配；同位置 OCR 切词允许精确拼回。不同位置的同名行、子串行不合并。墨迹清单来自④实际可见的原生文字图层，不再遍历全部转换行/位图兜底。
- `scripts/p12-text-real-e2e.mjs`：框外保护改用**合并补行后的本次授权行**，不再用合并前的旧框并上总稿 OCR。
- 本目录 `recheck-evidence.mjs`：直接加载被测脚本的度量函数，离线重算复制的报告、PNG 和实际 PSD 文字缓存；包含反例、PDF 环境检查和两张定位图。`--baseline` 加载 `f97265c` 的浏览器度量，用于复现修正前失败。

门槛保持：残留比例 **<0.1**，墨迹 IoU **≥0.70**，中心偏移/原稿墨迹短边 **≤0.25**，Alpha **≥128**，深色亮度 **<128**（浅色按反向亮度同门槛），框外通道容差 **0**；文字框仍外扩 **12%、至少2px，再加1px**。

## 对复制证据的重算

输入：`work/build-cache/p17-diag-evidence/report.json` 及各场景 PNG/PSD/PDF。逐行结果见 [current-recheck.json](current-recheck.json)，原度量反例见 [baseline-recheck.json](baseline-recheck.json)。这不是一次新的真实 OCR/LaMa 执行。

**输入与诊断描述存在差异**：这份报告的 `single` 部件框为 `[0,0,1,1]`，merged/mixed 最终也覆盖整张截图。界面文字确实在其 `texts` 中，44/45/45 行均有实际原生文字导出。它们不是本证据里的“部件外未渲染行”。因此没有按海报区域硬裁，也没有删除界面文字的验收；54 条总稿 OCR 换成实际授权行，且修正浅字极性后重算。

| 场景 | 旧清字：检查/失败行 | 新清字：授权/失败行 | 旧框外变化像素 / 最大差 | 新框外变化像素 / 最大差 |
|---|---:|---:|---:|---:|
| single | 54 / 52 | 44 / 0 | 0 / 0 | 0 / 0 |
| merged | 54 / 52 | 45 / 0 | 58 / 14 | 0 / 0 |
| mixed | 54 / 52 | 45 / 0 | 647 / 152 | 0 / 0 |

“秋日”“限定美好”三场景的清字剩余比例均为 **0**。

原浏览器的逐层 `rendered.src` 没有复制进 JSON。墨迹重算使用**实际导出 PSD 的逐层缓存位图**，保留报告的预览比例；PSD 层位置取整，与原浏览器缓存可能相差不超过约1px。因此以下结果用于离线定位，不能冒充浏览器重新执行结果：

| 场景 | 原报告 IoU / 偏移失败行 | PSD 离线重算 IoU / 偏移失败行 |
|---|---:|---:|
| single | 43 / 43 | 4 / 0 |
| merged | 44 / 44 | 4 / 2 |
| mixed | 44 / 44 | 3 / 0 |

源匹配修正后，“秋日”只匹配原位“秋日”，不再并入 x≈1178 的“秋日主题海报”。PSD 离线 IoU 为 **0.7902 / 0.7973 / 0.7973**，中心偏移比例 **0.0303 / 0.0396 / 0.0396**；“限定美好”三场景 IoU **0.7835**、偏移 **0.0641**，均满足原门槛。

仍未达标的行完整保留：single 为“海报快速配方”“图层通道路径”“主画面异形边框..题+主画面年份”“相对短边”；mixed 为“海报快速配方”“图层通道路径”“相对短边”。merged 的前两行仍较窄，另两行因独立 OCR 文案不一致而没有精确源匹配（“银杏留言板+留...组+留言板标题”“相对短动”）。未改用子串、放宽门槛或将这些行排除。

## 框外变化的根因

- **merged：58像素**全部位于 **x=1380..1437，y=214**，最大差14，对应“填充：100%”下沿。合并前 OCR 分词框/独立总稿 OCR 框的并集没有覆盖补回完整行后的外扩范围。本次实际授权框来自 `[1323,186,112,26]`，外扩后为 `[1319,182,1439,216)`，覆盖全部58像素。
- **mixed：647像素**由相同58像素，加 **589像素**组成。后者分布在 **x=734..1028，y=420..457**，对应合并后补回的“整稿光效调色质感抠图人像”完整行 `[676,424,350,30]`；其授权外扩框为 `[671,419,1031,459)`。旧独立 OCR 是“整稿”“光效”“调色”“质感”“抠图”“人像”等分词框，漏掉整行标注包含的词间隙和上下沿。
- 三场景变化像素在**实际图2标注蒙版以外均为0**。没有发现去字合成羽化溢出框外的证据，所以没有修改 `partsText.ts` 或 `partsTextRepair.ts`。
- merged/mixed 仍有 A1 负责的两条“填充：100%”，两条最终几何完全相同；重复本身不扩大这个并集。**A1 合并后需复测**，本轮不改 `supplementPartTextLines`。

定位截图：粉色为旧断言遗漏的变化像素，绿色为本次实际授权框。[merged](merged-outside.png)、[mixed](mixed-outside.png)。

## 执行结果

| 检查 | 退出码 | 结果 |
|---|---:|---|
| `node docs/qa/p17/a2/recheck-evidence.mjs --baseline` | 1（预期） | 两个反例均复现：浅字清除后旧比例2.7778；旧匹配错误并入远处子串/同名行 |
| `node docs/qa/p17/a2/recheck-evidence.mjs` | 0 | 10项断言通过；包含保留原字仍拒绝、10%残留仍拒绝、保护行范围、原位精确匹配、位图兜底排除 |
| 同上：PDF回读 | 0 | PATH置空仍成功调用完整路径，三份实际 PDF 均能检索原生文字；显式覆盖及缺工具提前失败也通过 |
| `node --check`（三个修改脚本＋离线脚本） | 各0 | [syntax-checks.json](syntax-checks.json) |
| `node scripts/test-parts-text-sheet.mjs` | 0 | 31项通过 |
| `node scripts/test-parts-text-vector.mjs` | 0 | 12项通过 |
| `node scripts/test-parts-text-color.mjs` | 0 | 8项通过 |
| `node scripts/p12-text-real-e2e.mjs --dry-run --out docs/qa/p17/a2/dry-run` | 1 | 环境阻塞：沙箱拒绝监听 `127.0.0.1:1840`，EACCES；未执行浏览器断言，不能记为通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | full，154通过、0失败、20未覆盖、10部分覆盖，218.6秒；只静态打包，不是整套业务回归 |
| `git diff --check -- scripts docs/qa/p17/a2` | 0 | 无空白错误；三个原脚本保持CRLF |

端口配置1840–1849；打包预检保留 full 档，在十个授权端口内用10个总槽、6个浏览器槽。未执行整套回归、真实 OCR/LaMa、Rust 重编译或原生桌面验收。`--dry-run` 首次缺运行库变量，显式补齐 `MOMO_QA_NODE_MODULES` 后仍被端口权限阻塞；最终日志为 [dry-run.log](dry-run.log)。

完整预检：[bundle-check.log](bundle-check.log)、[静态预检汇总](bundle-check/bundle-check/summary.json)。每条静态未覆盖/部分覆盖原因保留，没有按通过处理。任务汇总见 [summary.json](summary.json)。

收尾清理：尝试校验并清理本轮 `work/build-cache/p17-a2` 时，执行策略在命令启动前拒绝，工具仅返回 `blocked by policy`。没有换命令、工具或权限模式绕过；本轮缓存保留，未释放空间。原诊断证据、夹具和 `node_modules` 未清理。

## Claude 沙箱外补跑

以下命令只供沙箱外执行；本轮没有访问诊断报告所引用的 AppData Python/模型。真实环境变量从**本工作区复制的诊断报告**恢复，worker 与图片强制使用当前工作区。保留本地真实 OCR/LaMa，绘画仍使用测试桩，不发真实付费请求。

```powershell
Set-Location 'G:/Project/momo-wt/p17-a2'
$cache = Join-Path $PWD 'work/build-cache/p17-a2'
New-Item -ItemType Directory -Force $cache | Out-Null
$env:TEMP = $env:TMP = $env:TMPDIR = $cache
$env:MOMO_QA_CACHE = $cache
$env:MOMO_QA_EVIDENCE = Join-Path $PWD 'docs/qa/p17/a2'
$env:MOMO_QA_PORT = '1672'
$env:MOMO_QA_NODE_MODULES = 'C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
$env:MOMO_QA_PDFTOTEXT = 'C:/Program Files/Git/mingw64/bin/pdftotext.exe'

node scripts/p12-text-real-e2e.mjs --dry-run `
  --image work/build-cache/parts-fixtures/autumn-poster-screenshot.png `
  --out work/build-cache/p17-a2/dry-run-outside

$diag = Get-Content -Raw work/build-cache/p17-diag-evidence/report.json | ConvertFrom-Json
$env:MOMO_QA_PYTHON = $diag.environment.python
$env:MOMO_POSTER_MODELS = $diag.environment.models
$env:MOMO_QA_POSTER_WORKER = Join-Path $PWD 'tools/poster/worker.py'
node scripts/p12-text-real-e2e.mjs `
  --image work/build-cache/parts-fixtures/autumn-poster-screenshot.png `
  --scenario single,merged,mixed,uncooperative `
  --out work/build-cache/p17-a2/real-rerun
```

A1 整合后再补一次同命令。核对剩余字体墨迹失败、精确文案不一致及原有重复行断言（旧断言还会把不同位置的“风格”记为重复）；这些尚不能标为整体真实端到端通过。PNG/PSD 等大产物先保留在上述 G 盘缓存，归档时仅将必要汇总和截图放本目录，总量控制在20MB内。仓库忽略 QA JSON/脚本/图片，整合时如需入库须由主端显式选取；本轮未改忽略规则或暂存文件。
