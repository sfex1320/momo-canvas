# stk-wire 表情配字接线与合并修复

基线 f0fa6a297d72fb9e1a5d6135a91db67fc2b43bd1。本工作区内完成；内置 Codex 子智能体分工，测试统一调度，任一时刻只运行一个回归或打包预检驱动。没有外部编码服务、额外 Codex CLI、真实模型请求、Rust、MOMO、AppData、依赖安装、提交或推送。

## 行为与文件

透明诊断与拆分共用 IMAGE_OPAQUE_ALPHA=250：Alpha≥250计核心，<250计透明；Alpha精确相等，255的RGB精确相等，其余非零Alpha只容许ceil(255/alpha)的预乘往返误差。原边缘比例/色差、张数、尺寸门槛不变。

表情模板增加captions/captionPosition，仅表情模板可用，最多N²项，空串/缺项跳过，每格40字、最多两行。手动开关默认关闭，开启后填表情名，可改字或清空；默认底部，可切顶部。配置存生成节点，拆分后本地白字黑描边、自动字号与字体，不让绘画模型写字。组成员/ZIP名称仍用表情名；结果显示已配字，悬停有原文、实际字体与透明比例。

Agent从原整图重新拆片并重渲染文字：可信字框必须在图内，框内真有改动，框外沿原Alpha/RGB规则；原文/字体/字框匹配。只在可信字框内恢复原像素后跑原拆分门；未配字格不变。保留父任务取消/来源守卫。非法位置数组在图片请求前拒绝。

规划规则保持5行，覆盖照片→静态9/16模板、逐表情GIF、共同参考图、本地原话配字、请求超限由任务卡放宽；GIF不能透明。旧任务缺data的标题安全回退，合并的六处失败修复见failures-notes.md。

修改文件：

- 核心：src/core/imageAlphaRules.ts（新增）、stickerCaption.ts（新增）、stickerSplit.ts、stickerPresets.ts、stickerWorkflow.ts、runner.ts、types.ts。
- Agent：src/core/agentRuntime/derivedCapabilities/creativePreset.ts、imageGenerationRules.ts、multiStepPreset.ts、taskDisplayTitle.ts。
- 界面：src/modules/canvas/StickerPresetCard.tsx、sticker.css、nodes/ImageNode.tsx。
- 测试：scripts/test-sticker-split.mjs、test-sticker-ui.mjs、test-agent-sticker-preset.mjs、test-agent-goal-known-stop-resume.mjs、test-agent-run-feed-delivery-view.mjs、test-agent-produced-group-video-frames.mjs、test-agent-conversation-ui.mjs、test-agent-image-count.mjs、run-task-coverage.json。
- 文档：docs/使用说明/表情包.md、docs/使用说明/本地配字.md，以及本目录证据。原修改文件保持CRLF。

## 测试

逐项退出码见[summary.json](summary.json)，关键原始日志在logs/。

| 检查 | 结果 |
|---|---|
| 24项相关回归 --outside-only --skip-build，全速12/6 | 23通过、1因缺历史夹具失败；退出1 |
| 最终单跑test-agent-sticker-preset.mjs | 7组通过，退出0；254主体顶部/底部配字、16项边界、非法位置零请求 |
| test-run-task-coverage.mjs | 退出0；2097异步入口、270长任务标记、36 beginTask、8类重开 |
| 首次全仓--bundle-check | 583通过、2失败、188不支持、93部分覆盖，退出1 |
| 最终全仓--bundle-check | 585通过、0失败、188不支持、93部分覆盖；退出0，仅静态打包预检 |
| npx tsc --noEmit | 退出0 |
| npm run build -- --configLoader runner --outDir work/build-cache/stk-wire/dist | 退出0；仅前端产物 |
| git diff --check | 退出0 |

24项包括全部sticker、image-caption、agent-derived-caption、image-output参数/内容、goal-model-context、goal-context-size/budget、六项已知失败、标题、scene/canvas runner，以及预检暴露的derived-write-guards/multi-human。没有放宽断言或真实模型/网络执行边界。

真实2.6留存图work/build-cache/g26-fixtures/g26-transparent.png缩放拼3×3：254核心259515像素、255核心0；按对象拆出9张，核心均非空，pixelsEqual/corePixelsEqual/edgePassed全真，拆分/复验透明比一致，约51.00%。仅使用本地留存，不新增模型请求，原图不入库。见[real-alpha254.json](real-alpha254.json)。

RED记录：新增Alpha核心计数0而非1200、Agent拒绝配字字段、UI缺开关，均退出1；位置数组新增拒绝断言先报Missing expected exception，修正后通过并验证零图片请求。

## 断言、替身及导入修复理由

1. 唯一改写的既有产品期望：UI拆分说明由9项全是“按对象拆分”，改为开启配字的8项逐字等于“按对象拆分 · 已配字”，清空一项仍逐字等于“按对象拆分”。新增可见状态，精度不降；张数/顺序/名称/PNG/透明/主色/不重叠/浮层不越界断言保留。
2. 截图增加开启配字操作；新增逐张框内改动、框外一致、空字格整体一致、实际字体和悬停检查。
3. Alpha测试只加250–254、RGB误差2允许/3拒绝、Alpha变化拒绝、真实夹具及透明比断言；255合成和边缘门不变。缓存改为本任务并接受MOMO_QA_CACHE。
4. Agent模板测试只加字段边界、非表情拒绝、配字原话不进模型提示、配字执行/复验和伪造拒绝；原模板快照散列及原参数/像素断言不变。新增配字样例用254主体，旧合成拆分与手动UI仍覆盖255。
5. 六项合并失败没有改断言：runtime授权函数仍抛错；只读validateAgentImageTask接真实实现；嵌套引号修语法。多图计数原来落到另一打包实例的空settings，误报本用例p::gpt-image-2失效；现同一隔离bundle导出真实agentGenerationRequestCount，复用本用例模型设置，产品选模/次数守卫不改。详见[failures-notes.md](failures-notes.md)。
6. 首次预检两项失败：能力描述静态引用配字执行器，要求像素桩额外导出pixelsPng。将normalizeStickerCaptions放回纯参数stickerPresets.ts，能力只引用执行器类型；derived-write-guards/multi-human原替身/断言不变，相关回归已退出0。
7. coverage只新增本地批量配字、只读复验两项异步登记，注明父手动/Agent任务持有signal、来源和归属，不另开通道。

## 规划上下文字数

规则309→567（+258），purpose156→241（+85），plannerContext.stickers58→218（+160），三处合计+503字符，规则仍5行。见[context-delta.json](context-delta.json)。模型上下文10项通过；上下文大小/预算通过，真实账本投影44255字符，32任务上限样例55161，按需全文最大请求59926，60000允许/60001停止的门不变。见[context-budget.json](context-budget.json)。

## 三主题与窄窗口

隔离浏览器真实组件，1280与760宽，没有桌面接管或启动MOMO。卡片内容超高时内部滚动，原控件次序不变。

| 主题 | 设置 | 窄窗设置 | 配字结果 |
|---|---|---|---|
| 云白 | [1280](screenshots/settings-light-1280.png) | [760](screenshots/settings-light-760.png) | [760](screenshots/group-light-760.png) |
| 深空蓝 | [1280](screenshots/settings-dark-1280.png) | [760](screenshots/settings-dark-760.png) | [760](screenshots/group-dark-760.png) |
| 深邃黑 | [1280](screenshots/settings-black-1280.png) | [760](screenshots/settings-black-760.png) | [760](screenshots/group-black-760.png) |

## 主仓补跑与限制

- test-agent-run-feed-delivery-view.mjs退出1：缺work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-bounded-layout-native-stopped-final.json，后续还需同批isolated-programmatic-delivery-evidence/work/closed44-evidence-packet.json。新增导出预检通过，但历史数据业务断言未执行。没有读取主仓或伪造夹具；请在主仓复跑。
- 最初基线命令未带--outside-only，自动附带两个冒烟因缺历史夹具失败：test-p13-integration-runtime.mjs缺work/build-cache/parts-fixtures/real-20261106/job.fixture.json；test-vector-parts-vision-runtime.mjs历史图片解码失败后等候控件超时。保留原失败，不把超时算通过；主仓补跑这两项及整套回归。后续用驱动现有--outside-only精确选择授权离线测试。
- 未做OpenAI新付费请求、GIF真实效果、原生桌面验收。主仓按后续授权验证照片→9/16表情→本地配字→检查交付，以及同形象逐表情GIF。
- scripts/qa/p18-integ-outside.json、scripts/qa/p13-integ-policy.mjs未改；无需增删预期失败登记，历史夹具问题留主仓复验。

本目录证据约2.4 MB，低于20 MB上限。递归清理本轮临时缓存被自动审批拒绝（blocked by policy），没有执行、未换命令绕过；缓存保留，释放0字节，详见cleanup.json。源码哈希在最终构建后复核一致。
