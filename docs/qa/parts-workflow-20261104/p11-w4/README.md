# P11-W4 面板内矢量化

## 适配层与取舍

拆件目标使用稳定标识 `vector-part@<sourceNodeId>@<itemId>`。`vectorRebuild/store.ts` 将其解析为内存中的 image 宿主，不向画布插入虚拟节点；普通图片目标仍使用原节点。④直接打开已有矢量重建面板，App 挂载条件无需另加一套面板。

草稿权威存于 `job.items[].vectorRebuild`。宿主元数据包含 sourceNodeId、itemId、jobId、jobRevision、resultKey（结果地址摘要）；图片仍以 SHA256、尺寸和逻辑版本复核。保存通过已有 boardStore.updateData 的 result:true 草稿入口，将整件作业 revision 加一。这里没有静态引入 quickElements/partsText，避免把 OCR、生成和模型管理依赖拉进矢量核心；只保留与 partBitmapSrc 同合同的轻量读取。保存前验证来源、当前作业、CAS、活动画布和拆件任务状态。

自身保存会同步 jobRevision，逻辑图片版本保持不变，真实 runner 的冻结版本不会因此自行失效。外部编辑、换总图、换结果、删除或切画布仍拒绝旧操作。相同位图在排序、显隐或组装后重开，通过既有复制/重绑入口保留候选并更新 CAS；新结果不沿用旧矢量。运行任务归属真实总稿节点，editView 保留虚拟编辑身份，避免既有节点存活检查误取消；普通节点分支不变。

应用只设置拆件草稿 attachment/candidate，保持 result.src、就绪判定与重绘指纹。④合成预览读取经审计 SVG，以 base64 图片输入共用像素加载链；⑤ SVG/PDF/ZIP 读取同一草稿，includeVectorPart 的矢量优先、显式位图兜底规则不变。可选“组装到画布”同步 job 草稿到成员。无结构化移动历史时，拆件面板不执行通用画布撤销，避免撤销无关组装。

## 兼容迁移

- job 已有草稿时以 job 为准；从一致的画布成员打开也是同一 job 草稿的 alias。
- job 无草稿时，旧成员必须与当前结果、放置框、画布、组归属一致，才能提供只读兼容候选。新位图不读旧 SVG。
- 首次打开通过既有 replace 入口迁入 job，原记录及历史保留，不修改旧成员已应用的 src。读取不落盘、不触发隐式迁移。
- 无矢量草稿的普通位图直接跳过虚拟宿主解析；组装/预览缓存不重复进入完整矢量链。就绪按钮复用已筛选图层的 memo 集合，选层不逐行重算重绘指纹。

## 旧断言调整

1. perf：⑤在 prepare 完成且至少一件就绪时放行，不要求先有画布组；性能门槛不变。
2. text-sheet：准备时字体不可用，提示并保留原位图；实际 PSD 下载回读验证有位图、无原生字层。恢复字体后继续原生文字检查。
3. text-vector：③设置文字，④⑤只读沿用；检查指纹稳定、派生 Alpha/rendered 不影响指纹、order/hidden 变化使镜像需刷新，并核隐藏件不进入输出。
4. 补充夹具：已就绪识别框先显式解锁；检查未解锁拒绝、解锁后仅该件参考缓存重算。harness 允许本 worktree work/build-cache 下 TEMP，端口读取 MOMO_QA_PORT（缺省1431），隔离 watch 规则保留。

历史 P5b 对比图片缺失，旧 helper 的历史比较未执行；当前绝对对比度阈值（背景/指示≥3、文字≥4.5）仍检查。未伪造历史基线。

## 验证记录（持续更新）

- 新面板独立浏览器：15项通过（包含字体警告优先位图兜底）；真实 UI/store/open/apply/合成与SVG/PDF输入，计算与桌面IPC隔离。三主题各1张截图，错误和外部请求均为空。
- 分层导出独立检查：34组通过，含PDF选择变化守卫与清理。
- 跨源像素独立检查：17/17通过。总稿文字纯逻辑：31项通过。
- 更新的文字矢量49项、SVG文字几何24项、总稿文字30项、免画布导出20项均通过；组装缓存19项通过，最终独占交互P95=15.1ms（≤16）；拖动P95=0.20ms，heap增量80,312B，持久稿18,377B。18.3/16.5ms失败记录保留，不当通过；15.1ms来自就绪集合memo优化后的最终补丁。
- 最终源码构建（含tsc）退出0；真实runner补充4项退出0，覆盖冻结版本、真实PNG/SHA、采用、取消与换结果迟到拒绝。
- 广泛回归在本 worktree 内的G盘源码快照执行，旧脚本仅调整快照的本机路径、缓存、Vite loader/端口/watch参数，断言不改。当前/基线失败日志均保留；缺素材或同基线失败不算通过，超时明确记124。

运行环境：TEMP/TMP/TMPDIR=本 worktree work/build-cache/p11-w4；依赖使用只读 node_modules junction 与指定 QA runtime；Vite QA1431，watch 忽略 work/docs/src-tauri。不安装依赖、不启动 MOMO、不调用真实模型、不写 AppData、不修改工作区外项目、不提交或推送。

详细记录以 results.json 的最终合并矩阵为准，另见 panel-runtime.json、runner-runtime.json、final-assembly-cache.json、final-perf.json、final-export-nocanvas.json、regression-failure-review.json 及相邻日志。旧回归产生的截图/导出文件留在 work/build-cache/p11-w4/legacy-shots、extra-images、evidence-binaries（映射见对应JSON），证据目录只保留面板三张截图。

## 最终范围与剩余限制

89 个测试入口均已执行尝试：59 个退出0、28 个退出1、2 个超时124，**未达到全部旧回归全绿**。另旧 test-parts-p11-regression 编排入口仅运行清单模式退出0，避免再次重复整套构建，不计入89项。

剩余失败有缺少主仓未入库的图片/历史证据、旧隔离桩导出不全、已退役模式的旧UI断言、共同的运行等待失败，以及W5负责的框锁/旧文案断言等；均保留当前与基线原始日志，不将同基线失败或超时算通过。P6c补测只验证 poster-psd 子项通过，其余全套失败没有改判。两项超时为 test-vector-reference.mjs 与 test-vector-rebuild-dpi.mjs。具体逐项原因和套件子命令对比见 regression-failure-review.json。

环境补测已清掉共享Vite、固定端口与只读node_modules缓存路径导致的阻塞；popover 27项、完整矢量布局UI、poster-psd子项、预算/媒体输出目录补测通过。P5b/P9a/stage剩余旧断言和历史依赖仍未通过。最后字体失败兜底与新矢量叠加回归、关键文字链路、缓存性能及免画布导出在最终补丁独立复验通过。

## 改动文件

产品共9个文件：

- src/core/partsVector.ts
- src/core/vectorRebuild/store.ts
- src/core/vectorRebuild/apply.ts
- src/core/stores/uiStore.ts
- src/modules/canvas/VectorRebuildPanel.tsx
- src/core/partsAssembly.ts
- src/modules/canvas/parts/AssembleStep.tsx
- src/modules/canvas/parts/AssemblyLayers.tsx
- src/core/types.ts（仅新增本任务字段）

脚本共8个文件：

- scripts/test-parts-perf-runtime.mjs
- scripts/test-parts-text-sheet-runtime.mjs
- scripts/test-parts-text-vector-runtime.mjs
- scripts/test-parts-assembly-cache-runtime.mjs
- scripts/p11-runtime-harness.mjs
- scripts/test-parts-vector-panel-runtime.mjs（新增）
- scripts/test-parts-vector-runner-runtime.mjs（新增）
- scripts/run-p11-w4-regression.mjs（新增；工作区内快照隔离及基线对照）

最终文件SHA256在 changed-files.json。App.tsx和legacy.ts无需改动；W5保留文件、AGENTS.md、Rust/Python及依赖配置均未修改。未提交、未推送。
