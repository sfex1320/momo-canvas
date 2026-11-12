# 多阶段人工确认离线验证

`node scripts/test-agent-multi-human.mjs` 实际退出 0，共 16 组检查。证据 `summary.json` 由脚本在通过后写入。

脚本运行真实 `multiStepHuman.prepareAgentMultiTask/answerAgentMultiQuestion`、`multiStepPolicy`、`goalSupervisor.agentGoalObservation/runAgentGoalSupervisor`、计划 schema/校验及角色正文解析。只隔离 Board/Run 持久介质、来源读取、本地拆件识别和不可使用的图像处理端口；没有真实模型或网络请求，没有启动浏览器或占用端口。

覆盖内容：免费拆件识别后进入原 `goalSupervisor.waiting_user`，问题沿用既有选项；总控读取同一问题并停止调用模型；真人调整框、勾选后确认当前实际选择；再次准备从原任务继续，不重新识别、不另建任务、不重规划；选择跳过重绘后图片请求数为 0；角色卡按真实上游 JSON 准备，确认当前素材勾选，确认后再改勾选会重新提问；回答时来源、模型、画布及异步期间版本变化均拒绝旧确认；非法回答或模型计划中的伪造确认字段被拒绝。

此脚本验证多阶段人工步骤和原总控等待协议。完整 UI 回答入口 `answerAgentPersistentGoal` 的后续调度仍由主任务链路及既有 Host 测试覆盖；本脚本不把依赖注入阶段测试当成真实桌面或真实模型验收。
