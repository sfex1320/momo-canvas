# stk3-v2：文字成品识别误判

基线：4b919dfc9efc9170a095846e0672ba5461d02759。修复已完成；无提交或推送，无外部编码服务。逐项机器结果见 [summary.json](summary.json)，原始输出见 logs/，红绿用例见 cases/。

## 最终行为与改动

- src/core/agentRuntime/textDeliverables.ts：只从独立写作意图识别文字成品。包含/带/写明等字段、括号及所属关系不另立成品；明确写海报文案、生成视频脚本仍保留要求。名词开头的整体作品约束保留完整sourceText供交付检查再次识别；无写作动作时只认整条要求开头的作品，后续画面字段不扩大要求。
- 增量采用「只校验本次新增职责相关要求」：用历史ID区分新增任务，合并既有文字供取材；无关追加不追溯整单。新增写故事任务或依故事取材的新增插图仍校验正文及文字依赖。新建规划检查全部要求；historical模式维持原行为。不加日期、版本或持久化迁移，避免整单豁免新工作。
- scripts/test-agent-text-deliverables.mjs：保留v原18项，增加33项，总计51/51。未改动或放宽旧断言；未按历史ID或样本文案特判。
- docs/使用说明/MOMO创作助手-使用说明.md：说明作品字段、指定画面文字、独立写作与无关追加的行为。
- 本README及本机JSON/日志：证据和主仓补跑清单。

「写一句宣传语放在图上」归为文案：用户明确要求创作新文字，上图是使用方式。「海报标题写秋日」已给出文字，不需另起标题。

界面入口和布局无变化：本次修复自动规划/交付识别的误拦，沿用现有纠正提示；未改变操作方式，因此不制作三主题或窄窗口截图。

## 断言理由及前后实测

既有断言零修改。新增断言使用明确的类别/允许或拒绝结果，不使用降低门槛、任意输出或样本ID豁免。按行为分组如下：

| 新增断言 | 理由 |
| --- | --- |
| 剧本字段、括号、所属字段、带标题的故事 | 只交付外层作品，不能借用前面的写作动作另要标题 |
| 文案/故事开头的整体组成要求、sourceText二次解析 | 需要整份作品，且交付阶段不能因截断原要求而失去作品身份 |
| 海报指定标题、画面文案/宣传语和文章内部简介 | 已给画面文字及后续字段约束不能扩张成独立作品 |
| 先起标题、上图新宣传语、独立简介、海报文案、视频脚本 | 明确文字创作仍必须有真实llmText，静态原话不能冒充 |
| revision-27b真实原话 | 补充执行要点中括号标题也是剧本字段，不修改历史夹具 |
| 历史缺故事追加无关任务（整表/纯新增、仅历史ID/仅existingRun） | 确认兼容来自增量范围，而非只靠识别样本被修正 |
| 新插图缺故事、新静态故事、旧断线/新断线及正确接线 | 无关旧任务可继续；相关新增工作仍严格拒绝缺成品或缺文字取材 |

红绿证据：第一次新增用例在旧代码33通过/7失败；审查边界39通过/7失败；写明/写上边界46通过/2失败；后续字段边界48通过/3失败；最终51通过/0失败。所有红均为实际断言失败，非依赖错误。原v18项全保留。

真实append-scope基线退出1，报「标题成品缺少实际产出任务」；最终退出0。programmatic-delivery-evidence基线也因同一标题误判退出1，最终退出0。

## 执行环境与命令

TEMP/TMP/TMPDIR固定G:/Project/momo-wt/stk3-v2/work/build-cache/stk3-v2；MOMO_QA_PORT=3340，MOMO_QA_PORT_END=3359，已核对netsh排除范围。MOMO_QA_JOBS=MOMO_QA_BROWSER_JOBS=1，每个驱动和检查串行等待退出。MOMO_QA_NODE_MODULES明确用当前工作区node_modules，不安装依赖，不读AppData或其他项目，不启动/重启MOMO。

检索：rg -l "textDeliverables|assertAgentTextDeliverablePlan|validateAgentPlanResources" scripts -g "test-*.mjs"，得到27项，与8项指定测试去重共34项，全部列于下表。

驱动形式：node scripts/run-p13-integ.mjs --normal --family=agent --skip-build --no-cache <测试列表>；每批先--estimate，MOMO_QA_CACHE/EVIDENCE/RESULTS_CACHE按阶段隔离在任务临时目录，测试自身输出通过MOMO_QA_EVIDENCE。

初轮34项：27退出0/7退出1，529146ms，maxParallel=1，缓存命中0。审查修正后只复跑受影响边界及指定项（followup，10项7通过/3原失败）；最终保守范围修正后复跑7项关键链路（final，全部通过，64180ms）。其余测试复用初轮对应断言证据，不把未复跑写成最终代码上全量通过。

按任务授权省略--bundle-check：只修改Agent规划纯校验与测试，没有新增执行模块import或异步入口。未改scripts/qa/p18-integ-outside.json，无需增删排除或预期失败登记。未跑整套回归、真实GPU/ComfyUI/OCR/网络/付费模型或原生应用；这些不属于本worker验收范围。

## 全部测试退出码

| 测试 | 来源 | 首轮34项 | 最近一次 |
| --- | --- | --- | --- |
| test-agent-comfy-availability-guard.mjs | 指定 | 1 | 1（followup） |
| test-agent-comfy-mapped-store.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-ctx-enhance-requirement.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-ctx-replay.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-derived-goalrun-enhance.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-derived-local-chain-cutout-hybrid.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-derived-local-chain-video.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-derived-local-chain.mjs | 引用检索 | 1 | 1（regression） |
| test-agent-derived-plan.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-goal-append-scope.mjs | 指定 | 0 | 0（final） |
| test-agent-goal-decision-abandon.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-goal-multistep-delivery.mjs | 指定 | 0 | 0（final） |
| test-agent-goal-read-receipt.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-goalrun-history.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-goalrun-replay.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-goalrun-strict-schema.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-image-output-options.mjs | 引用检索 | 1 | 1（regression） |
| test-agent-local-execution-scope.mjs | 引用检索 | 1 | 1（regression） |
| test-agent-local-vision-capabilities.mjs | 指定 | 1 | 1（followup） |
| test-agent-media-integration.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-media-offline-chain.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-media-parameters.mjs | 指定 | 0 | 0（final） |
| test-agent-paid-edits-chain.mjs | 引用检索 | 1 | 1（regression） |
| test-agent-paid-enhance-chain.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-paid-lighting-chain.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-plan-resources.mjs | 引用检索 | 0 | 0（final） |
| test-agent-planning-output-boundary.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-planreq-coverage.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-planreq-replay.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-programmatic-delivery-evidence.mjs | 指定 | 0 | 0（final） |
| test-agent-prompt-hygiene.mjs | 引用检索 | 0 | 0（regression） |
| test-agent-storyboard-planning.mjs | 引用检索 | 0 | 0（final） |
| test-agent-text-deliverables.mjs | 引用检索＋指定 | 0 | 0（final） |
| test-agent-text-only-task-scope.mjs | 指定 | 1 | 1（followup） |

| 其他检查 | 退出码 | 结果 |
| --- | --- | --- |
| node scripts/test-run-task-coverage.mjs | 0 | 2113异步入口、271标记/账本、36个beginTask、8类重开映射及RUNNERS通过 |
| node node_modules/typescript/bin/tsc --noEmit | 0 | 类型检查通过 |
| npm run build -- --configLoader runner --outDir work/build-cache/stk3-v2/dist | 0 | 构建通过；仅既有大分包提示 |

## 7项未通过及主仓补跑

这些失败未通过降低断言或增加排除处理。programmatic-delivery-evidence与本轮同源，已修复通过；题目所列其余三项text-only/comfy/vision不同源，原因如下。

### test-agent-comfy-availability-guard.mjs

测试第53行期望blocked=true，实际false。第45行下游comfy为pending；goalLifecycleHost.ts:73将它视为图片，225行因仍有待做图片跳过审核，371行返回false，359–361行探活未到达。清单只有image，未进入文字成品规则。

主仓单独处理状态前置条件，保持原离线拒绝/零消耗断言，再跑此脚本。

### test-agent-local-vision-capabilities.mjs

25/26通过。测试第57行的dataUrl钩子在Host第207行读尺寸时已换端点，早于261–266行模型快照及277行metadata。第36行source桩未含card/baseUrl，因此不满足所称metadata之后再换来源的前置时序，assert.rejects缺少预期拒绝，受控chat=1。只含image清单，与文字校验无关。

主仓单独核对钩子发生的阶段，保留零chat/零intent标准，再跑26项。

### test-agent-text-only-task-scope.mjs

第38行读取前退出：缺少work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt；业务用例从第44行开始。当前工作区未找到真实副本。

由主仓使用真实历史原件补跑；不伪造夹具。

### test-agent-derived-local-chain.mjs

第37行加载当前工作区node_modules/playwright报MODULE_NOT_FOUND；尚未到第56行资源校验，浏览器未启动。

由依赖可用的主仓补跑此脚本。

### test-agent-image-output-options.mjs

前13项通过，像素交付项在第227行导入test-agent-image-output-checks.mjs，后者39行加载node_modules/playwright失败，40行chromium.launch未执行。

主仓补跑外层脚本即可覆盖内层，不重复单跑。

### test-agent-local-execution-scope.mjs

第15行缺work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs，16–17行需从原件抽取SAFE_PROMPT及safeTemplateCopy，25行打包与27行起断言未执行。comfy-templates.json已有，无inspect-m1副本。

主仓恢复真实历史辅助脚本后补跑。

### test-agent-paid-edits-chain.mjs

第80行加载当前工作区node_modules/playwright失败；浏览器/监听以及第93行资源校验未执行。

由依赖可用的主仓补跑此脚本。

汇总：主仓在真实历史文件与浏览器测试依赖可用时补跑5项环境受阻脚本；另两项状态/时序断言单独核对后补跑。无需为本轮Rust或GPU补验。

## 审查与清理

已检查实际diff。两个内置只读子代理分别调查其他失败、审查本次识别及增量边界；没有并行运行测试。审查指出的标题约束、媒体修饰文字创作、sourceText身份三个问题均已修复并覆盖红绿用例。

自动审批审查拒绝了删除本轮 `work/build-cache/stk3-v2/dist` 和 `node-compile-cache` 的清理命令，仅返回 `blocked by policy`，整个命令未执行。未换工具或命令绕过；目录保留，释放空间为0。历史真实夹具、只读node_modules与共享回归缓存未改动，详细记录见cleanup.json。

最终diff --check退出0，源码哈希与最终验收时一致。仓库对象是LF，工作区按原CRLF保留；逐文件字节记录见verification.json。
