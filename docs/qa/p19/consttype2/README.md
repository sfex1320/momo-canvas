# P19 consttype2：恢复复合常量的 Codex 输出格式

基线：`562f44cb6351d421afb6a3f4a14409128d9c6111`（snap13）。工作区：`G:/Project/momo-wt/p19-consttype2`。只改传输清洗和离线测试，未改业务合同生成器、界面、Rust、依赖或失败登记；未提交、推送、请求真实模型或启动 MOMO。

## 原因和修复

原链路为 strict → keyorder → sanitize → 结构检查与显式类型检查。consttype 给 `references:{const:references}` 补了 `type:"array"`，没有补 `items`，结构检查报「数组缺少 items」，导致 llm.ts 不发送整份 outputSchema。对象常量同样缺少封闭形状。keyorder2 的手补 literalShape 测试输入掩盖了这个缺口。

`src/core/services/codexOutputSchema.ts` 现在在推断类型时递归补齐复合形状，只写入 structuredClone 的传输副本：

- 数组补 items，同类型标量合并单一类型，混合标量使用类型数组，复合元素递归推导。
- 空数组补 `items:{type:"string"}` 和 `maxItems:0`。非空数组不新增长度或字符串 enum，精确长度、次序和取值仍由原 const/enum 约束，避免重复传输。
- 对象补全部 properties、全部键的 required 和 additionalProperties:false；空对象也有空 properties/required。
- 同键对象枚举逐字段合并；异键对象或对象与其他类型混合时，使用逐成员封闭 anyOf，保留根 enum，不把缺席键改成必填 null。联合节点沿用既有 type 豁免，分支仍须通过双检查。
- 原 const/enum、已有约束和业务 schema 字节保持不变；显式 type、既有 anyOf/$ref 沿用原处理。推导有 128 层上限，无法推导的输入仍由原检查保守回退。

界面无变化：这是已有 Codex 输出格式在请求适配层的回退修复，不新增用户操作或入口。

## 计划、执行和实测

1. 完整复现基线严格适配测试：41 通过、2 失败、网络 0，退出 1。
2. 恢复无形状样本，写独立字面期望并观察红灯，再修产品。扩充后的类型测试修复前 31 通过、14 失败，最终 45 通过、0 失败。
3. 根 worker 独立复跑最终严格适配及指定 Codex 回归、相关 Agent 回归、类型检查和构建；执行全量静态打包检查，另一路只读审查三文件 diff，无重要或严重发现。

[离线传输对比](contract-transport-comparison.json) 在内存中分别加载基线与修复版的真实适配器，执行与 llm.ts 相同的完整链路：17 份真实 schema 的可发送数由 **2/17 → 17/17**。规划和目标决定原本可发送；7 种正文各含空/非空引用共 14 份，以及设计对象 1 份，全部恢复。原业务 schema 字节未变，网络和真实模型调用均为 0。可在项目根目录用 `node docs/qa/p19/consttype2/measure-contracts.mjs` 复现。这里只衡量离线兼容检查；真实 chatStream 的发送与还原另由严格适配测试的运输桩验证。

对比脚本第一次的 fixtureLabel 与必备文案不同，被原设计合同校验拒绝，退出 1；修正该离线测量输入后退出 0。保留 contract-transport-comparison-invalid-fixture.log，未修改产品校验或测试门槛。

## 每条断言调整的理由

| 用例 | 调整和理由 |
| --- | --- |
| strict-adapter「Codex普通兼容schema原名及传输字节不变…」 | system 精确期望补上 keyorder2 已有的紧凑 JSON 提示。完整请求、字节、原对象及回调断言保留。 |
| strict-adapter「Codex原兼容道具合同保序…」 | 继续要求完整 schema 实际发送；独立补 artifact 类型和 references 的 type/items，不调用被测 sanitizer/keyOrder 生成期望。完整字节、uniqueItems 清洗、深拷贝和本地渲染检查保留。 |
| strict-adapter「清洗仅遍历Schema位置…」 | 输入恢复为 literal:{const:data} 和 choice:{enum:[data]}，去掉手补形状。期望逐层写成确定字面值；原两项 type 检查升级为完整 schema、逐字节及双检查。保留业务同名字段与深拷贝断言。 |
| schema-types「enum 推断全部成员类型…」 | 纯标量矩阵保留；含对象的混合枚举改由完整字面矩阵断言封闭 anyOf，验证原成员全部可通过、原 enum 不变和双检查，替换不足以保证兼容的单一 type 数组期望。 |
| schema-types「真实 Codex 发送入口…」里的对象/数组字面量 | 原“不发送 schema”正是此次修复的回退，改为独立完整字节和字段往返检查；另外用显式数组缺 items、空 enum 保留真实不兼容回退断言。 |
| 两测试文件的独立 fits 校验 | 新增 minItems/maxItems 判断，防止忽略数量约束。角色/分镜均为两条不同内容和 expectedItems=2，并明确拒绝一条/三条。 |

新增复合矩阵覆盖空对象/数组、嵌套复合值、业务字段名 type/properties/uniqueItems、同键/异键对象枚举、混合枚举、已有 items/数量约束、幂等、原 schema 不变和非法近似值拒绝。

严格适配新增 17 项真实合同回归：script/character/scene/storyboard/style/prop/text 各含空/非空引用，四尺寸设计及全部元素分支，单叶返工和原文证据审核。只替换 codexBridge，其余 llm.ts 依赖为真实模块，global fetch 禁网。每项检查完整字节、双检查、单次请求、所有嵌套字段往返、回调和冻结原 schema 不变。

## 检查结果

TEMP/TMP/TMPDIR、npm 缓存、测试缓存及构建目录均在本工作区 work/build-cache/p19-consttype2。QA 环境端口 2600–2619。历史夹具只读；未读取其他项目或 AppData，未安装依赖。

| 脚本/命令 | 退出码 | 结果 |
| --- | --- | --- |
| test-codex-strict-adapter.mjs | 0 | 60 通过、0 失败、网络 0；只读夹具字节不变 |
| test-codex-structured-output.mjs | 0 | 40 通过、0 失败、网络 0 |
| test-codex-schema-types.mjs | 0 | 45 通过、0 失败、网络 0 |
| test-codex-key-order.mjs | 0 | 25 通过、0 失败、网络 0 |
| test-codex-whitespace-loop.mjs | 0 | 12 通过、0 失败、网络/真实模型 0 |
| test-agent-goalrun-strict-schema.mjs | 0 | 通过 |
| test-agent-goal-decision-schema.mjs | 0 | 通过 |
| test-agent-multi-text-contract.mjs | 0 | 通过 |
| test-agent-static-text-chat.mjs | 0 | 通过 |
| test-agent-text-scope-local-format.mjs | 0 | 通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 560 通过、0 失败、182 无法静态还原；90 个通过项仅部分覆盖 |
| npx tsc --noEmit | 0 | 通过 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-consttype2/dist | 0 | 通过，有 >500 kB 分块警告 |

Agent 回归命令：`node scripts/run-p13-integ.mjs --family=agent --skip-build --no-cache <上述与下表的19个Agent脚本>`。先估算，再默认 full 档运行；**驱动退出 1，5 通过、14 失败、0 未执行**。14 个失败均为工作区缺少历史夹具的 ENOENT，不能算通过。完整命令、退出码和日志见 [agent-tests.json](agent-tests.json) 与 agent-suite/logs/。

| 退出码 1 的脚本 | 首个缺失夹具（相对工作区） |
| --- | --- |
| test-agent-content-contracts.mjs、test-agent-text-count-scope.mjs、test-agent-text-only-task-scope.mjs | work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt |
| test-agent-design-delivery-lifecycle.mjs | work/agent-runs/20261025-design-conversation/variant-native-resumed/normal-reopen-state.json |
| test-agent-design-variant-rework.mjs | work/agent-runs/20261025-design-conversation/native-scope-fixed/actual-result.json |
| test-agent-field-length-schema.mjs、test-agent-field-length-repair-source.mjs | work/agent-runs/20261026-ollama-recovery/scene-length-final/actual-completed.json |
| test-agent-generic-text-body.mjs | work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json |
| test-agent-goal-text-row-role.mjs | work/agent-runs/20261103-codex-runtime/fixtures/agent-runtime-run8-text-rows.json |
| test-agent-text-feedback-scope.mjs | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json |
| test-agent-text-field-repair.mjs | work/agent-runs/20261017-t16-unattended/round-2/second-storyboard-rejection-before.json |
| test-agent-text-length-source-scope.mjs | work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-rework-result.json |
| test-agent-text-no-output-checkpoint.mjs | work/agent-runs/20261026-ollama-recovery/original-scene/failure-state.json |
| test-agent-text-review-upstream.mjs | work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json |

这里仅列第一次观察到的缺失文件，补齐后仍须完整重跑对应脚本。没有从其他工作区取夹具，没有制造替代数据，没有修改断言或失败/排除登记。

## 主仓待验收

Claude 需在有历史夹具的主仓补跑上述 14 个脚本，并按原计划在调试实例复验真实 Codex 输出格式和文本生成。本工作区未发真实请求，不能把离线检查等同服务端接受。未跑整套业务回归、真实 GPU/ComfyUI/OCR/Python 或原生 GUI；界面无变化，故无截图。

证据：summary.json、final-strict-adapter.log、codex-tests.json、agent-tests.json、contract-transport-comparison.json、build-results.json、bundle-check.log。日志和逐次 JSON 按已有 .gitignore 留本地，不改忽略规则。无需增删 p18-integ-outside.json 登记。

## 产物清理限制

测量脚本和日志已归档。删除本次 work/build-cache/p19-consttype2 构建、测试缓存及临时文件的命令被自动审批拒绝，返回 blocked by policy；整个命令未执行，未换命令或工具绕过。目录仍保留 16862793 字节（约 16.08 MiB 逻辑文件大小），需由维护者按授权清理。此前只读预检确认目录及祖先无链接、递归链接点 0，node_modules 条目数 27。
