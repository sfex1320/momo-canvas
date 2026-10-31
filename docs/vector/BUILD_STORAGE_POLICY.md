# 构建存储约束（2026-10-25）

当前收尾状态：本专项三个旧 C 工作树已官方归档、G 原 Git 状态恢复并清理 C 外壳；三个实际 Cargo metadata 默认 target 全部为 G。占用来源、证据和其他会话尚未迁移的范围见 [迁移记录](STORAGE-MIGRATION-20261025.md)。下文中“归档仍拒绝”“旧缓存保持原位”为当时阶段说明，已被当前迁移授权及完成记录取代。全局环境不会自动迁走其他历史 C 工作树；每次构建仍须核对实际 cwd、CLI 覆盖和缓存路径，不能假定其他运行中的会话热加载。

用户要求编译固定 G 盘，并位于相关项目目录。此规则覆盖先前默认把 managed worktree 或 target 建在 C 盘的做法。仅为本项目配置，不改变系统/用户级环境，也不迁移或清理旧缓存。

|用途|固定或允许路径|
|---|---|
|原生默认 Cargo target|`G:/Project/momo智能画布/src-tauri/target`|
|矢量 prepare 原显式 target|`G:/Project/momo智能画布/tools/vector/worker/target`|
|Cargo 子进程 TEMP/TMP/TMPDIR|`G:/Project/momo智能画布/work/build-cache/tmp`|
|隔离研究源/target/临时|当前 G 盘 `work/agent-runs/20261021-vector-path-quality/<独占任务>/`，或项目 `work/build-cache/`|

项目根 `.cargo/config.toml` 的 `[build] target-dir` 保持现有原生 collector 的 `src-tauri/target` 路径可用。`[env]` 三项均 `force=true`，只作用于 Cargo 启动的编译器/build.rs等子进程，不修改父 shell、系统或用户级环境。

Cargo 查找配置以调用工作目录为起点；从项目外仅传 `--manifest-path` 不保证发现项目配置。应从项目内执行，必要时显式传本项目配置。优先级为 CLI `--target-dir` 高于 `CARGO_TARGET_DIR`，后者高于项目默认，因此每次执行前都必须确认覆盖值和 Cargo metadata 的 `target_directory` 是预期 G 盘绝对路径。不要把临时覆盖写入用户级配置。

`tools/vector/prepare.ps1` 已有显式 worker target，不在本次修改范围。普通手工 worker Cargo 命令若无覆盖则使用项目根默认 native target；运行 prepare 的显式路径仍优先。验证 metadata 时用进程内 `CARGO_TARGET_DIR` 镜像该 worker 覆盖，metadata本身不支持build的 `--target-dir` 选项。

直接 rustc、CMake、pnpm/打包脚本及研究 runner 不会自动受此 Cargo target/临时配置约束，调用者须检查并在单次进程显式指定 G 路径。禁止默认回落 C 盘。验证用极小无依赖 crate 放在独占 G 目录，实际 build 使用该目录的显式 G target，避免争用正在工作的原生 target；native/worker实际默认值另用 metadata核实。

本策略不授权启动/重启 MOMO、不改变模型账户/依赖/算法、不移动或删除任何旧缓存。已有 C/G 缓存保持原位。

## 本次用户追加的迁移与清理授权

用户随后明确要求相关项目文件和编译文件全部迁到 G、清理 C 盘多余文件，并将该偏好永久用于所有 Codex 任务。此授权覆盖上段“旧缓存保持原位”的当前迁移范围；不延伸到其他正在使用的项目或系统文件。

本专项三个 C 盘工作树先完整镜像到 `work/migrated-c-worktrees/20261025/`，逐文件 SHA256 核对，保留真实硬链接，并记录不跟随的 reparse 项。全部失败、跳过项和 Git 关联处理完毕后，再移除相应 C 盘原件。执行策略的拒绝不得绕过。

全局 `C:/Users/96311/.codex/AGENTS.md` 已追加所有项目构建与临时目录使用 G 的永久偏好；用户级 `config.toml` 仅给原 `shell_environment_policy.set` 增加 TEMP/TMP/TMPDIR=`G:/CodexData/tmp`，其他配置逐值不变。现有会话是否热加载不作假定，本轮子进程仍显式设置 G 临时目录。Codex 设置界面的 Worktree root 尚未修改，等待此前电脑控制取消后的重新授权。

## 2026-10-25 缓存路径补齐与恢复

在上述首轮配置之后，已给 Codex 的进程环境继续补齐以下路径；模型、认证、其余原配置和 Windows 用户/系统环境保持原值。当前运行中的会话不假定自动热加载，实际构建命令仍显式传入这些环境值。

|环境键|持久路径|
|---|---|
|`CARGO_HOME`|`G:/CodexData/cache/cargo`|
|`NPM_CONFIG_CACHE`|`G:/CodexData/cache/npm`|
|`NPM_CONFIG_STORE_DIR`|`G:/CodexData/cache/pnpm-store`|
|`XDG_CACHE_HOME`|`G:/CodexData/cache`|
|`XDG_STATE_HOME`|`G:/CodexData/state`|
|`PIP_CACHE_DIR`|`G:/CodexData/cache/pip`|

已有 Cargo registry/git 缓存共 76,656 个文件、2,373,609,585 字节已复制到该 G 路径，逐文件流式 SHA256 与独立目的端重读一致。原共享工具缓存与已安装工具链保留；未移动账户配置或 Rustup。真实 `cargo metadata --offline --locked` 解析 690 个包，所有清单路径在 G，其中 689 个注册表依赖使用 G 缓存，target 为本项目 G 目录；pnpm 实际 store 查询为 G 的 `pnpm-store/v10`。

全量迁移曾因一个旧 vendor 目录的 size 从 0 变为 4096 拒绝，保留原失败。两次独立复核确认其 134 个文件、29 个目录及全部 SHA 与复制记录一致，仅重封该字段和派生清单绑定，未改核验算法。后续中断的核验没有作为成功结果；恢复入口为 `work/agent-runs/20261021-vector-path-quality/LATEST-CHECKPOINT.json`。必须取得当前批准只读核验的真实零退出和完整结果，才允许进入 C 原件清理。

可选 PowerShell 环境辅助入口因正常执行策略拒绝而未采用，源代码与拒绝记录保留在检查点证据目录，不修改执行策略或留下未验证的项目入口。永久配置不依赖该辅助文件。

## 2026-10-25 执行收尾

两批精确编译文件清理已实际完成并独立复核；全量G保全、全局九项路径与当前C空闲详见 [执行记录](STORAGE-MIGRATION-20261025.md)。三个旧C工作副本的受支持归档仍被活跃任务引用保护，保留原件和Git管理，不将该拒绝转成手动删除。后续开发使用主G项目；新隔离目录须先核最终G落点，复用项目缓存。
