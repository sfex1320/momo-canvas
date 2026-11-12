# 冷存储桥接依赖审查

审查范围：本工作区实际 `boardLedger.ts`、`boardStore.ts`、`store.ts`、App 初始化顺序，以及本轮 agent 家族日志。只读核对生产代码，没有重放模型、应用或用户数据操作。下表覆盖首轮家族完整诊断的 16 个新增失败；该轮有源码同时修改和 HMR 干扰，不代表修复后的最终回归结果。

轻量桥接改成注册接口的方向正确。`boardLedger.ts` 只依赖 Zustand，保存画布来源、运行结算回调和任务宿主接口；它不再反向导入真实任务 Store。`boardStore.ts` 在模块末尾登记读取画布的 provider 和懒加载 Store 的 loader；`store.ts` 在所有函数定义完毕后登记 load/inspect/archive/restore 回调，登记本身不执行加载或迁移。

实际生产初始化不会形成等待环：App 先完成模块求值，再在 effect 中调用画布 init；任务 load 等待画布 init，而画布 init 自身不调用 inspect/archive/restore。关闭操作先 await 自己的 init，inspect 再通过 loader 等待完整 Store 模块并 await load。`archive`/`restore` 的真实宿主内部也先 await load，画布打开列表先保存再进行任务迁移，因此原来的崩溃恢复依据没有缺口。没有 loader 或加载后仍未登记 host 时会明确报错，不返回空任务摘要；loader 拒绝后没有缓存已拒绝的 promise，可以重试。独立任务 Store 测试未装配画布 provider 时跳过自动迁移是原定隔离行为，生产 App 始终先导入画布模块。

| 首轮新增失败 | 证据和归类 | 处理边界 |
| --- | --- | --- |
| `test-agent-feed-codex-recovery.mjs`、`test-agent-feed-stop-during-continue.mjs` | 打包错误指向真实 `boardStore.ts` 的 `applyNodeChanges`/`applyEdgeChanges`/`addEdge`，以及真实 Zustand 的 React default；原 Feed 桩不应加载这些模块 | 生产依赖边界回归。移除轻量桥接到真实 Store 的依赖；不为孤立 Feed 桩补整套无关画布 API |
| `test-agent-comfy-mapped-store.mjs`、`test-agent-comfy-mapped-batch-store.mjs`、`test-agent-conversation-image-count.mjs` | 原配置隔离端口报“本测试禁止加载外部配置” | 同源依赖污染；先修依赖方向再补跑 |
| `test-agent-comfy-parameters.mjs` | 实际去读 `boards.json`，Node 中报 localStorage 不存在；随后 flat persist 桩把 run 数组当冷索引返回 | 同源依赖污染；不能降低冷索引校验来兼容错误介质 |
| `test-agent-image-request-persistence.mjs` | 原隔离端口报“不读取其他设置” | 同源依赖污染；先修依赖方向 |
| `test-agent-conversation-ui.mjs`、`test-agent-persistent-conversation-continue.mjs` | Feed 新增 `useAgentRunArchives` 订阅后，React default 桩缺 `useCallback`；后者其余 19 项实际通过 | 新增订阅契约需要精确桩适配。前者原本已有 expected-failure，新签名不能当成原预期失败。不得改原业务断言 |
| `test-agent-canvas-layout.mjs` | 模块求值时纯注册 `configureAgentLedgerBoards` 被严格宿主桩拒绝 | 新增纯注册端口桩适配；登记不代表实际运行迁移 |
| `test-agent-derived-sections.mjs` | 模块求值时纯注册 `registerAgentLedgerSettler` 被严格宿主桩拒绝 | 新增纯注册端口桩适配，见下文实际验证 |
| `test-agent-codex-receipts.mjs` | 从真实 Store 提取的 `changeAgentRuns` AST 引用了新增 `coldStorage`，提取宿主未声明，ReferenceError 在原断言之前发生 | AST 宿主需补同等真实边界；不能删去或跳过原凭证守卫断言 |
| `test-agent-p18-g2-ui.mjs` | 日志先出现 Store 与 boardStore 变更导致的 Vite page reload，随后等待 `.ag-run-results` 超时 | 当前证据受到测试中源码变化干扰。冻结源码补跑后才能判断是否有产品问题 |
| `test-agent-initial-manual-video.mjs`、`test-agent-group-reference-turn-guard.mjs`、`test-agent-ordered-image-text-group.mjs` | 分别打印 43/0、6/0、17/0 的用例结果，但驱动已记录超时；最后一项 exit124/357.7秒 | 不算通过。移除依赖污染后补跑并检查实际退出码；若仍保活，单独定位句柄，不提升时限或强行 process.exit |

## 第一项精确注册桩适配

按根端明确允许，仅修改 `scripts/test-agent-derived-sections.mjs` 的 `special` 桩字典：新增纯 `registerAgentLedgerSettler` no-op，显式将 `waitAgentLedgerIdle` 设为抛错。此测试只验证派生分区，不关闭画布；登记一个回调不能触发原先禁止的外部宿主调用，若误入实际收起等待仍立即失败。原全部断言、真实分区和工具信封代码未改，文件原 CRLF 保留。

实际运行 `node scripts/test-agent-derived-sections.mjs`：**139 项通过，0 项失败，退出码 0，网络请求 0**。证据由 `MOMO_QA_EVIDENCE` 写入本目录 `derived-sections-VXd688/`。原有 CJS 打包的 `import.meta` 警告仍保留，不影响此项退出。

## 三份独立热账本宿主的边界适配

移除轻量模块到真实 Store 的依赖后，原参数/图片用例还有其它原依赖带入真实 boardStore。新增 provider 登记会让原独立账本 load 去调用真实画布 init；这些测试只有热任务介质，原 `loadJSONChecked` 桩对文件名不区分并返回热数组，不能冒充画布或冷索引。此项是新增宿主接口需要准确隔离，不应通过修改产品保护守卫、宽容接受数组索引或改原持久化断言解决。

按根端追加的精确文件授权，只在 `test-agent-conversation-image-count.mjs` 的共享 `loadStore`、`test-agent-comfy-parameters.mjs` 和 `test-agent-image-request-persistence.mjs` 的 esbuild ports 中增加 `boardLedger` 明确替身：无画布清单的本用例返回 `readAgentLedgerBoards=undefined`，纯 configure/register 仅登记、不执行；统计是稳定空对象，真正 inspect/archive/restore/settle/wait 入口均显式抛错。旧热任务读写桩和所有业务断言保持不变，三文件各只有现有端口定义一行替换，原 CRLF 保留。新增联合冷存储专项始终使用真实 bridge，不使用这些独立宿主替身。

共享 `loadStore` 同时被两个 mapped Store 测试提取复用，因此一并定向运行。以下五个进程均实际正常退出，没有将超时后的 JSON 当成通过：

| 命令 | 通过/失败 | 退出码 |
| --- | ---: | ---: |
| `node scripts/test-agent-conversation-image-count.mjs` | 11/0 | 0 |
| `node scripts/test-agent-comfy-parameters.mjs` | 13/0 | 0 |
| `node scripts/test-agent-image-request-persistence.mjs` | 62/0 | 0 |
| `node scripts/test-agent-comfy-mapped-store.mjs` | 8/0 | 0 |
| `node scripts/test-agent-comfy-mapped-batch-store.mjs` | 5/0 | 0 |

五项没有发模型请求、读取 AppData 或连接原生应用。完整命令、实际时长、退出码、源文件 SHA 与用例 JSON/log 摘要见 `targeted-ports/`（共 245,928 字节）；所有生成模块和临时数据只在本工作区 `work/build-cache/p19-ledger/core/targeted-ports/`，没有拷入交付证据。

## 冷记录全局归属守卫与旧 Codex AST 宿主

独立完整 Store 测试新增 5 个具体反例：原 Codex recordId、原 thread/turn、原图片请求 ID 在 run 收起后仍不能被另一个合法热 run 重认领；同一 boardId/nodeId 归属不能重认领；普通 updater 不能直接重新插入冷 run 的同 ID。5 项在 claims 实现前均明确 RED，原 27 项继续通过；轻量归属清单接入后，完整 32 项与各项正向对照全部通过。没有依靠放宽原凭证或请求校验来迁移。

根端允许对 `scripts/test-agent-codex-receipts.mjs` 的旧 AST 宿主补充真实新守卫：从当轮 `store.ts` 精确提取实际导出 `assertAgentArchivedRunClaims` 函数，并绑定生产 `createAgentColdStorage` 实例，冷介质读写均显式抛错。这样实际执行同一生产守卫，而无需将真实 Store 和模型宿主整图导入此纯凭证测试。原全部断言不变，文件原 CRLF 保留，diff 仅两行宿主构建语句替换。实际运行原脚本 **7 项通过、0 项失败，退出码 0**。
