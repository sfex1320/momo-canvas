# P19 排版组件验收

命令：`node scripts/test-agent-p19-layout-ui.mjs`，`MOMO_QA_PORT=1915`，`MOMO_QA_EVIDENCE=docs/qa/p19/layout/ui`。TEMP/TMP/TMPDIR 与 Vite 缓存均位于本工作区 `work/build-cache/p19-layout/ui`。最终退出码 **0**，浏览器页面错误与外部请求均为 **0**。

夹具含三套「外层 layout 组 → 同名内层 layout 组 → 成员」和两个只装过程记录的旧「其他」组。后图调用真实 `planSemanticCanvasLayout` 和 `materializeWorkbenchTransaction`：8 组收敛为 3 组，保留三个内层组 ID，无嵌套组，两个过程记录仍保留且无父组；原图位于左列，放大与矢量位于右列上下排列。

真实渲染组件：`GroupNode`、`NodeShell`、ReactFlow。节点缩略图为本地内存 SVG；未初始化用户工程、AppData、模型或桌面。组件宿主固定排版快照并隔离组挂载期自动 fit，以便截图和测量直接验证排版器产出的几何。截图通过真实 ReactFlow `fitView` 适配；窄窗口时显式重新适配两个示例画布。

| 实测 CSS 像素 | 旧夹具 | 修复后 |
| --- | ---: | ---: |
| 组头高度 | 46 | 46 |
| 成员标题高度 / 上伸量 | 24 / 30 | 24 / 30 |
| 成员标题上缘距组头下缘 | -21（重叠） | 27 |
| 成员工具条显示态上伸量 | 未测显示态 | 46 |
| 悬停成员工具条距组头下缘 | 未作原始门禁 | 11 |

上内边距为 104px。最终测试同时断言静态标题与显示态工具条距组头至少 6px；普通组的 Ctrl 提示默认隐藏，悬停可见，选中并移开鼠标后仍可见。三主题实际背景/文字令牌不同；390px 窄窗口无页面横向溢出。详细尺寸与分区坐标见 [summary.json](summary.json)，修改前浏览器实测见 [baseline-measurements.json](baseline-measurements.json)。

截图均已人工查看，三主题每张包含同一夹具排版前后：

- [云白](light-before-after.png)
- [深空蓝](dark-before-after.png)
- [深邃黑](black-before-after.png)
- [390px 窄窗口](light-narrow-before-after.png)

首轮最终测试退出 1：hover 后立即读取带过渡动画的 opacity，读到 0，详见 `first-run-hover-transition-failure.json`。修正驱动为等待实际 computed opacity 到 1 后再执行原可见性断言；未修改生产源码、布局阈值或降低标准。随后同命令退出 0。基线 `--measure-only` 退出 0。

未执行原生桌面交互、真实模型、真实网络或整套回归。
