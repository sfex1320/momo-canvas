# P19 derived：登记表与本地编辑

> 前文保留上一轮 p19-derived 验收记录；本轮 derivedint 的工作区、对比基线和最终结果见文末「并入主线后的对接」。

工作区 `G:/Project/momo-wt/p19-derived`，比较基线 `948e1d76`。本任务没有提交或推送，没有修改 Rust、本机 MCP processing、AGENTS、回归策略或预期失败登记。所有构建、测试与编译副本在本工作区 G 盘；只使用 1980–1999 端口。未启动、重启或连接 MOMO 原生应用，未运行真实 SAM/Python、ComfyUI、OCR、GPU、网络或付费模型。

## 交付内容

- `src/core/agentRuntime/derivedCapabilities/`：显式登记 `enhanceLocal`、`vectorize`、`imageEdit`、`videoEnhance`。描述包含字段/schema、来源、参数/环境校验、费用、执行端口、交付检查、用途、产物类型和分区提示。旧入口保留，重型处理不进入纯登记模块。新任务描述及登记一行即可接入这些公共入口；具体原生处理仍由原 runner 端口注入。
- `derivedTask/derivedQuality/derivedPlanContext/plan`、`canvasTask/derivedRunner`、`capabilityCoverage` 从描述取规则。Codex 严格输出适配器原本就是通用 Schema 遍历器，不需要再添加任务种类分支；新 schema 经其真实转换/还原链路验证。`semanticCanvasSections.ts` 仅增加一处登记表产物类别钩子及其 import；没有重写分区算法。
- `imageEdit` 接入 crop、resize、gridSplit、cutout、hybrid；`videoEnhance` 复用 SeedVR2 视频流程。裁剪/切片逐像素核对，resize 遵守每边 16–8192 像素安全上限。手动编辑与 Agent 共用 `gridSplitPixels.ts` 的 `splitGridCells` 核心，原 `nodeEdit` 导出保持兼容。
- 新建结果节点并连接来源；保留源节点和文件。新结果显示 Agent 做了什么、进度与待检查状态；三主题和 360px 窗口截图在 `ui/`。实际图片裁剪/切片使用浏览器像素，抠图外部边界及视频原生边界使用离线桩。
- 抠图只通过冻结的对话模型定位目标，费用/套餐沿 chat；SAM 不可用先 blocked，执行加载失败不改方法。Alpha 非空、前景占比 0.5%–99.5%、目标框 IoU≥50%，每个目标均须有 SAM 结果。
- 视频规划和执行前检查本机队列、模型、GPU/内存；交付检查完整帧数、请求尺寸及原音轨。音轨比较完整解码后的 PCM 精确 SHA-256；相同声道/时长但替换音乐仍拒绝。解码不可用、多音轨无法证明、重编码导致样本不同均保留为 needs_review。
- hybrid 只接受用户原话中明确的“分区放大”片段，不能引用模型自造句子或否定句授权；退回本地如实显示，不能自动作为分区结果交付。异步读取尺寸/模块期间更改 engine、倍率、目标、来源、连线或画布，会在原生处理前停止，未进入付费方法。
- 多产物按 `derivedAssetIds`/路径绑定，避免图库前插倒转切片顺序；unknown 恢复按各文件匹配或补登记，视频保持 video，36 片恢复保序且失败重试不重复登记。新能力的内容检查前后核对输入/输出 SHA，换成同尺寸坏文件也不能采用。
- 6×6 切图曾把总控请求推至 257,317 字。先合并展示中重复的通过规则，候选共有字段现统一由主线 `fitAgentGoalContext` 第4级的 `_momoCandidateView` 可逆去重；完整持久检查及每个文件 ID/指纹仍在，失败说明不合并。展开结果与原事实包逐值相同，门槛仍为 60,000 字。最终实测值见 `grid-context-final/`，使用真实 Host 观测、23 项工具目录和离线固定模型目录，完整走到 complete。
- 使用说明：`docs/使用说明/MOMO创作助手-能力清单.md`。完整文件清单、各命令及退出码见本目录 `summary.json` 和 `changed-files.json`。

## 最终验收结果

- 旧/新派生、P18 G2 与能力覆盖测试均退出 0，元数据测试退出 0；旧描述/schema 快照逐字节相等。
- Agent 家族全速冷跑：185 通过、8 预期失败、74 失败，退出 1；基线为 172/8/74。13 个新增测试全通过，74 个失败名称及首条实际错误与基线相同（JSON 报告比较失败成员的错误，不比较随源码变化的 SHA 字段）。
- 最终全量 bundle-check：492 passed、1 failed、182 unsupported、79 partial，退出 1。唯一失败是 test-edit-resolution-compose 的旧隔离桩；修复后该测试实际执行退出 0，同一项 bundle-check 复验 1 passed/0 failed，退出 0，已检查范围没有剩余打包错误。未再次冷跑全量，unsupported/partial 不算通过；这项只做打包探测，没有执行整套回归。此前全量探测曾为 489 passed/0 failed，后续新文件与抽取的切图核心均纳入本次探测。
- 最终 npx tsc --noEmit 退出 0；npm run build -- --configLoader runner --outDir work/build-cache/p19-derived/dist 退出 0；git diff --check 退出 0。构建仅有现存的大块和静态/动态导入提示。
- 36 张真实切片保留 183 项持久检查；含真实 Host 的 23 项工具目录与离线模型目录，最终请求 44,038 字，低于原 60,000 字上限，完整 complete 退出 0。早期 257,317 字是空工具目录下的旧投影；只合并通过规则后带 22 项工具目录仍为 66,444 字，因此继续做可逆公共字段去重，没有加大上限或裁断要求。
- 三主题及 360px 窗口截图均已核验。真实环境补验和整套回归仍未执行。

## 旧能力兼容与目录哈希

迁移前保存 `legacy-descriptors.json`（可入库的测试输入为 `scripts/fixtures/agent-derived-legacy-descriptors.json`，两份逐字节相同），涵盖旧两项完整字段、给总控的说明及计划 Schema。`test-agent-derived-registry.mjs` 直接比较 `JSON.stringify(actual)`，要求序列化逐字节相等。原有 `test-agent-derived-{availability,plan,runner,evidence,output-host,output-signature,sections}.mjs` 的断言没有改动。

派生目录新增 `imageEdit`、`videoEnhance` 及图片操作说明；`dependency` 说明扩为图片/视频来源。原 `enhanceLocal`、`vectorize` 两项描述不变。`test-capability-meta.mjs` 检查的实际 capability 目录仍是原有的 create/workflow 能力，因此 descriptor hash 没变：`06b946b55813ac4f258af09799fae09ca5c498fe3406230edf7ac68ea301c2d7`，没有改哈希夹具。目录证据在 `meta/`。

## 测试与已知失败

最终命令结果由 `summary.json` 汇总。Agent 家族初始冷跑：172 通过、8 预期失败、74 失败，退出 1；这 74 项保留为真实失败，没有移动到预期失败。`baseline/summary.json`、`baseline/failure-categories.json` 保留名称和原日志路径。已确认多数直接缺历史工作记录；另有原生目录快照缺失、原项目标记检查，以及已有 URL 类型错误。完整比较在 `agent-family-comparison.json`，不得仅按总数判断回归。

新增测试覆盖 schema/非法参数、执行成功/不可用/输出不合格、确定性门以及完整“计划→建节点和来源线→严格执行→实际像素/文件→证据→调度/交付”链路：

| 测试 | 核心覆盖 |
|---|---|
| test-agent-derived-registry | 全登记项完整性，旧两项快照逐字节一致 |
| test-agent-derived-geometry | 81 项，真实浏览器裁剪/改尺寸/切图及像素/尺寸门 |
| test-agent-derived-local-chain | 117 项，几何三操作完整链路、错序红例及坏输出/缺来源 |
| test-agent-derived-cutout / hybrid | 参数、环境、Alpha/目标框、原文授权与回退 |
| test-agent-derived-video | 44 项，原工作流/环境、帧数、完整音轨样本证明 |
| test-agent-derived-local-chain-video | 72 项，视频完整链路、错误尺寸/帧数/音轨与 S3 |
| test-agent-derived-local-chain-cutout-hybrid | 176 项，抠图/分区完整链路、缺环境、坏 Alpha、回退与偷偷改方法 |
| test-agent-derived-models | 8 项，真实模型角色检查、冻结、预算、未知价、套餐与未提交/已提交计数 |
| test-agent-derived-recovery | 163 项，video 与 6/36 片缺库/部分缺库/别名/失败重试恢复 |
| test-agent-derived-write-guards | 22 项，异步期间改方法/倍率/目标/来源及检查期间同尺寸换字节 |
| test-agent-derived-grid-context | 37 个真实 PNG、完整 Host 目录、可逆压缩/篡改与旧投影兼容 |
| test-agent-derived-ui | 真实结果节点、三主题和窄窗口、无外部请求 |

单独的资产逆序红例退出 1，修后退出 0；模型角色旧表达式只在测试编译副本注入时退出 1，修后 8/8 退出 0；写入守卫的修前源码快照也实际触发到原生/坏文件端口，均没有真实付费请求。证据记录在各子目录，不把预期红例当成未修复产品失败。

## 对已有测试的改动理由

只修改以下隔离测试的依赖边界，没有降低产品断言：

- `scripts/qa/agent-test-support.mjs`、`test-agent-planning-output-boundary.mjs`：AST 提取函数新增登记表纯 helper 后，测试环境导入真实 helper，未改判断逻辑。
- `test-agent-comfy-availability-guard`、`test-agent-goal-{board-criteria,complete-race,layout-coverage,layout-source-scope,lifecycle-host,media-evidence,review-facts,review-scope}`、`test-negative-image-reconcile`：给新增视频 S3 的未使用边界提供明确拒绝的桩，避免图片/文本测试被拖入原生视频模块；实际视频 S3 由新增视频链路独立覆盖。少量文件边界补了原生产已有的 `assetUrl` 导出。
- `test-agent-goal-append-scope.mjs`：旧 basename=index 的桩误接了新增登记目录的 index；限定原 capability 的匹配范围，不改断言。
- `test-edit-resolution-compose.mjs`：切图核心抽为独立模块后，为该不执行切图的合成测试补上 fail-closed 模块桩，保留全部合成断言。
- **唯一改动既有断言期望项的是 `test-agent-goal-w16f.mjs` 的三处禁止媒体种类清单**：补上 `imageEdit`/`videoEnhance`，继续要求禁止图片/视频的原要求拒绝所有对应新任务，约束更完整。没有改阈值或跳过失败案例。

## 证据与测试夹具的入库边界

仓库现有 `.gitignore` 默认忽略 QA 下的 JSON、截图和源码快照。本轮没有改忽略规则或索引。为避免新增测试重现历史缺夹具问题，两项新测试的必需输入已放到 `scripts/fixtures/`：旧描述 JSON 和 `p19-derived-guards/` 下两份小型修前函数快照，常规收录即可携带。迁移后逐字节核对一致，registry 和 write-guards 实际复验均退出 0，两项打包复验均通过。最后这次变动只调整测试读取位置，生产代码没有变化，没有再次重跑整个家族。

QA 汇总和截图仍在本目录（约 1.4MB）。`changed-files.json` 同时列出 Git 可见改动和本机证据；Claude 如需保存这些被忽略的证据，按原仓库的显式强制收录流程处理。本文未声称这些文件已加入索引。

## Claude 在主仓/沙箱外补跑

本轮没有新增预期失败/排除登记，禁止修改 `p18-integ-outside.json` 和 `p13-integ-policy.mjs`。两份真实补验脚本以 `p19-` 命名，不在自动 `test-*.mjs` 发现中；默认显式关门，不会被离线家族误执行。若将来接入统一驱动，需由 Claude 先逐项登记其 python/comfy/gpu 环境，不能作为默认离线测试。

1. 在主仓补齐历史只读夹具后，重跑 `--family=agent --no-cache`，核对本工作区保留的 74 个基线失败。不要制造替代真实历史记录。按本轮中央流程安排整套回归，本 worker 没有运行整套。
2. 已有 SAM/Python 与权重下，用 `scripts/p19-derived-cutout-real.mjs` 单次核对真实目标与 Alpha：设置 `MOMO_QA_RUN_SAM=1`、`MOMO_QA_SAM_PYTHON`、`MOMO_QA_SAM_MODELS`、`MOMO_QA_SAM_SOURCE`（当前工作区内图片）和 `MOMO_QA_SAM_REGION_JSON`（人工核对的 box/positivePoints/negativePoints），`MOMO_QA_EVIDENCE` 指到本轮 G 盘证据目录，然后 `node scripts/p19-derived-cutout-real.mjs`。不安装环境、不运行识图模型、不自动重试。还需在桌面核对真实聊天定位→SAM 的整条链路和费用记录；这一步涉及聊天调用，按当次授权执行。
3. 已启动的本机 ComfyUI、SeedVR2、ffprobe/ffmpeg 下，设置 `MOMO_QA_ALLOW_REAL_SEEDVR_VIDEO=1`，运行 `node scripts/p19-derived-video-real.mjs http://127.0.0.1:8188 <当前工作区视频> --resolution 720 --batch 5 --ffprobe <路径> --ffmpeg <路径> --out work/build-cache/p19-derived/video-real`。同脚本逐帧/逐样本严格核验，不修改 ComfyUI、不自动重试；AAC 重编码改变样本时应如实 needs_review。
4. 桌面手感、真实 GPU 的 hybrid 原质量门及退回原因、原生结果入库与导出需人工补验。三主题截图是隔离的真实节点组件，并非已启动原生 MOMO 的截图。

`TEMP/TMP/TMPDIR`、npm 缓存、输出目录均须显式指向对应 G 盘目录；QA 只用分配的端口。上述真实补验在本轮均记为**未执行**。

## 并入主线后的对接

本轮任务名 `derivedint`，工作区 `G:/Project/momo-wt/p19-derived2`，本轮差异比较对象为用户指定的 `3d9cca999a0a990e6b4934feb438b380e91a8041` tree，不能用旧的 `948e1d76` 评估本轮改动。QA使用2040–2059，构建、缓存及测试临时文件均在 `work/build-cache/p19-derivedint`。没有提交或推送。

### 对接与断言理由

- 逐项核对生产链路，`goalContext.ts` 的展开函数先处理主线 `_momoCandidateView.{candidateDefaults,factDefaults}`，再处理证据行默认值和正文定位。提交前来源检查、complete解析、归档读取均调用它。`goalDeliveryProtocol.ts`、`goalLifecycleHost.ts`、`goalDeliveryEvidence.ts`、`goalSupervisor.ts` 的当前版本没有旧的候选默认值展开副本或第二套SYSTEM说明，本轮保留其主线实现。
- `semanticCanvasSections.ts` 三方合并核对无误：保留layout的过程节点处理、旧分区外壳忽略、来源及位置/数据校验，以及登记表的派生产物类别钩子；本轮没有再改该文件。
- `test-agent-derived-grid-context.mjs` 改验真实Host观测经 `fitAgentGoalContext` 的主线候选压缩，原36份文件、183项持久检查、23项工具目录及3个离线模型均保留。压缩前后、实际发出的请求、归档读取的完整证据逐值相同；原共享字段篡改、格式拒绝和失败说明保留断言全部保留，新增归档及最终交付的篡改拒绝检查，共11项元数据拒绝检查。单份旧enhanceLocal/vectorize投影及完整持久检查不变，没有提高60000字上限。
- 新基线32篇长文的真实Host用例在第二次请求达到60833字而停止，原因是新增派生说明未被原满32项投影吸收。`goalContext.ts` 只在原第4级满额分支收起未在已有步骤中出现的未来派生说明，使用原 `record` 记明省略；已有派生种类及dependency保留，未满32项时仍保留全部说明。原要求、正文、证据、当前8000字读取和交付门不变。`test-agent-goal-context-budget.mjs` 增加满额/已有派生/未满额的边界断言，并保存失败用例自己的超限明细；全部原断言保留。修前实跑出现预期红例，修后9/9通过，三次真实Host请求为54538、59124、52586字，完成8000+1000字读取、complete及归档。
- 三项派生浏览器测试不再断言上轮1980–1999专用端口，使用驱动分配的合法非系统保留端口，缺省2040；Chrome显式允许该次QA端口，处理2049被浏览器判为不安全端口的环境问题。像素、尺寸、图像顺序、三主题、360px及外部请求断言均保留。
- `test-capability-meta.mjs` 只允许新Host导入时登记ledger收起回调，实际执行边界仍拒绝调用；55项断言及原目录哈希通过。`test-agent-p19-layout.mjs` 为新BoardStore顶层登记补 `configureAgentLedgerBoards` 空桩，真实事务、撤销重做、来源与20项排版断言全部保留并通过。
- 界面无变化：本轮是观测压缩和隔离测试对接，沿用已有结果、进度和停止提示。使用说明补充达到步骤上限后仍能读取、检查及交付已有成果。

### 验收记录

最终命令、退出码、逐项结果和本轮变更列表保存在 [derivedint汇总](../derivedint/summary.json)。36片最后固定路径复核请求36433字，完整展开/篡改拒绝/协议complete/归档核验通过；该用例使用生产PNG检查和真实Host观测，生产Host的S3接线由其余链路测试覆盖，不能等同真实模型或原生桌面验收。

本工作区只带入前轮README，没有带入前轮74个失败名称的JSON清单或日志；本轮不制造历史夹具，也不声称已经逐名比对缺失的清单。家族原始命令和失败项复核结果分别保留，不将超时、末尾PASS文字或打包partial/unsupported当作通过。主仓仍需补齐历史夹具及旧清单后逐名核对，并按主流程补跑完整回归。真实SAM/Python、ComfyUI、OCR/GPU、网络/收费模型和原生MOMO操作均未执行。

本轮最终检查：指定28个脚本（含上一轮13个新增）全部退出0；35项点名复核另加tsc/build共37 passed / 0 failed，原12项超时全部按原时限复跑退出0。三项派生浏览器、P18-G2界面及P19设计界面各自复跑退出0；几何用例在2049端口实际通过81项，完整本地链路117项，三主题与360px截图通过。最终npx tsc --noEmit、显式npm构建、全量bundle-check均退出0；bundle为506 passed / 0 failed / 181 unsupported / 81 partial。

Agent家族原命令190 passed / 86 failed，退出1，原记录未覆盖。修复及逐项复验后的合并视图为206 passed / 70 failed；这不是第二次家族冷跑。70项为67项缺历史夹具，另3项是dev-checkpoint的原项目标记、reused-asset-delivery的脱敏配置快照、video-duration-update的既有URL类型错误。现有证据下无未解决的新增对接失败；因旧74项名称清单未带入，不能冒称完成严格逐名比较。[完整名单及12项预期失败已通过的登记建议](../derivedint/agent-family.md) 已额外写入可携带Markdown，没有修改登记文件。

格式核验：对本轮3d9cca差异运行git diff --check退出0。直接对HEAD检查整体工作树退出2，只有继承的derivedCapabilities/legacy.ts与gridSplitPixels.ts文件末尾空行；两文件与3d9cca完全相同，本轮未改。

清理未执行：已核实本轮缓存落点在当前工作区内、链接点为0且源码无引用，证据已保存；随后exec_command在CreateProcess前被自动执行策略以blocked by policy拒绝，未运行删除，也未换命令、工具或权限模式绕过。work/build-cache/p19-derivedint保留706925683字节（674.2MiB），释放0字节，node_modules前后均27项。
