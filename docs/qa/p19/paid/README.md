# P19 paid：付费图片编辑接入

本轮只在当前工作区实现和离线验收。没有提交、推送、修改 Rust、安装依赖、启动/重启 MOMO、读取 AppData 或发出真实模型请求。只使用内置子智能体，没有调用外部编码服务。构建、缓存和临时文件在 work/build-cache/p19-paid/；QA 只使用 2060–2079。

## 实现

| 能力 | 参数与费用 | 确定性交付门 |
|---|---|---|
| imageEdit.outpaint | direction+pixels 或 aspect+anchor；paid | 按原图和参数重新计算尺寸；整个原图矩形逐 RGBA 像素保留，包含透明像素 |
| imageEdit.inpaint | rect 或 keyword，以及修改要求；paid | 实际整数像素蒙版覆盖 0.5%–90%；尺寸不变；蒙版外逐像素一致 |
| enhanceLocal / engine:model | 原 target/factor、modelFocus；paid | 原尺寸和质量门不变；实际方式须是 model；超模型上限在桌面接续原免费本地放大，不重投绘画模型 |
| imageEdit.textEdit | oldText/newText 与 rect 或 keyword；paid | 尺寸不变、修改区外逐像素一致；实际新文字仍需真实画面验收 |
| relight | 原打光节点参数和已选模型；paid | 唯一原图、单份产物、原请求尺寸检查、来源线 |
| multiAngle | 原多角度节点参数和已选模型；paid | 唯一原图、单份产物、原请求尺寸检查、来源线 |

- 手动扩图/局部重绘与 Agent 共用 paidImageEditCore.ts 请求构造；保留原手动入口的模型、通道、合成和撤销。Agent 扩图在原合成后精确覆回整个原图矩形，避免窄缝羽化改变保护区。
- 冻结原绘画选择，包含会员虚拟绘画槽；模型重绘的 modelId/imageModelId 必须一致。失效不改选、不换服务商。新建结果节点、保留源节点和来源线。
- 复用统一 scheduler、预算、任务卡未知费用授权和 imageRequestLedger。付费步骤禁止自动重试，包括质量拒绝；已提交未知持续占用原预算。
- 原模型图逐笔保存，扩图/改字/局部重绘/放大的最终图另作交付。迟到回包仍保存原图和原请求记录，不改已过期或换来源后的节点。
- 关键词定位复用 semanticCutoutPlan 框协议。冻结识图模型，额外一次真实 chat 调用单独过 API 日预算，独立保存意图，计入原调用上限；未知不重投。先冻结原图 data URL，摘要包含实际图片 SHA；任务卡授权后不重复弹出场景识别确认。
- API、会员图片和关键词定位在提交前重核同路径原文件 SHA；换字节、改来源/参数/模型、切画布或取消会阻止旧请求。会员原任务 scope 使用真实 64 位 SHA-256。
- 内容检查前后核对源文件和输出 SHA。derived-paid-request 要求原图收录、原请求和定位状态完整；S3/complete 再核真实文件与当前来源。
- 明确“不要生图/不要生成图片”的原目标或真实补答拒绝六项付费图片任务；免费裁剪沿原规则可用。
- Gemini 打光/多角度沿原默认 1K 档，检查实际比例档及长边至少1024，不伪称精确宽高。自定义模板无法证明尺寸参数时保留待检查。
- 结果节点补处理说明、原因、费用提示和折叠的详细记录，没有挪动原控件。使用说明已更新，截图在 ui/。截图来自真实组件和内存图片夹具，不代表真实收费或原生 MOMO 验收。

## 新增测试

全部使用桩替代模型和原生端口，无真实网络或付费调用。预算脚本对每一项分别覆盖成功、明确拒绝、坏输出、未知费用、提交后未知；三类链路使用生产 schema、严格还原、落图、执行、原请求记录、证据和交付。

| 脚本 | 范围 |
|---|---|
| test-agent-paid-budget.mjs | 六能力五场景、未知授权、原图/最终图归属、防重、原目标范围 |
| test-agent-paid-edits.mjs | 参数、真实透明 RGBA、共享人工核心、防重、usage 单次记录 |
| test-agent-paid-edits-chain.mjs | 三操作完整交付；同尺寸坏像素；执行期间/落图前换来源 |
| test-agent-paid-enhance.mjs | model schema、实际方式、接续本地、尺寸和质量门 |
| test-agent-paid-enhance-chain.mjs | 原 runner 直接成功、超3840接本地、拒绝/未知、坏数量、元数据正确但实际 PNG 尺寸错误 |
| test-agent-paid-lighting.mjs | 两节点原参数、严格 schema、真实规格、坏图/数量、Gemini边界、未证实模板拒绝 |
| test-agent-paid-lighting-chain.mjs | 两节点原 runner 到证据/complete；坏尺寸、提交时换来源 |
| test-agent-paid-models.mjs | image角色、会员虚拟槽、未知null、模型锁、空alias、定位独立API预算 |
| test-agent-paid-region-ledger.mjs | 定位只提交一次、预算/未知授权、不可变历史、模型和摘要 |
| test-agent-paid-region-scheduler.mjs | 定位unknown不被父failed掩盖；继续/手动重排不重投；额外APIchat授权 |
| test-agent-paid-request-boundary.mjs | 同路径换字节、无递归、真实SHA scope、迟到回包不写过期节点 |
| test-agent-paid-ui.mjs | 六类真实节点、三主题、360px、错误/外网请求为零 |

最终命令与退出码见 summary.json，完整文件见 changed-files.json，家族回归对比见 family-comparison.json。失败后的点名复验不冒称第二次全量冷跑。被忽略的 JSON/截图没有加入 Git 索引；测试必需输入放在 scripts/fixtures/。

## 既有断言与桩改动理由

1. derived-registry：原 legacy JSON 不改；新 agent-paid-descriptors.json 精确冻结本轮全量登记、费用说明和 schema。旧 vectorize 的 fields/context/schema 仍与 legacy 逐字节相同。enhance 有意新增 model 引擎和字段，采用新版完整快照继续防任意漂移。
2. derived-plan：原 model 拒绝位改成模型 ID 不一致拒绝，新增 model 正常规划；hybrid、非法尺寸/字段/倍率负例保留。
3. derived-runner：改为在原 submit 后确实透传原模型 runner、绑定实际结果；增加不一致模型在 submit 前拒绝。
4. derived-geometry：旧五操作9分支保留，新三操作各2分支、总数15，不只放宽总数。
5. derived-local-chain：assetFiles 隔离桩补 assetUrl，像素、来源、证据和交付断言不变。
6. derived-output-host：最后的不可解码负证据夹具补合法原任务 data:{engine:'local',target:'4k'}，保留负证据可持久化的原断言。
7. goal-w16f：禁止图片和禁止全部媒体的种类清单补 relight/multiAngle；原否定约束覆盖新付费任务，免费派生不变。
8. agent-test-support：AST 片段导入新增纯 isAgentPaidImageTask，无测试断言改动。
9. 新编辑测试接受任务完整2060–2079范围；2060–2064仅是内部并行分配。整数及非法端口门保留，业务断言不变。
10. 新 paid 节点的可选 outMode 从 const:image 改为等强单值 enum，确保严格适配能匹配 kind 后去掉可选 null；原适配器与图片模式限制不变。

能力元数据测试55项通过。派生登记增加付费方法，原 capability 工具目录没有新增/重排；实测目录哈希未变，没有改旧哈希夹具。

## Claude 在主仓/桌面补验

以下本轮全部未执行。由主流程按已有授权使用当前会员/绘画槽，不改账户、不换服务商、不自动重试；每个目标只请求一次，失败保留原记录。

1. 新建画布，导入一张测试图，确认当前绘画/识图模型。目标：“把这张图向右扩展320像素，延续背景。”预期新扩图节点和来源线；宽增加320，原图整区像素一致，图库有原模型图与最终图。
2. 目标：“把右侧靠垫改成蓝色，其他地方保持原样。”检查关键词定位独立调用一次、修改区域占比与区域外像素。另建明确矩形的独立目标，确认不额外定位，不重复原目标请求。
3. 目标：“用模型重绘放大到4K，侧重平面清理。”检查方式、选模、真实尺寸和单次调用。另建超模型上限8K目标，桌面核对免费本地接续与生产门；浏览器只保留实际模型尺寸供检查。
4. 目标：“把上方标题‘春日’改成‘秋日’，保持其他内容。”检查实际文字、字体和排版，尺寸与修改区外像素；离线测试不能证明真实模型改出了正确文字。
5. 目标：“从左侧加入柔和暖光，保留原图主体。”预期打光新节点、来源线、1张新图；检查光源参数、实际尺寸、所选模型、原图保存和交付记录。
6. 目标：“生成环绕45度的中景视角，保留主体。”预期多角度新节点、来源线、1张新图；检查机位、实际尺寸和请求记录。
7. 未知API价格时确认任务卡授权按钮；未授权零提交。未知回包/拒绝/换来源优先复用离线桩，不故意断网制造额外费用。
8. 主仓补齐历史只读夹具后，核对家族中保留的基线失败，并按统一主流程补跑整套回归。worker未跑整套、真实SAM/OCR/Python、ComfyUI、GPU或原生MOMO。

没有修改 p18-integ-outside.json 或 p13-integ-policy.mjs，没有新增预期失败或排除登记。

## 最终验收与证据保存

| 检查 | 结果与退出码 |
|---|---|
| 12项新增 paid 专项 | 全部实际退出0；全家族运行同样12/12通过 |
| 既有派生及图片请求相关18项 | 初始16通过/2测试边界失败，补桩/合法夹具后两项退出0，合并18/18；不是第二次批量冷跑 |
| 能力元数据 | 55项，退出0；目录哈希不变 |
| npx tsc --noEmit | 最终退出0 |
| npm run build -- --configLoader runner --outDir work/build-cache/p19-paid/dist | 最终退出0；原有大块与静态/动态导入提示保留 |
| Agent家族全速无缓存 | 原命令213通过/75失败，退出1；70项逐名匹配已有清单，另外5项全部按原标准复验退出0。合并218通过/70基线失败，无未解决新增失败；没有再次冷跑家族 |
| 全量 bundle-check | 原513通过/6失败/180不支持，退出1；6项均遇到已修复的结果说明JSX语法错误。修后两次点名命令退出0/0，要求的11项全过；合并519通过/0失败/180不支持。82项partial为passed子集，不当作实际执行通过 |
| 三主题与360px | 六类真实节点全部通过，12张截图；无页面错误/外网请求 |
| git diff --check | 最终退出0；无暂存、提交或推送 |

本工作区最初为干净树，实际 HEAD 是 cb04e1a891a8419b2ef7a37629688e2cf751ae0d。按用户“以本次工作区为准”工作，没有切换到背景中较早的948e1d76；changed-files.json按真实初始HEAD记录本任务变更。

新增5项家族失败的处理：Codex回执AST补真实定位历史helper；目录范围精确排除新增付费种类；上下文测试在原70000字夹具总量内动态分配合成目录与schema，真实要求/证据和60000硬门不变，实际提交后45907；图片返工AST动态import映射到真实原模块，原21项断言不变；组参考测试首次超时124保留为失败，按同一300秒门独立复跑退出0（135669ms），没有把超时后打印PASS当作通过。上下文15/15及图片返工21/21的基线SHA、红绿与边界说明见 context-review/README.md。补充两项测试调整理由见 related-extra-summary.json。

70项剩余失败中67项确认是相同历史只读夹具缺失，另3项是原项目标记、脱敏配置快照和既有URL类型问题；逐项名单与日志在 family-comparison.json。没有改失败登记或制造历史夹具。

完整驱动JSON较大，已无损gzip保存并按SHA去重相同副本；原始未压缩文件仍保存在本工作区G盘缓存，没有删除证据。report-archives.json列出每份原文件SHA、原字节数、gzip路径与原始归档位置；解压后字节和SHA已逐份核对。family/rechecks/bundle中的小型summary只精简重复源码和输入指纹，完整原报告在对应gzip中。bundle/final-summary.json内原artifact的SHA指解压后的原报告，不是精简summary本身。

中间失败记录保留，包括已修的UI语法、测试夹具构造、缺依赖及超时；最终结果以summary.json及相应复验记录为准。未完成或不支持的检查没有写成通过。
