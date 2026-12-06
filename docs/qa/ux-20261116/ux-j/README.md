# ux-j：本轮合入后新增回归失败收尾

工作区：`G:/Project/momo-wt/ux-j`。基线：`b96db6e5`（含 ux-a～ux-g）。完成范围为任务表内五类新增失败及同源测试宿主问题；没有修改或执行用户列明的九类基线失败，没有运行整套回归。只使用本机命令和内置子代理，没有调用外部编码服务、cx 或另起 Codex CLI，没有提交、推送或启动用户软件。

## 结果

- 指定失败测试全部通过，包括 PDF `--native`、多选缺省端口1705与外层端口1512。
- `npx tsc --noEmit`、生产构建、`test-p18-w4-bundle`均退出0。主包 **1,932,290字节**，与本轮给定基线完全相同，低于2,000,000门槛；按需入口、sourcemap归属及最终文件字节核对通过。
- 最终版本导演台走查由主审独立执行：16/16通过、无页面错误，33,829ms；300,000ms总门槛未变。单跑未复现回归中的308秒超时，不将本次通过冒充整套并发负载已复现或已验收。
- 产品改动仅三处MCP对外文案。入库、去重、画布、迁移、生成或请求逻辑均未改变。

## 1. 拆件/快速元素到 skillStore 的完整引用链

归类：新增动态副作用使测试隔离边界过期，不是本轮新增的首屏静态大模块。

原始两测试不带Markdown loader均已复现退出1，错误为7个`SKILL.md?raw`。随后使用原测试的esbuild入口和替身规则生成诊断metafile，记录每条边的kind。结论：**不存在从测试入口到skillStore的全静态路径**；两者首先经过同一个`dynamic-import`。esbuild不启用splitting的单文件打包仍会解析并链接动态目标，因此也会报loader缺失。

PDF测试的真实打包入口是`src/core/partsAssembly.ts`。其最短路径如下（除第一条注明的动态边外，后面全部为静态import）：

```text
scripts/test-parts-pdf-font-fallback.mjs 的 build(entryPoints)
→ src/core/partsAssembly.ts:432
─ dynamic-import → src/core/localEditLandingAssets.ts:2
→ src/core/stores/assetStore.ts:7
→ src/core/stores/boardStore.ts:33
→ src/core/stores/directorStore.ts:13
→ src/core/directorMigration.ts:15
→ src/core/directorEngine.ts:23
→ src/core/stores/skillStore.ts:14
→ src/core/agentRuntime/skillSeeds.ts:2–7
→ 六份 skills/*/SKILL.md?raw
```

第七份Markdown是`skillStore.ts:2`直接导入的`skills/poster-reconstruction/SKILL.md?raw`。PDF原替身只匹配`./stores/boardStore`，没有匹配assetStore内部的`./boardStore`，因此从资产库又进入真实画布store。

快速元素测试先打包纯规则和检测模块，这两次不涉及skillStore；失败的是第三次`stdin`导出真实`partsPreviewLayers`：

```text
scripts/test-quick-elements.mjs 的第三次 build(stdin)
→ src/core/partsAssembly.ts:432
─ dynamic-import → src/core/localEditLandingAssets.ts:3
→ src/core/stores/boardStore.ts:33
→ src/core/stores/directorStore.ts:13
→ src/core/directorMigration.ts:15
→ src/core/directorEngine.ts:23
→ src/core/stores/skillStore.ts:14
→ src/core/agentRuntime/skillSeeds.ts:2–7
```

这里组装测试替身只作用于`partsAssembly.ts`的直接importer，入库桥的画布store引用不会被它拦截。另有`localEditLandingAssets→assetStore→boardStore`的同义支路。`directorMigration→directorEngine`的后半段为既有依赖，`git blame`显示早于本轮；没有把它扩展成一次迁移/导演台重构。

判断与修复：`collectLocalEditLanding`必须在成品提交后读取所属画布和资产库，带store符合其职责；产品已经将它放在实际组装落定后的`await import`中，未为了预览或纯判断静态导入它。因此保留产品按需边界，在这两个只测PDF导出或预览的宿主中补上`localEditLandingAssets`执行边界，并让误调用收录或入库报错时明确抛错。**没有给实际测试加loader**，没有把收录换成静默空桩。真实收录桥和`assembleParts`提交后的收录路径另由`test-local-edit-landing-assets`实跑通过。

证据：`dependency/{parts,quick}-before-{metafile,chains}.json`与对应after文件，修后chains里静态及含动态的skillStore路径均为null。`dependency/trace.mjs`仅是诊断工具：临时允许Markdown以产出图；PDF图还将原测试已有替身标为external，避免无关边界导出错误阻断图生成。该诊断不作为业务验收，业务验收直接运行原测试且没有loader。

## 2. 矢量投影集成缺少utils/assetFiles导出

归类：测试替身过期。

`assetStore→utils`合理：资产库本来是store；`utils.ts`只静态引入`errorText.ts`和`nanoid`，没有反向引用store。新增入库分支由`vectorRebuild/apply.ts`动态加载`localEditLandingAssets`触发，也会被非splitting测试继续链接。实际11处缺导出是3个utils函数（`hashDataUrl/sanitizeFilename/dataUrlToBytes`）和8个assetFiles函数，并非11个utils函数。

集成测试通过读取`test-vector-reference.mjs`前导共享同一宿主，因此修共享前导，避免复制整套边界。utils新增导出接真实纯模块；格式识别、缩略图、稳定资产身份及Blob缓存接从真实assetFiles源码按AST提取的实现，缺定义即失败。磁盘读取继续限制为隔离的`__q.files`夹具，不触碰真实资产，不添加空桩。集成19项、本体与复用宿主的重绘生命周期5项均通过。

按要求搜索`boundary:utils|mock:.*utils`没有源码字面匹配，因为`boundary:utils`是esbuild生成的虚拟模块名。扩展审计为61文件/66处utils定义及49处assetStore边界，记录在`mcp-utils/utils-audit.json`。同源消费者仅projective-integration和redraw-lifecycle，均已验证；其他矢量utils宿主未引入apply收录链或已隔离assetStore，无需机械补全。分类说明见`mcp-utils/notes.md`。

## 3. MCP显示名称

归类：测试预期过期及对外文案遗漏。

成功审阅断言改为「VOSR 超分」。MCP工具说明、连接指令、任务审阅统一使用现行显示名；审阅不再将已下架的图片SeedVR2作为可选图片方式宣传，视频仍保留本机ComfyUI/SeedVR2要求。未改engine、selfSig、历史标签或兼容读取。测试中「VOSR 2.0 缺少插件权重」是错误原文透传夹具，保留以验证传递，不是对外方式目录。

## 4. QA端口、证据和工作区路径

归类：测试环境硬编码。

- 多选测试移除1700–1719专用范围，优先使用`MOMO_QA_PORT`，缺省仍1705，只校验合法端口。该测试仅一个Vite服务，不需要多端口或嵌套驱动。缺省与1512分别20项通过、各19张截图。
- 逐项审计本轮`test-ux-*`、`test-node-edit-assets-ui`、`test-background-smooth-real`和`test-ux-f-*`。没有发现其他嵌套多端口。真实背景测试的绝对主仓输入改为当前工作区相对路径/可选`MOMO_QA_REAL_INPUT`，证据写`MOMO_QA_EVIDENCE`；缺省1791改2029，避开Windows保留段。
- walkthrough缺省1800改2034，仍由外层端口优先。多选、资产库UI、walkthrough继承外层TEMP，不覆盖为旧worker目录；证据均支持`MOMO_QA_EVIDENCE`。
- 审计中`G:/chosen`、`G:/one-folder`等是内存替身数据；C盘Playwright/ffmpeg路径是现有只读工具，不是构建/缓存/证据落点。清单见`ports/notes.md`。

真实背景图片处理未执行：本工作区缺少`work/build-cache/yang-bg/raw`夹具。只完成路径/语法审计，不跨工作区读取真实素材，不声称图片处理通过。

## 5. walkthrough耗时和策略

归类：测试等待/诊断与负载调度问题。

仅增加计时的原脚本副本：43,908ms，最慢业务步为「尾帧接力串行生成四段并每段释放显存」11,546ms；Vite启动累计5,002ms、页面就绪累计9,140ms。重载只用1,182ms，已复用同一页面，不是主要瓶颈。这条用例保留真实视频解码、尾帧提取与轮询，资源竞争会放大耗时。另一个风险是原用例吞掉首错后仍继续依赖失效状态，后续每步可再等60秒，可能将首错放大成整项超时。

修改：1500ms固定等待改为本轮轮询事件条件；100ms固定等待改为本轮队列接受事件及提交数确认，按eventStart排除旧事件。逐步输出计时；状态链首次失败即写完整报告并终止，避免无意义级联等待。16个步骤和真实视频/轮询、重载持久化、10张截图均保留；60000ms交互等待与300000ms总门槛不变、不增加重试。

策略仅新增`test-ux-f-walkthrough.mjs:{lane:'serial'}`，使用现有最后独占段，不修改驱动执行内核。当前驱动已按每测试生效策略计算指纹（`integ-inputs.mjs`的driverCoreFiles不包含策略全文）：本条通常只使walkthrough自身失效。现有指纹自测实测：改别项策略仍2命中，改自身策略仅1项失效，改执行内核才全失效。未改policyVersion、内核或全局并发；保守闭包仍以实际`--explain-cache`为准，不机械承诺所有其他项一定命中，也不误报本条必然导致全套冷跑。

修后子代理走查37,050ms；TEMP继承小修后主审独立运行最终版33,829ms，最慢四段接力6,971ms。负载和冷缓存不同，仅作观测，不把全部时间差归因于等待修改。

## 修改文件清单（12个跟踪文件）

| 文件 | 改动 |
| --- | --- |
| `scripts/test-parts-pdf-font-fallback.mjs` | 隔离非导出职责的组装收录，意外调用明确失败 |
| `scripts/test-quick-elements.mjs` | 真实预览测试补同一收录/报错执行边界 |
| `scripts/test-vector-reference.mjs` | 共享边界补真实utils和assetFiles实现 |
| `scripts/test-local-mcp-processing.mjs` | 新显示名断言 |
| `src/core/localMcp/tools.ts` | MCP工具说明名称 |
| `src/core/localMcp/runtime.ts` | MCP连接指令名称与准备条件 |
| `src/core/localMcp/tasks.ts` | MCP任务审阅名称与视频/图片方式说明 |
| `scripts/test-multiselect-ui.mjs` | 端口参数、继承TEMP |
| `scripts/test-background-smooth-real.mjs` | 相对输入、证据变量、合规默认端口与缓存 |
| `scripts/test-node-edit-assets-ui.mjs` | 继承TEMP并将缓存置其下 |
| `scripts/test-ux-f-walkthrough.mjs` | 条件等待、计时、首错停止、端口与TEMP |
| `scripts/qa/p13-integ-policy.mjs` | 仅该项进入现有独占段 |

交付文件另有本README及`dependency/`、`logs/`、`ports/`、`mcp-utils/`、`walkthrough/`、`native-results/`和`verification.json`。未改SmartCanvas、assetStore、nodeEdit或入库产品逻辑。共享矢量前导与三个MCP文案文件是任务指定入口之外的必要局部改动，理由如上。

## 验证命令、结果与退出码

所有命令cwd为本工作区；TEMP/TMP/TMPDIR显式`work/build-cache/ux-j/tmp`。证据目录均为本目录对应子路径。Node扩展依赖读取现有`MOMO_QA_NODE_MODULES`；原生分片显式设置`MOMO_QA_NATIVE_PDF_CACHE=本目录/native-pdf`、`CARGO_TARGET_DIR=本目录/native-target`；npx缓存指到`tmp/npm-cache`。没有向C盘写构建、缓存或临时文件。

| 命令/配置 | 结果 | 退出码 | 证据（本目录下） |
| --- | --- | --- | --- |
| `node scripts/test-local-mcp-processing.mjs` | MCP处理链通过；主审最终复验 | 0 | `logs/mcp-processing-final.log` |
| `MOMO_QA_PORT=2024 node scripts/test-vector-reference-projective-integration.mjs` | 19项通过 | 0 | `mcp-utils/vector.log`、`mcp-utils/vector/RESULT.json` |
| `node scripts/test-parts-pdf-font-fallback.mjs` | 缺字回退/上限/非缺字错误/清理通过 | 0 | `logs/parts-pdf-after.log` |
| `node scripts/test-parts-pdf-font-fallback.mjs --native` | 真实Rust先缺字、换SimSun成功；pdftotext提取「限定美好」 | 0 | `logs/parts-pdf-native.log`、`native-results/native-results.json` |
| `node scripts/test-quick-elements.mjs` | 50项通过 | 0 | `logs/quick-after.log` |
| 缺省 `node scripts/test-multiselect-ui.mjs` | 1705端口，20项/19图通过 | 0 | `ports/default.log`、`ports/default/results.json` |
| `MOMO_QA_PORT=1512 node scripts/test-multiselect-ui.mjs` | 20项/19图通过 | 0 | `ports/1512.log`、`ports/1512/results.json` |
| `MOMO_QA_PORT=2034 node scripts/test-ux-f-walkthrough.mjs` | 最终16/16通过，33,829ms | 0 | `logs/walkthrough-final.log`、`walkthrough/final/walkthrough-results.json` |
| `npx tsc --noEmit` | 类型检查通过 | 0 | `logs/tsc.log` |
| `node node_modules/vite/bin/vite.js build --config scripts/qa/p18-integ-build.config.mjs --configLoader runner --outDir work/build-cache/ux-j/dist` | 生产构建通过；报告使用MOMO_QA_BUNDLE_REPORT | 0 | `logs/build.log`、`production-bundle.json` |
| `node scripts/test-p18-w4-bundle.mjs` | 主包1,932,290；报告与产物字节/按需入口通过；另核不大于基线 | 0 | `logs/bundle.log` |
| `node scripts/test-node-edit-assets.mjs` | 24场景通过 | 0 | `logs/node-edit-assets.log` |
| `MOMO_QA_PORT=2028 node scripts/test-node-edit-assets-ui.mjs` | 九图入库/去重稳定ID/三主题/760px通过 | 0 | `ports/node-edit-assets-ui.log`、对应results.json |
| `node scripts/test-edit-asset-dedup.mjs` | 收录去重/组槽/取消/失败释放通过 | 0 | `logs/edit-asset-dedup.log` |
| `node scripts/test-local-edit-landing-assets.mjs` | 收录桥9项及真实组装提交后收录通过 | 0 | `logs/local-edit-landing-assets.log` |
| `node scripts/test-parts-assemble.mjs` | 13项通过 | 0 | `logs/parts-assemble.log` |
| `node scripts/test-parts-export.mjs` | 35组通过 | 0 | `logs/parts-export.log` |
| `node scripts/test-local-mcp-runtime.mjs` | 连接/工作者/配置/取消通过 | 0 | `mcp-utils/mcp-runtime.log` |
| `node scripts/test-local-mcp.mjs` | 目录/审阅/防重/结果/迟到保护通过 | 0 | `mcp-utils/mcp-tools.log` |
| `node scripts/test-vector-reference.mjs` | 共享边界本体通过 | 0 | `mcp-utils/vector-reference.log` |
| `MOMO_QA_PORT=2025 node scripts/test-vector-reference-redraw-lifecycle.mjs` | 同源5项通过 | 0 | `mcp-utils/vector-redraw-lifecycle.log` |
| `node scripts/test-integ-driver-fingerprint.mjs` | 逐项策略/执行内核指纹边界通过 | 0 | `walkthrough/fingerprint.log`、`fingerprint-evidence/driver-fingerprint-results.json` |
| createPlan + schedulingPhases定向断言 | walkthrough最后独占段、300000ms、无额外重试 | 0 | `walkthrough/policy-check.json` |
| `node --check`（multiselect/background-smooth-real/node-edit-assets-ui/walkthrough四脚本） | 语法通过 | 0 | 子任务notes与终端记录 |
| `git diff --check` | 无空白错误 | 0 | 主审终端记录 |

构建有既有大chunk提醒，CJS测试有import.meta提醒；去重测试故意打印一次读取失败以验证失败路径，均不是未解决失败。npx另打印继承配置的store-dir提示，类型检查退出0。

修前复现：MCP旧名称、矢量11缺导出、PDF与quick的Markdown链、多选1512范围断言均退出1，分别记录在`mcp-utils/before-*.log`、`logs/{parts-pdf,quick}-before.log`和`ports/before.log`。walkthrough原版单跑通过，未谎称复现308秒。中间诊断工具的loader/路径错误与最终验收分开，修后业务没有新增loader。两份业务图修前/修后诊断生成最终均退出0，但仅作为依赖证据。

主审检查了全部实际diff、子任务同版日志与JSON，并独立执行最终MCP、两拆件入口、原生PDF、类型/构建/包门、编辑收录相关检查和最终walkthrough；没有机械重复全部子任务UI检查。

## 截图、兼容与未执行范围

- 多选三主题/窄窗：`ports/default/*.png`、`ports/1512/*.png`。
- 资产库三主题/760px：`ports/node-edit-assets-ui/*.png`。
- 导演台三主题/窄窗/预检/清理/切项目：`walkthrough/final/screenshots/`；原基线和修后子代理各同样10张，16步名称和顺序相同。
- 仅测试宿主和MCP说明文字变化，界面布局无变化；旧画布、旧节点、历史成品标签、engine及签名均保持原兼容路径。
- 不执行用户列明的基线失败：agent-goal-w16f、agent-design-delivery-lifecycle、director-time-map、agent-feed-codex-recovery、agent-feed-known-preflight、agent-multi-runtime、canvas-drag-perf-runtime、group-toolbar-regressions、canvas-subscription-regressions。
- 未执行真实背景夹具、GPU/付费模型或原生软件GUI；原生PDF仅运行同源隔离Rust转换壳。没有运行整套回归。

## 清理限制

自动执行策略拒绝了清理`walkthrough/baseline/vite`、`walkthrough/after/vite`和`walkthrough/fingerprint-cache`的命令，原因原文为`blocked by policy`，子进程没有启动。已停止该操作，未换工具/命令绕过。原始拒绝和绝对路径见`walkthrough/cleanup-rejection.txt`。

本轮缓存、dist、native-target和临时文件因此仍保留在本工作区G盘目录，没有声称清理成功或释放空间；证据与报告保留在上述目录。没有因清理去关闭用户应用或终止用户进程。
