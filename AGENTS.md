> 2026-12-03 **本地版与云上版（NAS）双端功能强制同步硬性指标 + 1K→4K `v0.4.1` 黄金版双端合入**（唯一真源 `docs/architecture/cloud-sync-and-runtime-spec.md`，交接与验证清单 `docs/architecture/sr-v041-cloud-handoff.md`）：**硬性同步门禁（今后任何会话不得违背）**——凡新增或修改本地版图像处理/超分/模型/核心功能，必须在同一轮同步完成并验证云上端对应路径（① `apps/local-bridge` 共享算力桥编译与全测；② `apps/nas-server/storage/mirrors.mjs` 镜像目录与 `/data/mirrors/models/` 同步清单；③ `src/core/localModelRegistry.ts` 与 `src-tauri/tauri.conf.json` 内嵌资源一致；④ 前端 `src/platform/` 与结果摘要同步；⑤ 打包流程固定为「用户本地上机验收通过 → 本机创建桌面安装包/便携包 → 同步推送上云（NAS 镜像缓存 + Docker 镜像）」，严禁本地做了云上漏同步）。**1K→4K 去噪去波纹 `v0.4.1` 黄金版已双端同步合入**：主仓新增纯 Rust 无桌面耦合模块 `src-tauri/src/sr/{periodic,noise_gate,ffdnet,deband}.rs` 与可选权重 `models/sr/ffdnet-color.onnx`（3.26 MB, KAIR MIT, SHA-256 `cf004529...`，缺失/损坏优雅跳过不阻断 `PULSE`），三路查找（主模型同级 → `exe/models/` → 开发期 `models/sr/`）并已内嵌至 `tauri.conf.json`、登记至 `localModelRegistry.ts` 与 `apps/nas-server/storage/mirrors.mjs`、`apps/local-bridge/src/processor_image.rs` 同步接入 `noise_gate + periodic + deband`；两轮 111 幅实测证实无参考低频背景色偏 `bg_chroma` 激进反偏/保守零收益，正式舍弃。全量 111 幅成绩：111/111 干净原图逐字节零变动，波纹中位 `3.48%`（`N01/N08` 三朝向极差 `0.33/0.11 pp`），噪点 `all_104 19.98% / ext_7 2.64%`，`holdout_28` 28/28、`ext_7` 7/7 全部改善，整图高频保持中位 `95.19%`，双核 CPU `10.99s / 306.5 MB`，主仓 `sr::run_core` 导出与离线评测逐字节一致。不提交、不推送、不启动用户软件。
> 2026-12-02 **本地版与云上版（NAS）双端同步常设契约**（唯一真源 `docs/architecture/cloud-sync-and-runtime-spec.md`，默认镜像配置 `config/mirrors.default.json`；群晖固定档案：`PengNas` `192.168.2.30` / 用户 `sfex1320` / 线上地址 `https://canvas.jinpengi.site:8118` → 容器 `127.0.0.1:5096` / 目录 `/volume1/docker/momo-canvas`，严禁写明文密码）：本地版与云上版单仓同源、功能同步——**今后任何会话新增或修改本地功能，必须同步维护云上版路径**（统一经 `src/platform/` 与共享 Rust 核 `crates/momo-core`，不新增绕过平台层的裸 `@tauri-apps/*` 调用）。本地桌面版永久免登录；线上版（群晖 DS920+ DSM 7 Docker，约 10 人）独立账号/独立额度/独立空间/可团队绑定（方案 A：按发起人扣个人额度，可选团队池），管理员模型与用户自配模型彻底隔离，**报错必须直白告知业务原因（额度不足、暴力/违规安全审核、参数/格式错、超时等）同时 100% 隐藏服务商、渠道、Key 与上游原文**。缺本地引擎（GPU DirectML 超分、绿色 Python、后台静默 ComfyUI 等）统一自动跳转设置 `runtimeCenter` 并暂时性标红闪烁 3 次；下载默认走大陆多镜像（NAS 自建 3–5GB 优先镜像 → 清华/阿里/中科大/魔搭/`hf-mirror` → 公开加速池 → 官方兜底）+ 五层检测（已装不重下）。
> 2026-11-18～19 回归收口（ux-n～ux-x，证据汇总 `docs/qa/ux-20261116/README.md`）：**Agent 媒体禁令单一来源**（ux-q）：`agentRuntime/goalTaskScope.ts` 的 `agentGoalTaskScope(run).allowsKind(kind,data)`（底层 `goalMediaScope.ts`，原话＋真实补答计算禁令）同时供规划目录、首轮与追加 schema、能力详情、可选模型角色、Comfy 模板和执行拦截使用，规划看到的种类＝执行允许的种类；`svgDraw` 与 `imageGen` 同受「禁止图片」约束，输出种类为 other 的派生能力（`psdExport`）不受任何媒体禁令约束，判断按派生登记表的 `outputKind`，不写字符串特判；`freezeAgentGoalManifest` 也计入真实补答。**测试基础设施**：计时门守卫 `test-integ-timing-lanes.mjs`（上限计时门须登记 `lane:'serial'` 或 `timingGateParallelAllowed` 且 ≥5 倍余量，ux-o）；聚合套件挂起根因是 Vite 关闭期间迟到的 `watcher.add` 重开 Chokidar，服务入口在 close 前封住新增监听，`scripts/qa/test-lifecycle.mjs` 的 `finishSuite` 宽限 10 秒后仍有资源按失败处理（`code||1`，ux-p/p2）；浏览器测试 `goto` 一律显式 `timeout:120000` 或调用前设 ≥60000 默认时限，守卫 `test-qa-goto-timeout.mjs`（TS 语法树追踪 page/context，ux-t）——Playwright 默认 30 秒在 12 路并发冷转换下会超时；一次性 UI 测试的 Vite 服务用 `server.watch:null`，否则在主仓递归监听整个工作区（`test-ux-h-ui` 主仓 164→12 秒，ux-v）；助手面板 WebM 技术夹具偶发「元素长度不完整」是满载下录制在首帧写入前就停止（满载 60 次复现 1 次，110 字节文件头后全 0），改为 100ms 分块边录边交给 MediaSource 解码、可播放区间推进≥3 次且覆盖≥0.9 秒才停止，无重试（ux-u）；断言「≥N 毫秒后送达」的测试不能拿 `performance.now()` 直接量 `setTimeout`（后者按 libuv 整数毫秒循环时间安排，实测会提前不到 1ms），触发时按同一时钟复核、不足就重排（`test-vector-reference-redraw-budget`，ux-x）。**合并教训补充**：⑪worker 在 worktree 报「缺历史夹具未执行」的 Agent 测试，正是按 AST 抽取 `runtime.ts` 规划循环或按白名单打桩的那批（`test-agent-local-execution-scope`、`-arrange-precondition`、`-goal-decision-abandon`），合入前 Claude 必须回主仓把这批跑一遍，不能只看 worker 跑过的部分；新增循环前声明（如 `taskSchema`、`scope`）要同步进抽取名单，新只读纯函数接真实实现（ux-s）；⑫整套回归统一从 PowerShell 用 `node scripts/qa/run-integ-detached.mjs <输出目录> --full` 启动（缓存指纹含 PATH 等环境变量，换 shell 全部失效；独立监视进程不受会话中断影响）；⑬`package.json` 在每个测试的配置指纹里，升版本号会让整套冷跑——版本号放在最后一轮回归之后再改；⑭分析回归失败先按 run 记录里的实际起止时间对照并发时段，不凭印象归因（曾误判为与 worker 并行所致）。型号分工（用户 11-18 常设授权）：简单任务 Sol、复杂任务（跨模块产品改动、Agent 语义、根因排查、性能）Astra。版本 0.8.2（安装版、便携版在 `APP/`，桌面快捷方式指向 0.8.2 便携版，旧版在 `APP/旧版本-*`）。整套回归第五次 880 通过/2 预期失败/3 失败（已由 ux-s 修通）；第六次（收尾）884 通过/2 预期失败/0 失败/0 未执行，唯一一项计时敏感测试首跑失败经策略重试通过，根因由 ux-x 修正，不以「重试通过」放过。不提交、不推送、不启动用户软件。
> 2026-11-16 ux-m：图片/PSD 位图「背景修复」因真实海报效果达不到要求下架，删除独占运行代码；旧成品、元数据、摘要与模型标签保留，SVG「背景调整」及 backgroundFit 保留。编辑主菜单「局部重绘」后新增「模糊锐化」节点会话：模糊半径 0–100px（默认8、步长0.5），锐化强度0–200%（默认60），分别记忆；线性光与预乘 Alpha、向内羽化、选区外逐像素不变。Worker 实时预览，原尺寸应用非破坏生成连线下游图片并去重入库，一步撤销；取消与失权拒绝迟到写回。Agent/MCP 与批量暂未接入。证据 `docs/qa/ux-20261116/ux-m/README.md`；不提交、不推送、不启动用户软件。
> 2026-11-16 画布交互与面板整理（ux-a～ux-g）：**多选**一起连线按绝对 y→x 排序，防环/去重且一次撤销；选区只显示一条工具条，组合→操作表见 `docs/使用说明/多选节点操作.md`，窄窗操作进入更多。智能排列按数据流分层、无边按功能分列，使用实测尺寸并避开未选节点，组保持整体；快捷键 Ctrl+Alt+A。图片＋唯一提示词/文本目标可用默认对话视觉模型逐图反推，已有正文先选替换/追加、多图按图号分段，可取消及拒绝迟到写回，不自动连线或新建生成节点。**生成参数浮层**确定不支持即隐藏、节点值保留、仅对已存值在底注汇总；能力判断复用 `modelMeta` 的图片/GPT 能力及视频规格与音色单一来源，不在 UI 再建型号表。**运行条跳转**根因是提示词工具登记了错误 reopen 回调；回调在登记处改，不在出口拦合法 `task.reopen?.()`，跳转复位 genPanelSuppressed。**添加坞**保持图标＋名称原宽、在画布卡片内居中，冲突时左下条固定左下原位，依次收起运行文字、适应全部、缩小、百分比、放大，隐藏功能进更多菜单，最小左下条仍与居中坞冲突时，添加坞从其右侧留令牌间距起排、在剩余宽度内自身横滚，空间恢复后带滞回居中；小地图按实际坞边界继续避让（与11-13条目一致）。**编辑结果入库**成品落定后按实际操作写 model，单张内容去重、多张同组且稳定组槽；批量去噪/尺寸复用同一收录入口，取消/失权不收录、收录失败不回滚成品。高清菜单统一为「本地放大 / VOSR 超分 / 模型重绘 / 本地去噪 / 背景修复」，历史成品标签不迁移。**背景修复**纯色/干净渐变图可重建；带暗纹、云霞或光带的成品优先「只去细纹」，原本干净的图不必处理：真实海报已证明重建可能抹底纹/云彩或改变渐变；两种方式保留逐块保护与原位撤销，结果和资产标签写实际方式。**导演台**清除无认领且未提交的 queued 占位并在批次 finally 收尾，保留提交未知；桥接帧优先并重排 Picture，H3 按真实节点和入口数识别，提前清理死配方，严格空项目经数量确认归档且可撤销。六条待定：新建节点项目是否懒落盘；重开/切项目恢复真实批次进度与按钮；普通 Take 持久化提交 ID、离线未知先查询恢复；H3 主工位并排 A/B；浏览器 blob 跨重载持久化；死配方清理后是否禁止回落远程默认模型。**集成收尾**长任务清单按 AST 重建、无删除既有条目；设置卡片按需加载，工具条同步、反推运行器仍动态加载，草稿保留。主包 1,934,426→1,932,290 字节，门槛2,000,000、余量 67,710 字节。验收与已知限制见 `docs/qa/ux-20261116/ux-g/README.md`；不提交、不推送、不启动用户软件。
> 2026-11-16 Grsai Banana 规格修复：设置加载/导入仅迁移 Grsai 主机图片槽绑定的旧 `/v1/api/generate` 固定比例/档位协议，保留其余定义并做脱敏备份；图片槽「参数接入」可恢复旧值。未接入变量的参数隐藏但保留节点值；结果快照区分用户选择、实际发送和返回像素，模板不符不归咎服务商。自动比例有参考图沿用最近档、无有效比例保守 1:1，缺省 1K，不发未经证实的 auto；GPT 路由与计费不变。离线矩阵、三主题与窄窗截图、验收限制见 `docs/qa/ux-20261116/grsai/README.md`；未真实生图，不宣称服务商实际输出 4K，不提交、不推送、不启动用户软件。

> 2026-11-15 超分升级（up-s1～up-s5 合并基线）：**VOSR 2.0** 合并为放大方式 `vosr`，节点/批量/编辑菜单/Agent/MCP 共用入口；本机 ComfyUI 插件与权重须可用，按目标选 2–4× 后对齐尺寸，Alpha 保留，不可用/失败不自动换方式或重投。`selfSig` 仅 VOSR 追加 `:vosr` 与实际皮肤参数后缀，旧节点缺省与其他方式签名不变。**FaceUpDAT 皮肤质感** 只接 VOSR，off/light/medium、强度0–1与手工蒙版，五官/非皮肤/Alpha受保护，只回贴亮度细纹；未应用保留底图并说明，不调用 SeedVR2。**路径检查教训**：盘符/根只做语法验证，绝不能对不带根的 `G:` 等盘符做 metadata/文件系统调用；允许祖先 junction，只验最终文件并复核解析后本机绝对路径。**背景修复两条线**：位图/PSD 保留 up-s4 逐块保护与原位撤销合同；已有 SVG 的「背景调整」确认对象后合并成一个底层纯色/线性或径向渐变，现代面板另存候选、旧矢量节点可撤销。两者复用纯 `backgroundFit.ts`；`backgroundModelToSvg` 的 smooth=null 必须近似为较近梯度并明示，原尺寸前景复检超差需确认，定义 ID 不冲突且过 sanitizeSvg；新候选不继承旧几何和生产评分。**SeedVR2 图片下架**：唯一清单 `ENHANCE_ENGINES` 的 `retired:true` 只设 seedvr，新入口统一过滤、显式请求中文拒绝；旧 engine/selfSig/成品/角标/资产模型保留，重跑只提示先选新方式，视频与共享权重不动，图片实现保留便于回退；分区放大和 UltraSharp V2 Lite/DAT2 本轮不下架。**16K 回读根因**：image 0.25 默认512MiB解码限额，小于8791×15360 RGBA8所需540119040字节；`image_readback.rs` 仅明确16K调用使用单边16384、RGBA16缓冲加64MiB的有界解码，不关闭全局限额。证据与相关测试总表 `work/build-cache/up-s5/README.md`；长任务清单按实际AST重建，保留所有既有归属。已知未验：本工作区不跑真人/真实GPU与完整Rust构建、Photoshop/Illustrator原生回开；SVG背景上限1600万像素/单边16384，不把缩图检查当原尺；历史SVG审计缺11份夹具，独立新SVG浏览器/严格安全门已验。Rust变更均为既有up-s1～up-s4结果，须由宿主重建后生效；本轮不提交、不推送、不启动用户软件。
> 2026-11-13 表情包轮（照片→整套卡通表情包，经创作助手的链路做干净做快；汇总 `docs/qa/stk/README.md`）：**直达链路**：单一功能（创意模板/表情包 9·16/本地放大/矢量）由对话模型调一次 `canvas.run_preset`（`assistantPreset.ts`，只填短字段：expressions/captions/captionStyle/style≤30/subject≤40/background/quality/modelId），不进规划与总控；表情包一次生图（`stickerPresets.buildStickerPrompt` ≤1200 字、不让模型画字、键色 `#00FF00`/偏绿用 `#FF00FF` 或透明）→ `stickerSplit` 按对象拆（Alpha≥250 为不透明，2.6 实测 254；小装饰并入最近主体）→ 本地配字（`imageCaption`，卡通样式按本机字体依次找汉仪大白兔等，配字与复检在 Worker）→ `createStickerGroup`；真实 OpenAI 实测 60 秒（对话 27 秒＋确认后 26 秒），旧 Agent 路径 11 分钟以上。**模型名**：助手给的 `modelId` 经 `modelKeys.resolveAssistantModelKey` 精确解析（`服务商::型号`/`服务商名::型号`/「OpenAI 的 型号」/裸型号唯一匹配），同名多家时用助手默认模型并在回复写明，否则报错列出；**绝不兜底换模型**（裸名曾被 `resolveModelCard` 静默换成 Codex 生图）。确认：Codex 会员与测试服务商不弹，付费写「预计约 ¥X」（`estimateCost(model, usage, card)`）。**提示词规则单一来源 `core/mediaPromptRules.ts`**：生图/视频提示词只写画面（单张/视频 ≤600、模板 ≤1200，无预算/次数/模型名/参数/节点 ID/流程约束）；规划校验不通过走原纠正回路。Agent 画布只放原话、成品与结果：首节点只放原话，「Agent补充执行要点」只给规划器；返工修改句不让空 prompt 节点吞掉上游；媒体读上游正文先清洗（`agentRuntime/mediaText.ts`）；质量报告不再上画布（分区改用任务记录证明）；节点短名 `taskDisplayTitle.agentCanvasTaskTitle`（≤16 字）；`storyboard` 只用于带时长的视频分镜（`storyboardPlanning.ts`）。**GPT Image 不接受 `negative_prompt`/`seed`**（OpenAI 官方 400 unknown_parameter），能力判断 `modelMeta.imageNegativeSupport/imageSeedSupport`，不支持时反向提示词只在发送副本并入提示词；同步生图请求收到可解析的 4xx 明确拒绝才记 `failed`（`core/imageRequestOutcome.ts`，WeakMap 认原错误对象，带任务号/结果的仍按未知），其余仍为 `unknown` 不重发。**卡顿**：长字符串指纹 LRU、交付证据按轮快照、board 订阅只看 data 引用、运行期画布保存合并 2 秒。**面板与布局**：助手只认本轮附件（「引用所选」）、宽度 320–720（`--agent-w`、容器查询）、工具在发送键上方、视频附件存资产地址进 `mediaAttachments`、≥3 张结果缩略图网格；画布与助手两张卡片见下条。**开发版测试服务商**（设置→关于→开发者，`momo-test`/协议 `mock`，`src/core/dev/*` 仅 DEV 动态加载、发行版不含）：免费样图/宫格/GIF/SVG/样片、0 元计费、结果「测试」角标，不参与「第一家可用」兜底。**回归驱动**：依赖指纹对「只按模块加载」的代码文件按编译产物（esbuild 去类型去注释）计算，读文本/目录枚举/类型检查/构建仍按原始字节（`scripts/qa/compiled-fingerprint.mjs`，依赖报告 v3，中文路径已修）；合入后首次整套冷跑。**合并教训**：①组件为一个判断静态引入 `agentRuntime/store` 会把自主运行器约 60 万字节拉进主包（`test-p18-w4-bundle` 门 2,000,000）——画布组件判断 Agent 节点用编号 `agent_任务_子任务`，展示用纯模块 `canvasTask/textDisplay.ts`；②worker 为凑体积擅自改别的交互要拦下并追问理由；③显示函数要处理「尚未运行、没有结果」（曾让整张画布渲染失败）；④CDP 调试时只能导入页面已加载的模块地址（带 `?t=`），另导一份 `agentStore` 会抢走对话日志所有权，表现为「本地对话检查点未保存」。已知：Codex 会员规划约 260 秒；Codex CLI 会带上用户 `~/.codex/AGENTS.md`；本机 APIMart Seedance 不传参考视频。**本轮追加（11-14）**：**直接绘制矢量**（`core/svgDraw.ts` 纯模块＋`assistantSvgDraw.ts` 直达 `canvas.draw_svg`＋派生 `svgDraw`）：对话模型写 SVG，元素白名单＋`sanitizeSvg`＋512KB/3000 元素/64 层上限＋栅格化拒空，修改带上一版代码；**一步出分层 PSD**（`canvasPsdLayers.ts`/`psdExportCodec.ts`/`psdExportSave.ts`＋直达 `canvas.export_psd`＋派生 `psdExport`）：按画布位置合成、文字用本机真实字体做原生文字层否则位图并说明、ag-psd 读回校验、本地免费不弹确认；原话要 PSD 时设计交付后自动接导出。**直达工具参数不合格先同轮自动纠正一次**（只能回到同一工具，共用于 run_preset/draw_svg），仍失败用普通话说明，不出现「参数不合法」；表情包外观要求 160 字、画风 60 字、超长确定性压缩，动物默认「不拟人化、爪不当手」，模板按主体说明保留/去除特征，配字可按要求自拟（拟声词）。**文字成品**：原话明确要写的故事/文案/剧本等必须有产出它的 llmText（`textDeliverables.ts`；成品内部字段如「剧本必须有标题」不算独立成品；追加任务只校验新增职责）；产出画面描述的 llmText 短名「画面描述 N」，参数词不进画面描述；参数类要求（画质/张数/尺寸/模型）由程序事实核对（`goalMediaParameters.ts`），视觉只核画面。**任务卡详细记录四层**（`AgentRunDetails.tsx`/`agentRunDetailModel.ts`）：做了什么（短名/用时/模型/费用/参数标签）、检查结果（✓/⚠/✗＋可做的事）、用量、技术记录（默认折叠，内部用语只许在这层，可复制）。系统词增量预算 1200 字（`test-capability-meta`）仍有效，新工具说明须压缩。**合并教训补充**：⑤worker 收尾时 git 命令超时会被 cx 标「失败」，但代码可能已完成——看工作区实际改动和证据再判断；⑥多个 worker 各自更新同一份测试资产（`run-task-coverage.json`、`agent-paid-descriptors.json`、`test-capability-meta.mjs`）合并必冲突，先取一侧、另一侧原样留给收尾任务统一；⑦**强行终止回归会留下各测试的 Vite 依赖缓存残留**（`work/build-cache/p13-integ/*/vite`），之后浏览器测试成片 page.goto 超时——删掉这些缓存目录即可；⑧主仓可能同时有其他会话在改（本轮另有降噪/VOSR 开发改了 `nodeEdit.ts`、`services/comfy.ts`、`NodeEditMenu.tsx`、新增 `denoiseLocal.ts`/`comfyVosr2.ts` 与 Rust `denoise.rs` 等）——快照会把其半成品带进 worker 基线，worker 可能为过类型检查删掉对方代码，合并前必须排除这些文件；Rust 半成品会让 `tauri dev` 重编失败、调试实例退出。**本轮追加（11-15）**：**普通图层组/表情包组一步导出分层 PSD**（`canvasPsdLayers.ts`＋按需加载的 `canvasPsdCaption.ts`）：按画布绝对位置排布，统一采用最低原图倍率、不放大位图（上限 8192 边/2400 万像素，结果写 `resolutionNote`），带 `data.caption` 的图另出原生文字层（描边用图层效果），失败不留报错节点（`canvasPsdTool.discardFailedPsdRecord`）；真实导出 9 张柯基＝18 层、2190×2319、53 秒，Photoshop 手工打开待验。**表情包切片自动收录资产库**（`createStickerGroup` 动态引入 `assetStore`，同组 `groupId`、`groupSlot: sticker-N`、首张 `groupCover`）。**回归驱动分层**（`scripts/qa/integ-{inputs,execution,execution-policy,cache-io,report,schedule}.mjs`）：只有执行内核进每个测试的指纹，报告/缓存存储/排序估算改动不再让整套冷跑；策略按测试自己的条目计；驱动自测不再每次必跑（6 项业务链路冒烟照旧）；结果缓存改共享记录存储（534MB→约 22MB），汇总 JSON 超字符串上限时自动改紧凑格式。分层后首次整套冷跑 215 分钟、824 通过/12 失败，失败收尾见 `docs/qa/stk/stk5-fix/`。**合并教训补充**：⑨整套回归跑 3 小时以上，期间另一会话改了 `types.ts`/`runner.ts` 等共用层，缓存命中只剩约三分之一（317/905）——回归期间主仓有人在改时，「什么都不改再跑」的耗时无法测量，要先确认主仓静止；⑩并发负载下偶发失败的计时/界面测试（结构优化计时门、批量放大界面、冷存储界面）先单独复跑再判断。
> 2026-11-12 GPT Image 2.6：型号 `gpt-image-2.6-flare`/`-sunburst`（无不带后缀别名），2.5 的识别、质量六档、透明背景、模型目录同步、扩图尺寸一并扩到 2.6。生图节点新增 `outputFormat`（静态/GIF/SVG）、`gifFrameCount`（2–16，官方指南写 64 但接口实测按 16 拒绝）、`gifFrameMs`（≥20）、`complexity`（低/中/高，缺省不发送＝模型默认高）；**能力与校验单一来源** `modelMeta.gptImage26Features` / `gptMarkupSupport` 与 `core/gptImageOptions.ts`，只在 OpenAI 协议（Grsai 先经 `grsaiGptRoute`）发送，切到不支持的型号时节点保留值、请求不发送并在结果上说明；GIF/SVG 与透明背景互斥，GIF 不带蒙版，SVG 只能单路 1 张，只有 GIF/SVG 强制单次提交。结果按文件头识别 MIME（不再一律 PNG），模型 SVG 经 `sanitizeSvg` 去脚本/事件/外链；GIF/SVG 作参考图或本地处理时统一转 PNG（GIF 第一帧、SVG 栅格化，`imageUpload.prepareImageReference` / `imagePixels.rasterizeImageBytes`），**调用方 `blob:` 地址保持原加载方式**（曾被改成重读并回收，`test-parts-cross-origin` 抓到）。局部重绘新增「标注引导」通道（`EditChannel:'markup'`，2.5/2.6，发送 `markup` 透明层、不带蒙版、采用模型原始输出）。界面：参数浮层输出/帧数/每帧时长/复杂度，GIF 角标「GIF · N 帧」悬停播放、SVG 角标，设置「GPT Image 型号维护」同查 2.5/2.6，使用说明 `docs/使用说明/GPT Image 2.6.md`。未真实验证：GIF 预览权限、SVG 实际效果、2.6 透明背景与 xhigh/max（官方参考只写 2.5），费用预估仍按每张。记录 `docs/qa/g26/README.md`。
> 2026-11-12 P19（Agent 最后一步走通，软件功能接入 Agent）：**真实验收**（调试实例、Codex 会员、免费本地放大/矢量；14 次真实运行，几乎每次暴露一个离线测不出的缺陷，过程见 `docs/qa/p19/README.md`）：最终代码上用户原话 run `agent__OZlfpcYe8Ay66` 一次走通（本地放大 4096×4096、矢量 35 路径、「原图/放大/矢量」3 个顶层分区无套层、总控 3 轮全被接受，10 分钟）；T22 四比例品牌设计第四次重跑成功（原话「最多10次请求、0重试」冻结为任务上限，实际 5 次 0 重试）。证据 `docs/qa/p19/real-final/`、`real-t22b/`。**Codex 会员传输教训**：①输出 schema 的键会被按字母重排、模型按字母序生成，判别字段（kind/action）排在 data 后就会选错种类——只把判别字段首字母大写（`Kind`/`Action`）排到最前，**不要全量加前缀**（会诱发「空白循环」：6 分钟只输出 3.8 万字空白），空白循环要快速失败；②只有 const/enum 的节点必须带 `type`，数组/对象常量还要按字面值补 `items/properties` 封闭形状，否则整类文本合同退回「不发送输出格式」；③会员规划实测 71–183 秒，规划时限会员 6 分钟、本地 3 分钟，超时可「重新规划」（同一 run、原额度）。**Agent**：排版拍平套层、解散只装过程记录的组、分区按依赖分列；分区以用户原话为准，「Agent补充执行要点」解析不了只记说明不阻断；总控能力说明按需展开＋`goal.read_capability`（上下文 62936→41542 字）；用户写明分辨率时计划必须含达标 `enhanceLocal`（裁剪/改尺寸不能冒充，倍率须 >1；放大证明新增必需检查 `derived-upscale`，旧证明在 current 模式不算当前有效、historical 仍可重验）；动作 JSON 末尾多余括号容错、字段校验不过时纠错写明具体规则（界面写「任务参数不完整」而非「格式有误」，设计合同规则单一来源 `validateAgentDesignInput`）；设计来源按内容哈希认图库拖入的 dataURL 节点；原话写的调用/重试上限只收紧地冻结（`userCallLimits.ts`，否定/引用/举例语境不识别）；关闭/删除画布的 Agent 记录移入冷存储（启动账本 22.7MB→0.45MB）；派生能力登记表接入裁剪、改尺寸、切图、抠图、视频放大、付费编辑（扩图/局部重绘/模型重绘/改字/打光/多角度，统一预算闸、请求账本）、拆件/分镜/电商长图/角色卡/创意模板、音频与配音、智能合成，本机 MCP 同步开放；ComfyUI 本机读取走 Rust `comfy_local_read`（最终路径核对、拒绝链接与网络盘，**需重建 tauri dev**）。**界面**：任务卡计划清单、成果缩略图、普通话状态、详细记录折叠，思考与步骤结束后自动收起；标题统一由 `taskDisplayTitle.ts` 生成（「本地放大 · 4096×4096」），执行要求原文、节点 ID 只进详细记录；设计图层名为「Logo」「主图」；窄窗口画布菜单；添加坞避让懒加载或短暂移出的助手面板（挂载通知＋最多 30 帧重查）。**契约**：11 项待定契约定案，`scripts/qa/p18-integ-outside.json` 预期失败全部清除（只剩策略文件里矢量两项）。**回归**：第一次整套冷跑 148.6 分钟 735 通过/16 失败/2 预期失败，16 项多为测试替身（AST 抽取白名单、执行边界桩）缺本轮新增 import——**往 `runtime.ts`、`goalSupervisor.ts`、`AgentRunFeed.tsx`、`goalDeliveryEvidence.ts` 这类被测试抽取的模块加 import 时，要同步检查按白名单或「禁止调用执行边界」打桩的测试**（只读纯函数接真实实现，执行边界仍拒绝）；修后主仓逐项复跑全部通过。回归工具：结果缓存 534MB 写盘崩溃改为精简存储（→120MB）；`--list` 默认摘要改共享路径表（17.5MB→1.9MB，`restoreInputSet` 还原，不调大缓冲）。最终整套：全速冷跑 150.4 分钟，750 通过、2 预期失败（策略登记的矢量两项）、2 失败、1 未执行；失败一项是测试作用域缺 t22fix 新引用的 `limits`（补上后通过），一项是结构优化计时门在 12 路并发下 30.08%（门槛 30%，单独复跑 22.2%/27.6% 通过），未执行项依赖它、复跑通过（`docs/qa/p19/regression/`）。已知：T20 FAIL（本机视频模型能力）、StyleProp 本轮未复跑（保持 2026-10-25 PASS_LIMITED）、TTS BLOCKED（未配置音频模型）、T22 2:5 竖版留白偏大视觉待审。
> 2026-11-09 P18（29 个 worker 工作区，W6a/W6b 未合入）：**画布体验**：新节点找空位、选中右侧自动连线（`nodePlacement.ts`）；浏览器预览大图走 IndexedDB 并提示配额（`browserStorage.ts`）；模型下拉显示全名；导演台/拆件/矢量/智能合成/设置等大面板按需加载（主包 3.58→1.70MB，启动中位 301ms）；首次启动向导**只在桌面版自动弹**（浏览器预览会挡住所有空存储起步的界面测试）。**矢量**：结构优化按部件并行（`parallelOptimize.ts`，画板2 17.1→12.1 秒、启航 36.6→31.5、卡通 52.9→44.8，逐字节一致）；OCR 文字换真字体（`structured/text.ts`）。**放大**：批量放大（`enhanceBatch*.ts`）；`分区放大（实验）`（`enhanceHybrid.ts`）首版真实验收不过（启航 PSNR 33.56 对本地 38.24，渐变出方块），加门后三张海报都退回本地，**Agent 不得自动选它**，MCP 可显式选；SeedVR2 视频节点 `videoEnhance`（480×270→1280×720、48 帧、音轨保留，156 秒）。**拆件**：字重匹配、两次 OCR 不一致走 `PartOcrConflictNotice`、`textRepairPolicy` 可选只用本地补救。**智能合成**：SAM 补点被拒、框外泄漏 841→0，花纹靠垫仍漏选。**Agent**：总控可规划并执行 `enhanceLocal`/`vectorize`（`derivedTask.ts` 等，`capabilityCoverage.ts` 守卫新可运行节点必须登记），排版一步完成并按原文分区（`semanticSectionRequirements.ts`），本机 MCP 开放放大与矢量（`localMcp/processing.ts`）。新增派生输出字段只改 `derivedOutputFields.ts`（漏登记会被判「用户改了输入」）；总控看到的是 `goalContext.ts` 压缩后的视图（证据行省略默认值，`_momoEvidenceView.rowDefaults`，Codex 严格模式 null 按 required 键还原），**测试桩读 observation 要先按默认值展开**；总控上下文上限 60000 字，超限错误带最大三项字段。**真实验收（4 个目标、会员额度）**：规划、两种派生任务、确定性门禁、一步三分区都真实成功；**最后的 complete 没有真实走通**（第 4 个目标先因过程记录被算成「其他」组被拒，再超 60000 字），修复只在真实账本夹具上离线验证，下一轮要新建画布再跑一个目标（`docs/qa/p18/agent-real/README.md`）。W6a（共边压缩）收益小且超耗时门、W6b（楼群）硬目标未解决：未合入，诊断在 `docs/qa/p18/w6{a,b}-rejected/`，拱形楼群 83%、假边 32 仍在。T20/T22/StyleProp 留下一轮。回归：整套 658 项冷跑 102.3 分钟，627 通过、9 预期失败、29 失败；29 项全部是测试或驱动问题（18 项修好并单独复跑通过，11 项登记为预期失败，其中待定产品契约 6 项），未改 src；修后未再跑整套，下次整套会冷跑（`docs/qa/p18/regression/README.md`）。建议清单 `docs/agent/智能化改造建议-2026-11-10.md`。
> 2026-11-09 P17：①**拆件合并重复行**：`supplementPartTextLines` 一条完整新行覆盖多段旧行时只由第一段承接（保留 ID、字体、颜色、校对），其余吸收并返回 `removed`，调用方清掉被吸收 ID 的颜色候选与渲染缓存；旧草稿里同文同框的重复再次合并时收敛；只吸收「新行包含旧文案」的段，改过文案和同文异位的行不动。②**真实 OCR 测试**（`p12-text-real-e2e`）四项「老失败」都是测试缺陷：`pdftotext` 用 `MOMO_QA_PDFTOTEXT`/Git 完整路径；清字只看本次授权的 `texts` 且按局部对比极性判墨迹（深底浅字）；源行按几何重叠＋精确文本匹配，不再子串合并（曾把「秋日」与远处「秋日主题海报」并成一框）；框外保护用合并补行后的授权框；重复行 = 同文且框 IoU≥0.5。门槛均未改。③**付费高清并入放大节点**：`EnhanceLocalData.engine` 新增 `model`「模型重绘（付费）」（绘画模型＋增强侧重，统一预算闸、成功失败都记账、不弹确认、不自动重试换模型），目标超模型上限时自动接本地放大（浏览器预览按上限出图并说明）；编辑菜单「高清增强」改为新建预选该方式的放大节点、不自动运行；旧就地写回 `applyEnhance` 只有菜单一个调用方，已删除。④软件体检报告 `docs/软件体检-2026-11-09.md`（浏览器预览逐项点击＋真实流程＋真实 OCR）。已知：浏览器预览带图画布超 localStorage 配额且无提示；添加栏新节点都落在视图中心叠在一起；模型重绘结果的「保真 100」角标来自本地段；墨迹门槛仍有 3–5 行界面小字不达标（位置偏移达标，但字体墨迹偏窄，IoU 0.43–0.69 对门槛 0.70），merged 另有 2 行因两次 OCR 文案不一致无法精确匹配；海报正文「秋日」「限定美好」全部通过。复核见 docs/qa/p17/。
> 2026-11-08 P16：①**结构化矢量叠放**：旧版 `base-face` 按整件掩码生成，盖住下层可见的粗黑描边（只剩发丝线、Illustrator 解组成错位的黑白细环），关优化/改不透明都一样，挖空正确。修正为每层只延伸到压在它之上的层下面、不盖下层可见像素，SVG 严格从下往上（剪影→内沿白面→上层填色），新增 `DrawingSource.layering`；叠放结果按原尺寸回渲**直接与原图**比较（`sourceComparison.ts`，核心占比>0.5% 或 MAE>12 时面板灰字提示，0.006–0.9 秒），**不得再为提示跑一遍完整挖空**（第一版这样做，耗时翻倍被退回）。挖空与 `gradient:off+cutout` 旧版逐字节不变；叠放固定基线、秋日锚点 2018→2174、气球对象 459→465、优化关闭锚点 4406→5207、优化占比门 25%→30% 均经看图接受后按实测值收紧。夹具：用户的 `work/build-cache/p16-fixtures/{palette,sofa}-src.png`（本机，不入库，不清理）。②**拆件去字**：重绘不再给模型 LaMa 抹过的底板（大面积会糊，模型照着糊画），改为图1原裁片＋图2 半透明红色标注（只标 texts，ignored/dismissed 保护不变）；重绘后残字膨胀覆盖 ≤4% 用 LaMa，>4% 或 LaMa 判为模糊时用同一模型做一次蒙版局部去字（OpenAI gpt 走原生 mask，其他走标注图，蒙版外逐像素保持，多计费一次，走预算闸并记账，不自动重试、不换模型），模糊候选不自动采用并给出「用模型局部去字 / 保留原文字」（`partsTextRepair.ts`、`PartTextRepairStatus.tsx`）。测试里的绘画桩必须模拟「按标注去字的听话模型」，另留「不听话」用例。③**识图能力**：名单扩到 gpt-5 及以后（`gpt-image-*` 除外），对话模型逐个三态开关（`RoleSlot.visionOverrides`），覆盖值随 `ModelCard.visionOverride` 传递。**`modelMeta.ts` 等纯模块不得引用任何 store**：约 40 个测试会把 settingsStore 换成桩，新增 store 依赖会让它们打包失败；纯函数放 `modelKeys.ts`、`modelCards.ts`、`partsTextLayout.ts`，settingsStore/partsText 原样 re-export。合并教训：各 worker 只跑相关测试，跨模块断裂只在主仓整套回归出现（本轮 19 项），合并后必须跑整套。已知未解决（基线就有）：拆件合并后被切断的行接回时重复（`partsTextSheet.ts` 的 `supplementPartTextLines`，两条「填充：100%」）；`p12-text-real-e2e` 的深色像素门槛、墨迹两项、PDF 可检索、merged/mixed 框外像素。未验：真实付费模型拿到标注图后的去字效果、Illustrator 导入。复核记录 docs/qa/p16/claude-review.md。
> 2026-11-08 P15 放大：**慢的根因是 CPU 单线程后处理，不是推理**。`sr.rs/enhance2.rs/face.rs` 逐像素/逐行步骤按行并行（`for_rows`，`std::thread::scope`，无新依赖），全局归约保持原顺序，输出逐字节不变（12/12 SHA）；RTX 5090 开发模式 1024→4K 每张 13–17 秒降到 2–3 秒（推理 1–2 秒）。`EnhanceResult` 新增 `stageTimings/steps/modelInput`；分块 256/384/512 速度差在噪声内，默认 384 不变，`sr_bench` 可用 `MOMO_SR_BENCH_TILE` 覆盖、`MOMO_SR_BENCH_CPU=1` 固定 CPU（只用于基准）。放大节点底栏新增「方式」（`EnhanceLocalData.engine`，缺省 local，旧节点不变）：①本地放大；②**SeedVR2 增强**走用户本机 ComfyUI（不内置 Python），`enhanceSeedvr*.ts` 按 `object_info` 组装、默认 3B Q4、`cache_model` 常驻、固定 seed，输出用 **`PreviewImage`**（`SaveImage` 每次在用户 output 留 5–17MB），近纯白/纯黑输出自动改用本地一次并在摘要写「已改用本地」，ComfyUI 不可用只报错不自动换；实测经 ComfyUI 首张约 28 秒（含加载）、之后 10–22 秒，质量与插件命令行一致（启航 41.5 dB，本地 38.3），P14 命令行的「首张 15 分钟」和毕业海报纯白在这条路线上未复现；③**矢量放大**（`enhanceVector.ts`，本地几何、不外发）只适合线稿/平面色块/少色海报，先做长边 ≤384 的主色快速预检（照片 2.6–4 秒拦下，原来 369 秒），再按原尺寸回评（MAE≤12、RMSE≤26、大色差核心≤0.5%、Alpha MAE≤4），32×32 块均差>8 面积>10% 只提醒色偏；渐变多、小字多的总稿 16/32 色仍丢小字，拦下是对的。结果摘要与悬停详情写明方式、实际步骤和各步耗时，内容类型显示「自动 · 判断为海报」。回归：`run-p13-integ.mjs` 纳入 `test-enhance-{seedvr,visibility,engines,vector,vector-precheck}`；修正 `scripts/qa/deps-hook.mjs` 包装 `execFile/exec` 时丢失 `util.promisify.custom`（曾让原生 PDF 三项测试在 cargo 成功后写出 NaN 日志）。Claude 自测 SeedVR2 用隔离的无界面 ComfyUI（`--disable-all-custom-nodes --whitelist-custom-nodes ComfyUI-SeedVR2_VideoUpscaler`，output/temp/input/user 目录全部指到 G 盘工作目录），不动用户 ComfyUI。Rust 改动需重建 `tauri dev`。未验：原生桌面手感、真实 GPU 下的 TIFF 容器。复核记录 docs/qa/p15/claude-review.md。
> 2026-11-07 P14：结构化矢量分阶段缓存（`structured/stageCache.ts`）：同一原图常驻一个结构化 Worker，阶段键只含该阶段实际读取的输入（主色：颜色数/渐变/叠放/色板与区域合并校对；部件鞋带层序：+检测与归属线/鞋带校对；笔触：+叠放；几何：+容差；输出：+结构优化/计算设备），未知校对进主色键；缓存出入一律 structuredClone，最多 2 张原图、单 Worker 768MiB、全客户端 1GiB。**增量结果必须与清空缓存整跑逐字节一致**（`scripts/test-vector-structured-stage-cache.mjs`，画板 1/2 六色两项为既有拒绝）。部件识别按原图+来源+实际请求卡复用，视觉模型不重复计费，「重新识别」强制刷新。启航改容差 35.5→9.5 秒、同设置复跑 0.1 秒；改叠放/颜色数会让主色失效，不提速。本地放大：水波纹根因是默认主模型 NomosWebPhoto-ESRGAN 在渐变/平坦区生成 2 像素棋盘纹，末端非整数 Lanczos 与 4×4 块回补把它变成点阵摩尔纹；另有长边>1536 的原图会被先缩小再放大。修正（已合入；Rust 改动需重建 `tauri dev` 后生效）：原图全分辨率进模型（横条控内存，3000→8K 峰值约 1.9GB）、原图平滑度权重驱动的平坦区去纹理、平滑残差一致性、硬边防振铃钳制、缩小用面积平均、超 4 倍用钳制 Catmull-Rom，放大管线不再用 Lanczos（`write_vector_guide` 契约不变），默认模型不变。`MOMO_SR_DUMP_DIR` 导出各阶段图，`sr_bench`（`#[ignore]`）出指标。旧管线备份为标签 `backup/sr-legacy-20261107`，软件内不留开关。UltraSharpV2 最干净但非商用，不得做默认。SeedVR2（Apache-2.0）可用 ComfyUI 自带 Python 直接跑插件的 `inference_cli.py`，不必开 ComfyUI（cv2 读不了中文路径；3B 稳态约 18 秒一张 4K，首张有一次性预热），但个别图片两档都输出纯白，接入必须检测并退回。证据 docs/qa/p14/，对比页 docs/qa/p14/upscale-compare/index.html（本机）。
> 2026-11-07 P13：拆件纯文字件不调模型（透明底加原生文字层，不计费）；描述记录生成时的框（`describedBox`），调框后过期，重绘改用中性提示，重新「AI 命名与描述」更新过期件（合并不算过期，手改和锁定件跳过）；识别下拉可选模型并记住，超 60 秒可换模型重试，5 分钟自动停，不自动换计费模型。取色 `sampleTextColor` 用外圈平面拟合背景后按对比度评分，细笔画取高对比分位，W2 只看边缘票数的算法曾把细笔画取成背景色；只含表情或标点的 OCR 行默认忽略并保留像素（货币符号除外）；跨部件重复文字由 `deduplicatePartTextRows` 派生去重（只比可见行，内容取最长，渲染归属取最上层，不进草稿和重绘指纹）；装饰字体只能靠绝对阈值入选，全角文字走中文兜底。立体图和平面稿连溯源线（不参与素材收集），从立体图打开进最新平面稿；`RunChips` 在系统资源监控左侧显示运行节点；③④ 撤销与多框缩放；PDF 分层为 OCG（`parts_layered_pdf`，失败退回单层并提示）。重绘提速：模型与本地分开限流（`QUICK_QUEUE_CONCURRENCY=6`、`QUICK_LOCAL_CONCURRENCY=2`，模型默认全局并发 3），OCR、LaMa 常驻 Python（Windows 上必须主线程读 stdin，空闲 90 秒回收）；`setup.ps1 -WithGpu` 可选（占 5.8GB，实测对总耗时几乎无帮助）。卡死根因是主线程：候选每次读取全量校验、色板预览在主线程，现按对象身份缓存校验，候选去重且最多保留 3 个加选中，色板进 Worker，`textConversion.rendered` 只放内存。矢量：连续渐变 `continuousField` 不按颜色数切段（硬门：假边、窄带）；结构优化 `structureOptimize`（默认 auto，可切优化前）**全程必须按实际 `layering` 解释孔洞，最终 SVG 过逐对象和可见块守门（通道差 >48 腐蚀后的核心像素 ≤ max(16, 面积×0.002%)）**，MAE 会被面积摊薄，不能单独当守门；优化异常只退回未优化结果并提示，取消照常抛出。GPU 不再因渐变或超 6 色回退，但只做最后一步检查，并不更快。验收：**worktree 没有真实夹具（`转矢量测试/`、`work/vector-quality/`、`work/build-cache/vector-samples/`、docs 下未跟踪证据），矢量相关必须回主仓跑**，统一入口 `node scripts/run-p13-integ.mjs`（加 `MOMO_QA_RUN_RUST=1 MOMO_QA_RUN_GPU=1`，缺环境记未执行）；真实 OCR/LaMa 须沙箱外跑 `p12-text-real-e2e`、`p13-multisample`、`p13-redraw-bench`。已知未通过：拱形类复杂件楼群保留率 74–83%、新春自动和 4 色档气球碎片（`test-vector-continuous-gradient-real` 14/20）、`test-run-task-coverage` 清单过期、`test-parts-text-groups` 偶发（无文字 PDF 规范化后不一致，重跑通过）。Rust 与 `worker.py` 改动需重建 `tauri dev`。未验：真实绘画和视觉模型、桌面手感、Photoshop、Acrobat/Illustrator 图层。证据见 docs/qa/p13/。
> 2026-11-06 P12：拆件框选统一为一个有序 `selectionIds`（末项主选中），带修饰键位移 6px 内算点击，Shift 优先加光标下最小未选框、Ctrl 严格切换、Alt 循环，橡皮筋排除完全包住选框的框，手势中 Esc 取消；步骤②差量撤销（最多 50 步，不整表快照，后台改过结果则跳过，合并后自动 OCR 补行不阻止撤销）。OCR 后自动选字体与颜色，无确认勾选：中文池按实际字形覆盖判定（产品 `worker.py fonts` 的 label 可能是乱码，名字不可靠），排除注音/符号/墨迹异常字体，比对前紧贴文字墨迹（`tightInk`，海报精修不传），判定为绝对阈值或「明显比兜底宋体/Times 更接近」，同字号簇用同一字体，字号按实测墨迹贴框；只从本机字体选，不打包字体。去字：提示词列全部文字并补全背景，图 2 本地预处理，重绘后 OCR 命中的已知文字和 ≥0.8 的未知文字自动 LaMa，复检清零才采用；`ignored` 和「删除误识别」（`dismissed`）的文字受保护，保留在图中并写入提示词。合并件保留全部成员文字（统一总稿坐标），合并后本地 OCR 补新行、修正被框切断的行。④文字与底板成组，PSD/分层 TIF 为真图层组加原生文字层，SVG `<g data-part-group>`，PDF 无图层组但文字可检索；PDF 遇 Rust「缺少字形」按导出副本换字体重试（画布检查不能保证 PDF 成功）。结构化重绘：颜色数 2–32、线性/径向渐变（多段 stops，稳健剥离）、叠放（内腔不单独出对象）、相近色合并、框选合并为纯色或渐变；不透明图几何分块背景独立成部件；预览与管线共用 `prepareColorPalette`；`gradient:off`+`layering:cutout` 与旧版逐字节一致。部件识别新增视觉模型来源（`partEngine`，框只投票，轮廓仍来自色块，图片外发须用户显式选择），本地 1.4GB 模型保留，下载改断点续传并自动重试（`.download` 半成品保留，只有哈希不符才删）。真实 OCR/LaMa 验收脚本 `scripts/p12-text-real-e2e.mjs`（沙箱内 Python 不可用，须沙箱外跑），夹具统一在 `work/build-cache/parts-fixtures/`。Rust 改动需重建 `tauri dev`。未验：Photoshop GUI、真实视觉模型、原生桌面手感。证据见 docs/qa/parts-workflow-20261104/p12x-*/、docs/qa/vector-structured-p12/。
> 2026-11-05 P11 拆件面板化：job 为唯一真源，「组装到画布」改为可选输出；④预览按指纹 LRU 缓存、只重算变化件（④→③→④零 Worker），⑤不组装即可导出全部格式；④改 PS 式图层面板（`assembly.order/hidden` 底→顶，点选双向联动、长按拖序、眼睛与 Alt 独显，PSD/分层 TIF 保留隐藏层，合成/PNG/画布不含），移除④文字处理（③保留，渲染失败降级位图不阻断）；④面板内矢量化草稿存 `item.vectorRebuild`（虚拟宿主 `vector-part@…`，旧成员草稿迁入）。重绘透明「能用就用」：仅 `transparentBackgroundSupport` 为真且非不抠底才请求透明，其余（Codex/中转站/ComfyUI 模板 `comfy-template:<id>`）请求纯色键色或保留原背景后本地按蒙版处理；不抠底把透明原图铺底色，`rawSrc` 不动。就绪件识别框默认锁定（`boxUnlocked` 手动解锁、重绘后复锁，重新识别保留锁定件）；以上均不进重绘指纹。画布图层组工具条统一为节点工具条样式，组内成员标题悬停/选中才显示。证据见 docs/qa/parts-workflow-20261104/p11-w1～w6/、docs/qa/group-toolbar-20261105/。
> 2026-11-05 P10d：画布保存改同步外置遍历并按对象复用未变画布（去全量 structuredClone，输出逐字节一致），外置缓存改 256M 字符有界 LRU；整组 nodes 订阅改精确选择器（core/stores/boardSelectors.ts，签名不含 position）；FlowEdge 拖动中停订并隐藏剪刀、松手重算。热保存阻塞 72.9→0.2ms，60 节点拖动 P95 144→约 13ms。agent-runtime.json 只做调研未改。证据见 docs/qa/perf-20261104/p10d1/、p10d2/、p10d3/。
> 2026-11-05 P10c：拆件像素运算移入 module Worker（core/partsPixelWorker.ts + partsPixelClient.ts，字节仍走 P6a fetchBytes，Worker 不可用回退主线程且逐字节一致），图片读取统一 core/imagePixels.ts（maskCanvas.loadImg 重导出）；面板拆出 PartRow/PartsStatusBar/工具栏/预览，秒级进度只刷新状态栏。批量蒙版等流程主线程长任务由最长约 1s 降为 0。证据见 docs/qa/parts-workflow-20261104/p10c1/、p10c2/。
> 2026-11-04 P10b：拆件逐件蒙版方式（自动/不抠底/矩形/圆角/椭圆/正圆），满屏近底色只提示；蒙版不进重绘指纹。证据见 docs/qa/parts-workflow-20261104/p10b/。
> 2026-11-04 P10a：拆件指纹改用图片摘要并自动压缩旧数据，修复图层组调整时内存耗尽；面板改精确订阅。证据见 docs/qa/parts-workflow-20261104/p10a/。
> 2026-11-05 P9f：真实 OCR 重叠同行合并、低置信度忽略与恢复、旋转拉丁文字按 x 轴映射；中文原文剔除不改指纹，去字按字高外扩并保护邻字，模型 repair 增加边界中值色调场与内侧羽化；离线实图、接缝指标与回归边界见 docs/qa/parts-workflow-20261104/p9f/。 P9g：初始化清理恢复 abort，缺省修补也做接缝校正。
> 2026-11-05 P9e：海报精修保留独立模式，舞台使用原像素等比预览；新增只读环境预检、拆件框导入与 OCR 文案同步，纯色底跳过 Qwen，三处顶部提示改为不占布局的浮层；隔离回归与三主题截图见 docs/qa/p9e/。
> 2026-11-05 P9d：资产库图片与矢量共用 Lightbox 缩放查看器，组内预览保留展开并按成员顺序循环；三类生成节点共用限宽结果条与溢出网格，证据见 docs/qa/p9d/。
> 2026-11-05 P9c：拆件默认保留位图，逐件或按勾选开启总稿 OCR＋去字重绘＋本机字体回填；支持中文逐字竖排、拉丁整行旋转、残字检查与 P4 免费 LaMa，按总稿紧框→结果可见框映射原生文字，PSD/TIF/SVG/PDF 共用；证据见 docs/qa/parts-workflow-20261104/p9c/。
> 2026-11-05 P9b：拆件抠底跳过已透明件并提示，始终读取 rawSrc；生产采用高清边界校准，轮廓对位排除邻件后以长边3%（至少8px）腐蚀核心恒保护，空核心回退1%；回退硬泛洪、宽断口及±10%漂移的真实 Alpha 验收见 docs/qa/parts-workflow-20261104/p9b/。
> 2026-11-05 P9a：拆件以当前指纹的非空结果放行，透明与像素仅提示；支持跳过未就绪件、顶部自动提示、流程工具栏、拖动勾选、删除与5秒撤销、比例/档位/倍数尺寸格；证据见 docs/qa/parts-workflow-20261104/p9a/。
> 2026-11-04 P8：多真实总稿与压缩/缩放变体验证本地框选，可疑结果单次回退 AI 框＋描述；逐件按像素紧框保真、超比例补透明画布，旧指纹不变；证据见 docs/qa/parts-workflow-20261104/p8/。
> 2026-11-04 P7：GPT 显式宽高统一合法化并按实际发送尺寸核验；平面总稿新增模型预设、等比锁与面板内报价确认，参数变化使报价失效；证据见 docs/qa/parts-workflow-20261104/p7/。
> 2026-11-04 P6c：拆件清单共用构件侧窗与总体批量设置，逐字段编辑/恢复 AI 描述；嵌套框按最小面积命中、Alt 循环，拆件专用 Shift 多选合并与批量勾选独立；证据见 docs/qa/parts-workflow-20261104/p6c/。
> 2026-11-04 P6b：拆件本地框选采用连接/范围双掩码、分层拆分与前景包围合并；AI先本地检测，单次请求补语义或框＋描述，识图副本≤1024 JPEG；逐件spec参与重绘与指纹，旧件兼容，证据见 docs/qa/parts-workflow-20261104/p6b/，界面由P6c接续。
> 2026-11-04 P6a：资产协议或远程图片上 canvas 前必须走字节加载，禁止直接用 `<img>` 读取像素；共享 loadImg 复用 fetchBytes，拆件/PSD/文字链路统一像素安全加载。
> 2026-11-04 P5c：原位 SVG/PDF 保留 P4 已采用的原生可编辑文字，不受位图开关影响；PDF 严格核验本机字体并嵌入子集与 ToUnicode，旧矢量导出不变；证据见 docs/qa/parts-workflow-20261104/p5c/，Rust 需重建宿主后生效。
> 2026-11-04 P5b：拆件/海报共用头部模式切换；④按 Alpha 可见框编辑、导出沿用整图放置；文字核心像素取色、候选与手动颜色调整，颜色修改保留去字候选并更新已组装文字；验收证据见 docs/qa/parts-workflow-20261104/p5b/。
> 2026-11-04 P3：分层 TIF 采用 Photoshop ImageSourceData（MM、单 Layr 块、4 字节补齐、PackBits 合成图），用户已在 Photoshop 确认 4 层样例与 5 层组装样例可读：层名、隐藏参考层、对位正确，原生文字层可用文字工具编辑；多页 TIFF 已移除；大字节经应用数据目录临时文件传给 Rust（不走 JSON 数组）。
> 2026-11-04 P4 拆件可选附加：逐件 OCR 校对、LaMa 去字候选与残字审阅、原生文字组装/PSD；逐件复用矢量面板、原位 SVG 和素材包 SVG。默认保留位图；P5a 已提供原位纯矢量/混合 PDF；分层 TIF 已由 P3 接入。

> 2026-11-04 P2 拆件重绘：④ 原位图层组装与原地更新、⑤ 分层 PSD（隐藏总稿参考）/印刷 RGB·CMYK TIF/完整素材包；分层 TIF 待 P3，原生文字待 P4。Rust 导出需由用户在现有 tauri dev 宿主重建后生效。

# AGENTS.md

> 2026-11-04 入口收敛为「拆件重绘」：① 平面总稿 → ② 识别框选 → ③ 高清重绘；独立平面稿面板下线，④⑤ 原位组装与 PSD/TIF 待 P2，暂接送到画布 / PNG 素材包。

> 2026-11-13 布局（覆盖 2026-11-04「上抬一行」规则）：画布始终是留边、圆角的卡片（`src/ui/Workspace.tsx`），创作助手或生成记录与画布并排，二者互斥；卡片样式只在 `.workspace` 内生效，单独挂载画布/助手的测试宿主保持原铺满/覆盖定位。底部添加坞固定原底距，在画布卡片内居中，始终保持原始图标＋名称和按钮尺寸；完整添加坞与左下运行/撤销/缩放条实际冲突时，左下条始终保持原 left/bottom，按实测各级宽度（含更多按钮和间距）依次隐藏运行文字、适应全部、缩小、百分比、放大及缩放分隔线，恢复时反序并加滞回，不做位移动画；隐藏功能在末尾更多菜单保留，最窄只留运行图标、撤销/重做和更多，仍与居中坞冲突时左下条不动，添加坞从其右侧留间距令牌起排，在剩余宽度内自身横向滚动，空间恢复后带滞回回到居中；小地图在两种状态下都按实际坞边界与原位左下条向上让位，全程不隐藏名称。面板开合、窗口缩放及侧栏退回覆盖时按画布卡片重算。小地图、生成栏、系统监控、RunChips 以画布卡片为边界；落点与 fitView 用画布卡片矩形。侧栏挤压后画布可用宽度不足约 560px 时侧栏退回覆盖。`.canvas-wrap` 不得加 transform/filter/backdrop-filter/contain/container-type/z-index/isolation（会让其中 fixed 菜单坐标或层叠出错）。

> 2026-11-02 网络路由与生图改造：服务商可选网络出口（跟随全局/直连/系统代理/转发节点，仅 HTTP/HTTPS 代理，节点密码 DPAPI 落盘、导出去密码）；转发失败不回落直连、不换服务商。GPT Image 不再发送 `response_format`（官方不支持，旧逻辑先 400 再重试，严格路径直接失败）；GPT Image 2.5（仅 OpenAI 协议 `gpt-image-2.5*`）新增透明背景并核 Alpha；生图结果记录分阶段耗时，结果下方尺寸提示移除。局部重绘/扩图可选模型，默认“保持原图尺寸”本地合成（蒙版外/原图区逐像素保留，比例超差不合成），模型原始输出另存；笔刷控件、椭圆/正圆/Alt 减选、扩图预览。Codex 对话/生图默认独立开关，关闭恢复此前默认，不随进程自动切换；默认模型显示与实际请求共用 `selectModel`。删除“型号与报价/测试”。命名模板区块化（仍只存 pattern）、打开保存文件夹、Skill 管理卡片与分类、提示词工具 Skill 只显示标题。鼠标四套改为原创轮廓（覆盖 2026-09-26 叠纸/琉璃固定 Tabler/Phosphor 的约束，历史许可文件保留）。内置代理：mihomo v1.19.32 随应用资源（不入 git），自动/开启/关闭三档，检测到 Clash 接管时交给 Clash，只监听本机随机口令，不改服务器/Clash/系统代理。速度排查结论、服务器方案（未部署）与限制见 `docs/网络路由与生图改造-2026-11-02.md`；本轮无真实付费生成、无服务器操作、无原生 GUI 验收，卡顿未开始（待复现场景）。

> 2026-10-18 V2接管：Agent唯一主开发规范为 `docs/agent/OPEN_SOURCE_MASTER_V2.md`，旧总指令（已移至 `docs/历史方案/`）作为历史产品/验收参考保留。进度与矩阵仍使用 `docs/implementation-progress.md`、`docs/testing/acceptance-report.md`；恢复入口 `docs/agent/RECOVERY.md`。优先成熟开源、最小侵入，不重建软件。具体版本的Deep Agents浏览器构建失败证据和单一Runtime取舍见 `docs/agent/ARCHITECTURE_DECISIONS.md`。原Momo生成120上限不变；开发协作新获授权可在已有套餐内有限故障切换，不改账户、不重复计费。并行写入使用独立managed worktree，根端审查后整合。

> 2026-10-16 Agent 自主创作首轮：原创作助手新增自主/关键确认/手动协作入口，`core/agentRuntime` 复用原生节点、模型协议、Skill库与图库。持久DAG、提交前账本、有限重试/预算/取消、未知防重、局部闭包返工、质量便签已接入；strict单步扩到llmText/ComfyUI并加响应/落库写回守卫。llmText新增可选`customMode=create`产实际作品，旧稿缺省保持edit。33项Runtime断言及相关回归、隔离真实组件验证通过；Ollama qwen3.5:9b真实文本规划→剧本→分镜→浏览器重载通过。真实媒体/原生GUI/进程重启与P1完整交付未验收，文本仍有创意限制，P0不得标全完成。总矩阵 `docs/testing/acceptance-report.md`，进度 `docs/implementation-progress.md`。保持不自动启动/重启软件。

> 2026-10-10 元素快速拆件：现有元素入口增加逐件原像素提取、组合清单、批量重绘与失败补跑、真实 Alpha/黑白衬底/一比一像素检查、原始高清候选和透明 PNG 素材包。海报精修及原位 PSD/PDF 路线保留；两份草稿独立。复制节点重新归属，换图/画布/版本停止任务，边缘小框不补透明画板，降档不插值或自动补跑。49项快速拆件规则/隔离组件协议、8个海报回归脚本、无自动启动检查及构建通过；模型响应为隔离测试图，未新增真实收费出图、原生 GUI 或 Photoshop 验收。证据 `docs/qa/quick-elements-20261010/README.md`。更新只写项目与构建产物，不自动打开或重启软件。

> 2026-10-07 MCP 连接入口简化：本机服务主路径改为开启 →「复制连接指令」→ 粘贴给同机 Agent；复制内容自动带地址/密钥、ZCode JSON/Codex TOML、合并与重新加载/实际工具验证说明，不冒充已自动安装成功。专用配置和端口收进可展开区域，开关有可见文字。隔离设置页验证复制内容、密钥不出正文与三主题/窄窗口通过，类型检查通过；未写外部客户端配置。

> 2026-10-07 本机 MCP 服务端：设置 → MCP 工具新增默认关闭的本机服务（127.0.0.1:39881，Streamable HTTP、独立 Bearer token），旧外部服务器配置保留。六个工具可读取工作区/节点产物/导演台状态/ComfyUI 模板 ID，提交、查询和取消任务；首版写操作为建立工作流与运行节点，自动执行链仅开放生图、生视频和 ComfyUI，其他上游先在本机完成后引用，导演台只读。写入/生成须本机审阅，requestId 会话内防重，输入/参考顺序/模型/模板变化与切画布停止任务，不认领已有手动排队或运行；正常产出写回不误取消，旧 done 不能虚报本轮成功。连接说明及 12 项真实 HTTP、隔离任务/IPC、三主题设置页与构建证据在 `docs/qa/local-mcp-20261007/README.md`；本轮未做外部客户端实际生成或原生 GUI 验收。

> 2026-09-30 设置分区：设置左侧「模型配置」下新增「生成与连接」，承接生图等待、参考图上传压缩、网络直连与配置备份；模型配置保留服务商、默认模型和本地模型管理。上传表单使用既有设置字号/主题令牌、短说明与可展开细节，浅色/深色与窄窗口组件检查见 `docs/qa/settings-organization-20260930/README.md`。旧设置 key 不变；本轮没有原生桌面 GUI 验收。

> 2026-09-30 生图等待与上传：应用绘画调用统一经 `core/imageGeneration.ts` 冻结设置，API 提交默认等待 600 秒（设置可调），通用请求仍 90 秒，Codex/轮询/下载沿用独立时限。上传压缩默认关闭；每张 MB、最长边、MP 同时限制，只压上传副本，透明 PNG 与首图/蒙版配对保留，自动输出尺寸先读取原图。对话识图/视频/ComfyUI 不受此项控制。日志三次 18.3 MiB 图在本机 90 秒被截断、两次 0.42 MiB 图 75/81 秒成功，不能确定网关或模型单方原因；AI 分析 401 属默认对话密钥。证据 `docs/qa/image-upload-20260930/README.md`；浏览器与隔离请求回归、构建通过，未新增收费出图或原生 GUI 验收。

> 2026-09-29 资产库与 Qwen 2.1 补修：拖拽使用卡片大小 PNG，库内/快捷栏保持显示，关闭、投放、取消清拖出状态；只有画布落点自行关闭库。Qwen21UnifiedEncode 在本次提交副本自动接入 0–10 张参考图，同步 PE 与编码器任务，空位/超量报错，不写源工作流。瀑布流/运行固定右上角，按参数与工具栏自动扩宽。热气球原始 RGBA 的 Alpha 为176–255、全透明像素0，透明开关是模型请求而非强制抠底。证据 `docs/qa/asset-comfy-20260929/README.md`；真实组件＋隔离 IPC/服务回归，未新增模型出图或原生 GUI 拖放验收。

> 2026-09-28 ComfyUI 分支与海报入口补修：有媒体结果的 Comfy 节点沿用生成节点外观，删除运行说明、模板名及参数计数 DOM；纯文字输出仍可读取复制。子分支按所选输出反向闭包执行，多个输出完整回传，共享上游与参数记忆保留；无效选择/空输出阻止提交及输入映射，不回退整图。模板末尾操作提示删除，分支控件紧凑换行。节点及元素/蒙版弹窗错误使用居中胶囊与关闭按钮，关闭仅收起提示；画布提示词用小字中性色。预览/主图读取/原位写回同源，元素原图晚到可恢复，初始化支持取消及源图落盘守卫。证据 `docs/qa/comfy-branches-20260928/README.md`、`docs/qa/node-feedback-20260928/README.md`。本轮为真实组件与隔离协议回归，本机 ComfyUI 探活离线，未新增真实模型出图或原生 GUI 验收。

> 2026-09-28 海报手动计划与蒙版补修：沿用四步面板。手动建立计划立即展开主体并在原图编辑范围，数值为源图像素；已有计划保留，AI 候选仅无计划时初始化，已有稿须明确采用候选。失败识别只重试失败模型并复用成功结果，配置失效不静默换计费服务。精细蒙版支持不依赖 Python/模型的直接手绘 Alpha，应用后走候选审阅；恢复仅限原可用像素。候选 1→2 输入与取消保护已回归。证据 `docs/qa/poster-rebuild/manual-flow-20260928/README.md`；138 项浏览器回归及构建通过，未新增模型实图或原生 GUI/Photoshop 验收。

> 2026-09-28 合成参数与输出语义补修：图层浮窗 288px，空格/视口变化自动收起且保留数字草稿；数值实时预览，独立单角不受长宽锁影响，旋转手柄仅自由编辑显示，空白点击不退出，Enter/完成编辑结束。最终图描述不再拼旧素材清单或文件名；较大自由对象可自动附原场景，主稿决定构图，原场景仅辅助光影/遮挡结构，上传/审阅/图号同序。自动附图是面积启发式，非语义遮挡判定。旧节点重新输出即可更新。规范及证据 `docs/qa/scene-composite/free-edit-fusion-20260928/README.md`；本轮未新增绘画模型实图，不宣称真实感或原生 GUI 全流程通过。

> 2026-09-28 智能合成固定工作区：规范见 `docs/智能合成编辑器规范-2026-09-28.md`。中间实时合成主区永不出现纵向滚动；素材参数从卡片旁浮出，区域设置/融合说明向上弹出，不挤占预览；输出图片/保存 PNG/连接生图底栏固定。去掉常驻生成要求，自动提示词随最终图输出，失败明确降级。旧稿未手调墙面打开时可轻量本地校准消失方向，保留原蒙版；区域刷新必须同步绑定素材 UV，人工四角和迟到保护不变。真实主墙自动方向个案与布局坐标证据在 `docs/qa/scene-composite/stable-layout-20260928/README.md`；不能宣称所有自动分面或原生桌面全流程已验收。

> 2026-09-28 区域内变换与交叉校准：素材绑定后自由编辑不再脱离，提取显式解绑；平面 UV 缩放/旋转、重复纹理内变换、独立参数历史、Ctrl+Z/Y 与四角外侧旋转已接入。可选第二视觉模型只按原区域 id 复核；quad 允许画外 −2..3（覆盖下方旧 0..1 约束），轮廓/提示点仍 0..1；像素拟合排除图像裁切边。真实留存 M3＋本轮 gpt-6-astra 复核主墙/沙发，第二模型约55秒：墙顶缺证据，未返回可靠完整透视；SAM 沙发仍漏选，不能宣称自动精度通过。浏览器交互、输出、快捷键及构建通过，未做原生 GUI 全流程。证据 `docs/qa/scene-composite/calibration-20260928/README.md`。

> 2026-09-27 智能合成视口与拼贴：自由素材框按真实图片/背景布局比例收紧；整面透视、完整适配、按单片宽度透视铺满及水平镜像交替，低通纹理缓存抑制摩尔纹。手动四角支持顺逆时针及画外 −2..3，模型仍限定 0..1；滚轮缩放、空格抓手和指针捕获独立于导出尺寸。M3 当前 momo 中转实测 131.22 秒，历史曾 7–10 分钟；加阶段进度、思考过滤和 6 分钟视觉总时限，不宣称模型定位精度已通过。证据 `docs/qa/scene-composite/viewport-20260927/README.md`；本轮为浏览器真实编辑器及服务请求验证，无原生桌面 GUI 验收。


> 2026-09-27 自动画幅与关键词抠图：`imageAutoSize.ts` 统一首图自动尺寸；GPT 自动按钮按首图原尺寸请求，选像素档仍保持自动，更换首图重算；直接编辑与助手未指定尺寸的编辑不再默认降到1K。原生 Gemini 仍受比例枚举限制，模型实际输出尺寸另行核验。关键词定位改用 `semanticCutoutPlan.ts` 的目标框＋前景/背景点，再交现有 SAM 2.1；目标框不是最终蒙版或透视面。官方 MiniMax-M3 本轮场景解析14项有效/1项四角拒绝，本地中转返回401；沙发真实SAM仍漏选，不能宣称完整抠图通过。证据 `docs/qa/scene-composite/auto-20260927/README.md`；六张 image 工具素材位于 `测试素材/智能合成-20260927/`。

> 2026-09-27 元素连续补齐：既有元素面板支持按层选择当前图层/未采用候选/最早版本作为编辑基底，换模型与提示词续改、整层保形修改及参考构图重新设计。候选历史存 `repairVersions`，只有确认采用才替换图层；切换基底清蒙版并等待尺寸就绪，重新拆分清旧候选与逐层配置。旧草稿从首次记录保留版本，不推断已丢失的历史。验证见 `docs/qa/poster-rebuild/元素补齐连续编辑-2026-09-27.md`；本轮为功能回归，未新增模型实图或 Photoshop GUI 验收。

> 2026-09-27 复杂海报压力测试：41–45 五套使用本地 Qwen Image 2.1，覆盖密集文字、多元素、三产品、照片拼贴、图文混排，记录在 `docs/qa/poster-rebuild/complex-five-20260927/README.md`。五套均未通过完整视觉验收；白底夹带、透明瓶串叶、照片缺口、合并投影和密集乱码仍有失败证据，不能把120个像素层/56个原生字层/文件回读成功当质量通过。已修正引擎层数限制：`posterPlanLimit` 统一 SAM/GrabCut 16层、MING/旧稿6层；规划、校验、执行及添加按钮共用，切换引擎清识别缓存和审阅确认。未操作 Photoshop GUI。

> 2026-09-27 海报视觉蒙版补全：新草稿默认复用现有 SAM 2.1 CPU（缺权重可手选 CPU 蒙版），旧草稿保留 MING；识别支持独立多模型对照，所有框统一归一化且效果层不能漏框。`qwen21` 为本地固定工作流补齐选项，整层替换且跟随原图时实体走 `qwenForegroundRegion` 聚焦后原位合回，保留模型原始结果和真实局部尺寸诊断。不能把合回的空画布当透明模型输出证明。正式像素引擎见 `src-tauri/src/poster_masks.py`；实体 RGB 原尺寸不等于已验收原生 4K 边缘。36–40 五张、8 个原生字层及人工校准/失败记录见 `docs/qa/poster-rebuild/complete-five-20260926/README.md`；仍不能宣称全自动 98%–99%，本轮未做 Photoshop GUI 回开。

> 2026-09-26 鼠标素材补修：叠纸的点击/张手/握住/放大/缩小使用 Tabler outline，琉璃对应使用 Phosphor duotone。`cursorCatalog.ts` 保存固定官方提交的原始路径，许可证随 public/licenses 发行。此五种语义只允许等比缩放、主题颜色和轻阴影，不叠加折面或膨胀高光；设置预览与真实指针必须使用相同资源。其他语义保留各款已有设计。

> **导演台方案基线（3.4 起）**：3.1 文档曾要求收缩七工位，3.2/3.3 已明确保留七工位——**以 3.2/3.3 及本文件的现状描述为准**，不要按 3.1 反向改造。旧方案文档与现状冲突时，先看代码再动手。


This file provides guidance to Codex (Codex.ai/code) when working with code in this repository.

## 项目

MOMO 智能画布：Tauri 2 (Rust 壳) + React 19 + TypeScript + React Flow (@xyflow/react) + Zustand 的桌面 AI 创作工作站。单一画布范式——图片、提示词、生图、生视频、ComfyUI 工作流都是画布节点，连线即工作流；对话/Agent/语音收在右侧「创作助手」侧栏。UI 文案、代码注释、commit message 全部使用中文。

## 海报元素路线约束

2026-09-11 用户驱动改造：七工位键保留，主线调整为剧本库 → 素材定义 → 分段编写 → 生成选片 → 初剪交付；`SegmentWriter` 取代默认 AI 导演页，角色和场景道具由片段显式选择，毫秒动作时间线写进统一提示词与参考槽。旧最终执行稿须审阅采用后才替换。Codex 已有虚拟 chat/image 双槽，优化、识图和创作助手共用 `chatStream`。Eagle 离线静默保留队列，恢复后集中续传。独立平面设计工作台入口已移除。剪辑交付支持 FCP7 XML 与 pyJianYingDraft 草稿，兼容边界和验收见 `docs/创作链路与导演台写作改造-2026-09-10.md`。

用户已明确排除 Qwen-Image-Layered 及依赖该模型的封装路线，后续不再推荐或集成。目标是整图生成 → 元素识别与人工校准 → 精修蒙版 → 按需逐元素高清重绘 → 原位合成与分层导出。旧风格文字层仍是位图，「改字」是模型重绘；可编辑海报经人工校对/选字体后生成独立 posterText 原生文字语义，艺术字可保留位图。图片编辑入口收敛为元素、高清、局部重绘、创意模板及整理工具；实验平面稿收进更多工具。图层组的 layerOutputScale 控制合成/PSD 倍率，默认旧组 1 倍、高清拆解新组 2 倍；layerGeometry/positionedLayer 为预览与 PSD 的统一位置规则。

## 2026-09-12 交互与生成修复基线

- 内置人物预设库弹层与入口已删除，项目人物素材及角色卡保留；旧 `charLib` 快捷键归一化为空。
- 快捷栏与资产右键发送共用 `sendAsset`，软件启动走 Rust `app_shortcuts`，不再使用 `openPath(asset, program)`。网站链接目前只打开网页并定位素材，不能声称自动上传。
- ComfyUI 设置、同步中心、顶部启动按钮共用 `comfyRuntime` 与 `useComfy` 状态；目录可读取不代表服务在线，已安装同步桥不等于在线加载。
- ComfyUI 启动器支持目录自动识别（Rust `comfy_launcher`）：唯一候选直接绑定，多候选共用全局 `ComfyLauncherPicker`，取消保留原配置。识别明确脚本端口时同步共享服务地址；GUI 启动器端口不猜测。只读有界扫描，排除更新/安装脚本和模型目录，手动绑定仍保留。
- 创作助手图片/视频失败后清确认并结束本次执行，不沿用确认自动重试；助手图片参考冻结为 ImageGenData.referenceImages，画布重试保留输入，不新增参考图副本节点。
- 2026-09-19 助手恢复一个连续对话入口，不再展示对话/生图/编辑标签；内部按本轮语义选择 reply/image/edit/video，文字和语音同路。编辑直传本轮修改原文与原图，不经过对话扩写/品牌词注入；节点持久化 `imageOperation` 与 `referenceImages`，执行、预检、引用缩略图、输入审阅同源，显式新上游图优先。Codex 编辑强制新图片会话，避免旧生成词污染。模型从统一选择器切换，文件夹任务收进助手更多菜单。回归：`node scripts/test-agent-routing.mjs` 与 `scripts/qa/agent-references.html`。
- 2026-09-19 连续性补修：创作助手及独立 Codex 对话窗口用稳定 `conversationId` 续用文字会话（`thread/resume`，失败不静默新建）；文件任务、图片编辑仍隔离。只裁去已压缩历史，有效 reply 不重复审计并流式显示；SSE/NDJSON 显式错误与停止共用 `streamLines`。开发 hook 不因 Vite 短暂掉线强杀应用；生命周期诊断存 AppData/runtime.log。测试及本地 ASR/TTS 兼容边界见 `docs/助手连续对话与退出排查-2026-09-19.md`。
- 画布图片/生成结果/放大结果可拖入或右键加入助手；整组展开成员，拖入后原子恢复位置及父组。ComfyUI 依赖检查区分前端备注/虚拟节点与后端节点，递归检查已使用子图，未改动工作流也刷新依赖警告；不要把 MarkdownNote 误报成缺插件。
- 模型列表 `settings.modelPickerMode` 默认 flat，normalize 加载/导入兜底；设置→模型配置可切 provider。统一 ModelPicker/PopSelect 支持服务商二级菜单、侧向翻转，所有调用入口共享配置。
- ComfyUI 直启检测便携 Python + main.py，保存 `directRoot`，通过 `comfy_launch_direct` 启动完整服务并写 AppData/comfy-startup.log；同目录旧绘世绑定找到唯一运行环境时自动升级。保持自定义节点开启，不使用 H3 简版的 disable-all-custom-nodes；探活等待最多 5 分钟。安装包依赖与节点兼容性仍以启动日志为准。
- 电商长图接缝以 `ecomContinuity` 为共享规则；切片 `entryEdge/exitEdge` 两端同步，生成带邻片边缘裁条，缺片不可静默跨过拼接。
- 资产库普通画布提供“本画布”，导演台提供“本项目”；新资产记录 `boardId`，旧资产以节点证据回退。自动整理仅改变展示分组，保留人工文件夹和标签。
- 逐项改动、验证及真实能力边界见 `docs/交互与生成链路修复-2026-09-12.md`。

## 2026-09-25 生成栏与工作流同步基线

详见 [生成栏与 ComfyUI 同步规范](docs/生成栏与ComfyUI同步规范-2026-09-25.md)。本节覆盖旧文档中的“双向同步”和“已删除源文件仍显示”规则。

- 生成栏最大宽度 1280px，优先横向伸展；窄窗口按钮自适应换行，数量与发送为整体。
- ComfyUI 参数全部采用 `.cf-param-field`，标题在上、控件在下，数字输入不能例外；用 `input sm` 和带图标的 PopSelect。
- 同步中心实时扫描源目录：首次自动识别；文件增删改名同步对账。目录不可用或扫描不完整不得判删除。
- 源工作流只读且可直接使用；结构/参数定义定制必须导入独立模板副本，清除 `workflowId/sourceManaged`。设置和模板编辑器只管理独立模板，禁止自动写回源文件。
- 文件夹模式按来源与目录分组，一次只展开一组；与列表模式切换并记忆。搜索支持名称/路径/多关键词和双引号精确匹配。
- 种子采样遵守节点 `object_info` 的 min/max/step，离线保守使用 32 位范围；校验错误用中文节点摘要。
- ASR 下载卡片区分未安装、已安装、已启用，安装完成更新默认模型并反馈。设置卡间距只由页容器 gap 控制。

## 2026-09-26 海报实施约束与当前进度

- 用户确认主线为完整海报 → OCR → 主体/辅助元素/背景拆分 → 各层可选模型补齐或替换 → PSD/PDF，文字区域分层仅备用。新语义拆分要求逐层审阅，改图/改名/改角色/改位置使确认失效；更新预览用 CPU OCR 检查海报文字串层，换图后必须重新检查。手工「分出新元素」从原层移走像素，不复制出第二份同物件。正常合成遮挡允许，跨层夹带和重复不允许。真实 MING 两例仍有文字、花枝串层，不能把 Alpha 或人工勾选当 98%–99% 质量证明，见 docs/qa/poster-rebuild/isolation-20260926/README.md。

- 海报重建已接入原元素工坊：独立 CPU OCR/字体枚举、MING 512/1024 副本、精修蒙版、简单修补/LaMa CPU/透明擦除、原位排字、可恢复草稿、一次采用与混合文字 PSD。使用现有 image 和 group，不新增工作台/NodeKind，不改导演台，不接 Qwen-Image-Layered。
- 旧元素“改字”仍是位图重绘；可编辑海报仅 `posterText.mode=editable` 写原生文字，艺术字 `raster-preserved` 保留像素。真实本机字体清单核验，浏览器 fonts.check 不充当安装证明；字体匹配仅提供候选。
- OCR/修补环境位于 AppData/poster，与 ComfyUI Python 隔离。安装入口 tools/poster/setup.ps1，模型 revision/URL/SHA256 已锁定。MING 源文件只读，integrations/ming 副本按明确输出节点/prompt/batch 取图，前景必须真实 Alpha。取消仅限本任务，不清全局队列。
- source/inputRevision/jobId 防止迟到回调覆盖新稿。修补候选绑定 baseSrc，新拆层清旧候选；混排需逐条确认旧像素已移除。全重建自动隐藏旧文字层，切回保像素恢复自动隐藏状态。资产预览版本保留，不能删掉撤销引用的文件。
- PSD 数组底→顶，2040/2048 不叠乘旧倍率。采用组以海报快照为准，通用成员删除/重绘偏离后必须重新采用才允许组导出。普通 PSD 首开可能提示更新文字；原生 Photoshop 包为固定脚本＋数据分离，普通水平文字范围内使用。
- 生图尺寸报告跟随适配器实际参数与结果保存，只提示不自动补跑。think 诊断只报告过滤摘要，不写思考正文。
- 验收事实与未通过项见 docs/qa/poster-rebuild/acceptance.md。20 张是合成开发回归集，非真实客户盲测，不宣称 OCR 准确率达标或全部主题桌面交互已验收。可选 Photoshop PDF 未启用。

### 2026-09-26 用户要求替换元素入口后的补充（覆盖上述旧入口/PDF 状态）

- 元素入口直接进入 `PosterRebuildPanel`。新增原图文字区域分层与 LaMa 补底，`sourceTextId` 逐条关联旧字像素，混排只隐藏对应旧字。此路线不是主体语义抠图；MING 仍可选且前景 Alpha 不合格必须修正。
- 排字前复检底图残字，几何重叠、未处理错误阻断导出。修补外像素必须不变；OCR 无命中不等于视觉合格。CPU OCR 使用单条识别批次，保留 MKLDNN；透明源图以黑白衬色识别。
- 原透明边界只约束位图组，原生字层在组外；贴框保持字形比例。普通 PDF 为合成图 PDF；分层 PDF 包依赖 Photoshop 保留编辑能力，不宣称 Acrobat 通用可编辑文字。
- 同源 20 张修复记录在 `docs/qa/poster-rebuild/repair-20260926/README.md`：文件回开 20/20、78 个原生字层、9 张人工文字框校准、3 张额外修补。不能宣称全自动或完整语义拆分已达到 98%–99%。
- 海报局部补齐可选统一绘画模型、2K/4K 请求和质量，选择持久化在草稿 `repairConfig`，不更改全局默认。仅用户点击局部修补才调用模型；自动文字补底仍走 LaMa。模型原始候选独立落库，按原蒙版合回，错误画幅拦截、降档提示不自动补跑。新稿保留原尺寸（安全上限内），不统一降到 2048。说明及测试见 `docs/qa/poster-rebuild/模型补齐与流程优化-2026-09-26.md`。
- 后续新增20张本地Qwen Image 2.1复杂海报三方实测与同源复测，见 docs/qa/poster-rebuild/tripartite-20260926/findings.md：MING必须使用模板的 `Layer N:` 层标签，分解指纹带请求格式版本；低Alpha空层/透明噪点不得当有效前景。19个候选PSD在Photoshop改字回开通过，不等于20张自动拆层或商业视觉验收通过；艺术字残字、透视校准、透明源图经MING丢Alpha仍有未通过项。

- 产品附属层通过 `PosterPlanLayer/PosterLayer.productId` 关联 subject：花饰、彩带、产品投影/光晕/倒影保持独立像素，采用后画布卡片联动，面板联动位置控制输出排版。PSD 使用 linkGroup 保持层序；不得为建文件夹静默重排交错图层。背景与环境光不自动归属产品；人工可解除关联。验收见 `docs/qa/poster-rebuild/product-links/README.md`，本项不代表拆分/补齐模型质量达标。

## 常用命令（执行入口）

```bash
pnpm tauri dev      # 开发运行（Vite 固定端口 14300，被占用会直接失败；弹宠项目占用 1420）
npx tsc --noEmit    # 类型检查（最常用的验证手段；本项目无测试、无 lint 配置）
pnpm build          # tsc && vite build，仅前端产物，可作完整验证
pnpm app:dist       # 本机 Windows 打包并同步桌面快捷方式，按用户当次授权执行
```

### Windows 桌面打包与快捷方式

- 本机打包统一使用 `pnpm app:dist`。安装包和便携包收集成功后，核对本轮便携版主程序的 SHA-256，再自动把当前用户的「MOMO 智能画布」桌面快捷方式指向该主程序。同步工作目录和图标，沿用已改名的 MOMO 快捷方式并保留快捷键。
- 快捷方式指向本轮留存的便携版目录。打包或校验失败时保留上一个可用入口；写入失败须报告，已生成的包继续留在本轮输出目录。用同轮 `run-result.json` 的 `desktopShortcut` 记录核对最终目标。打包过程无需启动软件。

开发闭环（2026-10-10 用户要求，覆盖旧自动启动规则）：`.codex/hooks.json` 已取消 Stop 自动拉起，`.codex/hooks/restart-app.ps1` 与 `.claude/hooks/restart-app.ps1` 保留为空操作，兼容已加载的旧钩子。**每轮修改后不得自动打开软件、强杀实例或例行重启。** 已运行的开发实例通过 Vite HMR / React Fast Refresh 同步前端修改；确需整页刷新时先确认没有正在生成、导出或未保存编辑。仅 Rust、Tauri 原生配置等无法热更新的变更需要由现有 `tauri dev` 宿主重建/重启，并在交付时说明原因。软件关闭时保持关闭；只有用户明确要求启动才启动 `pnpm tauri dev`。不能把前端构建完成当成已同步到发行版或已验收桌面界面。

## 架构（分层，依赖只向下）

```
src/core/types.ts       全部共享类型的唯一来源：节点 data、设置（含历次迁移的 Legacy 类型）、资产、ComfyUI 模板、快捷键
src/core/stores/        Zustand stores；React 外部一律用 useX.getState() 访问
src/core/services/      纯协议适配层：吃 ModelCard + 请求参数，吐结果，不碰 store
src/core/runner.ts      节点运行引擎：收集上游 → 调 service → 结果写回节点 + 收录资产库
src/core/agentEngine.ts 创作助手引擎：聊天（多轮 + 前情摘要压缩）与 Agent（JSON 动作协议循环）
src/core/capability/     能力层（统一执行信封）：注册表 + executeCapability + 统一预算闸 budget.ts + 内置能力 builtin.ts + MCP 适配器 mcp.ts；创作助手 tool 动作 / MCP 服务器工具共用这一个入口
src/core/voiceChat.ts   语音通话状态机：录音 VAD 断句 → ASR → 助手 → TTS → 自动续听（可插话打断）
src/core/modelMeta.ts   绘画家族参数推断 + 对话模型能力（vision / builtinSearch）
src/modules/            React UI（canvas / agent / assets / charlib / shell / settings / comfy）
src/ui/                 手绘 SVG 图标集 icons.tsx、轻组件 kit.tsx、ModelPicker、PopSelect/PopLayer、Thumb
src/styles/theme.css    三主题设计令牌（云白/深空蓝/深邃黑），样式只用 var(--token)
src-tauri/              Rust 壳：插件配置（dialog/fs/http/store/opener + asset 协议）+ 自定义命令（本地超分/矢量化/分层导出/本地 LLM/DPAPI/桌面快捷方式/sysmon 系统资源监控）
```

### 数据流转（读懂 runner.ts 即读懂本项目）

- **端口已统一**：任意输出可接任意输入，实际传什么由源节点的 `outPortType` 决定；连线只拦重复边与成环（`wouldCycle`，已含组成员隐式边）。
- `collectUpstream(nodeId)` 递归收集直接前驱的输出；防环用**当前 DFS 路径**（进入 add、返回 delete），不是全局已访问集——同一上游被两条路径引用是正常拓扑。
- 组节点按成员位置排序聚合；`data.ignored` 的节点不向下游传递；角色卡按勾选素材展开多图（`collectImageRefsFor` 与 `collectUpstream` 必须同序，否则 @图N 编号错位）。
- 生成节点提示词留空时自动取上游文本；连了上游图片自动转图生图。
- 节点上的「生成/运行」按钮统一走 `runFlow(id)`：DFS 后序把上游可运行节点按依赖顺序先跑一遍再跑自己；`runAllFlows()` 按连通分量并行、分量内串行。可自动运行的节点类型登记在 `RUNNERS` 表。

### 模型配置（改动设置结构必看）

- 本地 ASR：`localAsrStore` + Rust `local_asr` 管理独立 `AppData/local-asr/registry.json`（version=1）；`local-asr::<id>` 虚拟 ASR 服务商共用现有麦克风。默认键归一化必须保留，模型缺失不许转云端。自动安装只取固定官方 whisper.cpp/多语言 GGML 文件并核验 SHA-256；手选/有限扫描不移动原文件；录音 WebAudio 转 16kHz PCM，取消/退出回收子进程与临时音频。说明及测试见 `docs/本地ASR配置与验证-2026-09-20.md`。

- 创作助手创建生成节点时，`modelId` 必须显式写入（包括 `undefined` 跟随默认），覆盖 `genPrefFor` 的旧模型记忆。不能用条件展开省略该字段，否则“默认 Codex”会意外请求旧中转站。自定义生图结果先用 `normalizeImageResult` 识别裸 Base64，再解析相对 URL；错误统一经 `compactError` 限长，禁止把图像编码写进错误状态或日志。

- `ProviderCard`（服务商卡片）：一个 Base URL + API Key，含 **chat / image / video / audio / asr 五个** `RoleSlot`，每槽 `models: string[]` 多模型。
- 节点/默认选模用复合键 **`providerId::model`**（`modelKey` / `splitModelKey`），旧数据可能只有 providerId。
- 服务层只消费扁平化的 `ModelCard`，入口是 `resolveModelCard(role, key?)`：节点指定 > 角色默认 > 第一家可用，无可用时抛中文提示。
- 设置结构已历经 v1→v2→v3→v4 迁移（Legacy 类型都在 types.ts）。**改 Settings 结构必须同步加迁移**，加载路径是 settingsStore 的 `normalize()`。
- `modelMeta.ts` 按模型名推断生图「家族」（banana / gpt / seedream / flux / qwen / kolors / generic），决定 GenConfigPanel 展示哪组参数、runner 发哪些字段。
  - ⚠️ 家族判定**只看模型名**，中转站以 OpenAI 兼容协议提供 nano-banana / gemini-image 很常见：此时 `aspect`/`resolution` 只有原生 gemini 分支会读，`imageGen.genOpenAI` 里必须把 aspect 折算成 `size`，否则一律回落 1024×1024 出方图。
  - `chatCaps(card)` 推断对话模型的**视觉输入**与**自带联网**能力；`builtinSearchTools(model)` 产出各家 tools 请求体，两者必须一致（自带联网以能否真的构造出 tools 为准）。

### 新增节点类型的完整清单

1. `types.ts`：加 `NodeKind` 成员 + `XxxData` 类型（必含 `status` / `error`）
2. `boardStore.ts`：`defaultData` / `outPortType` / `NODE_INPUTS` / `NODE_LABEL`
3. `nodeCatalog.tsx`：加入 `NODE_CATALOG`（添加坞/快速菜单共用）
4. `nodes/XxxNode.tsx`：用 `NodeShell` 包裹、`memo` 导出，在 `SmartCanvas.tsx` 的 nodeTypes 注册
5. 可运行的：`runner.ts` 加 `runXxx` 并登记进 `RUNNERS`

### 生成协议链路（protoPresets / customProto）——自定义协议功能已移除

声明式协议跑「模板渲染 → 提交 → 可选轮询 → 路径取结果」。**3.6 起协议只来自内置预设**（设置里的「协议」页、协议助手、校准、自愈、报错中心协议修复全部删除，`protoCalibrate/protoSelfHeal/protoSpec/protoTabStore/ProtocolTab` 已不存在）：

- **唯一协议来源 `core/protoPresets.ts`**：65535 生图 / APIMart 生图 / APIMart 生视频（站点接口有变化改这里）；执行器仍是 `services/customProto.ts`（图片/视频/音频共用），槽位协议标识维持 `custom:<id>`。
- **绑定与对账在 `settingsStore.syncPresetProtocols`**（每次加载/导入配置幂等跑）：①协议名精简（历史括号/「·修正版」标注剥掉，认得的旧名换「中转站+用途」简名）；②同名旧协议收敛到 `preset-<key>` 确定性 id；③只留仍被槽位引用的协议，孤儿清除；④`preset-*` 条目内容强制刷新为当前预设；⑤baseUrl 命中 `hostMatch` 且槽位还走内置协议的服务商自动换绑（已绑任何 `custom:` 协议的不动，如 Grsai 历史协议）。
- **xfetch 默认 90 秒超时**（`services/http.ts`，`opts.timeoutMs` 可调/置 null 关闭）：没有这层兜底时挂起连接（跨境代理不回包）会让生成节点永久「生成中」；超时错误是中文「请求超时」——不含「取消/abort」字样（不会误判用户停止），且计入 `isTransientError` 可重试。已付费结果下载放宽：图片 5 分钟、视频 10 分钟。
- 轮询循环的宽容兜底（状态路径/完成取值/结果字段多重兜底、status_url 替补切换、连续空状态切轮询地址）都在 `runCustomFlow`，别拆。

### 导演台 / ComfyUI 模板 / Skill

- 导演台五页：剧本（三态导入）→ 分镜（预处理中心）→ 生成 → 成片检查 → 3D。核心在 `src/core/director*.ts` + `src/modules/director/`。3D 页（ds3d.css）的 `--d3-*` 令牌已映射全局主题（面板/文字/悬停/accent 都走 var(--token)），3D 视口本身与直悬画布的覆盖层（名牌/取景框/轴向球）保持深色；轴向 XYZ 色与实体色板 PALETTE 属 3D 数据色，不接主题。批量开关（清显存/尾帧接力）走共享组件 `BatchSwitches`，确认卡片走 `AskCard`，别再加第三份。
- **剧本三态导入**（`directorEngine.detectScriptKind`）：完整剧本走 `splitScript`（LLM）；已分段分镜脚本走 `structuredSplit`；成品分段提示词包走 `importPromptSegments` 直录——**通用结构 = 定调前言 + 片段标题 + 片段内容/围栏提示词块**（首选显式围栏 `<<<PROMPT_START>>>…<<<PROMPT_END>>>`（一对即一段，遮罩/计数/切段全链路最优先）；启发式后备：`## H3-XX` 头、`subject_definitions:`、带围栏块的 ## 小节、或「序号-标题-时长」裸标题行（`01-古刹闻客-11秒`，配 `# 第X分段` 中文数字序号头也认）的无围栏包都认；风格/定调类小节不作片段起点）。全文进 `promptOverride` 并标 `locked`，认全角｜与「12 秒」中文单位、剥代码围栏与段尾 ---；裸标题行只认 1-3 位数字前缀防误吞年份。前言主标题作场景名，「风格/定调」小节提取进 `ruleSet.positive.style`，无小节无围栏时逐行筛（故事概述/总分段数/总时长等元信息行不进风格）（H3 成品路径由 `compileSegmentPrompt` 拼在每段提示词前；编译路径由 `compilePrompt` 自己消费，不重复）。`splitScript` 第四参 `skillSystem` 可注入项目绑定 Skill 作拆分补充规范——「拆分能力」就靠它做成 Skill 扩展。规则切段（检测分段）产物的原文存 `segment.scriptText`，用 `analyzeSegmentsWithLLM` 逐段精读提取摘要/时长/对白/镜头（跳过 locked 与已有内容的段）。
- **Skill 精炼**：`refineSegmentPrompts` 用项目绑定的 Skill（如 MiniMax H3 Prompt）作 system + 参考槽顺序逐段产出 H3 成品提示词；Ref2VA 最终正文严格只含官方六段，第一行 `subject_definitions:`，不得先放 Purpose/Characters/Reference image order 私有前言。`<Subject N>` 与 `(S1)` 都是每段局部连续编号，图片槽 `<Picture 1..N>` 来自本次真实上传且最多9张。`promptOverride` 通过 `isOfficialH3Prompt` 时 `compileSegmentPrompt` 原样直发，不再拼项目风格、Skill 或负向词；运行时槽位/降级说明只注入 `detailed_description`，不得破坏六段结构。
- **参考槽三类**（`directorRefs.ts`）：`syncRefSlots` 同步上游图/视/音三类；手动添加的槽位必须 `auto:false`（同步对账只清自动槽，旧数据缺省视为自动）。`resolveSlotMedia` 返回图/视/音有序列表，**槽序即 `<Picture N>/<Video N>/<Audio N>` 编号序**；`refsNoteFromSnapshot` 的编号必须与其严格一致。
- **空间接力包**（`directorQueue.ts`）：`runBatch` 在每段执行前只读取故事顺序中紧邻的上一段，优先采用Take、否则最新成功Take；从结尾前约0.25秒抽稳定桥接帧，Comfy R2V有空余视频槽时再用 `trimVideo` 截末尾2秒。`fillRelaySlots` 把真实素材收录资产库并追加到下一段 `referenceImage/referenceVideo` 槽，写 `relayKind/relaySourceTakeId` 防重复截取；关闭开关时槽位和资产保留但 `directorRefs.effectiveSlots` 不投喂。执行层 `withRelayFrame` 默认保持追加的Picture位，有首帧入口且无人工首帧时提升为 `firstFrame`；`refsNoteFromSnapshot` 按真实槽序注入对应 `<Picture N>/<Video N>` 空间锁定。容量裁剪移除站位图时，`rewriteOmittedSpatialPictureRefs` 必须同时把静态提示词里原来的站位图 `<Picture N>` 改成文字计划，防止它误指向补位后的桥接帧。不得把“所选/缺失”列表中两个非相邻任务直接串接。
- **双语资产册**（`directorAssetCatalog.ts` + H3 工位)：H3 导演台批量菜单“**资产册绑定…**”在剧本已产生片段后选择项目根目录或 `全部素材`，读取 `MOMO_ASSET_CATALOG_V1` 的 `资产提示词.md`；它和“文件夹绑定（备用）”二选一。每项要求媒体路径（Markdown 图片；视频/音频可用普通链接或 `文件:` 元数据，扩展名推断 `media`）+ 中文提示词 + English Prompt，可选 `使用分段` 和 `参考顺序`；`参考顺序` 支持统一数字或 `01=2, 03=4` 分段映射，缺省按场景→人物→道具/装备→站位图降级。媒体按内容指纹只落库一次，重导按 `catalogId` 原位同步；绑定按媒体分通道——图片→`referenceImage`/`layoutGuide`、视频→`referenceVideo`、音频→`referenceAudio`，音频条目「类型」含对白/旁白/音乐/音效/环境时再补一条 `audioTracks` 混音轨（对白轨供字幕「从对白生成」取词）。空间站位图写 `referenceRole:spatialLayout`/`layoutGuide`，运行时 `refsNoteFromSnapshot` 明确只读空间、不复制标注；配方图片槽不足时 `constrainPictureCapacity` 只移除站位图图片，优先保留真实桥接帧和外观参考，并把资产的英文空间锁转成文字注入。
- **3.5 剧本项目隔离与统一视频规格**（P0/P1 已落地；方案全文见 `docs/历史方案/MOMO导演台3.5-*.md`）：
  - **项目切换**：`uiStore.directorProjectId` 是导演台打开的 canonical 项目 id（打开入口都同时写 nodeId+projectId；DirectorStudio 按 id 解析，nodeId 兜底）。顶栏 `ProjectSwitcher` 按 projectId 整体切换——切换前清 `useDirectorCtx`（segId/对比态），在途批量任务 AskCard 确认（结果仍写回原项目）。**不同故事的剧本默认新建独立 DirectorProject**：剧本库导入语义三分（每次询问/总是新项目/总是草稿），新项目路径 `ingestIntoNewProject` 建 id 后自动切换。
  - **P2 项目文件夹绑定**（`studio/projectWorkspace.ts` + `studio/projectAssetRouter.ts`）：顶栏「绑定文件夹」→ 确定性扫描（manifest→完整剧本→双语分段→资产册→分段目录→媒体计数，§3.4 顺序）→ AskCard 预演（**含与已有片段的冲突预演与中英规格冲突，全部写入前展示**）→ 写 `.momo/project.json`（一个目录只绑一个项目，重复绑定被拦；`manifestBlocksBind` 纯函数判定）。**绑定即导入**走 `applyBindImport`（fs 经 `WorkspaceFs` 注入可测）：英文分段真正写进 scenes、中文稿稳定键配对、资产册按 `assetCatalogPath`（**只存相对路径，绝不存 Markdown 内容**）读取导入；幂等靠 `workspace.imported` 内容指纹（**merge 模式没执行分段导入就不记 segEn 指纹**——否则后续 overwrite 会被误判跳过）。解绑（`unbindProjectFolder`→`removeManifestFor`）删 manifest 且保留产物；目录离线时记 `pendingManifestCleanups`，`checkWorkspace` 上线时补清理。绑定后 **Take 生成自动镜像落盘**到 `分段资产库/NN_标题/Takes/`——镜像账本是 `AssetItem.projectMirrors`（projectId→路径，多项目互不覆盖；`projectRelPath` 只是最近一次，兼容旧 UI）；路由表含 take/relay/audio/post/export/image/mv/character/scene/prop（`relDirFor`：分段类必须有真实片段号与标题，segmentId 缺失绝不退化成项目名——take/relay 直接不路由）。未绑定保持 AppData 托管；目录离线只标 `status:"missing"` 不清数据（`checkWorkspace` 在打开、切项目、窗口 focus 时都会跑）。
  - **P3 H3 双语**（`studio/h3BilingualCore.ts` 纯解析+配对+校验 + `h3Bilingual.ts` 生成流程；切段/标题解析已提取到 `segmentParse.ts` 纯模块，directorEngine re-export）：`H3BilingualPrompt`（zh 审阅/en 执行 + syncStatus）与 `SegmentLocks`（结构/中文/执行稿三锁分离）；直录导入经 `h3PatchForSegment` 回填对白/接力/空间锁/h3Prompt（不再只有 promptOverride 一个字符串）；H3 检查器提示词区为**四视图**（中文审阅/英文执行/左右对照/实际请求）——英文执行稿以 `promptOverride` 为唯一真源（编译路径零回归），`promptFinalOverride` 与执行稿锁双写兼容；`schemaVersion` 已升 5（v4ToV5：locked→locks、H3 稿→h3Prompt.en）。英文执行稿是模型请求真相，中文稿绝不发给模型。
  - **统一视频规格**（`studio/videoSpec.ts`，快测 `videoSpec.test.ts` 可 `node --experimental-strip-types` 直跑）：严格只有**分辨率/帧率/时长**三项。`parseVideoSpecFromSegment` 从分段标题（`01-标题-12秒｜1080p｜24fps`）/元数据行/正文确定性识别，保留命中原文与行号；`resolveVideoSpec` 逐项独立取值（用户手改 `videoSpec.user` > 分段识别 > 项目前言 `videoSpecFromPrefix` > 项目默认 > 配方默认），能力处理：区间钳制写 adjustments、**能力为 null（如各协议无 FPS 直出参数）则该项不发送且 applied 缺省、adjustments 明确「未应用」**；step 对齐后必须再钳 max。**远程与 ComfyUI 双通道都只消费 ResolvedVideoSpec**（此前远程从不传 resolution/fps；ComfyUI 帧数 = 本段最终 fps × duration）。Take 快照存 requested/applied/sources/adjustments——**applied 只写真实注入成功的项**：远程靠适配器 `onSpecApplied` 回调（`AdapterSpecReport`，三家官方适配器 + 通用协议 + 自定义协议都有，内部钳制如实上报），ComfyUI 靠 `runComfyTemplate` 返回的 `videoSpecApplyReport`（`applyVideoSpecToWorkflow` 纯函数：哪些项命中了哪些节点/入口，无入口出 warning），合并入口在 `studio/specCapability.ts`（`specCapabilityFor` 组装配方快照+协议能力，`mergeAdapterReport`/`mergeComfySpecReport` 把报告合并进 Take 快照）。分段三项可在 H3 检查器手动设置（PopSelect 逐项「自动」恢复，手改后 source=user；时长手改同步写 `videoSpec.user.durationSec`）。`DirectorProject.videoSpecDefaults` 为项目默认（顶栏 `VideoSpecDefaultsControl`）；`schemaVersion` 已升 4（v3ToV4：主剧本推断 + 旧规格收敛 + 直录段重扫）。预检对每段报告规格调整；适配器三家均显式构造请求体（`req.fps` 不透传未知字段，协议零破坏）。
  - **3.5 收尾补全（P2/P3 全落地）**：`refineSegmentPrompts` 精炼结果解析进 `h3Prompt.en` 并回填对白/接力（只填空不覆盖手填）；四视图中文空态提供「生成中文审阅稿」（chat 对齐，对白逐字不动）；**绑定即导入**（见上 P2 条目）；`pairBilingualDocs`（h3BilingualCore）**按稳定键配对**（段号 H3-01/第01分段/01-裸标题归一；主序随英文文档与 importPromptSegments 切段一致；缺段/重复编号/时长/对白冲突全部报 warning，配对有差异标 conflict 不静默 synced；`segmentKeyOfTitle` 在 `segmentParse.ts` 纯模块）；「生成中文审阅稿」生成后强制 `validateZhAgainstEn` 对白逐字校验——不过关存 `zhDraft` 草稿 + syncStatus=conflict（H3 检查器提供确认/丢弃）；`refineSegmentPrompts` 过滤 `isExecutionLocked`（执行稿锁或 promptFinalOverride——二者都不许 Skill 精炼改写）；资产库「本项目」默认开启（`assetVisibleInProject` 谓词，切项目自动跟随）；schemaVersion 已升 6（v5ToV6：主剧本前言识别 `videoSpecFromPrefix`）。
- **工位拖拽导入**（`studio/dropImport.ts`，挂在 StudioShell `.st-content`，七个工位通用）。**同段多稿有序入槽**：`draftRankOf` 认「首尾帧稿 > 403 稿 > 103 稿」（中文数字也认，纯数字不误伤 14033），散料绑槽按稿别序插入——`<Video 1>` = 首尾帧稿、`<Video 2>` = 403、`<Video 3>` = 103，不随文件系统顺序漂移；**首尾帧语义自动入槽**（`semanticForMediaRel` + 资产册 `slotSemanticFor`）：图片/条目名含「首帧/first frame」→ firstFrame、「尾帧/末帧/last frame」→ lastFrame（单例槽，第二条降级普通参考；「首尾帧」整稿名不占单例语义），模板有具名首尾帧入口时精确映射；剧本库右栏另有「绑定总文件夹…」入口（复用 bindProjectFolderFlow，一键导入中英剧本 + 资产册 + 人物进角色库）；批量菜单「Skill 精炼提示词」显示未精炼计数（`unrefinedSegments`：无 promptOverride/promptFinalOverride/h3Prompt.en 的段，预检同样提示，不静默自动调 LLM）。资源管理器拖文件/文件夹进内容区即导入——含 `资产提示词.md` 的目录整目录走资产册；`.md/.txt/.json` 经 `scriptInspect.ts` 深解析后存入剧本库（自动命名=前言主标题>文件名，提取段数/每段时长/衔接模式/引擎线索/提示词围栏/参考图提及/`<d>`对白，显示在剧本库右栏「内容解析」表）；**在剧本库工位拖入时自动处理**——成品提示词包/分段脚本且项目为空则直接送入拆分（风格锚定+targetDurationSec），完整剧本或项目已有片段则出预演卡/引导确认，绝无不确认的覆盖；图片/视频/音频散料入资产库，文件名或所在子目录带分段号（`01-`、`第03段`、`H3-02`、`分段资产库/01_标题/…`）自动绑到该分段参考槽，音频按名称含对白/旁白/音乐/音效/环境补混音轨。`entriesFromDataTransfer` 用 `webkitGetAsEntry` 递归展开目录（readEntries 每批约 100 条须循环读尽）；带 `momo/*` 自定义类型的内部拖拽（画布节点、参考槽 chip）不触发。
- **ComfyUI 模板两种格式**：API 格式直接导入；前端格式（nodes/links/definitions）走 `src/modules/comfy/frontendConvert.ts` 转换——需 ComfyUI 在线（/object_info 提供 widget 名序），支持一层子图展开（FL2VA 的「Image to Video (MiniMax H3)」子图节点，接口槽 = 虚拟节点 -10 / 输出 = -20）。
- **Comfy 工作流无感同步**（规格 v1.0 M1+M2+M3，方案全文见 `G:\ciomfyui AI\ComfyUI-aki-v3\MOMO ComfyUI 工作流无感同步插件 开发规格 v1.0.md`；代码 `src/core/comfySync/`（engine/classify/identity/writeBack/workflowDiff/widgetLayout）+ `src/core/stores/comfySyncStore.ts` + `src/modules/comfySync/SyncCenter.tsx` + Rust `src-tauri/src/comfy_sync.rs` + `comfy_bridge.rs`）：一次配置来源后 ComfyUI 里新建/保存/改名工作流自动同步进 MOMO。**完整 UI Workflow 是主数据**（存 `<AppData>/comfy-sync/workflows|revisions/`，Rust 命令读写，前端 store 只存索引到 comfy-sync.json），API Prompt 由 `convertFrontendWorkflow` 派生进 `ComfyTemplate`（带 `workflowId` 关联，画布/导演台零改动）；默认 `comfy_master` 只读不写回。链路：notify watcher（Rust，事件 `comfy-sync-fs-event`，100ms 聚合）→ 前端 750ms 防抖 → `scanSource` 对账（stat 变化才读正文算 SHA-256；**改名/移动**靠 graphId > 语义哈希 > 结构指纹一对一配对，歧义不猜）→ `syncOne`（200ms×2 稳定性检测、坏 JSON 按 300/600/1200ms 重试后标 `invalid` **绝不覆盖旧版本**）→ 版本快照（保留策略：最近 20 + 7 天内 + pin，`computeRevisionKeep`）→ 模板联动（`mergeSyncedTemplate`：**参数默认值跟随源文件**（用户没改过时），改过的保留为待写回补丁；失效定义剔除；**画布实例 `ComfyData.params` 覆盖值完全不经手**，孤儿覆盖键在画布参数面板灰显可清；default 分支 nodeIds/outputNodeIds 跟随新工作流，自定义分支只剔除失效 id）。首扫只列候选（`untracked`）由用户勾选，此后新增按来源 `autoTrackNewWorkflows`；来源离线走指数退避复扫（5→60s）绝不判删除，恢复在线补建 watcher；`derive_failed`（ComfyUI 离线派生不了）在上线后 `rederivePending` 自动补；**依赖检查**（FR-016：缺自定义节点/疑似缺模型只进 warnings 不阻塞）。
  - **M2 双向写回**（`writeBack.ts` + engine `writeBackWorkflow`，规格 FR-010/§11.3）：仅 `bidirectional`（同步中心工作流行 PopSelect 开启，确认后 `enableBidirectional` 同时授权来源 `allowWriteBack`）或 `momo_master` 允许。**MOMO 只写参数值**（模板暴露参数的默认值改动，经 `patchesFromValues` 与 `baseParamValues` 基线 diff 出补丁），图结构永远以 ComfyUI 源为权威（不从 API Prompt 反向生成）。补丁按 `widgetLayoutOf` 位序写回源文件 `widgets_values`（**位序规则已提取 `widgetLayout.ts` 纯模块**，frontendConvert re-export，读回/写回/转换三处同源；「连接槽带 widget」的补偿位按出现序在布局末尾）。流程：读源 → 源哈希==基线 → 最小补丁直写；源变了先 `detectPatchConflicts` 字段级三方检测（源同字段也改且值不同 → 存 `ComfySyncConflict` 冲突记录等用户选，**绝不静默覆盖**；冲突正文不落索引：基线取 revision 快照、源文本解决时现读）→ 首次写回 `injectStableNodeIds` 注入 `properties.momoSyncNodeId`（保留原属性）→ Rust `comfy_sync_write_source` 同目录临时文件原子替换（canonicalize 校验目标在授权根内，`.momo-tmp` 扩展不被扫描认领）+ 写后读回真实哈希 → **写入令牌**（路径+内容哈希，TTL 5 分钟）在 `syncOne` 入口匹配消费，自己的写不当外部修改 → MOMO 侧账本对齐（revision origin=momo 留档、基线刷新）。冲突 UI 在同步中心：使用 ComfyUI 版（重新同步源）/ 使用 MOMO 值（force 写回）/ 另存新文件 / 稍后处理；模板管理保存双向模板即 `maybeWriteBackTemplate`（`saveDraft` 同时修了「保存丢 workflowId 关联」的旧 bug）。**差异查看**（FR-014 `workflowDiff.ts`）：工作流行「MOMO ↔ 源文件」、版本行「该版本 ↔ 当前」，节点/参数/连线/位置/分组/扩展字段分类列出。
  - **M3 同步桥**（Rust `comfy_bridge.rs` + engine 桥函数，规格 §4.3）：同步中心顶栏「装同步桥」→ 选 ComfyUI 根目录/custom_nodes → Rust 生成 `custom_nodes/momo_sync_bridge/`（`__init__.py` 空节点 + `js/momo_bridge.js`，**候选端口 39871-39875 与持久 token（AppData/comfy-bridge.json）在安装时嵌进 JS**——MOMO 重启换端口时扩展逐个探通自愈）→ 重启 ComfyUI 生效。扩展 wrap `window.fetch` 捕获 userdata/workflows 的 POST（Ctrl+S 落盘）→ `POST /notify?token` 通知 MOMO（环回 HTTP，token 恒定时间比较，全路由带 CORS 头，body 不读）→ engine 收 `comfy-bridge-save` 事件按 relPath 匹配工作流**跳过防抖立即对账**（网络盘不再等 60s 复扫，NFR-002 <3s）；「在 ComfyUI 中打开」= `comfy_bridge_set_pending_open` 放一次性队列 + 打开 ComfyUI 页面，扩展每 2s 轮询 `GET /pending-open` 取走后 `app.loadGraphData` 直达（桥是否已装：`GET {host}/extensions` 含 momo_bridge）。桥随 startEngine 启动、lib.rs Exit 清理。**收尾项**：来源离线时正常态工作流标 `source_offline`（恢复在线且内容未变自动收敛回 synced）；`source_deleted`/`detached` 行提供「重新关联」（选来源目录内新文件，路径校验后原地更新立即同步）与「保留本地副本」；来源设置补齐默认模式/忽略规则（每行一条 glob）/允许写回；列表有模式过滤、上次同步时间（title 含文件修改时间）、批量暂停（勾选集同时服务「同步所选」与「批量暂停」，前者只取 untracked）；关联模板丢失时行内出现「关联现有模板」子面板（`bindWorkflowToTemplate`，§16.2 迁移入口）；模板仍在的工作流行有「配置模板」铅笔按钮——收起同步中心并 `setTemplateMgr(true, templateId)` 直达模板编辑器（同步中心↔模板管理双向可达：模板管理列表的链接按钮反向打开同步中心）。
  - 入口：标题栏工作流图标（状态点灰/绿/蓝/黄/红）+ 设置页 ComfyUI 卡片（`settings.comfy.syncV2Enabled` 功能开关，默认开，关掉完全回退旧路径）；同步派生的模板在模板管理显示「同步」角标、隐藏旧往返编辑按钮（避免与源文件双轨冲突，未同步模板保留旧往返）。纯逻辑快测 `comfySync.test.ts` 可 `node --experimental-strip-types` 直跑（74 项）。
- **导演台→ComfyUI 必须显式传 `upstreamTexts`**（`directorQueue` 的 comfy 分支），否则编译好的提示词不进工作流。首尾帧模板用 `withOptionalFrameDrop` 按素材缺失临时忽略首/尾帧 LoadImage（降级 T2V/I2V，防占位图 1.png 执行报错，判定只看节点标题的首/尾帧字样）；`buildSlotMap` 把首/尾帧语义精确映射到模板图片入口。
- **runComfyTemplate 素材通道**：`upstreamImages / upstreamVideos / upstreamAudios` 按节点 id 升序喂 LoadImage / LoadVideo / LoadAudio 类节点（REF2VA 的 4 图 3 视 3 音按编号天然一一对应）。各媒体入口严格只保留本次真实素材数量：例如只有一条末尾短视频时只保留 Video 1，模板默认 Video 2/3 及其 `GetVideoComponents` 拆分链必须由 `pruneNodesWithServants` 一并旁路，绝不能继续使用模板内的完整视频或占位视频。模板暴露的图片参数只占用它自己那个入口；剩余上游图继续按序投喂未占用的 LoadImage，仍不够且有其它空缺 IMAGE 必填输入时自动注入 `momo_in_N` 节点——「只暴露 1 个框、拖 3 张图」时另 2 张会自动落到其余图片入口。
- **显存清理**（`freeComfyMemory`，ComfyUI `/free`）：导演台按项目开关 `freeMemBetween` 在每段生成/后处理结束后自动清理（`runBatch` / `runBatchPostProcess`）；画布 ComfyUI 节点按 `data.freeAfter` 在运行 finally 里清理；设置页有手动「立即清理显存」。清理会卸载模型，下次运行重新加载——默认不开，用户权衡。
- **导演台「停止」按钮**（`stopBatchHard`，生成页/分镜页批量进度条）：立即中断在途生成（模块级 `runAbort` 信号穿进 `runComfyTemplate` 的 `opts.signal`，轮询 sleep 立即 reject）+ 强停 ComfyUI（`interruptComfy` = `/interrupt` + `/queue` clear）+ `/free` 清显存内存；被掐断的 Take 标 `cancelled`（不进报错中心、不计失败）。与「取消批量」（`cancelBatch`，跑完当前段才停）是两个语义，别合并。远程计费任务已提交部分无法撤销，按钮 title 已注明。
- **分镜卡提示词一律弹窗**：H3 段走片段头 H3 弹窗；普通段走「分段提示词」按钮弹窗（查看编译结果 / 编辑 `promptOverride`），卡片上不放展开块与单行覆盖输入框。「最终提示词」弹窗（眼睛按钮）可编辑，保存写 `segment.promptFinalOverride`——`compileSegmentPrompt` 见到它即整段直发（跳过风格/Skill/负向自动拼接；参考素材编号说明仍由执行层前置），分镜卡以「最终稿」角标提示。
- **批量生成进度**：`runBatch` 的 onProgress 第 4 参 `detail{msg,pct}` 承载细粒度进度（executeXxxTake 的 onSub → `runComfyTemplate.onProgress`，ComfyUI WebSocket 按节点/步数换算百分比；远程任务无百分比）。生成页 `.dsg-batch-live` 双条：总进度 + 当前片段条（无百分比时流动动画）。注意 ComfyUI 0.33 起带源检查，应用内浏览器 WebSocket 握手会 403（服务端日志 non matching host and origin），WS 进度拿不到时 /queue 轮询文案兜底。
- **分辨率兜底（comfy.ts 1c-2）**：模板没暴露百万像素/宽高/比例参数时按节点输入名直写——`megapixels`/`width`/`height` 数字输入命中即写；`aspect_ratio` 下拉按 object_info 选项表前缀匹配（16:9 → 16:9 (Widescreen)），匹配不到保持模板原值，防下拉写非法值被 ComfyUI 整单拒绝。
- **死配方自动清理（RecipeManager.tsx `pruneDeadRecipes`）**：模板被删除 → 引用它的配方直接删掉，连带清项目默认配方与片段上的 recipeId 引用；RecipeSelect 挂载/模板变化、配方管理打开时都会执行（幂等，有死配方才写回），不再保留「模板已删除」红标残骸。
- **分镜卡提示词入口唯一**：片段头的「分段提示词」按钮 = 原「最终提示词」弹窗（可编辑、保存 `promptFinalOverride`）；卡片下部不再放提示词按钮/输入框，眼睛按钮已移除。H3 段另有结构化弹窗按钮。
- **参考槽悬停预览（SegmentRefEditor）**：素材格悬停 220ms 弹预览浮层（Portal 到 body，fixed 定位随鼠标）——图放大、视频 blob URL 自动播放（muted+loop+controls）、音频悬停即播；鼠标可移进浮层交互（140ms 接力保活）；视频/音频 blob URL 按资产 id 缓存。
- **连续性跳跃检查豁免**：`checkContinuity` 的 jump 项对「双方 locked 的成品直录对」跳过——直录段的连续性写在提示词正文里，没有结构化 continuityIn/Out 是常态，报「剧情跳跃」全是噪音。
- **成片检查页双栏（dse-cols）**：主列（缺片/放大/时间线/音频/交付）+ 连续性右轨（`.dse-continuity` sticky 吸顶、高度按内容锁定、超高内部滚动）；<1280px 退化为单列。
- **成片检查流程与层级**：主列顺序 ①缺片检查 → ②故事顺序·预演 → ③高清放大（PopLayer 参数浮层，覆盖值存 `project.upscaleParams[模板id]`，`runBatchUpscale` 第 4 参合并模板默认值）→ 音频 → ④交付导出；连续性在右轨。**导演台是 z-index 450 的全屏层**——所有 Portal 到 body 的浮层（参考槽悬停预览、资产库 .assetlib-mask 460、其预览 .a-preview 465）必须 z-index > 450，否则被整层盖住「看不见/没反应」。
- **宫格切分 / 分镜组（独立宫格节点已删除）**：宫格能力全在图片/生成节点的编辑会话里——「编辑 → 宫格切分」= mediaEdit `gridsplit` 模式（EditSurface `GridSplitOverlay` 图上拖线 + 点格勾选记点击序；`GridSplitBar` 会话条：预设/自定义悬停选格器/重置均分/全部拆出/创建分镜组）。切割线是归一化 `gridXs/gridYs`（不含 0/1），切格统一走 `nodeEdit.splitGridCells`。「创建分镜组」`createStoryboardGroup` 把所有格**中心裁到切分形状的等分比例**（统一尺寸的前提）后产出 layerGroup+`frameless` 的组（relayoutGroup 跳过 layerGroup），落位是严格网格；切片为 `storyTile` 无小标题图片节点（NodeShell `hideHead`），带溯源输入口（`NODE_INPUTS.image` 保持空，无传入徽标/不被贴近连线），`sanitizeEdges` 对 storyTile 入边豁免「无输入口丢弃」。分镜组数据（`storyOrder/storyCols/showOrder`）在 GroupData，组头工具条：每行格数重排/`stitchStoryboardGroup` 拼接 2K（stitchCanvas.stitchGrid）/序号角标（画在切片上，GroupNode 画会被成员盖住）/转普通组/解组。紧凑排布必须用 `core/imageInfo.mediaNodeWidth`（与节点实际渲染宽度同源），NodeShell 只 re-export。
- **AI 模板（`aiPresets.ts`，LibTV「九宫格 ▾」式）**：分类大面板（分镜叙事/质感调节/空间与机位/设定图），分 `grid`（复用 GRID_PRESETS，写 gridPresetId/gridAspect）与 `single`（自带提示词模板）两类；选中走 `nodeEdit.spawnAiPresetNode` **只铺下游 imageGen 节点不自动跑**（参考图靠 spawnEdit 连线自动带入，场景描述/画幅/画质用户在节点上调）——别再往菜单里塞画幅选择或自动 runFlow。
- **版本卡**：采用是开关（已采用显示「取消采用」清 approvedTakeId）；操作行 flex-wrap 防删除钮被 168px 卡宽顶出；参考素材格不再放前移/后移按钮（与拖拽重排重复）。
- **种子随机化（comfy.ts）**：`runComfyTemplate` 里 seed 类暴露参数留空即每轮随机；未暴露成参数的 `noise_seed`/`seed` 数字输入也每轮随机（进度消息可见 `随机种子 N → #节点`）。模板 JSON 里存的是导出那一刻的具体数字，不随机会每轮朝同方向出图；要可复现就把种子暴露成参数并填固定数字。
- **ComfyUI 节点位置保留（双向）**：`ComfyWfNode` 有可选 `pos`/`size`（前端格式导入时由 `convertFrontendWorkflow` 写入；API 格式无坐标，由 `applyComfyLayout` 用 `layoutForComfy`（wfGraph.ts，真实节点尺寸估算的拓扑布局，非示意图的 236×78 密网格）补一份存上）。推送回 ComfyUI 时 `convertApiToFrontend(wf, info, { spacing:"comfy", savedPos:true })` 优先用存储坐标；`mergeWorkflowText` 合并回来时把 ComfyUI 里编辑后的 pos/size 回写模板——位置始终跟随最后一次编辑。
- **widgets_values 位序唯一来源是 `widgetLayoutOf`（frontendConvert.ts）**：按 object_info 定义序排出 widgets_values 的取值位序，forceInput 的 widget 不占位、control_after_generate 注入位补 "fixed"——前端→API 与 API→前端两个方向都用它，别再各写一份 indexOf 直取（会错位）。
- **combo 参数类型矫正（comfy.ts `enrichParamsWithCombo`）**：object_info 定义是选项数组的参数一律 `kind:"text"` 带 options——数字枚举的 combo 会被值类型误判成 number 丢掉下拉。画布 ParamField 与模板编辑器 WidgetValue 的下拉都用 PopSelect。
- **ComfyUI 往返编辑（templateIO.ts，零配置自动）**：模板管理的「⬆」= `startComfyRoundTrip`：优先走 ComfyUI userdata HTTP 接口把模板写进它的工作流库——注意必须先经 convertApiToFrontend（frontendConvert.ts，需在线 object_info：widget 按定义序回填、control_after_generate 位补 "fixed"、COMFY_DYNAMICCOMBO_V3 算 widget、AUTOGROW 带点键（ref_images.ref_image_N / values.a）作动态连接槽且槽类型用定义 template 里登记的子类型（如 FLOAT,INT,BOOLEAN——用错类型 ComfyUI 装载时会丢连线）、连线遍历节点全部输入而非仅定义槽）转成前端格式，工作流库面板只认 nodes/links，API 格式点开是空白画布（`POST {host}/userdata/workflows%2F{MOMO_名}.json?overwrite=true`——**相对路径必须整体 encodeURIComponent，斜杠成 %2F 才能命中 aiohttp 路由**，字面斜杠会 404/405）→ `openExternal` 打开 ComfyUI → 模块级 `tripSessions` 每 2s GET 同一接口轮询，ComfyUI 里 Ctrl+S（前端格式）后 `mergeWorkflowText`（`frontendConvert` 转换，需在线）自动合并回模板并 toast（保留 id/名称/分支，失效暴露参数剔除）。该前端无 ?workflow= URL 参数（已核实 1.48.7 全部 chunk），打开后需用户在左侧列表点开 MOMO_*.json。没配服务地址才退回本地文件 + `ensureWorkflowDir`（选一次目录并记住）。↻ 为手动同步兜底（HTTP 优先）。
- **Skill 导入**（`skillImport.ts`）：SKILL.md 单文件 / Claude 风格 zip（找包内 SKILL.md，忽略 agents/ 与脚本）/ .momoskill 包；导入后在详情视图勾选适用位置（contexts，自定义小方框 `.skill-ctx`），`director.project` 上下文的 Skill 才会出现在导演台「项目级 Skill」绑定卡。详情视图可直接编辑名称/描述/指令；管理器窗口支持把文件拖入即导入。

## 关键约定

- **报错**：service 层抛带中文信息的 `Error`；runner 捕获后走 `pushError(source, msg)`（uiStore）→ 报错中心（标题栏铃铛）+ 可点击 toast。不要裸 `toast(..., "err")` 报运行类错误。
- **zustand v5 selector 禁止返回新引用**（曾致同步中心打开即白屏）：`useXxx((s) => s.items.filter(...))` / `.map(...)` / 对象字面量 `({ a: s.a })` 每次求值都是新引用 → `useSyncExternalStore` 快照不稳定 → Maximum update depth 无限重渲染 → 整树卸载白屏（tsc/build 均查不出，只有运行时炸）。正确写法：订阅原数组/原字段，组件里 `useMemo` 派生；多字段聚合用 `useShallow`。安全形态：`.filter().length`（number）、`.find()`（元素引用）、原始值比较。
- **节点内大图必须用 `<Thumb>`**（`src/ui/Thumb.tsx`）而非 `<img>`：图片全程是 dataURL，原图直塞 img 会让画布拖动掉帧；原图仅用于灯箱预览/保存/传模型。
- **参数浮层与底部栏样式必须隔离**：`NodeParamsPop` Portal 到 `document.body`，只能使用 `.gd-param-pop/.gp-scope` 作为参数内容作用域，禁止给浮层附加 `.gen-panel`（该类含底部绝对定位，会导致浮层二次偏移、留白和裁切）。浮层宽度应由内容类控制，并保留 `max-width: calc(100vw - …)` 的视口兜底。
- 节点拖动统一由 `core/nodeDrag.ts` + SmartCanvas 捕获阶段判断：真实控件标记 `momo-node-control`，React Flow 的 `noDragClassName` 与之对应；不要再用整块 `nodrag` 容器禁掉内容区拖动。自绘可交互区域添加 `data-node-interactive`，原生按钮/输入框/编辑画面与端口自动识别。
- 持久化走 `persist.ts` 的 `loadJSON/saveJSON`：Tauri 下是 tauri-plugin-store（AppData JSON），纯浏览器预览退回 localStorage。`isTauri` 判定环境——所有功能需兼容浏览器预览模式（降级即可，不能白屏）。
- 网络请求用 `services/http.ts` 的 `xfetch`（Tauri plugin-http 绕 CORS，浏览器退回 fetch）。
- 中转站返回格式五花八门：imageGen 的 `normalizeResults` 做了大量兼容解析，改动时保持宽容。
- **资产多结果必须成组收录**：同一次生成返回 2 张及以上时，为 `AssetItem` 写同一个 `groupId`，并用稳定的 `groupSlot` 标识组内位置；电商长图的切片与最终长图共用一组，最终图设 `groupCover`，单片重生沿用原 `groupSlot` 以替换旧资产。资产库列表只渲染一张叠卡，点击后在灰色聚焦层临时展开组成员。
- 画布载入时 `sanitizeNodes(nodes)` 会把上次退出时 `running` 的节点标成中断错误（`INTERRUPTED_MSG`），不能静默重置；**切换画布**走 `sanitizeNodes(nodes, false)`——本会话仍在跑的任务不能标中断，`updateData` 会把结果写回它所属的那张画布。
- `persist()` 的落盘带**序号守卫**（`saveSeq`）：externalize 是异步深走，慢的旧快照不能覆盖新快照。
- 拖动吸附：`onNodesChange` 里算出的偏移要缓存到 `lastSnap`，松手那次 `dragging:false` 的 position 变更必须补上同样的偏移，否则节点弹回未吸附坐标。
- 撤销/重做快照、贴近自动连线、防环（`wouldCycle`）都在 boardStore，改节点/边操作时留意是否需要入历史。
- 新图标手绘 SVG 加进 `src/ui/icons.tsx`，不引第三方图标库。
- 光晕/描边等颜色一律用 `color-mix(in srgb, var(--accent) N%, transparent)`，不要硬编码 `rgba(91,140,255,…)`——黑主题的强调色是暖橙，硬编码会出现橙边配蓝光。
- 新增快捷键：`types.ts` 的 `HotkeyAction` + `HOTKEY_LABEL` + `DEFAULT_HOTKEYS` 三处同步，`normalize()` 的 `{ ...DEFAULT_HOTKEYS, ...(v.hotkeys ?? {}) }` 会自动给老用户补默认值；再在 SmartCanvas 的 keydown 分支里接线，并加进 `src/modules/settings/tabs/HotkeysTab.tsx` 的 `HOTKEY_GROUPS`。
- **UI 精致度规范**（新功能一律照此，不再返工）：
  - 下拉一律用 `src/ui/PopSelect.tsx`，**禁止新增原生 `<select>`**；参数浮层/节点编辑浮层（`.gp-scope`/`.ne-pop`）内的 PopSelect 自动命中 30px 小号样式，不要再叠内联宽高。需要小号输入框用 `className="input sm"`（base.css 已定义，30px）。
  - **下拉选项一律「图标 + 文字」**：options 每项必须带 `icon`（手绘 SVG，从 `src/ui/icons.tsx` 选，缺了就新增），触发器同时传 `triggerIcon` 让当前项图标常显。导演台已统一（配方下拉走 `RecipeSelect`、批量范围、接入点等），后续新增任何下拉沿用此规则。
  - 参数浮层内的布局类（`.gp-wh`/`.gp-opts`/`.gp-check`/`.gp-dur`/`.gp-foot`/`.gp-seed` 等）选择器必须写 `:is(.gen-panel, .gp-scope)` 前缀——只写 `.gen-panel` 会在 Portal 到 body 的浮层里失效，控件塌成全宽傻大粗。
  - 提示/说明类文字一律灰色小字：`.gp-hint`（分区标题后缀）与 `.gp-foot`（浮层底注）均为 11.5px `var(--text-3)`；导演台用 `.ds-hint`、设置页统一用 `.set-hint`（协议页内部旧类为 `.proto-hint`，同规格）；不要给提示文字用正文大字重，也不要再新增裸 `.hint`（无全局样式，会以正文大小显示）。
  - 节点运行结果的关键指标用**角标**承载（如超清放大的分辨率角标、保真分角标），节点底部**不再放报告长文**；无角标可用的节点（如智能矢量）底部摘要（`.enh-report`）只放一行关键指标（10 余字符以内），完整诊断信息写入 `reportDetail` 字段，以悬停 title 展示。
  - 节点空态提示文字用 `.gen-empty`（限宽 220px、两行居中、不贴边），文案拆短句，别写一长串。
  - **设置页统一骨架**（`src/modules/settings/settings.css`）：每个 tab 套 `.set-page > .set-page-h(.set-page-t+.set-page-d) + 若干 .set-card(.set-card-h)`；说明文字一律 `.set-hint`（含 .warn/.ok/.danger），长段说明收进卡片标题右侧的 `SecHelp`（`settings/shared.tsx`）；指标大数字用 `.set-stats > .set-stat > b+span`，状态徽标用 `.set-badge`（.dim/.ok/.warn）。设置页内不再出现裸 `.hint`/`.sec-desc`。

## 图片处理（本项目专用）

我（GLM-5.2）本身没有视觉模块，看不到用户发的图片。处理含图需求时遵循：

- 用户发图后，先调图片分析 MCP 工具（`mcp__zai-mcp-server__analyze_image` 或 `mcp__4_5v_mcp__analyze_image`）拿一段文字描述，作为大致参考——但这是工具的转述，不是原图。
- 两个绕不开的坑：① 工具描述会**失真**（颜色/位置/元素经常不准），不能当 ground truth；② 图片 URL 带**签名时效**（Expires），过一阵工具调会 400，要趁早调。
- 涉及**精确视觉位置**（红框框哪、按钮排布、贴边与否等 UI 改动）：基于工具描述 + 代码常识给出"我理解是 XX"，**先和用户核对一句再改**，不闷头改完让用户返工。
- 工具失败或没把握时，直接请用户用文字点一下关键元素，基于代码定位改动。

### 创作助手 / 语音（agentEngine.ts + voiceChat.ts）

- Agent 走「每次回复只输出一个 JSON 动作」的纯文本协议（search / ask / image / video / **tool** / reply），不依赖 function calling；模型偶尔按 function-calling 风格输出 `{"name":"能力id","arguments":{…}}`，`agentLoop` 会兜底识别为 tool 动作（name 必须能对上能力目录）。
- **能力层（`src/core/capability/`，统一执行信封）**：画布 runner、导演台队列、创作助手三条执行路径的统一闸门——校验 → 确认策略（read=直接执行 / write=提案送审 / spend=内联确认+预算）→ 预算 → 幂等（idemKey 内存账本，重放直接复用结果；扣费类**不设** idemKey——重跑是合法诉求，防重由确认闸+预算+批量重入锁承担）→ 执行 → 完成验证。Agent 的 **tool 动作**接 `agentToolCatalog()`（只读 + 提案型写入 + **显式声明 `agentSpendAllowed` 的扣费类**——`director.run_batch` / `comfy.run_template`，信封强制 inline 确认：先回 confirm 计划，助手确认卡问用户，带 `confirmed` 重进才执行；确认后再要确认=信封异常直接断）。内置能力在 `builtin.ts`：只读四件（`director.project_summary` / `director.segment_status` / `canvas.node_list` / `comfy.template_list`）+ 提案 `director.propose_prompt`（→ `useAgentProposals` 审核池，应用走 agentGateway 受控应用器，AI 永不直写）+ 扣费两件（`director.run_batch`：missing/selected/failed，确认卡带实时预估；`comfy.run_template`：本地免费，画布建节点走 runFlow）。**新能力只改 builtin.ts 注册（泛型入口从 validate 推断参数类型），协议与引擎零改动**。
  - ⚠️ **模块环教训（曾致启动白屏）**：`capability/index.ts` 必须保持无环（只依赖 types/budget），**绝不能 import builtin**——静态导入被提升到本模块求值之前执行，builtin 顶层 `registerCapability` 会撞上 `const registry` 的 TDZ（ReferenceError 白屏，tsc/build 均查不出来，只有运行时炸）。注册副作用放在消费方 `agentEngine` 的 `import "./capability/builtin"`；builtin 里需要画布落点时用本地 `agentCanvasPos` 内联，不 import agentEngine。
- **MCP 适配器（`capability/mcp.ts` + `services/mcpClient.ts`/`mcpFormat.ts`）**：设置「MCP 工具」页管理 Streamable HTTP 服务器（`settings.mcp.servers`，stdio 不支持——需 Rust 进程管道；鉴权头单行 `Header: 值`）。连接成功后工具整批注册为 `mcp__<服务器>__<工具>`（source:"mcp"、risk:"read"——用户主动配置的外部服务器，动不了 MOMO 数据、不触发扣费），**每次同步先清后建**不留残骸；App 启动 `initMcpSync()` + settings 订阅指纹防抖（800ms）重连。会话要点：initialize 握手 → notifications/initialized → tools/list；响应 JSON 或 SSE（`parseSseData`/`pickRpcById` 按 id 匹配）；`Mcp-Session-Id` 头续会话；纯逻辑快测 `mcpClient.test.ts` 可 `node --experimental-strip-types` 直跑（13 项）。
- **统一预算闸**：`budgetGate` 从 runner.ts 抽到 `capability/budget.ts`——画布/助手/导演台同一道门；`perRunCap`（单次上限）在此生效（此前只有定义无消费点）。**聚合预检传 `{ skipPerRunCap: true }`**（perRunCap 语义是「单次生成」，拿整批总和去比会误杀合法批次）：`runBatch` 批首只查日预算+确认阈值，**单次上限与日预算逐段在循环里查**（超标段标失败给原因、不拦整批，中途日预算被吃满也在此拦）。助手 image/video 执行前过闸、确认后二次过闸、成功/失败 `useUsage.record`；**导演台远程 Take 同样记账**（executeVideoTake/executeImageTake 成功按 videoSec/images 记、失败记 fails；本地 ComfyUI 配方不计）。
- **Skill 分型分析（`skillAnalyzer.ts`）**：Skill 详情「AI 分析分型」按钮——chatOnce 读指令正文判 rule/workflow + 提炼 triggers，**预览后手动应用**（不静默改）。
- **画幅必须自己兜底**：模型经常漏填/乱填 `aspect`/`resolution`，`agentLoop` 的解析顺序是「本轮已确认规格 > 动作字段 > 提示词措辞 > 用户对话原话」，每一级先经 `normAspect`/`normResolution` 归一化（"竖屏"/"1920×1080"/"1080p" 这类写法折算成 "9:16"/"2K"，认不出就丢弃走下一级），全都没有就强制 ask 一轮再生成。
- **生成确认闸（防自动扣费）**：image / video 动作执行前必须过一次用户确认（`confirmedSig` 记录已确认的方案签名：提示词+画幅+张数/时长，方案变了就重新问；「再改改」类回答会清掉已确认规格并回炉方案）。生成成功交付后确认闸复位，新需求重新确认。系统提示词已告知模型收到「用户已确认」反馈时原样重发动作。
- 聊天模式的上下文：最近 10 条原样带，更早的每积 8 条压缩成「前情摘要」；压缩带 `epoch` 守卫，清空对话会作废在途的旧摘要。
- 语音通话是**轮流对讲**（VAD 断句 + 请求/响应 + TTS），不是实时双工；需要 `asr` 角色模型，`audio` 角色可选（没配就只做语音输入不朗读）。
- **Skill 分型（skillTypes）**：`MomoSkill.kind: "rule" | "workflow"`（缺省 rule=纯规范文本；workflow=带分步计划的扩展型，现阶段仅登记元数据）+ `triggers`（**只作 Agent 路由提示，绝不放行扣费/写入**——放行只认 purpose/scope + 信封闸门的确定性链）。`SKILL_CONTEXTS` **已冻结**（12 成员封顶）：context 轴混了媒介/对象/工位/入口四种维度，新工位入口聚合改由 purpose/scope（skillRoute）+ 能力层承担。**精炼链空过滤 fail-loud**：`refineSegmentPrompts` 里职能路由把绑定全过滤时直接报错指路，不再回退全量（防拆分规范污染提示词，§2.2 回归）。

## 其他

- 提交署名只使用实际维护者；不添加 Claude 或其他 AI 的共同作者署名。保留已有 Git 历史，不为清理署名改写历史。
- 包管理器是 **pnpm**。数据/密钥存本机 AppData（`site.jinpengi.momo`），API Key 明文，不要提交任何真实 Key。
- 产品路线图（未完成事项）维护在 README.md「路线图」一节。


## 2026-09-25 节点交互补充规范

- 主图/主视频单击只选中节点、显示参数；预览统一由 `NodeShell` 顶部工具栏的「预览」按钮进入。画布主视频 `VideoThumb` 设置 `previewOnClick={false}`；结果缩略图保持切换结果的语义。ComfyUI 顶栏运行按钮走 `runFlow`。
- 生图提示词栏可宽铺；本地放大/矢量工具条必须按自身内容居中。ComfyUI 面板按参数数量与列数决定宽度，提供自动/2–6 列，窄视口降低列数；长文本跨列，所有标题在控件上方。不要统一把窄工具条套进固定宽外壳。
- 普通数值输入统一用 `src/ui/NumberInput.tsx`，已有 `NumInput` 可继续使用。允许编辑空串，首次聚焦全选，失焦空值恢复上次有效值；禁止直接把空串 `Number("")` 保存成 0。
- ComfyUI 模板下拉只列独立定制模板（无 workflowId）；已有源目录节点仍可运行，齿轮可导入独立副本。重复选择当前模板不得清空参数。
- 尺寸计算器约定 1K=长边1024像素、1MP=100万像素，显示对齐后的实际宽高/总像素/比例。只自动配对同一节点暴露的宽高，多个目标须选择，应用只写当前实例和分支参数，不修改模板与源文件。
- 同步列表更多菜单使用 Portal 浮层，不能用行内展开内容撑高列表。前端专用节点的识别统一放 `comfyFrontendKinds.ts`；rgthree 分组 Bypasser/Muter 不查后端依赖、不提交后端，不能扩大成忽略全部 rgthree 插件。


## 2026-09-26 媒体预览、生成控件与鼠标规范

- 图片、视频及派生媒体统一由 `NodeShell` 工具条常驻“预览”进入，位置在操作分隔线后、“忽略此节点”前，编辑状态也保留。媒体解析只走 `core/nodePreview.ts`，禁止把文本节点 result 当图片。新媒体节点必须同步登记和回归。画布主图点击用于选中，鼠标用箭头；只有实际支持点击缩放的位置才用放大镜。
- 图片尺寸诊断复用 `ImageResultNotice`：透明背景、无边框/阴影，`--font-ui`、`--fs-sm`、`--text-2`，只展示结果快照，不另做白底卡片；不自动追加请求。表单长标签必须允许收缩并省略，PopSelect 约束真实 `.pop-wrap/.pop-trigger/.pt-label`，禁止让填入位置撑出网格。
- 外观设置 `cursorStyle` 支持 system/ink/fine/paper/volume：像素款已替换成平滑曜石磨砂，另有精致线条、叠纸、琉璃立体；旧 pixel/tech 迁移 ink，sketch/minimal 分别迁移 paper/fine，缺省和未知值回退 system；加载、导入、更新同源应用。白色主题使用深色材质，深色主题保留亮色材质；主题切换必须重应用当前指针，预览与实际指针同源。指针使用本地 32px SVG + CSS 变量，保持原生交互语义和系统回退，只在 MOMO 窗口生效。禁止系统鼠标设置、全局输入钩子、跟随覆盖层和指针锁；绘画 `none` 与原生 `auto` 不替换。
- 草稿/标准/精修只显示实际适配器会发送的参数，说明控制质量还是像素；不得承诺数量、费用或模型必然达到输出效果。当前 Codex 接入不发送 quality，隐藏无效质量档位；当前图片执行每次单路单张，UI 同步显示“单路 · 1 张”，不包装成模型的普遍限制。
- 九宫格保留普通生成节点，流程为生成整图 → 放大预览检查 → 切分；切分依据已生成的 gridPresetId，不得拿未执行的新选项解释旧结果。提示词工具支持英文/简体中文双向翻译，保留原意、参数与占位符。
- 验收与能力边界见 `docs/媒体预览与外观控件修复-2026-09-26.md`。本轮不改元素拆分、重组、PSD 核心。


### 鼠标轮廓补充约束

四套风格必须有独立外形，统一语义映射不得退化为共用形状换颜色。`cursorShapes.ts` 提供独立轮廓，`cursorSmooth.ts` 只负责材质。张手、握住、点击指针分别设计，预览同时展示，阴影不改变热点。线描手部改编 Lucide hand/hand-grab，`public/licenses/lucide-cursors.txt` 随包保留。`scripts/test-cursor-theme.mjs` 验证全部语义四套主轮廓互异及张手/握手区别。


## 2026-10-25 用户硬约束：构建与临时文件固定 G 盘

- 本项目后续编译、构建缓存、增量产物和构建临时文件必须位于 G 盘相关项目目录；不得默认新建 C 盘 worktree、target 或研究构建副本。与旧 managed worktree 默认位置冲突时，复用 G 盘受限快照/隔离目录，不为本任务新建 C 盘副本。
- 项目 `.cargo/config.toml` 默认 target 为 `G:/Project/momo智能画布/src-tauri/target`，兼容现有原生收集路径。Cargo 子进程 TEMP/TMP/TMPDIR 强制指向 `G:/Project/momo智能画布/work/build-cache/tmp`；不修改系统或用户级环境。
- `tools/vector/prepare.ps1` 原有显式 `--target-dir .../tools/vector/worker/target` 保留。CLI `--target-dir` 和 `CARGO_TARGET_DIR` 会覆盖项目默认；执行前必须核验最终绝对路径仍在 G 盘，不能因配置存在就默认安全。若继承 C 盘覆盖值，只能为本进程明确选择 G 路径并记录，不能静默修改全局配置。
- 隔离研究的源、targets 和临时目录放在本轮独占的 G 盘 `work/agent-runs/<日期-任务名>` 目录，或本项目 `work/build-cache/<任务名>`。直接 rustc/其他构建工具也须显式指定 G 盘产物及本进程临时目录；Cargo 配置不自动约束这些工具。
- 除下一节规定的每轮清理外，不移动、不删除、不清理已有 C/G 缓存；其他清理/迁移另需明确授权。详情见 `docs/vector/BUILD_STORAGE_POLICY.md`。

## 2026-11-07 用户要求：每轮结束清理研究运行和 worker 的编译目录

背景：研究运行和 worker 各自编译、复制项目，跑完不清，`work/agent-runs`、旧 worktree 和 `work/build-cache` 曾堆到 600 多 GB（单个研究目录 182GB），而且没有任何代码或测试再引用它们。

- **每轮任务结束（合并或放弃）后必须清理**本轮研究运行和 worker 自建的编译目录与项目副本：`work/agent-runs/<本轮运行>`、worker worktree（含其 `target`）、`work/build-cache/<本轮任务>` 下的编译产物、安装副本和临时文件。本条覆盖上一节「不清理已有缓存」对这几类的限制。
- **不清理：** 主仓 `src-tauri/target`（`tauri dev` 增量编译）、**常驻 Rust worktree `G:/Project/momo-wt/rust-1`（及按需建的 `rust-2`）和它的 `src-tauri/target`**（跨轮保留，只重置源码，见下一节）、回归依赖缓存 `work/build-cache/integ-cache/` 和 `work/seq-durations.json`、共享依赖缓存（如 `work/build-cache/ort`）、测试夹具（`work/build-cache/parts-fixtures`、`work/build-cache/vector-samples`、`work/build-cache/p16-fixtures`、`work/build-cache/p14/upscale-fixtures`、`work/build-cache/agent-native-fixtures`（Agent 测试的只读 AppData 副本）、`work/build-cache/stk-fixtures`（表情包轮真实运行记录与 2.6 实拍整图）、`work/vector-quality/{p2,eval/out}`、`转矢量测试/`、`测试素材/`），以及被 `scripts/`、`src/`、`tools/` 引用的目录（清理前用 `git grep` 核对）。
- 功能还在连续迭代时，该功能最近一次的研究目录可保留到下一轮，验收通过后再清。
- 清理前先把证据（README、汇总 JSON）放进 `docs/qa/`；目录内的链接点全部解除（`Get-ChildItem -Recurse -Force -Attributes ReparsePoint` 后逐个 `cmd /c rmdir`），确认为零再删，前后核对主仓 `node_modules` 条目数。
- 交付时报告清理了哪些目录、释放了多少空间。

## 2026-11-07 用户要求：回归提速但不缩小覆盖

背景：整套回归（`scripts/run-p13-integ.mjs`，P14 时约 165 项，P18 起自动收录，数量以 `--list` 为准）串行要 92.6 分钟。用户不接受「改哪测哪」，因为跨模块链路（A 改了、B 用到 A）会漏测。P14 改为：

- **按实际依赖缓存结果**：每个测试第一次跑通后，记录它运行时实际加载的源码和脚本（Node 加载钩子、esbuild metafile、Vite 模块图，见 `scripts/qa/deps-hook.mjs`）。下次只有这些文件、配置、夹具或环境变了才重跑；收集不全的测试一律按全部 `src/**`、`scripts/**` 处理。缓存在 `work/build-cache/integ-cache/results.json`，`--no-cache` 强制全跑。失败、超时、未执行的结果不缓存。**同一批设置（输出目录、标签）跑才能命中**，换目录会全部重跑。
- **并行和两档速度**：**2026-11-08 起用户要求所有回归和测试一律全速**，`run-p13-integ.mjs` 缺省即全速 12/6（`--full` 保留兼容，`--normal` 恢复 6/4，只在用户另行要求时用），并允许多个进程、多个任务同时全速跑（worker 测试与主仓回归可并行）。全速下 stage-cache 34 片、visual-scan 8 片、continuous-gradient-real 20 片。
- **先预检、再快档、整套每轮一次**（P16-Q）：合并或跨模块改动后先 `--bundle-check`（约 2 分钟，只打包不执行，抓桩缺导出等错误；会列出无法静态预检的约 19 项和部分覆盖的 11 项，预检通过不等于业务断言通过）；中间迭代用 `--quick`（预检＋历史耗时 ≤60 秒的离线测试＋7 项链路冒烟，估算约 10 分钟，`--quick-seconds=N` 可调）；**整套回归每轮只在提交前跑一次**，快档不能当最终验收。
- **缓存不命中先 `--explain-cache`**：只读，逐项列出哪一项指纹变了。P16 三次回归零命中的根因是旧版把整个 `docs/qa`（3 万多个文件）和 `work/vector-quality` 按大小/修改时间计入每个测试的指纹，任何证据文件变动都让全部测试失效；依赖报告 v2 只计测试实际读取、枚举、查询的夹具，生成输出不计入（采集不全仍保守回退）。标签、端口不参与指纹，输出目录参与。**回归驱动和策略文件（`run-p13-integ.mjs`、`deps-hook.mjs`、`p13-integ-policy.mjs`、`shard.mjs`）本身在每个测试的指纹里，改动它们会让整套冷跑一次**，这类改动尽量攒在一起。测试的证据一律写 `MOMO_QA_EVIDENCE`（调度器给每项单独目录），不得写进 `docs/qa`：采集不全的保守测试按整个 `docs/qa` 计指纹，往里写会让它们每次失效。`--list`/`--dry-run`/`--inputs`/`--explain-cache` 默认只输出摘要，完整内容加 `--verbose`。**本机 Windows 保留 TCP 1761–1860**（监听报 `EACCES`），给 worker 和测试分配 QA 端口时避开这一段（回归缺省 1510–1549 不受影响）；沙箱内确实无法监听时，部分测试支持 `--no-listen` 进程内传输。计时、性能、显卡、cargo 编译类测试放在最后的独占段，单独跑。长测试按用例分片（`scripts/qa/shard.mjs`，策略里声明分片数），分片结果合并后判定，用例级预期失败在策略里登记。
- **链路冒烟**：7 项跨模块链路测试每次必跑，不用缓存。
- **开跑前先估算**：`node scripts/run-p13-integ.mjs --estimate [--quick|--normal]`，依据上次实际耗时（`work/seq-durations.json` 和缓存）。估算不合理就先查调度，不要直接跑全量。
- P14 实测（普通档，同一台机器）：冷启动全量 52.8 分钟（串行 92.6）；什么都不改再跑 11.3 分钟（141 项命中缓存）；只改一个矢量测试共用辅助文件时，按依赖算出需重跑 79/184 项，拆件测试不受影响。冷启动的瓶颈是 CPU 算力：矢量测试本身多线程，6 路同时跑就会把 CPU 吃满。
- P16 实测（全速档，修复缓存后）：冷跑 37.7 分钟（普通档 45–53 分钟），什么都不改再跑 **13.0 分钟**（234 项中 214 项命中缓存，其余 17 项为每次必跑的链路冒烟和计时检查，3 项为夹具生成器、其使用者和需沙箱外 Python 的真实 OCR）；`--bundle-check` 约 2 分钟。
- **分工**：worker 在沙箱里只跑单元测试和与改动相关的测试，**不跑需要真实夹具或显卡的重测试、也不跑整套回归**；这些由 Claude 在主仓跑一次，避免同一项跑两遍。整套回归在提交前，或改到 `types.ts` 这类共用层时跑。
- **P18 起默认收录全部 `scripts/test-*.mjs` 和 `src/**/*.test.ts`**（当前 658 项逻辑测试、717 个执行项），不维护家族白名单。只有真实 Python/OCR/SAM、ComfyUI、硬件显卡、真实网络/付费模型或原生程序需求可逐项排除，排除及预期失败统一登记 `scripts/qa/p18-integ-outside.json`（都写原因，预期失败另写错误特征）；缺历史夹具、产品契约待定的保留执行、不静默跳过；通过时提示「预期失败已通过，请清除登记」。`--family=agent|board|canvas|director|poster|onboarding|mcp|core|…` 与 `--outside-only` 可组合；`.test.ts` 走 `--experimental-strip-types` 加 ts-resolve 钩子；需要产物的测试共用一次 Vite 构建（`MOMO_QA_DIST`/`MOMO_QA_BUNDLE_REPORT`）。**嵌套驱动的测试只继承外层单个 `MOMO_QA_PORT`，上限必须按它推算，不能写死 1999**（否则跨 1761–1860 被拒）；测试写死 worker 专用端口段的一律去掉。
- P18 实测（全速冷跑，658 项）：102.3 分钟（估算约 70）；最大来源是 Agent 与聚合入口按串行道跑。下一次改回归驱动或策略文件仍会整套冷跑。
- **Rust 任务用常驻 worktree**：`scripts/dev/rust-worktree.ps1 init|reset -Base <提交或树> [-SyncSourceChanges]|status`（Claude 在沙箱外运行），worker 在 `G:/Project/momo-wt/rust-1` 里改 Rust，增量编译；两个 Rust 任务并发时再建 `rust-2`。**往主仓合入 Rust 改动前先查 `tauri dev` 是否在运行**：在运行时合入会触发自动重建和重启 MOMO，要先问用户。

## 2026-11-07 用户要求：功能调整必须同步调整前端界面

背景：新功能做出来了，界面上却看不出来，用户不知道怎么用（例如本轮放大管线的去纹理、防振铃全是自动的，界面上只多了一行报告文字）。

- 每次新增或调整功能，同一轮交付里必须同时包含：**入口**（在哪里用、怎么打开）、**状态**（这次实际做了什么、走了哪条路线、为什么退回）、**简短提示**（灰色小字或 InfoTip，按现有 UI 规范），以及 `docs/使用说明/` 中对应文档的更新。
- 纯自动、不需要用户操作的改进，也要在结果上让用户看得到：角标、报告或进度文案里写明「做了哪些处理」。
- 任务说明里把界面改动列为验收项：三主题截图、窄窗口检查。纯后端改动在交付时写明「界面无变化」及原因。
- 界面和视觉照旧由 Codex 实现，Claude 写规格并审查。

## 2026-12-05 工作台样板轮播规范

创作样板封面统一使用固定 3:2 比例。单图铺满展示框，双海报在同一框内并排。切换样板时高度保持稳定，不以灰底补边。用可键盘选择的圆点切换并标示当前页。空闲时每 4 秒前进一页，悬停、焦点进入、引导、打开样板、页面不可见或系统启用减少动态效果时暂停。
