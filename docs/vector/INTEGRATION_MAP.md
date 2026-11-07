# VEC-00 接入映射（2026-10-21）

依据：`docs/历史方案/MOMO_Vector_Edit_Codex_Implementation_v1.md` 正文1.1，特别是18节。本专项不替代Agent/绘画任务。

| 链路 | 实际证据 | 复用/边界 |
|---|---|---|
| 入口 | NodeShell.tsx:219 → NodeEditMenu.tsx:112 | 扩展现有矢量入口为编辑面板，保留旧vectorize计算节点兼容 |
| 当前版本 | core/nodeImages.ts → nodePreview.ts | 主图/选中结果同源，不假定results[0]；冻结board/node/src/rev/hash |
| 草稿 | quickElements.ts:23–72、poster/pipeline.ts:33–56 | data中新字段，result:true写草稿不污染撤销；不复用其它草稿槽 |
| 应用 | nodeEdit.ts:33–75、boardStore.ts:1466 | 原位主图写回规则；应用必须活动画布+源版本守卫，historyStep:true独立撤销 |
| 撤销 | boardStore.ts:717/878 | 内存past/future，切画布/重启不持久；派生版本记录另存data，不虚报跨重启撤销 |
| 存储 | boardStore.ts:644 → blobStore.ts:64 → persist.ts:26 | 复用externalize/hydrate与flushBoards；.momoflow不是完整资产备份的等价证明 |
| 原引擎 | runner.ts:1164 → lib.rs:74 → vec.rs | VTracer0.6.5完整管线，保留基线与参数；不修改旧质量阈值 |
| 回评 | vec_score.rs:28/167 | resvg1024回评+RMSE/边缘/Alpha/复杂度；不能代替源尺度轮廓/拓扑/逐字正确 |
| 任务 | runControl.ts beginTask/acquireSlot/endTask | 同一闸门；无独立任务数据库/服务；新worker按任务管理取消 |
| 原生进程 | poster_local.rs:8–63 | 固定程序与任务路径、无窗、超时、取消只杀本任务 |
| UI参照 | LayerEditor/PosterRebuildPanel/QuickElementsPanel | 延迟挂载、既有modal/主题令牌、原图对比、透明/黑白底与像素坐标 |
| OCR | core/poster、poster_local.rs | 后续VEC-10复用，当前不并行重造文字系统 |
| 工具 | rustc/cargo1.95，pnpm现有锁，Python3.14 | Inkvec要求Rust≥1.89；隔离下载/编译，不改全局环境 |

Git原HEAD b8c37a5232e28b423d803567697056566d8e1604；独立索引源码检查点7090666cb6bff18eebf1893ccbb0b96a59ef83dc（1156文件/12322002字节）。真实索引和分支未改变。大量既有M与未跟踪源码均保留。managed worktree以该检查点为基线，根端只按审阅后的专项补丁整合。

前端基线：`pnpm exec tsc --noEmit`通过；`pnpm lint`通过；`pnpm build`通过（原chunk大小/混合导入警告）。构建不证明GUI或发行版通过。

## VEC10实际接入（build12）

`VectorTextControls`→`vectorRebuild/{textPlan,textMask,runner,media,apply}`；`posterLocal.recognizePoster/posterFonts(signal)`复用既有poster任务；共享`types.ts`沿用PosterText；native `vector_text.rs`校验实际字形mask/纯色字底/本机精确字体cmap及SHA，`vector_rebuild.rs`持有同一任务取消、补底图Document与独立live/outline结果。`export.rs`只对live CDR提前拒绝，沿用旧COM隔离。无新NodeKind/数据库/模型中心。候选文字计划冻结，草稿未提交正文不能混入局部重算。字体与OCR可选环境边界见ACCEPTANCE。
