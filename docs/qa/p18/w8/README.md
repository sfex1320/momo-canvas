# P18-W8 首次启动向导

基线：`9410a9e`。任务在本工作区由 Codex 本人完成，未派发外部服务或子 Agent，未修改 Rust、AGENTS、全局配置或依赖，未提交或推送。

## 实现

- 居中三步向导：并行只读检测、选择默认生成服务、完成。浏览器 Codex 显示“需要桌面版”；ComfyUI 只做 GET 探活。
- 首次启动自动出现；跳过后刷新不再出现；关于与更新可重开。添加服务商直达新建表单，关闭设置可回向导。
- normalize 覆盖 v1/v2/v3/v4、备份和导入配置。非 Codex 已配置模型或 Codex 成功记录视为完成；全失败记录仍保留引导。仅有成功用量但无 settings 的分支也已覆盖。
- 选择服务时一次写入 chat/image 的复合键默认值，未配置用途保留原默认，Codex 恢复记录沿用既有语义。
- toast、pushError 和多任务完成通知统一提供“打开新手引导”；错误文案保留，多项失败中配置错误不是首项也可打开。

## 改动文件

- `docs/使用说明/MOMO新手引导-使用说明.md`
- `scripts/qa/onboarding.html`
- `scripts/qa/onboarding.tsx`
- `scripts/test-codex-vision.mjs`
- `scripts/test-onboarding-browser.mjs`
- `scripts/test-onboarding-errors.mjs`
- `scripts/test-onboarding.mjs`
- `src/App.tsx`
- `src/core/onboarding.ts`
- `src/core/stores/settingsStore.ts`
- `src/core/stores/uiStore.ts`
- `src/core/types.ts`
- `src/modules/onboarding/OnboardingDialog.tsx`
- `src/modules/onboarding/onboarding.css`
- `src/modules/settings/SettingsDialog.tsx`
- `src/modules/settings/tabs/AboutTab.tsx`
- `src/modules/settings/tabs/ModelsTab.tsx`

另有本目录的汇总 JSON、日志和截图。原有文件保持原换行符。

## 验证结果

所有最终命令退出码为 0。完整命令及计时见 summary.json；测试证据通过 MOMO_QA_EVIDENCE 写入本目录。

| 检查 | 退出码 | 实测耗时 |
| --- | --- | --- |
| test-model-request-scope | 0 | 2.1 秒 |
| test-codex-vision | 0 | 3.0 秒 |
| errors | 0 | 10.0 秒 |
| test-codex-strict-adapter | 0 | 6.8 秒 |
| test-codex-structured-output | 0 | 11.0 秒 |
| test-codex-default-toggle | 0 | 25.4 秒 |
| unit | 0 | 31.9 秒 |
| tsc | 0 | 44.6 秒 |
| browser | 0 | 91.3 秒 |
| build | 0 | 91.0 秒 |
| bundle-check | 0 | 3012.9 秒 |

新单测 12 组、通知出口 4 组、浏览器 7 组。浏览器使用真实 App/设置/表单组件；ComfyUI 响应由 GET 路由桩提供，其余外部请求被阻止。未发送生成请求。三主题（云白、深空蓝、深邃黑）与 390×760 窄窗口已截图并查看。

本次行为实测：首启向导 1 个；跳过后刷新 0 个；从关于页重开、错误 toast 按钮打开均为 1 个；服务商表单保存后，默认对话/绘画分别为“服务商 ID::gpt-5”和“服务商 ID::gpt-image-1”；完成后刷新 0 个。窄窗口弹窗边界及横向溢出断言通过（1px 容差），pageerror 为 0。新增界面没有改动前截图，不虚构性能前值。

## 测试问题与处理

首次迁移测试按预期因缺少 onboarding 字段失败；补齐后通过。边界测试发现“有 Codex 成功用量但无 settings”遗漏，修复后通过。

现有 test-codex-vision 初次打包失败：Ollama 桩缺少 llm.ts 已要求的 ollamaCompletionDiagnostic 导出。vision-baseline-proof.json 证实该测试和 llm.ts 在修补前都与基线相同。只补齐桩导出，未修改任何原断言；复跑退出码 0。新通知测试最初未隔离动态 jobCenter 宿主，补齐隔离后四组通过。初次失败日志和命令保留为 initial 记录。

最初 PowerShell 检查会话没有产生日志，已取消（退出码 1），不计作测试通过；之后以 Node 直接启动相同检查。未更改执行策略或权限。相关测试的 CJS import.meta 警告为既有非阻断提示。

## 截图

- detect-{light,dark,black}.png：检测页三主题。
- services-{light,dark,black}.png：服务选择页三主题。
- complete-{light,dark,black}.png：完成页三主题。
- detect-narrow.png、services-narrow.png：390×760 窄窗口。
- error-action-opened.png：报错动作打开向导。
- provider-form.png：直接进入新建服务商表单。

## 范围与补验

未启动、重启或强杀 MOMO；未读写真实 AppData 用户数据；未自动安装软件或修改 Codex 配置。检测、默认值切换和模型错误均使用隔离数据或桩，未连接真实付费模型、ComfyUI、GPU、OCR/Python。

Claude 在主仓整合后补跑整套回归；桌面端补验 Codex 未安装/未登录/可用三态及真实 ComfyUI 在线/离线。bundle-check 仅验证其可静态覆盖的打包入口，不代表整套业务断言通过。

## 清理

本次编译、Vite 缓存、npm 临时缓存与任务辅助脚本统一在 G 盘 work/build-cache/p18-w8；全部验证结束后清理，保留本目录证据和源码。释放字节与 node_modules 链接点条目核对见 cleanup.json。

## 静态预检覆盖

预检退出码 0，静态通过 154 项，失败 0 项，无法静态覆盖 22 项；通过项中 12 项为部分覆盖。实际耗时 50.0 分钟，明显超过任务说明中的通常耗时。本轮没有降低覆盖、改预检脚本或重跑整轮；仅等待原命令完成。完整明细见 [预检报告](bundle-check/summary.json)。
