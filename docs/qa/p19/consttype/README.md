# P19 consttype

基线：`4cc00daa97ecf9e7093d0183999bc6241acfa203`（snap10）。本轮只处理 Codex 传输 Schema；界面、业务 Schema、Rust 和其他 worker 负责的文件不改。

## 实施与验收计划

- [x] 在真实链路和独立字面量用例复现缺少 type，保存离线红测。
- [x] 在 `sanitizeCodexOutputSchema` 中按 const/enum 的 JSON 值补 type；保留已有 type、anyOf/$ref 和业务字面量。
- [x] Codex 分支在 strict → keyorder → 清洗/补 type 后，用 `codexOutputSchemaIncompatibility` 及新增显式类型检查再检。
- [x] 对真实规划、未来任务、总控决定、证据 complete、continuation 与全部派生能力验证类型、字面量约束和逐字段往返。
- [x] 运行指定回归、bundle-check、类型检查和构建，记录退出码并审查最终 diff。

## 传输层行为

`src/core/services/codexOutputSchema.ts` 的清洗函数对副本操作。const 按 string / integer / number / boolean / null / object / array 推断；enum 取全部成员类型的去重集合，单种类型写字符串，多种写 type 数组。仅递归 properties、items、anyOf 分支、$defs、definitions；const/enum/default 里的业务对象不当作 Schema。空 enum 和非 JSON 值不猜类型。

`src/core/services/llm.ts` 在 strict 适配和 keyorder 改名之后清洗，再检查完整传输 Schema。若补 object/array 类型后暴露缺少 properties/items 等已有不兼容条件，沿用原先不传 outputSchema 的回退；此时不做未实际使用的 keyorder 还原。没有新增请求、自动重试或模型切换。其他协议继续使用原 Schema。

`scripts/test-codex-schema-types.mjs` 使用真实函数，模型和网络端口全离线隔离；独立遍历 Schema 节点检查缺少 type，另外断言 `codexOutputSchemaTypeIncompatibility`。真实 Host 的纯函数以 AST 提取，避免加载 Store 或原生服务。

## 验证记录

新增测试共 29 项：独立 JSON 字面量类型表、所有支持的递归位置、不改已有类型与字面量、检查器的正反例，以及 23 份真实 Schema 的全节点检查与逐字段往返。派生能力覆盖全部 14 类；规划同时覆盖放大 target 的字符串/像素/印刷分支与 factor 分支。发送入口截获 16 次 Codex 调用，真实网络和原生模型请求均为 0。

下面的数量来自本轮离线夹具，随 manifest、可返工任务及证据行变化，不冒充原真实 run 的 149 个节点。

| Schema | 补齐前缺 type | 补齐后缺 type |
| --- | ---: | ---: |
| 规划 / future（各一份） | 144 | 0 |
| 首轮决定 | 6 | 0 |
| 冻结后决定（含返工分支） | 151 | 0 |
| 带证据决定 | 155 | 0 |
| 14 类派生能力分支合计 | 125 | 0 |
| continuation preview / apply | 6 / 4 | 0 / 0 |
| continuation complete / evidence complete | 1 / 5 | 0 / 0 |

| 命令 | 退出码 | 结果 |
| --- | ---: | --- |
| `node scripts/test-codex-schema-types.mjs`（基线红测） | 1 | 缺少 type，完整用例 1 通过 / 28 失败，真实网络 0 |
| `node scripts/test-codex-schema-types.mjs`（修复后） | 0 | 29/29 |
| `node scripts/test-codex-key-order.mjs` | 0 | 19/19 |
| `node scripts/test-agent-goalrun-strict-schema.mjs` | 0 | 15/15 |
| `node scripts/test-agent-goal-decision-schema.mjs` | 0 | 来源、append、返工、complete 与真实 Host 协议断言通过 |
| `node scripts/test-agent-planning-output-boundary.mjs` | 0 | 6/6；有既有 CJS/import.meta 打包提示 |
| `npx --no-install tsc --noEmit` | 0 | 无 TS 错误；npm 提示现有 store-dir 环境配置将弃用 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-consttype/dist` | 0 | Vite 成功；有大于 500kB 的既有体积提示 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 全速；556 通过、0 失败、182 无法静态预检、89 部分覆盖；耗时 1040439ms |

打包预检共 738 个条目；部分覆盖数量不作为额外通过项累加。新增测试本身的两次实际打包均通过，未发现缺导出导致的打包失败。静态预检不等同业务测试，不能将无法静态预检或部分覆盖的条目标为业务通过。

汇总：[summary.json](summary.json)；类型与往返：[schema-types-summary.json](test-codex-schema-types/schema-types-summary.json)；完整静态覆盖边界清单（省略依赖路径明细）：[bundle-check-summary.json](checks/bundle-check-summary.json)。原始打包报告保留在 `work/build-cache/p19-consttype/bundle-evidence/bundle-check/summary.json`。本目录证据约 6.2MB，低于 20MB；无界面改动，因此无截图。

未修改任何已有测试断言、阈值或预期失败登记；没有新增排除项。新增断言同时要求类型完整、const/enum 精确保留、原业务 Schema 不变、值还原后逐字段相等。

改动文件：`src/core/services/codexOutputSchema.ts`、`src/core/services/llm.ts`、`scripts/test-codex-schema-types.mjs`，以及本目录 README、汇总 JSON 和日志。源文件换行保持 CRLF；不改其他 worker 的文件，不改 Rust，不提交、不推送。

证据均在本目录；所有临时文件与构建产物位于本工作区 G 盘目录。按任务分工没有运行全套业务回归、真实模型、网络、GPU、ComfyUI、OCR/Python、桌面 GUI；需 Claude 在调试实例复验 Codex 会员原失败路径，尤其带证据的 complete。离线通过不等于服务端已经接受真实请求。

## 清理限制

自动审批策略拒绝了清理本轮生成目录的 PowerShell 命令，返回 `blocked by policy`，命令未执行。未换工具、命令或权限模式绕过。`work/build-cache/p19-consttype`、既有测试创建的空缓存目录，以及规划边界测试写到本目录的 CJS 中间产物暂留；释放空间为 0。源码、结果 JSON 和测试日志均已保留。
