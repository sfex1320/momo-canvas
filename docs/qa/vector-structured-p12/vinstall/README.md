# P12x-W7 部件模型断点续传（含 R2 审查修正）

工作区：G:/Project/momo-wt/p12x-vinstall；分支 codex/p12x-vinstall。由 Codex 本人实施，未调用子智能体或外部编码服务，未提交、推送、启动或重启 MOMO，未修改 AppData、Python 环境、依赖版本、runtime-lock.json 或 worker.py。

## 根因与修复

用户提供的安装日志显示：uv、Python、依赖安装完成；13:03:15 开始下载约 933MB 的 model.safetensors，13:05:57 应用收到退出请求。这能证明本次下载被退出打断，不能据此把总超时认定为该次退出的原因。旧 download 同时存在三个恢复问题：1800 秒请求总时限、每次 File::create 截断、任何错误都删除半成品。低速或退出后只能重头开始。

当前保留 20 秒连接超时和 30 秒无数据读取超时，移除请求总时限。网络请求/读取失败最多连续自动重试三次，退避 2、5、10 秒；任一次写入非空新字节即清零重试计数，不按整个文件累计。初次请求之外仍保留三次重试额度，持续无进展会退出并保留半成品。等待和网络操作均每 100ms 检查取消。5xx 同样有限重试；除规定的 416 重置外，4xx 直接返回，不自动换源。

| 情况 | 行为与证据 |
|---|---|
| 有半成品 | Range 从已有字节开始；206 校验 Content-Range 起点、总长、末尾与 Content-Length；追加；进度从原偏移起算并显示“继续下载 文件名” |
| 服务器忽略 Range，返回 200 | 截断半成品，从头写入完整响应 |
| 416、范围不符 | 清除半成品后发无 Range 请求；仍返回无效范围则报错，避免循环 |
| 旧半成品大于锁定大小 | 清除并从头请求 |
| 半成品等于锁定大小 | 不发请求，直接 SHA-256 校验；通过才改名为正式文件 |
| 网络中断、连接断开、超时 | 保留半成品；网络重试沿已有字节继续，有新字节即重置重试额度；耗尽后返回“部件模型下载失败：原因。已下载的部分已保留，可稍后继续，或切换下载源后继续” |
| 206 分段响应或短 200 正常结束，累计字节仍小于锁定大小 | 按网络中断处理，保留并同步半成品，重试用 Range 接着下；累计大小完整后才验证 SHA-256，不因单次短响应删进度 |
| 取消下载或退避等待 | 保留半成品，直接返回“已取消部件识别任务”；download 与 vector_parts_install 均不加下载/安装失败前缀；UI 取消安装不显示失败提示 |
| 大小或 SHA-256 不符 | 拒绝启用并清除半成品，提示“校验失败，已清除半成品，请重试”；若删除失败，实际报告失败原因 |
| 超大小响应 | Content-Length 预检和流式字节上限双重拒绝，不写入越界字节，清除不合格半成品 |
| 更换源、跨主机 CDN 重定向 | 同一路径保留字节，不发送 If-Range；Range 在默认 reqwest 重定向中保留；最终用锁定 SHA-256 验证 |
| 未完成安装，无 registry.json | partialBytes 只统计 models 下递归 .download 及发行锁中 metadata.len()==file.size 的普通文件；不读取文件内容、不算 SHA-256。同大小坏内容也会计入显示，但仍是 notInstalled，安装时继续完整校验 |
| 界面 | 显示“继续安装（已下载 N MB）”；下载源仍可选择，灰色说明切换后接着下；帮助文字为“国内镜像与官方是同一版本和哈希”（锁中记录 2026-10-31 镜像实装通过）；错误文案直接展示 Rust 返回值；运行中沿用取消按钮与控件禁用规则 |

生产初始 URL 及重定向强制 HTTPS；仅 cfg(test) 回环地址允许 HTTP，供无外网测试使用。

## 修改文件

- src-tauri/src/vector_parts.rs：下载恢复、有限重试、校验、进度、partialBytes 状态，以及安装命令保留下载错误原文。
- src-tauri/src/vector_parts_tests.rs：本地 TcpListener 测试与 partialBytes 测试；real_install_and_detect 支持 VECTOR_PARTS_TEST_IMAGE，参照 JSON 不存在时打印跳过说明，仍断言检测成功；参照存在时保留全部原对比标准。
- src/modules/settings/VectorPartsCard.tsx：续装按钮、灰色换源说明与帮助文字；沿用现有布局和样式。
- src/core/vectorRebuild/structured/partDetection.ts：仅 VectorPartsStatus 类型增加可选 partialBytes。
- scripts/test-vector-parts-status.mjs、scripts/test-vector-parts-ui.mjs：增加 partialBytes、错误原文、续装、换源、三主题及窄窗口断言。R2 状态脚本的打包产物沿用 TEMP，UI 补充镜像帮助文案与取消安装无失败提示断言。
- 本目录：说明、复现脚本、测试日志与截图。
- .cargo/config.toml：仅本 worktree 将 target、TEMP/TMP/TMPDIR、ORT_CACHE_DIR 改到 work/build-cache/p12x-vinstall 下；**此配置改动不合并**。

## 验收

| 命令 | 退出码 | 结果/日志 |
|---|---:|---|
| cargo test --offline --manifest-path src-tauri/Cargo.toml vector_parts -- --nocapture（首轮历史，R2 未重跑） | 101 | 既有 ort-sys 构建脚本尝试下载缺失的 ONNX Runtime，被沙箱网络拒绝（10013）；见 cargo-initial.log，完整原生宿主未编译通过 |
| cargo test --offline --manifest-path work/build-cache/p12x-vinstall/rust-harness/Cargo.toml vector_parts -- --nocapture | 0 | R2：40 通过，0 失败，2 忽略，8 非 vector_parts 测试被过滤；见 r2-rust-tests.log；首轮 37 通过保留于 rust-tests.log |
| node scripts/test-vector-parts-status.mjs | 0 | R2：状态缓存、取消、partialBytes 与安装失败文案原样传递；r2-status-tests.log |
| node scripts/test-vector-parts-ui.mjs | 0 | R2：真实 React 与假 Tauri 命令；全部原断言及镜像帮助文案、取消安装无错误断言通过；32 张截图；r2-ui-tests.log、r2-ui/results.json |
| node node_modules/typescript/bin/tsc --noEmit | 0 | R2：无类型错误；r2-tsc.log（无输出） |
| npm run build -- --configLoader runner --outDir work/build-cache/p12x-vinstall/dist | 0 | R2：构建成功；现有大 chunk 提示与 npm store-dir 提示不影响退出码；r2-build.log |

替代 crate 在本任务 G 盘缓存内，通过 #[path] **直接引用同一份** src-tauri/src/vector_parts.rs、vector_parts_tests.rs（由原模块引用）、media_process.rs、sysproxy.rs；没有复制下载实现、改断言、模拟 reqwest 或模拟文件系统。复用 src-tauri/Cargo.toml 中既有依赖声明和 Cargo.lock，不包含与本任务无关的 ort；可运行本目录 run-rust-harness.ps1 重建并执行。

本地服务器覆盖：首次断流后正确 Range 续传、200 忽略 Range、416、完整半成品零请求、错误哈希、取消保留、退避期间取消、重试耗尽保留、声明超大小、分块流式超大小、错误范围起点/总长/空范围、跨主机 302 保留 Range、HTTP 404 不重试、旧半成品超大小、完整坏半成品零请求、跨源续传。R2 将旧“短成功响应校验失败”改为短 200 成功续传，新增每次只返回 1 字节的 206（6 次请求拼全并核验最终哈希）、503 与有字节断流交替（9 次请求、8 次重试，进展后计数清零）、短响应后取消仍保留新增字节；普通取消与退避取消均断言错误完整等于原始取消文字。状态回归断言同大小坏内容计入 partialBytes、大小不符不计入，同时 verify 仍拒绝错误哈希。保留了第一次失败日志 rust-first.log：3 项因 Windows 测试服务器接受的 socket 非阻塞标记导致 WouldBlock，修正测试服务器为阻塞读取后通过，未放宽断言。

回归前证据：ui-red.log 显示旧 UI 缺少续装按钮；rust-red.log 显示旧实现未处理完整半成品直接校验。以上失败日志是历史证据，不是最终结果。

R2 回归前证据：r2-rust-red.log 为 33 通过、7 失败、2 忽略；同大小文件进度、取消原文断言失败，短响应与重试测试因旧实现未继续请求而使本地服务器超时；r2-ui-red.log 为旧镜像帮助文案断言失败。修正后以上用例全部通过。R2 全程由本人完成，未使用子智能体、外部编码服务或独立 Codex CLI；QA 端口为 1447，TEMP/TMP/TMPDIR、Rust target、测试与构建缓存均位于 work/build-cache/p12x-vinstall 内。

## 未验证范围

未执行约 1.4GB 真实下载、官方/镜像真实 CDN 网络传输、真实模型推理、原生 GUI 安装全流程、真实关软件后重开续装、30 秒无数据的实际耗时场景。取消与断网的保留/恢复通过本地真实 HTTP 和磁盘测试验证，不能等同所有关机/断电与外网组合实测。完整 cargo 测试仍需在具备 ONNX Runtime 缓存的环境运行；real_install_and_detect 与 copied_install_quick_status_benchmark 继续保持 ignore，本轮未执行。没有付费模型请求。
