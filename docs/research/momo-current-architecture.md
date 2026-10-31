# Momo 现状审计（2026-10-16）

本报告来自当前源码和命令结果，不把根目录总指令的产品描述当已实现事实。

| 范围 | 真实入口和可复用部分 | 本轮处理/边界 |
|---|---|---|
| 技术栈 | `package.json`：Tauri 2、React 19、TypeScript 5.8、Vite 7、React Flow 12、Zustand 5 | 不增加 Agent 框架、第二套画布或 Python 常驻服务 |
| 画布/工程 | `stores/boardStore.ts` 的 `insertFragment/updateData/snapshot/undo/redo`；`aiWire.applyWirePlan` | 一次撤销事务插入任务图，固定节点 ID；原节点和布局保留 |
| 节点 | `types.ts::NodeKind`、`canvas/nodeCatalog.tsx`、`SmartCanvas` nodeTypes | 实际含文本、图片/视频/音频生成、ComfyUI、角色、分镜、智能合成、导演台等；本轮受控执行只开放已补严格策略的子集 |
| 执行器 | `runner.collectUpstream/runCanvasTaskNode`；`runControl` 全局信号量/AbortController | 单步执行不递归重跑上游；image/video 原严格策略扩到 llmText/comfy，新增写回守卫 |
| 模型 | `settingsStore.resolveModelCard/modelKey/flattenCard`、`services/llm/imageGen/videoGen`、`protoPresets` | 复用现有协议；指定模型失效报错；模型配置变化失效审批 |
| ComfyUI | `comfyStore`、`services/comfy.ts::runComfyTemplate`、同步模块 | 模板和分支 ID 真实引用，源文件不写回。实际配置 127.0.0.1:8909 本轮探活拒绝连接，未自动启动 |
| 视频 | `videoMeta`、`videoEngineCapability`、`directorQueue`、`studio/videoSpec` | 已有远程轮询、首尾/多参考能力依适配器；不能由模型名字推断本机 H3 就绪 |
| 资产 | `assetStore.collect/patchItem`、`assetFiles`、原图库/资产库 | 原 runner 完成收录后返回 assetIds；新 Runtime 记录任务输入/输出与尝试，保留旧资产 |
| 保存/恢复 | `persist.loadJSONChecked/saveJSON`、boardStore 媒体外置化与 saveSeq | 原画布防抖保存约700ms；任务账本独立v1，先落盘再公开状态。两份文件不是跨文件原子事务，恢复须核对固定 ID |
| 原助手 | `agentEngine.agentLoop`、`agentStore` | 原12轮动作循环、聊天/单图编辑与语音保持；聊天不是持久化 DAG |
| 原计划 | `canvasTask`、`CanvasPlanCards/CanvasExecutionCard` | 原三广告分支+选版视频协议不扩宽，避免 Photoshop 专用计划回归 |
| 能力/技能 | `capability` 注册/预算、`skillStore`、`skillEngine` | 复用预算、模型、技能库；新任务只访问可信内置节点工具。外部 MCP 的风险标记不作为自主权限证明 |
| UI | AgentPanel、Thumb、NumberInput、主题令牌、PopSelect | 新入口仍在创作助手内；三模式并存，原横向画布节点不重做 |
| 安全 | 既有 DPAPI 凭证处理、http、compactError | 本轮不解密/复制真实密钥到脚本、Prompt或日志；真实测试采用无密钥本地 Ollama |

```mermaid
flowchart LR
  UI[原创作助手/自主模式] --> P[Planner + 已启用 Skill]
  P --> V[白名单与 DAG 校验]
  V --> S[持久任务/调度器]
  S --> B[Canvas Bridge]
  B --> BS[原 boardStore/撤销]
  S --> R[原 runner 严格单步]
  R --> M[原模型服务/ComfyUI]
  R --> A[原 assetStore/图库]
  A --> Q[文件/规格质检与局部返工]
  Q --> S
```

## 风险与回滚

原工作区有大量用户改动。修改前 Git 状态、构建、关键回归和涉及文件保存在 `work/agent-runs/20261016-agent-upgrade`，不得用 git reset/checkout 清理。新增任务文件为 `agent-runtime.json`，旧 `boards.json/settings.json/canvas-task-plans.json` 无格式迁移。回滚代码只恢复 before 中涉及文件并移除本轮新模块；保留图库与原工程。新增任务不会在软件启动后自动恢复收费调用。

基线 `pnpm build` 通过；旧 runner 测试首项失败定位为 fixture 遗漏 `resolveImageSize` 依赖，补齐隔离宿主后原断言通过，并非凭此修改生产尺寸逻辑。
