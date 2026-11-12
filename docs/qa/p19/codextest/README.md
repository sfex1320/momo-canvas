# P19 codextest 验收记录

基线：`4cc00daa97ecf9e7093d0183999bc6241acfa203`（snap10）。任务工作区：`G:/Project/momo-wt/p19-codextest`。

仅修改 `scripts/test-codex-strict-adapter.mjs`、`scripts/test-codex-structured-output.mjs` 及本目录证据。没有产品代码、Rust、依赖、排除登记或预期失败策略改动；没有提交、推送、真实网络或付费模型调用。两个原测试均保持 CRLF。界面无变化：本次只修测试传输契约，无须使用说明或截图。

## 原因与执行范围

Codex 的 `outputSchema` 已采用保序编码，兼容 schema 也会改名。旧测试把传输 schema 与原 schema 直接比较，所以预期的 `passed`、`artifact/content` 与实际的序号键不一致。本次保留业务结构和原本地校验，更新运输边界的期望。

按“记录修前 → 更新两份测试 → 相关离线测试 → 静态预检/类型/构建 → 检查 diff”执行。构建与本次宿主临时目录在 `work/build-cache/p19-codextest`；TEMP/TMP/TMPDIR 显式指向 G 盘。两个未修改的回归脚本内部会自行把临时目录设为工作区下 `p19-keyorder` 和 `p19-goalrun/strict`，均在 G 盘。QA 环境固定 2380–2399；没有启动 MOMO、原生服务或浏览器服务器，也没有访问工作区外项目源码或 AppData。

## 逐条断言说明

完整 schema 比较统一采用 `assert.equal(JSON.stringify(sent), JSON.stringify(expected))`，不排序、不删字段、不用“包含前缀”代替。`expected` 是 `codexKeyOrderSchemaAdapter(期望的严格/清洗后 schema).schema`。原有业务逐值断言继续保留。

| 原断言/场景 | 新断言及同等强度的依据 |
| --- | --- |
| strict-adapter：兼容 schema 的请求等于原 schema | 请求的 mode、conversationId、system、messages 仍整体深比较；outputSchema 改为完整保序 schema，并新增序列化字节相等、输入不变和独立副本检查。只是换掉已经失效的传输期望。 |
| strict-adapter：兼容 schema 的返回/回调 | 模型桩明确返回 `__momo_0_passed`。原始增量原样到达，随后恰好一次空 delta 的最终回调；最终回调与返回均严格等于 `{passed:true}` 的原字段和值。 |
| strict-adapter：plan/decompose/decision/continuation 四份真实线上 schema | 原有无 uniqueItems、兼容性通过、原 schema 不变检查均保留；另外逐字节比较“真实严格适配 → 清洗 → 保序”的完整期望，并确认不是输入对象本身。不能通过改丢别的约束来让测试变绿。 |
| strict-adapter：原兼容道具合同仅删除引用资产 uniqueItems | 仍人工只删除 `content.items.properties.引用资产.uniqueItems` 得到期望，再套保序。整个输出深比较且逐字节相等；原 schema 深冻结、不变，输出对象/properties/content/items 均检查独立引用。其它字段/取值约束仍必须完整保留。 |
| strict-adapter：道具的业务字段 | 增加真实道具结构的带前缀响应，最终返回与最终回调逐字段等于原 artifact/content/references/environmentSoundSources；嵌套中文字段及引用数组同样比较，并调用原 renderAgentTextCandidate 验证。 |
| strict-adapter：Schema 清洗与 const/enum/default 数据隔离 | 原来人工构造的清洗期望保留，套保序后做完整深比较与字节比较。按保序后的 literal 字段修改输出中的深层业务数据，原输入仍为 false，继续验证深拷贝；同名 uniqueItems 属性和字面量数据没有被误删。 |
| strict-adapter：规划往返 | 正例按严格 schema 与线上 schema 的声明位置独立编码，不调用待测 restore 生成期望。返回的 optional-null 删除、Comfy JSON 参数、llmText 字段与原值全部严格相等；完整线上 schema、原 validateAgentPlan 和“原增量 + 唯一最终回调”均断言。 |
| strict-adapter：决定的根包装与自由 args | 模型桩的根 value、联合分支和内部字段均编码；JSON args 字符串内部保留原样。最终返回和最终回调仍完整等于原 tool 对象，并由原 parseDecision 验证，新增完整线上 schema 字节比较。 |
| strict-adapter：坏 JSON args / 缺根值 | 坏 args 字符串也装入正确编码的线上结构；解名后必须原样保留，由原 parseDecision 拒绝。原有空对象缺值拒绝断言没有改动。 |
| strict-adapter：未加前缀的未知键和原名冲突 | 新增 unknown、未知传输键 __momo_unknown、与编码 summary 同时出现的原名 summary 三例。前两例除非法键外逐字段等于原计划；冲突例还确认编码 summary 未被覆盖/丢弃。三例均交原 validateAgentPlan 拒绝，最终回调等于实际返回。这里不声称所有合法原名字段单独出现都会被拒绝。 |
| strict-adapter：最终 onText 抛错 | 改用带前缀的合法规划响应，原错误对象必须原样抛出，不能在解名或 JSON 处理时被吞掉。 |
| structured-output：兼容 schema 透传的旧断言 | 请求其余字段整体比较不变；schema 完整字节等于保序期望，增加三层独立引用与输入不变检查。两段带前缀流式增量逐次核对 full/delta，最后恰好一次还原后的原字段最终回调；返回逐字段等于原值。 |
| structured-output：原“好 → 好的”回调语义 | 原非 JSON 样例拆为独立用例，原返回、reasoning、增量和空 delta 的最终回调断言完整保留；同时比较该请求的完整线上 schema。没有用新的 JSON 正例覆盖掉旧非 JSON 行为。 |

其余严格适配纯函数、重复 dependsOn/inputs/skills、重复需求 ID/wait 选项、重复道具引用资产、本地 schema 兼容判定、调用点原 schema、桥接透传、非 Codex 路径、禁网和日志脱敏断言均未放宽。

## 修前与修后实测

| 命令/范围 | 修前退出码 | 修后退出码 | 实测范围 |
| --- | --- | --- | --- |
| `node scripts/test-codex-structured-output.mjs` | 1 | 0 | 修前 38 通过/1 失败；修后 40/40，network=0。 |
| `node scripts/test-codex-strict-adapter.mjs` | 1 | 1 | 两次均因缺原历史夹具 ENOENT 提前结束；仅“适配器已导出”执行，不算完整测试通过。 |
| 严格适配测试独立原始断言块（补充验证） | 1 | 0 | 修前直接抽取三个原始断言，0 通过/3 失败，全部是保序键差异；修后直接抽取六个原始断言，6/6，network=0。没有读取、替代或伪造历史夹具。 |
| `node scripts/test-codex-key-order.mjs` | — | 0 | 未修改，19/19，networkCalls=0。 |
| `node scripts/test-agent-goalrun-strict-schema.mjs` | — | 0 | 未修改，15/15，networkCalls=0。 |
| `npx tsc --noEmit` | — | 0 | 类型检查通过。 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-codextest/dist` | — | 0 | 构建通过；Vite 原有动态/静态导入与体积告警，非错误。 |
| `node scripts/run-p13-integ.mjs --bundle-check` | — | 0 | 555 通过、0 失败、182 不支持静态预检、89 部分覆盖；只打包，不执行业务测试。 |

完整修前记录见 [before.json](before.json)，最终汇总见 [summary.json](summary.json)，静态预检逐项记录见 [bundle-summary.json](bundle-summary.json)，各项原始输出见 [logs](logs/)。补充宿主原文及 SHA-256 见 [focused-blocks.json](focused-blocks.json)。补充验证的宿主在 `work/build-cache/p19-codextest/strict-focused-{before,after}.mjs`，只抽取实际测试中的原始 check 调用，使用相同真实纯声明构造 API。首次宿主直接导入 plan 时因缺 Markdown loader 退出 1、没有执行断言；随后改用原测试已有的纯声明抽取方式，原始失败日志一并保留。这个宿主修正没有改动产品代码或被测断言。

## 未完成验收与主仓交接

缺失文件：`work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json`。已在工作区（含忽略目录）查找，未发现副本，并已询问。`work/build-cache/agent-native-fixtures` 的当前运行记录不替代该历史夹具。

需 Claude 在主仓或把原只读夹具补齐到本工作区后补跑 `node scripts/test-codex-strict-adapter.mjs`。补充六项通过与静态预检都不替代这项完整验收；其余依赖该夹具的决定/需求冻结/continuation 等原脚本上下文仍未执行。无需为此添加或放宽预期失败/排除登记。

按分工未跑整套业务回归、真实显卡/ComfyUI/OCR/Python/网络/付费模型或原生界面验收。

最终 `git diff --check` 退出 0；跟踪文件 diff 仅为两份指定测试，HEAD 保持基线。静态预检实际耗时 1092.415 秒。
