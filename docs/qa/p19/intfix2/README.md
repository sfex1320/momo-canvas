# P19 intfix2 验收记录

基线：854c19b389f8c7e7f3a88991c702b46b1987b774（snap9）。初始工作区干净。仅修改 11 个测试脚本与 scripts/run-task-coverage.json；**没有修改产品源码、Rust、依赖、预期失败登记或 AGENTS.md**。未提交、推送、启动 MOMO，未运行整套回归或真实外部环境测试。所有临时产物在本工作区 G 盘，QA 监听仅 2320–2339。

## 逐项修前／修后

下表为各脚本单独执行的实际退出码；全部原业务断言保留。

| 脚本（scripts/） | 修前退出码 | 修后退出码 | 修后结果 |
| --- | ---: | ---: | --- |
| test-agent-local-execution-scope.mjs | 1 | 0 | 26/26 |
| test-codex-strict-adapter.mjs | 1 | 0 | 42/42；根端独立复跑 0 |
| test-codex-structured-output.mjs | 1 | 0 | 39/39；根端独立复跑 0 |
| test-agent-append-landing-consistency.mjs | 1 | 0 | 23/23 |
| test-agent-append-landing-ready-entry.mjs | 1 | 0 | 22/22 |
| test-agent-goal-known-decision-recovery.mjs | 1 | 0 | 原 303 项 |
| test-agent-script-narrative-review.mjs | 0 | 0 | 原 320 项；历史文件读取错误未复现 |
| test-agent-script-default-review-resume.mjs | 0 | 0 | 原 169 项；历史文件读取错误未复现 |
| test-derived-output-fields.mjs | 1 | 0 | 两个真实 runner 与 futureOutput 负面守卫 |
| test-run-task-coverage.mjs | 1 | 0 | 2057 async、266 标记/账本、34 beginTask、8 类重开映射 |
| test-p19-narrow.mjs | 1 | 0 | 2333 端口；17/17，三主题与窄窗口截图 |
| test-agent-ctx-planning-entry.mjs | 1 | 0 | 2334 端口；6/6，真实模型/网络调用 0 |

证据：[scope-strict/report.json](scope-strict/report.json)、[append-known/report.json](append-known/report.json)、[root-test-results.json](root-test-results.json)、[narrative-bundle/verification.json](narrative-bundle/verification.json)。根端对原 assert、换行、三种签名与缺函数体的独立验证见 [independent-review.json](independent-review.json)。夹具只读使用复制到 work/agent-runs 的原文件，没有制造替代历史夹具。

## A：抽取宿主漏依赖

1. local execution scope：注入真实 capabilityDemand、multiStepPolicy、goalContext 和派生上下文；AST 抽取规划循环前真实 planningDemand/sourceImageSizes/planningCapabilities，并补传 goal/previous。无图夹具仍用生产的空尺寸初始化。原 intent 迟变用例的 0!==1 是 isAgentMultiStage 未定义，导致尚未写意图便报错；补依赖后原 intent=1、运输=0 断言通过。
2. strict / structured output：补导入真实 derivedCapabilities/index；strict 同补 agentDerivedOutputKind、isAgentPaidImageTask。没有把能力校验替换为桩。
3. append consistency / ready entry：打包真实 multiStepPolicy 提供 agentTaskNodeKind。consistency 随后暴露旧 readCanvasNodeOutput:()=>undefined 不符合新增 .images 读取，改为抽取生产 nodeOutput/readCanvasNodeOutput 并绑定原隔离画布。受控落图失败、完整记录和模型配置断言未改。

## B4：known recovery 的导出与同名模块碰撞

本环境修前实际缺 22 个导出（历史报告为 27）。提取生产 board 的 defaultData、edgeClassFor、NODE_INPUTS、NODE_LABEL、outPortType、wouldCycle 及真实 LLM 包装声明；未覆盖的 flushBoards、flushAssets、审核等外部端口明确抛错。resolver 将 runtime/store 桩限定为真实 Agent 路径，避免误拦 sceneComposite/runtime 和 vectorRebuild/store。没有改恢复结果或原断言。

## B5：先查引用链，产品无需修改

两个原脚本本工作区修前即退出 0，**不声称复现或修好了历史 Incorrect function 的底层文件读取错误**。metafile 证明 CJS 测试打包仍提前遍历无关动态导入链：

- runtime → designDelivery（dynamic）→ poster/pipeline → poster/pdf（dynamic）→ pdf-lib。
- runtime → multiStepHuman（dynamic）→ quickElements / multiStepParts（dynamic）→ jszip（dynamic）。
- narrative Store 经 localExecutionScope → assetStore → boardStore → director → runner 扩散，到 PDF/ZIP 前仍有动态边界。

产品 Agent 到两重包没有全静态路径，按需加载已存在。测试保留真实 multiStepHuman、prepareAgentMultiTask、isAgentMultiStage 与 Store validator，只隔离本轮文本审核不会执行的 multiStepParts/quickElements，narrative Store 再隔离资产宿主。误调用任一端口即失败；没有外部化重包或 mock 审核通过。最初将 multiStepHuman 整体隔离时原提交断言立即失败，已据真实调用后移隔离边界；该中间退出 1 单独记录，未冒充修前结果。

| 构建图 | 修前 inputs | 修后 inputs | ZIP/PDF inputs |
| --- | ---: | ---: | --- |
| narrative Store | 912 | 185 | 170 → 0 |
| narrative runtime | 493 | 150 | 170 → 0 |
| default resume runtime | 493 | 150 | 170 → 0 |

引用路径、原始 metafile、可重跑诊断脚本及 fail-closed 检查在 [narrative-bundle/](narrative-bundle/)。原 123/58 个 assert 逐字按序不变。

## C6：AST 注入未登记输出

旧测试按过期函数签名替换，新增 policy?: CanvasRunnerPolicy 后替换无效。现用 getFunction(...).body.getStart(...) + 1 定位函数体开头，只在内存插入 upd(id, { futureOutput: 1 })。原 ['futureOutput'] 断言不变；找不到函数体由原 getFunction 明确失败。根端另测单参数、可选参数、默认对象参数三种签名及缺函数的拒绝路径。

## C7：长任务清单审计

先保存实际 AST inventory，再核对 **8 处调用标记、108 处 async 计数变化、42 个文件**，精确增减键、每项依据和源码 SHA 见 [coverage-audit.json](coverage-audit.json)。两个子任务分别复核公共执行链和存储链，未修改防漏断言。

- 新付费编辑、多阶段生成、视频放大、音频回调沿原 runCanvasTaskNode → gatedFlight → beginTask(nodeId,boardId)；提交前意图、冻结模型/来源、预算、signal 与迟到写保护仍在。
- generateAudio 移入内部 generate 回调；splitGridCells 迁至纯像素模块；inpaint/outpaint 复用请求构造后各少一个生成调用。减少项均核对真实迁移路径。
- 解码、SHA、尺寸、资源预检、字节构造是原任务子步骤，不重复登记生成。
- 冷热存储、画布历史、启动 loader、保存已有文件和自动适配视图各注明设施/短交互排除理由。存储自身无独立 AbortSignal，依靠原共同队列、固定画布 ID、保存序号和可恢复持久阶段；未称其为随时可取消的模型任务。

未发现应新增却绕过登记的模型/媒体长命令。原生 Store 故障、GUI 极端并发未实测；底层参考文件读取不能立即终止 I/O，后置提交/写回门仍拒绝迟到结果，不把该限界写成已完成全路径验收。

## C8 与断言变更理由

仅替换两条测试环境断言：narrow 原只许 2280–2299，planning entry 原只许 2260–2279，均改为 1–65535 的整数。两者继续优先接收 MOMO_QA_PORT，允许驱动分配本任务端口；不在代码写死 worker 区间或 Windows 保留区间。实际合法端口 2333/2334 全流程通过，根端另传 2332.5 均在监听前退出 1。

所有原业务、布局、截图、规划、准入、迟变拒绝、零真实调用、futureOutput 守卫断言都保留。其它原 assert 没有删除、改期望或放宽；新增提取完整性检查让宿主缺函数更早失败。

## 总体验证与剩余范围

- npx tsc --noEmit：退出 0。
- npm run build -- --configLoader runner --outDir work/build-cache/p19-intfix2/dist --manifest：退出 0。保留既有大 chunk 提醒。
- 修前同命令构建到 before-dist 退出 0；主包均为 index-C0a8mKMw.js，**1,939,136 → 1,939,136 bytes**。172 个 JS 分块的文件名/字节数/SHA 及 manifest 逐字节一致，见 [production-bundle-comparison.json](production-bundle-comparison.json)。
- node scripts/run-p13-integ.mjs --bundle-check：退出 0，550 项链接成功（其中 90 项有部分覆盖限制）、182 项无法静态还原、0 打包失败；含前置依赖共 732 个入口，实际耗时 3,770,529 ms。unsupported/partial 不记为完整已通过探针，详见 [bundle-check-results.json](bundle-check-results.json)。
- node scripts/run-p13-integ.mjs --family=agent --skip-build --no-cache：255 通过、63 失败，退出 1；已另行执行规定的 tsc/build。59 项直接缺历史夹具，1 项缺配置快照，1 项为缺夹具后 URL 错误包装，1 项开发 checkpoint 的主规范 SHA 锁不符，1 项驱动超时（虽最终打印43/43，也未计为通过）。完整基线对照与单独复验见 [family-results.json](family-results.json) 和 summary.json。

超时项 test-agent-initial-manual-video.mjs 单独执行退出 0、43/43，耗时 383.285 秒，仍超过驱动 300 秒门限；未提高时限，也没有改写原家族失败状态。它只用本地 FFmpeg 合成的小视频做技术检查，未连接 ComfyUI 服务。

本工作区尚未达到家族全绿，不能替代主仓带完整夹具的家族回归。没有修改预期失败/排除政策。Claude 需在主仓补齐历史夹具和脱敏目录快照后补跑 Agent 家族；超时项与 checkpoint 也按后续独立复验记录处理。真实 GPU、ComfyUI、OCR/Python、付费模型、原生 GUI 及整套回归按分工留给主仓或沙箱外，本轮未执行。

复跑环境：TEMP/TMP/TMPDIR、MOMO_QA_CACHE、npm_config_cache 均指向本工作区 work/build-cache/p19-intfix2 的对应子目录；MOMO_QA_EVIDENCE 指向本任务证据目录或同一任务缓存，MOMO_QA_PORT、MOMO_QA_PORT_START=2320、MOMO_QA_PORT_END=2339，MOMO_QA_BASELINE_REF=854c19b3。原始家族/打包日志和大型中间产物在该任务缓存，汇总保留实际路径与退出码。

自动审批拒绝清理 10 个本任务临时诊断脚本，原因 blocked by policy；已停止清理并保留 G 盘文件。apply_patch 创建 README 曾返回无策略理由的 Failed to write file；只读核实为工作区内普通目录、ACL 允许 Modify 后，以正常工作区文件写入完成本文，未改变任何权限或执行模式。
