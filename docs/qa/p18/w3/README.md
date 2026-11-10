# P18-W3 验收记录

模型选择器悬停显示默认或指定状态、服务商和完整模型名；失效项说明实际回退。设置页按可用宽度排列默认模型，生图工具栏允许模型名伸展。矢量面板仅修改对象数量说明的字符串插值。

## 浏览器测量

使用隔离浏览器、合成服务商和真实 React 组件，没有读取用户配置或发起真实模型请求。三主题及 720px 窄窗口截图保存在本目录，分别以 `settings-`、`generation-`、`vector-` 开头。

在 1440px 视口和相同测试卡片宽度下，通过临时恢复旧 CSS 规则比较：设置默认模型触发器由 109.6px 扩至 220px；生图工具栏触发器由 246.9px 扩至 316.3px。详见 [picker-ui.json](picker-ui.json)。

悬停使用浏览器原生 `title`，Playwright 的页面截图不包含系统绘制的原生提示气泡；测试对悬停目标的完整 `title` 作了 DOM 断言，值记录在 JSON。矢量说明通过真实勾选验证对象数 1、选中数从 1 变 0，并截图说明浮层。

## 检查

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| `test-codex-default-toggle.mjs` | 0 | 21/21；含默认、指定、分组、失效和服务商不再提供该用途的名称 |
| `test-p18-w3-picker-ui.mjs` | 0 | 4/4；真实组件、三主题、窄窗口及无外部请求 |
| `test-vector-rebuild-ui-actions.mjs` | 0 | 25/25；含真实对象数量变化 |
| `test-agent-canvas-execution-chat-ui.mjs` | 0 | 临时副本只改固定证据输出路径 |
| `test-agent-conversation-ui.mjs` | 1 | esbuild 测试宿主未配置 `.md?raw` 加载器，Skill 文本导入无法打包 |
| `test-agent-preferences.mjs` | 1 | 同上，未修改断言 |
| `test-poster-recognition-controls.mjs` | 0 | 临时副本只将 `node_modules/.cache` 输出改到本任务缓存 |
| `test-provider-routing.mjs` | 0 | 使用隔离网络和持久化桩 |
| `test-no-native-select.mjs` | 0 | 全仓 JSX 原生下拉扫描 |
| `npx tsc --noEmit` | 0 | 最新代码 |
| `git diff --check` | 0 | 无空白错误 |
| bundle-check | 1（中止） | 资源争用下单项耗时数分钟，整项未完成；需在主仓重跑，不计通过 |

初次矢量回归中新增测试的定位器误命中另一折叠区；修正测试定位后，独立复验及完整 25 项重跑均通过。原始测试输出与缓存位于 `work/build-cache/p18-w3/`。

全局搜索只有音色说明中的 `{{voice}}` 字面模板占位符需保留；没有发现其他需要修正的同类 JSX 插值。`PopSelect` 中调用者显式传入的 `triggerTitle` 仍优先，其他模型名称下拉通过当前选项文本获得悬停提示。

`docs/qa` 的截图和 JSON 按项目 `.gitignore` 被忽略；合并到主仓时如需保留证据，应从本工作区复制本目录。
