# P19 ctx：按需能力说明与放大目标

续做遗留改动，没有提交或推送。工作区为 `G:/Project/momo-wt/p19-ctx`，临时、构建及测试产物位于 `work/build-cache/p19-ctx`，QA 端口 2260–2279。没有调用外部编码服务、独立 Codex CLI、真实模型、GPU、ComfyUI 或 OCR/Python，没有读取 AppData、修改 Rust、启动或重启 MOMO。

接手时 `goalContext.ts` 的 38870 字节全部为 NUL；第一次类型检查首先报大量 TS1127。先从当前工作树 HEAD 恢复该文件的 37934 字节基线，再补入需求投影，保留其他遗留实现。其后复现并修复了 `goalReadCapability.ts` 缺少普通工具结果 `text` 的 TS2322。

## 要求与实现

| 要求 | 实现位置及检查 |
| --- | --- |
| 按目标展开能力 | `capabilityDemand.ts` 的关键词表及 `projectAgentCapabilityContext`；`runtime.ts` 规划消息、`goalContext.ts` 的 fit 初始入口接入。相关任务完整展开，其他任务保留 kind、用途、字段名及费用类别。混合收费操作保留全部类别。模块保持纯函数，不导入执行登记表。 |
| 确定性选择 | 原话、已登记要求的原文/标题及明确 kind/taskKind、已有任务、真实补答、成功读取说明的回执共同决定；不靠模型猜测，不由展示信息授予权限。 |
| 完整说明读取 | `goalReadCapability.ts`、`goalSupervisorHost.ts`：`goal.read_capability({kind})` 只返回本轮允许的原始任务 schema 或工具说明。结果含 `text` 与 `data`，走原工具意图、结果和下一轮视图。`goalSupervisor.ts`、`goalPreflight.ts`、`goalNegativeImage.ts`、`localExecutionScope.ts` 同步只读语义；未知写入及正文读取的专用核对不变。 |
| 完整严格校验 | 初次规划和 Host 输出 grammar 继续使用完整 `agentPlanJsonSchema` / `agentGoalDecisionJsonSchema`；`validateAgentPlan` 仍拒绝未知字段、非法参数和越权。未展开种类的校验错误附读取完整说明的提示。索引不是执行 schema。 |
| 明确放大规格 | `enhanceRequirement.ts` 从用户原话和登记要求识别 4K/8K/16K、长边像素、N 倍；`plan.ts` 在新规划资源校验时拒绝不足目标，保留原一次纠错。`goalSupervisorHost.ts` 在采用 append 决定前同样核对，`runtime.ts` 在落图前再次校验。 |
| 真实源尺寸 | `derivedPlanContext.ts` 复用 `imageDims`；非 data/blob 地址先走 `fetchBytes`，读取原字节、创建临时 URL 并释放。规划消息和总控视图提供 `sourceImageSizes`；不使用卡片宽高。上游计划的 width/height 不能代替真实像素来证明倍率达到用户目标。 |
| 追加与多源 | `derivedPlanResources.ts`、Host、Runtime 将已完成依赖任务 ID 映射到实际节点读取像素。第 N 张按冻结来源顺序解释，不由模型排列任务的顺序决定。 |
| 历史兼容 | 读取/恢复保持原 historical 模式；新目标要求不重判旧任务及 866 像素历史证明，不补造 4K 成果。新步骤继续严格检查。 |

关键词表可以直接在 `test-agent-ctx-capabilities.mjs` 测试。主要映射如下；中英文同义词见生产表，不另维护第二份选择逻辑。

| 关键词 | 展开种类或工具 |
| --- | --- |
| 放大、超分、4K/8K/16K | enhanceLocal |
| 矢量、SVG | vectorize |
| 裁剪、改尺寸、切图、抠图、扩图、局部重绘、蒙版 | imageEdit |
| 视频、短片 | videoGen、videoEnhance |
| 音频、朗读、音乐、旁白、音效 | audioGen |
| 配音、口型、音轨 | videoDub |
| 智能合成、打光、多角度 | sceneComposite、relight、multiAngle |
| 拆件、分镜、电商、角色卡、创意预设 | 对应 parts、storyboard、ecomImage、charCard、creativePreset；分镜也展开 director 工具 |
| Comfy、工作流模板 | comfy 与 comfy 工具 |
| 排版、布局、分区、整理画布 | canvas.arrange |
| 图库、素材库、复用 | assets 工具 |

## 真实记录、裁剪与字数

来源是只读的 `work/build-cache/p19-ctx/real-run3/run3-record.json`（335335 字节）和 `run3-board.json`（79970 字节），run 为 `agent_80Nbxygzxk1A1z`。SHA256、完整裁剪规则及记录内的原字数保存在入库夹具 `scripts/fixtures/p19-ctx-replay.json` 的 provenance 中。

夹具 143266 字节：保留全部 24 项冻结要求、两项真实任务/attempt/派生证明、调用和费用状态、原图无宽高字段的节点、连线，以及会影响请求体积的 33 项模型与 63 项模板目录。删除重复请求、完整 schema/工具大表、完整审核正文、SVG、图片和诊断数据；完整 schema 与目录从生产登记重建。本机绝对路径改为 `<local-assets>/<文件名>`，没有用户路径、凭据或内嵌媒体。默认测试只依赖该入库夹具，不读取 `work/` 或 Git 历史；显式完整记录模式也不访问记录里的素材路径。

下表计量的是生产 60000 硬门使用的 **JSON user 视图 JavaScript 字符数（UTF-16 code units）**。规划的独立严格输出 grammar 保持完整，不能把其传输开销算作已压缩。

| 请求 | 同字段完整能力对照 | 按需展开后（完整本机记录） | 门槛 |
| --- | ---: | ---: | ---: |
| 规划视图 | 59927 | 44761 | 45000 |
| 两项任务完成后的第 1 轮总控 | 62936，level 4 | 41542 | 45000 |
| 30 轮压力测试最大值 | 59400 | 52948 | 60000 |

历史记录实际保存的初次规划 user 是 **40408** 字，独立 grammar 是 **49797** 字；59395 字属于首次 decompose 总控请求。59927 是以同字段完整说明重建的规划对照，不冒称历史规划 user 原来就是该长度，也不宣称完整 wire 包小于 45000。

停止记录保存了 62934 字和前三大字段，没有保存那份超限 user 本体。完整记录离线重建为 62936，差 2 字；最大三项精确复现 taskSchema 19505、capabilityCatalog 12299、derivedTaskKinds 7253。没有填充文字凑数。脱敏夹具的对应总控重建差 1 字；精确指标见 `replay-fixture.json`、`replay-local.json`。

回放使用生产证据构建、压缩和 Supervisor，保持全部要求、原话、预算、真实 866 像素历史成果以及两份派生证明。30 轮逐次实际提交到离线模型端口，使用 32 任务、四次 8000 字读取与最多 450 条事件；只在压力副本提高轮数，不更改真实 run 的上限。849×849 的像素事实来自任务提供的信息；真实像素读取链另外用无宽高字段的 849×849 PNG 在浏览器中解码验证，没有访问原始 momoblob 素材。

可复现命令（先设置本任务 TEMP/TMP/TMPDIR、MOMO_QA_EVIDENCE 和 QA 端口）：

```powershell
node scripts/test-agent-ctx-replay.mjs
node scripts/test-agent-ctx-replay.mjs --record=work/build-cache/p19-ctx/real-run3/run3-record.json --board=work/build-cache/p19-ctx/real-run3/run3-board.json
```

## 验收记录

逐项命令、退出码、源码/测试 SHA 和汇总以 `summary.json` 及相关 JSON 为准。初次家族运行与定向复验分别保存，不能把初次非零退出码改写为成功。

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| 新增 ctx-capabilities / enhance-requirement / source-dimensions / read-tool / replay | 各 0 | 分别20、30、17、3、5组；真实像素解码、只读回执/恢复、完整校验、4K纠正、历史和30轮压力均覆盖 |
| 完整本机记录回放 | 0 | 5/5；规划44761、总控41542、30轮最大52948，网络调用0 |
| 最终关键10项，冷跑 | 0 | 10 passed / 0 failed；包含上述5项、history、derived-goalrun-enhance、derived-plan、goalrun-replay、planning-output-boundary |
| Agent家族首轮 | 1 | 233 passed / 84 failed；70项原有失败 + 10项测试绑定/契约问题 + 4项超时，全部原记录保留 |
| 19项定向首跑 → 4项修后复验 | 1 → 0 | 19项为11过/8失败（含4项超时）；4项功能相关失败随后4/4通过 |
| 四项超时直接复验，原300000ms门槛 | 各 0 | group-reference-turn-guard 205938ms、nested-static-keep 98454ms、ordered-image-text-group 223374ms、initial-manual-video 160956ms。最后一项在打包竞争下327572ms那次仍记未过，打包结束后复验才通过 |
| 合并逐项视图（不是第二次家族整跑） | 原家族仍1 | 247通过、70项既有失败，名称集合与已有70项完全相等；其中67项缺历史夹具，另3项见 remaining-failures.md |
| 要求列出的相关前缀 | 各项0 | goalrun 5、derived 23、paid 12、media 4、multi 11项，复用首轮未受影响结果及上述定向复验 |
| test-capability-meta.mjs | 0 | 55项；全局41能力、助手40、总控23，原目录及descriptor快照不变；Host多一个read/none说明工具 |
| 全入口 --bundle-check 首轮 | 1 | 546 passed / 2 failed / 181 unsupported / 88 partial；两处是动态尺寸读取边界和旧人工步骤宿主 |
| 点名受影响入口 --bundle-check 复验 | 0 | 15 passed / 0 failed / 3 unsupported / 4 partial；原两处全部通过，合并已支持入口548过/0失败；unsupported/partial不算行为通过 |
| npx --no-install tsc --noEmit | 0 | 最终产品源码，无类型错误 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-ctx/dist | 0 | 最终产品源码，Vite38.48秒；保留已有分块/静态动态引用提示 |
| git diff --check | 0 | 没有空白错误 |

首轮家族运行期间继续收紧了纯视图元数据，因此驱动的 productUnchanged=false；没有把它写成同一最终SHA的整套成功。最终关键10项与各新增异常的定向复验对应最终实现；没有第二次全家族冷跑。首次独立 initial-manual-video 因调用方未创建证据父目录而退出1，保留在direct-retests.json，补父目录后按原脚本复验，没有修改该脚本或断言。

## 既有测试调整的理由

- `test-agent-goal-catalog-scope.mjs`、`test-agent-goal-model-context.mjs`、`test-capability-meta.mjs`：预期目录增加唯一的新只读工具，检查其 read/none 元数据；原全局登记目录及 descriptor 哈希不变，原完整 schema、权限和费用断言保留。
- `test-agent-goal-context-continuation.mjs`：Host 提供完整观测源，压缩统一在 fit；在真实 Host 返回值上调用原可逆压缩函数后继续原 defs/ref、正文回执和完整 grammar 的逐项比较。
- `test-agent-goal-context-budget.mjs`：未使用的派生说明改验四项索引信息，另验目标相关说明与完整原目录相等；旧人工补足至 61890 字的夹具继续使用原 60000 硬门，真实 run3 的 45000 门独立严格检查。按需投影已足够时不再强制必须进入后续分级压缩。正文、原话、预算、证据还原/篡改拒绝及 60000/60001 边界没有放宽。
- `test-agent-derived-grid-context.mjs`：生产 AST 宿主补入 capabilityReader、其真实输入 schema 和 sourceImageSizes；原 183 项检查、逐像素、所有证据与归档篡改拒绝保留。
- `test-agent-goalrun-replay.mjs`、`test-agent-planning-output-boundary.mjs`、`test-agent-planning-model-context.mjs`、`qa/agent-test-support.mjs`：抽取函数的宿主补入新增纯函数、规划声明和尺寸视图，继续执行生产校验；没有换成恒通过桩。旧 Node Image 元数据桩的来源改为受控 data URI，避免新增字节读取规则将虚构文件名误作网络地址，零网络断言不变；真实字节与解码另由 ctx-source-dimensions 覆盖。
- `test-agent-derived-manual-media.mjs`、`test-agent-goal-decision-abandon.mjs`：补齐新增动态尺寸读取的隔离边界，意外调用仍抛错；人工编辑、取消和未知结果的断言不变。后者缺原历史夹具，行为检查仍列为未通过，仅静态打包复验。
- 没有修改 `p18-integ-outside.json`、`p13-integ-policy.mjs`，没有新增预期失败或调高超时门槛。

## 界面与剩余验证

界面控件和布局无变化：这次是请求视图和运行前校验，继续沿用创作助手入口、结果尺寸及任务卡“详细记录 → 最近未通过原因”。新错误明确说明用户要求的尺寸和改正方法；读取说明失败也通过原有状态反馈。使用说明已同步至 `docs/使用说明/MOMO创作助手-能力清单.md`。没有新增需操作的界面，因此不新增三主题或窄窗截图；已有 goalrun UI 回归在 Agent 家族中退出 0。

没有真实会员规划、本地 GPU 放大、真实矢量、原生桌面完整交付或最后 complete 验收；没有读取原图 momoblob 对应的用户文件。Claude 在主仓/沙箱外需要：

1. 补齐已登记的历史只读夹具并复验既有失败，按中央流程跑整套回归；本 worker 只跑 Agent 家族及相关检查，没有运行整套业务回归。
2. 新建画布，放入一张无宽高字段的 849×849 线稿，输入“免费本地放大到4K，只用本地放大，不要付费；同一张原图转智能矢量；完成后用真实排版工具整理为原图、放大、矢量三个分区”。核对规划与总控看见849×849、使用 `target:'4k'` 或足够倍率、产物3840×3840、SVG质量、三分区真实排版及最终 complete。
3. 核对没有付费重绘、模型或服务商切换；查看旧866像素记录仍可加载、不会被重写成4K。取消和未知提交继续保留原保护。

构建与临时产物清理情况见 `cleanup.json`；只读真实记录和既有夹具保留。

清理未执行：已核对5个绝对目录均在本任务G盘缓存内、零链接点；自动审批在CreateProcess前以 blocked by policy 拒绝删除，未提供更具体原因。未换命令或工具绕过，释放0，保留27020132字节（25.8 MiB）；node_modules条目数前后相同。只读真实记录和全部夹具保留。
