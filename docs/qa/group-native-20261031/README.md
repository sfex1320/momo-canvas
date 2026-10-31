# 普通分组原生实机验收｜2026-10-31

用户明确授权启动软件验收并直接修复。本轮复用已运行的 Windows Tauri/WebView2 隔离实例（PID 12248，identifier `site.jinpengi.momo.clipboardqa-20261031`），恢复窗口并加载最终前端，没有启动第二个 MOMO 或重编译 Rust。正式用户工程使用独立标识，本轮未读写。

## 结果

**原生分组与持久化 46/46 通过，真实换图尺寸变化 3/3 通过，页面异常 0；最终 `pnpm build` 退出 0。**

| 用户操作 | 实际结果 |
| --- | --- |
| 多选后按 G | 建立普通组，宽图和竖图自动分列 |
| 拖入组 | 显示加入高亮，松手成为第三成员；一步撤销还原独立位置，重做恢复入组 |
| Ctrl 单独拖出 | 父组选中时仅移出目标成员，跟随鼠标，父组保持原位；拖动状态清理、撤销重做通过 |
| Ctrl 单击 | 不误脱组或移动 |
| 自动、横向、纵向、两列、三列 | 实际菜单切换、标题与卡片不重叠，各模式的一步撤销及重做通过 |
| 适应内容 | 外框实际收紧，成员全局位置保持；撤销重做通过 |
| 保存后重载 | 通过真实 `flushBoards()` 落盘再刷新，保留归属、位置、外框尺寸、模式与完整图片数据 |
| 替换实际 PNG | 花瓶卡片从 292×350 变为车图 426×240 后仍自动整理；恢复花瓶后也正常 |
| 原隔离实例已有两画布 | 全部节点及连线递归核对无字段变化；仅归档本轮自建的三个中间验收板，保留当前验收板 |

鼠标、键盘和文件输入事件在真正原生 WebView 中经 CDP 执行；Store 用于准备独立测试画布、读取结果，以及调用现有真实落盘接口，没有替换执行器或模拟业务结果。桌面工具用于定位、恢复原生窗口；最终以实际 WebView DOM、Store、落盘重载结果和截图共同核对。

![原生验收窗口](../../../work/agent-runs/20261031-group-native/native-review-ready.png)

## 实机发现并修复的问题

手动移动花瓶并适应后，保存框为 911×545、成员位置约 (590.14,166.83)；重载会恢复成自动位置 (490,84)、框 810×462。最初的“完整测量”布尔保护仍失败。

只读订阅记录确认：加载先读回持久 `measured`（426×240 / 292×350），图片尚未解码时 DOM 又短暂变为 320×60，随后恢复真实尺寸。两阶段都是正数，原 effect 将其当作用户换图，覆盖了手动排列。

最终只改 `src/modules/canvas/nodes/GroupNode.tsx`：复用 `nodeMainImage`、`imageDims`，首次挂载等图片尺寸就绪及两帧渲染后建立基线；初始化期间不重排、不按占位尺寸扩框。之后真正换图仍走原自动排布。Promise/RAF 在卸载时清理，特殊组走原路径。未改 Store、类型、Rust、依赖或全局图像缓存。

## 证据

目录 `work/agent-runs/20261031-group-native/`：

- 最终实际命令 `native-interactions.mjs`、`native-persistence-and-integrity.mjs`、`native-live-resize.mjs`；`accepted-*.log` 与相应退出码均为 0。
- `native-checks.json`：46/46；`native-resize-checks.json`：3/3。
- `root-build-accepted.log` / `.exit.txt`：包含 TypeScript 与 Vite，退出 0，保留现有 chunk 尺寸警告。
- `native-measurement-trace.json`：原生初始占位尺寸造成重排的完整观察；旧失败及各轮源文件快照保留。
- `source-manifest-final.json`、`review-final.json`：Codex 最终独立审查和源码身份。
- `worker-result.md`：Kimi 固定 `kimi-code/k3.1-pro` 的窄修与类型检查。原生验收、视觉核对及最终构建由 Codex 完成。

所有脚本、临时文件、日志及构建沿用 G 盘。未新增图片生成、模型下载、Agent 执行、Rust 构建或发行版打包。软件保留在「分组实机验收 20261031」供查看。桌面输入和截图已停止；当前 Sky API 无结束/释放接口，不能确认主动关闭接管状态。

## Agent、矢量任务与当前进程的关系

这些功能已有代码进入主项目：Agent 在 `src/core/agentRuntime`、`src/core/agentEngine.ts`、`src/modules/agent`；矢量在 `src/core/vectorRebuild`、`src/modules/canvas/VectorRebuildPanel.tsx` 和 `src-tauri/src/vector_*.rs`。也保留了 G 盘隔离开发副本及冻结测试版，例如 `work/agent-runs/20261028-vector-claude-takeover/source` 与 `native-build-r4/out`。目录隔离不等于主产品运行隔离；已经合入的代码共用应用入口和部分画布基础代码。

Agent 当前待办见 [REMAINING_WORK.md](../../agent/REMAINING_WORK.md)：新图文组合完整交付、同目标重载恢复等尚待真实验收。矢量结构化核心报告 `work/agent-runs/20261031-vector-structured/REPORT.md` 明确性能目标未达；后续质量路线见 `work/agent-runs/20261028-vector-claude-takeover/CURRENT-CHECKPOINT.json`，不能认定整体已完成。

开始核对时另有独立矢量 Rust 测试 PID 49056，共用主项目 `src-tauri/target`，与 MOMO 主进程不同。本轮未重启、终止或接管它，未续跑 Agent 或矢量生成，只修改 GroupNode 的初始化时序；MOMO 保持原 PID。未对这些功能作新的完整验收，也不据子目录位置承诺绝对无回归。
