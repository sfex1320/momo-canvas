# P12-T2：拆件 OCR 自动字体与免费去字

基线 `0e45d1d`，工作区 `G:/Project/momo-wt/p12-ocr`。续接并保留已有实现，补完测试、恢复忽略文字后的就绪迁移与证据。仅改 T2 白名单；未调用其他 Agent、真实绘画服务、MOMO 原生进程或 AppData，未改 Rust/Python、依赖与 T3 文件，未提交或推送。

## 字体策略

- 独立 `partsFontMatch.ts` 扫描完整本机登记表，中文／拉丁分池。思源、Noto CJK/SC、霞鹜文楷、得意黑、站酷、Source Sans/Serif、Inter、Roboto、Open Sans、Lato、Playfair Display、Merriweather 等开源族优先，其次 HarmonyOS Sans／MiSans；只选本机登记字体，不下载。
- 最多 24 个字体族，逐字体复用现有灰度边缘比对；开源距离乘 0.85、免费商用乘 0.93。逐字体异步让出主线程；按件 ID、文字 ID、文案、位置、源图和候选集合缓存，最多 64 条。海报精修 `matchPosterFonts` 源码及行为不变。
- 比对失败中文优先已安装宋体（SimSun／宋体），拉丁优先 Times New Roman；否则取对应文字池首个本机字体。中文池没有已知族时，分片比较字形与缺省回退，补入未知族。原生登记表没有完整 cmap，已知中文族按名字分类，罕见字符及自定义族的逐字覆盖没有完整保证；匹配是可调整候选，不认定原稿使用了该字体。
- 三条 OCR 路径自动保存字体族、PostScript 名、字重、样式、颜色及两个确认标记。手动添加自动给默认字体；恢复忽略行保留原条目的人工调整。低置信度提示／忽略与恢复入口保留，移除确认勾选，候选置前，仍可调整。
- 字号、行高、基线按 0.1 像素保存；字号输入最多一位小数。
- 旧稿空字体或字体卸载时，共享文字准备换本机兜底，提示存 `partsFontNotice`；原生文字进入 PSD／SVG／PDF 共用数据。整个字体清单不可用或真正渲染失败仍进 `assembly.warnings`，不伪造成功。

## 去字链路

1. 可编辑文字请求列出全部 `confirmedText`，明确图 1 文字只定位、不要照画，要求周围底纹、渐变、图案自然补全底板。新增清单只进请求，不进重绘指纹。
2. 图 2 上传副本先用本地 LaMa＋文字框蒙版；缺模型或执行失败时按框周边非蒙版像素的中值色填充。图 1、源图、`rawSrc` 保留；预处理失败不阻断。
3. 重绘后 OCR 命中残字，自动免费修补一次。蒙版取总稿映射框与结果 OCR 实际命中位置的并集，保留蒙版外原像素。
4. 修补后 OCR 清零自动 `candidate.adopted=true`；仍命中则保留候选／提示／手动采用入口，不循环重试、不增加绘画请求。OCR／LaMa 故障只提示，换图／换画布／修订／停止仍拒绝迟到写回。
5. 先重绘后开 OCR 也走同一路径；仅采用干净候选后，沿用既有手动采用的模式指纹迁移。续跑发现“恢复忽略行”少了此步：修补成功仍过期，已补齐。复现见 `logs/restore-ready-before.log`；修复后测试证明原素材保留、零绘画请求且就绪。

## 验证结果

全部指定命令退出 0。命令记录见 `regression-results.json`，最终汇总见 `validation-results.json`，日志在 `logs/`。

| 命令（脚本以 node scripts/ 运行） | 结果 |
| --- | --- |
| `test-parts-font-match.mjs` | 4 项 |
| `test-parts-ocr-auto-runtime.mjs` | 21 项，隔离 Vite 1432＋Chromium |
| `node node_modules/typescript/bin/tsc --noEmit` | 退出 0 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p12-ocr/dist` | 退出 0，仅大分包警告 |
| `test-parts-text-sheet.mjs` | 31 项 |
| `test-parts-text-sheet-runtime.mjs` | 30 项，最终修复后定向重验通过 |
| `test-parts-text-vector.mjs` | 12 项 |
| `test-parts-text-vector-runtime.mjs` | 49 项及 SVG／总稿子脚本通过 |
| `test-parts-text-color.mjs` | 8 项 |
| `test-parts-svg-text-runtime.mjs` | 24 项 |
| `test-quick-elements.mjs` | 50 项 |
| `test-quick-elements-runtime.mjs` | 67 项，及文字、TIF 9 项、识图 27 项子脚本通过 |
| `test-parts-redraw-background.mjs` | 52 项 |
| `test-parts-ready-compat.mjs` | 432 个变体与既有就绪规则一致 |
| `test-parts-comfy-engine.mjs` | 19 组 |
| `test-parts-popover-runtime.mjs` | 27 项 |

新运行时覆盖自动字段与颜色、无确认门槛、18.9 显示、完整去字清单、图 2 像素变化、自动 LaMa／采用、故障与缺模型降级、先重绘后 OCR、恢复忽略文字、手动文字、旧稿空字体进入④／导出、残字不自动采用、缓存、取消和迟到保护。1417 条模拟登记字体最多比较 24 族，计时器继续响应，PerformanceObserver 没有观察到超过 50ms 的长任务；这不是对任意大图与硬件的普遍时限承诺。

导出：`runtime/native-text.psd` 已由 ag-psd 回读两条原生文字。`runtime/pdf-payload.json` 验证 PDF 生产前端组装 SVG 的两个 text、已匹配字体及 `allowLiveText=true`。测试仅在内存编译时替换 PDF 桌面环境门，文件系统、对话框、原生转换均为桩，没有调用 Rust 转换器。真实 PDF 字体嵌入／Photoshop GUI／真实 LaMa 效果本轮未验，不把桩 OCR 清零当作客户海报视觉合格。

三主题各一张，已人工查看：`runtime/light.png`、`runtime/dark.png`、`runtime/black.png`。其他回归产物放 `work/build-cache/p12-ocr/regression/`，最终总稿定向回归放 `work/build-cache/p12-ocr/sheet-final/`；本证据目录仅 3 张截图。

环境：TEMP／TMP／TMPDIR 均为本工作区 `work/build-cache/p12-ocr`；MOMO_QA_NODE_MODULES 与 MOMO_QA_PYTHON 使用 brief 指定位置，MOMO_QA_PORT=1432，未全局设置 MOMO_QA_URL。需开发页的两个旧脚本使用只读 Vite，watch 忽略 work／docs／src-tauri，optimizeDeps.entries 限定 `scripts/qa/quick-elements.html`；其他旧运行时自建 HTTP，新运行时自建隔离 Vite。旧桩缺少无关导出的警告未影响退出码。自建服务／浏览器均正常关闭。

## 旧断言更新理由（逐条）

- `test-parts-comfy-engine.mjs`、`test-parts-redraw-background.mjs`：只为 partsText 桩补两个新增接口，返回原参考图／结果，保留引擎与背景断言。
- `test-parts-text-vector-runtime.mjs`：透明件 OCR 2→6 次（原黑白识别、修补前定位、修补后复检各两次）；识别改断言自动确认和字体确认；去字按钮改为自动可用，并检查人工校对框不存在；手选 Arial 定位限定下拉选项，避免已选当前值同名冲突。像素、残字、PSD／SVG、组装与取消断言不变。
- `test-parts-text-sheet-runtime.mjs`：人工勾选改检查勾选框不存在，保留手动换字体；请求从“不得含原文”改为“列出共赴新程／Happy 并要求去除”；残字仍要求候选不采用，提示含原文，允许质量检查提供完整说明。
- 同一总稿脚本：字体清单被桩置空时仍要求 warnings、零原生文字和 PSD 位图回退；错误匹配从具体“Microsoft YaHei”改为“本机／字体”，因为现由真实渲染验证报错，已删除指定字体前置抛错。没有让空字体清单冒充成功。
- 同一总稿脚本：已有结果免费路径 LaMa 1→3 次（开总稿 OCR 自动去字、切结果 OCR 自动去字、原手动重试）；绘画调用仍为 0。
- 同一总稿脚本：恢复行改为自动确认及字体确认，保留原行 ID／坐标／来源／置信度／候选未采用等检查；“零额外 OCR”改为精确增加 4 次（透明件修补前后各黑白两次）。恢复行本身不重跑最初 OCR。
- 新性能测试最初把 24 个候选等同“独立计时器至少触发 24 次”，浏览器调度不保证对应。现查计时器继续响应、24 族上限、缓存命中及实际长任务观测，没有放宽 50ms 检查。

没有缺夹具／写死主仓路径的遗留失败，未改其他旧断言。完整回归后仅补恢复行采用成功时的指纹迁移；新 21 项运行时及总稿 30 项在最终修复后复验，其他结果复用同一环境下未受影响的已通过检查。

## 变更文件

核心：`partsFontMatch.ts`（新增）、`partsText.ts`、`partsTextSheet.ts`、`partsPrompt.ts`、`quickElementRules.ts`、`quickElements.ts`、`types.ts`。界面：`PartSheetTextControls.tsx`、`PartTextControls.tsx`。新增两个测试，更新上述四个旧脚本，另加本证据目录。既有文件保持 CRLF，修正上轮留下一处混合 LF；`git diff --check` 退出 0。
