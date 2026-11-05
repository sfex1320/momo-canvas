<!-- momo-codex-runtime-20261104-final -->
**2026-11-04 08:40 最新（覆盖下方叙述的“下一步”）：** Codex terra 运行时（用户授权套餐用尽后用积分续用）首次完成完整自主交付：run7 `agent_K3uFDk_8yU44o4`（插画＋排版，8/24 次调用）与 run8 `agent_MaLj-qT6mf3Kvs`（剧本＋与剧本一致的人物小传＋插画＋排版，23/24）均为 succeeded/completed，程序交付报告 complete，受控重载后保持。本阶段共合入约 24 项修复：Codex 严格 schema；积分开关与未派发恢复；提问作用域；视觉审核带上游正文与程序事实；跨产物一致性；图片局部返工改参考编辑；媒体/文字证据行；执行过程事实；中断只读与用户放弃回执；能力前置失败；交付门自写入竞态等。每项均由 Codex 实施、Claude 审查复跑后合入，主仓 tsc 0。详见 `work/agent-runs/20261103-codex-runtime/RESUME.md` 与 `docs/agent/AGENT_ARCHITECTURE_PLAN_20261104.md`。未提交 git。

<!-- momo-codex-runtime-20261104 -->
**2026-11-04 最新（覆盖下方 M1/27b 叙述的“下一步”）：** 按用户决定，Agent 运行时/总控改用应用内 Codex 连接（`codex-membership::codex-chat`，实测 gpt-6.1-terra），已移除 27b 本地范围，新建测试画布与目标。本阶段合入 6 项运行时修复（范围误判、续批落图一致性含 ready 入口、纯正文合同、提示词交付物合同、Codex 结构化输出 outputSchema），主仓 tsc exit 0。第三个测试 run `agent_7h9QLdRVtTwcxb` 已走通规划→4 角色子代理→审核→有界返工→复审→提示词→生图提交，生图时 Codex 会员周额度用尽（2026-11-04 14:35 北京时间恢复），停在可恢复状态，未用 credits/重置券。恢复入口与待办：`work/agent-runs/20261103-codex-runtime/RESUME.md`；架构计划：`docs/agent/AGENT_ARCHITECTURE_PLAN_20261104.md`。

<!-- momo-m1-resume-20261102 -->
**2026-11-03 最终（覆盖下方所有M1旧叙述）：** M1（run `agent_B1jZQ3SSo3eeQM`/画布 `xlQAX5lr`）已在同一 run 上真实续推，按用户决定就地结束、**未完成完整交付**：真实资产复用完成（assets.reuse 回执 `353a233b…`、新节点 `assetref_ae40…`），整画布排版因 27b 未 preview 直接 apply 被参数校验拒（已证明未执行），最终 complete 未发生；总控停在 waiting_user，提问不可回答（回答会使既有图文失去“当前”证明）。真实 19/24 次、费用0、Comfy 1/2，未扩额；受控重载与正常关闭前后账本/画布/资产一致。本轮由 Codex 实施、Claude 审查复跑并合入主仓 7 项缺陷修复（本地范围签名、质检范围、纠错段死锁、资产ID搜索、写工具校验拒绝未派发证明、观察投影、v1交付回执不可读失败即关闭），主仓 tsc exit 0；未打包或安装发行版。唯一恢复入口：`work/agent-runs/20261102-m1-resume/RESUME.md`。不得回答M1提问、扩额、重放 start-m1 或新建同目标。

<!-- momo-delivery-evidence-engineering-20261028 -->
**2026-10-28 最新工程检查点：程序交付证据改造已合入主源码，真实完整交付仍未通过。** 用户已明确要求继续该下一步；4个交付链生产文件与1个新检查脚本完成。程序收集完整事实/候选，模型逐ID语义判断，映射后仍走原完整清单门、共享S3及最终源校验；旧raw、4/16和9/16失败、unknown、原44关闭窗口不改。Root独立91项新增相关检查、两路独立审与主项目完整TypeScript均通过；真实原账本16项/4候选全部初始unverified，请求44951/60000。仅源码工程通过，本轮零真实模型、零App/原生操作，未同步Frozen或打包，没有重跑旧媒体/旧功能。执行入口`work/agent-runs/20261028-programmatic-delivery-evidence/task.json`，证据`acceptance.md`，剩余顺序`docs/agent/REMAINING_WORK.md`：新协议完整真实交付→主助手连续体验/新恢复/可读性→新多媒体组合→发行及扩展；早期退出仍待新证据。原momo-v2已删除，本轮worker均停写，无新的后台续做。此段覆盖下面历史“正在实施/运行”的状态。
<!-- momo-autonomy-bounded-window-final-20261028 -->
**2026-10-28 最终停止点：真实排版/资产通过，完整自主交付未通过。** 同run agent_0b0XV_tlVNafIw/rev15/板Oyam3KG6/conv G_ir6uXeHav0IbMImA。人类批准的新窗口已真实执行4次：preview和apply成功（4b844af3…、3c285deb…），临时画布由23→28节点，仅新增5普通组，历史2/剧本1/说明1/复用1/记录18分区覆盖原23节点，10边与原节点data/type保留。Root实际纯共享布局/语义检查true、复用文件/节点字节与版本验证true；新鲜688资产/2peers/17tasks/原limits全部保留，72原画布/687原资产/110原run无新变化，3旧板浮点尾差继续保留不回写。随后两份真实27b complete只4/16、9/16，且结构化toolReceiptIds均未填，required-ID门正确先拒，未达到完整S3。真实总44/有效45、raw18/19、逻辑14/原16，费用0；一次纠错耗尽，window.closed1793170870812/QAsettled1793170882600，余1次数值槽不可用。**严禁resume/重开/扩额/清失败，不再申请预算；不冒称完整Agent交付。** 原生9284保持，Vite43796/epoch1793170599241.7，23源码同步；源码主库类型62860与73新相关检查/三路审查通过，未打包发行版。成果包revision-27b/已验证成果-未完成自主交付/验收说明.md；实际只读native-layout-readonly-verification-v2.json；最终停止operation-snapshot-bounded-layout-native-stopped-final.json；独立布局5d7dd…和停止9bf619…，只读诊断b1518…。下一步建议仅在用户另行明确安排后收紧完整ID/必填回执schema并生成程序事实候选表，保留S3，不再原样加额度试跑。旧boot6/7退出首因未确认，本次系统关机证据保留；原每小时自动续做已删除，当前无模型或worker后台续跑。

# Momo Agent V2 恢复入口

> 2026-10-27用户授权交接：持续自主工作台的当前负责聊天为 `01a1793f-5997-7193-ac9f-b18d80c515b2`。当前实施/恢复请先读 [AUTONOMY_HANDOFF.md](AUTONOMY_HANDOFF.md) 与 `work/agent-runs/20261027-autonomy-implementation/state.json`。旧聊天的自动续做已迁移至本聊天，下文历史恢复点和旧queue不得触发重复写入/旧验收；已有成果及未通过事实全部保留。

<!-- momo-current-frontier -->
最新恢复点（2026-10-26T17:03:21.890Z）：唯一主规范 OPEN_SOURCE_MASTER_V2.md；人工后续调用总封顶取消，历史120＋35/36保留；新授权AI18、reserved0、非AI技术job1，新增付费0。Kimi开发调用另记。

新增真实PASS：新8步首尾视频的实际输入顺序已由provider物理文件证明；图库/未批准Take的来源倒序已审计修正49940413。外部历史音轨观察schema2已真实导入d326f0（任务结论UNVERIFIED，绝不扩大原音效禁令）；两项新数据正常与受控异常冷启动保留，完整业务不变。证据 work/agent-runs/20261026-unbounded-p0p1/h3-next-strategy/postproduction-v1/native-v2/root-acceptance.json。已通过恢复不重跑。

原8步raw cb1c仍动作/镜头FAIL，不采用、不重生成。原629b经现有renderToMp4产出第二后期候选53df，124帧/24fps/1344×768，主要动作时点已改善，精细接触与完整创意质量待审。其实际解码音轨SHA与已审核首个后期候选相同；固定Qwen2-Audio-7B一次真实问答报告无对白/歌声/音乐，但具体站台/列车/纸张声源仍UNVERIFIED。不能将模型报告外推完整成片PASS。

双镜候选v2 ZIP与248帧参考MP4已实际落盘：work/agent-runs/20261026-unbounded-p0p1/h3-next-strategy/candidate-delivery-v2。新增音频元数据修复已合入，18专项＋Rust3单测＋TSC通过；新原生probe实证32k/48k且AAC位深未知不造值。一次真实renderToMp4保留两剪辑piece，248帧/24fps/1344×768/48k双声道，全视频音频解码通过。六份业务book字节全部不变、没有切板/新增asset/attempt/采用；root证据 work/agent-runs/20261026-unbounded-p0p1/h3-next-strategy/candidate-delivery-v2/root-actual-export/root-acceptance.json。未重复Premiere旧已通过GUI导入。

Kimi显式K3.1 Pro轮次到900秒已停止，断点回收后修正候选并主库独立9合同＋3Store通过；旧schema2和旧policy字节兼容。当前只解析/保守预览，未来attempt提交前冻结和schema3真实消费正在两个G隔离目录顺序集成，尚未宣称产品硬门完成。当前所有Momo/Vite/Comfy/nativeKimi均关闭，用户原画布/对话保留；新原生exe SHA b221e8fb0a0c8ece38b6f89ad8780a50ce5b7eb987dbcb5f9d15d37da7a867d8（此前b2仍有历史证明），未打包发行版。

业务110run/687asset/72活动＋3归档画布。最新前端combined-provenance-audio-observation-v2-build.log PASS；66文件G源码恢复包以 work/agent-runs/20261026-unbounded-p0p1/latest-code-checkpoint.json 为准，HEAD/index保持。

接续：合入未来attempt音轨提交冻结、schema3真实消费与实际影响端口；完成最终新源码构建及候选连续性审核；已通过元数据/248帧参考导出不重跑；继续剩余实际P0/P1。不得重放旧queue.next恢复命令、原通过采用/重启。父P0/P1仍未完成，P2依赖未齐。

<!-- /momo-current-frontier -->









当前唯一执行检查点（2026-10-25 15:48 UTC）：H3原第二镜已准备，首轮在旧配置守卫处拒绝，未建立新attempt/Job，0次；该保守预扣已按真实证据归还，总账25/36。已补原单图Comfy配置显式预览/确认事务，旧凭证不改写，真实输入SHA/归属/拓扑仍逐次核验；7项新回归、10项原事务回归和构建通过，源3d31cd2c316b87246ac7cdaca66006b12b886f31。当前自有原生验收27679、Comfy39364，最多原第二镜1次，无规划调用，不重跑第一镜/T22。证据work/agent-runs/20261025-h3-canonical-repair/。以下旧的当前执行均为历史，不能并发或按旧描述重放。

--- 以下保留历史过程，以上方唯一检查点为准 ---

2026-10-25 T22本次限定真实验收已通过：四比例v1与wide16局部v2（原标题y260→270），其他三个比例完整spec/交付元数据不变，标题并集区域外像素变化0，旧版本全部保留。真实pending YBaECR4MZq已落盘并受控异常中断，同ID原任务卡“继续交付”在原run 5/5调用已用满时零模型完成；正常及committed异常冷恢复保持原回执、五版本与45PNG分件。Root实际看过5张成品并执行像素比较。ROOT work/agent-runs/20261025-design-conversation/root-acceptance.json。
本轮共25/36，T22 10/10（包含早期失败3次路由），后续CPU/恢复0次。严格保留正常重开揭露的UI自身卸载误取消FAIL，修复后真实3次启动已通过，非覆盖历史。源码88503e4ac72d58e51dfe9c0573b5899e452c3f93，HEAD/index不变；全部本任务Momo/Vite已退出、用户现场归还。继续原H3第二镜4次分项；P0/P1整体仍未完成，P2未启动，不重做已过设计/首图/旧媒体采用。

当前执行74376：模型25/36、T22 10/10已经计入，原v2两次真实模型与pending异常中断均有实证；正常重开暴露任务卡从活动移历史的组件卸载误abort，原安全回滚保留v1、v2为needs_review。已修为画布/对话归属取消，实际组件3项RED→GREEN及构建通过，源码88503e4ac72d58e51dfe9c0573b5899e452c3f93。只零调用续做原delivery YBaECR4MZq，不重建、不再模型。锁结束/原current真正verified后才判交付完成；当前原生尚未收尾，禁止重复启动。

当前执行：95933，work/agent-runs/20261025-design-conversation/variant-native-resumed。持久白名单真实失败已修，8项新回归和build-variant-persistence-fix.log退出0；最新源码0946daab2c9fda1680bf9c63c910cb323f160a64。复用原GUI已成功的唯一模型决定，不再路由；当前23/36、T22剩余2次生成+审核已预留，原4PNG/36分件及正常异常恢复已通过，局部新版本仍未验。禁止并发启动、重发或重跑已通过用例。

2026-10-25 局部版本真实暴露并已修持久校验漏项：原GUI模型正确给出wide16返工，designRecords尚不接受新增variantRework，原严格守卫拒绝；已补真实父交付/版本/逐字段范围及历史请求验证，第8项回归通过。此失败只耗路由1次，无新布局attempt，原四PNG/36分件不变；当前23/36、T22已用8/10。接续复用该已保存真实决定，精确回收本case唯一失败准备指令（非正文），仅剩2次用于生成+审核，不重做路由。全自有原生进程已退出；构建62093待实际退出后再启动，未通过不完成。

2026-10-25 已取得真实单对话四比例成果：原run agent_2FTTgYg3MvoZzC、画布Cug-0azN，用户一条需求后自动选择原Logo/主图与真实字体，经现有Runtime规划/布局/审核，保存1800×600、1600×900、1000×1500、800×2000四PNG、四可编辑层组与36图库分件；72项像素工程检查及根端四图阅读通过，正常/异常重启原回执和36分件字节保全。ROOT work/agent-runs/20261025-design-conversation/root-first-delivery.json；四份可读副本在同目录outputs/。成功链5次，初轮QA故障2次另计，总22/36。
当前继续单比例局部新版本：已编码其他三份硬冻结、原任务卡零模型继续交付及7项/原CAS13项、构建通过；源检查点0743d6282c9d6b3ffd76d5f2f138da605fae6c68。原生33753正在T22剩余3次内执行，真实pending中断与恢复未过前不标局部完成；P0/P1整体仍未完成。

2026-10-25 T22首轮原生验收发生QA记录器故障：Tauri invoke不可写，脚本未捕获请求；发现后立即原助手停止，按两轮真实步骤保守记2次（含取消未知），没有创建run/布局/PNG，不能记0或PASS。现已接入正常服务层显式请求作用域，7项真实服务调用链隔离检查及前端构建通过，不再改写原生只读接口；源码检查点08b5576cb6af8a32a49ca2d4c59204c66d5d1d43。正在复用原未生成画布Cug-0azN有限续验，93150，T22仅剩8次，总账17/36+暂预留8；禁止同时启动另一模型任务。

2026-10-25 当前单对话设计入口已编码：只读真实图库/本机字体、保留逐字原文合同，经原workflow/Runtime冻结后生成布局并CPU保存PNG/可编辑层/图库；已补13项对话与来源/恢复编排检查、45项原决策作用域回归及相关对话回归，前端构建退出0。检查点08e0ff98434f15da095bc87c45b5e531917509bc保全HEAD/index。原生真实T22正在本任务自有Momo执行，会话35510、证据work/agent-runs/20261025-design-conversation/native；分项最多10次、总账15/36+暂预留10，当前结果尚未验收，不能标设计或P0/P1完成。旧74110等进程描述仅历史记录，均已结束。

下一可执行工作（无需新授权）：先修当前单对话的设计交付入口。已确认底层designDelivery具有prepareAgentDesignBinding/renderAgentDesignDeliveries，现有AgentDesignControls属于旧面板，当前builtin/agentEngine/conversation没有这条设计委托工具。不得把底层独立技术验收等同单对话端到端已完成；不重挂旧面板、不重建Runtime。按V2复用原能力层、原Runtime与原生节点/模型/CPU渲染/图库，先编码和零调用测试，再在既有T22分项10次内真实验收。总授权当前15/36，余21为授权上限空间而非套餐余额；本地27b一次未知不盲重发。自动续做momo-v2实际ACTIVE；旧goal卡历史blocked不作为停工理由。当前全部自有原生验收进程已确认退出，无在途模型，禁止声称仍有原生任务后台执行。

2026-10-25 真实P1进展：Style/Prop各两个新版本（四正文汉字数182/188/196/198），四次真实审核通过；原导演台项目tVzKQD4Sro完成版本追加、第一版冻结及第二版明确采用，正常和异常重开完整保留。新增8次现有Codex会员调用，未新增媒体资产；旧本地27b专项保持原未通过。ROOT work/agent-runs/20261025-authorized-real-acceptance/bible-root-acceptance.json。当前授权账本15/36（含原场景一次90秒超时UNKNOWN），有限返工预留已用2/6；本轮构建最终日志frontend-build-final-review-prompt.log退出0，源码检查点9dd4b5ff36b159f234d5f8634d0fc68aa9e8a924保持HEAD/index。P0/P1整体仍未完成，下一项T22，P2未开始。

当前继续执行：独立通用Style/Prop两版本验收（现有Codex会员，原0元API/0重试），任务qa_bible_codex_544498d8d8e94f80b927758a8952f275、画布LzHiqY8z，实际后台会话74110。最新快照记账15/36、当前分项剩余预留0；授权账本/live为动态真相源，禁止重复启动。原本地27b场景新增1次后90秒无响应头，保持UNKNOWN，不重发、不冒称完成。源码安全检查点9dd4b5ff36b159f234d5f8634d0fc68aa9e8a924保全HEAD/index；最新pnpm build（56431）退出0。自动续做momo-v2已实际ACTIVE；原目标卡历史blocked不等于当前无工作。

2026-10-25 新增真实三镜节点：原失败规划 agent_xQtTC78EtlUuWU 同ID定向重规划成功，三个独立prompt、真实模型5项复核、正常/异常重开均限定通过。选中原稿实际3090字已完整进入规划（旧版静默截1000），12k单节点/64KiB总量与上游截断标记已接入，工程8项及真实回执核验通过。ROOT work/agent-runs/20261025-authorized-real-acceptance/shot-cards-root-acceptance.json。当前新增模型额度6/36，有限返工预留已用2/6；正在原场景 agent_-IPJbNQWP7OpPi 使用独立2次分项（本地qwen3.5:27b，原0元API/字段范围/历史保持），会话40595。整个P0/P1仍未完成，P2未开始。

2026-10-25 本轮真实成果：GUI自主委托→原模型规划→会员真实首图→原图库已限定通过，原任务 agent_et-5a_h9ndTya3、资产 uCe7jveTKG，1670×942。模型计数新增3/36（助手判断1、规划1、图像1），历史120/120不动；原图 work/agent-runs/20261025-authorized-real-acceptance/media/first-reference.png。正常重开仅清除产品既定一次性执行授权，其余任务/正文/attempt和资产元数据一致；异常重开原run/完整回执/资产归属/PNG SHA保持，0新增调用。首次失败、UI缺口和QA等待/全字段断言失败均保留，不伪造通过。ROOT work/agent-runs/20261025-authorized-real-acceptance/root-acceptance.json。三镜仍为一个规划正文节点、独立镜头节点未齐，P0/P1整体仍未完成。当前无在途自有进程，自动续做ACTIVE；接续queue.next和授权账本剩余33次，避免重生成合格首图。

当前授权更新（2026-10-25T10:37:57.094Z）：人类明确批准最多新增36次P0/P1验收调用（30计划＋6有限返工），历史120/120原账保留。授权原文、分项预算见 work/agent-runs/20261025-authorized-real-acceptance/authorization.json；已通过技术验收不重放，Kimi/GLM开发调用仍不新增。先执行V2-E2E-EV的4次闭环，实际产物未检验前不得标PASS。

自动续做状态更新（2026-10-25T08:50:48.540Z）：已补齐原Comfy单图已提交态异常恢复，当前无新的READY零调用项。已有预算问题仍未答复，原120/120及零新增调用不变；momo-v2已由应用工具实际更新为PAUSED，避免循环查旧阻塞。暂停的是重复唤醒，不是将未通过P0/P1标完成；原缺provider凭证等仅专项未验。收到人类明确预算/可执行条件变化后从本检查点恢复，已通过采用/恢复禁止重放。

当前接续（2026-10-25）：本轮连续补齐并原生验收顶层Comfy单视频人工采用、Comfy已有视频首次采用、imageGen/Comfy已有单图首次采用。当前103任务/632资产/65画布；所有本轮生成attempt与模型调用均为0，原120/120保持。新单图ROOT：`work/agent-runs/20261025-initial-manual-image/root-acceptance.json`；此前两项ROOT在同日期对应目录。已通过用例禁止重放；最新源码检查点看queue.latestSourceCheckpoint，图像首次采用源码已落盘且前端构建退出0，未打包Tauri发行版。

持续执行记录：应用内当前会话自动续做momo-v2曾创建并ACTIVE，现按上方最新记录PAUSED；恢复后每小时读取未完成项，不因批次完成停工，真实全阻塞时保存后暂停，状态不变不通知；要求应用/电脑执行环境仍可用。旧goal卡仍是历史blocked，未冒称已恢复该卡。下一主线为V2真实规划/绘图闭环与原内容FAIL返工，已发出一次新增最多36次验收预算问题，未得到明确答复，不执行新模型。其它原凭证专项未验单列，不把它们当全项目停工理由；P0/P1整体未完成，P2遵守依赖尚未启动。

以下保留此前各阶段记录，当前执行以以上入口及原queue为准。

更新：2026-10-25（北京时间）。先读[当前状态](CURRENT_STATUS.md)、[唯一V2主规范](OPEN_SOURCE_MASTER_V2.md)与原`work/agent-runs/20261018-v2-open-source/queue.json`。不初始化项目，不创建替代目标。

1. 图库双图技术ROOT：`work/agent-runs/20261025-gallery-pair-native/root-acceptance.json`；prepared正常/异常同IDROOT：`work/agent-runs/20261025-gallery-pair-prepared/root-acceptance.json`。均限定PASS。全部intent已消费，最后session96454 terminal exit0，无live句柄；禁止重放旧启动/采用/中断。
2. 保留技术画布`hGwPWu1x`、技术run`qa_gallery_pair_72f9fa65fba241a8a0a11f9972cc9d9d`，名称“技术验收｜图库双图首尾帧｜零生成-20261025”。所有attempt0、无provider回执。原97任务/626资产/62画布保全，仅新增1run/1画布/2导入副本；现98/628/63，原PNG不改。原用户画布`Db5Y6FQg`已归还。
3. 实际prepared停点已核对内存/磁盘phase和前像，不伪写字段；正常/异常原ID继续完成并重复finish幂等。ready→paused及清旧授权按原recoverAgentRuns，是安全恢复语义，不要求自动重投。
4. 自有Momo44140/49460/41500与本case Vite均已实测退出，其他用户程序不触碰。未使用OS鼠标键盘/屏幕接管。未来真需启动才核当时身份，软件关闭不例行拉起。
5. 代码检查点`ad970f7b28f935a2c47615cb4decad22d94854e8`已含本轮5生产文件与2测试及首轮进度；新prepared状态文档检查点随后以queue.latestSourceCheckpoint为准。真实HEAD/index不变，保护全部无关Rust/向量修改；不reset/stash/stage/普通commit或发行构建。
6. Momo120/120、raw171保持，不新增模型/规划/语义审核/Provider查询/上传。Kimi/GLM本轮0。新技术素材复用不等同新模型产物；真实质量未验不得改绿。
7. Codex原回执缺失只专项UNVERIFIED；不作为其它P1前置。原双图样本已不是技术验收阻塞，不再要求用户提供工程。严格16书raw仍NOT_PASSED，不覆盖旧书、禁备份或回拨时间制造一致。Premiere技术包媒体/时间线/保存重开已有独立限定PASS，不重复导入。
8. 从原队列选择新的独立可执行缺口；没有新反例时不循环查同一SHA/旧凭证、重跑已过测试或反复启动。完整P0/P1仍未完成，真实三镜/质量/H3/T22等各守原未验/失败边界。

预算恢复必须先读 [调用预算与验收清单](CALL_BUDGET_AND_ACCEPTANCE.md)。原窗口120/120保持；30＋6只是未授权提案，不能据此恢复生成。已通过双图、正常/异常恢复、Premiere和生产前端构建不重跑。后续构建/测试/任务临时目录显式使用G盘；旧目标blocked不等于独立零调用P1禁止继续。

V2最新延续：新能源汽车三镜仅§6验收样例。当前Rust离线check（39368）已退出0，原Rust/Cargo源码指纹保持，源码/缓存验收见 `work/agent-runs/20261025-v2-native-compile/root-acceptance.json`；首轮27173已终止，无后台编译。后续复用G盘原target、Cargo与ORT缓存；不要为同一结果重复构建。仅 `.cargo/config.toml` 补ORT_CACHE_DIR，不代表发行版已更新。按未完成P0/P1→稳定后P2推进，120/120保持，30＋6仍未授权。

最新P1接续：`work/agent-runs/20261025-comfy-candidates-native/root-acceptance.json`已ROOT限定通过。技术run `qa_comfy_candidates_e2a32a0fe8904a3d9e32f24a6a82f7db`、画布 `WjqvjxOf`，最后revision4/committed `fb860111-ebd3-4687-bc04-7cf152213c7d`；50565已退出0、所有自有实例已退出、原用户画布已归还。不要重放原创建、人工完成、首轮失败或三次续验；仅多图片候选/空其他槽通过。继续独立大体积恢复上下文原生项。源代码需保存新检查点，不能把之前55a检查点冒充已含两处修复。

2026-10-25 P1恢复边界原生限定PASS：同一技术run现r5→真实prepared正常退出→同ID发现→64节点/4,718,592字节文本下原4MiB门禁16ms明确拒绝且只读不变→只移除本轮64节点后同上下文→原事务恢复r6且重复finish幂等。另由原发布API在已持久committed后受控换选，原末检真实产生r7 needs_review/conflict，保留用户最新选择；原只读上下文报告blocked、恢复预览/终态复核拒绝，未手写phase或伪造历史事故。技术run保持预期conflict，不标作品完成；未新增任务/资产/画布/模型调用，原用户画布Db5Y6FQg及业务hash保全、自有实例退出。Vite首扫限定index入口；实际两次31源码绑定原生启动、pnpm build退出0，旧启动及调试宿主失败保留。全P0/P1仍未完成。证据：`work/agent-runs/20261025-bounded-recovery-native/root-acceptance.json`。
恢复入口：技术run `qa_comfy_candidates_e2a32a0fe8904a3d9e32f24a6a82f7db`、画布 `WjqvjxOf` 当前r7/conflict `e62e94b5-2da3-4d22-91c4-170b40aa374c` 为负向验收保留；不要对其重发、生成、放弃或清标，不等同整个项目blocked。下一独立项依据queue；本项session52013需实际退出0后才填写ROOT通过。

剩余项定向接续：已发现旧队列next仍称duration prepared未验，但20261022真实正常/异常同ID证据已存在，已修正该指针，未重跑。混合Comfy既有合法目标仅纯视频/纯图片，原人工完成明确拒绝混合槽；不拼手工值伪造成功凭证，本项保持UNVERIFIED_REAL_MIXED_OUTPUT。其他剩余需要新真实模型或缺原provider来源/实际样本，详见 `work/agent-runs/20261025-bounded-recovery-native/remaining-boundaries.json`。没有常驻运行器；P0/P1整体未完成，P2不启动。

本轮安全检查点：4385245410f4f471c9ed16a95c59e4db593e3b36，1292文件；含两处功能修复、Vite入口及本轮状态，HEAD/index不变。最新队列指针随后写入，恢复从当前root验收和remaining-boundaries继续，不重复已通过用例。

2026-10-25 新功能：顶层Comfy单视频人工采用原生限定PASS。补齐原规划/事务/凭证/单对话候选门，复用真实完整EOF与音轨工程检查；其他空槽冻结，仍拒绝混合、多视频、分组/共享/导演。新增8项回归（含三阶段真实JSON冷恢复）、实到解码的取消1项、旧videoGen1项、原对话8项及前端构建均过。真实图库两H3视频仅人工复用，原单对话发现→确认前零写→原确认→实际采用，124帧全解码；正常committed与异常prepared原ID恢复/幂等通过。仅新增1技术run/1画布/2视频导入副本，现100/632/65；未创建模型/Comfy执行或Provider回执，原业务及4份视频字节保全。原更多控件已接同一校验、其原生交互未验。证据：`work/agent-runs/20261025-manual-comfy-video/root-acceptance.json`。继续首次空输出采用缺口，不在阶段点停工。
接续：新技术run qa_comfy_video_bd5b164a516f4fa188da087b2df4c727，画布 q-mfGuqH，r3 committed 60d58aa8-b610-4e43-ae6c-3ac844a51c87，全自有进程已退出；禁止重放本次创建/采用/旧测试。

应用内自动续做已实际创建：momo-v2（Momo V2 未完成开发续接），当前会话heartbeat每小时检查未完成可执行项，状态无变化保持安静。受同一V2/预算/用户编辑保护约束；无可执行项且全为真实阻塞时保存并暂停，不循环空转；不保证Codex退出或电脑停止后执行。并非替代旧goal或Windows系统自启动。

2026-10-25 新功能：独立Comfy单视频首次采用原生限定PASS。原任务空outputAssetIds/attempt时，可在原对话明确采用节点已有真实视频，不伪造旧资产或生成。新增5项回归、tsc及前端构建通过。真实prepared正常退出→重开原对话发现同ID→预览/确认恢复→重复恢复幂等，再committed异常中断重开保持原完整凭证；3次各26生产模块来源核对。复用上一技术画布与视频，仅新增1技术run/1节点，0资产/0画布/0模型/0Comfy执行，现101/632/65。原视频归属、旧技术节点/连线/任务、用户画布及其他业务保全。证据：`work/agent-runs/20261025-initial-comfy-video/root-acceptance.json`。继续已有单图首次采用，不在阶段点停工。
接续：首次技术run qa_initial_comfy_video_3d68f54136414353a3ff6f25d161de05，画布 q-mfGuqH，r2 committed b7f0aa2a-cf04-4a97-b6b7-72a0579ddc21；全部自有进程退出，禁止重放已消费意图。

2026-10-25 新功能：独立imageGen/Comfy已有单图首次采用原生限定PASS。原任务空输出ID/attempt时，可在原单对话明确采用现有唯一PNG；保持源资产归属、真实SHA/解码尺寸、原尺寸比例与独立范围，首次同图不复制候选或伪造生成。新增5组回归（含两类节点三阶段冷读）、旧视频1项及原对话7项＋仅失败host修复后1项、tsc与前端构建通过；所有失败保留。原生imageGen正常prepared原对话恢复＋异常committed重开、Comfy真实模板参数正常prepared恢复，合计5次各26模块来源核对；重复恢复幂等。首轮夹具modelId undefined被原Schema正确拒绝，沿同UUID原节点续接，无重建。仅新增2技术run/2节点，0资产/画布/模型，现103/632/65，原业务/图库/旧技术节点与凭证保全。更多控件与Comfy本组合异常未外推，P0/P1整体仍未完成。证据：`work/agent-runs/20261025-initial-manual-image/root-acceptance.json`。
接续：imageGen qa_initial_image_ecc6416ecc1d48d89a30d3f984b67889 r2/3a9552b8-7508-468e-bd9a-70b8816e58c6；Comfy qa_initial_comfy_image_f926b654c73e43b689160c6a476443da r2/88b55f9e-0f40-40f1-824b-5cc1161b06b9；画布 hGwPWu1x。全部intent已消费，原用户Db5Y6FQg已归还，自有实例已退出，禁止重放。下一真实验收需已发出的预算问题明确答复；当前零调用保持，momo-v2自动续做有效，非旧goal已解除blocked。

最新安全源码检查点：f2db27bcf58f0bfb2e6da2d2b640c24f730a5e9e（1292文件，HEAD/index不变），已含本轮全部实际功能与验收状态；随后仅更新本检查点指针/回执。所有本轮native/构建session已终止，最后88139退出0。等待的仅是新增模型预算明确答复；没有新授权不得生成，已验功能不得重放。

2026-10-25 自动续做补验：既有Comfy首次单图r2/原事务的受控异常重启限定PASS，原采用不重放；原完整committed凭证、输出、源PNG实际SHA/归属、旧技术节点与用户业务保全，额外任务/节点/资产/模型均0，前端未改，未重复构建或正常恢复测试。两次各26实际模块绑定；70547退出0，所有本轮自有实例结束。证据：`work/agent-runs/20261025-initial-manual-image/comfy-committed-abnormal/root-acceptance.json`。另核实当前AgentPanel→AgentRunFeed不引用遗留AutonomousPanel及产物控件；此前“更多控件未验”是遗留代码范围，不将臃肿面板重新塞回主助手，也不据此标新增UI通过。真实模型预算仍未答复，P0/P1整体未完成，P2不启动。
