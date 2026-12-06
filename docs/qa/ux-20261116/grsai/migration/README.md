# Grsai 旧协议精确迁移验收

2026-11-16。仅离线脱敏夹具，拦截全部网络；没有读取用户设置或 AppData，没有真实生图。

## 修改范围

- `src/core/grsaiHosts.ts`：导出 `GRSAI_HOSTS`、`isGrsaiHost(baseUrl)`，供迁移和 GPT 图片路由共用精确主机边界。
- `src/core/grsaiProtocolMigration.ts`：按 JSON 字符串转义、对象/数组层级和 mustache 标记定位顶层字段；仅迁移已被 Grsai 主机图片槽引用、POST `{{baseUrl}}/v1/api/generate`、两项皆为字符串字面量且不是 `preset-*` 的图片协议。只替换 `aspectRatio`、`imageSize` 的值，其余字节保持。
- `src/core/stores/settingsStore.ts`：`normalize` 中执行纯对账并保留备份，`init` 在加载出迁移结果时通过既有加密保存入口持久化；导入共用相同路径。新增 `restoreProtocolBackup(protocolId)`。v1 早期导入包的可选图片协议和协议库字段不丢失；普通 v1 图片仍默认为原 OpenAI 路径。
- `src/core/types.ts`：仅本任务的 Settings/default/Legacy 部分新增可选 `protocolBackups`、备份类型及 v1 可选旧协议字段（图片快照区域由主协调单独修改）。
- `src/modules/settings/cfgIO.ts`：导出前再次白名单化、脱敏备份，不改变其他导出规则。
- `scripts/test-grsai-protocol-migration.mjs`：实际加载、存储及导出的 14 组离线测试；使用实际模板渲染函数，不以模拟渲染结果充当验收。

## 默认值与恢复

迁移后的两个值分别为 `{{?aspect}}{{aspect}}{{/aspect}}{{^aspect}}1:1{{/aspect}}`、`{{?resolution}}{{resolution}}{{/resolution}}{{^resolution}}1K{{/resolution}}`。变量为空不会发送空字符串。此处不改服务层变量本身；自动比例的参考图折算由既有 `imageAutoSize` 路径负责，无有效比例时保守回到 `1:1`，分辨率缺省 `1K`。

下次重新加载应用（settings `init`）即可生效；导入配置也执行同样迁移。迁移条目保存在 `settings.protocolBackups`，包含协议 id、时间、原因和脱敏原请求体。没有复制任何鉴权头；body 的 apiKey/authorization/token/password/secret/credential/cookie 等字段，无论字符串、数字、数组还是对象，均脱敏；模板占位可以保留，当前服务商 API Key 字面值也会从副本中移除。导入和导出再次执行字段白名单与脱敏。

恢复调用 `useSettings.getState().restoreProtocolBackup(protocolId)`。仅还原迁移改过的两项，保留用户之后修改的其他字段和当前凭据；`restoredAt` 阻止下次重载重新迁移。脱敏字段本身不会覆盖正在使用的凭据。重复加载不改变迁移结果，也不重复备份。

未加 Grsai 内置预设：新预设会进入既有同名收敛和默认协议自动绑定机制，超出本次修正已绑定协议所必需的范围。

## 测试

所有命令显式设置 TEMP/TMP/TMPDIR 为 `G:/Project/momo-wt/grsai/work/build-cache/grsai/tmp`。

| 命令 | 结果 |
| --- | --- |
| `node scripts/test-grsai-protocol-migration.mjs`（修复前） | exit 1，首条行为断言“比例仍被模板写死”，证明回归能捕获原故障 |
| `node scripts/test-grsai-protocol-migration.mjs`（最终） | exit 0，14/14；结果 `results.json`；缺逗号/尾逗号/对象后多余文本先见红，已拒绝迁移与恢复 |
| `node scripts/test-onboarding.mjs` | exit 0；日志 `test-onboarding.log`，结果 `onboarding/unit.json` |
| `node scripts/test-codex-default-toggle.mjs` | exit 0，21/21，modelCalls=0；日志 `test-codex-default-toggle.log` |
| `node scripts/test-mock-provider-config.mjs` | exit 0；日志 `test-mock-provider-config.log` |

既有设置测试的 CJS 打包会发出已有 `import.meta` 警告，断言均通过。本分组不重复运行主协调负责的类型检查、图片服务及界面测试，不运行整套回归。

覆盖：六比例×三档、空变量合法 JSON、图片条件块不变、键顺序/空白/转义键/其他字面量、嵌套和字符串伪键、重复键拒绝、已用变量不动、非 Grsai 与伪造后缀/路径不动、内置 id/GET/其他地址不动、幂等与恢复跨加载、v1/v2/v3/v4/backup 实际加载并落盘、无关设置深比较、鉴权头不复制、body 多种凭据值脱敏、实际配置导出再次清理伪造字段。

本分组未验证服务商真实接口接受程度或实际 4K 输出，不作此类声明。
