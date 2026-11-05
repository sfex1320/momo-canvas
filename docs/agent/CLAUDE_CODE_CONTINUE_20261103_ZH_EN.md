# MOMO 继续执行提示词 / Continuation prompt — 2026-11-03

本次只读核对依据：`work/agent-runs/20261102-m1-resume/evidence/merge-stage-B.json`、`board-restore.json`、`m1-watch.log`，以及当前AppData的`agent-runtime.json`、`boards.json`和一次`nvidia-smi`采样。未启动Claude/MOMO、未调用模型、未释放用户GPU模型。

## 已核对的进度

- 选模误判、work语义分区、Comfy离线提交/返工保护已有修复和审查记录；阶段A及阶段B接线均已合主仓，存在相关检查及主仓类型检查通过记录。
- `xlQAX5lr`曾被删除，但已于11月3日18:33从夹具恢复5节点/3边；当前boards.json确实存在该画布。不要再根据旧RESUME文字判断它仍不存在，也不要重跑恢复脚本。
- M1 run `agent_B1jZQ3SSo3eeQM`仍为paused、revision1、总控ready/round0；原6/24调用、Comfy1/2，费用0。brief、prompt_gen、img_gen、desc_gen保持succeeded记录。
- 账本仍保存“助手该角色指定模型已失效”旧错误，没有总控模型回执、工具回执或最终交付完成证明。要区分历史错误未清与实际恢复后再次失败，不能仅凭该字段判定修复无效。
- 本次GPU快照：RTX5090，32607MiB总显存，使用3746MiB、空闲28445MiB，GPU利用率1%；不再是旧记录中约27–30GB占用的状态。采样不代表执行时锁定资源，执行前须复核。未观察到运行中的momo-canvas进程。
- 真实资产复用、整画布规范排版、最终质量/完整交付、同目标重载恢复尚无完成证据。

## 中文提示词（可直接粘贴给原Claude会话）

继续你之前负责的MOMO持续自主工作台任务。项目是G:/Project/momo智能画布。你继续总协调，可以让本机已登录的Codex或其他可用代码Agent/harness协助代码实施和必要审查；不要停在计划或再次长时间监视GPU。

我已重新核对进度：阶段A和阶段B接线都已合入，选模误判、work语义分区及Comfy离线保护已有修复/检查记录。临时画布xlQAX5lr虽然曾被删除，但已于2026-11-03 18:33恢复5节点/3边，当前确实存在。M1 run agent_B1jZQ3SSo3eeQM仍paused、revision1、总控ready/round0，6/24调用、Comfy1/2、费用0，图文产物已有成功记录。没有资产工具回执或最终交付证明。

本次GPU快照仅占3746/32607MiB、余28445MiB、利用率1%，MOMO未运行。不要沿用昨天GPU被占满的结论；执行前重新检查实际资源和作业归属。账本中的“助手该角色指定模型已失效”可能只是历史错误，先核当前加载版本、阶段B实际接线和恢复条件，再判断是否仍有缺陷，别重复实施已经合入的修复。

请先读work/agent-runs/20261102-m1-resume/RESUME.md、task.json及evidence/merge-stage-B.json、board-restore.json、m1-watch.log，并与当前代码、画布和账本交叉核对。上述文件存在“阶段B未激活”“画布仍被删除”等过时段落，以更新的实际证据为准。docs/agent/CLAUDE_CODE_HANDOFF_20261102.md仅作历史背景，不从头重做。

接下来直接完成：
1. 核清为何已恢复画布上的同一run尚未实际续推：区分未触发恢复、加载版本不对、历史错误残留和新失败。定位具体调用点，只有必要时才最窄修复。按已有必要启动授权，在确认无冲突和未保存工作后启动MOMO；不强杀或例行重启用户程序。
2. 沿现有严格公开恢复入口接续同一run、同一画布、同一对话，保留已有图文、全部候选、失败和unknown；不重放start-m1.mjs，不新建同目标，不重跑board恢复或阶段B合入命令，不直接改账本状态、预算或模型指纹。
3. 真实核验并复用现有产物，使用真实资产工具完成复用，使用真实排版工具完成目标/实际作品/复用素材/交付等语义分区，保留用户新增节点和编辑。
4. 完成实际质量审核、必要的有限局部返工、完整要求覆盖和最终提交；再在安全已保存检查点验证同目标重载恢复，完成后确认无重复调用/产物。不能把succeeded状态或测试通过当完整交付。
5. 更新简明恢复入口和剩余清单，交付可定位的画布、文件与实际证据；核心验收通过后继续已授权的使用版本/发行交付。

约束：不新增付费，不改账户/认证/默认服务商，不擅自扩大原24次/Comfy2次等边界；保留旧44及A1 8次关闭窗口。不卸载、打断或停止用户GPU模型；8909目前可能是用户主Comfy安装，不能再当作旧受限副本认领。所有任务临时文件、日志和构建放G盘。检查按实际风险做，不重复整套旧测试、重审全仓或再搭调度框架。若GPU再次繁忙，先推进无GPU依赖部分；等待须有明确期限和后续动作，禁止再空等数小时。只有真实缺少必要授权或配置决策才问一个具体问题，其余继续自主推进。请先简短报告当前断点与下一步，然后立即执行，不要再只回复“等待GPU”。

## English prompt (paste into the existing Claude conversation)

Continue the MOMO autonomous creative-workbench task you were coordinating in G:/Project/momo智能画布. Remain the coordinator. You may use the locally installed, authenticated Codex CLI or other available coding agents/harnesses for scoped implementation and necessary review. Do not stop at planning or start another prolonged GPU-monitoring loop.

I rechecked the evidence: both stage A and the stage B wiring have been merged. The local model-selection mismatch, semantic work sections, and offline Comfy submission/rework protections have implementation and validation records. Temporary board xlQAX5lr was deleted earlier, but was restored on November 3 at 18:33 Asia/Shanghai with five nodes and three edges; it currently exists. M1 run agent_B1jZQ3SSo3eeQM remains paused, revision 1, supervisor ready/round 0, with 6/24 calls used, Comfy 1/2, and zero cost. Image/text tasks have succeeded records, but there are no asset-tool receipts or final delivery proof.

The latest GPU snapshot showed 3746/32607 MiB used, 28445 MiB free, and 1% utilization; MOMO was not running. Recheck current resources and job ownership before execution instead of relying on yesterday's GPU-blocked conclusion. The saved “specified model for this assistant role is no longer valid” error may be historical. Verify the actually loaded version, stage B wiring, and resume conditions before deciding that the implementation still fails. Do not repeat already merged fixes.

Read work/agent-runs/20261102-m1-resume/RESUME.md, task.json, and evidence/merge-stage-B.json, board-restore.json, and m1-watch.log. Cross-check them against current code and persisted state. These documents contain stale passages saying stage B was not activated or the board was still missing; newer actual evidence takes precedence. Use docs/agent/CLAUDE_CODE_HANDOFF_20261102.md as historical context, not a reason to restart the work.

Proceed directly:
1. Determine why this restored board's existing run has not resumed. Distinguish an untriggered resume, a wrong loaded version, stale error text, and a newly reproduced failure. Fix only the necessary path. Existing authorization covers a necessary MOMO launch after checking conflicts and unsaved work; do not kill or routinely restart user applications.
2. Resume the same run, board, and conversation through the existing strict public recovery API. Preserve existing outputs, candidates, failures, and unknown results. Do not replay start-m1.mjs, create a replacement copy of the same goal, rerun board restoration/stage B merge commands, or directly alter ledger status, budgets, or frozen model fingerprints.
3. Validate and reuse existing outputs; perform real asset reuse and real semantic whole-board layout for goal, actual works, reused assets, and delivery, preserving user-added nodes and edits.
4. Complete genuine quality checks, necessary bounded local rework, full requirement coverage, and final submission. At a safely persisted checkpoint, verify same-goal reload/recovery and confirm completion does not duplicate calls or artifacts. A succeeded task or passing test is not complete delivery.
5. Update one concise recovery entry and the remaining-work list. Deliver locatable board/files and actual evidence, then proceed with the already authorized usable-version/release handoff after core acceptance.

Constraints: zero additional paid services; preserve accounts, authentication, and provider defaults. Keep the original 24-call/two-Comfy-call and other limits; keep the old 44-call and A1 eight-call windows closed. Do not unload, interrupt, or terminate user GPU workloads. Port 8909 may now belong to the user's main Comfy installation; do not claim it as the old isolated backend. Keep task files, logs, caches, and builds on G:. Validate according to actual risk; do not repeat entire historical test suites, audit the whole repository again, or build another orchestration framework. If the GPU becomes busy, advance independent CPU-only work first; use bounded waiting with a concrete next action, not hours of idle polling. Ask one specific question only when an essential authorization/configuration decision is genuinely missing; otherwise proceed autonomously. Briefly report the current checkpoint and next action, then execute rather than replying only “waiting for the GPU.”
