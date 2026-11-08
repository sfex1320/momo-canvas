# P16-M 对话模型识图

已扩充 GPT 5 及以后（含版本号、后缀）的自动名单，保留 GPT 4o/4.1 等原有能力及 o1/o3 排除规则，GPT Image 不作为对话识图模型。所有入口共用 chatCaps；不在调用处复制判断。

服务商对话模型行新增带图标的三态 PopSelect：自动、支持识图、不支持识图。自动状态显示实际判断，附灰色短提示。原有协议、添加、拉取、默认、删除、保存控件保留。ModelPicker 的平铺、服务商分组和默认选项备注同步；Codex 会员默认项保留原来的「模型由 Codex 决定」说明。

覆盖保存在 ProviderCard.models.chat.visionOverrides，值为逐模型 boolean；缺省为自动。加载、导入和服务商保存均过滤非布尔、非 chat 与已删除模型的记录；删除或改名清掉原记录。草稿往返、取消、浏览器刷新、去密钥导出和加密包导出/导入均有运行断言。

## 改动文件

- src/core/modelMeta.ts：自动名单、集中覆盖判断、备注。
- src/core/types.ts：仅 RoleSlot 新增可选 visionOverrides。
- src/core/stores/settingsStore.ts：旧配置兼容、导入规整、保存时清理失效记录。
- src/modules/settings/shared.tsx：草稿转换保留并复制覆盖。
- src/modules/settings/tabs/ModelsTab.tsx：逐模型入口、状态、短提示及删除清理。
- src/modules/settings/settings.css：新控件布局与长名收缩，颜色沿用主题令牌。
- src/ui/ModelPicker.tsx：只调整能力备注显示。
- scripts/test-chat-vision.mjs、scripts/test-chat-vision-ui.mjs、scripts/qa/chat-vision.tsx：针对性测试与隔离宿主。
- [使用说明](../../../使用说明/README.md)：原目录没有模型配置说明，因此新建该目录 README。
- 本目录：日志、汇总 JSON 和截图。初始已有的 .cargo/config.toml 本地修改未触碰。

## 实际验收

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| node scripts/test-chat-vision.mjs | 12/12 | 0 |
| MOMO_QA_PORT=1680 node scripts/test-chat-vision-ui.mjs | 7/7 | 0 |
| node scripts/test-codex-default-toggle.mjs | 20/20 | 0 |
| node scripts/test-provider-routing.mjs | 16/16 | 0 |
| npm run build -- --configLoader runner --outDir work/build-cache/p16-m/dist | tsc 与 Vite 构建通过 | 0 |

修改前缺陷回归为 3/12、退出码 1（gpt-6-luna 实测被判为 false）；修改后为 12/12、退出码 0。组件缺陷断言在改 UI 前也以「应显示识图开关：0 !== 1」失败，见 unit-red-summary.json、ui-red-summary.json。默认模型回归首次发现会员默认说明发生多余变化，恢复原说明后原有断言 20/20；未放宽测试标准。

三主题均在 720×820 窄窗口实测：面板宽 452px、scrollWidth 450px，左右边界 254/706px，无文档横向溢出，模型行和下拉按钮均无溢出。另测 1440×1000 常规窗口。长模型名省略显示、悬停保留全名。截图关闭入场动效后捕获，并人工查看关键截图。

| 主题 | 常规窗口 | 三态选项 | 720px 窄窗口 |
| --- | --- | --- | --- |
| 云白 | [截图](light.png) | [截图](light-options.png) | [截图](light-narrow.png) |
| 深空蓝 | [截图](dark.png) | [截图](dark-options.png) | [截图](dark-narrow.png) |
| 深邃黑 | [截图](black.png) | [截图](black-options.png) | [截图](black-narrow.png) |

测试只运行真实设置页、编辑器、选择器、能力判断与配置链路，隔离本地模型注册表、桌面 IPC、持久化或外部网络边界。浏览器使用独立无界面实例，不接管桌面、不启动 MOMO。浏览器 pageerror 与外部网络请求均为 0，真实模型请求为 0。构建日志有动态/静态导入混用、大包及 npm 环境配置警告，构建退出码为 0。

未做原生桌面 GUI、真实模型、GPU/ComfyUI 或整套回归；未提交、未推送。TEMP/TMP/TMPDIR、Vite、浏览器、Node 与 npm 缓存均在本工作区 G 盘任务目录。

清理未执行：删除本轮 work/build-cache/p16-m/ 的操作被自动审批策略拒绝，返回原因仅为「blocked by policy」。未改用另一命令、工具或权限模式绕过。该目录保留 27.13 MiB 构建和测试缓存，源码、测试、日志及截图已保留，共享 node_modules 当前仍为 26 个条目。

## M2：覆盖随 ModelCard 传递（2026-11-08）

本节为上一轮成果上的修正。移除 modelMeta 对 settingsStore 和原有 localGgufStore 的引用，现在仅保留 types 的类型导入，元数据可单独打包运行。ModelCard 新增可选 visionOverride；flattenCard 按实际选中的 chat 模型填入槽位覆盖，resolveModelCard 的节点、默认和回退选择均复用它。false 被明确保留，非 chat 卡片不携带该字段。

chatCaps 的优先顺序：显式传入 slot 时只用该草稿的覆盖（草稿自动不会沿用 card 覆盖）；没有 slot 时读取 card.visionOverride；没有有效布尔覆盖时按名单判断。GGUF 未手动覆盖时由 flattenCard 从本地注册表带出能力，modelMeta 不再访问注册表；注册表尚无记录时保持非视觉。运行卡片是当前能力快照。本次不改持久化 Settings 结构，M1 的槽位迁移和导入导出逻辑保持。

ModelPicker 的备注改为消费 flattenCard；设置页仍显式传入 slot 预览。页面布局、样式、提示与三态入口均保持 M1 已接受版本，shared.tsx、ModelsTab.tsx、settings.css 的 SHA-256 与 M1 记录一致。界面测试继续捕获三主题及 720px 窄窗口，截图位于 [m2/ui](m2/ui/)。

### 本次改动文件

- src/core/modelMeta.ts、src/core/types.ts、src/core/stores/settingsStore.ts、src/ui/ModelPicker.tsx。
- scripts/test-chat-vision.mjs、scripts/test-chat-vision-ui.mjs、scripts/qa/chat-vision.tsx。
- scripts/test-poster-pipeline.mjs：临时打包文件改到 MOMO_QA_CACHE 或 G 盘任务默认目录，避免写只读的 node_modules/.cache；原验收断言未改。
- 本 README 末尾与 m2/ 验收产物；默认目录测试另更新原 unit-summary.json、ui-summary.json 与同名截图。

两个识图测试都自行设置 TEMP/TMP/TMPDIR，支持 MOMO_QA_CACHE 和 MOMO_QA_EVIDENCE；缺省仍为 work/build-cache/p16-m 与 docs/qa/p16/m。界面宿主通过固定 URL 与 HTML 转换提供入口，不依赖缓存的绝对文件 URL。分别以不同的传入 TEMP、默认路径和自定义路径实跑，所有报告中的 TEMP/TMP/TMPDIR 都等于本次 cache。

### chat 卡片来源审查

| 调用路径 | 卡片来源及结论 |
| --- | --- |
| agentRuntime/models.ts 的 agentModelRegistry | 直接调用 flattenCard，已携带覆盖，无需另改 |
| agentRuntime/goalLifecycleHost.ts | exactAgentModel → resolveModelCard → flattenCard，无需另改 |
| canvasTask/context.ts | resolveModelCard，无需另改 |
| agentEngine.ts 聊天、优化、本地范围 | resolveModelCard 或 agentScopedChatSelection 内部的 resolveModelCard，无需另改 |
| quickElements.ts、vectorRebuild/structured/partVision.ts | 对 resolveModelCard 返回值做对象展开，字段保留，无需另改 |
| ModelPicker.tsx | 已改用 flattenCard，不再自行构造缺字段的 chat 卡片 |
| ModelsTab.tsx | 有意使用未保存 slot 进行预览，按草稿覆盖优先规则工作 |
| aiWire、poster/planner、semanticCutout、runner | 均从 resolveModelCard 获取卡片，无需另改 |
| sceneComposite/runtime、studio/directorAgent | 主模型和第二视觉模型均从 resolveModelCard 获取卡片，无需另改 |
| PosterRecognitionControls、VectorPartsStatus | resolveModelCard，无需另改 |

逐文件清单见 [card-sources.json](m2/card-sources.json)。生产代码中剩余的手工卡片预览仅为设置页显式 slot 场景。

### 命令与退出码

| 命令 | 结果 | 退出码 |
| --- | --- | --- |
| node scripts/test-chat-vision.mjs（默认目录） | 15/15 | 0 |
| node scripts/test-chat-vision.mjs（自定义缓存及证据目录） | 15/15 | 0 |
| MOMO_QA_PORT=1680 node scripts/test-chat-vision-ui.mjs（默认目录） | 7/7 | 0 |
| MOMO_QA_PORT=1680 node scripts/test-chat-vision-ui.mjs（自定义缓存及证据目录） | 7/7 | 0 |
| node scripts/test-parts-text-sheet.mjs | 31/31 | 0 |
| node scripts/test-agent-routing.mjs | 28/28 | 0 |
| node scripts/test-image-request-compat.mjs | 19/19 | 0 |
| node scripts/test-poster-pipeline.mjs | 通过 | 0 |
| npm run build -- --configLoader runner --outDir work/build-cache/p16-m2/dist | tsc + Vite 构建通过 | 0 |
| node scripts/test-codex-default-toggle.mjs | 20/20 | 0 |
| node scripts/test-provider-routing.mjs | 16/16 | 0 |
| git diff --check -- src scripts docs | 通过 | 0 |

修复前已实际复现 parts-text-sheet 的 No matching export useSettings，退出码 1，见 [修复前日志](m2/parts-text-sheet-red.log)。新增单元在修改生产代码前为 11/15、退出码 1；新增的卡片传递、纯模块打包、本地能力传递断言发现问题，修复后 15/15。自定义目录首次界面验证另发现绝对文件 URL 漏掉 React 前导代码，宿主已修复，最终默认与自定义目录各 7/7；见 ui-startup-before-fix.json 和最终 ui/ui-summary.json。没有放宽断言，没有给四个点名回归补 useSettings 桩来掩盖依赖。

点名回归无缺夹具等剩余失败。构建有动态/静态导入及大包警告；文字测试的旧桩还报告可选 resolvePartVectorTarget 导出警告，命令退出码均为 0。真实模型请求、界面外部网络请求均为 0；未运行整套回归、原生桌面或 GPU/ComfyUI 验收，未启动或重启 MOMO，未提交、推送。

M2 详细结果与源码摘要见 [summary.json](m2/summary.json)，每条命令的日志均在 m2/。本轮缓存保留供复核；上一轮删除操作已被策略拒绝，本轮没有改用其他删除方式。共享 node_modules 当前仍为 26 个条目，未安装或修改依赖。
