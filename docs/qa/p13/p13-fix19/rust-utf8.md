# P13-W20：常驻进程测试桩 UTF-8

结论：已验证根因并修复测试桩。仅加入中文测试目录时 3/6 失败（退出码 101）；增加输入 UTF-8 后同一命令 6/6 通过（退出码 0）。未发现需要修改产品代码的中文路径编码问题。

工作区：`G:/Project/momo-wt/p13-fix19`；分支：`codex/p13-fix19`；基线树：`5adbcf67124b793fc5839c4049934392861ba4b6`。本任务开始时 `poster_local.rs` 与该树一致；保留工作区已有其他改动，不提交、不推送。

## 根因与改法

Windows PowerShell `5.1.26100.9818` 默认 `InputEncoding.CodePage=936`。原测试桩只设置 `[Console]::OutputEncoding`，Rust 写入的 UTF-8 JSON 在 `[Console]::ReadLine()` 被按代码页 936 解码。独立管道检查中英文路径往返相同，`rust-tests-中文/任务` 却返回 `rust-tests-涓枃/浠诲姟`。输出 UTF-8 无法恢复已经读坏的路径，因此回执校验不匹配，慢任务也不能在正确位置写入 `entered`。

改动仅在 `poster_local.rs` 的 `#[cfg(test)]` 部分：

- 目录从 `../work/build-cache/p13-speed/rust-tests` 改为 `../work/build-cache/p13-fix19/rust-tests-中文`，保证英文工作区也覆盖中文路径。
- 在既有输出编码设置之前加入输入编码；两者均使用 `[System.Text.UTF8Encoding]::new($false)`，即无 BOM UTF-8。
- 未修改测试断言、超时或产品代码；原文件 CRLF 换行保持，裸 LF 为 0。

## 先失败，再修复

| 阶段 | 唯一变化 | 结果 | 退出码 | 测试用时 |
| --- | --- | --- | --- | --- |
| 红阶段 | 仅固定中文目录，保留旧输入编码 | 3 通过 / 3 失败 | 101 | 5.06 秒 |
| 绿阶段 | 同一中文目录，加入无 BOM UTF-8 输入编码 | 6 通过 / 0 失败 | 0 | 1.57 秒 |

红阶段失败：

- `starts_reuses_and_expires_when_idle`：`常驻进程任务回执不匹配`。
- `crash_is_reported_and_next_task_restarts`：`常驻进程任务回执不匹配`。
- `cancellation_kills_only_own_worker_and_allows_restart`：`assertion failed: entered`。

修复后以上三项及路径边界、线程/OCR 参数边界、启动失败回收/单次模式均通过，0 跳过。二进制目标另有 0 项测试，正常退出。首次离线编译加测试总用时 172.06 秒，复用同一 target 的绿阶段 23.79 秒。Cargo 有既有 unused/dead_code/non_snake_case 警告，未修改无关代码。

## 产品管道审查

没有发现需要修改产品代码的同类问题，依据如下：

- `poster_local.rs:49` 的 `python_command` 已设置 `PYTHONUTF8=1`、`PYTHONUNBUFFERED=1`；常驻与单次 Python 都复用它。
- `resident_task` 用 `serde_json::to_string` 序列化路径，`writeln!` 经 `ChildStdin` 写 UTF-8 字节并 `flush`，不经过系统代码页转换。
- `start_resident` 用 `BufReader::lines()` 以 UTF-8 读 stdout，再交 `serde_json::from_str`。回执仍按真实路径 `canonicalize` 比对，没有放宽判定。
- `tools/poster/worker.py:207` 的 `serve` 从 `sys.stdin` 读 JSON 路径，使用 `json.dumps(..., ensure_ascii=False)` 输出回执并刷新；Python 的 UTF-8 模式覆盖重定向的标准输入输出。任务 JSON 文件也显式以 `encoding='utf-8'` 读写，worker 没有重新配置 stdin/stdout 编码。

本结论为代码审查；本环境未运行真实 Python、OCR、LaMa，也未做原生 GUI 验收。真实子进程回归使用 PowerShell 桩，不将其冒充真实模型验收。

## 命令与落点

基础验收命令（红、绿相同）：

```powershell
cargo test --offline --manifest-path src-tauri/Cargo.toml --features ort/alternative-backend poster_local
```

实际执行在该命令上增加 `--target-dir`，以及以下进程环境/命令行覆盖；完整 argv 保存在 [汇总 JSON](rust-utf8-results.json)。

- `cargo 1.95.0`、`rustc 1.95.0`，全程离线。
- `TEMP/TMP/TMPDIR=G:/Project/momo-wt/p13-fix19/work/build-cache/p13-fix19`；三者均以 `--config env.<KEY>.value="..." --config env.<KEY>.force=true` 覆盖本地 Cargo 的强制配置。
- `CARGO_TARGET_DIR` 和 `--target-dir` 均为 `G:/Project/momo-wt/p13-fix19/work/build-cache/p13-fix19/cargo-target`。
- `ORT_CACHE_DIR=G:/Project/momo-wt/p13-fix19/work/build-cache/p13-fix19/ort`，也通过同样的 `--config` 覆盖；不复用主仓的写入目录。
- `TAURI_CONFIG={"bundle":{"resources":[]}}` 仅用于测试进程；`.cargo/config.toml` 不编辑、不纳入补丁。

汇总 JSON 含默认代码页探针、精确命令、前后完整测试输出、退出码、源码/日志 SHA-256 及改动范围审计。原始编译日志与前像保存在 `work/build-cache/p13-fix19/rust-utf8/`，不复制完整构建产物进证据目录。

本任务只修改 `src-tauri/src/poster_local.rs` 测试部分及本证据 Markdown、JSON；产品段与前像一致。不读写其他项目或 AppData，不启动/强杀/重启 MOMO，无付费请求、无外部 Agent。
