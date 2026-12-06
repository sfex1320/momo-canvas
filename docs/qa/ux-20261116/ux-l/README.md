# ux-l 交付记录

工作区：`G:/Project/momo-wt/ux-l`。未提交、未推送，未启动用户软件，未调用外部编码服务、真实模型或付费服务。内置 Codex 子代理只负责指定布局测试；生产实现、方案和独立检查由主代理完成。构建、缓存、截图与临时文件均在本目录，测试使用 QA 端口 2060–2062。

## 最终行为

左下视图条始终保持 `left:14px; bottom:16px`，删除 `--view-bottom`、raised 状态和上移动画。与完整、居中的添加坞冲突时按实测宽度切换：0 完整；1 收起运行文字；2 再收起适应全部；3 再收起缩小；4 再收起百分比；5 再收起放大和缩放组前分隔线；6 为最小内容仍与居中坞冲突的兜底，左下条内容与 5 相同且原位不动，添加坞从左下条右边缘加 `--sp-2` 起排，在剩余宽度内自身横向滚动；恢复空间后带滞回回到居中。

从第 2 级开始，末尾显示省略号小按钮（`title`/`aria-label` 为「更多」），菜单仅列当前隐藏的功能，每项有图标和中文文字。当前百分比项显示实际值，点击恢复 100%；其他菜单动作沿用原画布回调，快捷键保留。更多按钮宽度为 26px，小于原缩放入口的 35px，计入每级真实宽度，确保第 2 级确实比第 1 级窄。

布局 hook 在绘制前用真实控件的隐藏副本测量 0–5 级自然宽度，副本同步移除，不留重复控件。测量包含更多、分隔线和令牌间距，响应卡片、坞、视图条及字体尺寸变化；百分比更新也触发测量。恢复留 2px 滞回，收窄不等候额外空间。添加坞按钮仍为 60px，保留全部图标和名称；第 6 级按左下条右侧的实际剩余宽度启用坞自身滚动，所有可见入口均不被左下条遮住。判级始终使用完整坞的居中空间，避免贴右后的宽度反馈造成抖动；小地图在两种状态下都按实际坞边界独立避让。

未更改 `.canvas-wrap` 禁用属性、节点工具条或编辑会话条的样式，没有更改节点/画布数据结构，旧画布和旧节点无需迁移。

## 改动文件

| 文件 | 改动 |
| --- | --- |
| `src/modules/canvas/useCanvasDockLayout.ts` | 用各级自然宽度与 2px 恢复滞回替代整条上移，保留坞滚动及小地图避让。 |
| `src/modules/canvas/CanvasViewControls.tsx` | 新的独立视图条组件，逐项隐藏、更多菜单及原动作回调。 |
| `src/modules/canvas/SmartCanvas.tsx` | 仅视图条组件接线、传入当前百分比、移除旧整组缩放菜单状态和闲置图标。 |
| `src/modules/canvas/canvas.css` | 视图条原位与各级可见性，删除旧上移和整组缩放样式；节点工具条/编辑会话规则未动。 |
| `scripts/test-p19-narrow.mjs` | 将旧上移断言改为原位逐级收窄，补菜单/快捷键/位数/滞回/截图，保留原标签和面板检查。 |
| `AGENTS.md` | 仅修改 2026-11-16 和 2026-11-13 两处指定布局条目。 |

## 验证

下表为原 ux-l 轮的检查记录，原源文件 SHA256 在 `review-evidence.json`；补修后的最终结果、截图和 SHA256 见文末 ux-l-fix1 与 `fix1/review-evidence.json`。未跑整套回归，未做原生桌面/GPU或真实服务验收；本次只涉及画布布局和本地视图动作。

| 命令 | 结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| `npx tsc --noEmit` | 无类型错误，仅既有 npm store-dir 提示 | 0 | `tsc.log` |
| `node scripts/test-hotkeys.mjs` | 快捷键纯函数与生产事件路由通过 | 0 | `hotkeys.log` |
| `node node_modules/vite/bin/vite.js build --configLoader runner --config scripts/qa/p18-integ-build.config.mjs --outDir work/build-cache/ux-l/dist` | 生产构建成功，保留既有分块大小提示 | 0 | `build.log`、`production-bundle.json` |
| `node scripts/test-p18-w4-bundle.mjs` | 主包 1,933,616 字节，门槛 2,000,000，余量 66,384；归属和产物字节核对通过 | 0 | `bundle.log` |
| `node scripts/test-run-task-coverage.mjs` | 2202 异步入口、283 长任务标记/账本、43 beginTask 归属及 8 类重开映射通过 | 0 | `coverage.log`、`coverage/` |
| `node scripts/test-run-chips-runtime.mjs` | 32 项通过、0 页面异常；含面板、添加坞、视图条边界和禅模式 | 0 | `run-chips.log`、`run-chips/runtime-results.json` |
| `node scripts/test-p19-narrow.mjs` | 25 项通过，0 失败，0 页面异常，33 张截图 | 0 | `test-worker/final.log`、`test-worker/final/narrow-results.json` |
| `git diff --check` | 通过 | 0 | 最终工作区命令输出 |

布局最终测试使用 `MOMO_QA_PORT=2060`、`MOMO_QA_CACHE=work/build-cache/ux-l/test-worker/browser`、`MOMO_QA_EVIDENCE=work/build-cache/ux-l/test-worker/final`，TEMP/TMP/TMPDIR 固定本目录 `tmp`；运行条检查使用 2062 和独立缓存。Playwright 依赖从已有本机只读依赖目录复用。所有浏览器存储与请求均隔离，不使用真实项目数据。

旧实现红测退出 1，12 项通过/8 项布局失败，记录在 `test-worker/red.log`、`test-worker/red/`，其中旧视图条底距实测为 105px。首轮迁移组件后类型检查发现残留的未使用 import（`tsc-first.log`），清除后最终类型检查通过。首轮新规则浏览器测试 24 通过/1 失败，是鼠标悬停使一个添加入口上浮 3px，被旧测试误判为换行；修正测试先移开鼠标并等待既有 hover 过渡，未更改生产 hover 或放松断言，最终完整复跑 25/25。此轮没有未解决的新失败。

## 尺寸与截图

真实卡片从 2200px 缩到 1100px 再恢复，扫描 1102 个宽度样本，按 0→1→2→3→4→5→6 和反序切换。每级检查可见项、分隔线、固定 left/bottom；补修后所有级别的视图条与坞均不相交，并逐项检查添加坞可见包围盒。每个临界点 1px 往返 10 次无等级抖动。菜单项精确覆盖隐藏项，实际点击和隐藏状态快捷键改变视图，撤销/重做也通过；9%/100%/1000% 真实文字宽度变化可重新收窄与恢复。

本机字体、100% 文字与 1125px 完整坞的观测值如下，仅作测试证据，生产没有这些像素断点：

| 进入级别 | 缩窄时卡片宽度 | 放宽时恢复到该级的卡片宽度 | 视图条宽度 |
| --- | --- | --- | --- |
| 0 | 起始 2200 | 1884 | 354.28125 |
| 1 | 1878 | 1742 | 283.28125 |
| 2 | 1736 | 1724 | 274.28125 |
| 3 | 1718 | 1650 | 237.28125 |
| 4 | 1644 | 1590 | 207 |
| 5 | 1584 | 1494 | 159 |
| 6 | 1488 | 最小宽度以下 | 159 |

- 助手打开、2150 CSS px 卡片：第 0 级，`test-worker/final/ux-l-assistant-card-2150-level-0.png`。
- 助手打开、1620 CSS px 卡片：第 4 级，`test-worker/final/ux-l-assistant-card-1620-level-4.png`。
- 3011×2000 物理像素/150% 缩放，卡片 1583 CSS px：第 5 级，`test-worker/final/ux-l-light-3011x2000-scale150.png`。
- 三主题 × 助手开/关 × 宽/中/窄共 18 张：`test-worker/final/ux-l-{light,dark,black}-{wide,medium,narrow}-assistant-{open,closed}.png`。
- 各级内容和更多菜单：`test-worker/final/ux-l-level-{0..6}.png`、`ux-l-more-menu.png`。

主代理已目视检查 1620px、更多菜单、深空蓝中窗和深邃黑窄窗代表图，其他截图均有实测几何断言。

## 缓存清理

待清理清单在 `cleanup-plan.json`，包括本轮 `dist`、`run-chips-cache`、`test-worker/browser`、`tmp`，共 78,053,457 字节。清理前已核对绝对路径均在本目录、无链接点，共享 node_modules 只读 junction 未触碰；源码只引用可重新生成的测试缓存/临时目录，没有引用本轮测试夹具。

自动审批审查拒绝了 PowerShell `Remove-Item` 清理命令，原因仅为 `blocked by policy`。未执行删除，未换工具或命令重试，释放 0 字节；上述目录暂存。日志、截图、JSON 与本 README 保留。


## 2026-11-16 ux-l-fix1 补修

保留开始时全部 ux-l 未提交改动，仅补最窄一级遮挡。Codex 直接实施并独立运行检查，内置子代理只读审查本次增量；未调用外部编码服务，未提交、未推送。所有新证据位于 `fix1/`，临时目录沿用本目录 `tmp`，QA 端口 2060（窄窗）与 2062（运行条）。

| 本次改动文件 | 内容 |
| --- | --- |
| `src/modules/canvas/useCanvasDockLayout.ts` | 第 6 级从最小左下条右侧加间距起排，按剩余宽度判定滚动；用完整坞居中空间判级并保留 2px 恢复滞回，小地图使用实际坞边界。 |
| `src/modules/canvas/canvas.css` | 新增贴右状态的起点、最大宽度和取消居中变换；原按钮尺寸与高度保留。 |
| `scripts/test-p19-narrow.mjs` | 保留第 1–5 级断言，取消第 6 级重叠豁免；扫描各级可见入口包围盒，三主题验证首项完整命中、末项可达和小地图；仅双方均能完整放下时才比较坞宽。缩放动画按真实视口变换静止等待，保留原 1% 比较阈值。 |
| `AGENTS.md` | 同步 11-16 摘要及 11-13 布局句，明确贴右滚动和恢复居中。 |
| `work/build-cache/ux-l/README.md` | 修正原第 6 级覆盖说明，补本次验收与截图。 |

`SmartCanvas.tsx` 与未跟踪的 `CanvasViewControls.tsx` 保持任务开始时逐字节不变，未回退原 ux-l 改动。布局是即时测量状态，不改节点或画布存储，旧画布与旧节点无需迁移。未跑整套回归、原生桌面或真实服务；本次为浏览器本地布局验收。

| 验证命令 | 结果 | 退出码 | 证据（相对本目录） |
| --- | --- | --- | --- |
| `npx tsc --noEmit` | 通过，仅既有 npm store-dir 提示 | 0 | `fix1/tsc.log`、`fix1/tsc-exit.json` |
| `node scripts/test-p19-narrow.mjs` | 26 通过、0 失败、0 页面错误；37 张截图 | 0 | `fix1/narrow-final.log`、`fix1/narrow-final-exit.json`、`fix1/final/narrow-results.json` |
| `node scripts/test-hotkeys.mjs` | 快捷键纯函数与生产事件路由通过 | 0 | `fix1/hotkeys.log`、`fix1/hotkeys-exit.json` |
| `node node_modules/vite/bin/vite.js build --configLoader runner --config scripts/qa/p18-integ-build.config.mjs --outDir work/build-cache/ux-l/fix1/dist` | 生产构建通过，保留既有分块大小提示 | 0 | `fix1/build.log`、`fix1/build-exit.json`、`fix1/production-bundle.json` |
| `node scripts/test-p18-w4-bundle.mjs` | 主包 1,933,813 字节，低于 2,000,000，余量 66,187；产物字节及按需入口核对通过 | 0 | `fix1/bundle.log`、`fix1/bundle-exit.json` |
| `node scripts/test-run-chips-runtime.mjs` | 32 通过、0 页面错误，含窄窗、面板和坞避让 | 0 | `fix1/run-chips.log`、`fix1/run-chips-exit.json`、`fix1/run-chips/runtime-results.json` |
| `git diff --check` | 通过 | 0 | `fix1/diff-check.log`、`fix1/diff-check-exit.json` |

红测在原生产实现上复现最窄遮挡（15 通过、11 失败，`fix1/narrow-red.log`、`fix1/red/narrow-results.json`）。首轮修后布局断言全部通过，但旧测试还有两项失败（`fix1/narrow.log`、`fix1/after/narrow-results.json`）：1600px 窗口开助手后剩余坞宽应缩到 977px，旧断言仍要求 1125px；高刷新率下 24 帧不足以等完 300ms 缩放动画，F 快捷键读到了中间值。调整测试适用条件与等待方式后最终 26/26 通过，未修改生产快捷键，也未放宽 1% 阈值。原轮通过记录保留；本次最终无未解决失败。

收窄/放宽扫描 1102 个卡片宽度，0→1→2→3→4→5→6 及反序均通过，所有级别的可见添加项不与左下条相交；每个临界点 1px 往返无抖动。1280px 卡片实测：左下条右边缘 182px，添加坞起点 190px（间距 8px），坞可见宽度 1081px；按钮 60×65px、坞高 79px 与原轮一致。滚到最左「图片」完整显示且 `elementFromPoint` 命中，滚到最右完整显示末项；小地图底边 886px、坞顶边 894px，同样保留 8px 间距。更宽时恢复居中，所有主题与助手开关检查通过。

本次最终三主题及菜单截图已逐张目视核对：

- 云白：[第 6 级贴右滚动](fix1/final/ux-l-level-6-scroll-light.png)。
- 深空蓝：[第 6 级贴右滚动](fix1/final/ux-l-level-6-scroll-dark.png)。
- 深邃黑：[第 6 级贴右滚动](fix1/final/ux-l-level-6-scroll-black.png)。
- [第 6 级更多菜单](fix1/final/ux-l-level-6-scroll-more-menu.png)。

最终源码指纹、验证命令退出码、原有两份组件未改的核对及截图清单见 `fix1/review-evidence.json`。本次仅为新建的 `fix1/{dist,narrow-cache,run-chips-cache,npm-cache}` 制定清理，已核绝对路径、无链接点且无源码引用，共 73,997,946 字节；自动审批审查拒绝了 PowerShell `Remove-Item`，原因仅为 `blocked by policy`。未执行删除、未换工具或命令重试，释放 0 字节，产物暂留，见 `fix1/cleanup.json`、`fix1/cleanup-plan.json`；原轮被拒绝的清理目录也未重试。
