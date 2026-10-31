## 当前检查点：结构已真实保存，仅补定向余项（2026-10-26 13:32 UTC）

本段优先于以下历史“当前／下一步”。W=work/agent-runs/20261021-vector-path-quality；Root 新检查点为 W/checkpoints/20261026T1332Z-structure-saved/STATUS.json，SHA256 f653835d22b2e5b467f093f10660f1ef869ca36acf79410701789058b5fb7890。

- [x] 两图 Codex 源图核对后的 8 组结构，已由公开 UI 保存并定位；REPORT completedCases=logo、display。仍为 partial，identity／geometry／userConfirmation 均 false，不点击“记录已人工复核”。证据：W/structure-grounded-ui-prepare-20261026-1/actual-1/REPORT.json。
- [x] 同目录 ROOT-FULL-BOARD-PRESERVATION.json 已核 73 非 owned 与 owned 其余完整字段不变；退出回执 W/native-structure-real-ui-root-20261026-2/ROOT-POST-EXIT-PRESERVATION.json 已核全 75 保留、正常 0、2157.1195 秒、无超时／遗留且先核后归还。PID51848 已结束，不复用。
- [x] qwen3.5:9b 生产观察两图 10.192／3.926 秒，原生 Logo 12.338 秒保存 7 组；仅记录真实调用／保存事实。内容仍有错误，不能标自动准确或生产通过。Q5 cleanup 稳定窗原 FAIL 保留，Root 补充另列，不重跑模型以消除旧失败。
- [ ] 仅按 Root 定向补剩余质量核对及质量清单定位按钮正向；结构定位不冒称该按钮已测。先复用 W/constrained-controls-evidence-lookup-20261026-1 已有选择／保护／局部回执，不重放已过任务。
- [ ] 两图原生保存对话框仍 NOT_TESTED。桌面 Node 被管理策略 windows.sandbox 的 Mxc／allow_mxc=false 阻于进入前；未进入控制，不声称释放，不换工具绕过。

恢复队列从“重新观察”改为以上定向余项，不再泛化模型、下载、升级、构建或改包。既有模型／权重未更新，官方 manifest 不同不是更优证明；无新增 Kimi 调用。Root 复核交付43／运行资源43文件原哈希一致，程序98eb保持。qualityAccepted、productionQualityAccepted、allThreeStagesPassed 继续 false；本节不标整轮 S2 完成，旧来源／pointType／其它 FAIL 和历史正文保留。

---

# MOMO 三阶段融合 Implementation Plan

## 当前交付：本机内部测试版已可用（2026-10-26）

本节优先于下方历史断点；Root当前检查点为 work/agent-runs/20261021-vector-path-quality/checkpoints/20261026T1135Z-local-beta-delivered/STATUS.json，newBetaReady=true仅表示本机内部测试版可用。
- [x] 本阶段产品工作流已完成：真实UI 13 PASS/4 NOT_TESTED/0 FAIL；两图原生文件API导出并读回，首次850ms稳定窗exit1保留，Root原严格门续验通过并恢复A7。
自有应用正常退出0、1063.81秒、无timeout/自有遗留；退出后73条受保护记录内容保持。产品SVG与此前AI验证SVG基线独审无语义几何差异，不冒充重新运行AI或严格AI门通过。
本地交付：交付/MOMO矢量内测-20261026，含启动CMD、说明、真实SVG/AI、自包含优化前后对比/index.html及PNG，当前43文件；实际浏览器29图全解码、0页面错误，启动CMD未代用户执行。
四项NOT_TESTED为两图结构观察与两图原生保存对话框；qualityAccepted=false、productionQualityAccepted=false、allThreeStagesPassed=false，来源REVIEW及旧美陈严格pointType FAIL保留，不宣称全部目标或自动语义规整完成；核心无需Python，可选OCR/字体/QA另列。

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. 用户已授权自主执行，不再逐阶段确认。

**Goal:** 在现有MOMO内交付保细节、可编辑的三阶段矢量重建，完成两张实图与内测包。

**Architecture:** 复用现有面板/runner/原生SR/矢量执行器，原图与独立参考双输入、单一任务闸门和现有历史。更新候选先有界同源比较，再集成一条已验证主路线，旧VTracer与受约束基线保留。

**Tech Stack:** React19/TS、Tauri2/Rust、ORT/DirectML、固定原生矢量引擎；核心无Python要求。

**Spec:** [THREE_STAGE_MASTER_V2_1.md](THREE_STAGE_MASTER_V2_1.md)，继承根正文1.1与原V2保真合同。

## CURRENT：稳定构建与原生API补证后的接续（2026-10-26）

本节是当前队列；下方各旧“最新执行”及待做记录保留为当时阶段事实，不据此重放已过工作。`W=work/agent-runs/20261021-vector-path-quality`，本次证据索引见`W/native-taskdir-delivery-docs-20261026-1`。

- [x] 不可变G快照实际构建通过：`native-taskdir-isolated-build-20261026-2/revision-attributes/runs/20261026T182254/44328`，98过/0败/原8忽略、Vite12.30秒、Tauri320.99秒、`sourceAndLockUnchanged=true`。原两轮来源变化FAIL保留，不交那两轮程序、不重复新一轮构建。
- [x] 收集新43文件私测目录`W/native-taskdir-fixed-private-runtime-20261026-1`；manifest `30f48153…`、EXE `98eb7893…`，精确SHA见主规范和manifest。冻结回执未标启动，可用性未验；Root按最新`native-taskdir-relaunch-root-20261026-3/ROOT-APPROVED.json`单独续验实际生命周期。
- [x] 美陈实际原生API编辑/恢复及前后六ROI捕获：5端点断言通过；5对像素全同，true-flag差2像素/最大通道差14。原严格pointType FAIL及wrapper `pending/point type changed`不改判，不称鼠标编辑或新鲜窗口截图。原始补证为`W/native-source-band-ai-endpoint-edit-prepare-20261026-2/case-display-endpoint-edit-2/after/ROOT-EDIT-AND-RENDER-VERIFIED.json`。
- [ ] 在新程序实际完成Logo与美陈“运行→比较/定位→采用→撤销→原生导出/回开”，绑定新运行身份并保留用户数据；Logo复用已成功且实际复核的`eb8332…`参考，不重复导入/超分。
- [ ] 完成余下真实产品与质量交付门，再交可用私测目录及两图成果。原图来源质量保持REVIEW，旧map面积6项FAIL保留；三项完成标志仍false，不用API编辑补证或构建完成替代质量/产品放行。

核心矢量不需要Python；可选OCR/字体与隔离QA工具不纳入纯图形启动前置。Root正在做产品生命周期，本次仅同步专项文档，不修改运行代码、helper或共享进度/验收表。

**2026-10-26最新执行。** 最终来源带拟合数值130过/原1忽略、Trace445过/原7忽略、CLI228过、host94过/原8忽略，均实际执行。正式六补丁引擎已在G盘构建778.20秒成功，二进制bd1f54ec…，准确资源和来源已备份/CAS接入专用原生QA构建，质量仍需复核；最新94/0/8原生及前端tsc/Vite通过，主程序编译中。真实Logo13.33秒、美陈63.12秒完成SVG；美陈来源带接受2个，原截断浅叶脉恢复连续。独立14个ROI/84面板实看：所查小孔和尖端未见新增丢失，Logo与前四补丁整图字节相同，不归功于来源拟合。历史七排面积仍6项失败，原图条件估计显示线头733–736偏宽；map不是已确立来源真值，条件估计也不是置信区间，所有旧失败保持。当前只做一次固定模型、预算、原90/参考27观测的Original-only因果对照，不扫参数/模型。实际MOMO闭环、Illustrator最终窗口放大/AI回开、资源提升及可用内测包继续待做。恢复以W/LATEST-CHECKPOINT.json为准。

**原图优先对照的最终结论。** 唯一Original-only原生proof已实际编译5.60秒、拟合0.215秒和可见几何mask0.445秒完成。90条原图/27条参考诊断都可求交，但七排面积逐排增加，733–736未收窄，原工程面积门仍6项FAIL；因此拒绝这条变更，不继续权重/模型搜索，不将该假说当已证首因。保留六补丁stage6进入实际MOMO/Illustrator工程闭环的专用构建，质量继续“需复核”；接入资源不等于严格保真或交付放行，最终GUI/实际源轮廓门仍待做。

## Global Constraints

所有构建/tmp/下载G盘；原图旧候选/用户与其他任务改动保留。Root单一整合、独占快照派发。没有新增购买、超既有预算或破坏性操作授权。引擎/模型须官方来源/版本/SHA/许可，不降低验收门掩盖失败，SVG为主验收、Illustrator集中最终抽检。只能本项任务，禁止扩Agent/绘画主线。

## U00 统一规范与可恢复队列

Files：本文件、THREE_STAGE_MASTER_V2_1.md、RECOVERY.md；证据在W=current专项work/agent-runs/20261021-vector-path-quality。

- [x] 合并用户三步、V2合同、更新最优要求及核心/可选Python边界。
- [x] 建立单一依赖队列，已完成实验与产品待做分列。
- [x] Root复核当前事实并将恢复入口指向本队列；检查点持续记录实际执行与下一步。

## U01 核验唯一有直接收益的上游更新

Files：W/upstream-vtracer-alpha4-20261026-1；不改Root Cargo锁或发行资源。

- [x] 固定VTracer alpha.4缓存SHA与Root当次官网发布值相同，许可/安全解包/version/help实核；API403与full commit未知明确保留，没有据此冒称API或签名核过，零重复下载。
- [x] 两个关键ROI均实跑新watershed及唯一color-cluster对照，固定输入/门；仍有填孔、间断、色偏/碎片，拒绝采用，不扩参数网格。
- [x] 执行ROI先行门：由于未过，未启动浪费性的新版整图；旧图/引擎均保留。
- [x] 本批更新选型结论：该新版默认路线未胜出，回到有精确首因的现有窄修；不声称现有组合全局最优，未来有直接证据的更新仍按同一门评估。

## U02 收敛两个已证性能/标签缺陷

Files：Kimi独占reference_command.rs；Root接线src-tauri/src/vector_rebuild.rs；Inkvec独占快照的cli层/emit/pathdata、trace/lib与thin_detail。曾涉及core/fit的数学及求解器原型未通过实图，不进入生产白名单。最终范围按已审来源冻结；原始源和旧资源保留，复用既有G target。

接口锁定：
```rust
pub(super) fn reference_command(
    exe: &std::path::Path, task_dir: &std::path::Path,
    tolerance: f64, palette_colors: usize, threads: usize
) -> Result<std::process::Command, String>;
```

- [x] 显式请求K3.1 Pro一次小构造模块，真实Command测试0/7 RED→7/7 GREEN，Root复跑和独审通过；CAS接线后实际产品/Tauri宏编译29.2秒，相关89过/0败/8原有opt-in忽略。仅去参考分支可选editability，旧无参考分支原字节保全；未充作真实整图验收。
- [x] 最少计时定位到complete_layers累计Region union重复扫空行；保持区间/端点位元/Completion结果，稀疏union RED→GREEN及独立9+17项通过。相同美陈输入/参数从120秒无输出到58.07秒整图成功，资源尚未整合，细线放大仍失败，未作画质通过。
- [x] 细线首因已锁初始最近色归类；通用原RGB双侧脊线/连续支持在原流程测噪之后建立，再于原清理后重放。9项QA及8张独立真实map渲染通过，孔/噪/外轮廓不变，真实空隙不硬连；独审发现的测噪位置问题已修，不含客户坐标。
- [x] Root与独立审阅六文件最终补丁、维护构建/暂存脚本与实际来源锁；首次离线release/stage668.15秒完成，无资源覆盖。选中引擎实际Logo2色9.98秒、美陈4色18.29秒均完成；同4色薄线前对照15.28秒，不能把颜色减少的收益冒称单一代码提速。质量/GUI继续U04，不因CLI退出0放行。
- [x] 独立端点支持修复Root19项及新Trace8组map/原9QA实际通过；额外二值组件补查2项失败保留，不冒认完整拓扑或最终整图通过。
- [x] 锁定实际374点闭环→3Line首因，闭环面积接口Root与独审各重编并实跑原29项+独立5项通过；仅数学验收。
- [ ] 修复细线原RGB到map测量及拟合中的保宽问题，形成无交叉/非设计极锐角的实际可用曲线；原独立LS与成对C2实验均有真实失败，不得移植失败机制。最终两图/来源/补丁整合后再提升发行资源。
- [x] 重新核原合同§5.3/§5.4/§11.1A，纠正原型擅设单对象32段硬上限；原32目标及所有失败证据保留，不改判。轮廓、面积、孔/线、自交等真实保真门保持，必要曲线允许增加，之后仅在仍合格时减冗余。
- [ ] 在既有执行资源预算内依据真实细节约束选择必要复杂度，并在保真合格后删冗余；优先复用引擎现有优化，不强制另建自适应求解器。实际对象、锚点、曲线、手柄、图元分开报告，不强求固定减少比例。
- [x] 实际一次40.52秒验证7轮自适应32→372段仍失败，未调用PhaseII/删点，原实际两位SVG与sharp失败封存；最优LP负裕量仅针对给定参数的保守子问题，不能宣称整个最近距离模型不可能。
- [x] 原生SVG小控制柄数值舍入与近似S缩写修复源码及维护补丁已完成：Root逐行/独立15控制通过，原5不变、新增2自足回归，rustfmt通过。真实输出G1门保留，不能用量化包络或cos>0代替。补丁应用/工作树行尾已实际核验，二进制仍未提升，整图继续U04。
- [x] 一次真实Trace逐位复现旧374点/σ，Root独立复算格点→refine→boundary阶段额外折返0→21→41，junction/最终阶段不变；实际fill轴和corner排除猜测已留证，不再盲目追加拟合。
- [ ] 按校准测量证据完成一项最窄因果修复，先做连续薄线/真间断/小孔/普通边与角控制，再同源实图；不一刀关闭测量/优化，不扩σ隐藏偏差。

## U03 结构校对与当前面板完整接入

Files：src/core/types.ts、vectorRebuild/{structurePlan,reference,draft,runner,media}.ts、src/modules/canvas/VectorRebuildPanel.tsx、直接相关scripts/test-vector-*.mjs；无新节点。

复用现有接口：
```ts
parseVectorStructurePlan(raw: string | unknown, source: VectorStructureSource): VectorStructurePlan
```

- [x] 在现高级区域整合源绑定部件/框/未确认细节的结构校对与显式本机观察；无模型可人工，不静默云端或自动下载。真实8B辅助观察未产合法记录，自动认知质量另列未通过。
- [x] 手动结构校对已整合，输入变化/数量/位置编辑使旧确认失效；保留partial/未批准，CAS失败保留本地未保存表单。Root与独立审阅及13纯+6真实React验证通过，本机视觉调用待后续接入。
- [x] 原图/高清参考/当前候选输入明确；历史候选显示其冻结参考，新独立参考显式查看；未用参考的候选不冒认。Root真实React19及既有参考UI32全部通过，主项目lint/build实际退出0。
- [ ] 同一开始按钮走现任务生命周期，切引擎仍可整图、无效高级参数有具体单位/作用/能力提示；失败/取消/重试/采用/撤销与历史媒体完整回归。
- [ ] 真实组件验证仅直接交互；新绘制/模型细节必须实图核，不能以mock结果验画质。

本机辅助观察已实际合入（十文件CAS），沿用同任务/slot/取消/CAS，严格显式回环已安装视觉门，不自动云端或下载；请求及响应日志只存元数据，原生plugin补maxRedirections=0，show/chat失败均主动释放body。25原门加独审发现的show取消回归共26门、真实HTTP首端命中/不跳转与23项结构React协议均过。既有参考32项因新增ModelPicker缺假宿主exports产生真实RED，最小补宿主后32项正式全过，原断言未改；全项目lint/build实际完成。真实qwen3-vl:8b单次Logo观察45.5秒因输出预算被拒，200响应/原图/隐私门通过但无合法观察记录，不能宣称模型认知通过；不继续该配方网格，人工校对保留可用。

显示缺陷已修并CAS合入两文件：旧“矢量/叠加”显示PNG副本；现直接显示安全审计后的SVG Blob，SVG失败明确报错，不用PNG冒充矢量。独审22项及Root正式React/Chrome36/36通过。首轮35/36的真实RED保留，唯一失败是测试未清除默认2色色数却期待缺省4色，已仅修夹具，原期望及2/6色继承断言不变。来源/候选变化与卸载均回收本次SVG URL，迟到decode不污染新稿。实应用窗口放大仍须U04验收。

## U04 实图质量与产品闭环

Files：W/unified-acceptance-20261026-1、现有SVG安全/评分模块及直接相关测试。

- [ ] Logo：全图、鱼眼/鱼鳞、蛙眼鼻、蒸汽/火焰尖端、文字孔与窄缝；保留实际原图与旧稿，八倍以上实际矢量渲染与锚点分项对比。
- [ ] 美陈：完整拆件数量/方位，浅白叶脉、叶柄/旗帜/星形挂孔、窗格与极细间隙、尖端/错误颜色碎片；原图与新参考都要核，不能仅对自生成标签。
- [ ] 独立核安全XML、画布/坐标/Alpha、路径与图元、最大轮廓偏差、小特征连接和颜色；总分不覆盖硬失败。
- [ ] Root实际MOMO GUI完成输入→运行→对比/问题定位→采用→撤销→导出/回开；集中稳定最终图做Illustrator兼容检查。用户已停止桌面输入时遵守停止，后台其它项目项继续。
- [ ] 修复后只重跑受影响检查；最终lint、tsc/build、相关Rust/单元/集成有实际退出和完整结果。原有opt-in忽略如实报告，不新加忽略降低门槛。

已证实的实图阻断定位记录（不得因整体改善放行）：独审 `W/unified-selected-image-cross-20261026-1/REVIEW.json` 发现美陈浅叶脉末端连续8排源像素被截短；原图与高清参考均有证据。相同2a引擎/4色实际标签诊断17.78秒，生成SVG与已审版本SHA完全相同；其中7排已有20个白标签中心而最终SVG无覆盖。随后既有接口单次拟合前map dump实跑6.02秒、无模型/拟合/遗留进程：完整map在该7排仍有真实白面积0.248～0.384平方源像素，最终SVG同窗口为0，首因已缩到map之后的fit/repair/mirror/emit；不能仅降低初始归类阈值。已继续完成下述最窄只读阶段观察，余下首排label缺口单列。不扫参数、不硬编码客户坐标、不降低保真门。Logo四个及美陈另五个局部独审未见阻断不等于整项交付通过。

上述阶段观察已实际完成17.99秒，最终SVG逐字等同2a。三阶段实证：`after-fit`即将374点细长闭环变成3条直线的三角形，尖端从原生Y1463.50截到1477.99；primitive=None、自镜像为空，repair/mirror没有再改。真实τ=2、边λ=20.259651989493716已捕获，后续有限直线、强制锚点、常规曲线、独立两侧LS和共享正宽C2均有真实失败。当前暂停移植失败拟合，实证为何map自身出现原图没有的楼梯/倒刺，并独立修发射精度；不调全局容差/节点价格。临时observer不得进入产品资源；现阶段不是已修复。首排真实palette/sigma/RGB也已同次冻结，独审分辨局部脊线、切向与连通门，不凭u8标签推断。

原生source-band数值候选已实编译，新增12项/全fit123项通过（保留原1项ignore）；host参考命令9项与真实vector模块94项通过（原8项ignore）。入口补全u事件保护后，实际378点线条有3处短的4交点区间，被严格入口拒绝；目前不算修复、不提升引擎、不重跑相同失败整图。下一依赖只核三处原图/参考RGB，再明确来源支持的处理合同；旧129采样遗漏与所有失败证据保留。

上述9条真实事件剖面已执行，原图9/9支持单连续亮线，参考固定墨色0/9有效而未混用。显式来源支持入口已完成独审和原生19/130回归，严格旧门/原12测试保留；当前Trace待补邻居/孔环提交守卫、layers分支兼容，以及真实触发completion/seam的完整发射负控，再合并编译两图。G盘最小组合源码仅约5MB、复用现依赖，无新完整target，尚未提升产品资源。

## U05 可直接使用的内测交付

2026-10-26本轮最新断点：

- [x] 最终Cargo引擎两图各一次整图复验，13.55/58.25秒，SVG逐字等同已审版本，无新模型调用。
- [x] Illustrator真实Logo导入→AI保存→回开→六处800%捕获，1549锚点；美陈同一原生生命周期已执行并捕获六处，4624锚点，但旧pointType检查FAIL保留，不能把“运行完”勾成质量通过。
- [x] 原位图/历史同源旧稿/本次原生8×局部及全图对比已保存；31个本地文件引用存在，七组ROI尺寸相同，实际浏览器预览尚未验收。
- [x] 实际MOMO参考成功后任务目录183已真实复现，唯一产品文件窄修及4普通控制/原Cjunction真实修复函数通过，保留原错误/同ID内容，未新加ignore。
- [ ] 解除宿主MXC进程创建共享冲突后，在G盘复用target执行已准备的98项完整原生门、增量主程序构建和新目录资源核验；不能把旧EXE f6db…当已含4ef547目录修复。
- [ ] 依UI4已锁归属恢复cQMzkAMd/n_eewvyxgT及成功eb8332参考，真实核PNG后再重建，完成两图采用/撤销/原生导出和剩余质量/兼容验证；不重复原图导入或无依据超分。

Files：src-tauri/resources/vector与来源许可、必要models/DLL、现有tauri打包配置；输出G盘项目发行目录。

- [ ] 精确源补丁/版本/SHA/许可、实际可启动程序及模型资源完整，开发机路径无依赖；Python可选功能检测清楚。
- [ ] 真实构建安装/便携包，在独立新G目录验证运行和两图闭环，不自动覆盖用户当前程序或关闭用户文档。
- [ ] 输出两张整图前后对比、节点/曲线/图元分项、质量问题处理结果与包路径；未通过项明确，qualityAccepted/productReady/newBetaReady仅全部必需门实过才true。

发行依赖窄修r2已通过Root逐行及独立安全审阅并精确CAS合入8文件：明确绑定本次构建证据、支持文件资源映射、保留旧APP/安装包、补齐应用本地CRT/DirectML与真实许可。UNC路径与清理前链接复检两个真实RED已修并复核。Root默认准备器已实际退出0，将精确版本CRT/DirectML六个本地文件与许可落到G盘新prepared目录；没有系统安装或模型下载。历史空Git锁保留，索引/锁前后不变。真实新程序构建已进入下述执行过程，回开尚待验收，不以依赖复制替代发行验收。

Root已启动实际无bundle程序构建（W/unified-product-build-plan-20261026-1/runs/20261026T043424/49420）：先重跑相关原生89过/0败/8原有opt-in忽略，前端tsc+Vite12.59秒完成；实际无bundle构建已872.95秒退出0、无遗留进程，798项输入前后不变，新主EXE SHA9f0751dc…、lib DLL6df3525a…；没有重启用户程序。旧官方Inkvec资源尚未提升，因此本轮主程序构建不表示修补引擎已经发行。新Quality候选版本字符串已携带实际二进制SHA，历史版本可准确区分。

## 每项执行闭环

读队列/当前输入SHA→最小RED→实现→Root逐行+关键独审→直接相关实测→修复重测→检查点→下一依赖项。每个长调用有自有进程/时限/取消和G日志，不按应用名清理；同一失败不无变化重跑。工具/额度只阻塞对应项，继续其它已授权工作，不能以候选或报告结束整个项目。
