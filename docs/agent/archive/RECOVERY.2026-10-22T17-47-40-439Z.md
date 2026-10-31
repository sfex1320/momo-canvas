# 开发恢复入口

更新时间：2026-10-22T16:22:43.697Z。唯一主规范：[OPEN_SOURCE_MASTER_V2.md](OPEN_SOURCE_MASTER_V2.md)。P0/P1 整体未完成，P2 未开始。

## 立即续做

1. 本地连续对话检查点已限定完成：`work/agent-runs/20261022-conversation-journal/result.json`及`actual/final.json`。不要重放技术消息/已通过的双重启。原用户空会话已恢复，journal有效空记录持久化，原模型/任务/图库不变。
2. 原group双分支与首次参考采用守卫均已有限通过，结果 `work/agent-runs/20261022-conversation-group-recovery/result.json` 和 `work/agent-runs/20261022-conversation-group-reference-guard/result.json`。当前唯一最新实际现场为 `work/agent-runs/20261022-conversation-group-recovery/actual/guard-reference-final.json`：r13、六笔新历史、全节点和用户现场归还。所有baseline/reference/manual/repair/v2/guard三模式均消费，禁止重放。下一等只读worker的V2真正P1缺口核定，不因缺某枚举新增重复工具。
3. 原用户现场Db5Y6FQg/29节点15边/空会话及16书、624资产均完整归还，group QA r13、单输入r16、count r7、旧batch r9，无pending、技术消息0。原技术words.rev已归还缺省；97任务/34项目/62画布、raw171保持。新模型、provider查询、上传均0。
4. 当前唯一生产写入方/root/intelligence_status_evidence在原managed WT实施 `work/agent-runs/20261023-comfy-mapped-input-rebind/brief.md`。先读其task/source-baselines和新行为RED；8文件白名单，不把map误当nodeId（值是src），复用原resolver，不只删ban或只换边。ROOT当前无待运行actual/exec；审查交付后再合入和主库验收，120/120及0模型/查询/上传保持。

## 不可越过的边界

- 生成120/120，上限不变；raw历史171是另一口径。**不发新模型请求、provider查询或上传**。不把静态技术QA或旧资产冒充新生成。
- Kimi429与GLM超时暂停；不做无效可用性探测，不换账户/认证/默认模型或新增费用。Codex开发回退已授权；只用真实结果维护健康记录。
- 原唯一Runtime、节点/模型/图库与V2架构取舍保留；不重新初始化，不为此新增面板/Runtime。
- 不reset/stash/checkout/stage用户工作，不删除资产/数据库/重要文件，不改密钥，不发布。原HEAD为`b8c37a5232e28b423d803567697056566d8e1604`，分支`codex/poster-tools`；工作区有大量历史有效改动。
- 保护其他任务：`scripts/test-vector-rebuild-core.mjs`、`scripts/test-vector-rebuild-ui-actions.mjs`、`src/core/vectorRebuild/{draft.ts,runner.ts}`、`src/modules/canvas/VectorRebuildPanel.tsx`，共享types.ts也不随意改。

## 当前实际环境

- 自有Momo PID **37148**，创建时间`2026-10-22T23:08:41.9401460+08:00`，原EXE SHA不变。Vite55336/localhost14300/CDP9222；数量真实验收exec均终结。正常退出44664、受控异常退出57692，已重新打开并归还原现场。
- 旧27444正常退出、61012受控异常退出，旧所有exec句柄均终结。需要真实进程核定时用下列入口并替换ExpectedPid为37148；不得凭旧PID或超时判断服务已停。

`powershell.exe -NoProfile -NonInteractive -File work/agent-runs/20261017-p1-unattended/review/native-maintenance3/process-proof.ps1 -ExpectedPid 37148`

- 本轮原字体枚举在途退出已过，不再重跑：`work/agent-runs/20261022-poster-inflight-exit/attempt2/result.json`。原App持续持锁/ASR在途未过，历史42416及WebView短暂无响应根因UNKNOWN。
- 原用户画布Db5Y6FQg与会话735GRTq5IkVhFkZHql已恢复，29节点/15边、技术消息0、原Hash `6825b9cfa261e6b4315148a1ce0488ce6847a8f511ae83d3ad26e51c12eb71c9`，97/624/34/62。新编辑继续保全，不覆盖旧Hash。
- 现有15书原字节/语义及任务内存生产恢复投影均有证据；对话文件agent-conversation.json已加入第16书真实保全；热更新前视口Y一ULP差异与原快照均留证，当前保留实际值。原`loadAgentRuns`只恢复内存，不自动落盘，**必须分别核原磁盘记录与内存生产恢复投影**，勿再混比造成假失败。
- 正常/异常验收既有启动权限保留，但只在保存现场、确认当前空闲、核自有身份后操作；软件关闭默认保持关闭，不能据旧记录盲重开。不关闭其他用户程序。
- 未使用桌面接管；后台CDP `page.close()`只关闭调试连接，不是关闭Momo。无桌面控制需要时不进入CUA。

## 证据与恢复资产

- 当前队列：`work/agent-runs/20261018-v2-open-source/queue.json`；最新入口：`next-checkpoint.json`、`checkpoint-current.json`，读取其顶层next/当前证据，不执行历史嵌套next。
- 最新源码检查点以队列 `latestSourceCheckpoint` 为准。保存命令 `node scripts/agent-dev-checkpoint.mjs --snapshot` 自带对象/字节核定，不重复验证同一检查点；独立索引不改真实HEAD/index。
- 真实大书/完整现场只留AppData私有目录，项目证据保存引用/SHA；错误日志避免输出整份任务正文。
- 最近字体验收首观察器在ready前缺cmdlet，未发业务；恢复首断言混比磁盘/内存已只读纠正。失败证据与私有原始日志均保留，不宣称平台根因已修。

旧恢复入口全部逐字保存在：[历史恢复](archive/RECOVERY.2026-10-22T10-45-53-257Z.md)。历史进度与矩阵仍完整保留在 [implementation-progress](../implementation-progress.md)、[acceptance-report](../testing/acceptance-report.md)。只在需要查对应历史问题时读取历史，不从头重做。

本轮数量原QA最终r7/count1，原单输入QA仍r16、旧batch仍r9；其他96任务按生产恢复投影保全，其中原ready→paused一处已明示，不能误称旧磁盘全部字节不变。双native只验数量committed同ID；prepared未验。下一组输入恢复尚未合入/验收，不标PASS。

2026-10-22T15:22:04.492Z 根审纠正：原组聊天恢复已存在，禁止合入重复generic group-input family。当前任务按 `work/agent-runs/20261022-conversation-group-recovery/scope-correction.md` 修复既有入口的await后首写作用域；原错误RED/WT diff保留，ROOT未变。actual仅原工具新prepared/新确认/原值归还，不加native重跑。

2026-10-22T15:50:11.109Z 当前可执行恢复：原group 3生产源已合入，主库7/16+build过。reference三个模式均消费且原图归还r9；manual-prepare意图消费，但首次apply未进入，回滚原updateData造成仅自己QA words.rev=2（原缺省），其余全现场一致，未新pending。等待actual worker交付严格repair→manual-prepare-v2，禁止重放旧manual/已过reference。ROOT生产冻结；另WT修原MediaTools applyGroupReference第三参遗漏，不新family。


### 2026-10-23 当前恢复指针

源码检查点 `564d3f7c791542f8512de55a446d1a11ada84c1d` 已自核，真实HEAD/index未改。当前执行 `work/agent-runs/20261023-comfy-mapped-input-batch/task.json`，worker `/root/intelligence_status_evidence` 在既有native-shutdown-guards工作树实现mapped batch；先核live handle，不重启已有运行。前项single主库13/8/10与构建通过，但原App首baseline只读拒绝：原recover仅group QA r13 ready→paused已证明，源索引/模板正在变化，未做configure/adopt/inverse。保留失败及`work/agent-runs/20261023-comfy-mapped-input-rebind/hmr-template-observation.json`，不得用旧模板覆盖新同步。实际验收继续UNVERIFIED；120/120、0新增生成/查询/上传。


### 2026-10-23 真实采用FAIL：完整Store运行字段合同

原mapped采用已在真实App执行，事务095eeec5-6a7e-4ab8-8839-b9b8b766c24f停r3/board_saved；连线/node map after已保存，task仍before，禁止重投。原完整Store只读commit投影复现imageSlotMap被AGENT_FIELDS拒绝；此前31项技术测试没有覆盖此持久链，不能替代真实通过。单store隔离overlay修复，模型规划字段不扩大；保全技术现场后恢复原用户UI，再沿sameID完成与反向。证据：work/agent-runs/20261023-comfy-mapped-input-rebind/actual/failure-adopt-1792689523471.json、store-publish-red.json；修复入口work/agent-runs/20261023-comfy-mapped-store-contract/task.json。新模型/查询/上传0、上限120/120。
