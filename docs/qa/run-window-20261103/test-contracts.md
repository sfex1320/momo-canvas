# 测试替身和选择器兼容说明

没有删除、放宽本系列业务断言；本轮只调整以下测试接缝。

| 文件 | 本轮改变 |
| --- | --- |
| scripts/qa/background-run.mjs | 运行中点击与计数限制在.running-active，避免新增的最近完成记录与同名条目匹配；原后台继续/跳转/取消断言保留。 |
| scripts/qa/planar-ui.mjs、codex-confirm.mjs | 支持MOMO_QA_EVIDENCE，避免覆盖U2原证据；断言不变。 |
| test-agent-routing、test-codex-generation-confirm、test-local-mcp | 补trackRunCommand/begin/end/update/通知桥和subscribe等新增登记API的替身；命令仍执行原模拟逻辑，原业务断言不变。 |
| test-agent-comfy-recovery、content-persistence、creative-scope、produced-group-video-frames、review-stability、text-only-task-scope、video-frame-batch-input、test-director-prompt-review | 同样只补新增runControl导出；仍存在的旧依赖替身/原始Markdown加载阻断如实记exit=1。 |
| 新test-run-window、test-run-task-coverage及qa/run-window系列 | 新增本轮运行窗口/归属/通知/重开合同和真实组件隔离路径；不替代既有功能断言。 |

全仓存在大量前序未提交改动，git diff包含前序成果；未以重置源码建立基线。扩展宿主对照仅使用本轮留存修改前文件的esbuild加载覆盖，同一主仓其他依赖不变。12条阻断均在该对照中先存在；逐项原始诊断见[baseline-harness-results.json](baseline-harness-results.json)。两条导演持久化失败是用户已列明的旧断言。
