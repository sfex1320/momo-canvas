# P13-W5：色板分析不阻塞主线程

2026-11-06 续修。指定测试、tsc 与 build 均退出 0，原真实性能阈值全部通过。Codex 本人实施，未使用其他 Agent、外部编码服务或独立 Codex CLI；未提交、推送、启动 MOMO 或写用户 AppData。后台隔离 Vite 使用 1465 端口，TEMP/TMP/TMPDIR、项目构建和测试缓存位于 `work/build-cache/p13-perf`。

## 修复范围

- `VectorStructuredControls.tsx`：颜色区默认折叠；展开颜色区或启用框选合并才分析。打开面板和质量小结不依赖色板。计算中显示灰色小字“正在分析颜色…”，禁用依赖结果的控件；其他校对仍可操作，失败显示原因。
- `structured/paletteClient.ts`、`paletteWorker.ts`：沿用现有结构化模块 Worker 的单任务、终止和 AbortSignal 模式。安全加载沿用 `imagePixelBytes`，资产地址由 `fetchBytes` 取字节；Worker 内解码、读像素、调用共用 `prepareColorPalette` 和 `removeNoise`。输入字节、返回标签、框选输入标签及返回块数使用 Transferable，不通过结构化克隆复制大数组。
- 按源摘要、宽高、候选参数及已采用校对组成的 key 缓存。LRU 最多两份、总预算 64MiB，计入标签与元数据；不缓存 RGBA、覆盖率或连通块像素列表。同参数/校对候选直接命中；key 变化、收起颜色区和卸载会取消任务并终止线程，迟到结果不能进入 React 状态或缓存。无 Worker 时明确失败，不在主线程回退颜色算法。
- `colorMergeRegions` 同样在 Worker 执行。主线程只读取色板大小的统计；缓存标签用原生缓冲区拷贝后转移所有权，线程返回紧凑块数数组，不返回每块像素清单。
- `store.ts`：冷打开的源图透明探针改在同一像素 Worker 内按条带扫描；已有哈希透明缓存保留。无离屏能力或源探针 Worker 失败时，原兼容分支逐条带让出任务。仍校验实际字节、尺寸、哈希、版本与取消。
- `VectorRebuildPanel.tsx`：结构化舞台按已校验的 paints 逐属性绘制，不再额外解析未被使用的 SVG 图片副本。普通 SVG 图片预览及导出继续执行原审计。
- `draft.ts`：去重 key 补入结构校对，避免“SVG 相同、人工校对记录不同”时吞掉新结果，导致颜色区永久待重新生成。相同参数、SVG 和校对仍去重，历史不原地修改。

`colorMerge.ts`、`gradientRegions.ts` 未修改；只在线程入口调用现有算法。先前通过审查的组装、文字缓存、完成写回和终态修改保留，详见 [续修前报告](pre-palette-report.md)。

## 真实大稿前后对比

同一 3840×1584 候选和原尺寸资产、同一自动化与阈值，连续三轮。`before-palette.json` 保存本次开始前已审查的 `after.json`，原始总基线仍在 `baseline.json`；本次最终数据在 `after.json`。单位 ms，为每步 PerformanceObserver longtask 的最长时长。0 表示没有记录到至少 50ms 的长任务，不表示总耗时为零。

| 操作 | 续修前 1 / 2 / 3 | 本次 1 / 2 / 3 | 阈值 |
|---|---:|---:|---:|
| 打开拆件 | 0 / 66 / 0 | 0 / 58 / 0 | ≤200 |
| ③ | 0 / 0 / 0 | 0 / 0 / 0 | ≤200 |
| ④首次 | 257 / 59 / 85 | 356 / 55 / 61 | ≤500 |
| ④→③→④ | 64 / 59 / 81 | 54 / 65 / 193 | ≤500 |
| 打开矢量面板 | 21455 / 110 / 162 | 75 / 78 / 66 | ≤200 |
| 切换候选 | 20224 / 25077 / 150 | 65 / 148 / 102 | ≤200 |
| 关闭 | 0 / 0 / 121 | 0 / 0 / 0 | ≤200 |
| 真实大小候选完成写回 | 104 / 105 / 132 | 79 / 112 / 102 | ≤300 |
| 15MB 保存 | 58 / 77 / 72 | 65 / 79 / 75 | 原脚本无硬阈值，原决策线 >100 再排查 |

④往返三轮均为零像素 Worker；三轮 GC 后主线程堆增长 1,420,040 字节，小于 16MiB。`after.json` 记录每步总时长、总阻塞、函数计时、调用次数、堆和源码 SHA-256；Worker 堆不包含在主线程堆数值中。

过程中曾出现首轮 478ms、迁走透明扫描后 288ms 的失败，未改阈值或时钟。采样发现源图 Alpha 读回，以及未使用 SVG 图片的 DOM 审计和相关 GC；补齐这两条路径后，最终三轮全部通过。

独立主动展开真实色板的 [palette-real.json](palette-real.json)：完整分析约 15.4 秒、框选统计约 0.63 秒，主线程均无 ≥50ms 长任务，主线程颜色像素算法调用为 0；同参数回开约 123ms、零 Worker。这里只迁移线程，完整算法耗时没有被冒称消失。

## 一致性、取消与回归证据

- [palette-worker.json](palette-worker.json)：真实模块 Worker 与直接调用逐项比较 palette、diagnostics、去噪 labels、transparent；涵盖纯色、线性/径向渐变、半透明、全局合并、框选渐变合并，18 组包含/相交统计一致。还验证缓冲区转移后分离、候选往返命中、两份 LRU、64MiB 上限、加载禁用、其他校对可用、切换/卸载终止、迟到消息不写状态/缓存、错误原因及无主线程回退。
- 颜色合并运行时显式展开颜色区并等待异步统计；原数值断言、恢复原 SVG 字节和三主题截图保留。真实海报从 6 色 / 145 对象变为 2 色 / 53 对象，恢复、回开和无外网请求检查通过。
- 草稿性能测试新增不同校对不能被 SVG 去重吞并的回归，先观察到 `1 !== 2` 失败再修正 key。原源守卫、坏稿拒绝、去重、限额与历史断言保留。
- `terminal-state.json`、`runner-completion.json`、`completion-worker.json` 保留真实组件/Worker 的终态、取消、同 URL 换字节拒绝、历史、撤销和资源释放验收。

逐条命令、退出码与 G 盘日志见 [test-results.json](test-results.json)，同名测试以最后一次记录为准；最终状态见 [summary.json](summary.json)。早期失败不作为通过证据。

### 最终验收

以下指定检查全部退出 0，阈值未修改：

- `node scripts/test-parts-perf-real-runtime.mjs`：退出 0。
- `node scripts/test-vector-color-merge.mjs`：退出 0。
- `node scripts/test-vector-color-merge-runtime.mjs`：退出 0。
- `node scripts/test-vector-terminal-state-runtime.mjs`：退出 0。
- `node scripts/test-vector-parts-ui.mjs`：退出 0。
- `node scripts/test-parts-panel-perf-runtime.mjs`：退出 0。
- `node node_modules/typescript/bin/tsc --noEmit`：退出 0。
- `npm run build -- --configLoader runner --outDir work/build-cache/p13-perf/dist`：退出 0。

额外通过：色板 Worker/直接调用一致性、主动展开真实大稿色板、草稿去重、完整 runner、完成收尾 Worker、旧组装缓存脚本。

额外历史脚本的限制如实保留：`test-vector-svg-audit.mjs` 4/5，通过项覆盖真实生产审计，失败项因当前工作区历史 SVG 夹具为 0 个、断言要求 11 个；`test-vector-stage-ui.mjs` 3/5，失败项仍查找旧工具提示“共边结构”和旧“高级参数”summary。未补造夹具、放宽断言或为旧脚本改变产品 UI。

本机 `pnpm` 不在 PATH，首次尝试没有执行构建；后续使用已安装 npm 运行同一个原 build 脚本。构建产物在 `work/build-cache/p13-perf/dist`，存在原有混合导入与大块提示，无构建错误。

旧组装缓存测试的 P95 基线失败保留在 [existing-test-failures.json](existing-test-failures.json)：HEAD 基线 22.7ms、上一阶段修改后 19.9ms，均超过原 ≤16ms 断言。本次未改阈值，同一脚本实测 15.1ms、退出 0；不能据此反推旧基线通过。

所有真实场景仍使用隔离桌面 IPC 和模型边界，不代表原生桌面 GUI、Photoshop 或真实收费模型已验收。新色板 Worker 无主线程运算回退；不支持线程的旧浏览器会显示失败并保留面板其他操作。

## 本次变更文件

产品共六处：`src/core/vectorRebuild/structured/paletteClient.ts`、`paletteWorker.ts`（新增），`src/modules/canvas/VectorStructuredControls.tsx`、`VectorRebuildPanel.tsx`，`src/core/vectorRebuild/store.ts`、`draft.ts`。

新增测试：`scripts/test-vector-palette-worker-runtime.mjs`、`test-vector-palette-real-runtime.mjs`。其余测试修改为异步等待、校对去重回归、源码哈希或 G 盘缓存/证据目录配置：`test-vector-color-merge-runtime.mjs`、`test-vector-color-merge.mjs`、`test-vector-draft-perf.mjs`、`test-parts-panel-perf-runtime.mjs`、`test-parts-perf-real-runtime.mjs`、`test-p13-perf-suite.mjs`、`test-vector-svg-audit.mjs`、`test-vector-runner-completion-runtime.mjs`。根 README 和本目录证据同步更新。
