# 选中 Take 的实际请求信息

H3Station 的监看舞台在版本条之后增加默认折叠的“本次请求”。
- 只显示 Take.appliedVideoSpec 的实际写入值；缺省值按已有调整记录显示未应用或未记录，绝不把 requested 当实际值。
- 默认可见未应用字段数量，展开显示 videoSpecAdjustments 的理由，以及 paramSnapshot.__referenceWarnings 字符串提示。
- slotSnapshot 按记录顺序分通道编号 Picture/Video/Audio，视频具名首尾帧不占 Picture 编号。显示素材当前名称；素材不在资产库时如实提示。标题写“参考快照”，不把旧记录冒充已核验上传日志。
- 旧 Take 无规格和参考快照时不增加界面内容；没有改原版本采用/取消/对比行为。

改动：src/modules/studio/h3/H3Station.tsx；新增 scripts/test-ux-f-take-details.mjs。
验证：修改前测试退出 1（缺少实际请求组件）；修改后最终 node scripts/test-ux-f-take-details.mjs 退出 0；规格缺省、未应用原因、参考编号、投喂提示、旧版本和缺失素材均通过。测试提取真实组件，React renderToStaticMarkup 验内容和默认折叠。三主题与窄窗口截图由主任务统一采集。

类型检查：空项目修复完成时 npx tsc --noEmit 退出 0；追加 Take 详情后复跑遇到并发中的 directorQueue.ts(50,76) rewriteOmittedSpatialPictureRefs 未使用，退出 1。该文件由主任务修改，本子任务未碰；最终类型检查由主任务统一复跑。

关闭重开进度的源码证据：H3Station:85/86 的 busy 和 batchInfo 是普通 React useState；useBackgroundSession 只在 ComfyTakeRecoveryControls 中使用。DirectorStudio 在关闭时 return null，H3Station 子树卸载；重开后 busy=false/batchInfo=null。队列 batchAbort/batchRunning 位于 directorQueue.ts:1152 之后的模块级，Take 状态保存在项目，任务中心是模块级 store，因此关闭视图不等于取消生成；runBatch 重入锁仍会阻止再次提交。影响是重新打开后失去本地批量进度文字，生成按钮可能重新可点并随后被重入锁拒绝；建议把 H3 顶层批量状态接任务中心或项目级后台会话。按本次指示只报告，不大重构。

追加预检 UI：包含 ComfyUI 的预检拦截消息带“启动与连接设置”动作，跳现有 ComfyUI 设置页，不启动服务；普通警告在批首汇总为一条 info，只显示首条加其余数量，远程计费 AskCard 流程不变。补缺全被片段级问题拦截时，也展示首个具体修复指引，避免丢失无配方引导。新增测试真实执行 runWithPrecheck 和通知辅助函数，验证离线一条提示/零执行、设置跳转、普通错误不误加入口、warning 汇总和付费确认保留，退出 0。

最终类型检查：npx tsc --noEmit 后续复跑退出 0（并发 directorQueue 未使用导入问题已消失）；只有 npm store-dir 配置警告。本子任务最终两个新增测试均退出 0，git diff --check 退出 0。
