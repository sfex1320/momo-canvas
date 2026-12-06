# Grsai 测试端口小修验收

## 修改

- `scripts/test-grsai-parameters-ui.mjs`：保留缺省端口 2096；显式提供 `MOMO_QA_PORT` 时，仅接受 1–65535 的整数，不再限定 2080–2099。
- `scripts/test-grsai-image-spec.mjs`、`scripts/test-grsai-protocol-migration.mjs`：检查后无需修改。两者不监听端口、不写死 worktree 绝对路径，证据优先使用 `MOMO_QA_EVIDENCE`。
- 仅测试运行配置变化，不修改产品界面或旧画布、旧节点数据。

## 验证

执行时 `TEMP`、`TMP`、`TMPDIR` 均为当前工作区的 `work/build-cache/grsai/tmp`，每次运行的 `MOMO_QA_EVIDENCE` 分别指向本目录下对应子目录；界面测试使用独立 `MOMO_QA_CACHE`。两列分别为不设置 `MOMO_QA_PORT` 和设置为 `1512`，数值为进程退出码。

| 命令 | 缺省 | 1512 | 每次检查数 |
| --- | ---: | ---: | ---: |
| `node scripts/test-grsai-parameters-ui.mjs` | 0 | 0 | 8 |
| `node scripts/test-grsai-image-spec.mjs` | 0 | 0 | 9 |
| `node scripts/test-grsai-protocol-migration.mjs` | 0 | 0 | 14 |

- 修改前，以 `MOMO_QA_PORT=1512` 运行界面测试，退出码 1，复现原 2080–2099 断言失败。
- 使用 `node -` 提取界面测试中实际端口校验语句核验：缺省、1、1512、2304、65535 接受；空值、0、-1、65536、1.5、`abc` 拒绝；退出码 0。
- 验证结果 JSON 与截图文件存在，检查程序退出码 0。界面测试三主题及窄窗截图分别位于 `ui-default/evidence/`、`ui-1512/evidence/`，各 33 张。
- 网络和模型调用由测试阻断；没有进行真实生图。未运行整套回归。
- 测试启动前已有其他未提交改动，本次保留。界面测试修复前的 1512 断言失败为复现证据；本次验证无新增测试失败。

## 缓存清理限制

自动执行策略阻止删除本次 `ui-default/cache/` 和 `ui-1512/cache/`，返回理由为 `blocked by policy`；目录暂时保留，未尝试绕过。
