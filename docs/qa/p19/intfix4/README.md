# P19 intfix4 验收记录

基线 `858913aede1880c30dae02ef4ebf9f7b3affef08`（snap17），工作区 `G:/Project/momo-wt/p19-intfix4`。未提交、推送、改 Rust、安装依赖、读取区外项目或 AppData，未启动 MOMO。仅使用内置子代理；根端检查实际 diff，独立复现添加坞、重建证明夹具并执行相关验收。

## 结论与限制

已修依赖替身、标题旧断言、当前格式证明夹具。产品仅改两处：恢复添加坞的有界帧重查，以及兼容可合法载入但缺少 questions 的旧空计划。添加坞原测试从 **161/163、exit 1** 变成 **163/163、exit 0**；上下文测试从 **13 PASS / 2 FAIL、exit 1** 变成 **16 PASS / 0 FAIL、exit 0**。

本区没有历史 work/agent-runs 原件。四个目标测试读夹具时就停止；复用资产测试修后走完前段真实复用及兼容断言，末段仍缺原生快照。因此不能宣称14项全部通过。保留原SHA校验和业务断言，没有造替代历史快照、调低门槛或改预期登记。完整命令、退出码、缺件清单见 [summary.json](summary.json)。

主临时目录 work/build-cache/p19-intfix4，所有缓存、构建、浏览器临时文件均在G盘。自建Vite只用2760–2779，并忽略work/docs/src-tauri。未跑整套产品回归、真实GPU、ComfyUI、OCR/Python、真实网络或收费模型。

## A：测试依赖替身与异步审计

| 文件/检查 | 本区修前→修后exit | 根因与修改 |
| --- | --- | --- |
| test-agent-append-landing-consistency.mjs | 1→1，缺原件 | bundle API补真实agentPendingEnhanceTasks。 |
| test-agent-goal-append-scope.mjs | 1→1，缺原件 | 同上；产品runtime import原本正确，抽取作用域未跟进。 |
| test-agent-video-plan-options.mjs | 1→0，3项 | snap17先报unexpected dependency freezeAgentUserCallLimits；补真实该函数及六个planningPolicy函数，并加入来源哈希。 |
| test-agent-goal-decision-abandon.mjs | 1→1，缺原件 | planningPolicy纳入真实模块，卡片AST另补真实agentPlanningRetrySource。 |
| test-agent-goal-read-receipt.mjs | 1→1，缺原件 | planningPolicy纳入真实模块。 |
| test-board-agent-cold-storage-ui.mjs | 1→0，10项 | 真实页补agentPlanningRetrySource/RetryBudgetReason；原9 pass/1 fail及ReferenceError消失，browserErrors=[]。 |
| test-run-task-coverage.mjs | 1→0 | 只同步清单和事实审计，2061异步入口、266标记/账本、34 beginTask、8类重开及RUNNERS全表通过。 |

六个依赖测试的**297条assert原文逐条不变**，见 deps/static/assertion-comparison.json。四项缺件测试的隔离依赖构建通过，不代表业务通过。video新增真实导出为freezeAgentUserCallLimits，以及agentPlanningTimeoutMs/TimeoutError/RequestError/Interruption/RetrySource/RetryBudgetReason；未用常量桩替代规则。

agentPlanningReceiptHasPendingResult只是比较参数的状态/interruption/revision/model/protocol并对run.planningReceipts执行some。planningPolicy.ts只有类型import，无存储、网络、执行器或写入调用，所以接真实纯函数；“禁止执行边界”断言完全保留。

scripts/run-task-coverage.json逐项审计如下：

- runtime.ts#retryAgentGoalPlanning新增1：真人重规划原run/board/revision，await前后核对输入与模型、沿原预算；inspect/abandon前置阶段无独立signal/超时，进入propose后由trackRunCommand/controller/deadline/stopAgentRun收口。
- modelAdmission.ts#abandonPlanning新增1：同owner的planning、unknown lease串行commit，保留终态冷却与调用记录，find/tainted/phase守卫不变；不退款、不提交模型、不释放生成/审核占位。load/save没有独立AbortSignal或超时。
- modelAdmission.ts#createAgentModelAdmissionCoordinator从5到6：新增上项serial异步回调，沿同一账本commit。
- AgentRunFeed.tsx#RunMessage从3到4：原卡片act回调由busy/acting防重，current核归属，按钮按原次数/耗时预算禁用；实际规划由runtime持有，组件不直接提交模型。

canvas聚合首轮exit1：73 pass/6 fail/3 notRun。显式补齐已安装Playwright的MOMO_QA_NODE_MODULES后，用原入口--retry-failures仅复验6项，最终**77 pass/2 fail/3 notRun，exit1**。四项环境失败转通过，剩余缺：

- work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json
- work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json

conversation-ui和nested-group-inputs实际均通过，不再是“两项待定契约”。原始及复验日志均保留，未改登记。

## B：标题断言的完整前后对照

产品实际显示“智能矢量 · 35 条路径”，metric已去重；旧版本仍有“第1版”并能定位。这里只修测试，不改产品标题。

### B6：路径数

文件scripts/test-agent-run-presentation-ui.mjs，原文：

```js
assert.equal(row('vector').metric, '35 路径', '矢量优先显示实际路径数');
```

新文：

```js
const vectorPaths = [row('vector').title, row('vector').metric]
  .flatMap(value => value?.match(/\d+(?:\.\d+)?\s*(?:条\s*)?路径/gu) ?? []);
assert.deepEqual(vectorPaths, ['35 条路径'], '矢量计划行标题或指标必须恰好一次显示实际35条路径，不得重复或混入错误路径数');
```

同时计入新旧格式，必须恰好一次出现实际35条路径；标题正确而metric重复“35 路径”也会失败。原变异锚点：

```js
['路径数回退', '`${data.pathCount} 路径`', '`0 路径`'],
```

新锚点：

```js
['路径数回退', '`${paths} 条路径`', '`0 条路径`'],
```

assert(source.includes(before),...)和assert.throws(()=>checkPlan(...),assert.AssertionError,...)不变。遗漏计划、请求尺寸、路径数、耗时单位、进度、未完成显示旧产物六种变异仍全部拒绝。修前exit1；修后7/7和单独--mutation-check均exit0。

### B7：旧版本定位

文件scripts/test-agent-p18-g2-ui.mjs，原文：

```js
await page.getByRole('button',{name:'定位成果：人物小传原稿 · 第 1 版',exact:true}).click();
```

新文：

```js
const oldVersionTitle='文本创作 · 人物小传原稿 · 第 1 版';
const oldVersion=old.getByRole('button',{name:'定位成果：'+oldVersionTitle,exact:true});
assert.equal(await oldVersion.count(),1,'旧版本定位入口必须保留完整短标题与第 1 版');
await oldVersion.click();
```

实际定位断言前后不变：nodes.filter(n=>n.selected).map(n=>n.id)必须等于['character-old']，仍先展开详细记录及旧版本。修前1→修后0，三主题/360px窄窗口不变。test-agent-p19-titles-ui、task-display-title、user-status亦exit0，最后一项68项；证据titles/after和after-final。

## C：证明夹具与旧记录

### C8：产品完成入口生成当前证明

新增scripts/qa/p19-intfix4-derived-fixture.mjs及scripts/fixtures/agent-real-derived-run-layout-current.json，修改test-agent-goal-context-size.mjs，原P18夹具不改。

完成路径：bridge.ts → reviewAgentDerivedOutput → agentDerivedOutputChecks → enhanceLocalCapability.outputChecks。生成器调用完整reviewAgentDerivedOutput，由产品生成registration/production/output/dimensions/upscale/quality-gate/fallback七项检查，verify调用5次，未手工追加passed:true。

新夹具明确标注离线合成PNG：849×849线稿最近邻放到3840×3840；只替换受限文件读取与解码，规则全为产品实现。productionReady/qualityGate是核验输入夹具状态，不冒称本地模型真实回评。只证明current协议、压缩和归档；没有补验P18真实资产、模型或真实complete。

根端独立重跑生成器和上下文测试均exit0；新夹具逐字节可复现。旧SHA=eec88869fc03d417226ab9dc85c9555ba3b75759138c8ccd66cffed279bed939；新SHA=58d496230d913237d142a279363d53a79dcc5832b7e751fa8b7e83d4ab968dcb。

被替换断言的原文与新文如下（其余容量、事实保留、60000/60001边界不改）：

1. 原：`assert.equal(api.agentDerivedEvidenceCurrent(f.run, upscale), undefined, '旧真实账本没有新放大检查，不能冒称当前交付通过');`
   新：`assert.equal(api.agentDerivedEvidenceCurrent(old.run, oldUpscale, 'current'), undefined, 'P18 缺 derived-upscale，不能冒称当前交付通过');`。旧拒绝放入独立old副本，current正例用新夹具。
2. 原：`assert(!api.buildAgentGoalDeliveryEvidence(f.run, f.ctx).candidates.some(c => c.kind === 'derived' && c.taskIds.includes(upscale.id)));`
   新：`assert(!api.buildAgentGoalDeliveryEvidence(old.run, old.ctx).candidates.some(c => c.kind === 'derived' && c.taskIds.includes(oldUpscale.id)), '旧产物不得作为当前事实候选');`。原拒绝边界保留。
3. 原：`assert(check?.passed, '离线投影必须由生产规则确认输出长边大于源图'); attempt.derived.checks.push(check);`
   新：核对`currentSource._fixture.productFunction === 'reviewAgentDerivedOutput'`、`assert.deepEqual(attempt.derived.checks, currentSource._fixture.result.checks, '不得在测试里手补 passed:true')`及产品返回的derived-upscale。删除测试中局部补检查。
4. 原：`assert(api.agentDerivedEvidenceCurrent(f.run, upscale), '补足当前新门之后仍须通过全部既有同源与交付检查');`
   新：`assert(api.agentDerivedEvidenceCurrent(f.run, upscale), '完成入口生成的回执仍须通过全部 current 同源与交付门');`，并要求agentEnhanceTaskSatisfies(...)===true。
5. “真实总控完整采用压缩事实表…”从structuredClone(originalRun)改为structuredClone(currentSource.run)，其八行完整语义判断、交付检查、归档展开断言均不变。当前正例不再用空candidateId得到[null]。

“real-run5中可重建的请求部分逐项量取，完整证据表不变”仍显式使用原P18 run/board，保留历史测量语义。新增负例精确要求current只缺['derived-upscale']、旧产物不能满足放大要求；historical仍有效。新增用例“旧 P18 完成归档按 historical 可重验；同一归档按 current 因缺 derived-upscale 拒绝”，覆盖历史归档、终提交及整体完成验证；明确是历史协议用例，不把原P18没有真实complete写成成功。修前13/2、exit1；最终16/16、exit0。

### C9：真实载入的空旧计划缺questions

类型必填，正常创建补[]；但validateAgentRuntimePlan遇空tasks提前返回。无supervisor/contentPolicy的空旧run缺questions可通过真实validateAgentRunRecords，recoverAgentRuns也不补。已先复现载入后run.questions.filter崩溃，所以还有产品兼容缺口。

唯一产品修改enhanceRequirementEvidence.ts：`...run.questions.filter(...)`改为`...(run.questions ?? []).filter(...)`。普通复用夹具补questions:[]，全目标deliverable另补sourceText:goal；原业务断言不变。新增真实载入/恢复用例，要求不补造历史问答，且缺字段与空数组得到相同放大要求，不漏原文约束。无新界面入口；这只是恢复旧记录的读取。

修前exit1 TypeError；修后复用/CAS/归属/版本/去重/语义边界及旧记录回归均通过，整项仍exit1：缺work/agent-runs/20261027-autonomy-native-acceptance/supervisor-context-fixture.json。原`assert(realFixture,'需要本次真实原生配置的脱敏目录快照')`保留，未伪造。红测derived/legacy-questions-before.json。

## D：添加坞产品回退

独立运行真实scripts/qa/planar-ui.mjs。首次默认loader碰到只读node_modules/.vite-temp，随后按项目约定用runner；一次带HMR的运行在62条后发生导航，不作为产品结论。稳定复现用configFile:false、hmr:false隔离Vite，完整复现主仓的两项失败。

已执行git show 948e1d76:src/modules/canvas/SmartCanvas.tsx并对比snap17。根因是P19删掉retryFrame/attempts/findPanels的30帧重查，改为CANVAS_PANEL_LAYOUT_EVENT。已有React面板被临时移出DOM后插回不会重跑mount effect，缓存panels仍为空，后续ResizeObserver按整窗量。

仅SmartCanvas.tsx恢复最多30帧缺面板重查及cleanup取消，同时保留挂载通知/resize/animation/transition/ResizeObserver。超过30帧的首次懒加载仍靠原通知；无全文档MutationObserver、无常驻轮询。planar原断言一字未改。

| 实测 | 修前 | 修后 |
| --- | ---: | ---: |
| 120ms插回助手中心偏差 | 200px | 0px |
| 增高视图条中心/位置偏差 | 200/200px | 0/0px |
| 与面板边界间距 | -261.5px | 16px |
| 实际/期望上抬底距 | 96/96px | 96/96px |
| 平移+拖动期间测量数 | — | 476→476 |

原测试161/163、exit1→163/163、exit0。test-p19-narrow 17项exit0，包含挂起模块40帧后才挂载、坞和RunChips避让、关闭恢复、输入框/标签行为。已更新docs/使用说明/MOMO启动与面板加载.md。入口/控件/左下视图条位置未改，恢复居中是用户可见结果。三主题1280×900及1014×551窄窗口截图见[dock/screenshots](dock/screenshots)，根端已看图。

## 登记与主仓补跑

未改scripts/qa/p18-integ-outside.json或scripts/qa/p13-integ-policy.mjs。

- canvas聚合旧特征`"pass":\d+,"fail":2,"blocked":3`的blocked键已过时，当前为notRun；旧“两个待定契约”说明亦过时。主仓原78/1/3，本区修后77/2/3仅缺原件。请主仓具备快照后复跑，若原唯一失败为冷存储依赖则目标79/0/3，通过后删除该expectedFailure；不要固化本区缺件为新产品预期失败。
- 四个目标缺六份原件：codex-run-unlanded-append.json、m1-arrange-unknown-20261103.json、semantic-layout-native-source-before-tools.json、operation-snapshot-duplicate-append-stopped.json、agent-runtime-run8-decision-cancel.json、agent-runtime-run5-paused.json。沿原测试路径提供，SHA不改。
- reused还需supervisor-context-fixture.json；聚合需A节两份原件。44项goal家族中22项通过、22项全因缺件退出1，逐项路径见summary.json。
- 两个用户指定负载疑似项test-agent-multi-native-pixels.mjs、test-p13-integ-driver.mjs未碰，由Claude在主仓补跑；完整回归及真实环境验收亦留主仓/沙箱外。

构建、bundle-check、两个parts套件及其他回归的最终退出码见summary.json；任何缺件/失败均按实际保留。仅打包预检不代表所有业务用例已执行。
## 最终命令结果

| 命令/范围 | exit | 实际结果 |
| --- | ---: | --- |
| npx tsc --noEmit | 0 | 根端独立执行。 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-intfix4/dist | 0 | 根端独立构建；仅有原大分块提示。两个套件随后复用同一dist，未冒充额外独立构建。 |
| node scripts/run-p13-integ.mjs --bundle-check | 0 | 569 passed，0 failed，182 unsupported，92 partial；部分覆盖与不支持静态抽取不是业务通过。耗时628092ms，报告regression/bundle-check.json保留逐入口结论和原完整报告SHA。 |
| node scripts/test-p19-narrow.mjs | 0 | 17/17；三主题窄窗口。 |
| node scripts/test-p19-integ-cache-size.mjs | 0 | 缓存旧格式/精简/损坏引用/容量边界/超限保留检查通过；首次端口范围不足exit1，改用本任务完整合法范围2760–2779后通过，未改测试。 |
| run-p13-integ --family=agent --skip-build --no-cache，加44个goal文件名（context-size另跑） | 1 | 全速最大12路：22通过、22均缺历史原件；productUnchanged=true、oldEvidenceChanges=[]。另跑context-size 16/16、exit0。 |
| 同入口加11个相关Agent文件名 | 1 | 9通过；append-landing和reused末段缺原件。真实planning-timeout、output-boundary、model-context、ctx-enhance、ctx-planning-entry均通过。 |
| test-parts-p5b-suite.mjs after | 1 | planar子项163/163、exit0；前段quick-elements-runtime与text-vector-runtime因旧硬编码临时目录尚不存在而exit1。该目录由planar建立；同补丁下P6c的text-vector随后73项通过，quick-elements则明确缺真实parts图。未将整套件记为通过。 |
| test-parts-p6c-suite.mjs after | 1 | planar 163、text-vector 73、cross-origin 17、export 35、popover 27、overlay 8及types/build等均exit0。唯一失败quick-elements-runtime的子识图脚本缺work/build-cache/parts-fixtures/real-sheet-fWN2EE.png。未读区外或造真实图片。 |

完整源文件修改为2个产品文件、11个测试/审计文件、新夹具及生成器，另更新使用说明；逐文件SHA及字节数见summary.json的changedFiles。QA报告和关键截图保存在本目录，总量低于20MB。原先未追踪的报告不计入产品16文件清单。

C8替换局部补检查后的新断言完整原文补录如下（旧文见C8第3项）：

```js
assert.equal(currentSource._fixture.productFunction, 'reviewAgentDerivedOutput', 'checks 必须来自产品的实际完成核验入口');
assert.deepEqual(attempt.derived.checks, currentSource._fixture.result.checks, '不得在测试里手补 passed:true');
assert.equal(output.sha256, currentSource._fixture.input.output.sha256);
assert(attempt.derived.checks.some(q => q.rule === 'derived-upscale' && q.passed));
```

修复没有删除或放宽原“完整采用压缩事实表”“逐项语义判断”“篡改证据拒绝”断言；只是把current正例切换到真正通过当期核验规则的新夹具。旧P18负例和historical边界单独保留。

## 清理限制

证据归档后尝试清理本任务的编译缓存和临时产物，已先核绝对路径、无链接点、只读node_modules为27个顶层条目，并计划保留derived两张合成PNG。该命令在创建进程前被执行策略拒绝，只返回blocked by policy，未执行删除，也未改用其他命令或工具绕过。约439 MB仍保留在work/build-cache/p19-intfix4；源码16文件哈希复核一致，node_modules仍为27个条目。此项限制与缺历史夹具一并如实交接。
