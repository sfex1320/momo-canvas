# up-s4 背景修复交付与验收

> 2026-11-15 up-s4-fix1 返修已补齐「待确认 / 自动保护」逐块点掉、三色纹理图例、批量选择与原尺重定位。指定四项验收全部退出0，最终结果与变更清单见 [FIX1.md](FIX1.md)。下文黑块保留限制和旧指标是上轮历史记录，以本次 `ui/evidence/result.json`、已更新的 `red-poster-after.png` 为准。

工作区：`G:/Project/momo-wt/up-s1`。保留开始时已经审查接受的 up-s1 未提交改动；本任务不提交、不推送，不启动或重启用户应用，不调用外部编码服务或付费媒体服务。

## 交付

入口：图片 / 生成结果 → 编辑 → 高清 → 背景修复（渐变/纯色）。预览和原尺寸输出均在独立前端 Worker 内执行，桌面版与浏览器预览可用。默认生成有来源连线的新图片并入库；图层组的普通位图成员可选择原位替换，保持原几何、层序和组关系，可一步撤销。

四类模型为纯色、线性渐变、径向渐变和柔光曲面。格网中值估计几何后，以原尺寸错相位采样进行稳健色值精修。模型按稳健残差加复杂度惩罚选择，支持手动类型、颜色节点和线性方向。在线性光空间插值；PNG 8 位输出量化前加入约 ±0.492 级有序抖动，含量化误差不超过一级。纯核心另有浮点与无抖动 16 位采样。

自动保护区、待确认区、Alpha 边缘保护、扩张/收缩、只在背景侧羽化和低强度保留低频明暗已实现。深色字块与无法区分的黑块默认保护。独立背景层可用「仅整层」清掉全部黑块。核心保护区像素逐字节保持指解码后的 RGBA，PNG / Canvas 的原文件精度边界见使用说明。

## 本任务改动文件

| 文件 | 改动 |
| --- | --- |
| `src/core/backgroundFit.ts` | 无 store / DOM 的四模型拟合、实际模型评估、保护与待确认建议、重建、抖动、浮点 / 16 位、SVG 定义导出 |
| `src/core/backgroundRepair.ts` | Worker 客户端、请求取消与实例清理、序列化结果类型 |
| `src/core/backgroundRepairWorker.ts` | Worker 内解码、预览缩放、蒙版标尺缩放、拟合、保护预览、PNG 编码 |
| `src/core/backgroundRepairRuntime.ts` | 原尺寸下游节点 / 图层替换、资产收录、取消与所有权守卫；旧 posterJob 同步 |
| `src/modules/canvas/BackgroundRepairCard.tsx` | 预览、颜色 / 方向 / 类型、前景保护、扩缩 / 羽化 / 强度、确认及取消 |
| `src/modules/canvas/backgroundRepair.css` | 独立卡片布局、三主题令牌、窄窗口 |
| `src/modules/canvas/NodeEditMenu.tsx` | 高清分组增加入口，卡片按需加载；保留 up-s1 的 VOSR 改动 |
| `src/modules/canvas/nodes/ImageNode.tsx` | 一行结果摘要、悬停详情、溯源输入口；手动换图清旧修复说明 |
| `src/core/types.ts` | 可选 backgroundRepair 结果元数据，兼容旧节点 |
| `src/core/derivedOutputFields.ts` | 登记结果字段，避免将其误当用户输入 |
| `src/core/agentRuntime/capabilityCoverage.ts` | 登记新编辑动作及 Agent / MCP 暂未接入的具体原因 |
| `scripts/test-background-fit.mjs` | 合成污染、四类误差 / 选型、权重、前景 / Alpha、两轴色带、16 位与边界检查 |
| `scripts/test-background-repair-runtime.mjs` | 17 项运行桥、旧海报导出、撤销、取消与迟到结果检查 |
| `scripts/test-background-repair-ui.mjs` | 真实 Worker 完整流程、三主题 / 窄窗、图层替换、透明与所有权；支持海报定向复验 |
| `scripts/qa/background-repair.tsx` | 隔离真实编辑菜单 / store / Worker / 资产 / PSD 取层宿主及独立合成夹具 |
| `scripts/qa/background-repair.html` | 界面验收宿主入口 |
| `scripts/run-task-coverage.json` | 仅追加本任务长任务 / 异步入口与归属审计，保留 up-s1 条目 |
| `docs/使用说明/背景修复.md` | 入口、模型、保护、强度、PSD 替换及限制 |

没有修改 Rust、现有本地去噪 / VOSR 服务、账户、共享模型、用户工作流或真实项目数据。上述文件都直接服务于背景修复及其验收，无范围外改动。

## 最终验证

所有子进程 TEMP / TMP / TMPDIR 均显式置于本工作区 `work/build-cache/up-s4/tmp`。浏览器新测试端口为 1564；相关旧测试使用 1567–1569。使用已经安装的依赖，不安装软件。构建使用 runner 配置加载器，产物位于本目录 `dist/`。

| 实际执行命令 | 最终结果 / 退出码 |
| --- | --- |
| `npx tsc --noEmit` | 通过 / 0；第一次发现卡片 PopSelect 属性错误，修正后通过 |
| `npx --no-install tsc --noEmit` | 最终树通过 / 0；`tsc-final.log` |
| `node node_modules/typescript/bin/tsc --noEmit` | 早期独立检查发现相同属性问题 / 1；后续以上最终检查已通过 |
| `node scripts/test-background-fit.mjs` | 12 组指标及全部断言通过 / 0；主协调者独立执行，`fit-final.log`、`independent-fit/metrics.json` |
| `node scripts/test-background-repair-runtime.mjs` | 17 / 17 通过 / 0；主协调者独立执行，`runtime-final.log` |
| `node --check scripts/test-background-repair-ui.mjs` | 通过 / 0 |
| `node scripts/test-background-repair-ui.mjs` | 6 / 6 通过 / 0；真实 Worker，`ui/evidence/final-command.log`、`result.json` |
| `node scripts/test-background-repair-ui.mjs --poster-only` | 核心最后改动后的海报定向复验通过 / 0；`ui/evidence/poster-final.json` |
| `node scripts/test-node-image-editing.mjs` | 展示 / 编辑 / 引用同源回归通过 / 0 |
| `node scripts/test-agent-capability-coverage.mjs` | 16 类可运行节点、21 个编辑动作覆盖通过 / 0 |
| `node scripts/test-capability-meta.mjs` | 63 项通过 / 0；系统词索引 3911 字，原目录未增加提示词 |
| `node scripts/test-run-task-coverage.mjs --write-inventory` | 审计清单生成 / 0，不把清单生成当业务验收 |
| `node scripts/test-run-task-coverage.mjs` | 2163 个异步入口、277 个标记 / 账本、38 个 beginTask、8 类重开映射通过 / 0 |
| `node scripts/test-canvas-psd-layers.mjs` | 当前成员、隐藏层、位置与原生文字等 10 项通过 / 0 |
| `node scripts/test-psd-export-codec.mjs` | 真实 PSD 编码 / 回读 13 项通过 / 0 |
| `node scripts/test-psd-export-ui.mjs` | 真实免费 PSD、18 层表情包、配字说明、失败清理、三主题与窄窗通过 / 0 |
| `node scripts/test-parts-layer-groups-runtime.mjs` | 9 项通过 / 0；交互帧 P95 5.3ms |
| `node scripts/test-enhance-engines.mjs` | 受影响编辑菜单、旧方式、VOSR 与既有高清流程通过 / 0，服务 / GPU 边界为替身 |
| `node scripts/test-node-edit-chroma-runtime.mjs` | 启动退出 1，未执行断言：本 worktree 缺历史 `docs/qa/parts-workflow-20261104/p9b/before/source/src/core/maskCanvas.ts` |
| `node node_modules/vite/bin/vite.js build --configLoader runner --outDir G:/Project/momo-wt/up-s1/work/build-cache/up-s4/dist` | 生产构建通过 / 0，23.34s；新 Worker 打包成功，`vite-build.log` |

构建仅有现有大 chunk 提示；类型检查仅有 npm `store-dir` 环境提示。都不是失败。

中途新发现的问题已修复：懒加载模块标签导入位置、PopSelect / 数值控件可访问属性、局部背景权重未观测颜色节点的外推、自动保护中细纹连接前景导致过度保护。保留了初次失败记录；最终没有未解决的新失败。旧抠色脚本缺历史夹具属于工作区前置条件缺失，没有修改无关测试或降低门槛。

## 误差与真实前端证据

RGB MAE 按 0–255 级计算；四类夹具同时叠加细条纹、黑块、高斯噪声、8×8 压缩块与 5 级量化色带。阈值和实测均在单测中断言。

| 合成背景 | 阈值 | 最终 MAE | 自动类型 |
| --- | --- | --- | --- |
| 纯色 | ≤1 | 0 | solid |
| 线性 | ≤2 | 0.3162 | linear |
| 径向 | ≤2 | 0.3856 | radial |
| 柔光曲面 | ≤2.5 | 0.6355 | smooth |
| 局部背景权重拟合 / 外推 | <2 | 0.3118 | 手动 linear |

真实浏览器完整流程：480×320 红渐变的 MAE **2.68449 → 0.39213**，Alpha 差异 0。前后图为 `ui/evidence/red-gradient-before.png` 与 `red-gradient-after.png`。

核心最后一次改动的真实海报定向复验：**18348 个已知前景像素零变化**，背景 MAE **3.02879 → 1.43639**；前一版为 2.21364，修正后额外改善约 35.1%。前后图 `ui/evidence/red-poster-before.png` / `red-poster-after.png`，细纹基本清除，待确认黑块保留。纯核心保护区外误差另为 **3.4868 → 0.3591**。

三主题、390px 窄窗、保护区、参数修改与图层替换截图均在 `ui/evidence/`。主协调者已查看窄窗和修后图。真实 Worker 的 Alpha / 半透明边缘变化为 0；实际 Worker 在拟合阶段收到取消，以及换源 / 换板 / 删除 / 移动 / 改组 / 层序等 7 类竞争均不交付旧结果、不收录旧资产。

## up-s5 复用合同

`backgroundFit.ts` 没有任何 import，不访问 store、DOM、Rust 或服务。可直接在 Node / Worker 中加载：

- `fitBackground(rgba, width, height, {kind, weights})` → 序列化 `model` 与 `evaluation`。
- `evaluateBackground(...)` → 对已冻结 / 手调模型评估，不再重新拟合。
- `sampleBackground(model, x, y)` → 归一化坐标处的 0–1 sRGB 浮点值。
- `renderBackground(...)` → 有序抖动的 RGBA8；可显式关闭抖动。
- `renderBackground16(...)` → 无抖动 RGBA16；生成背景 Alpha 为满值，原 Alpha 由合成调用方保留。
- `backgroundModelToSvg(model, id)` → 带 `linearRGB` 的 linearGradient / radialGradient 定义；smooth 明确返回 null，不伪造等价 SVG。
- `repairBackground(...)` → 修后像素、保护 / 待确认 mask、实际模型评估与统计。

模型的颜色节点为 `{position, color:'#RRGGBB'}`，方向 / 圆心 / 半径 / 椭圆比基于归一化画板；smooth 系数是可序列化数字数组。离群分布来自原尺寸分层代表样本的估计，不是完整逐像素语义分类。

## 兼容与剩余范围

- 旧画布不迁移、不补造结果；新增元数据是可选字段。缺省节点和已有高清方式沿原行为，up-s1 改动保留。
- 普通图片默认非破坏输出。原位替换只开放真实图层组中的普通位图，SVG / 矢量草稿 / 原生文字 / 配字语义层不开放。
- 采用海报的位图成员同步更新父 posterJob，撤销同时还原；旧海报如有分离审阅门，仍须正常重审。画布 PSD 导出读取当前成员。真实旧导出归属分支已验，字体 / 资源 / Worker 等边界的替身范围写在 runtime 测试中。
- 当前没有手绘蒙版；现有 EditSurface / maskCanvas 的笔刷依赖 inpaint 会话和模型提交，避免把保护语义接进重绘链路。本轮采用用户允许的确定性回退：自动建议 + 扩张 / 收缩 + 仅整层。前景占多数、极低对比或结构相连时仍应逐次检查，独立背景图层更可靠。
- 当前界面交付 PNG8；纯核心 16 位接口不代表已接入 16 位 PNG / PSD 容器。Canvas 对半透明 RGB 的预乘可能舍入，不承诺原始文件压缩字节或隐藏 RGB。
- Agent / MCP 已登记「未接入」：增加 imageEdit 操作还需要同步规划、执行证明和本机任务契约；本任务不增加系统词。矢量结果的实际调整留给 up-s5。
- 没有调用 GPU、ComfyUI、付费模型，也没有打开用户真实 PSD。真实 PSD / TIF 在 Photoshop / Illustrator 等原生软件回开由主仓后续验证；按 worker 约束未跑整套回归或真实夹具 / 显卡重测试。
- 公共 brief 指向的 `docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md` 在本工作区缺失；依据本任务完整规格继续，未伪称已读取。

## 缓存清理

验证结束后尝试清理本轮 dist、Vite / Node 编译缓存与生成的模块，命令在创建进程前被执行策略拒绝，返回 `blocked by policy`。没有任何清理实际执行，也没有换工具或换命令绕过。构建缓存与全部证据暂时保留在本工作区 `work/build-cache/up-s4/`。
