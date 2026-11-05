# P10d2：画布订阅与拖动性能

22 个组件文件的整组订阅已收紧。在相同 60 节点夹具中，未被拖动的这些组件由每实例 121 次渲染降为 0 次；所属组保留 121 次更新。P95 仍高于 16ms，白名单外的 FlowEdge 每条边仍执行 121 次。因此整体性能目标和“所有相关测试退出 0”门禁尚未全部满足。

工作树：`codex/p10d-subs`，HEAD `13ae4fbc78d9b4c392001f6f7b5474beb95153a5`。未提交、未推送；未改 AGENTS.md、blobStore.ts 或 boardStore.ts，保留原有 P10a 改动。未启动/重启 MOMO，未调用真实模型，未写 AppData。只经已提供的 node_modules junction 读取依赖，没有安装、升级或删除依赖。

**测量方法**

隔离 Vite 1432 + Chromium 开发模式，真实 SmartCanvas / onNodesChange。60 个混合节点含 3 个组（普通组、图层组、分镜组），标题栏、调色板、关闭态资产库常驻；另测助手打开并挂载计划卡、任务进度、输入/种子/静态文字/共享输出/组输入控件，以及输入审阅、设计/生产/海报和导演写作控件。额外面板在夹具中隐藏，只统计订阅成本，未改生产代码。

每场景 120 帧 position 更新，另含一次 dragging:false 松手。渲染次数包含松手，所以原值为 121；时间统计只用 120 个帧样本。DevTools onCommitFiberRoot 只统计 PerformedWork 的函数组件，跳过 React 复用的子树；保存每个组件名、每实例路径、挂载清单和原始样本。表中移除被拖节点及其子树，拖成员时移除所属组。

改前通过 Vite 的 QA 插件读取这 22 个原本未修改的组件的 HEAD 源码；其余源码（含已应用的 P10a）使用当前工作树。没有回滚或写入源码。[改前 JSON](drag-before.json) 与 [改后 JSON](drag-after.json) 的夹具哈希完全一致：`245e1af645fbd0ef0e0c6f7be60e27894bb90caa2cd93ca4e3eb9799104c284d`。所有场景均确认 60 节点挂载、至少 120 次画布提交、没有页面异常。

**帧耗时（ms，onNodesChange + flushSync + 布局读取）**

| 助手 | 拖动 | 中位数：前 → 后 | P95：前 → 后 | 中位数下降 |
|---|---|---:|---:|---:|
| 关闭 | 普通节点 | 59.40 → 21.40 | 144.20 → 42.10 | 64.0% |
| 关闭 | 组成员 | 61.35 → 22.05 | 148.50 → 43.30 | 64.1% |
| 打开 | 普通节点 | 62.40 → 21.80 | 144.80 → 41.60 | 65.1% |
| 打开 | 组成员 | 66.15 → 23.10 | 154.30 → 44.70 | 65.1% |

RAF 间隔也保存在 JSON 中。这是带计数 Hook 的开发模式样本，不是原生 Tauri 的 FPS 或完整进程内存峰值。

**组件渲染次数前后对比（助手打开，每实例最大值）**

| 实际订阅组件 | 挂载实例 | 拖普通节点：前 → 后 | 拖组成员：前 → 后 |
|---|---:|---:|---:|
| PromptNode | 8 | 121 → 0 | 121 → 0 |
| MultiAngleNode | 8 | 121 → 0 | 121 → 0 |
| RelightNode | 8 | 121 → 0 | 121 → 0 |
| SceneCompositeNode | 8 | 121 → 0 | 121 → 0 |
| DirectorNode | 8 | 121 → 0 | 121 → 0 |
| GroupNode | 3 | 121 → 0 | 121 → 0 |
| RunningNodes | 1 | 121 → 0 | 121 → 0 |
| CanvasSearch | 1 | 121 → 0 | 121 → 0 |
| CanvasInputReview | 1 | 121 → 0 | 121 → 0 |
| DesignTools | 1 | 121 → 0 | 121 → 0 |
| ProductionPanel | 1 | 121 → 0 | 121 → 0 |
| PosterRebuildPanel | 1 | 121 → 0 | 121 → 0 |
| AssetLibrary | 1 | 121 → 0 | 121 → 0 |
| AtTextArea | 8 | 121 → 0 | 121 → 0 |
| PlanCard | 1 | 121 → 0 | 121 → 0 |
| AgentStaticTextControls | 1 | 121 → 0 | 121 → 0 |
| AgentSharedOutputControls | 1 | 121 → 0 | 121 → 0 |
| AgentSeedControls | 1 | 121 → 0 | 121 → 0 |
| RunMessage | 1 | 121 → 0 | 121 → 0 |
| AgentInputControls | 1 | 121 → 0 | 121 → 0 |
| AgentGroupInputControls | 1 | 121 → 0 | 121 → 0 |
| ShotBiblePinControls | 1 | 121 → 0 | 121 → 0 |

GroupNode 的成员拖动仍使 group-0 渲染 121 次，其余组为 0；成员尺寸、拖动状态、自动排版与贴合算法未改。JSON 保留 esbuild 的函数重命名后缀（例如 GroupNode2），表中按原组件名展示。

按任务给定正则实际查到 24 处（背景描述为 25）：本轮处理 22 个组件文件，剩余 SmartCanvas 保留整组；白名单外 useScenePreview.ts 的 useResolvedScene 仍供编辑器使用，SceneCompositeNode 已改为精确输入版本派生，不再调用该整组订阅 Hook。

**实现与剩余瓶颈**

boardSelectors.ts 用 WeakMap 给 data 原引用编号，生成不含图片字节、position 数值的短签名；输入签名记录上游内容、连接、组成员与实际阅读顺序，包含共用分支与嵌套组。单节点 Hook 只持有签名，避免持有包含无关旧图片的整个节点数组。内容面板使用签名 + useMemo，静态文字/种子/源图等直接订阅原始值；GroupNode 只用 useShallow 订阅本组成员原引用。定位和添加建议参考图的回调读取实时坐标。

共享输出、组输入、文字/种子及导演资料预览保留原来随画布变动失效的行为，通过独立 store 监听完成，不使空闲控件逐帧渲染。29 条回归覆盖内容/连接/嵌套与共用分支顺序、父组绝对顺序、短签名不含大图，以及拖动作废、取消在途读取和卸载退订；新增作废检查先观察到失败，再补监听后通过。

FlowEdge 在 src/modules/canvas/FlowEdge.tsx 中订阅 React Flow 的全部 nodes，每帧重建/读取障碍矩形并计算剪刀落点。32 条边共执行 3872 次（每实例 121 次），NodeWrapper/EdgeWrapper 也持续更新。这是计数所定位的剩余热点；本任务未获准修改 FlowEdge、NodeShell 或 SmartCanvas，未扩大范围。新性能脚本退出 0 表示测量有效、订阅范围计数通过、无页面异常；`passed.p95=false` 明确保留未达标事实，不把它计为 P95 通过。

**验证结果**

| 检查 | 退出码 / 结果 |
|---|---|
| node node_modules/typescript/bin/tsc --noEmit -p tsconfig.json | 0 |
| npm run build -- --configLoader runner | 0 |
| node scripts/test-board-selectors.mjs | 0，29 条通过 |
| node scripts/test-canvas-drag-perf-runtime.mjs | 0，订阅范围通过，P95 未达标 |
| node scripts/test-parts-perf-runtime.mjs | 0，所有原指标与集成边界通过 |
| node scripts/qa/canvas-hotkeys.mjs | 0 |
| node scripts/test-node-feedback-ui.mjs | 0 |
| node scripts/test-hotkeys.mjs | 0 |
| node scripts/qa/group-interactions.mjs p10d2 --verify | 0，真实拖入/脱组/排版/贴合验证通过 |
| 其他发现的相关脚本 | 59 PASS / 15 FAIL / 3 BLOCKED，未全绿 |

构建使用 runner 配置加载器，防止 Vite 向只读 junction 的 node_modules/.vite-temp 写入时间戳配置；build 本身仍为原 package.json 的 tsc && vite build，只有加载器参数不同。日志与退出码见 [build-checks.json](build-checks.json)。

拆件 P10a 回归：11,154,506 字符源 PNG，120 帧 React 提交 0 次，中位数 0.10ms；GC 后堆增加 82048 字节，持久化任务 17944 字节；空闲旧指纹迁移、过期检测、切板和导入等原边界通过。见 [perf-after.json](perf-after.json)。这是对既有 P10a 的回归，不是本轮新增的保存优化。

测试发现清单见 test-inventory.log / selected-tests.json；逐脚本退出码见 [regressions.json](regressions.json)。旧回归固定的主仓路径仅在测试子进程重定向到本工作树；缺失原生快照的脚本直接标记 BLOCKED，没有读取主仓。测试加载器还为旧脚本补 TS 相对扩展解析、Markdown 文本 loader，并将 node_modules/.cache 写入重定向到 G 盘任务缓存；不改断言或生产源文件。

**15 个失败：修改前组件源码复跑同样失败**

对照结果见 [regressions-baseline.json](regressions-baseline.json)，基线使用 git show HEAD 的组件源码，P10a 与其他核心路径保持同一工作树。没有把这些失败当作通过，也没有修改白名单外核心来使旧夹具通过。

| 脚本 | 实际失败原因 |
|---|---|
| test-agent-goal-known-stop-resume.mjs | 旧设计/正文隔离端口缺 assertAgentDesignVariantOutput 等导出 |
| test-agent-group-reference-turn-guard.mjs | 抽取宿主缺 hasPendingAgentComfyParameterUpdate |
| test-agent-input-consumer-discovery.mjs | 原批量预览返回 error，旧断言期望 done |
| test-agent-input-group-integration.mjs | 原断言匹配“衔接”，实际拒绝信息为“原组采用before未接前一有效metadata” |
| test-agent-input-group-policy-continuity.mjs | 缺 parameter-group-chat-live-actual/returned.json 夹具 |
| test-agent-input-turn-signal.mjs | 旧 imageSizePolicy 隔离端口缺 validateAgentImageCount |
| test-agent-nested-group-inputs.mjs | 旧嵌套组断言期望抛错，当前原核心未抛错 |
| test-agent-nested-middle-input.mjs | 旧原函数抽取宿主 Cannot use import statement outside a module |
| test-agent-persistent-conversation-continue.mjs | 旧隔离端口不匹配当前 Zustand/代理等导出 |
| test-agent-shared-output-acquire.mjs | 旧抽取宿主缺 outputRecoveryIntents |
| test-parts-text-vector-runtime.mjs | 缺 p5b/before/contrast-runtime/contrast.json；在此之前的 12 个行为检查已通过 |
| test-prompt-output.mjs | 旧 Ollama 隔离端口缺 ollamaCompletionDiagnostic |
| test-agent-conversation-ui.mjs | 旧 React/default、utils 等隔离端口缺导出 |
| test-agent-feed-cost-consent.mjs | 旧 Flow/runtime 隔离端口缺 applyNodeChanges、recoverAgentCodexTask 等导出 |
| test-agent-feed-known-preflight.mjs | 旧 React 隔离端口缺 default 导出 |

**3 个未执行的原生快照用例**

- scripts/test-agent-design-delivery-lifecycle.mjs：依赖原生快照，worktree 未携带且禁止访问主仓
- scripts/test-agent-goal-decision-abandon.mjs：依赖原生快照，worktree 未携带且禁止访问主仓
- scripts/test-agent-run-feed-delivery-view.mjs：依赖原生快照，worktree 未携带且禁止访问主仓

**本轮文件清单**

| 组件文件 | 实际订阅组件 |
|---|---|
| src/modules/canvas/nodes/PromptNode.tsx | PromptNode |
| src/modules/canvas/nodes/MultiAngleNode.tsx | MultiAngleNode |
| src/modules/canvas/nodes/RelightNode.tsx | RelightNode |
| src/modules/canvas/nodes/SceneCompositeNode.tsx | SceneCompositeNode |
| src/modules/canvas/nodes/DirectorNode.tsx | DirectorNode |
| src/modules/canvas/nodes/GroupNode.tsx | GroupNode |
| src/modules/shell/Titlebar.tsx | RunningNodes |
| src/modules/canvas/CanvasPalette.tsx | CanvasSearch |
| src/modules/canvas/CanvasInputReview.tsx | CanvasInputReview |
| src/modules/canvas/DesignTools.tsx | DesignTools |
| src/modules/canvas/ProductionPanel.tsx | ProductionPanel |
| src/modules/canvas/PosterRebuildPanel.tsx | PosterRebuildPanel |
| src/modules/assets/AssetLibrary.tsx | AssetLibrary |
| src/ui/AtTextArea.tsx | AtTextArea |
| src/modules/agent/CanvasPlanCards.tsx | PlanCard |
| src/modules/agent/AgentStaticTextControls.tsx | AgentStaticTextControls |
| src/modules/agent/AgentSharedOutputControls.tsx | AgentSharedOutputControls |
| src/modules/agent/AgentSeedControls.tsx | AgentSeedControls |
| src/modules/agent/AgentRunFeed.tsx | RunMessage |
| src/modules/agent/AgentInputControls.tsx | AgentInputControls |
| src/modules/agent/AgentGroupInputControls.tsx | AgentGroupInputControls |
| src/modules/studio/scripts/SegmentWriter.tsx | ShotBiblePinControls |

新增公共小工具：src/core/stores/boardSelectors.ts。

新增 QA 文件：

- scripts/test-canvas-drag-perf-runtime.mjs
- scripts/test-board-selectors.mjs
- scripts/test-canvas-subscription-regressions.mjs
- scripts/qa/canvas-subscription-worktree.mjs

既有测试的必要适配：

- scripts/qa/angle-light.mjs
- scripts/qa/group-interactions.mjs
- scripts/test-agent-conversation-ui.mjs
- scripts/test-agent-feed-known-preflight.mjs
- scripts/test-node-feedback-ui.mjs
- scripts/test-parts-text-vector-runtime.mjs
- scripts/test-poster-p9e-runtime.mjs
- scripts/test-parts-perf-runtime.mjs

group-interactions 改读 MOMO_QA_PORT（缺省 1430）与 MOMO_QA_EVIDENCE；node-feedback、poster-p9e、parts-text-vector 的内存 HTTP 服务也改读 MOMO_QA_PORT（缺省 1430），本次均为 1432。angle-light 沿用传入的 G 盘 TEMP/TMP/TMPDIR。两个旧 UI 夹具补 useMemo 选择器端口。已提供的 parts-perf 脚本保留原断言，只补隔离 Vite 配置加载、缓存和证据目录参数；它原先已经读取 MOMO_QA_PORT。

**目录限制与复现**

指定的 G:/Project/momo-wt/tmp/p10d2 被当前沙箱以 EPERM 拒绝，审批策略为 never；本轮改用可写的 G:/Project/momo-wt/p10d-subs/work/build-cache/p10d2-temp。Chromium、Vite、npm 缓存和截图保存在 G 盘工作树任务目录；本证据目录只含 README、JSON 和日志。旧脚本产生的 work/ 中间产物同样仅位于当前工作树，未写主仓。

环境：TEMP/TMP/TMPDIR 为上述实际任务目录；MOMO_QA_PORT=1432；MOMO_QA_NODE_MODULES=C:/Users/96311/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules；需要 Python 的旧脚本传入用户指定的 MOMO_QA_PYTHON。未改变全局账户、配置或系统临时目录。

复现：分别以 MOMO_QA_PHASE=before / after 运行 node scripts/test-canvas-drag-perf-runtime.mjs；顺序运行，避免争用 1432。node scripts/test-canvas-subscription-regressions.mjs 会发现并顺序运行相关现有测试，当前预期因上述历史失败返回 1；--baseline-failures 复跑失败项的修改前组件对照。所有原始样本、错误和具体边界均保留在 JSON/日志中。
