# 构建存储迁移执行记录（2026-10-25）

## 当前状态：三个旧工作树迁移完成

最后实际核验：2026-10-25T11:18:11Z。三个矢量专项旧 C 工作副本已完成保全、原生归档、G 盘 Git 状态恢复及 C 残留清理。C 盘当时可用 260,392,591,360 字节，约 242.5 GiB；容量会随其他程序变化。主开发目录继续为 `G:/Project/momo智能画布`。

|旧副本名|保留的 G 工作树|核验结果|
|---|---|---|
|momo-vector-rebuild|`work/migrated-c-worktrees/20261025/momo-vector-rebuild/momo智能画布`|原 HEAD、索引、锁与管理文件保留；C 原目录不存在|
|momo-vector-editor-ui|`work/migrated-c-worktrees/20261025/momo-vector-editor-ui/momo智能画布`|原 HEAD、索引与管理文件保留；C 原目录不存在|
|momo-vector-final-qa|`work/migrated-c-worktrees/20261025/momo-vector-final-qa/momo智能画布`|原 HEAD、索引与管理文件保留；C 原目录不存在|

三个 G 工作树均实际运行 `cargo metadata --offline --locked --no-deps`，在未设置 `CARGO_TARGET_DIR` 时，默认 target 均为 `G:/Project/momo智能画布/src-tauri/target`，清单路径全部位于 G。这是路径与依赖解析核验，不冒称重新构建过三个历史版本。

原生归档的阻塞来源已查清：本专项 15 个已结束的直属技术子任务继承了工作树附件，尽管 cwd 已在 G，未归档的附件引用仍会阻止归档。逐个核实终态、经官方接口归档这些子任务后，三个官方工作树归档均真正完成。没有中断其他用户任务。

接口的 queued 返回值未直接当成完成；另行核实 archived_worktree 附件、C 内部工作树与旧管理目录消失，以及三个真实原生快照的父提交等于原 HEAD 后，才记录完成。随后恢复 G 原始 Git 管理数据并实际 `git worktree repair`；只有指向 G 的 backlink 改变，原索引、已有锁及主项目索引/锁保留。原生归档后 C 外壳剩余 1,654 文件、553,327,661 逻辑字节，再逐文件双端 SHA256 核对，确认无注册工作树和 reparse 越界后精确清理三个外壳。没有手动绕过原生保护删除 checkout。

未触碰仍在执行的“实现 Momo Agent P0 核心闭环”和“审查软件规范文档”。

## 其他会话尚未全部迁完

另外仍有 12 个注册在 C 的旧副本：10 个 MOMO、2 个弹宠。其中 `native-shutdown-guards`、`metrics-clarity-backend`、`metrics-clarity-popup` 三个副本确认存在 C 盘 Cargo 编译产物；其余只证明目录仍在 C，不据此推断正在编译。另有一个 WorkBuddy 的 C 注册路径，仅有注册证据。这些副本未纳入本次三个矢量副本的删除范围，未擅自移除或中断其任务。

原来的 MOMO Agent 主任务已有真实 G 盘 `cargo check` 成功证据，所以使用 G 编译的不只有当前会话。全局路径偏好与环境配置不会自动搬走历史文件，也不能保证已运行的其他会话热加载配置。

Codex 九项进程临时/缓存环境已持久设为 G；项目 Cargo 默认 target、强制 TEMP/TMP/TMPDIR 和 ORT 缓存均在 G。每次构建仍显式检查本次环境、CLI 覆盖和实际 target，复用相关项目缓存。Windows 用户/系统 TEMP、账户、模型、认证及已安装工具链保持原设置。

主要证据位于 `work/agent-runs/20261021-vector-path-quality/`：

- `storage-occupancy-root-20261025-1/THREE-WORKTREES-MIGRATED-AND-VERIFIED.json`：三个工作树、原 Git 状态与实际 Cargo 默认路径。
- 同目录 `ACTUAL-NATIVE-ARCHIVE-SNAPSHOT-MAPPING.json`、`POST-OWNED-ARCHIVE-REFERENCE-COUNTS.json`：真实快照和占用解除证据。
- `storage-git-admin-recovery-resumed-20261025-1/`：逐个 G Git 恢复收据。
- `storage-residual-c-final-20261025-1/RESIDUAL-PAYLOAD-VERIFIED.json`、`RESIDUAL-REMOVAL-COMPLETED.json`：最后双端核对与清理结果。
- `storage-other-session-build-audit-20261025-1/REPORT.md`：其他会话的剩余 C 路径清单。
- `storage-final-evidence-cross-20261025-1/REPORT.md`、`ROOT-REVIEW.json`：独立重核三个真实快照、原 Git 状态和三次 Cargo 默认路径，Root 已全文审阅核验器并核全部冻结文件。未重哈希完整 280GB，不扩大既有保全证据的结论。

恢复入口为 `LATEST-CHECKPOINT.json`。不要恢复已归档旧技术子任务或重放删除脚本；继续使用主 G 项目开发。build25 尚未通过本轮完整 Illustrator/MOMO 验收，存储迁移完成不代表可用内测版完成。

## 历史记录（以下为归档阻塞解除前的状态，已被上文取代）

更新时间：2026-10-25T07:16:13.973550+00:00。C 盘当前可用 231,483,174,912 字节（约 215.6 GiB）。

三个旧 C 工作副本已完整保全至本项目 `work/migrated-c-worktrees/20261025/`：455,261 个文件、279,729,162,338 逻辑字节；复制阶段逐文件双端 SHA256 一致。主开发目录继续为 `G:/Project/momo智能画布`。

|已实际执行的清理|文件数|逻辑字节|对应执行窗口空闲增量|
|---|---:|---:|---:|
|先前 CORE native target|13,617|28,099,683,267|23,471,497,216|
|已核编译二进制单文件批次|245,696|208,275,335,830|186,640,187,392|
|经修复与独审的COFF补充批次|2,838|14,384,057,346|9,935,147,008|

逻辑字节包含硬链接重复路径；空闲增量也可能受同一时段其它程序影响，不等同于精确分配簇统计。

主批实际退出码 0。随后由 Root 阅读的固定只读核验器真实退出 0，完整检查455,261条记录：已选245,696文件在C缺失、G仍为原尺寸/mtime的普通编译文件；195,948个未选文件仍在C，3份.gitignore仅有已记录的追加；先前native的13,617项缺失与原收据严格对应。25个Git管理小文件、主索引与原有锁均未变化。此收尾步骤检查元数据和格式头，没有重新哈希全部280GB载荷。

完整核验：`work/agent-runs/20261021-vector-path-quality/cache-cleanup-postverify-20261025-1/ROOT-POSTVERIFICATION-ACCEPTED.json`。逐批清理日志：`root-cache-binary-review-20261025-1/EXECUTION.jsonl`。已有清理日志禁止盲目重放。

Codex九项进程临时/缓存路径已经持久设为G；项目Cargo默认target与强制TEMP/TMP/TMPDIR也在G。真实Cargo离线锁定解析690包全部路径G，pnpm store实际查询G。规则已写入全局AGENTS，适用于后续项目及协作Agent；新建隔离副本须核实落点，内置工具默认C时改用显式G路径。详情见 [构建存储规则](BUILD_STORAGE_POLICY.md)。Windows用户/系统环境、账户、模型与认证保持原有设置。

COFF补充批次已修复重定位引用边界并经Root61项、4个真实G样本及独立23项回归通过；真实清理2,838项与增量核验均exit0，准确日志集合闭合，G副本尺寸/mtime/结构保持。其余193,110个C文件另行逐项只读核验全部保留，25份Git管理文件、主索引和原有锁在最后归档拒绝后仍未变化。原错误稿与失败样本完整保留，未降低测试门槛。累计已清理262,151个编译文件；逻辑字节250,759,076,443，不等同于精确物理回收量。

尚未完成的是三个旧工作副本的移除：所有本专项自有进程与子任务完成后再逐个调用受支持归档，仍均返回 `Another active task still uses this worktree.`。因此C原件、Git管理及锁保留，没有手动删checkout或改归属。G镜像是完整保全副本，尚未修复为独立注册的Git工作树；普通开发继续使用主G项目。最终收据与真实工具拒绝原文在 `work/agent-runs/20261021-vector-path-quality/root-storage-final-20261025-1/`。

最新状态及准确恢复入口为 `work/agent-runs/20261021-vector-path-quality/LATEST-CHECKPOINT.json`。原矢量质量任务仍保留；build25未新增Illustrator/MOMO完整验收，不能将存储整理当作可用内测版交付。
