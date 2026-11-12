# P19 goal：历史夹具恢复与显式续接验证

本专项恢复了 4 个因历史 `work/` 文件清理而无法执行的测试，并新增真正调用 `resumeAgentPersistentGoal` 的离线续接测试。没有退役测试，没有修改产品源码、Rust、依赖、UI 或回归策略；没有调用真实服务、真实模型或桌面程序，也没有 commit/push。

所有新夹具都在 `scripts/fixtures/`，顶层 `_fixture` 明确标成 `deterministic-minimal-fixture`、`historicalRunRestored: false`。它们是按当前测试实际需要重建的小型确定性数据，不是复原的历史运行、授权或生产配置；不含密钥、用户路径、图片数据或源码快照。JSON 共 4 个，具体字节数及 SHA-256 在 `results.json`。

## 历史依据

使用了 `git log --follow`，并逐项用 `git log -S ... -p -- <测试文件>` 检查原始背景。四个测试最早均出现在 `3292f9e8`，当时引用了未跟踪的历史工作目录：

| 测试 | 原夹具/对照依赖 | 原契约与当前代码位置 |
| --- | --- | --- |
| context-continuation | `work/context-continuation/original-overflow.json`，写死 60938 字 | 可逆 schema `$defs/$ref` 去重、正文/回执不变、Host 实际 grammar 保留原始 schema；`goalContext.ts:62`、`goalContext.ts:163`、`goalSupervisorHost.ts:199` |
| read-output-preflight | `work/read-output-preflight/original-run.json` | 错误 complete 输入在采用前拒绝、未知回执仅追加未派发证明；预算、accepted 原决定和停止锚点严格绑定；`goalPreflight.ts:21`、`:123`、`:138`、`:197` |
| goal-model-context | `work/model-context/{original-context.json,model-registry.json,original-goalSupervisorHost.ts}`，写死 62551 字 | 仅收紧规划元数据，保留已冻结模型、原价与能力；不改变选模、权限、transport 或 grammar；`goalModelContext.ts:10`、`models.ts:51`、`:95`、`goalSupervisorHost.ts:199` |
| task-disposition | `work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-stopped-v15.json` 与 `work/authorization.json` | 永久封存精确闭包但保留未知/计费/原稿；保留作品须从原 raw+审核严格重放；`taskDisposition.ts:26`、`:45`、`:73`、`:99` |

`test-agent-task-disposition.mjs` 还经过 `246b61ef` 清理、`948e1d76` 收录；本轮保留的是 948e1d76 基线实际存在的 42 个来源/闭包/证明检查，没有把已删除的历史原生宿主验收伪称为本轮覆盖。

## 四项恢复

1. `goal-context-continuation.json` 提供重复 schema、完整工具 text/data、原任务与正文。保留独立标准引用展开器，以及预留引用作用域、普通 enum/default/examples 不误处理、布尔/元组 schema、小 schema 不增肥、失败/未知/不等正文不压缩等原断言。最小输入 4278 字压到 2499 字；schema 1339→545、目录 1931→1137、工具结果 569→378。删除“该夹具就是原 60938 字真实请求”的断言，改为实际收缩、展开等价和源不变。Host 观测 schema 允许当前合法 factoring/分支合并；实际 callModel 仍独立对照原始 taskSchema 和工具目录所生成的完整 grammar。
2. `goal-read-output-preflight.json` 含一项已完成正文、accepted 规划预算请求、accepted 原决定、带额外 complete 的 unknown reader 与精确停止事件。保留全部 9 个场景；去除对历史停止事件 UUID 的硬编码，改绑定夹具自己的事件。纠正模型桩的 wait 按现协议显式给出 `requirementChange:false`，补充当前 scope 变化的拒绝检查；没有放宽产品输入 schema。
3. `goal-model-context.json` 含两个 chat、一个 image、一个 video 的固定小目录，以及明确的原价/能力/未知标记和旧未收紧模型视图。模型数 4→1，总输入 2490→1739 字。保留原 scope/freeze 权限、空偏好、错 role、历史模型、同 key 不同 role、原价能力和无副作用断言。不再读取缺失的 Host 源码快照，而是用完整旧 scope JSON 对照当前观测，并检查当前 Host 的原始 grammar、消息、system、signal、Ollama 参数、冻结模型和费用权限。
4. `agent-task-disposition.json` 含两份可从原始 raw 重新呈现、且有 accepted 审核请求/回包的文字作品；两条待封存冗余分支（其中一项 unknown）；任务定义 note；一个独立 peer run。实际调用 8 次 = 2 planning + 两份作品各 1 generation/1 review + 两项冗余各 1 attempt；原限额 10 经确定性授权样本允许到 12。原测试的 37 次、14 项、42 上限属于缺失历史数据，按新样本分别改成 8 次、2 项、12 上限。所有参数/原稿/unknown 污染、祖先组引用、自身/同画布/跨画布消费者、限定 run 引用、裸 task ID 命名空间、边/源文字变化拒绝与允许移动检查均保留，42 个检查通过。

首次恢复运行暴露了旧测试边界桩本身的两处过期：空模型目录不再满足当前冻结身份检查、goalSupervisor 桩遗漏当前纠错段导出。只补齐桩，第二次相关检查通过。

## 真正的显式 resume

`test-agent-goal-context-resume.mjs` 使用真实 `resumeAgentPersistentGoal`、Host 和 Supervisor；隔离 Store、模型和画布边界，DAG/工具函数一旦调用就报错。沿用一项固定已完成正文，初始状态是原 run 的 stopped/error，保存旧 stop 文本“总控上下文 61890 字超过…60000”，并在内存生成 72048 字的最新 invalid 回包。这里不声称合成上下文具有历史的 61890 字长度。

测试用 `git show 948e1d76:<文件>` 在内存加载同一提交的 goalContext、goalSupervisor、goalSupervisorHost、goalDeliveryProtocol；不在磁盘保存源码快照。基线真正 resume 后请求为 82397 字，仍停止，模型桩 0 次；当前实现请求为 11454 字、压缩 level 1，模型桩恰 1 次返回 wait，进入 `waiting_user`。规划调用 6→7（累计含原任务调用 7→8）、轮数 4→5，预算/费用/原任务/旧回执均不改，累计时间不回退，所有权入口两次都绑定同一个原 run。最新拒绝错误仍完整，超长被拒 JSON 的首尾及原长度可追溯，DAG/工具/网络/真实模型均为 0。

该测试首次搭建时，历史模块对照与当前 deliveryProtocol 的新增导出不兼容；补齐同提交的 deliveryProtocol 内存对照，并保留真实 runControl 后验证通过，没有修改生产模块。

## 执行证据与范围

- 基线四项：每项退出 1，均在读取上述缺失历史夹具时 ENOENT；详见 `baseline-results.json` 和各 `*.baseline.log`。
- 最后统一针对性复验：五项退出码均为 0；context 7/7、reader 9/9、model 9/9、disposition 42 checks、resume 1/1。`results.json` 保存命令、退出码、完整结果、关键源码前后 hash、脚本与夹具 hash；五项复验期间关键源码 hash 一致。
- 五项完整日志为各 `*.verified.log`；中间首次失败/修后日志也保留，未把跳过或限时算通过。
- 本专项所有 TEMP/TMP/TMPDIR 都设为当前项目 `work/build-cache/p19-goal/historical-fixtures`，证据写当前目录，使用 QA 端口 1927–1929，测试未监听真实服务。
- 源脚本与新 JSON 都检查为 CRLF；夹具解析、路径/凭据/内嵌图片字段检查通过。
- 主端仍负责 Agent family、bundle、tsc/build 与独立审查。本专项结论只覆盖这五项离线测试，不代表真实模型或原生完整验收。

清理状态：保存证据后尝试清理本专项 work/build-cache/p19-goal/historical-fixtures 临时生成/验证脚本目录，执行进程被自动策略拒绝（blocked by policy）。未改用其他命令或工具绕过，该目录仍保留；未清理其他缓存或夹具。
