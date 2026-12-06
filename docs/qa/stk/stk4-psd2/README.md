# stk4-psd2：普通组和表情包分层 PSD

基线：`b6f1605a`。本轮只使用当前工作区和内置子代理，不提交、不推送、不调用外部编码服务或付费模型，不修改降噪/VOSR 与 Rust 文件。

## 行为与取舍

普通组和表情包不再仅凭 `layerGroup` 走设计稿坐标。普通选区统一采用**画布显示像素尺寸**：图片缩放到显示宽高，组内位置逐层加祖先位置，选区外接矩形作为 PSD 范围；组框、标题工具条和配字状态说明不进成品。`storyTile.tileSize` 优先，不用含工具条的 measured.height。已有专用画板、输出倍率、部件框的设计稿维持原规则。

普通图层按实际全局层级和节点序排列，子节点高于默认层的父组；同一层级的组成员再按 `storyOrder` 排序，不把普通组变成额外叠放上下文。设计稿按 `posterLayerOrder`。每张表情的配字紧接底图，名称例如「开心 · 汪汪！」/「开心 · 汪汪！ · 配字」。128 层上限包含新增配字层。

配字先查 `rawSrc`，再查 `caption.sourceNodeId`。普通原图须同尺寸且字框外像素一致；表情整图用现有拆分纯函数重算，核对 index、method、rect、offset、尺寸和字框外像素，并在一次导出内有界缓存。不能核实的来源不采用。来源可靠时底图去掉烘焙配字，配字层可见；否则选择**保留当前图片**，额外配字层默认隐藏，结果明确写明「该表情的配字已画进图片，额外提供可编辑文字层，可在 PS 中隐藏原图配字区」。缺字体时说明额外层为位图。

文字复用 poster 的 `textData`/`textRuns`，本机清单核对字体族、PostScript face 和字重；不把 fonts.check 当安装证明。保留字号、基线、换行、显示矩阵、颜色与粗体，卡通描边写为真实 PSD 图层效果。新配字保存逐行位置及颜色/描边/粗体；旧手动配字若缺自定义样式资料，保留现图和默认隐藏的补充层，不把红字猜成白字。缺真实字体时用现有配字区位图，不换字体冒充。横纵缩放不同时，PS 描边取平均厚度并说明。

无文件产出的失败清理临时记录；已写入文件则立即在**原画布**登记路径，先标记 `pendingVerification` 和未通过的保存检查。随后取消、切板、排版变化、损坏或读取失败时保留路径、显示未完成提示、不登记成功资产；读回、缩略图与来源检查均通过才升级为正式成果。保留用户当前画布，不重建用户已删除的记录。

## 文件变更

| 文件 | 用途 |
| --- | --- |
| `src/core/canvasPsdLayers.ts` | 普通组/设计稿分流、绝对位置、真实层序、配字取层、总层数限制 |
| `src/core/canvasPsdCaption.ts`（新增） | 干净来源核对、原宫格恢复、原生配字和位图回退 |
| `src/core/layering.ts`、`src/core/psdExportCodec.ts` | 原生粗体/描边写出与读回，透明合成校验 |
| `src/core/psdExportSave.ts`、`src/core/agentRuntime/psdExportHost.ts` | 写入即记录路径、原画布守卫、说明和保存检查 |
| `src/core/canvasPsdTool.ts` | 失败清理、部分文件保留、直达工具说明 |
| `src/core/agentRuntime/derivedCapabilities/psdExport.ts` | 告知规划器普通组/配字可直接导出，无需补位置 |
| `src/core/types.ts`、`src/core/stickerCaptionShared.ts`、`src/core/nodeCaption.ts` | 保存实际逐行位置及配字样式 |
| `src/modules/agent/AgentPsdResults.tsx` | 配字处理说明、未完成文件状态、按钮失败共用清理 |
| `scripts/test-psd-sticker-group.mjs`（新增） | 普通组/表情包真实 PSD 与独立合成回归，共 12 项 |
| `scripts/test-psd-export-{codec,host,capability,ui}.mjs` | 新边界、真实保存、失败清理和三主题截图 |
| `scripts/test-agent-goal-known-stop-resume.mjs`、`scripts/test-agent-run-details-{ux,browser}.mjs` | 同步新增保存导出的测试替身，误入写盘分支仍立即失败 |
| `scripts/run-task-coverage.json` | 本任务三个异步入口登记，不代登记另一会话入口 |
| `docs/使用说明/Agent 导出分层 PSD.md`、本目录 | 用户说明及证据 |

所有保护文件相对 `b6f1605a` 的 diff 为空，包括 nodeEdit、comfy、NodeEditMenu、denoiseLocal、comfyVosr2 和 src-tauri。未安装依赖、未修改 node_modules、未调用模型、未启动或重启 MOMO。

## 验证与实测

全部驱动使用 `--normal`；串行测试进程，运行端口 3520–3539，TEMP/TMP/TMPDIR 和各测试缓存均在 G 盘本工作区。本轮最终静态预检单独使用两个打包任务，不同时运行测试。未跑整套业务回归。

输入摘要 `corgi-group-nodes.json` 只有两个成员，图片编码被截断。回归按其字段结构明确扩成九成员、小 PNG 和对应配字，前两项保留真实位置；另有一项逐字保留原始两成员的 caption 元数据、显示尺寸和位置，仅换掉截断的 PNG，读回范围为 457×230、相对横坐标 0/227。九成员用例制造数组乱序，并独立计算预期顺序/矩形。测试字体从 Windows 系统真实字体文件枚举、解析并登记到隔离 Canvas，未虚构字体或调用 AppData。测试不等于真实九张柯基或 Photoshop 实机验收。

| 检查 | 最后一次退出码 | 结果 |
| --- | --- | --- |
| `test-psd-sticker-group.mjs` | 0 | 12 项；9 底图+9 文字、原生文字、来源、位图回退、两行字、128 层、组外重叠层序、原始两成员元数据 |
| `test-psd-export-host.mjs` | 0 | 19 项；真实文件写入/读回、写盘前后取消/切板/变化、部分路径保留 |
| `test-psd-export-codec.mjs` | 0 | 图层/文字/合成、低 Alpha、粗体与描边篡改拒绝 |
| `test-psd-export-capability.mjs` | 0 | 22 组；免费、空选区/不支持/取消/切板清理、部分文件保留 |
| `test-psd-export-ui.mjs` | 0 | 13 项；18 层、字体回退、处理说明、失败清理、未完成文件状态、三主题与 360px |
| `test-psd-asset-reference.mjs` | 0 | PSD 外部文件引用清理/恢复合同 |
| `test-agent-psd-planning.mjs`、`test-agent-psd-design-delivery.mjs` | 各 0 | 规划与设计交付回归 |
| `test-canvas-psd-layers.mjs` | 0 | 最终代码复跑，原设计坐标/文字与普通选区均通过 |
| `test-image-caption.mjs`、`test-agent-derived-caption.mjs`、`test-poster-psd.mjs` | 各 0 | 配字与旧 poster 输出回归 |
| `tsc --noEmit` | 0 | 独立运行及最终驱动均通过 |
| `npm run build -- --configLoader runner --outDir work/build-cache/stk4-psd2/dist` | 0 | 初次生产构建通过；修订后最终驱动再次 tsc+生产构建通过 |
| 主包门 | 0 | 初次 `test-p18-w4-bundle.mjs` 通过；最终报告及实际入口大小均为 **1,878,990 < 2,000,000** 字节 |
| 全仓 `--normal --bundle-check`（本轮仅一次） | 1 | 625 通过（其中 100 部分覆盖）、5 失败、202 无法完整静态预检；三处本轮替身已修并实际复验通过，剩两处为受保护基线，见下节 |
| 三处替身的定向实际复验 | 各 0 | `test-agent-goal-known-stop-resume.mjs`、`test-agent-run-details-browser.mjs`、`test-agent-run-details-ux.mjs`，均不跳过业务断言 |

初轮指定相关项连同驱动自动加入的链路冒烟为 21 通过、5 失败（含 tsc/build 共 26 个执行结果）；五项限制见下表。修订后 PSD 六个相关脚本单独复跑全过（驱动退出 0）；最终类型、构建、画布取层三项全过（驱动退出 0）。完整退出码见 [test-results.json](test-results.json)，[最终构建日志](final-build.log)、[最终 PSD 日志](psd-final.log)。

ag-psd 逐层真实读回名称、底到顶顺序、位置/尺寸、字体/字号/矩阵、原生 text、粗体及描边。独立画布缩略图不读取待测 ExportLayer 或导出器预览：最大平均差 **0.5661/255**，差值大于 24 的像素占比最大 **0.390%**，均低于固定门槛 1.2/255 和 1.2%；嵌套纯图片为 0 差值。详见 [sticker-result.json](sticker-result.json)。[18 层、9 层可编辑样本](nine-editable-layers.psd)使用合成小图；[画布](sticker-canvas.png)与 [PSD 缩略图](sticker-psd.png)。

界面已检查 [云白](ui-light.png)、[深空蓝](ui-dark.png)、[深邃黑](ui-black.png)及三主题窄窗口截图（例如 [云白 360px](ui-light-narrow.png)）；无横向溢出、无页面错误。测试宿主允许纵向滚动，完整截图不裁掉展开的配字说明。

## 未通过及主仓补跑

| 测试 | 退出码 | 已核对的原因/需要补齐 |
| --- | --- | --- |
| `test-psd-layer-info.mjs` | 1 | 前四层/非法输入/子视图/全局蒙版已过；缺 `docs/qa/parts-workflow-20261104/p3/sample-assembled.tif`，历史 TIFF 读回无法继续 |
| `test-run-task-coverage.mjs` | 1 | 基线另会话的三个未登记异步入口：`nodeEdit.ts#applyDenoiseLocalInner`、`nodeEdit.ts#applyDenoiseLocal`、`NodeEditMenu.tsx#spawnVosr2Node`；本任务三个入口已登记，无新运行标记。见 [coverage-audit.json](coverage-audit.json) |
| `test-sticker-split.mjs` | 1 | 纯像素与已复制真实 2.6 整图子用例通过；Worker/主线程实测缺 `work/build-cache/g26-fixtures/g26-transparent.png` |
| `test-p13-integration-runtime.mjs`（驱动自动冒烟） | 1 | 缺 `work/build-cache/parts-fixtures/real-20261106/job.fixture.json` |
| `test-vector-parts-vision-runtime.mjs`（驱动自动冒烟） | 1 | 缺 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png`，页面图片解码失败后等入口超时 |

没有伪造缺失夹具、放宽门槛、登记为预期失败或修改 `scripts/qa/p18-integ-outside.json`。请 Claude 在主仓补齐上述夹具、由降噪/VOSR 会话合并入口登记，再复跑对应项；合并后按项目门禁跑整套回归。本轮未使用真实付费模型、GPU、ComfyUI、OCR、Photoshop 或原生桌面操作。仍需在现有调试实例重新导出用户真实九张柯基，并在 Photoshop 打开、显示/修改文字和描边验收。

最终全仓静态预检没有重跑第二轮。原始结果保留在 [bundle-check.log](bundle-check.log) 与 [bundle-check.json](bundle-check.json)（精简掉逐项输入文件表，保留全部状态、错误、限制和计数）。其中三处测试替身缺 `canvasPsdTool` 新增的 `flushBoards` 导出，已补显式拒绝写盘的替身，并定向实际执行三项，全部退出 0，日志 [boundary-recheck.log](boundary-recheck.log)。不把原始全仓预检退出 1 改写为通过。

其余两个预检错误：`test-edit-resolution-compose.mjs` 的 utils 替身缺 `isTauri`（未修改的 nodeEdit → denoiseLocal 引入），`test-g26-edit-ui.mjs` 的 node-edit 替身缺 `applyDenoiseLocal`（未修改的 NodeEditMenu 引入）。留给降噪/VOSR 会话在主仓同步，不更改受保护源文件或替身来绕过它们。

## 红绿与断言说明

- 初始结构回归退出 1，复现「图层组缺少图层位置」；失败清理红测退出 1，复现无文件时仍有 `psd-record`。
- 审查补充的两个可触发问题均先跑红测：写盘后文件丢记录、普通组盖错组外图。见 [red-written.log](red-written.log)、[red-stack.log](red-stack.log)；修后分别 19 项、12 项通过。
- 旧 host 三处失败断言由“留下 error 节点”改成“只剩原节点、无文件/资产写入”，对应本任务明确要求，并新增取消、切板和不支持输入的行为断言。
- 损坏写盘用例改为必须保留真实路径、`pendingVerification`、未通过的保存检查、error 状态且无成功资产。它确实已经写了文件，不能和写盘前失败混为一谈；新增写盘后四种中断用例验证同一合同。
- 新夹具的文字矩阵断言使用实际居中锚点，并额外断言 paragraph justification、原字号、倍率和基线；不把左侧坐标误当居中锚点。原生 RGB 按 PSD 数值表示核对到 0.001 通道单位（实测 228.0006），没有放松到一个 8 位色阶。
- **原有像素门仍为颜色差 ≤2、Alpha 差 ≤1。** ag-psd 的 PSD 合成透明色使用 8 位 Uint8 白底编码、再去白，低 Alpha 时原始 RGB 差会被放大；现在精确核对同格式可表达值，并额外核对可见预乘颜色。低 Alpha 和不透明像素篡改都拒绝；图层重合成与画布预览仍按原门槛直接核对。没有调高阈值。
- 三个 Agent 展示/续接专项仅给原保存边界增加缺少的导出，调用即抛错；没有增加空实现或放宽已有断言。

## 进程与缓存交接

测试/构建/预检主进程均已返回，浏览器与测试服务器由各测试 finally 等待关闭。补充的 Windows 进程命令行查询被系统权限拒绝，没有改用其他方式获取；旧 PID 可能被复用，无法据此确认额外匹配进程的归属，也没有终止任何进程。详见 [process-closure.json](process-closure.json)。

已先保存证据，再准备只清理本轮 G 盘私有编译产物/缓存/静态预检临时副本；清理命令在创建进程前被自动审批策略拒绝（`blocked by policy`），**删除没有执行、释放空间 0 字节**，没有换命令或工具重试。编译缓存和用户夹具均保留，主仓侧需确认归属后清理；范围与结果见 [cleanup.json](cleanup.json)。node_modules 未修改。当前本目录证据约 2.5 MB，低于 20 MB。
