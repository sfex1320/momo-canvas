# U2 用户反馈修正 · 2026-11-03

工作区：`G:/Project/momo智能画布`。直接执行，未委派、未启动嵌套 Codex、未提交或推送、未改 Rust、未启动/重启/结束 MOMO 或既有 Vite。浏览器使用既有 `[::1]:1430`，所有临时目录为项目 `work/build-cache/tmp`；npm 缓存继承 G 盘配置。

## 复现与根因

| 问题 | 修前证据与根因 | 修复位置 |
| --- | --- | --- |
| 运行条被移到左上 | `before/canvas-empty-<theme>-<width>.png`：左上 y=62；A1 将 `.view-ctrl` 改为 `top:var(--sp-4)`，底部添加坞仍在整幅画布居中 | `src/modules/canvas/canvas.css:1698`、`:1748`、`:4698` |
| 平面面板信息拥挤、步骤不清 | `before/planar-*.png`：多段说明、灰字步骤无当前标识，宽高输入未使用统一小控件；修前断言当前步骤数为 0 | `src/modules/canvas/PlanarSheetPanel.tsx:39`、`src/modules/canvas/designTools.css:6` |
| 模型下拉被遮挡 | `before/results.json` 的 planar 下拉检查失败，`elementFromPoint` 命中覆盖层；`.design-overlay` 为 1500，`src/styles/base.css:738` 的 `.pop-layer` 为 640。弹窗 document 捕获阶段的 Esc 监听还可能先关闭外层 | `src/ui/PopSelect.tsx:72`、`:111`、`:124` |
| Codex 额度确认 | `confirm-before.log`：Codex 实际调用 confirm/ask=1；平面总稿/单件重绘/重绘拆解在预算闸之外无条件确认；“运行全部”对任意媒体节点无条件确认。全局补查发现助手也有同类确认，`agent-routing-before.log` 复现 Codex ask=1 | `src/core/planarSheet.ts:30`、`elementFlat.ts:36`、`elementSplit.ts:147`、`runner.ts:3228`、`agentEngine.ts:714` |

修前 36 张布局截图在 [before](before/)，修后在 [after](after/)；三主题均为云白/light、深空蓝/dark、深邃黑/black，宽度均为 1024/1280/1440，高度 900。

## 行为与视觉验收

- 视图条恢复 A1 前的 `left:14px; bottom:16px`，保留原胶囊样式。添加坞在右侧剩余区域居中收缩；1024 分两行，1280/1440 单行。生成栏在窄窗口抬高避让。
- 9 组布局逐个验证全部 16 个添加入口边界和中心命中；验证工具条、添加坞、展开的生成栏不相交。A1 几何断言保留并加强为“左下定位 + 不相交”。
- 平面面板为四个编号步骤，最后一步合并“色块清理 → SVG / PDF”。每次恰有一个 `aria-current=step`；已有总稿显示拆件阶段。两预览等高，图片 `contain` 完整展示；空态图标加短句，长说明进入 InfoTip。提示词默认 3 行，可展开为 8 行。
- 模型/目标宽/高均实测 30px。主按钮为“生成平面总稿”；拆件和转换为次要操作，无总稿/运行中/非桌面端按各自条件置灰并有原因。运行状态显示原任务计时、进度文字与取消，关闭仍沿 R1 后台运行。
- 保留提示词默认内容、生成请求、素材收录和结果写回逻辑。`background-run.mjs` 验证关闭平面面板并切换画布后仍完成，结果只写回原画布。
- Codex 三处独立入口、runner 单节点/纯 Codex 全跑、助手生图/编辑均不请求额度确认；API、付费/混合全跑仍确认，拒绝后不执行。真实 `budgetGate` 的付费确认阈值仍生效。

视觉已查看九宫格以及原尺寸截图：[平面面板九宫格](planar-contact.png)、[工具条/添加坞九宫格](canvas-empty-contact.png)。本次视觉素材是隔离夹具，不是收费模型质量验收。

U2 定向检查 **42/42**、36 组布局通过，见 [after/results.json](after/results.json)。A1 全量审计 **78 状态 × 9 组合 = 702 张截图**，页面错误 0，所有几何/溢出/对比度断言通过，见 [u2-after/results.json](u2-after/results.json)。A1 既有 before/after 未覆盖。

## 高层覆盖层完整排查

检索所有 CSS 数值 `z-index > 640`，并补查 TSX 行内 zIndex。统一方案：PopLayer 遍历锚点祖先的计算层级，取至少 640 且高于祖先一层；二级菜单继续高于父浮层一层，调用方指定的更高层级仍保留。Esc 在 window 捕获阶段只消费栈顶浮层，点外部规则保留。移除海报、矢量两处 `body:has(...) > .pop-layer` 补丁，没有新增逐弹窗补丁。

| 覆盖层及来源 | 层级 | 内部下拉/结论 |
| --- | ---: | --- |
| `.design-overlay`，`designTools.css:1` | 1500 | PlanarSheetPanel 含 ModelPicker，真实浏览器打开/改选模型乙/Esc/点外部通过；DesignTools、ProductionPanel、PrecisionCutout 当前只有普通输入和按钮，无下拉 |
| `.le-overlay`，`canvas.css:687` | 1600 | QuickElementsPanel、PosterRebuildPanel、VectorRebuildPanel 均含统一下拉；三个真实面板分别完成打开/选择/Esc/点外部测试，外层保持打开 |
| `.vr-text-mask-dialog > .design-overlay`，`vectorRebuild.css:227` | 1800 | 未找到现有组件使用 `vr-text-mask-dialog` 类；精细蒙版本身无下拉。用真实平面面板把祖先层级设为 1800，父/子菜单实测 1801/1802，选择及分层 Esc 通过 |
| `.codex-console-mask`，`codex-console.css:1` | 1600 | CodexConsole 为模式按钮、文本输入，无 PopSelect/ModelPicker/PopLayer |
| `.lightbox`，`shell.css:316`，App 多个媒体预览 | 700 | 图片/视频/音频/序列预览为媒体和普通按钮，无统一下拉；原生媒体控件不属于 PopLayer |
| `.cm-root`，`canvas.css:4745` | 9999 | ContextMenu 自有菜单/子菜单，无统一下拉 |
| `.sc-transform-menu.pop-layer`，`sceneComposite.css:45` | 10001 | SceneEditor 直接 portal 的对象变换菜单，只有动作按钮，未嵌套统一下拉；保留其自身层级 |
| `.error-dialog-overlay`，`errorNotice.css:5` | 1600 | ErrorDialog 为错误/加载文字和按钮，无统一下拉 |
| `.error-feedback.dialog-error`，`errorNotice.css:9` | 1602 | ErrorNotice 为错误信息和操作按钮，无统一下拉 |
| ComfyLauncherPicker 行内 portal 外壳，`ComfyLaunchButton.tsx:27` | 10000 | 普通候选按钮，无统一下拉；真实平面面板祖先模拟 10000 时父/子菜单实测 10001/10002，选择及分层 Esc 通过 |
| InfoTip 显式 style | 2200 | 自身就是 PopLayer；统一规则取祖先推导值和显式值的最大值，不降低已有设置 |

四个实际面板的下拉截图为 `after/dropdown-{planar,elements,poster,vector}.png`。更高祖先和二级菜单的实际层级断言同在 `after/results.json`。

## 确认点排查结论

| 位置 | 结论 |
| --- | --- |
| planarSheet / elementFlat / elementSplit | 新增严格的 `protocol === codex` 跳过分支，付费原确认原样保留 |
| runner 生图预算确认 | 原有 subscription 预算闸已返回空对象，不会询问 Codex；保留 |
| runner 运行全部 | 改为只有存在非 Codex 的媒体节点时走原确认；真实 runner 测过纯 Codex、付费、混合 |
| runner 视频/音频预算、首尾帧连拍 | Codex 当前只提供 chat/image 槽，无视频/音频订阅生成路由；原付费确认保留 |
| runner 释放本地显存、拼接成片 | 属硬件操作/输出选择，不是 Codex 额度确认，保留 |
| sceneComposite/fusion.ts:68–70、runtime.ts:148–151 | 已传 subscription 给预算闸；Codex 不产生 confirm；无需改文件。21 个 scene 脚本回归通过 |
| SmartCanvas.tsx:574–578 | 是画布导出“是否包含素材”的格式选择，保留 |
| agentEngine.ts:714 | 补查命中的助手额度确认，Codex 生图/编辑均跳过；付费卡仍确认。缺少画幅等规格询问、提示词采用、任务/覆盖审阅保留 |
| 矢量质量门禁、删除等确认 | 未改动 |

## 改动文件

产品文件共 12 个：

- `src/modules/canvas/PlanarSheetPanel.tsx`
- `src/modules/canvas/designTools.css`
- `src/modules/canvas/canvas.css`
- `src/modules/canvas/vectorRebuild.css`（仅层级补丁及对应注释）
- `src/modules/canvas/posterRebuild.css`（仅层级补丁及对应注释）
- `src/ui/PopSelect.tsx`（PopLayer 实际定义在此，仓库无独立 PopLayer.tsx）
- `src/ui/ModelPicker.tsx`（可选 disabled 属性，默认行为不变）
- `src/core/planarSheet.ts`
- `src/core/elementFlat.ts`
- `src/core/elementSplit.ts`
- `src/core/runner.ts`
- `src/core/agentEngine.ts`

`agentEngine.ts` 是允许列表之外的最小额外变更：全局排查实际发现同类确认，最终只改变第 714 行的 if 条件，没有改变生成、编辑、审阅和写回流程。

测试/QA 文件共 13 个：`scripts/test-codex-generation-confirm.mjs`、`scripts/test-agent-routing.mjs`、`scripts/test-quick-elements-runtime.mjs`，以及 `scripts/qa/{planar-ui.mjs,codex-confirm.mjs,run-planar-regressions.mjs,ux-audit.mjs,ux-audit-interactions.mjs,ux-audit.tsx,background-run.mjs,ui-fixes.mjs,angle-light.mjs,quick-elements.tsx}`。

其余产物仅在本证据目录、项目 work/build-cache 和正常前端 dist 中。定向产品 diff 见 [task-review.diff](task-review.diff)，基于任务开始时的当前工作区快照，不把前序未提交改动当作本轮成果。

## 测试夹具更新与首次失败处理

- `test-codex-generation-confirm` 先复现 Codex confirm/ask=1，再修复为 0；付费拒绝分支与真实预算阈值通过。桌面对话 SDK 为隔离桩，不是原生 GUI 点击。
- 助手真实引擎测试先复现 Codex ask=1，修复后 Codex 生图/编辑均为 0，付费均为 1。旧夹具补齐当前宿主字段及隔离接口，未开放额外本地执行/设计回执/任务绑定。
- 快速拆件首次因未设运行库路径退出 1；补设现成运行库后，旧端口 1493 不可用，改为读取 MOMO_QA_PORT。旧夹具缺 boards 记录，且 GPT Image 2 不再支持透明背景，现用 GPT Image 2.5；这两处对齐现有生产守卫，没有放松守卫。
- 快速拆件旧“切画布取消”断言与 R1 冲突，改为断言 3 项继续完成、结果全部写回原画布；停止/换图/版本改变仍断言取消。最终真实组件与隔离协议 **34 项通过**。
- ui-fixes 首次被测试夹具修改引起的 Vite 页面导航中断，退出 1；源码稳定后完整重跑通过，包括 72 组 ComfyUI 几何。
- 新增下拉测试编写期间的选择器歧义已修正；最终 42 项断言全部通过，没有删除业务断言。

## 未验证

- **未验证：原生 Tauri/Windows GUI、真实 Codex/付费模型生成、原生 SVG/PDF 导出。** 浏览器与隔离协议结果不能替代这些验收。
- **未验证：额外的 `py scripts/test-scene-pixels.py`。** launcher 退出 101；宿主 Python 3.14 可执行路径访问被拒绝，测试没有运行，未绕过限制。对应 [scene-pixels.log](scene-pixels.log)。本轮未改像素拟合算法。
- 未运行用户已声明有旧失败的两条 director persistence 脚本；未修改它们的断言。
- 前端 build 完成只更新前端产物，不代表发行版同步或桌面验收。构建保留既有大 chunk 警告。

## 逐条命令与退出码

下面记录最终执行结果；早期失败和补跑说明保留在上文及原始日志中。机器可读清单为 [final-commands.json](final-commands.json)。

<!-- commands:start -->
| 命令 | 退出码 | 日志 |
| --- | ---: | --- |
| `node scripts/test-codex-generation-confirm.mjs` | 0 | [日志](scripts_test-codex-generation-confirm.log) |
| `node scripts/test-background-run.mjs` | 0 | [日志](scripts_test-background-run.log) |
| `node scripts/test-hotkeys.mjs` | 0 | [日志](scripts_test-hotkeys.log) |
| `node scripts/test-vector-rebuild-ui.mjs` | 0 | [日志](scripts_test-vector-rebuild-ui.log) |
| `node scripts/test-vector-rebuild-ui-actions.mjs` | 0 | [日志](scripts_test-vector-rebuild-ui-actions.log) |
| `node scripts/test-vector-rebuild-core.mjs` | 0 | [日志](scripts_test-vector-rebuild-core.log) |
| `node scripts/test-quick-elements.mjs` | 0 | [日志](scripts_test-quick-elements.log) |
| `node scripts/test-quick-elements-runtime.mjs` | 0 | [日志](quick-elements-runtime-retry.log) |
| `node scripts/test-scene-background.mjs` | 0 | [日志](scripts_test-scene-background.log) |
| `node scripts/test-scene-calibration.mjs` | 0 | [日志](scripts_test-scene-calibration.log) |
| `node scripts/test-scene-continuity.mjs` | 0 | [日志](scripts_test-scene-continuity.log) |
| `node scripts/test-scene-drop.mjs` | 0 | [日志](scripts_test-scene-drop.log) |
| `node scripts/test-scene-editing.mjs` | 0 | [日志](scripts_test-scene-editing.log) |
| `node scripts/test-scene-fusion-prompt.mjs` | 0 | [日志](scripts_test-scene-fusion-prompt.log) |
| `node scripts/test-scene-geometry.mjs` | 0 | [日志](scripts_test-scene-geometry.log) |
| `node scripts/test-scene-integration.mjs` | 0 | [日志](scripts_test-scene-integration.log) |
| `node scripts/test-scene-jobs.mjs` | 0 | [日志](scripts_test-scene-jobs.log) |
| `node scripts/test-scene-json.mjs` | 0 | [日志](scripts_test-scene-json.log) |
| `node scripts/test-scene-reconcile.mjs` | 0 | [日志](scripts_test-scene-reconcile.log) |
| `node scripts/test-scene-region-edit.mjs` | 0 | [日志](scripts_test-scene-region-edit.log) |
| `node scripts/test-scene-render.mjs` | 0 | [日志](scripts_test-scene-render.log) |
| `node scripts/test-scene-resources.mjs` | 0 | [日志](scripts_test-scene-resources.log) |
| `node scripts/test-scene-runner.mjs` | 0 | [日志](scripts_test-scene-runner.log) |
| `node scripts/test-scene-runtime.mjs` | 0 | [日志](scripts_test-scene-runtime.log) |
| `node scripts/test-scene-state.mjs` | 0 | [日志](scripts_test-scene-state.log) |
| `node scripts/test-scene-surfaces.mjs` | 0 | [日志](scripts_test-scene-surfaces.log) |
| `node scripts/test-scene-transform.mjs` | 0 | [日志](scripts_test-scene-transform.log) |
| `node scripts/test-scene-viewport-input.mjs` | 0 | [日志](scripts_test-scene-viewport-input.log) |
| `node scripts/test-scene-viewport.mjs` | 0 | [日志](scripts_test-scene-viewport.log) |
| `node scripts/qa/ux-audit.mjs` | 0 | [日志](scripts_qa_ux-audit.log) |
| `node scripts/qa/ux-audit-interactions.mjs` | 0 | [日志](scripts_qa_ux-audit-interactions.log) |
| `node scripts/qa/background-run.mjs` | 0 | [日志](scripts_qa_background-run.log) |
| `node scripts/qa/canvas-hotkeys.mjs` | 0 | [日志](scripts_qa_canvas-hotkeys.log) |
| `node scripts/qa/ui-fixes.mjs` | 0 | [日志](ui-fixes-retry.log) |
| `node scripts/qa/structured-adjust.mjs` | 0 | [日志](scripts_qa_structured-adjust.log) |
| `node scripts/qa/angle-light.mjs` | 0 | [日志](scripts_qa_angle-light.log) |
| `node scripts/qa/planar-ui.mjs` | 0 | [日志](after.log) |
| `node scripts/qa/codex-confirm.mjs` | 0 | [日志](runner-confirm.log) |
| `node scripts/test-agent-routing.mjs` | 0 | [日志](agent-routing-after.log) |
| `npx tsc --noEmit` | 0 | [日志](tsc-final.log) |
| `npm run build` | 0 | [日志](build-final.log) |
| `py scripts/test-scene-pixels.py` | 101（未运行测试） | [日志](scene-pixels.log) |
<!-- commands:end -->
