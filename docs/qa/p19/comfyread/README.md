# P19 comfyread 验收记录

基线：`948e1d760695afb31e28b8c68d3e4fb28f8af9f1`。工作区：`G:/Project/momo-wt/rust-1`。未提交、推送，未启动 MOMO 或真实 ComfyUI，未调用外部编码服务。

## 实现与取舍

- [x] 原生 `comfy_local_read` 和 `comfy_local_read_cancel` 注册完成，无新依赖；既有 windows 0.61 仅增加 `Win32_Globalization` feature。
- [x] 从本地盘根开始逐级无跟随打开目录，检查目录自身属性和最终路径，持有所有目录句柄且只共享读权限，防止检查后改写链接或删除、替换目录。任何一级目录链接都拒绝，不向网络目录继续打开。
- [x] 最终文件用 `FILE_FLAG_OPEN_REPARSE_POINT` 打开；`GetFileInformationByHandleEx`、`GetFileType`、`GetFinalPathNameByHandleW`、大小检查和分块读取共用同一个文件句柄。不区分大小写按 Windows ordinal 比较，并检查路径分隔符边界。
- [x] 仅 output/temp，兼容根目录内的 ComfyUI 子目录。支持多个已配置根目录，缺失子目录不会挡住后续合法目录。拒绝 UNC、映射网络盘、设备、非普通文件、路径逃逸和最终条目链接。
- [x] 每 64KiB 检查取消、时限和实际累计大小。请求编号隔离、提前取消和重复编号有保护；异步总时限还覆盖线程池等待与后台迟到返回。前端每次本机读取最多 30 秒，图片上限 100×1024×1024 字节，视频上限 256MiB。
- [x] 前端仅对回环服务地址启用原生恢复；浏览器、未配置目录、失败原因均保留明确提示。成功结果下方显示「从本机文件恢复 · 读取已有结果，无需重新生成」。所有恢复只读，零 POST，不重新排队。

返回统一使用 **Tauri 2 原始二进制响应**：图片转为保留原字节的 data URL，视频转为 Blob URL。后续预览/素材收录只使用这些已核验字节，不交付原始路径，避免再次打开造成竞态；也无需额外维护受控临时副本。代价是视频需要受 256MiB 上限约束的内存缓冲。取消或超时的迟到视频 Blob 会撤销。

非 Windows 命令直接返回「此平台不支持本机恢复」。此平台分支没有实际跨平台编译或运行验收。

## 修改文件

| 文件 | 变更 |
| --- | --- |
| `src-tauri/src/comfy_local_read.rs` | 原生读取、取消、Windows 安全校验及单测 |
| `src-tauri/src/lib.rs` | 注册模块和两个命令 |
| `src-tauri/Cargo.toml` | 既有 windows crate 增加 ordinal 比较 feature |
| `src/core/comfyOutput.ts` | 原生二进制端口、取消/超时、恢复顺序及媒体校验 |
| `src/core/services/comfy.ts` | 图片/视频读取接入和恢复来源标记 |
| `src/core/runner.ts` | 常规节点保留恢复结果摘要 |
| `src/core/agentRuntime/bridge.ts` | Agent 恢复保留结果摘要 |
| `src/modules/canvas/nodes/ComfyNode.tsx` | 图片重新读取及灰色来源提示 |
| `scripts/test-comfy-output-recovery.mjs` | 图片端口与实际重新读取入口验收 |
| `scripts/test-comfy-video-recovery.mjs` | 视频字节、取消、限额、来源及零 POST 验收 |
| `scripts/qa/comfy-local-read-port.mjs` | 严格匹配真实命令契约的隔离原生端口 |
| `scripts/test-comfy-local-recovery-ui.mjs` | 三主题、窄窗口及原控件位置验证 |
| `docs/使用说明/ComfyUI结果重新读取.md` | 使用方式、限制和重建要求 |
| `docs/qa/p19/comfyread/` | 本记录、汇总 JSON、日志和截图 |

工作区原有 `.cargo/config.toml` 修改保持原样，不属于本任务。没有修改 AGENTS.md、回归预期失败登记或驱动策略。

## 测试结果

| 检查 | 退出码 | 结果 |
| --- | ---: | --- |
| 修改前图片恢复测试 | 1 | HTTP 离线后未调用本机恢复 |
| 修改前视频恢复测试 | 1 | 22 通过、5 失败 |
| 最终图片恢复测试 | 0 | 18 通过、0 失败 |
| 最终视频恢复测试 | 0 | 33 通过、0 失败 |
| `test-comfy-local-recovery-ui.mjs` | 0 | 7 项，三主题各宽窗/540px 窄窗共 6 张截图；零页面错误/联网 |
| `test-comfy-node-display.mjs` | 0 | 原展示、控件与文字输出回归 |
| `test-comfy-execution.mjs` | 0 | 20 组执行回归 |
| `test-comfy-job-lifecycle.mjs` | 0 | 24 项任务生命周期回归 |
| `test-agent-comfy-recovery.mjs` | 0 | 原任务/来源/取消与迟到保护 |
| `test-comfy-branches.mjs` | 0 | 18 组分支回归 |
| `test-comfy-validation.mjs` | 0 | 种子范围和错误摘要 |
| worker 本模块 Cargo 单测 | 0 | 22 通过、1 明确忽略 |
| **根端独立 Cargo 单测** | **0** | **31 通过、0 失败、1 明确忽略**，覆盖本模块及 Comfy 桥接/发现/模型/同步文件层 |
| `cargo check --offline` | 0 | 27 项既有 lib 警告，新增模块无警告 |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 482 passed（含 79 partial）、181 unsupported、0 failed；本次三份测试均为完整探针 passed，无缺导出打包失败 |
| `npx --no-install tsc --noEmit` | 0 | 通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-comfyread/dist` | 0 | 通过，Vite 构建 27.79 秒 |
| `git diff --check -- src src-tauri scripts docs` | 0 | 通过 |

根端独立竞态实测：**1000 次读取、948 次外部链接换入、根外内容返回 0 次**。当前目录链接一律拒绝，因此该竞争场景 1000 次均拒绝；普通目录及便携布局的准确字节读取另外通过。目录句柄在验证后阻止写入和改名，并在读取结束后释放，此路径单独实测通过。真实最终条目目录链接点的属性拒绝也已通过。

总体异步时限使用被阻塞的后台读取测试：50ms 时限在后台尚未释放时返回失败，设置取消标志，随后释放的字节不能转为成功响应；不是仅用 timeout=0 模拟超时。

三主题截图是**真实 ComfyNode 的隔离静态渲染与实际主题 CSS**，宿主/存储/外壳/视频预览使用替身；不代表原生 GUI 或真实视频解码验收。原工具条和媒体坐标与普通成功结果逐项一致。

### 验收环境与中间失败

所有 TEMP/TMP/TMPDIR 使用本工作区 `work/build-cache/p19-comfyread`，Cargo target 复用 `src-tauri/target`。Cargo 使用 `--offline`，并通过本次命令的 `--config env.TEMP.value=...` 等覆盖 `.cargo/config.toml` 的 force 值；没有修改全局环境或账户。QA 范围 2020–2039，驱动还需显式 `MOMO_QA_PORT=2020`（只有 PORT_START 不生效）。

打包用忽略资源 `resources/runtime/prepared/app-local/msvcp140.dll` 在工作区缺失，首次 Cargo 被现有构建脚本阻断；后续单测/check 仅给当前进程设置 `TAURI_CONFIG={"bundle":{"resources":[]}}`，不改项目打包配置。这些命令验证原生代码，不代表发行包资源齐全。Cargo test 的 8 项源警告及额外增量缓存清理拒绝警告来自未修改模块/既有缓存；check 的 27 项源警告也均在未修改文件。

前端首轮类型检查/构建发现已不再使用的 isTauri 导入（退出 2），删除该导入后两项均退出 0。npm 的既有 store-dir 环境配置提示、Vite 大 chunk 提示保留，不修改无关配置。

## 断言变更理由

1. 原「恢复为原始绝对路径」断言改为 **Blob URL + 经真实 fetchBytes 读取的原始字节精确相等**，避免下游重开源路径，保留结果可消费性并增强内容核验。
2. stat/readFile 桩改为严格核对 `comfy_local_read` 的 roots、fileType、subfolder、filename、maxBytes、requestId、timeoutMs 和二进制返回；旧 plugin-fs 读取端口直接抛错。超限/非文件断言改为核验原生拒绝且无字节发布，大小门槛未变。
3. 路径/远程拒绝额外核对原生零调用，保留 HTTP 分支、容器校验、取消、总时限和零 POST 的原断言。
4. 删除测试的外部 checkout 覆盖入口，所有生产模块固定来自本工作区。
5. 原生新测中，内部目录链接也改为明确拒绝：逐级不跟随任何目录链接，才能在打开下一层之前阻断网络目标及原地改写竞态；**没有放宽安全要求**。原始文件符号链接拒绝断言保留，权限限制见下。
6. 增加真实 UI 使用的 preferLocal 入口回归：本机恢复失败后 HTTP 又失败，仍须显示浏览器提示或文件不存在的原因。先确认新增两项失败，再修复并复跑 18 项通过。

任务引用的 `docs/qa/p19/contracts/comfy-rejected-race.{mjs,json}` 不在此工作区；竞态已按相同威胁模型在 Rust 实际文件系统和线程中重建。

## 未做、明确忽略与主仓补跑

- `comfy_local_read::tests::rejects_real_file_symlink_without_following_it` **未验收**：沙箱实际创建文件符号链接报 OS1314。保留严格测试并显式 `#[ignore]`，没有将普通文件当作替代。具备 Windows 符号链接权限的环境执行：`cargo test --offline --lib comfy_local_read::tests::rejects_real_file_symlink_without_following_it -- --ignored --nocapture`。
- 根端 Cargo 的 `comfy_` 过滤中显式跳过真实启动服务测试 `direct_start_reaches_service_when_requested` 及用户目录环境探测 `inspect_directory_from_environment_without_launching`，避免启动服务、超出指定端口或读取用户目录；不把条件返回当作验收通过。
- 未运行整套运行回归、真实 GPU/OCR/Python/ComfyUI/网络或付费模型测试；未打开原生 GUI。bundle-check 的 unsupported/partial 按其实际覆盖记录，不视为这些用例运行通过。
- **Rust 改动合入主仓后须由现有 tauri dev 宿主重新构建才生效**；本任务未自动启动、强杀或重启应用。主仓/沙箱外补真实桌面已生成结果在服务离线后的读取，以及上面的文件符号链接用例；实际网络映射盘和非 Windows 平台尚无运行验收。

不需要增删 `p18-integ-outside.json` 登记。最终日志在 `logs/`，汇总在 `summary.json`，完整打包探针在 `bundle-check/summary.json`，UI 截图在 `ui/`。缓存和构建产物仍留在 G 盘任务目录。
