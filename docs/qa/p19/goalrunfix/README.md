# P19 goalrunfix：历史记录兼容

继续上一轮 goalrun 改动；未提交或推送。完整说明已追加到 [goalrun README 的“紧急修正：历史记录兼容”](../goalrun/README.md#紧急修正历史记录兼容)。

读取/恢复显式使用历史校验，允许原本合法的 factor=1、旧完成证明和旧处理方式枚举；新的规划、返工参数、追加、执行回执及当前完成继续严格检查。结构、类型、范围、DAG、来源和历史不可改写守卫保留。

- 新回归根端18/18、上一轮定向17/17、两项冷存储、最终凭证回归7/7、类型检查、构建与打包预检均退出0。
- Agent家族冷跑退出1：229通过、71失败。唯一新增的测试驱动问题修复并独立复验后，合并为230通过、70项既有失败，无新增失败；未二次整跑。详见 [失败对比](agent-family-comparison.json) 和 [剩余名单](remaining-known-failures.md)。
- [汇总](summary.json)、[变更文件及SHA](changed-files.json)、[校验审计](validation-audit.json)、[18组回归](history-final.json)、[17项定向](targeted-17.json)、[冷存储](cold-storage.json)、[完整打包预检](bundle-check.json)、[最终受影响入口预检](bundle-final.json)。红测证据 `history-red*.json` 保留。
- 界面无变化；沿现有任务卡展示。三主题与360px截图在 [ui/](ui/)，逐图确认尺寸、未通过原因、详细记录和继续入口可见。

没有运行整套业务回归或真实GPU、ComfyUI、OCR/Python、网络/付费模型、原生MOMO，也没有读取用户AppData或完整用户账本。Claude仍需补齐既有夹具、中央回归和真实应用验证。未改Rust、依赖、预期失败或排除登记。

清理未执行：本轮已核对19个绝对路径、零链接点，并保存全部关键证据；随后删除操作在CreateProcess前被自动审批以 blocked by policy 拒绝，未给出更具体原因。没有换命令、工具或权限模式绕过。缓存保留645547341字节（615.64 MiB），释放0；node_modules仍为27项。上一轮goalrun缓存及全部夹具未触碰。详见 cleanup.json（goalrun README对应 ../goalrunfix/cleanup.json）。
