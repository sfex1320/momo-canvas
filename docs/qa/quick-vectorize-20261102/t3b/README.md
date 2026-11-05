# T3b：透明原图与平面 Logo 同引擎处理

本次在主仓直接实施；没有委派、提交、推送、建立分支或 worktree，也未启动/重启 MOMO 桌面软件。临时文件使用 `work/build-cache/tmp`，Cargo 使用 `.cargo/config.toml` 指定的 G 盘 target。

## 复现与根因

T3 新稿一律默认 `flatColors=2`，但 `tools/vector/worker/src/trace.rs:258` 拒绝含任意非255 Alpha的平面分区输入。T3 又将该模式预检错误列入 `quick_fallback_allowed`，因此本来可由受约束引擎保色产出的透明合成图也换成了 `inkvec-quality`。

修复前实测证据：`lifecycle-baseline.log` 通过；新增透明新稿回归在 `lifecycle-red.log` 失败（实际默认2，期望关闭）；新增原生 Alpha 原因禁止降级断言在 `cargo-red.log` 失败。原 T3 结果和矩阵分别保存在 `t3-results.json`、`t3-matrix.md`；T3 最早的 `../before-results.json` 等原始证据保留。

## 改动和实际行为

- `src-tauri/src/vector_rebuild.rs`：复用入口已解码 RGBA，透明整图的本次 worker 配置关闭 `flatColors`，其他保护参数保持；Alpha 模式预检从跨引擎降级触发词移除。成功候选加入 `quick-vectorize-transparent-preserve` issue；若随后遇到既有几何门禁，再执行 T3 降级，并保留模式说明和后续门禁原文。
- `src/core/vectorRebuild/draft.ts`：透明新稿默认保色，不透明新稿保持两色；已有草稿及换图偏好保持。源透明信息只作有界内容哈希缓存，没有新增持久化字段。
- `src/core/vectorRebuild/store.ts`：这是允许列表外唯一必要的源码扩展。原源图探测只有尺寸，改为在同一次 Image 加载上分条扫描 Alpha并缓存；不为 Alpha 另开一次大图解码。生命周期回归断言同一内容再次打开不再扫描 Alpha。
- `src/core/vectorRebuild/runner.ts`：候选参数反映实际保色运行，草稿两色偏好不被覆盖；局部重算仍按权威文档分区。
- `src/modules/canvas/VectorRebuildPanel.tsx`：选择“允许勾选但说明会保色”，因为应保留旧稿偏好，也允许之后换回不透明图。透明状态、灰色11.5px页脚和质量详情如实告知同引擎保色；InfoTip说明只有后续几何门禁才可能降级。
- 更新 `scripts/test-vector-rebuild-lifecycle.mjs`、`scripts/test-vector-rebuild-ui-actions.mjs`、`scripts/qa/quick-vectorize.mjs`、`scripts/qa/quick-vectorize-report.mjs` 及本目录证据。UI旧断言“透明图请关闭此项”已按新需求改为同引擎保色说明，没有放宽引擎/透明/导出业务断言。

`recover_quick_alpha` 完全未修改；与任务开始快照逐字符相同，函数段 SHA256 为 `da25e431fbc33b5bd14b38222575d7a72bf3f9dbbd19785581f2a7a724dc0c0f`。T4 根因修复不在本次范围。

## 原生结果

`quick_native_matrix` 显式 ignored 运行通过：22/22产出，17组受约束引擎，5组因几何门禁降级；全部仍为 `NEEDS_REVIEW`。7组透明 flat2 有同引擎保色 issue。六张既有合成夹具均由受约束引擎产出；其中原 `white-icon` 是完全不透明白底，仍按平面模式，另外五张透明图按保色模式。未改源图或将不透明夹具冒称透明图。

duck/flat2 保色后触发原尺度分区预算，duck-192/flat2 保色后触发自交/交叉门禁，二者均保留两段原因。画板1保色模式仍按既有几何门禁降级。详见 `../matrix.md` 与 `../after-results.json`。

## 检查与限制

- `cargo test --manifest-path src-tauri/Cargo.toml vector_rebuild --offline --locked`：`104 passed; 0 failed; 10 ignored`，日志 `cargo-vector.log`。
- `cargo test --manifest-path src-tauri/Cargo.toml quick_native_matrix --offline --locked -- --ignored --nocapture`：`1 passed; 0 failed`，22组真实引擎产物，日志 `native-matrix.log`。
- `cargo test --manifest-path src-tauri/Cargo.toml quick_native_cancel_worker_and_fallback --offline --locked -- --ignored --nocapture`：`1 passed; 0 failed`，日志 `native-cancel.log`。曾新增“禁止解析引擎路径”的过严测试闭包断言失败，见 `native-cancel-assertion.log`；恢复原测试对取消终态的判定后通过，未改取消生产逻辑。
- `node scripts/test-vector-rebuild-lifecycle.mjs`：50项通过，包含透明默认、旧稿偏好、同内容不重复Alpha扫描；日志 `lifecycle.log`。
- `node scripts/test-vector-rebuild-core.mjs`：29项通过，日志 `core.log`。
- `node scripts/test-vector-rebuild-ui.mjs`：静态合同与真实DOM行为全部通过，日志 `ui.log`。
- `node scripts/test-vector-rebuild-ui-actions.mjs`：35/35通过，日志 `ui-actions.log`。
- `node scripts/qa/vector-alpha.mjs`：9项真实浏览器检查通过，日志 `alpha-browser.log`。使用已有1430 Vite，未停止该服务；其既有证据目录由脚本刷新。
- `npx tsc --noEmit`：退出0、无类型错误，日志 `tsc.log`。
- `pnpm build`：当前 shell 找不到 pnpm，未执行成功。改跑相同 package.json 脚本 `npm run build`（`tsc && vite build`）：退出0、Vite构建通过，日志 `build.log`。现有npm配置、esbuild import.meta、Rust未使用代码和Vite分包警告保留在日志中，不当作功能失败或隐藏。

- `node scripts/qa/quick-vectorize.mjs`：`PASS 22 个真实原生产物→runner→面板→SVG导出，透明与白底，0 pageerror`，日志 `browser.log`。同时核验页脚11.5px提示、透明状态、两段原因、候选实际保色参数和草稿两色偏好保留。
- `node scripts/qa/quick-vectorize-report.mjs`：退出0，22组产物、11张原图哈希、22组浏览器SVG导出审计全部通过；重新生成 `../matrix.md`，保留原始修前列并新增T3对照列。日志 `report.log`，数据 `../browser-results.json`、`../summary.json`。

浏览器是 headless Chrome + 真实React/runner + 隔离宿主协议，返回数据来自真实Rust矩阵产物；不是Tauri原生GUI。

**未验证**：原生GUI交互、系统保存对话框、发行包/已安装软件同步、商业视觉质量、全部弱Alpha根因修复。没有真实付费模型调用；没有改worker/Inkvec二进制资源。
