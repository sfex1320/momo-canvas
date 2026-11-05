# T2：矢量重建原图安全与透明背景（2026-11-02）

## 复现、根因和文件安全

- 修复前明确复现见 `reproduction.log` / `reproduction.json`：透明角与透明孔洞的 SVG 重渲染 Alpha 都是 **255**，SVG 含全幅 `paper`；输入像素未变。
- 结构化链路曾在 `structured/backend.ts` 的 `context()` 铺白、`structured/raster.ts:25` 的 `purify()` 混白，再由 `structuredCandidate.ts:45,162` 和 `structuredRender.ts:8` 输出全幅底板。现在解码保留 RGBA，透明标签为 -1，不参与部件、核心白/彩色或漏黑分母，透明输入不输出 paper。
- `apply.ts:77` / `writePlan.ts:43` 的旧操作直接替换同一原节点当前图片槽；历史版本走 boardStore 撤销，不是另存一个下游节点。这与“画布原图看起来变白”的反馈一致。未发现矢量处理覆盖输入文件的路径。
- 用户 duck 原始文件处理前及处理后 SHA256 均为 `57f9604fd087466db53482f7da91c1447f815be52a6285e9238aa348a9ba7d14`。2880×2880，透明像素 4,309,448、半透明像素 3,984,952、Alpha255 像素 0；原始文件只读。其余三个原图哈希和 Alpha 统计见 `source-hashes.json`。
- 用户所说“画板 1-3.png”在本机实际是 `转矢量测试/画板 1.png`、`画板 2.png`、`画板 3.png`，均为 849×849 不透明图。本轮全部纳入矩阵，并另造透明白图案/触边白块/透明孔洞及白底对照。
- 原生 Inkvec quality 已带 `--native-alpha`；受约束 worker 保留透明面拓扑，但原始 SVG 含 `fill-opacity="0"` 的不可见路径。`outputBackground.ts` 在候选入库前只清理明确零 Alpha 的无可见描边路径；保留白色和半透明图案，文档拓扑不变。对应原始引擎 SVG 单独保留为 `*-raw-engine.svg`。
- 预览棋盘/黑/白仅改变舞台 CSS。`stage-checker.png`、`stage-black.png`、`stage-white.png` 和 `browser-results.json` 验证切换不修改节点 data 或候选。

## 行为变化与改动文件

- `src/core/vectorRebuild/structured/{backend,raster,fallback,parts,core,pipeline,types,render}.ts`：保留输入 Alpha，按 Alpha≥128 归属前景，覆盖率参与边缘拟合，透明像素不生成独立部件或计入核心指标；不按 RGB 去白。不透明白底继续保留。
- `structuredCandidate.ts`、`structuredRender.ts`：透明候选 `paper=none`，SVG/PNG、部件重拟合、回开和导出共用这个合同。
- `src/core/types.ts`（仅矢量 config）、`vectorRebuild/draft.ts`、`runner.ts`、新增 `outputBackground.ts`：默认 `outputBackground=preserve`，旧草稿缺省兼容；显式填白或指定色只补透明区域，源图已有不透明白色不改变。背景配置不传入 Rust 协议；原生结果显式填色后从同份 SVG 重渲染 PNG。
- `apply.ts`、`VectorRebuildPanel.tsx`：主按钮为“输出为新节点”，图片+连线同一撤销事务落地；新节点独立拥有 PNG、冻结原图与可导出的 SVG 草稿，深拷贝候选。原节点完整 data 在这个输出动作前后一致。次按钮“应用为新版本（替换当前图片，可撤销）”仍走原有显式替换规则。
- 新增 `exportGuard.ts`，面板增加 PNG 导出：校验预览字节，复核草稿 CAS，关闭/归属变化拒绝迟到导出；禁止覆盖任何画布节点、历史版本或草稿引用的本地文件。
- `src-tauri/src/vector_rebuild.rs` **仅新增 Rust 测试**，产品 Rust 逻辑未改；本轮功能改动为前端，无需为本补丁重启宿主。未启动/重启 MOMO。
- 测试文件：新增 `scripts/test-vector-alpha.mjs`、`test-vector-alpha-native.mjs`、`scripts/qa/vector-alpha.{html,tsx,mjs}`；扩展 `test-vector-rebuild-lifecycle.mjs`；更新 `test-vector-rebuild-ui.mjs` / `ui-actions.mjs` 的新按钮文案与隔离宿主边界；`vector-structured-test-utils.mjs` 解码不再铺白；`test-vector-structured-unit.mjs` 把旧“全透明伪造白底”断言更新为明确拒绝没有可拟合前景的输入。
- 本轮未改允许范围外的项目源文件，未提交、推送、建分支、建 worktree、委派或启动嵌套 Agent。

## 验证命令与结果

临时目录均设置为 `G:/Project/momo智能画布/work/build-cache/tmp`；Cargo target 为 `G:/Project/momo智能画布/src-tauri/target`。浏览器使用用户已有的 `[::1]:1430` Vite 和独立 headless Chrome 上下文，未关闭该 Vite。

| 命令/检查 | 结果与证据 |
| --- | --- |
| `node scripts/test-vector-alpha.mjs` | 透明角、孔洞、白图案、触边白块、不透明白底、半透明黑边、不污染核心分母、零Alpha路径清理及继承描边通过；`alpha.log` |
| `node scripts/test-vector-alpha-native.mjs` | 6 类输入×3 引擎：**17 个产出通过，1 个原生几何拒绝**（下文）；含 SVG→PNG、远离边缘的透明像素抽样、白色保留及输入哈希；`native-results.json` / `native.log` |
| `cargo test --manifest-path src-tauri/Cargo.toml vector_rebuild -- --nocapture` | **101 passed; 0 failed; 8 ignored**；其中 VTracer 6 类输入均通过并保存 SVG/PNG；`cargo-vector.log`。忽略项未当作通过 |
| `node scripts/qa/vector-alpha.mjs` | **9 项通过、0 pageerror**；真实 React/Worker/Offscreen/runner/boardStore、透明预览、舞台衬底、SVG/PNG 下载、显式填色、保留白底、双节点并发；`browser-results.json` |
| `node scripts/test-vector-rebuild-lifecycle.mjs` | **43 项通过**；同节点重复执行、不同图片双节点输出、CAS、取消、切画布、删除、不复活、导出覆盖保护及原生背景协议；`lifecycle.log` / `review-core-assets-final-results.json` |
| `node scripts/test-vector-rebuild-ui-actions.mjs` | **35/35 项通过**；`ui-actions.log` |
| `node scripts/test-vector-rebuild-ui.mjs` | 静态合同与真实 DOM 行为全部通过；`ui.log` |
| 相关 `scripts/test-vector-*.mjs` | **最终 24 组相关脚本均通过**，机器汇总见 `final-results.json`，逐项首次状态见 `regression-status.txt` 和各 `regression-*.log`；旧按钮精确文案检查第一次失败，按新双操作合同更新后在 `ui.log` 重验通过 |
| `npx tsc --noEmit` | 退出 0，0 TS 错误；`tsc.log` |
| `pnpm build` 等价入口 | 使用已安装 runtime 的 `pnpm.cjs --config.verify-deps-before-run=false build`，执行同一 `tsc && vite build`，退出 0；`build.log`。系统 PATH 没有 pnpm，默认 pnpm11 预检还会尝试调用缺失的 pnpm install，因此仅对本进程关闭自动安装预检；未安装依赖或修改全局配置 |

已有回归采集从修复前启动。`baseline-*` 是首次采集日志；该串行采集后半段与修复重叠，因此不把所有 baseline 文件冒称为纯净修前结果。确定的修前失败证据是独立 `reproduction.*`。首次 UI-actions 因既有 ModelPicker 新导出 `describeModelSelection` 未被旧隔离 stub 提供而无法构建；补齐边界后业务断言不减，35/35 通过。全透明旧白底断言随本轮需求改变，不是原有未修缺陷。

`node-before-output.json` 与 `node-after-output.json` 内容一致；`node-initial-data.json` 记录两张源图初始图片槽/状态/rev，`output-draft.json` 记录新节点的独立归属。**打开、配置和运行仍按原项目结构更新源节点的 `vectorRebuild` 草稿元数据**，并非从首次打开前到所有重跑后整个 data 都完全不变；图片 src、版本、rev、名称和状态已独立确认不变。新节点落地动作本身不修改原节点任何 data。

## 未验证 / 未解决

- **未解决**：受约束引擎对 192×192 duck 副本返回“候选出现自交、非关联边交叉或重叠”；没有生成候选，未降级、未伪报通过。高保真、结构化、VTracer 的同副本均有产出并通过本轮 Alpha 抽样。该几何问题未扩大为无关拟合修复。
- **未验证**：Tauri 原生 GUI、系统保存对话框的实际点击、2880×2880 全尺寸重建和商业级轮廓精度。原图 2880 文件做了完整解码/Alpha统计/哈希核对，追踪矩阵使用 192 缩小副本；三个画板同样使用 192 副本。
- **未验证**：所有任意输入的半透明渐变精确复原。结构化路线明确采用 Alpha128 阈值及覆盖率边缘，低于阈值的独立微弱形状不会生成路径；全透明/全低于阈值输入明确拒绝拟合。原生路线保留自身 Alpha 模型。
- 历史已生成的白底候选不按白色删除做“修复”；请重新重建以获得新的 Alpha 合同。构建通过不等于发行版已同步或原生 GUI 已验收。
