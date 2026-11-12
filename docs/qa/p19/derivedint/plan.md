# P19 derivedint 对接计划

- [x] 核对主线压缩与分区合并，移除派生分支重复展开。
- [x] 36片测试改验主线 fitAgentGoalContext，逐值还原、篡改拒绝、完整complete。
- [x] 跑全部派生/指定回归，按当前家族失败逐项分类（旧74项名称清单缺失，严格逐名比较未完成），再做bundle-check、tsc、构建。
- [x] 追加derived README并保存命令退出码、实测值和本轮差异。

边界：直接在本工作区实现；仅一个内置子代理只读核对；不调用外部服务、不改Rust/策略/AGENTS、不提交推送；TEMP/TMP/TMPDIR和所有构建缓存均在work/build-cache/p19-derivedint，QA端口2040–2059。
