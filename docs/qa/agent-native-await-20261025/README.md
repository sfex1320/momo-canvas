# 原生媒体上下文异步读取验收

原生异步旧结果竞争补验（2026-10-24T17:24:52.175Z，限定PASS）：在实际加载的生产模块最终await边界冻结原事实，调用原boardStore切换既有picked。页内真实Comfy历史与页外原已提交采用的技术任务均准确拒绝过期读取；页外实际任务页为空、资产页含原当前图，重新查询旧图均为候选。两case各19个模块来源核对，原业务现场及97任务/626资产/62画布保留，无新任务/媒体，测试自有Momo/Vite均退出。全部16书原始备份SHA已核实；保存时间、等价选区和启动备份轮换差异如实保留，严格16书raw不变仍NOT_PASSED。沿用此前正常/受控异常恢复限定PASS，不重复测试。生产源码未再改；Momo120/120、raw171、新Momo/Kimi/GLM0。整体P0/P1未完，真实质量、两类双图原对象和原Codex归属门槛保留。证据：`work/agent-runs/20261025-native-context-offpage/root-acceptance.json`。

|实际范围|结果|证据|
|---|---|---|
|实际Comfy历史生产者在任务页内，await期间原Store切换picked|PASS_LIMITED|[ROOT核对](../../../work/agent-runs/20261025-native-context-interleave/root-review.json)|
|原已提交采用的技术生产者不在任务页，资产页含当前图，await期间切换picked|PASS_LIMITED|[ROOT核对](../../../work/agent-runs/20261025-native-context-offpage/root-review.json)|
|正常/受控异常重启保存恢复|PASS_LIMITED，前轮已执行，本轮不重放|[原证据](../../../work/agent-runs/20261024-approved-native-history/root-acceptance.json)|
|严格16书raw完全不变|NOT_PASSED|[保留差异](../../../work/agent-runs/20261025-native-context-offpage/root-acceptance.json)|

固定EXE SHA256：`4818ddb5c9e9ead6cce235dda92649efee46b338a15ede6f81361509290eee1f`。生产文件`src/core/agentRuntime/conversationMediaTools.ts` SHA256：`04e034b7813aeba5ce6ab1ff029802279068aa46fcf38e866eb0626ee66c6d28`。实际断点位于原模块最终`await read`边界，不替换服务端口或模型结果；测试中确实冻结了变化前事实，随后调用原Store，完成后移除Debugger。原始证据与失败历史保留。页外技术样本不替代双生产者/同批多候选或新模型质量验收。
