# P12-T4 结构化渐变、固定颜色数与孔洞叠放

工作区 `G:/Project/momo-wt/p12-vcore`，基线 `0e45d1d`。由 Codex 本人实施；未调用子 Agent、外部编码服务或模型，未启动 MOMO、未写 AppData、未提交或推送。缓存、隔离源码和构建产物均在工作区 G 盘。

## 算法与兼容

- 核心 colorCount 缺省保留原自动3–6色及肘部停止判断，显式2–32固定k。它是量化预算：原图色种不足时允许空簇，不凭空画出新颜色。
- 核心 gradient 缺省off、layering缺省cutout；新产品草稿auto/stacked，旧草稿缺字段不注入。三项值经草稿、runner冻结、Worker、候选严格白名单和回放指纹保留。quickElementFingerprint未改。
- 渐变在主色阶段purify后、removeNoise前识别；T5拿到的purified已含渐变。未改corrections.ts、structuredEditing.ts、VectorStructuredControls.tsx。
- GRADIENT_THRESHOLDS：十字保边去噪ΔE≤9，相邻边缘ΔE≤5，区域至少max(64px,全图0.1%)，跨至少两种主色，最多2048均匀样本，Lab拟合RMS≤3.2、跨度≥10，最多24个渐变区。先最小二乘线性场，再二次场估计径向中心和固定次数邻域优化；9个sRGB色标近似Lab场。扫描O(N)，拟合采样有界；Worker取消沿用terminate。
- 接受区合成一个调色板条目，删除完全被替代的量化色带；透明像素不跨越，Alpha沿用原覆盖率。残差或跨度不合格维持纯色。
- 同一部件内按外环包含关系叠放。底形孔洞须由已知上层覆盖，上层孔洞须有匹配底色或渐变预测色的孤岛证据（ΔE≤4.5）。包含允许0.75px拟合误差。拟合前删除冗余孔环/孤岛，上层自身evenodd孔洞保留。
- SVG使用局部defs、userSpaceOnUse和url(#id)。Worker回评与PNG预览共用渐变合同，移动同时平移路径和渐变。渐变核心分类按逐像素预测色计算并显式回退CPU；旧纯色GPU路径不变。

## 验证

red.log：实现前6项新能力失败、旧兼容测试通过。core.log：固定k、线性/径向渐变、噪点、硬边、文字独立、日字叠放和基线SVG/plan/parts/metrics逐字节一致（排除计时）。新增透明孔/异色内区、16MP有界扫描和导出协议测试，共10项通过；large.json记录16,777,216像素扫描9,311.7ms（独立扫描，不代表完整16MP管线耗时）。

runtime.json：端口1434隔离Vite、真实React/Runner/Worker；设置回开、候选参数、审计、局部调节、部件移动、取消、两个渐变件合入总稿通过。PNG预览与Worker回评MAE=0，移动后MAE=0。三主题各1张截图；已目视检查。新设置改为三行，断言每行高度<40px、触发器不裁切、各行不重叠。无原生桌面GUI验收。

截图左侧407×709首轮结果：

| 方案 | 对象 | SVG锚点 | 渐变 | RGB MAE | RGB RMSE |
| --- | ---: | ---: | ---: | ---: | ---: |
| 基线自动色 | 193 | 7174 | 0 | 10.7645 | 23.9279 |
| 自动渐变＋叠放 | 189 | 6203 | 0 | 10.5170 | 22.7978 |

实图不是合成渐变：大平滑区域与底部花草/山地经低色差像素连通，整体线性拟合残差约13.88，超过3.2，故保守回退。不能将这张图宣称为完整渐变恢复。自动3色下部分区域也不跨主色；固定8/16色诊断可检出一个小径向区。没有按样本名称、部件id或坐标特判。

## 输出链与PDF

svgAudit.ts原已有defs/linearGradient/radialGradient/stop白名单、外链拒绝和查环，新增输出实际通过，未放宽审计。apply.ts保留审计SVG；partsVector.ts已有每件id/url/href重命名避免串色；新增测试直接调用buildPartsSvg验证，未改非白名单文件。

smartExport.ts原样传SVG给Rust vector_export。PDF入口在src-tauri/src/export.rs，使用锁定svg2pdf 0.13.0的usvg解析及to_pdf，未将渐变替换为均值色。本轮不改Rust/Python、未运行原生PDF转换，不宣称Illustrator/Photoshop或打印验收。若宿主转换失败，保留可编辑渐变SVG作为最小保真输出，不静默改纯色。额外核实EPS的paint_color会取渐变首色；smartExport现在在打开保存窗口前明确拒绝渐变EPS，提示导出SVG或PDF。新增真实导出函数＋隔离IPC测试：线性/径向SVG逐字保留、PDF原SVG进入vector_export、渐变EPS零保存/零IPC、纯色EPS沿用原路线。

## 回归与旧断言

script-inventory.json保存原始rg清单与筛选理由；大量匹配仅通用structuredClone，无本轮调用关系。相关脚本在工作区内基线/当前源码快照分别执行，防止旧测试覆盖原证据；复用只读依赖，不安装。

完整结果、退出码和日志路径在regressions.json。缺未入库夹具、原生工具、旧端口等按基线对照记录；双侧超时不算通过。硬编码工作区外路径或Vite不满足本轮watch/入口限制的脚本记环境阻塞。未修改旧测试断言。首轮58个脚本已全部记录：22个双侧退出0、33个双侧退出1、1个双侧120秒超时、2个因默认主仓路径未执行。regression-review.json进一步对照最终36个非零/超时脚本的错误及失败断言签名，全部相同；不是只比较退出码。超时不计通过。后续补充回归使用各脚本原有环境覆盖参数，所有路径仍在本工作区，见supplemental.json。最终合并共59个脚本（regression-final.json）：23个通过、35个基线同类失败、1个双侧超时，失败签名无新增差异。summary.json保存本轮命令、退出码和所有改动源码/测试的SHA256。

| 必需检查 | 本轮结果 |
| --- | --- |
| test-vector-structured-gradient.mjs | 10/10通过，退出0 |
| test-vector-structured-gradient-runtime.mjs | 退出0，真实Worker及三主题检查通过 |
| tsc --noEmit | 退出0；build中再次执行tsc |
| npm run build -- --configLoader runner --outDir work/build-cache/p12-vcore/dist | 退出0；保留已有bundle体积提示 |
| test-vector-structured-unit.mjs | 基线/当前36/36通过、均退出0 |
| test-vector-structured-parity.mjs | 基线/当前同缺转矢量测试/画板1.png，均退出1 |
| scripts/qa/vector-structured-worker.mjs | 同缺P2c夹具，基线/当前均退出1；本轮新runtime已另验真实Worker |

首轮失败原因包含未入库的画板/duck图片、历史生成探针/报告、需预先运行的旧1430端口、旧边界桩缺useUi导出、旧参考协议模型配置缺some。隔离快照还漏了tsconfig.node.json/skills等非src资源；对应结果是测试环境阻塞，不能宣称生产基线本身有该缺陷。补充对照只补齐环境，不改旧测试及其断言。旧断言更新：无。

## 改动与复跑

完整文件清单见[summary.json](./summary.json)；首轮与补充日志引用均指向本工作区G盘work/build-cache/p12-vcore/regression-logs。

- 核心：structured/gradientRegions.ts、gradientPaint.ts；raster/types/pipeline/drawing/render/svgObjects/backend/core/compute/fallback/refit/index接入可选参数、渐变及叠放。
- 持久化/输出：types.ts、draft.ts、runner.ts、smartConfig.ts、structuredCandidate.ts、structuredRender.ts、smartExport.ts。
- 界面：VectorRebuildPanel.tsx结构化设置及小结、vectorRebuild.css局部三行布局。
- 新测试：scripts/test-vector-structured-gradient.mjs、test-vector-structured-gradient-runtime.mjs、vector-structured-gradient-utils.mjs。证据均在本目录。没有修改T5保留文件、Rust/Python或付费结果指纹。

PowerShell在工作区运行（复用已有依赖，不安装）：

```powershell
$env:TEMP="$PWD/work/build-cache/p12-vcore"
$env:TMP=$env:TEMP
$env:TMPDIR=$env:TEMP
$env:MOMO_QA_NODE_MODULES='C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules'
node scripts/test-vector-structured-gradient.mjs
node scripts/test-vector-structured-gradient-runtime.mjs
node node_modules/typescript/bin/tsc --noEmit
npm run build -- --configLoader runner --outDir work/build-cache/p12-vcore/dist
```

