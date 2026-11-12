# P19 keyorder2

基线 `d19bd589`（snap12）。仅修改本工作区；未改 Rust、依赖、账户或外部配置，未提交、推送、启动 MOMO 或发送真实模型请求。构建、缓存与临时文件均在 G 盘本工作区 `work/build-cache/p19-keyorder2`。

## 实现与理由

- `src/core/services/codexOutputSchema.ts` 保留原 `codexKeyOrderSchemaAdapter` 入口，删除全量 `__momo_N_` 前缀。仅识别 anyOf 对象联合共有、必填、各分支均为 const 且至少存在两种值的判别属性；允许同 kind 的多个参数分支重复常量。kind→Kind、action→Action，通用 mode/type/variant 等同样首字母大写，其余属性原名。
- 同一值位置存在 Kind/Action 时，改用可读的 AKind/AAction，仍重名则继续前置 A，不使用编号前缀。兄弟联合、同名子属性、数组元素及同位置固定字面量共同避让；不相关的嵌套名字不影响当前别名。复合 const/enum 的内部键不改名。定义名不变，引用沿原规则拒绝。
- 收到后先解判别字段名，再走原 strict restore。两层原还原逻辑未放宽：可选 null、自由对象 JSON 字符串仍按原规则还原，未知键及 Kind＋kind 冲突保留给原业务校验拒绝。const/enum 补 type 和 uniqueItems 清洗保留。
- `llm.ts` 只在 Codex 结构化路径追加「只输出单行紧凑 JSON，不要缩进或换行」。连续空白达到 400 字符即停止（采用任务指定的“400 个触发”验收边界）；最后非空白后持续只收到空白约 20 秒也停止。首次全空白从首次片段计时；一直无输出、正文后的纯等待不启用此检测。停顿后同一片段包含新正文及少量前导换行时，不误判。
- 循环错误携带 code=`CODEX_STRUCTURED_OUTPUT_WHITESPACE_LOOP`、原文 modelResponseText 和文案「模型输出陷入空白循环，已停止等待」。局部 AbortController 取消桥接，Promise.race 立即返回，不等原生桥先结束，也不取消调用方信号；成功、失败、停止均清理计时器，忽略迟到片段。
- `runtime.ts`、`goalSupervisor.ts` 仅在完整错误契约且用户未停止时先保存 received 原文，再把原错误交既有 invalid 与一次纠错路径。同模型、原预算，不退调用次数；规划准入为 terminal。连续两次无效即停止；即使正文碰巧可解析也不会采用。主动停止、网络断开、真超时和不完整错误契约保留原 unknown 防重语义。

界面无布局变化：错误进入现有任务卡和详细记录，无新增入口、控件或设置，不适用新增三主题/窄窗口截图；指定浏览器回归仍实际运行。同步更新 `docs/使用说明/MOMO自主创作-长任务继续.md` 的自动处理、一次纠正及额度说明。

用户的真实会员通道实测是本次修改依据；本轮只做离线验证，不能据此声称真实空白循环发生率已经降低。

## 每份修改测试的理由

| 文件 | 新契约及保留的强度 |
| --- | --- |
| test-codex-key-order.mjs | 全属性保序改为判别字段优先、普通字段逐个原名；真实规划/未来任务/决定覆盖 116 个判别位置。前缀冲突改为局部别名冲突及 Kind＋kind。新增通用字段、无关嵌套对照、跨分支子对象/数组字面量避让。仍断言完整传输字节、逐字段往返、原计划校验、未知键拒绝和快照独立。 |
| test-codex-strict-adapter.mjs | 最终传输预期统一 sanitize(新适配器 schema)，替换前缀预期并检查普通字段原名。清洗样本只补复合 const/enum 的封闭 properties/required、不手填 type，使实际补 type、最终发送字节、深拷贝和业务 const/enum/default 不变仍可强验证。历史夹具及只读 gate 不跳过，本轮因此未跑完。 |
| test-codex-structured-output.mjs | 非判别 passed 使用原名，增加适配结果逐字节等于原 schema；保留实际完整请求、深拷贝、输入快照、增量及最终字段深等，系统提示预期追加紧凑句子。其他协议及普通对话原断言保留。 |
| test-codex-schema-types.mjs | 改为 Kind/Action 和其余原名，完整发送字节仍等于新适配器经过 sanitize 的结果。保持全节点显式类型、常量/枚举不变、逐字段还原及不兼容回退，并拒绝旧全量前缀。 |
| test-codex-whitespace-loop.mjs（新增） | 真实 chatStream 配流式桥桩和受控时钟：400/399 边界、跨片及片内、20 秒、首片全空白、正文重置、停顿后新正文、紧凑/少量换行输出、桥忽略取消仍快速返回、调用方信号隔离和计时器清理。无 schema 的 Codex、Ollama 不变。 |
| test-agent-planning-output-boundary.mjs | 原断言不放宽。新增 received→invalid、原文/指纹、同模型/schema、调用预算、两错停止、主动停止/网络/超时及缺错误契约负例；真实 chatStream 跨片 400 空白后纠正成功，检查一次桥取消和两个 terminal 准入。 |
| test-agent-goal-decision-correction.mjs | 原断言不放宽。新增同类错误边界、预算不绕过、两次无效停止、原文/反馈保留；真实流式检测贯穿 received→invalid→accepted，检查两次调用和一次交付，无 unknown 待核对。 |

离线 schema 大小对照：同一真实工厂和参数，仅替换字段适配器，规划 61,227→51,093 字符、决定 63,110→52,670 字符；旧前缀出现次数分别 1,126→0、1,160→0。详见 [schema-size-comparison.json](schema-size-comparison.json)。这些是传输开销指标，不代表真实模型性能。

## RED / GREEN

- 新字段契约在旧实现上：key-order 12 通过/10 失败、schema-types 29/1；通用字段及作用域对照在第一版上另复现 23/2，最终均通过。
- 空白检测基线 6/5，缺少取消、计时保护和紧凑提示；“停顿后带换行和新正文”用例另先复现 11/1，修正后 12/0。
- 规划边界 RED 8/3，总控纠错 RED 18/3，均在新增循环归类/纠错处失败；最终含真实流式集成分别 12/0、22/0。
- structured-output 的原名断言先 RED 39/1，最终 40/0。

日志在 schema/、invalid/、logs/；汇总及最终源码哈希见 [summary.json](summary.json)。字母序模拟可证明字段位置，不能替代真实会员通道测试。

## 验收

指定回归 full 全速 12/6、端口 2580–2599、--no-cache；未跑整套业务回归。TEMP/TMP/TMPDIR、npm/Vite 缓存均指本任务 G 盘目录。类型和构建独立执行，回归 --skip-build 避免重复构建。

| 检查 | 退出码 | 结果 |
| --- | --- | --- |
| node scripts/test-codex-key-order.mjs | 0 | 25/25，116 个判别位置 |
| node scripts/test-codex-strict-adapter.mjs | 1 | ENOENT，缺历史只读夹具，未跑完业务断言 |
| node scripts/test-codex-structured-output.mjs | 0 | 40/40 |
| node scripts/test-codex-schema-types.mjs | 0 | 30/30 |
| node scripts/test-codex-whitespace-loop.mjs | 0 | 12/12 |
| 指定 17 个 Agent 脚本 | 0 | 17 通过、0 失败/未执行/缓存命中；44.039 秒；源码未被测试改变 |
| npx --no-install tsc --noEmit | 0 | 通过 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-keyorder2/dist | 0 | 通过，Vite 19.18 秒 |
| node scripts/run-p13-integ.mjs --bundle-check | 0 | 560 通过、0 失败、182 无法静态预检、89 部分覆盖；495.959 秒 |
| git diff --check | 0 | 通过 |

17 项清单及逐项退出码见 [regression-tests.json](regression-tests.json)、[regression-summary.json](regression-summary.json)：planning-* 4 项、planreq-* 4 项、ctx-* 6 项，以及 goalrun-strict-schema、goal-decision-schema、goal-decision-correction，均通过。未改预期失败/排除登记。通过的 Codex 离线检查真实网络及模型请求均为 0。npm 只有继承的 store-dir 配置提醒，Vite 有大 chunk 提醒。

## 未验证、未通过与交接

1. strict-adapter 缺 `work/agent-runs/20261103-codex-runtime/fixtures/codex-run-unlanded-append.json`。现有便携最小摘录不能替代完整原夹具；未读工作区外项目/AppData，未伪造、替代或跳过。需在主仓或补齐相同只读夹具后原样补跑，不登记为预期失败。
2. 需在调试实例用真实 Codex 会员通道反复验证大规划、追加本地放大任务和最后 complete，核对 Kind/Action 顺序、紧凑输出、完成率及出现循环时的一次纠正。本轮未做真实模型、GPU、ComfyUI、OCR/Python或原生 GUI 验收。
3. 删除本轮测试临时 .cjs 的清理在启动前被自动审批拒绝，只返回 `blocked by policy`，无具体原因。未换工具、命令或权限绕过，删除量 0。早期测试在 invalid/ 留下约 32.7 MB 编译文件，后续 bundle 均写 work/build-cache；证据总量仍超过 20 MB，不能标为满足。待清理文件及精确体积见 [cleanup.json](cleanup.json)。应保留日志/结果 JSON，由主仓清理这些临时编译文件和本轮 build-cache；node_modules 和只读夹具保持原状。
