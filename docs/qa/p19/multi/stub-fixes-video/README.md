# 旧视频与AST测试依赖复核

主任务已在 `scripts/qa/agent-test-support.mjs` 的 `agentRuntimeFunction` 导出真实 `multiStepPolicy` 与派生登记 helper。本子任务按白名单逐项复现，7个旧测试已全部在现状下通过，不需要再修改自有env、生产代码或断言。

| 脚本 | 退出码 | 原断言组 |
|---|---:|---:|
| test-agent-video-plan-options.mjs | 0 | 3 |
| test-agent-video-duration-policy.mjs | 0 | 9 |
| test-agent-image-count.mjs | 0 | 13 |
| test-agent-produced-group-video-frames.mjs | 0 | 4 |
| test-agent-rework-cas.mjs | 0 | 5 |
| test-agent-rework-scope-preservation.mjs | 0 | 15 |
| test-agent-runtime-conversation-guards.mjs | 0 | 17 |

第三项假定名称 `test-agent-video-audio-policy.mjs` 不存在；没有扩写其他测试，原audio参数断言保留在video-duration-policy中。produced-group-video-frames的原结果标记为PASS_LIMITED，仍只代表其离线边界，不代表真实后端或原生GUI验证。

命令均为 `node scripts/<上表文件名>`。TEMP/TMP/TMPDIR和测试生成的临时源码、bundle均在本工作区 `work/build-cache/p19-multi/stub-fixes-video`，无监听端口、真实网络、模型、OCR、GPU或App连接。此处只携带各原结果JSON和汇总，不复制编译bundle。runtime-conversation-guards默认仅向stdout输出，保存的是该次日志的完整结果JSON。

本子任务没有修改这7个测试或任何生产文件，没有弱化断言、制造历史夹具或重复跑整套回归。原函数源码与共享helper的SHA保存在各结果和summary.json，可供主任务判断同补丁证据。