# P19 keyorder

基线：`854c19b3`（snap9）。仅调整 Codex 结构化输出传输。界面无变化：这是内部编码兼容修复，没有新增入口或用户配置。没有真实模型请求、Rust 改动、依赖安装、提交或推送。

## 修改与方案

- `src/core/services/codexOutputSchema.ts`：新增独立的 `codexKeyOrderSchemaAdapter`。现有 `codexStrictSchemaAdapter` 的代码与基线一致（忽略 CRLF/LF），其 restore 语义不变。
- `src/core/services/llm.ts`：Codex 分支在严格形状适配后加保序层；原本严格兼容的 schema 同样处理。收到 JSON 后先解名，再走原 restore，最终回调交回原字段名。
- `scripts/test-codex-key-order.mjs`：新增禁网测试，使用真实规划、未来任务和总控决定 schema，以及原规划校验。
- 本目录：README、汇总 JSON、红绿测试证据、逐项退出码与日志。

选全量属性保序，避免只保护 kind/action 而让其它对象继续按字母顺序提前生成参数。每个对象按声明位置加固定宽度的 36 进制序号，示例 `__momo_0_id`、`__momo_1_goal`、`__momo_2_kind`，required 同步改名。代价是模型看到更长的字段名；保留原名后缀帮助识别。前缀会避让整份 schema 的真实属性和 const/enum 数据键，映射确定且可逆。

映射只处理 properties、items、anyOf、$defs 和 definitions 中的 schema；定义名不改，$ref 继续保持原拒绝策略。anyOf 按当前位置合并精确键映射，先解名再由原 restore 选分支。自由对象变成 JSON 字符串后，字符串内部完全不改；随后由原 restore 解析。未知键原样留下，同名原键或联合分支键发生冲突时保留非法传输键，交原校验拒绝，不能覆盖或丢弃。

复合 const/enum 字面量及其内部约束保留原键，避免 properties 改名后与固定字面量矛盾；这是全量保序的明确例外，值仍受原有有限字面量约束。字面量里的键也参与前缀避让，已补联合分支误认的回归测试。const/enum/default 的正文不会被当成 schema 遍历转换。

Ollama 和其他协议不改。Ollama 是否也会在服务端重排，本轮没有真实验证，不能从 Codex 的现象推断。对于 Codex，本轮只模拟已提供的字母排序现象，没有验证 CLI 内部的具体排序实现。

## 前后结果与断言

旧链路的任务属性按字母排序后是 `agent,data,dependsOn,goal,id,inputs,kind,priority,skills`。新增测试的基线 RED 退出 1，直接复现声明顺序被打乱。修复后按传输键字母排序再还原，可得到 `id,goal,kind,dependsOn,inputs,agent,skills,priority,data`；kind 先于 data，action 在决定中最先生成。

最终新增测试 19/19 通过，覆盖 116 个判别位置（规划 37、未来任务 37、决定及其任务 42）；网络调用 0。enhanceLocal/imageEdit/prompt 各自经过规划和 append 往返，逐字段等于原值，并通过原规划校验。还覆盖嵌套对象、数组、定义、自由参数字符串、optional null、不同分支字段位置、40 属性序号、前缀冲突、未知键/重名、快照独立、false/0/空串/null、原本严格兼容的路径、非 JSON 和 Ollama 不变。

复合字面量冲突先复现 RED（退出 1，合法 `__momo_0_zeta` 被误解为 `zeta`），再修正前缀避让，最终 GREEN 退出 0。未修改、放宽任何已有测试断言；新增断言只验证顺序、逐字段还原、原校验以及非法字段保留。

## 验收命令

TEMP/TMP/TMPDIR 均在本工作区 `work/build-cache/p19-keyorder`，回归使用其子目录。QA 端口 2360–2379；驱动同时显式设置 MOMO_QA_PORT_START/MOMO_QA_PORT_END、MOMO_QA_PORT 与 QA_PORT，缓存、证据和 npm 缓存均在 G 盘本工作区。不跑整套业务回归；全量 bundle-check 只打包，不执行业务测试。

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/test-codex-key-order.mjs` | 0 | 19/19，116 个判别位置 |
| `node scripts/run-p13-integ.mjs --family=agent --no-cache <文件清单>` | 1 | 19/31 项通过；12 项缺历史夹具失败 |
| `npx --no-install tsc --noEmit` | 0 | 最终源码通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-keyorder/dist` | 0 | 最终源码通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 551 通过、0 失败、182 不支持静态预检、90 部分覆盖；详情见 [bundle-summary.json](bundle-summary.json) |
| `git diff --check` | 0 | 无空白错误 |

回归全速、12 路，未用结果缓存；驱动同时自测 tsc/build 退出 0，因此原始报告的 passed=21 含这两项。以下只列 31 个业务脚本。驱动确认源码未被测试修改，旧证据变动 0。[汇总](summary.json)、[文件清单](regression-tests.json)、[原始回归报告](regression/summary.json)、[关键日志](logs/) 可核对。

| 脚本 | 退出码 | 结果 |
| --- | --- | --- |
| `test-agent-derived-local-chain-cutout-hybrid.mjs` | 0 | 通过 |
| `test-agent-derived-local-chain-video.mjs` | 0 | 通过 |
| `test-agent-derived-local-chain.mjs` | 0 | 通过 |
| `test-agent-goal-answer-scope.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-board-criteria.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-catalog-scope.mjs` | 0 | 通过 |
| `test-agent-goal-complete-race.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-context-budget.mjs` | 0 | 通过 |
| `test-agent-goal-context-continuation.mjs` | 0 | 通过 |
| `test-agent-goal-context-size.mjs` | 0 | 通过 |
| `test-agent-goal-decision-abandon.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-decision-schema.mjs` | 0 | 通过 |
| `test-agent-goal-evidence-facts.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-known-stop-resume.mjs` | 0 | 通过 |
| `test-agent-goal-local-model-scope.mjs` | 0 | 通过 |
| `test-agent-goal-media-evidence.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-model-context.mjs` | 0 | 通过 |
| `test-agent-goal-process-facts.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-quality-upstream.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-read-receipt.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-review-facts.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-rework-eligibility.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-text-row-role.mjs` | 1 | 缺历史夹具，业务断言未完成 |
| `test-agent-goal-w16f.mjs` | 0 | 通过 |
| `test-agent-goalrun-strict-schema.mjs` | 0 | 通过 |
| `test-agent-image-edit-rework.mjs` | 0 | 通过 |
| `test-agent-paid-edits-chain.mjs` | 0 | 通过 |
| `test-agent-paid-enhance-chain.mjs` | 0 | 通过 |
| `test-agent-paid-lighting-chain.mjs` | 0 | 通过 |
| `test-agent-planning-model-context.mjs` | 0 | 通过 |
| `test-agent-planning-output-boundary.mjs` | 0 | 通过 |

## 未完成的验证与交接

以下均为实际运行失败，不能视为通过或预期失败。缺失发生在历史夹具读取处；现有 `work/build-cache/agent-native-fixtures/` 只有 `agent-runtime.json`、`comfy-templates.json` 当前副本，不能替代这些被测试按固定来源/哈希使用的历史样本。本轮没有读工作区外项目或 AppData，也没有伪造、替换历史夹具。需 Claude 在主仓或补齐同名只读夹具后补跑：

| 脚本 | 缺少的工作区相对路径 |
| --- | --- |
| `test-agent-goal-answer-scope.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-board-criteria.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-complete-race.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-decision-abandon.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-evidence-facts.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-media-evidence.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-process-facts.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-quality-upstream.mjs` | `work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run4-unverified.json` |
| `test-agent-goal-read-receipt.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-review-facts.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-rework-eligibility.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |
| `test-agent-goal-text-row-role.mjs` | `' + resolve(path), { cause: error }), { code: error.code, path: error.path, errno: error.errno, syscall: error.syscall });` |

合并时需 intfix2 同步其两个 Codex 测试宿主的传输契约：严格兼容 schema 也会加前缀，不能再断言原名透传或始终用无前缀 wire 生成样例。本任务未改这些文件，也未改 planreq 的规划校验、Rust、AGENTS.md、p18-integ-outside.json 或 p13-integ-policy.mjs。无需为本次缺夹具新增预期失败/排除登记，应补齐样本后运行原断言。

Claude 仍需按原计划在调试实例用会员通道补测：zeta/mango/alpha 的真实生成顺序、免费本地放大到4K的初次规划和 append 均选择 enhanceLocal；本轮未做真实请求，不把离线模拟记为真实通道已通过。界面无变化，不适用截图验收。

## 证据体积与清理限制

全量静态预检本轮实际耗时 3749.092 秒；以上静态通过不代表执行了这些业务测试。清理命令在启动前被自动执行策略拒绝，工具只给出 `blocked by policy`，未提供更具体原因。未换命令、工具或权限模式绕过，删除量为 0。四个编译目录仍保留，共 55,474,249 字节；项目 node_modules 仍为 27 个顶层条目。[清理记录](cleanup.json)。

证据目录当前约 32.9MB，**未达到 20MB 上限**：原因是被拒绝的清理包含相同报告去重。已只读核验以下两组 SHA-256 一致，Claude 可在主仓或沙箱外清理重复副本，并保留相应 canonical 报告；去重后约 16.7MB。未把此限制写成已完成。

| 待清理的重复副本 | 保留的 canonical 报告 |
| --- | --- |
| `bundle-check/bundle-check/summary.json` | `bundle-summary.json` |
| `regression/run-2026-11-11T08-18-42-415Z.json` | `regression/summary.json` |
