# P18-W2 浏览器预览持久化验收

基线：`9410a9e`。工作区：`G:/Project/momo-wt/p18-w2`。未提交、未推送；不改 Rust、依赖或用户 AppData，不启动 MOMO，不调用模型或外部 Agent。

## 实现

- 浏览器改用原生 IndexedDB：数据库 `momo-preview`、对象仓库 `json`，键保持 `momo:${file}:${key}`，值直接结构化克隆；等待事务提交才完成保存。
- `put` 遇到 `DataCloneError` 时按 JSON 语义去除函数等不可序列化字段后重试；配额等其他错误继续抛出。
- IndexedDB 缺键时读取旧 localStorage，在同一个读写事务中确认键仍为空后迁移，提交后才清理未被改写的旧键。迁移失败保留并返回旧数据。读取失败继续返回 `ok:false`，不冒充首次启动。
- 无 IndexedDB / 打开失败时退回 localStorage；没有 IndexedDB 的 Node 桩保留原来的同步写入时点。
- 配额失败经 uiStore 注册的 `pushError` 回调进入报错中心与错误 toast，按存储键去重，成功保存后复位。持久化模块不反向加载 store，避免窄桩打包失败。其它失败仍由原接口 warn / `throwOnError` 处理。
- 「设置 → 网络与备份」底部只在浏览器显示实际后端、退回原因及浏览器支持时的站点空间估算。沿用 `.set-hint`，不改设置结构和原控件位置。
- `persist.ts` 两段 Tauri 分支及 `getStore` 与基线核验相同。

## 修改文件

| 文件 | 内容 |
| --- | --- |
| `src/core/browserStorage.ts` | 浏览器后端、迁移、配额去重、空间估算 |
| `src/core/persist.ts` | 浏览器分支调用适配层，原接口签名不变 |
| `src/core/stores/uiStore.ts` | 注册配额报错回调 |
| `src/modules/settings/tabs/SplitTabs.tsx` | 浏览器存储灰字状态 |
| `docs/使用说明/README.md` | 数据迁移、配额、站点隔离及备份说明 |
| `scripts/test-persist-idb.mjs` | 真实 Chromium API 验收 |
| `scripts/test-persist-preview-runtime.mjs` | 实际画布导图、刷新、错误点击与视觉验收 |
| `scripts/qa/vector-merge.tsx` | 旧矢量夹具通过公开保存函数写入 |
| `scripts/qa/vector-merge.mjs` | 使用任务提供的临时目录与证据目录 |
| `scripts/test-parts-perf-runtime.mjs` | 通过公开函数播种，支持任务缓存目录与 watch 忽略 |
| `scripts/test-parts-recognition-model-runtime.mjs` | 刷新后的持久偏好断言改用公开读取函数 |
| `scripts/test-agent-preferences.mjs` | 补齐真实 `?raw` 资源加载和 React 基础 API，保留所有业务断言 |

## 测试记录

本次指定测试的退出码和实测摘要见本目录 `summary.json`；截图暂存于 `work/build-cache/p18-w2-supplement/preview/evidence/`，清理命令被执行策略拦截。中断和缺夹具不能算通过。

API 验收覆盖结构化克隆、迁移与旧键保留、大值刷新、缺失与读取失败、事务中止、配额去重/复位/throwOnError、三种不可用回退。大值已加强为 7 MiB 随机 ASCII，避免仅验证可高度压缩的重复文字。基线的大值测试实际触发 localStorage `QuotaExceededError`（退出码 1）；新后端该项通过。

实际导入使用 canvas 生成的 `1600×1200` 随机 PNG，文件 `6,606,868` 字节，dataURL `8,809,182` 字符。刷新前后核验活动画布、节点 ID、位置、图片 SHA-256；不通过时保留诊断，不跳过恢复断言。

已检索全部 `scripts/` 的 localStorage 使用。三处真实浏览器 `momo:*` 依赖已改用公开接口，原业务断言保留。Node 桩的四项持久化回归使用无 IndexedDB 环境。`p10d1-save-legacy.mjs` 是历史源码字符串，`test-agent-agui.mjs` 是禁用词静态检查，`local-mcp.mjs` 仅注释提到 localStorage；`test-vector-reference-redraw-editor-ui.mjs` 自有 `localStorage.saved` 是组件宿主，与 `momo:*` 后端无关。

识图偏好运行测试在本工作区实际启动后因缺 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` 返回 1。未从主仓读取、未伪造真实夹具；请 Claude 在主仓补跑 `test-parts-recognition-model-runtime.mjs`。

本轮未运行整套回归、真实 GPU / ComfyUI / OCR / Python / 收费模型或原生 GUI。主仓仍需按集成流程执行整套回归。
