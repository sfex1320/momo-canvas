# P19 narrow：窄窗口画布与面板避让

- 工作区：`G:/Project/momo-wt/p19-narrow`；快照基线：`db61845d`。
- 本轮不改 Rust，不启动/重启 MOMO，不读 AppData，不请求真实模型，不提交或推送。
- 所有 QA 服务使用 2280–2299，构建/缓存/临时文件使用 `work/build-cache/p19-narrow/`；Vite 忽略 work、docs、src-tauri。

## 修改

1. `Titlebar.tsx` / `shell.css`：在切换、新建、恢复画布和标签区宽度变化时显示当前标签；不监听横向滚动来强制定位。实测放不下才出现「N 个画布」菜单，复用 PopLayer 和原菜单样式，逐项带图标、当前项打勾；宽窗口隐藏入口。按标题栏和子项实测尺寸收起品牌与 ComfyUI 按钮文字，保留图标与悬停说明。
2. `panelLayout.ts`、`AgentPanel.tsx`、`GalleryDock.tsx`、`SmartCanvas.tsx`、`RunChips.tsx`：由真实面板挂载、卸载及显示/隐藏发出通知，两处重新收集边界再测量；窗口 resize 也重新收集。移除 30 帧查找，不增加轮询或全画布 style/class 观察器。无 window 的组件测试宿主中，通知安全跳过。
3. `AgentPanel.tsx` / `agent.css`：观察实际面板高度，≤700px 从 2 行起步，否则保持 4 行；跟随输入和宽度自适应，最多 6 行后内部滚动，删文后回缩。左侧附件/语音与右侧发送位置不变。
4. 两份 `docs/使用说明/` 同步说明画布菜单、窄标题栏、面板避让与助手输入高度。

## 浏览器验收与实测

`node scripts/test-p19-narrow.mjs`：退出 0，17 项通过。真实 index/App 与真实组件；测试仅显出桌面标题栏的三个窗口按钮与 SysMonitor DOM，原生服务的 isTauri 守卫保留。运行状态由本地 beginTask 注入，没有真正运行模型。首次助手 HTTP 模块请求挂起 40 个 rAF，超过旧 30 帧窗口后才放行；打开前确认没有请求。外部请求全部拦截。

| 项目（1014×551） | 修前 | 修后 |
| --- | --- | --- |
| 标签可见宽度 / scrollLeft | 84.156px / 0 | 237.188px / 116 |
| 第 4 张标签边界 | 451.906–538.391，可见区 185.469–269.625 | 206.438–292.922，可见区 56–293.188，完整可见 |
| 助手挂载后可见画布宽度 | 1014px，未扣面板 | 614px |
| 助手挂载后添加坞 | 293.875–720.125，遮挡 | 93.875–520.125，居中误差 0px |
| 运行状态小窗右缘 / 助手左缘 | 960 / 614px，遮挡 | 606 / 614px，间距 8px |
| 空输入框 | 4 行 / 108px | 2 行 / 60px |
| 输入 10 行 | 不增高 | 156px（6 行），scrollHeight 252px，框内滚动 |
| 清空 / 1600×900 空输入框 | — | 60px / 4 行 108px |

关闭助手后添加坞恢复 293.875–720.125，居中误差 0px；生成记录显示、隐藏后也正确避让与恢复。1600×900 下四个标签全部放得下，不显示菜单，品牌与 ComfyUI 文字保留。双击重命名、Enter、新建、关闭、历史恢复与用户横向滚动均覆盖。

修前独立运行退出 1：4 项通过、13 项失败，复现标签越界、40 帧后懒加载遮挡、输入不增高。修前脚本在新建断言失败后尚未清理该画布，连带导致后续截图出现 5 个画布；正式脚本已用 finally 清理，未将连带失败计作额外产品缺陷。生成记录终态测量改为等待动画 finished，保留居中 ±2px 的原验收要求。

## 相关检查

| 检查 | 退出码与结果 |
| --- | --- |
| 新浏览器测试（最终版） | 0；17/17 |
| `npx --no-install tsc --noEmit` | 0 |
| 指定 G 盘 outDir 的 `npm run build` | 0；自带 tsc 再次通过 |
| `--bundle-check` | 0；544 通过、0 失败、182 动态入口未覆盖、88 部分覆盖 |
| `--family=onboarding --skip-build` | 0；3/3，复用已完成的类型/生产构建门禁 |
| `--family=canvas` 首跑 | 1；10 通过、2 失败（拖动旧夹具超时；聚合入口超时），不算整体通过 |
| canvas 聚合失败项最终复跑 | 1；77 通过、2 缺历史夹具失败、3 需原生快照未执行 |
| 拖动性能独立复跑 | 0；四场景 P95 11.8 / 14.3 / 10.8 / 15.4ms，全部≤16ms；渲染/剪刀/页面错误检查通过 |
| 旧标签关闭/确认/恢复 | 0；聚合入口内真实 10 项通过 |
| RunChips / 运行窗口 / 助手对话 / 助手界面 / 生产包懒加载面板 | 全部 0；详见 `summary.json` 各项命令 |
| `git diff --check` | 0 |

首次 onboarding 命令给的两个端口不足驱动默认12路，被预检拒绝（1），未执行测试；改用 2288–2299 的完整分配后 3 项通过。首次 canvas 家族执行期间补了 Node 通知防护，`productUnchanged=false`，加上原夹具与聚合超时，整体不作为通过；最终版 17 项浏览器、助手 Node 组件、指定构建和相关针对性复跑各自保留独立证据。

## 既有测试修订理由

- `test-board-agent-cold-storage-ui.mjs`：AST 单独提取 BoardTabs，同步 useLayoutEffect、PopLayer 与图标导入，未改原断言。
- `test-canvas-drag-perf-runtime.mjs`：`db61845d` 已有 loadAgentRuns → readAgentLedgerBoards → board.init 的顺序；旧测试先注入60节点，再加载任务，首次初始化会清空夹具。改为先 await initOnce 完成，再注入同一60节点、loaded:true 和对应order。节点数、四场景、订阅/剪刀断言与16ms指标均未修改。
- `scripts/qa/canvas-hotkeys-scopes.mjs`：生产快捷键函数在基线已调用 markViewChange，VM 上下文漏注入该端口，fitView/zoomIn/zoomOut 先抛 ReferenceError 导致覆盖未验收。只补同类 record 端口，保留全部单次调用、长按与完整覆盖断言；全浏览器脚本复跑退出0。
- 新窄窗口测试等待侧栏动画 finished 再测终态，继续使用 ±2px 居中门槛，不通过任意延时或降低阈值处理。

## 未通过与未执行

- `test-agent-feed-known-preflight.mjs`：缺 `work/agent-runs/20261027-autonomy-native-acceptance/run-boot8-before-continuation.json`。
- `test-agent-input-group-policy-continuity.mjs`：缺 `work/agent-runs/20261019-assistant-convergence/parameter-group-chat-live-actual/returned.json`；该脚本其他5项通过。
- 3项需原生快照：`test-agent-design-delivery-lifecycle.mjs`、`test-agent-goal-decision-abandon.mjs`、`test-agent-run-feed-delivery-view.mjs`，按现有驱动标未执行。
- 首次组交互/画布快捷键是页面加载超时；停止全速打包后用原断言复跑，组交互0，快捷键在补齐VM漏端口后0。
- 未修改 `scripts/qa/p18-integ-outside.json` 或 `scripts/qa/p13-integ-policy.mjs`。需主仓核对聚合入口登记仍写 `"blocked":3`，实际脚本输出为 `"notRun":3`；本轮不擅自登记或放宽。

## 改动文件

- `docs/使用说明/MOMO启动与面板加载.md`
- `docs/使用说明/MOMO画布管理-使用说明.md`
- `scripts/qa/canvas-hotkeys-scopes.mjs`
- `scripts/test-board-agent-cold-storage-ui.mjs`
- `scripts/test-canvas-drag-perf-runtime.mjs`
- `scripts/test-p19-narrow.mjs`
- `src/modules/agent/AgentPanel.tsx`
- `src/modules/agent/agent.css`
- `src/modules/canvas/RunChips.tsx`
- `src/modules/canvas/SmartCanvas.tsx`
- `src/modules/shell/GalleryDock.tsx`
- `src/modules/shell/Titlebar.tsx`
- `src/modules/shell/shell.css`
- `src/ui/ComfyLaunchButton.tsx`
- `src/ui/panelLayout.ts`

QA README、汇总JSON、命令日志和四张截图在本目录。完整退出与过程限制见 [summary.json](summary.json)。

现有测试断言没有放宽。`test-board-agent-cold-storage-ui.mjs` 仅同步真实 BoardTabs 新增的 hook、PopLayer 与图标导入，继续使用原关闭确认、存储顺序、失败重试与任务原文保全断言。

## 截图

- [云白 1014×551](narrow-light-1014x551.png)
- [深空蓝 1014×551](narrow-dark-1014x551.png)
- [深邃黑 1014×551](narrow-black-1014x551.png)
- [云白 1600×900](wide-light-1600x900.png)

均为 4 个打开画布、助手已展开、运行状态条存在的真实渲染；本轮逐张视觉检查。四张截图合计 558,920 字节。JSON 保存标签边界、坞居中、面板边界、输入行高、截图大小与每条断言结果。

## 留给主仓/沙箱外

按任务分工未跑整套回归、真实 GPU/ComfyUI/OCR/Python、网络/付费模型及原生桌面人工操作。`test-p13-integration-runtime.mjs` 依赖此 worktree 未携带的拆件真实图，未越界取主仓夹具；应由主仓按既有流程复跑。本轮无需重建 Rust。

## 临时缓存清理限制

已先归档本轮需要的截图、汇总JSON和日志；本目录约 1.45 MiB，低于20MiB上限。

尝试清理本任务缓存时，执行策略拒绝整个递归清理命令（blocked by policy），未执行删除，也未换其他工具、命令或权限绕过。缓存保留在 work/build-cache/p19-narrow，当前文件逻辑大小 0.296 GiB，3433 个文件，0 个链接点。共享 node_modules 及原始夹具未修改。
