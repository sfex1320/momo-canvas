# P19 paid/media 注册与测试冲突合并

本记录仅覆盖 registry 子任务白名单。读取了根 AGENTS.md、Agent 主规范/恢复入口及 `docs/qa/p19/{paid,media}/README.md`；未调用外部编码服务、另起 CLI 或递归派发。源文件逐项与 `initial/` 快照及实际调用点核对。原 8 个文件均为 CRLF，修改后保持 CRLF；逐文件修改前后 SHA 见 `merge-file-evidence.json`。共解决 7 个文件的 12 处三方冲突，另修正 1 处自动合并后的测试解析路径。

## 逐文件处理和断言理由

1. `src/core/agentRuntime/capabilityCoverage.ts`
   - 去掉已经由两边共同开放的 sceneComposite、relight、multiAngle 排除项；audioGen/videoDub 保持 media 侧已开放状态。
   - 编辑动作由登记表派生，保留 media 侧对 videoDub、sceneComposite、mark 的“已接入（含人工步骤）” note，保留 paid 侧新增动作和付费引擎开放状态。
   - 不同时保留旧 reason 与新 planKind，维持覆盖守卫“开放 XOR 排除”的原合同。
2. `src/core/agentRuntime/derivedCapabilities/imageEdit.ts`
   - 同时导入 mark 与 paidImageEdit 模块，登记旧五操作、mark、outpaint/inpaint/textEdit。
   - 保留 mark 的人工入口 schema（只有 operation），不接收 strokes；保留 outpaint 的来源尺寸推导及三项 paid 的专用参数 schema。
   - 通用 schema 循环先跳过 paid 三项，再附加其专用六分支，避免把它们误当 cutout 生成 keyword/modelId 分支。mark 仍独立走空参数分支。
   - 菜单映射、错误提示和 purpose 合并两边文字。原局部/付费 outputChecks、requiredChecks、费用分类、来源、一次提交与定位授权说明均保留。
3. `src/core/agentRuntime/derivedCapabilities/index.ts`
   - 完整顺序为 enhanceLocal、vectorize、imageEdit、videoEnhance、audioGen、videoDub、sceneComposite、relight、multiAngle。
   - 保持主线原七项相对顺序，paid 两项追加；保留 paid 图片任务判定函数。媒体输出类型及音频 paid 分类来自各自原能力，未把付费音频误归为付费图片。
4. `src/core/derivedOutputFields.ts`
   - 同时保留 paidOriginalAssetIds 与 mediaExecution/mediaFacts/agentManualMedia/agentMarkApplied；其余旧条目原序不变。
   - bridge、derivedTask、paidImageRequest 共用此表排除运行输出，避免把写回记录当用户修改输入。
5. `scripts/test-agent-derived-geometry.mjs`
   - 精确总数改为 16，分别断言旧操作 9（crop2/resize2/gridSplit2/cutout1/hybrid2）、mark 的唯一精确结构、付费 6 且每操作恰 2。
   - 保留拒绝 mark.strokes，以及全部旧参数/像素/切格/安全边界和每分支 operation/互斥字段检查。不是只改总数门槛。
6. `scripts/test-agent-goal-catalog-scope.mjs`
   - 保留双禁图片/视频时 audioGen 仍允许、显式加禁音频时只余 prompt/note/llmText 的精确期望。
   - 只禁止图片及真实补答禁止图片的列表都包含 relight/multiAngle；保留本机纯文字策略、目录/schema 等价、不可写与真实补答边界。
7. `scripts/test-agent-goal-w16f.mjs`
   - 所有双禁图片/视频列表同时包含 videoDub/sceneComposite 与 relight/multiAngle；显式禁止音频才额外排除 audioGen。
   - 保留无禁令、单禁令、未回答不授权等原用例，及根据仍有开放派生能力判断公共 dependency 说明的断言。
8. `scripts/test-agent-image-edit-rework.mjs`
   - 没有冲突标记，但两边组合存在解析路径重复：media 已令 runtime AST bundle 的 resolveDir 为 src/core/agentRuntime，paid 又把 `import("./textRepairSources")` 重写为根目录路径。
   - 去掉该根目录重写，保持真实 Runtime 相对导入及 media 的 resolveDir；相对 media HEAD 该文件恢复原状。21 个原用例及隔离媒体检查抛错桩不变。

## root 更新完整描述 fixture 时的预期增量

本任务未写 `scripts/fixtures/agent-paid-descriptors.json`。其当前 paid 快照登记顺序为旧四项、relight、multiAngle；合并后在 paid 两项前插入 audioGen、videoDub、sceneComposite，完整顺序如上。

- fields/context/descriptors 增加 media 三项。字段分别为 audioGen 的 text/voice/modelId、videoDub 的 mode、sceneComposite 的 backgroundInput；以现有三模块的原描述、输出类型、来源数量和检查清单收录，不手编弱化版本。
- 原 paid 六项中，只有 imageEdit 的实际描述变化：23 个 fields 及顺序不变；plannerContext.operations 在 hybrid 后、outpaint 前新增 `{mark:{purpose:'标记（含人工步骤）',costClass:'free-local',fields:['operation']}}`；engines 同位置新增 mark；editActions 在抠图后新增“标记”:“mark”；purpose 同时说明人工标记与三项付费编辑。descriptor.plannerContext 和 context.operations 都会反映该项。
- imageEdit 原十五个 schema 分支保持本来的字段和约束，新增第十个 mark 分支（位于旧九个后、paid 六个前），仅 required operation，properties.operation.const=mark；由 plan.ts 原逻辑继续生成 additionalProperties:false。imageEdit 从 15 到 16，不替换任何 paid 分支。
- schemas 中新增 audioGen、videoDub、sceneComposite 各一分支，位于 videoEnhance 后、relight 前。完整派生 schema 预期从 21 到 25（enhanceLocal2/vectorize1/imageEdit16/videoEnhance1/audioGen1/videoDub1/sceneComposite1/relight1/multiAngle1）。
- enhanceLocal/vectorize/videoEnhance/relight/multiAngle 的原字段、说明和各自 schema 不应因本次冲突处理发生内容漂移；原 vectorize legacy 快照保留。

## 当前验证状态

仅做源码、调用点、实际 diff、JSON 旧快照和冲突标记的静态核对。白名单内已无冲突标记，8 个源文件换行符保持 CRLF。按 root 指令未运行测试、类型检查、构建或 bundle-check，未将这些记作通过；等待 root 统一更新 fixture 后授权/验收。未改依赖、Rust、AGENTS、回归驱动、失败登记，未提交或推送。
