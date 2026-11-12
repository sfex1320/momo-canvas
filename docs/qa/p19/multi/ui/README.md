# 多阶段节点界面离线验收

使用真实 `ImageEditNode`、`StoryboardNode`、`CharCardNode`、`EcomImageNode` 和新 `AgentMultiNotice`，在隔离 ReactFlow 页面中设置内存 Store。没有初始化 MOMO 应用，没有读取用户 AppData；图像全部由测试页本地 canvas 绘制，所有外部网络请求拦截。

新增测试文件为 `scripts/test-agent-multi-ui.mjs`、`scripts/qa/multiUi.html` 和 `scripts/qa/multiUi.tsx`。测试只使用驱动分配的 2080–2099 端口，缺省2089，构建与Vite缓存、TEMP/TMP/TMPDIR均在本工作区 `work/build-cache/p19-multi/ui`。

截图覆盖云白(light)、深空蓝(dark)、深邃黑(black)和两张360px窄窗（拆件框选确认、角色素材确认）。角色勾选实际参数栏没有在本页挂载；本页验证的是节点提示和原入口定位，不把截图称作真实人工确认整条流程通过。

检查项包括：拆件等待说明和「打开拆件面板」按钮；点击后真实 `useUi` 状态定位原节点、quick模式、步骤2；模板四张缩略图与数量说明；分镜两镜分别有可解码图片；角色确认位置提示；电商两片长图完成说明。另逐项检查助手任务的生成按钮必须回到原任务卡授权，包括电商切片工作台中的生成和逐片重生按钮。

## 执行记录

- 首次执行退出1：测试夹具固定.82缩放未考虑媒体节点按真实比例自适应到440px，导致360px断言失败。将夹具视口改为按ReactFlow实际测量宽度缩放，保留「节点完整落入360px」原断言。
- 修正视口后退出0：五张截图、DOM、按钮、图片、主题和网络断言通过。说明文字被怀疑溢出，经 `notice-layout.json` 核对五个提示区域与子项的scrollWidth均未超过clientWidth，不涉及产品修改。
- 加强截图等待：每主题显式等待所有img.decode，并从实际整页PNG中检查第一镜显示区域至少有4种颜色。最终三主题均128种颜色，实际图片没有被单色占位替代。
- 新增电商工作台付费入口红例退出1：逐片重生按钮在助手节点上仍可用。保持新增断言，由主任务修复组件后再执行；最终结果以 `summary.json` 及主任务汇总为准。

本轮没有修改已有测试断言，没有降低阈值或运行真实模型。`failure.json`保留最近一次失败的证据，不能用它替代最终 `summary.json` 的执行结果。完整tsc、构建和bundle-check由主任务统一执行。
最终复验：主任务修正工作台逐片重生按钮后，用 `MOMO_QA_PORT=2098 node scripts/test-agent-multi-ui.mjs` 退出0，所有原检查与新增工作台授权入口检查通过。三主题实际截图的第一镜区域均128种颜色；pageerror和外部请求均为空。此前2089复跑因家族驱动占用端口退出1，未执行断言，未终止进程；改用同任务分配范围内的2098完成。UI最终证据为更新后的 `summary.json` 与五张PNG；`failure.json`保留历史端口冲突。