# P10a 拆件内存与渲染修复

已完成，工作区 `G:/Project/momo智能画布`，分支 `codex/poster-tools`，基线 `13ae4fb`。直接实施，未委派、未提交或推送。未调用真实模型，未启动、强杀或重启原生 MOMO，未改 Rust、Python、blobStore 或快照保存算法。

## 实现与审查

- [x] 新增共享图片摘要，原算法、32 项 / 3200 万字符缓存界限和返回格式原样保留；sceneComposite 仅重导出。
- [x] `keyedForFingerprint` 只替换长度 ≥256、以 `data:` 开头的值，递归复制数组与普通对象，不修改图片或入参。两个拆件指纹的原数组、字段顺序和分支不变。
- [x] 自动压缩当前结果、历史结果和组装指纹；损坏 JSON 变为短的 `legacy-invalid:`，无变化保持原引用。保留 revision、非指纹字段、可选字段的缺省状态及 raster 复用语义。
- [x] 接入载入/切板的 `sanitizeNodes`、`.momoflow` 使用的 `insertFragment` 和空闲面板的旧内存稿迁移。生图等输出图片的节点也可携带拆件草稿，因此按字段接入，不局限 `type=image`。
- [x] 核查 quickElements、partsText、partsAssembly 和拆件组件：job/item 的输入字段均以展开及 map 替换；局部数组、局部新结果的赋值不改旧输入。加入 `WeakMap<QuickElementJob, Map<QuickElementItem,string>>` 缓存。
- [x] 两个面板改为节点引用选择器；按 job 记忆就绪集合及原因文字。组装订阅只返回短字符串，不含 position；保留成员顺序、来源 id、box、posterText、src 摘要、矢量有效性及组设置的变化感知。④⑤复用同一次组装最新判定。
- [x] 扫描指定拆件路径的指纹/缓存键/签名：需要摘要的图片序列化集中在上述两个指纹；其他 stringify 为框/文字比较或导出清单。

## 性能对照

脚本：`scripts/test-parts-perf-runtime.mjs`。隔离 Vite 1430 + headless Chromium，真实 QuickElementsPanel ④，3840×2160 噪声总稿（dataURL 为 11,154,506 字节），10 件已就绪结果和已组装图层组，通过真实 `onNodesChange` 连续拖动 120 帧。

HEAD 测量在修改前加载原模块，关闭 HMR，完成全部 120 帧。前后使用相同场景及阈值。每帧耗时为 rAF 内同步节点变更到 React flush 完成的主线程时间，不含等待下一次刷新；堆指标来自 CDP 强制 GC 后的 `Runtime.getHeapUsage`。

| 指标 | HEAD | 修复后 | 原定目标 |
| --- | ---: | ---: | ---: |
| 每帧中位数 | 7,518.7ms | 0.1ms | ≤5ms |
| 每帧最大值 | 9,341.4ms | 0.9ms | 记录实测 |
| GC 后堆增量 | 1,291,092 B | 82,036 B | ≤30MiB |
| 持久化 job JSON | 234,265,753 B | 17,944 B | <64KiB |
| ④拖动 React 提交数 | 120 | 0 | 记录实测 |
| 崩溃 | 无 | 无 | 无 |

持久化体积使用生产 `externalizeToMap`：它与桌面 externalizeBoards 共用阈值、hash、前缀及遍历规则，避免浏览器预览下 externalizeBoards 主动不外置的差异。未修改保存算法。

额外集成检查均通过：忙时保持旧引用；空闲后压缩并同步同 revision 草稿；成员 src/itemId/box/posterText、顺序、增删、组设置/删除和切板均正确阻断/恢复导出；①完成首次缩略图解码后，120 帧成员拖动零 React 提交；普通图片及生图节点的插入、切板、载入迁移保持 running/中断规则。

证据：[HEAD](perf-head.json)、[修复后](perf-after.json)。HEAD 的 GC 后堆增量小并不能证明无分配抖动，其每帧高耗时和巨型持久化指纹仍实际存在。

## 用户真实数据（只读）

脚本：`node scripts/test-parts-fingerprint.mjs --real`。原文件复制到 `work/build-cache/qa/p10a/real/boards.json`，仅在副本迁移；27 个 blob 只读，未写、移动或修改 AppData 文件。原文件大小和修改时间前后相同。

| 内容 | 修改前 | 修改后 |
| --- | ---: | ---: |
| boards.json | 131,239,871 B | 670,459 B |
| 主要拆件草稿 | 130,256,030 B | 37,076 B |

4 份草稿中 1 份需要压缩；共 21 件 ready 判定逐件相同，5 件保持 true、16 件保持 false。四份草稿的 assembly 判定均保持 false；合成夹具另覆盖最新=true、过期及恢复路径。结果只记录 id、判定和体积，不含用户图片。详见 [real-migration.json](real-migration.json)。

## 测试结果

全部指定命令最终退出 0，汇总见 [verification.json](verification.json)。

- `npx tsc --noEmit`、`npm run build`：0。构建保留已有动态导入/分块体积警告。
- 新增 `test-parts-fingerprint.mjs`：9 项通过，涵盖 ≥1MiB dataURL、spec、editable/raster、候选图、新旧严格等价、逐件放行、幂等、损坏 JSON、引用与字段保真及旧 sceneComposite 结果。旧实现超长红测和字段保真红测日志保留。
- 新增 `test-parts-perf-runtime.mjs`：原定性能阈值和额外集成检查全部通过。
- 19 项指定回归：quick-elements、quick-elements-runtime、parts-popover-runtime、parts-p9a-runtime、parts-clean、parts-assemble、parts-export、parts-cross-origin、parts-text-sheet、parts-text-sheet-runtime、parts-text-vector、parts-text-vector-runtime、parts-text-color、photoshop-tiff-runtime、planar-step-runtime、scene-runner、scene-runtime、node-feedback-ui、qa/canvas-hotkeys，全部退出 0。

测试同步仅调整新模块隔离白名单、④⑤传入的 current，以及旧指纹先压缩再比较的期望。首轮测试桩导入拦截和旧原文期望失败后已修正并重跑通过。最后的可选字段保真修正重跑了指纹、真实副本、性能/迁移集成、类型检查和构建；其余不受影响的回归复用已完成的检查。

## 变更文件

生产代码：

- `src/core/imageKey.ts`（新）
- `src/core/sceneComposite/fingerprint.ts`（仅重导出）
- `src/core/quickElementRules.ts`
- `src/core/partsAssembly.ts`
- `src/core/stores/boardStore.ts`（仅迁移入口）
- `src/modules/canvas/QuickElementsPanel.tsx`
- `src/modules/canvas/parts/PlanarStep.tsx`
- `src/modules/canvas/parts/AssembleStep.tsx`
- `src/modules/canvas/parts/ExportStep.tsx`

测试：新增 `scripts/test-parts-fingerprint.mjs`、`scripts/test-parts-perf-runtime.mjs`；同步 `scripts/test-parts-assemble.mjs`、`scripts/test-scene-runner.mjs`、`scripts/test-photoshop-tiff-runtime.mjs`、`scripts/test-parts-text-vector-runtime.mjs`。

文档：AGENTS.md 顶部一行及本证据目录。其他未提交证据目录未改动。缓存、截图、真实副本及前端构建均在 G 盘，本目录只保存 README、结果 JSON 和日志；未跑 ux-audit。1430 隔离 Vite 和本轮 Chromium 均已关闭。

边界：未做用户原生 WebView2 桌面操作验收，也未把副本覆盖回 AppData；实际迁移由新代码的载入、切板或空闲面板入口执行。
