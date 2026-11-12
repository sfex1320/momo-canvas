# P19 派生能力实施与验收

目标：登记表统一字段/schema、校验、来源、费用、可用性、执行与确定性交付检查。先迁移旧两项，再并行接入图片几何、语义抠图、视频放大和显式分区放大。

- [x] 保存旧两项完整描述/schema快照与agent家族基线。
- [x] 主Agent完成登记表，旧测试断言不变。
- [x] 固定接口后按互不重叠文件并行实现能力与测试。
- [x] 集成规划、节点、执行、证据、交付，保留源节点和溯源线。
- [x] 三主题/窄窗口截图与能力清单。
- [x] 相关测试、agent家族、bundle-check、tsc和构建，记录实际退出码。

边界：不修改Rust、本机MCP、AGENTS和回归策略；不提交；不执行真实模型、SAM/Python或ComfyUI；全部临时文件在此工作区G盘。失败保留产物并待审阅。

兼容：enhanceLocal/vectorize目录及schema保持，分区放大单独用imageEdit.operation=hybrid且核对用户原话，不扩宽旧engine枚举。
