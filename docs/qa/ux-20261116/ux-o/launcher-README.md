# ux-o 独立后台回归启动器

仅新增 `scripts/qa/run-integ-detached.mjs`、`scripts/test-integ-detached-launcher.mjs`。未修改产品、业务测试、现有驱动或策略；未提交、推送、启动用户软件或运行整套回归。界面无变化：这是命令行启动辅助工具。

## 使用与行为

```powershell
node scripts/qa/run-integ-detached.mjs <输出目录> [驱动参数…]
```

前台用 `detached: true`、`unref()` 派生同一脚本的 `--monitor` 模式。只等待监视进程取得锁、启动驱动及写入初始记录，随后退出并打印 `monitorPid`、日志及记录路径。监视器不依赖前台 IPC 的存活，独立运行 `node scripts/run-p13-integ.mjs [驱动参数…]`。

- 输出目录：`regression.log` 合并驱动 stdout/stderr，最后一行是 `exit=<退出码或信号>`；`launcher.json` 保存原始参数、实际命令、各 PID、起止时间、退出码/信号及临时目录；源摘要存在时复制 `summary.json`。
- 环境：除 TEMP/TMP/TMPDIR 外原样继承；三个变量分别保留已有 G 盘绝对路径，否则设为当前仓库 `work/build-cache/tmp`，不写死用户目录、不改全局环境。
- 默认锁：`work/build-cache/p13-integ/.detached.lock`，`wx` 原子创建，保存监视 PID、驱动 PID 和所有权 token。监视器或其遗留驱动仍存活时拒绝第二次启动；死 PID 锁串行回收，竞争失败者不覆盖新锁。
- 收尾先复制摘要、写结束记录、写日志尾行并关闭日志，最后只删除自己 token 对应的锁。锁消失代表归档完成。启动失败也先清理再向前台报告。
- `--driver`、`--summary`、`--lock` 和 `MOMO_QA_DETACHED_LOCK` 仅供测试；`--` 后参数全部原样交给驱动。`--help` 已注明。

结束记录采用原子替换。Windows 短暂文件占用导致 EPERM/EACCES/EBUSY 时，在原写入路径内有界重试最多 2 秒。异常遗留且不明的 `.reclaim` 回收标记目录保守拒绝并保留供核查，不递归删除目录；常见的死 PID 主锁已覆盖自动恢复测试。

## 验收证据

所有命令进程显式设置 TEMP/TMP/TMPDIR 为本仓库 `work/build-cache/ux-o/tmp`；假驱动测试额外传入非 G 路径只为验证回落，没有向这些路径写文件。测试全部使用证据目录内的独立锁，没有使用真实回归锁或真实驱动。

| 命令 | 结果与退出码 | 证据 |
| --- | --- | --- |
| `node scripts/test-integ-detached-launcher.mjs`（RED） | 预期失败，1；启动器不存在，断言启动成功失败 | `launcher-test/launcher-red.log`、`launcher-red.json` |
| 同上（第一轮） | 1；前四项通过，Windows 原子替换遇短暂 EPERM，保留失败日志 | `launcher-test/launcher-green-1.log`、`launcher-green-1.json`、`case-bvufzm/foreign-owner/regression.log` |
| 同上（修复 Windows 占用） | 0；5 项通过 | `launcher-test/launcher-green-2.log`、`launcher-green-2.json` |
| 同上（完成屏障及环境补测） | 0；6 项通过，最新完整验证 | `launcher-test/launcher-green-3.log`、`launcher-green-3.json`、`launcher-test-results.json` |
| `node --check scripts/qa/run-integ-detached.mjs` | 0 | `launcher-test/launcher-checks.json` |
| `node --check scripts/test-integ-detached-launcher.mjs` | 0 | 同上 |
| `node scripts/qa/run-integ-detached.mjs --help` | 0 | 同上及 `launcher-help.log` |

最新完整验证目录：`launcher-test/case-Ne7WMU/`。六项覆盖：

1. 前台退出后假驱动仍在运行；活锁二次启动拒绝且原锁不变；多行 stdout/stderr、真实 exit=3、摘要复制及完整元数据。
2. 两个启动器竞争同一死 PID 锁，只启动一个监视器，结束清锁。
3. 摘要缺失时正常结束，不遗留摘要或锁。
4. TEMP/TMP/TMPDIR 非 G 或空值分别回落当前仓库 G 盘目录。
5. 输出路径无法作为目录创建时，失败启动释放自己的锁。
6. 锁被另一 token 替换后，旧监视器不删除新所有者的锁。

测试使用状态与退出先后验证前后台分离，没有固定启动耗时门槛。每次假驱动启动的参数、时间、PID、输出和退出码记录在 `launcher-test/launcher-commands.jsonl`；最终实现文件 SHA256 记录在 `launcher-test/launcher-final-files.json`。

本轮只有少量假驱动、JSON 与日志证据；未建立编译目录、安装副本或项目副本。未验证真实长时回归、真正关闭用户终端或操作系统强制终止进程；这些没有作为已通过范围报告。
