# P19 multiint：多阶段、媒体与付费编辑集成

实际起始 HEAD 为 `f2b1ece4ed0099e04610452a140feede9246b766`。以进入工作区的三方快照为准，共解决26个文件的56处冲突；本轮实际修改37个原有文件，原换行符全部保留。修改清单与前后SHA见 [changed-files.json](changed-files.json)，初始冲突原件见 `initial-conflicts.json.gz`。

保留主线9类能力，再追加multi五类，共14类、30个schema分支。原9类字段、用途、描述和25个schema分支逐字节未变，证明见 [schema-contract.json](schema-contract.json)。修复自动合并处的两项交叉合同：正文加参考图不再误判为视频加音频；多阶段图片不再误入付费单图编辑的唯一原图门。付费原图、区域定位、预算、未知结果防重、人工等待、结果检查和交付门均保留。

仅在当前工作区工作，Codex内置子智能体只读核对，根端集中修改、独立审查和运行验证；没有外部编码服务、另起Codex CLI、提交/推送、安装依赖、改Rust/AGENTS/回归策略/失败登记、读写AppData或启动/重启MOMO。全部本轮构建/临时文件在G盘，QA端口2200–2219。没有真实模型、会员额度、OCR/Python、GPU或ComfyUI请求。旧人工视频专项沿原测试使用已有FFmpeg工具生成和完整解码本地技术视频，仅写G盘任务目录；原生MOMO界面未启动。

## 实际验证

| 检查 | 实际结果/退出码 |
|---|---|
| 冲突标记扫描 src、scripts、docs/使用说明 | 0个匹配（rg无匹配退出1）；未保留冲突标记 |
| multi新增11个脚本 | 11/11退出0，含完整链路、人工确认、像素/导出、费用未知与提交未知 |
| paid新增12个脚本 | 12/12退出0，包含六能力五场景及三类完整交付链 |
| media新增6个脚本 | 6/6退出0，包含人工媒体、音频/配音链、取消、UI |
| 全部test-agent-derived-*.mjs | 22/22退出0（其中2项也属于media） |
| 冲突涉及的旧测试 | 8/8退出0；negative读取本轮提供的同一完整真实历史原件，原4断言保持 |
| 能力元数据 / 本机MCP处理 | 分别退出0（55项）/0；原能力目录及处理安全门保持 |
| Agent家族修后冷跑 | 原命令退出1：236通过/71失败，productUnchanged=true；其中一项原300秒时限下超时124，迟到43/43不算通过。同代码同300秒时限隔离复跑退出0，245834ms。修后合并视图237通过/70失败，剩余70项与paidint最终基线逐名相同，新增失败0。不是第二次整族通过 |
| Parts家族离线范围 | 原命令退出1：42通过/24失败/3未执行；productUnchanged=true，新增失败0；未执行与剩余失败见parts-comparison.json |
| 全量bundle-check | 首轮退出1：536通过/1失败/181unsupported，85项partial属于passed子集。唯一失败为新增multi问答进入旧人工媒体专项隔离边界；修复后7个受影响入口定点预检退出0、7/7通过。合并支持项537通过/0失败；没有第二次全量，unsupported/partial不当作完整业务通过 |
| npx tsc --noEmit | 最后独立执行退出0；npm仅保留既有store-dir提示 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-multiint/dist | 最后独立执行退出0；保留既有大分块及静态/动态导入提示，产物未发布 |
| UI三主题与360px | multi5张、paid12张、media4张，共21张；页面错误/外网请求均为0。为真实组件的离线浏览器截图，非原生桌面验证 |
| 格式与保护范围 | git diff --check退出0；本轮37文件保留原换行符；Rust、AGENTS和两份禁止修改的策略/登记未变 |

完整命令、原始退出码和逐项结果见 [summary.json](summary.json)、`command-*.json`；报告和日志经无损gzip/Brotli保存在 [report-archives.json](report-archives.json) 的清单中，逐份回读SHA一致。原失败/超时记录保留，没有用后续PASS覆盖原非零码。

## 逐文件合并

| 文件 | 合并与核对方式 |
|---|---|
| `docs/使用说明/MOMO创作助手-能力清单.md` | 删除双方已过时的待接入列表，完整并存音频/配音/人工编辑、本机MCP、付费图片编辑与多阶段创作四节。 |
| `src/modules/agent/agentRunPresentation.ts` | 保留resultUrl/result与音频/视频预览、费用说明，在处理名称中增加multi结果摘要。 |
| `src/core/derivedOutputFields.ts` | 集中取并集：paidOriginalAssetIds、媒体/人工四字段及multi状态/文件/拆件/分析/角色/分镜输出；没有另造字段表。 |
| `scripts/fixtures/agent-paid-descriptors.json` | 原9类fields/context/descriptors及全部25个schema分支逐字节不变，严格完整快照追加multi五类，合为14类/30分支；未把严格全量比对改成部分匹配。 |
| `scripts/test-agent-derived-manual-media.mjs` | 真实Host新增multi问答导入后，在本媒体人工专项隔离multi模块；仅对没有multi任务的run返回，意外进入multi任务明确抛错。原13组媒体人工及真实Host断言不变。 |
| `scripts/test-agent-goal-context-size.mjs` | 采用主线在70000字总量内动态分配合成schema/catalog的算法，同时保留multi头长指标；正长度、70000精确构造、60000/60001硬门和压缩阈值不变。 |
| `scripts/test-agent-goal-complete-race.mjs` | 同上，图片交付竞态仍验证原来源和完成门。 |
| `scripts/test-agent-goal-catalog-scope.mjs` | 禁止图片列表取paid+multi并集，双禁图视频仍允许audioGen，保留明确禁音频和真实补答案例。 |
| `scripts/test-agent-goal-board-criteria.mjs` | 同时保留derivedNodeHost和multiStepParts的明确抛错隔离边界，原交付断言不变。 |
| `scripts/test-agent-goal-w16f.mjs` | 保留主线音频允许/拒绝案例，禁止列表并入multi五类及media/paid；免费派生和公共来源边界不变。 |
| `scripts/test-agent-image-edit-rework.mjs` | 以Runtime相对目录和真实textRepairSources为准，增加真实multi纯helper导入，原21项断言不变。 |
| `scripts/test-agent-local-execution-scope.mjs` | 同时保留manualMedia及multiStepRunner未开放分支的明确抛错边界，原derivedImports和Comfy范围检查不变。 |
| `scripts/test-agent-media-offline-chain.mjs` | 原生产函数AST新增multi helper，导出并注入真实multiStepPolicy，音频/配音整链和五场景不变。 |
| `scripts/test-agent-multi-chain.mjs` | 去旧worker专用2080–2099限制，保留整数/合法范围/系统保留段拒绝，缺省2200并移本轮固定缓存；运行由本任务端口分配约束，业务断言不变。 |
| `scripts/test-agent-multi-native-pixels.mjs` | 同上，缺省2201；离线真实canvas像素与原生生成器桩检查不变。 |
| `scripts/test-agent-multi-preset.mjs` | 同上，缺省2202；模板ID、提示词、整图/切片像素与顺序检查不变。 |
| `src/core/types.ts` | AgentTaskAttempt同时保留regionRequest与冻结imageRequestCount及各自中文说明。 |
| `scripts/test-agent-multi-ui.mjs` | 同上，缺省2203；三主题/360px、真实组件、付费按钮、图片解码及无外网错误断言不变。 |
| `scripts/test-agent-paid-lighting-chain.mjs` | 同上，保留打光/多角度的规格、来源、费用和完整交付检查。 |
| `scripts/test-agent-paid-enhance-chain.mjs` | 同上，保留原model放大成功/接续本地/拒绝未知/坏输出链路。 |
| `scripts/test-agent-paid-edits-chain.mjs` | 导出真实multiStepPolicy并注入落图函数环境，保持119项参数/像素/账本/交付断言。 |
| `src/core/runner.ts` | strictRunners并存媒体/人工与付费policy透传，multi按agentCapability优先分派；保留guard.runNode并阻止助手multi节点从普通按钮重新收费。 |
| `src/core/agentRuntime/bridge.ts` | 并存完整媒体sources、人工就绪检查、音频文本补全、付费原模型图检查和multi节点映射/冻结模型；事实读取优先multi，之后媒体/付费，智能合成保持关闭自动分析和自动放置。 |
| `src/core/agentRuntime/capabilityCoverage.ts` | 14类能力取并集，删除已开放节点和编辑动作的旧排除，仅保留交互矢量重建；保留人工步骤note及覆盖XOR检查。 |
| `src/modules/canvas/nodes/ImageEditNode.tsx` | 标题/图标、mark人工入口、paid说明/详细记录和AgentMultiNotice并存；重新处理禁用条件取并集，不挪控件，多阶段摘要只显示一次。 |
| `src/core/agentRuntime/derivedOutputHost.ts` | 内容检查前后核对全部实际图片/视频/音频来源和输出SHA；纯正文来源继续由完整输入签名证明；音频尺寸例外、付费原请求与multi事实均保留。 |
| `src/core/agentRuntime/derivedTask.ts` | multi的正文+参考图先走自身数量/依赖合同，媒体mixed仍严格一视频一音频；multi只向文件检查传实际图片，音频文本不当文件读取；用途说明合并三方依赖规则。 |
| `src/core/agentRuntime/derivedCapabilities/types.ts` | 同时保留audio模型角色、四种来源类型及multiStage字段。 |
| `src/core/agentRuntime/derivedCapabilities/index.ts` | 保留主线9类顺序，追加multi五类；单步付费编辑谓词排除multiStage，避免多图误入唯一原图检查；逐笔图片请求另外覆盖multi。 |
| `src/core/agentRuntime/goalPlan.ts` | 同时保留付费图片禁令、multi图片禁令及音频独立禁令；只禁图片/视频仍允许audioGen，只有明确禁音频才拒绝它。 |
| `src/core/agentRuntime/goalDeliveryEvidence.ts` | 保留audio媒体类型、audioFacts/dubFacts；付费检查说明区分音频、多阶段图片及单图编辑。 |
| `src/core/agentRuntime/goalSupervisorHost.ts` | 原人工媒体回答处理与multi框选/素材确认顺序并存，分别核取消状态，保留原任务更新和继续机制。 |
| `src/core/agentRuntime/imageRequestLedger.ts` | 图片归属取普通图片/付费单图/multi并集；multi按冻结imageRequestCount，其余单图固定1；保留region预算、逐笔完成、防重与未知保护。 |
| `src/core/agentRuntime/scheduler.ts` | 保留region及multi图片数；所有图片类型走原逐笔记录，multi结果资产与请求资产取并集，付费编辑使用最终图；paid和multi都禁自动重试。等待准备通过prepare返回值保留下游，不读取总控内部状态，原goal-integration断言不改。 |
| `src/core/agentRuntime/models.ts` | 原chat/image/video优先、audio专属角色与缺配置阻塞保持；multi显式沿image槽，按实际图片数报价；关键词定位独立模型和预算、会员槽、模型锁和imageRequestCount同时保留。 |
| `scripts/test-negative-image-reconcile.mjs` | 合并媒体和multi抛错边界；旧命名历史夹具不存在时，只读本轮提供的同一完整agent-runtime原件，兼容runs/v1封套，原4条真实否定句/冻结清单断言全部保留，没有生成替代账本。 |
| `scripts/qa/planar-ui.mjs` | 旧P5b/P6c共用界面测试原先强制写主仓TEMP，改为沿本次TEMP并在启动浏览器前校验G盘和当前工作区边界；全部界面断言不变。 |

另外核对了无冲突的derivedQuality.ts、derivedNodeHost.ts及所有相关自动合并结果：前者经单图谓词修正后仍保持付费唯一原图和区域定位门，多阶段沿自身检查；后者保留媒体/人工、付费和原本地事实读取。二者本轮未产生文件修改。

## 断言、快照与测试环境调整

- catalog-scope/w16f禁止列表取三方能力并集；只禁图片/视频仍允许audioGen，明确禁音频才关闭。没有删除负例或放宽免费派生边界。
- context-size仅在原70000总量内按真实剩余空间分配合成schema/catalog；保留正长度、70000精确构造、60000/60001边界与压缩要求。
- 完整目录快照仍逐字节严格比较；先记录真实红例，再证明原9类25分支不变后追加新5类，未改为部分匹配。
- 其余AST专项只补真实纯helper或明确抛错隔离边界。调度器等待准备的修复沿prepare端口返回值实现，原goal-integration不引用总控内部状态的断言未改。
- 四项multi浏览器脚本移除旧2080–2099专用段，继续拒绝非整数、非法端口和1761–1860；实际仅由2200–2219分配。P5b/P6c共用planar-ui原先强制写主仓TEMP，本轮改为沿已提供TEMP并校验当前G盘工作区，界面断言完全不变。
- negative原命名夹具缺失，但本轮只读副本agent-runtime.json含同一个真实历史目标；兼容runs/v1封套直接读取。原件22678583字节，SHA256为ed15ce988db854df6b0333dda21596ed9c7d7e88cf1ef4e9bc76d12308d504f3。没有制造替代账本或修改冻结清单。

## 基线限制与主仓补验

Agent的70个剩余失败与paidint携带的最终基线逐名一致：67项缺历史夹具，另外3项为原项目标记、脱敏配置快照及既有URL类型问题。Parts以multi携带的25项原失败为起点，扣除README已证明修好的popover后比较，详见 [parts-comparison.json](parts-comparison.json)。缺素材导致相关产品断言没有执行完成，不能据此宣称这些路径已验收；没有改预期失败表。

Claude需在主仓补齐历史夹具后复跑剩余失败及完整回归，并按 [multi补验步骤](../multi/README.md#claude-桌面版真实补验)、[media补验步骤](../media/README.md#claude-在主仓沙箱外补验)、[paid补验步骤](../paid/README.md#claude-在主仓桌面补验) 验证实际选模、人工确认、图片/音频效果、真实会员/收费、已提交未知不重投及文件原生导出。保持原模型/服务商，每个目标只按当次授权请求一次，不为验证重投未知请求。真实OCR/LaMa、GPU/ComfyUI、Photoshop/Illustrator、WebView2及原生桌面手感本轮未做。

本轮缓存根目录已核实在当前工作区内，链接点0，共2656628577字节。递归删除在创建进程前被自动审批以 `blocked by policy` 拒绝，未提供更具体原因；没有执行删除，也没有换工具或权限模式绕过。释放0字节，缓存保留；node_modules前后均27项。详见 [cleanup.json](cleanup.json)。
