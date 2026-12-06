# Grsai Banana 比例与分辨率修复交付

日期：2026-11-16。工作区：`G:/Project/momo-wt/grsai`。初始 git status 无未提交改动；未提交、未推送、未启动/重启用户软件、未修改用户 AppData 或账户/认证/默认模型，计费逻辑未修改。只使用本进程与允许的 Codex 内置子代理，未调用外部编码服务。

## 结果与生效方式

已在离线拦截中验证：只输入画面提示词、选择 16:9 · 4K，迁移后的旧绑定最终请求发送 `aspectRatio:"16:9"`、`imageSize:"4K"`。未执行真实生图，不能宣称服务商实际输出 4K。

更新后的代码运行时，重新加载应用会在 settings init → normalize 中精确迁移；导入配置也走同一路径。迁移只命中共享 Grsai 主机名单内服务商的图片槽所引用、POST `{{baseUrl}}/v1/api/generate`、两个顶层字段均为字符串字面量的自定义协议；内置 preset-*、其他主机、未绑定/其他用途、已有变量、损坏模板均不改。现有 syncPresetProtocols 规则原样保留。

仅替换两个值，协议 id/名称/verifiedAt、headers、URL、images 条件块、replyType、resultPath、轮询和额外字段保持。迁移前生成 protocolBackups：id、时间、原因、脱敏原 body；不备份鉴权头，正文凭据字段和已知提供者密钥从副本移除。normalize 不写盘，init/导入/恢复通过原 commit/加密保存入口持久化；导出再次脱敏白名单化备份。

确认方式：设置 → 模型与服务商 → 对应服务商 → 图片槽 → 展开“当前图片协议 · 参数接入”，应显示比例、分辨率跟随节点；参数浮层可继续选 16:9/4K。此处“恢复迁移前规格”调用 restoreProtocolBackup(id)，仅恢复迁移的两个值，保留当前其他字段/凭据；restoredAt 阻止重载再次迁移。重复加载不改内容、不增加备份。旧画布/节点无需清空或重建；旧结果不会追溯伪造请求快照，只对新运行记录新字段。

未增加 Grsai 内置预设：现有预设会参与同名收敛和默认绑定，容易改变已保存绑定，超出本次最小修复；新用户预设作为后续建议。

## 变量、自动比例与档位规则

服务层原行为核对：具体 aspect 原样传入；auto/缺省在无图时进入模板的 aspect 空串；有图由 imageAutoSize 读第一张参考图并按 BANANA_ASPECTS 的对数距离折算最近档。resolution 原样传入，未设置为空串。size 在明确比例时按 gptSize 换算（16:9/4K 为3840x2160），未明确时有图为 auto、无图1024x1024；Grsai 模板采用 aspect/resolution，未靠 size 或提示词猜测规格。

迁移值使用原模板条件语法：

`"aspectRatio":"{{?aspect}}{{aspect}}{{/aspect}}{{^aspect}}1:1{{/aspect}}"`

`"imageSize":"{{?resolution}}{{resolution}}{{/resolution}}{{^resolution}}1K{{/resolution}}"`

所以明确比例/档位原样发送，未设置分辨率仍1K；空串不生成非法空规格。auto 有参考图采用已有最近档规则（1376x768→16:9）；有效超宽/超高图在通用像素换算超界时仍可折到21:9/9:16；无参考图或读不到比例保守1:1。其他服务商保持原超界拒绝。官方模型页存档确认 nano-banana-2.1 支持1K/2K/4K，但没有 aspectRatio:auto 合同或精确像素范围；auto未验证，因此不发送。没有重新调查账户或调用模型。

返回像素采用本软件的保守长边口径：1K<960、2K<1920、4K<3840时才提示明显不足；2K/4K沿用原 imageInfo 阈值，1K按同等15/16容差补齐。没有声称是服务商精确尺寸表，也不以短边或总像素否定档位。精确宽高请求仍按原一致性判断。未发送/发送不符先提示模板原因，不说成服务商降档；发送正确才提示像素不足。一致不提示，未知模板不捏造实发规格。原图原样保留，不补跑、不重试、不换模型、不本地放大冒充4K。

## 逐文件改动

| 文件 | 改动 |
| --- | --- |
| src/core/grsaiHosts.ts（新增） | 迁移、自动画幅与原 GPT 路由共用精确主机列表。 |
| src/core/protocolTemplate.ts（新增） | 识别执行器支持的精确变量与条件语法，安全核验 JSON 骨架；未知返回未知。 |
| src/core/grsaiProtocolMigration.ts（新增） | 结构化定位顶层两项字面量，仅替换其值；异常/重复键拒绝；脱敏备份、幂等、恢复。 |
| src/core/stores/settingsStore.ts | normalize 纯对账；init/导入沿用既有保存入口，v1 旧绑定保留；新增恢复函数。 |
| src/core/types.ts | ImageRequestSpec/诊断快照与可选 protocolBackups、默认值、Legacy 兜底。 |
| src/modules/settings/cfgIO.ts | 导出前对白名单备份再次脱敏；计费与现有导出逻辑不变。 |
| src/core/modelMeta.ts | 抽取主机列表；imageGenerationSupport 统一提供比例/档位/尺寸消费能力，GPT 路由匹配规则不变。 |
| src/core/imageTierControls.ts | 档位入口共用消费能力；未知模板保留入口。 |
| src/core/imageAutoSize.ts | 仅 Grsai 自定义 Banana 折算异常时保守 1:1；极端有效首图折算最近可用档，其余通道超界拒绝保持。 |
| src/core/imageRequestSpec.ts（新增） | 从最终渲染 JSON 提取实际规格，标记渲染区分常量；不存正文、参考图或鉴权。 |
| src/core/services/imageGen.ts | 自定义协议即使没有变量也登记实发值，携带所选值；读取最终请求副本不触发额外请求。 |
| src/core/imageInfo.ts | 先区分模板未发送/改写，再核验返回像素；2K/4K 原门槛保持，补 1K 同比例容差。 |
| src/core/runner.ts | 冻结用户选择、实际请求、实际像素与提示；旧快照兼容，历史结果不随下次设置改写。 |
| src/modules/canvas/GenConfigPanel.tsx | Banana/GPT/通用尺寸控件接统一能力；保留节点值和现有排版/样式。 |
| src/modules/canvas/generationParameterNotice.ts | 已有隐藏项底注增加此协议未接入的规格项，仅解释已存值。 |
| src/ui/ImageResultNotice.tsx | 沿用现有结果样式，模板规格偏差附查看协议入口。 |
| src/modules/settings/ProtocolParameterInfo.tsx（新增） | 图片槽只读接入说明与恢复按钮，不展示鉴权或请求正文。 |
| src/modules/settings/tabs/ModelsTab.tsx | 图片协议选择行后单点挂载接入说明。 |
| scripts/test-grsai-protocol-migration.mjs（新增） | 真实设置 init/Legacy/导出离线验收，含恶意/损坏模板与备份。 |
| scripts/test-grsai-image-spec.mjs（新增） | 真实 imageGen/customProto/http 边界截获的请求矩阵、两次真实像素数字夹具、路由与提示。 |
| scripts/test-grsai-parameters-ui.mjs（新增） | 后台 headless 浏览器，三主题/370px/参数/提示/设置恢复，33 张截图。 |
| scripts/test-image-gen-diagnostics.mjs | AST runner 的尺寸夹具与实际返回匹配；增加 Grsai 四种快照组合的一笔提交验证。 |
| scripts/test-image-continuity.mjs | 新诊断合同兼容：非 JSON 模板是未知，不再要求空对象。 |
| scripts/test-gpt-image-26-runner.mjs | 断言真实尺寸核验文字和像素，不再只匹配旧桩的“尺寸不符”。 |
| scripts/test-agent-definite-rejection.mjs | 仅缓存目录一行支持 MOMO_QA_CACHE，验收文件留在本任务 G 盘。 |
| docs/使用说明/生成节点参数.md | 参数隐藏、迁移时机、确认/恢复方法、三种提示与像素口径。 |
| AGENTS.md | 最上方追加本轮简短记录。 |

## 验收命令与结果

所有执行子进程显式设置 TEMP/TMP/TMPDIR=`G:/Project/momo-wt/grsai/work/build-cache/grsai/tmp`；MOMO_QA_CACHE/EVIDENCE/OUT/VITE_CACHE均指本任务子目录；QA端口2080–2099。测试已有内部临时覆写仍在本任务G盘目录，最终复跑补齐了缓存环境覆盖。无真实HTTP/模型/用户数据访问。详细环境、最终命令与exitCode见 [validation-summary.json](validation-summary.json) 与 [related-extra/summary.json](related-extra/summary.json)。

独立脚本共43项：40项通过，3项因缺历史夹具未完成。不是整套回归；本次worker范围依任务要求只执行相关离线测试。

| 命令 | 最终结果 | 证据 |
| --- | --- | --- |
| `node scripts/test-image-param-support.mjs` | 通过，exit 0 | [日志](related/test-image-param-support/retest.log) |
| `node scripts/test-generation-controls.mjs` | 通过，exit 0 | [日志](related/test-generation-controls/run.log) |
| `node scripts/test-image-continuity.mjs` | 通过，exit 0 | [日志](related/test-image-continuity/retest.log) |
| `node scripts/test-gpt-image-26.mjs` | 通过，exit 0 | [日志](related/test-gpt-image-26/run.log) |
| `node scripts/test-gpt-image-26-runner.mjs` | 通过，exit 0 | [日志](related/test-gpt-image-26-runner/retest.log) |
| `node scripts/test-gpt-image-26-markup.mjs` | 未完成，exit 1 | [日志](related/test-gpt-image-26-markup/run.log) |
| `node scripts/test-negative-image-reconcile.mjs` | 未完成，exit 1 | [日志](related/test-negative-image-reconcile/run.log) |
| `node scripts/test-gpt-image-26-inputs.mjs` | 通过，exit 0 | [日志](related/test-gpt-image-26-inputs/run.log) |
| `node scripts/test-image-request-compat.mjs` | 通过，exit 0 | [日志](related/test-image-request-compat/run.log) |
| `node scripts/test-mock-provider-billing.mjs` | 通过，exit 0 | [日志](related/test-mock-provider-billing/run.log) |
| `node scripts/test-capability-meta.mjs` | 通过，exit 0 | [日志](related/test-capability-meta/run.log) |
| `node scripts/test-run-task-coverage.mjs` | 通过，exit 0 | [日志](related/test-run-task-coverage/run.log) |
| `node scripts/test-g26-gen-ui.mjs` | 通过，exit 0 | [日志](related/test-g26-gen-ui/run.log) |
| `node scripts/test-agent-image-tier-context.mjs` | 通过，exit 0 | [日志](related-extra/agent-image-tier-context/output.log) |
| `node scripts/test-agent-local-execution-scope.mjs` | 未完成，exit 1 | [日志](related-extra/agent-local-execution-scope/output.log) |
| `node scripts/test-agent-image-edit-rework.mjs` | 通过，exit 0 | [日志](related-extra/agent-image-edit-rework/output.log) |
| `node scripts/test-agent-derived-grid-context.mjs` | 通过，exit 0 | [日志](related-extra/agent-derived-grid-context/output.log) |
| `node scripts/test-agent-image-request-dispatch.mjs` | 通过，exit 0 | [日志](related-extra/agent-image-request-dispatch/output.log) |
| `node scripts/test-agent-definite-rejection.mjs` | 通过，exit 0 | [日志](related-extra/agent-definite-rejection/output.log) |
| `node scripts/test-agent-image-output-options.mjs` | 通过，exit 0 | [日志](related-extra/agent-image-output-options/output.log) |
| `node scripts/test-canvas-task-runner.mjs` | 通过，exit 0 | [日志](related-extra/canvas-task-runner/output.log) |
| `node scripts/test-prompt-output.mjs` | 通过，exit 0 | [日志](related-extra/prompt-output/output.log) |
| `node scripts/test-canvas-task-runtime.mjs` | 通过，exit 0 | [日志](related-extra/canvas-task-runtime/output.log) |
| `node scripts/test-chat-continuity.mjs` | 通过，exit 0 | [日志](related-extra/chat-continuity/output.log) |
| `node scripts/test-vector-rebuild-template.mjs` | 通过，exit 0 | [日志](related-extra/vector-rebuild-template/output.log) |
| `node scripts/test-video-preset-preflight.mjs` | 通过，exit 0 | [日志](related-extra/video-preset-preflight/output.log) |
| `node scripts/test-video-preset-duration.mjs` | 通过，exit 0 | [日志](related-extra/video-preset-duration/output.log) |
| `node scripts/test-edit-resolution-compose.mjs` | 通过，exit 0 | [日志](related-extra/edit-resolution-compose/output.log) |
| `node scripts/test-agent-run-preset.mjs` | 通过，exit 0 | [日志](related-extra/agent-run-preset/output.log) |
| `node scripts/test-ux-b-video-audio.mjs` | 通过，exit 0 | [日志](related-extra/ux-b-video-audio/output.log) |
| `node scripts/test-vector-structure-analysis.mjs` | 通过，exit 0 | [日志](related-extra/vector-structure-analysis/output.log) |
| `node scripts/test-enhance-model.mjs` | 通过，exit 0 | [日志](related-extra/enhance-model/output.log) |
| `node scripts/test-agent-image-request-persistence.mjs` | 通过，exit 0 | [日志](related-extra/agent-image-request-persistence/output.log) |
| `node scripts/test-grsai-protocol-migration.mjs` | 通过，exit 0 | [日志](migration-final.log) |
| `node scripts/test-onboarding.mjs` | 通过，exit 0 | [日志](migration/test-onboarding.log) |
| `node scripts/test-codex-default-toggle.mjs` | 通过，exit 0 | [日志](migration/test-codex-default-toggle.log) |
| `node scripts/test-mock-provider-config.mjs` | 通过，exit 0 | [日志](migration/test-mock-provider-config.log) |
| `node scripts/test-grsai-image-spec.mjs` | 通过，exit 0 | [日志](spec-green.log) |
| `node scripts/test-grsai-parameters-ui.mjs` | 通过，exit 0 | [日志](ui-final.log) |
| `node scripts/test-image-gen-diagnostics.mjs` | 通过，exit 0 | [日志](runner-diagnostics.log) |
| `node scripts/test-image-auto-size.mjs` | 通过，exit 0 | [日志](related/test-image-auto-size/run.log) |
| `node scripts/test-provider-routing.mjs` | 通过，exit 0 | [日志](provider-routing.log) |
| `node scripts/test-p18-w4-bundle.mjs` | 通过，exit 0 | [日志](bundle-gate.log) |
| `npx --no-install tsc --noEmit` | 通过，exit 0 | [日志](tsc-final.log) |
| `npx --no-install vite build --config scripts/qa/p18-integ-build.config.mjs --configLoader runner --outDir work/build-cache/grsai/build/dist` | 通过，exit 0 | [日志](build.log) |
| `git diff --check` | 通过，exit 0 | 最终差异检查 |

三项指定门禁均通过：capability-meta、run-task-coverage、p18-w4-bundle。主包1,941,396字节，门槛2,000,000，余量58,604字节；报告 [production-bundle.json](build/production-bundle.json)。构建正常的大chunk提示、旧CJS测试import.meta提示、npm已有store-dir提示均未掩盖退出码。

未完成的3项均已尝试、exit1，业务依赖夹具缺失，不能当通过：

- `test-gpt-image-26-markup`：已尝试，exit 1：缺 work/build-cache/g26-fixtures/g26-transparent.png；浏览器像素组未执行，未捏造替代真实图片。
- `test-negative-image-reconcile`：已尝试，exit 1：缺 work/build-cache/agent-native-fixtures/agent-runtime.json；真实历史账本组未执行。
- `test-agent-local-execution-scope`：已尝试，exit 1：缺 work/agent-runs/20261028-backlog-completion/m1/native/inspect-m1.mjs（另缺 agent-native-fixtures/comfy-templates.json）；业务断言未执行。

与新行为相关的旧测试失败已处理：连续性测试从“空诊断”改为未知快照；G26 runner用真实尺寸核验文案替代旧桩文字；并行诊断夹具返回本次请求对应的尺寸。image-param-support最初因扩展解析误改种子/反向能力，已恢复旧精确占位判断，最终通过。额外vector测试初次被离线驱动误挡blob，驱动修正后26/26；所有首次失败日志仍保留，未以超时/跳过作为通过。

## 原故障、矩阵与界面证据

修复前 `node scripts/test-grsai-image-spec.mjs --baseline` exit0：实际1:1/1K，诊断{}（[日志](baseline.log)）；新增行为断言随后见红（[日志](spec-red.log)）。迁移和UI也先见红；异常JSON及超宽图/附加imageConfig两个审查反例先见红再修复（[review-red.log](review-red.log)）。

- 迁移：14组通过，覆盖变体/全Legacy/原样保留/幂等/脱敏/导出/恢复/损坏模板；[结果](migration/results.json)。
- 真实服务+模板执行器：9组通过，六比例×三档、auto/缺省/空串/有无参考图、极端参考图、images条件块、GPT路由；每个请求用例恰好一笔提交。[请求截获与结果](spec/result.json)。
- 真实runImageGen提取执行：两个真实数字1024×1024/1376×768与固定/正确发送组合，冻结所选/实发/像素和提示，每次1笔；[日志](runner-diagnostics.log)。
- UI：8项通过、0失败，33张截图，light/dark/black、1366px与370px，异常/外网/模型调用均0；[结果](ui/results.json)。
- 代表截图：[隐藏与底注](ui/hidden-light.png)、[迁移后正常](ui/migrated-dark.png)、[未发送](ui/missing-light.png)、[模板写死](ui/fixed-black-narrow.png)、[已发4K但像素低](ui/low-light-narrow.png)、[设置查看与恢复](ui/protocol-settings-light.png)。主协调已独立看图确认灰色底注、控件、长文换行和设置恢复入口。

## 已知边界

未真实生图/未验证服务商实际4K；不承诺服务商输出与所请求的档位一致。官方auto接受情况未验证，采用保守规则。原生桌面DPAPI磁盘保存未读取用户AppData实测，已用真实store init/commit的内存持久化替身覆盖各Legacy路径，并在真实浏览器存储验证导入/恢复。非标准规格键、复杂自定义协议的服务端语义尚未逐一实测；非JSON模板规格保留未知，控件不误藏。不新增预设、不改计费、不更改默认模型，不追溯伪造历史诊断。

任务产物SHA256清单：[verified-files.json](verified-files.json)。缓存清理命令在启动前被执行策略拒绝（`blocked by policy`），未执行任何删除；没有改用其他工具或命令绕过。释放空间为0，本轮 build/dist、ui/cache、tmp、npm-cache及相关Vite/浏览器缓存仍保留，详见 [cleanup.json](cleanup.json)。README、日志、JSON和截图证据保留；未触碰既有共享依赖、主仓缓存或用户应用。
