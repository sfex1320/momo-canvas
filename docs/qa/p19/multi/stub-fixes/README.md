# P19 multi 旧测试隔离边界对接

本次仅修改根协调任务指定的19个 `scripts/test-*.mjs`；没有修改生产代码、原断言、压缩上限、回归驱动、策略或排除登记。没有真实模型、网络、OCR、ComfyUI、AppData或原生MOMO操作。

测试原本不覆盖多阶段收费任务，新动态 `multiStepHuman` 导入会继续加载runner、拆件、图片协议等与各专项无关的边界，触发旧Store/模型桩缺导出。各测试显式截住 `multiStepHuman` / `multiStepRunner`：普通旧任务准备返回true，旧问题回答不动作；新的任务准备、人工确认、图片生成和交付检查一律抛出明确错误。不是给所有底层模块补空导出。两项排版测试另对新 `multiStepParts.inspectAgentPartsFile` 明确拒绝，保留排版Host实际逻辑。

| 测试 | 本次边界变化理由 | 实际退出码 |
| --- | --- | --- |
| test-agent-goal-append-scope | Host新动态边界；提取的Runtime AST只把新动态导入接到同一受控准备端口，防止相对scripts解析 | 1，缺历史夹具 |
| test-agent-goal-answer-scope | 旧问题回答不涉及新确认；原bridge AST模板补真实纯节点映射helper import | 1，缺历史夹具 |
| test-agent-goal-decision-abandon | 动态导入在自有边界白名单前明确截住，不扩大白名单到执行模块 | 1，缺历史夹具 |
| test-agent-goal-asset-handle-observation | 只验证句柄/资产采用，不开放多阶段生成 | 0，46项 |
| test-agent-goal-context-continuation | 只验证观测可逆压缩及Host schema | 0，7项 |
| test-agent-goal-correction-segment | 只验证原纠错窗口，不开放媒体任务 | 1，缺历史夹具 |
| test-agent-goal-context-resume | 新旧Host对照都保持同一未用执行边界 | 0 |
| test-agent-goal-decision-schema | grammar专项不调用多阶段执行器 | 0 |
| test-agent-goal-known-stop-resume | 同run继续/UI专项仍禁止唤醒原任务或新生成 | 0，154项 |
| test-agent-goal-rework-eligibility | 原局部返工判定不包含新媒体生产 | 1，缺历史夹具 |
| test-agent-local-scope-models-signature | 自有bridge AST模板补真实纯节点映射helper，未改变签名算法 | 1，缺历史夹具 |
| test-agent-read-output-preflight | 只读正文及预检拒绝，不开放媒体 | 0，9项 |
| test-agent-goal-context-size | 完整上下文纯检查，新执行模块保持不可调用；合成填充构造见下 | 0，15项 |
| test-agent-goal-context-budget | 32正文读取/完整交付与归档，不产生新媒体 | 0，9项 |
| test-agent-goal-preflight | header与同源预检，不产生新媒体 | 1，首项通过后缺历史夹具 |
| test-agent-goal-model-context | 模型元数据/选择权限，不产生新媒体 | 0，9项 |
| test-agent-goal-production-loop | 保留真实Host/能力信封，未覆盖的新多阶段模块明确拒绝 | 0，62项 |
| test-agent-goal-layout-coverage | 排版审阅不执行新拆件文件检查 | 0，20项 |
| test-agent-goal-layout-source-scope | 同上；打包通过后读取旧fixture失败 | 1，缺历史夹具 |

实际执行 **11项退出0、8项退出1且全为缺历史夹具**，不把缺夹具算通过，不制造替代历史记录。完整命令、退出码和原输出在每项的 `command.{json,log}`。主仓需补齐原历史夹具再实际复跑这8项。

直接调用原 `checkBundleProbes`，按全速12槽运行指定19项，不启动浏览器或端口，不修改驱动：最终 **18 passed / 0 failed / 1 unsupported / 3 partial，退出0**。unsupported是production-loop原动态modules写入，实际执行已退出0；partial分别为model-context、preflight、context-budget的原动态参数还原限制。不能将它们描述为完整静态覆盖。报告为 `bundle-check/summary.json`。

## 合成上下文填充构造的唯一调整

新增能力说明使原 `synthetic-catalog.description` 固定16000字、schema固定11300字的组合，在补到70000字前就超出构造目标。修前15组中的唯一失败是“合成目录应留有正的填充空间”，没有放宽60000字产品门。修前输出保留为 `test-agent-goal-context-size/command-before-capacity.log`。

按根协调任务明确授权，只把合成目录先设为空，计算70000字剩余空间，新增严格 `headroom > 0` 构造检查，再使用 `Math.min(16000, Math.floor(headroom / 2))` 填目录，其余仍由原modelContextPadding补足70000。真实能力目录、正文、证据和11300字schema均未删除或缩短；原 `before === 70000`、`after < 60000`、60000准许/60001停机及其余断言全部保留。

实测：非填充头 **55749** 字，合成目录 **7125** 字，填充后 **70000** 字，实际总控压缩后 **45907** 字；15/15通过。另context-budget真实Host的三次请求为 **54540 / 59126 / 52588**，完整8000+1000字读取、complete和归档通过。

`assertions.json` 逐AST提取对比HEAD与当前测试全部assert调用，证明19项所有原assert调用逐字保留且顺序不变，仅context-size增加上述1项构造检查。`git diff --check` 对这19项退出0。没有声称真实模型或桌面交互已验证。
