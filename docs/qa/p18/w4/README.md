# P18-W4：启动按需加载

主包已小于 2,000,000 字节。基线是工作区提供的完整 P18 树 `78e40399db54ad66af686c8937d4b1c4a3ee4bee`，不是 HEAD 的 `9410a9e`。

| 测量项 | 改动前 | 改动后 |
| --- | ---: | ---: |
| 生产主包（未 gzip） | 3,809,669 B | 1,783,698 B |
| 入口及全部静态 JS 依赖 | 4,185,193 B | 2,159,222 B |
| 全部 JS（含 Worker asset） | 8,497,069 B / 98 文件 | 8,546,900 B / 147 文件 |
| 首屏可交互中位数，5 次 | 470.1 ms | 424.4 ms |

主包减少 **53.2%**；首屏静态 JS 减少 **48.4%**；本机首屏可交互中位数减少 **9.7%**。总 JS 增加 49,831 字节，没有把总量变化冒充启动收益。10 个 Worker 相关 JS asset 的文件名、字节、gzip 字节和 SHA-256 前后完全一致。

## 测量方法

生产构建沿用项目 Vite 配置，仅在本轮临时分析配置中启用 hidden sourcemap 和无依赖的 Rollup 统计插件。按压缩后 sourcemap 的映射区间计 UTF-8 字节，未映射包装代码单列；归属总和与最终主包文件大小严格相等。模块静态引用方来自 Rollup module graph。主包、静态依赖闭包、全部 chunk 和 Worker asset 都与磁盘产物核对，没有使用 manualChunks 重新命名主包。

- [主包前 30 模块与全部静态引用方](main-top30.md)
- [完整基线构建分析](before-bundle.json)、[完整最终构建分析](after-bundle.json)
- [基线构建日志](before-build.log)、[最终构建日志](after-build.log)

启动使用本机 headless Chrome、生产 `vite preview`、1440×900 空画布、无网络/CPU 限速。每次使用独立浏览器上下文，无 HTTP 缓存和历史存储；以 `.react-flow__pane` 出现后两个动画帧计时，并实际点击画布确认可交互。前后各 5 次按相同脚本连续执行，发生在其余本轮检查结束后。原始值：

- 改前：554.9、470.1、459.5、462.4、474.8 ms。
- 改后：502.5、449.2、420.2、407.6、424.4 ms。
- 原始资源请求与计时：[改前](before-startup.json)、[改后](after-startup.json)。更早的基线初测中位数 499 ms 保存在 [初测记录](before-startup-initial.json)，没有混入最终比较。

此计时只说明本机浏览器生产预览的空画布启动，不等同原生 Tauri 或所有用户画布的启动时间。

## 加载边界与实际文件

完整源码清单和 SHA-256 见 [changed-files.json](changed-files.json)。本轮 8 个生产文件：

| 文件 | 调整 |
| --- | --- |
| `src/App.tsx` | 创作助手 React.lazy；导演台队列从静态导入改为启动恢复阶段 await import，仍在画布就绪前完成中断恢复。 |
| `src/modules/canvas/CanvasPanels.tsx`（新增） | 按单选节点类型加载生成、ComfyUI、放大、矢量、视频放大参数栏；首次加载后保留挂载，延续原来的隐藏与草稿生命周期。selector 只返回字符串或 null。 |
| `src/modules/canvas/SmartCanvas.tsx` | 使用参数栏加载宿主；批量放大设置和语音快捷键按需导入；静态图片保存改从轻量登记模块导入。 |
| `src/modules/assets/AssetLibrary.tsx` | 仅在打开批量放大设置时加载弹层。 |
| `src/modules/canvas/nodes/SceneCompositeNode.tsx` | 点击编辑合成后才加载 SceneEditor。节点所需样式仍由既有静态 SemanticCutoutCard 引用保留。 |
| `src/modules/canvas/nodes/VectorizeNode.tsx` | 点击迁移入口时才导入 legacy 实现。 |
| `src/core/agentRuntime/canvasAssetRegistration.ts`（新增） | 将静态图片登记的原实现原样移出完整 Agent 桥接层，避免右键保存入口静态带入全部运行账本。 |
| `src/core/agentRuntime/canvasBridge.ts` | 保留原登记 API 的 re-export，内部 schema 使用显式导入。 |

入库实现从 schema、请求快照、防重 Map 到实例及导出逐字符核对未变（统一换行符后比较），见 [移动审计](registration-move-audit.json)。原有可恢复任务仍按原启动链读取，不以关闭助手为理由推迟任务恢复。`capability/index.ts` 没有导入 builtin，注册副作用仍留在真实消费方；动态助手入口就绪前内置能力已全部注册。

拆件重绘/海报面板本体已经处于原有 LayerEditor 按需入口，因此没有重复修改。未修改任何面板内部业务实现、Worker、既有动态 import、`vite.config.ts`、Rust、依赖或全局设置。新增加载提示使用原 `role="status"` 和 `.gp-hint`。使用说明见 `docs/使用说明/MOMO启动与面板加载.md`。

## 最终验收与退出码

| 命令 / 检查 | 退出码 | 结果与边界 |
| --- | ---: | --- |
| 前后 `npm run build -- --config … --configLoader runner --outDir …` | 各 0 | 使用同一分析配置；构建日志见上。Vite 原 500 KB chunk 提示保留，没有调整告警阈值。 |
| `node scripts/test-p18-w4-bundle.mjs` | 0 | 主包硬门 <2,000,000 B、首屏静态模块排除、全部 JS 产物字节、sourcemap 归属总量核对。基线运行该门为预期失败 1。 |
| `node scripts/test-p18-w4-startup.mjs before / after` | 各 0 | 同一时段各 5 次；控制台错误 0，实际画布点击通过。 |
| `node scripts/test-p18-w4-panels.mjs` | 0 | 14 项：助手、9 类参数栏、合成三主题、画布批量放大；另含窄窗口及参数草稿重选保留。 |
| `node scripts/test-p18-w4-panels.mjs --extra` | 0 | 资产库批量放大首次加载。两份记录合计 15 项，控制台错误 0；仅离线 GET 探活，无生成提交。 |
| `node scripts/test-p18-w4-registration.mjs` | 0 | 真实 AgentPanel 动态入口：注册表单独加载 0 项，打开助手后 39 项；首条消息前可用、再次打开不重复注册。 |
| `node scripts/test-agent-routing.mjs` | 0 | 原断言全部通过。仅补 Node 测试宿主缺失的 `document.querySelector` 空画布接口，未改任何断言或生产路由。 |
| `node scripts/test-agent-capability-coverage.mjs` | 0 | 15 类可运行节点、17 个编辑动作覆盖。 |
| `node scripts/test-agent-static-registration-durable.mjs` | 0 | 原真实临时 FS/JSON 的 8 项测试通过；脚本只调整被测实现位置，断言未变。 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | full / 8 槽；159 项通过、0 失败、22 项不支持静态还原、12 项部分覆盖。实际耗时 2,077,916 ms。只静态链接，不执行业务断言或真实 OCR/GPU/模型。 |
| `npx tsc --noEmit` | 0 | 无类型错误。 |

静态预检完整报告见 [bundle-check-summary.json](bundle-check-summary.json)，未覆盖入口没有记作通过。各项实际记录汇总见 [summary.json](summary.json)。

两个原有测试仍失败，均在指定 BASE_TREE 的隔离源码上复现相同失败，没有改快照或放宽断言：

- `test-capability-meta.mjs`：退出 1。描述快照预期 hash 为 `f3040c…`，基线和改后实际均为 `82f9d5…`；ID 集合一致。见 [本轮日志](capability-meta.log)、[基线日志](baseline-capability-meta.log)。
- `test-director-capability-project-scope.mjs`：退出 1。原 Node 构建宿主没有 `.md?raw` loader，链接失败。见 [本轮日志](director-capability.log)、[基线日志](baseline-director-capability.log)。

原路由测试的初次缺 DOM 失败及其基线复现保留在 [初次日志](agent-routing.log)、[基线日志](baseline-agent-routing.log)；补齐隔离宿主后标准命令的最终通过日志为 [agent-routing-final.log](agent-routing-final.log)。

## 截图与复现

每个被拆分面板都有截图，索引见 [panels.json](panels.json) 和 [panels-extra.json](panels-extra.json)。三主题及窄窗口：[云白](panel-scene-light.png)、[深空蓝](panel-scene-dark.png)、[深邃黑](panel-scene-black.png)、[800×720](panel-scene-narrow.png)。[改前首屏](before-startup.png)、[改后首屏](after-startup.png)。

复现分析构建时，把本目录的 `analysis.config.mjs` 复制到 `work/build-cache/p18-w4/analysis.config.mjs`，设置 `MOMO_W4_BUNDLE_REPORT` 为本工作区的 `docs/qa/p18/w4/after-bundle.json`；TEMP/TMP/TMPDIR 和 npm cache 均指向 `work/build-cache/p18-w4`，再执行：

```powershell
npm run build -- --config work/build-cache/p18-w4/analysis.config.mjs --configLoader runner --outDir work/build-cache/p18-w4/after/dist
node scripts/test-p18-w4-bundle.mjs
node scripts/test-p18-w4-registration.mjs
node scripts/test-p18-w4-panels.mjs
node scripts/test-p18-w4-panels.mjs --extra
node scripts/test-p18-w4-startup.mjs after
```

预览端口仅 1600、1601；预检计划范围 1600–1609。无新依赖、无 AppData 读写、无付费模型请求、未启动/关闭/重启 MOMO、未提交或推送。未跑完整集成回归或原生桌面 GUI；合并后由主仓补整体整合回归及原生首次打开面板冒烟。上述两个旧测试的宿主/快照需主仓另行核对。

收尾时尝试清理本轮的 `baseline`、`baseline.tar`、`baseline-extra.tar` 和 `registration` 临时副本/编译文件。自动执行策略在命令运行前拒绝递归清理（`blocked by policy`），没有换工具或命令重试；这些文件与生产构建保留在 `work/build-cache/p18-w4`，由合并方统一清理。
