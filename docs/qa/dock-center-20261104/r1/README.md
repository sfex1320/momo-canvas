# 添加坞按可见画布居中 · 2026-11-04

工作区 `G:/Project/momo智能画布`。本轮直接实施，未委派、未启动嵌套 Codex、未提交或推送。仅使用本机隔离浏览器页面与 Vite `[::1]:1430`，未启动、重启或结束 MOMO，未请求模型。浏览器、Vite 缓存与临时文件均在项目 `work/build-cache` 的 G 盘目录。未进行原生 Tauri GUI 验收。

本轮改动（相对于任务开始时的文件副本审查，保留工作树已有改动）：

| 文件和位置 | 改动 |
| --- | --- |
| `src/modules/canvas/canvas.css:1701`、`:1704`、`:1748` | 修改添加坞定位、可用最大宽度和说明注释，移除全部 `--canvas-controls-space` 用法；紧凑断点与条目样式原样保留 |
| `src/modules/canvas/SmartCanvas.tsx:12`、`:388`、`:448`、`:1721`、`:1749` | 添加实际 DOM 测量、外框 ResizeObserver、覆盖面板挂载/显隐及动画结束监听，写入三个内联 CSS 变量；两个 ref 不改变原有 DOM 布局 |
| `scripts/qa/planar-ui.mjs:16`、`:22`、`:41`、`:86` | 保留原验收，加入 1920 宽度、真实 GalleryDock、四种面板组合、生成栏真实展开、最小避让公式、逐项中心命中、动态尺寸/显隐与 zen 检查 |
| `AGENTS.md:3` | 添加日期说明，覆盖 U2“右侧剩余空间居中”的说法 |
| `docs/qa/dock-center-20261104/` | 本说明、截图、原始结果、命令日志与汇总结果 |

没有修改其他 QA 脚本。`.view-ctrl` 保持 `left:14px; bottom:16px`；工具条、生成栏、小地图、坞条目和顺序保持既有实现。

定位在画布局部坐标下计算。令 `V` 为实际可见画布宽度：画布右缘与所有实际可见覆盖面板左缘取最小值，再减画布左缘。助手和图库同时打开时自然扣除较大占用；隐藏或未挂载的面板不占用。令 `C` 为视图条实测右缘，`D` 为添加坞实测宽度，`g=var(--sp-3)`，`m=var(--sp-4)`：

```text
max-width = max(0, V - C - g - m)
left = max((V - D) / 2, C + g)
```

画布、视图条、坞、覆盖面板均使用 `ResizeObserver({box:'border-box'})`，并用 `getBoundingClientRect()` 实测。测量时先将坞放到最小避让处量宽，避免两行网格的 auto 宽度被旧位置限制；同次回调内恢复最终公式位置。没有添加位置动画。1280 紧凑、1100 两行网格和横向滚动兜底规则保留；放不下时逐项滚入验证入口命中。

实测中心偏差（单位 px，正值为相对可见画布中心的最小右移）。light/dark/black 三主题以及生成栏开/关结果一致；0 为严格居中，其余均触发视图条避让。所有组合相对上述公式的位置误差均为 **0px**。

| 窗口宽度 | 面板关闭 | 助手 | 图库 | 两者同时打开 |
| ---: | ---: | ---: | ---: | ---: |
| 1024 | +81.406 | +182.141 | +182.141 | +182.141 |
| 1280 | +182.141 | +182.141 | +182.141 | +182.141 |
| 1440 | +182.141 | +182.141 | +182.141 | +182.141 |
| 1920 | 0.000（严格居中） | +182.141 | +134.781 | +182.141 |

4 宽度 × 3 主题 × 4 面板组合 × 生成栏开/关 = **96 组**，高度均 900。共检查 **1536 个入口中心**，全部可命中；使用滚动兜底的组合逐项滚入再命中。视图条与坞不相交，右侧至少留 `--sp-4`，展开的生成栏不遮坞。动态验收还覆盖坞内边距变化、视图条内边距变化、画布自身宽度变化、助手改宽、图库宽于助手、状态开启但 display:none / visibility:hidden，以及 zen 进入/退出。

| 命令 | 改动前退出码 / 通过数 | 最终退出码 / 通过数 |
| --- | --- | --- |
| `node scripts/qa/planar-ui.mjs` | 0 / 42/42 | 0 / 158/158 |
| `node scripts/qa/ux-audit.mjs` | 0 / 702/702 状态布局（78 状态 × 9 组合） | 0 / 702/702 状态布局（78 状态 × 9 组合） |
| `node scripts/qa/ui-fixes.mjs` | 0 / 7/7 检查组，81 个布局记录 | 0 / 7/7 检查组，81 个布局记录 |
| `node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json` | 0 / 类型检查通过 | 0 / 类型检查通过 |

基线首次冷编译时 planar-ui、ux-audit 均退出 1，原因为本机 Vite 页面导航超时；预热后在生产文件尚未修改时完整重跑，两者均退出 0。初次 ui-fixes 与 tsc 均退出 0。原始日志为 `baseline-*.log`，预热重跑为 `baseline-warm-*.log`，未隐去首次失败。

先增强断言再改生产代码：旧实现得到 **54/150**，新增 96 组定位均失败，退出 1；数据见 [red/results.json](red/results.json)。第一次修复后原有和矩阵检查 150/150 通过；补充动态测试发现默认 content-box 不感知单独内边距变化，得到 156/158、退出 1，见 [resize-border-before-results.json](resize-border-before-results.json) 和 `after-planar-final.log`。随后生产代码改为观察 border-box，保持断言不变，最终 **158/158**、退出 0。最终命令日志为 `verified-*.log`。

最终汇总（含退出码、文件 SHA-256 和每组实测值）：[results.json](results.json)。原始布局与动态检查：[after/planar/results.json](after/planar/results.json)。全量界面审计：[after/audit/after/results.json](after/audit/after/results.json)。原有 UI 回归：[after/ui/browser-results.json](after/ui/browser-results.json)。最终四项命令均退出 0，页面错误均为 0。

已核看原尺寸截图；三主题完整截图均在 `after/planar/`：

- [1440 助手关闭](after/planar/dock-light-1440-关闭.png)、[1440 助手打开](after/planar/dock-light-1440-助手.png)
- [1920 助手关闭](after/planar/dock-light-1920-关闭.png)、[1920 助手打开](after/planar/dock-light-1920-助手.png)

修前相同组合在 `red/`；新增 24 张坞截图覆盖 1440/1920 × 三主题 × 四种面板组合。新增测试全部通过后不再扩大验证范围。
