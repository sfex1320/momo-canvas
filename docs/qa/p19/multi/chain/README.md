# P19 multi 生产链路离线验收

`node scripts/test-agent-multi-chain.mjs` 最终退出 **0**，70项断言。端口2092已关闭，临时文件位于当前工作区 `work/build-cache/p19-multi/chain`；没有真实网络、模型、OCR、ComfyUI或AppData访问。

测试保留生产 `bridge.validate/apply/inspect/execute/review`、模型检查、原调度器、`CanvasRunnerPolicy`、`multiStepHuman`、`multiStepRunner`、`agentImageDispatch`、图片请求记录及派生质量门。Store、文件传输、模型回复和与本次无关的旧事务边界隔离；文本回复和两张PNG为离线输入，PNG读取使用真实浏览器解码。`runner` 运输边界仅执行当前节点，并注入真实 `CanvasRunnerPolicy` 和多阶段runner，不递归运行上游。

| 用例 | 最终状态 | 图片实际提交桩 |
| --- | --- | --- |
| 分镜正文→落图→准备→两笔逐镜生图→重新解码→检查 | succeeded | 2笔done，各0.12估算 |
| 模型明确安全拒绝 | failed | 1笔failed，不出第二镜 |
| 已提交结果未知，重开调度 | needs_review | 1笔unknown，重开不新增 |
| 模型返回损坏PNG | failed | 1笔已入库但内容失败，不出第二镜 |
| 费用未知且未授权 | waiting_approval | 0笔，未创建图片意图 |
| 费用未知且已用原限制显式授权 | succeeded | 2笔done，估算保持null |
| 角色卡提问→用户2项改1项→确认→继续 | succeeded | 1笔，只生成portrait |

修前链路实际发现多阶段异常后节点仍为running：调度器虽先记failed，提交后检查又把它误认成手动运行，覆盖为needs_review并丢失原错误说明。根协调任务在多阶段runner补充同源失败终态，保留原错误与部分图片；修后上述原failed断言实际通过，没有放宽断言。修前证据保留在 `failure.json`，最终结果为 `summary.json`。

没有修改任何已有测试断言或排除登记。本脚本不替代真实付费模型、原生桌面交互和视觉质量验收；原多阶段runner的队列/取消入口由根任务及现有runner测试验证。
