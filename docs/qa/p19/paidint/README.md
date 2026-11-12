# P19 paidint：付费图片编辑与媒体/人工能力合并

工作区 `G:/Project/momo-wt/p19-paidint`，实际初始 HEAD 为 `106a830f508398270800a19f368cd1d5b200ce05`。本轮以进入工作区时已叠加 paid 改动、含 17 个冲突文件的字节快照为比较对象，没有切回较早的 `948e1d76`。初始状态、文件 SHA 及含三方冲突的原文件分别保存于 `initial-status.txt`、`initial-hashes.json` 和 `archives/initial-files.json.gz`。

只使用 Codex 内置子代理分担互不重叠的文件，根端检查实际产物并独立验收；没有外部编码服务、另起 Codex CLI、提交或推送。没有安装依赖、修改 Rust/AGENTS/回归驱动/失败登记、读写 AppData、启动或重启 MOMO、发真实网络或付费/会员模型请求。TEMP/TMP/TMPDIR、npm 缓存及全部本轮临时产物均在本工作区 G 盘。QA 实际只用 2180–2199。

## 结果与验收

| 检查 | 实际结果/退出码 |
|---|---|
| `rg -n '<<<<<<<|>>>>>>>' src scripts docs/使用说明` | 0 个匹配，17 个冲突文件全部解决 |
| 新增 paid 12 个脚本 | 12/12 退出 0，包含五类费用/执行场景和三个完整链路 |
| media 6 个脚本 | `derived-media`、`derived-manual-media`、`media-integration`、`media-offline-chain`、`media-turn-cancel`、`media-ui` 全部退出 0 |
| 全部 `test-agent-derived-*.mjs` | 22/22 退出 0；与上述 media 两项重叠，前三行共 38 个不同脚本 |
| 共同旧测试/覆盖守卫 | `capability-coverage`、`goal-catalog-scope`、`goal-w16f`、`image-edit-rework`、`codex-receipts`、`goal-context-size`、`group-reference-turn-guard` 均退出 0；其余 Agent 旧项见家族原报告 |
| `node scripts/test-capability-meta.mjs` | 55 项，退出 0；原 capability 目录及哈希未漂移 |
| `node scripts/test-local-mcp-processing.mjs` | 退出 0，处理参数、环境、费用审阅、防重和来源保护通过 |
| `node scripts/run-p13-integ.mjs --family=agent --no-cache` | 全速冷跑 226 passed / 70 failed / 0 cached / 0 notRun，退出 1，288374ms；294 个脚本加类型/构建共 296 项。70 项失败逐名等于 carried paid 记录的最终基线，新增失败 0 |
| `npx tsc --noEmit` | 根端实际独立执行，退出 0；npm 仅提示既有 store-dir 环境项将来不再支持 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-paidint/dist` | 根端实际执行，退出 0；保留现有大分块与静态/动态导入提示，产物未发布 |
| 全量 `--bundle-check` | 首轮 526 passed / 1 failed / 180 unsupported / 82 partial，退出 1，334240ms。唯一失败是 paid 编辑链路漏隔离新增媒体模块，修复后点名复查 1 passed / 0 failed、退出 0；合并视图 527 passed / 0 failed。没有第二次全量打包，unsupported/partial 不当作完整断言通过 |
| UI | paid 12 张、media 4 张截图，三主题与 360px 均退出 0；页面错误和外网请求均为 0。截图为真实组件＋离线内存夹具，非原生桌面/真实模型验收 |
| 格式与来源稳定 | `git diff --check` 退出 0；23 个本轮修改文件全部保留 CRLF。家族 `productUnchanged=true`、`oldEvidenceChanges=[]` |

逐项脚本、实际退出码、耗时、端口、SHA 与完整汇总在 [summary.json](summary.json)。完整驱动 JSON、所有运行日志和各专项 JSON 输出经无损 gzip 保留于 `archives/`；[report-archives.json](report-archives.json) 记录原字节数、压缩后 SHA 和逐份解压回读结果。保留首轮失败及定向复验，不覆盖成全量通过。

## 逐文件合并

下表列本轮 23 个实际修改文件；完整初始/最终 SHA 见 [changed-files.json](changed-files.json)。额外核对的 `derivedNodeHost.ts` 未产生本轮修改。

| 文件 | 合并方式 |
|---|---|
| `src/core/agentRuntime/bridge.ts` | 同时传递媒体侧完整 `sources`（含视频＋音频、多图，文字不当媒体文件读取）和付费侧协议、原模型图归属；事实读取范围包含媒体/人工及全部付费能力。保留来源、签名、提交和写回守卫。 |
| `src/core/agentRuntime/capabilityCoverage.ts` | 保留 audioGen/videoDub/sceneComposite 与 relight/multiAngle 的开放登记，删除对应旧排除；保留 mark 等“含人工步骤”说明。开放/排除 XOR 合同不变。 |
| `src/core/agentRuntime/derivedCapabilities/imageEdit.ts` | 旧五操作、mark、outpaint/inpaint/textEdit 同时登记。通用 schema 跳过付费专用操作再附加其 6 个分支，mark 仅 operation，所有操作的校验、费用、来源和交付门保留。 |
| `src/core/agentRuntime/derivedCapabilities/index.ts` | 保持主线旧四项＋media 三项顺序，再追加 relight/multiAngle，共 9 类。保留付费图片判定；audioGen 虽为 paid，输出不是 image，不进入图片请求记录路径。 |
| `src/core/agentRuntime/derivedOutputHost.ts` | 参数并集为 sources＋paidProtocol/paidOriginalAssets；保留全部来源及输出检查前后 SHA，音频无图片尺寸、视频真实尺寸分支；付费原图/唯一请求/定位检查写入事实时不被后续读取覆盖。 |
| `src/core/agentRuntime/derivedQuality.ts` | 音频证据必须没有 width/height，其他输出仍需真实正尺寸；在通用归属/SHA/必需检查后继续强制付费原请求及关键词定位一致。 |
| `src/core/agentRuntime/goalDeliveryEvidence.ts` | 保留 audio 类型、audioFacts/dubFacts 和付费图片检查说明。另按音频类型区分 paid inspection，避免把 audioGen 错写成“绘画模型处理”；不改交付候选归属或当前文件门。 |
| `src/core/agentRuntime/goalPlan.ts` | 同时保留明确禁止图片时拒绝付费图片任务，以及音频仅在明确禁止音频时排除的范围规则；旧免费派生规则和人工完成门不变。 |
| `src/core/agentRuntime/models.ts` | 先判断原 chat/image/video 三种节点，再判断付费图片和登记的 modelRole；保留音频无模型 blocked 路径、音频价格单位，增强的 modelId/imageModelId 一致性和会员槽、关键词识图模型锁及独立 API 预算。音频不继承助手的视频模型偏好。 |
| `src/core/canvasTask/derivedRunner.ts` | 浏览器允许范围取并集，保留 sceneComposite 多图 min/max 和付费 relight/multiAngle；资产按原路径或 assetUrl 匹配，保序、去重、归属、异常分类和写回检查保留。 |
| `src/core/derivedOutputFields.ts` | 同时登记 paidOriginalAssetIds 与 mediaExecution/mediaFacts/agentManualMedia/agentMarkApplied；不在其他宿主复制第二份输出字段表。 |
| `src/core/runner.ts` | strictRunners 同时保留媒体/人工节点和付费 policy 透传；mark 采用真实人工证明，付费 imageEdit 沿共用请求，音频/配音/合成原边界及费用防重不变。 |
| `src/modules/canvas/nodes/ImageEditNode.tsx` | 图标/标题含 mark 与三种付费操作；保留继续标记、人工等待提示，以及付费说明/详细记录/返回任务卡核对费用。原工具条和控件位置不变。 |
| `scripts/test-agent-derived-geometry.mjs` | 合并双方分支计数并分组精确校验，详见下节；原像素、尺寸和非法参数断言保留。 |
| `scripts/test-agent-goal-catalog-scope.mjs` | 双禁图片/视频仍允许 audioGen，显式禁音频才只剩三种文本任务；只禁图片和真实补答场景补 relight/multiAngle。原 schema/目录等价和本机纯文字范围不变。 |
| `scripts/test-agent-goal-w16f.mjs` | 双禁令列表同时补 videoDub/sceneComposite 与 relight/multiAngle；保留音频允许/拒绝及公共 dependency 的精确边界。 |
| `scripts/test-agent-image-edit-rework.mjs` | 自动合并无标记却重复拼接动态导入路径：media 的 Runtime resolveDir 与 paid 的根路径重写叠加。去掉根路径重写，沿真实相对 textRepairSources 导入；原 21 项断言不变。 |
| `scripts/test-agent-paid-edits-chain.mjs` | 去除旧 worker 专用端口限制，沿合法 QA 端口；为本付费图片链不执行的 derivedMedia/manualMedia 加明确抛错边界，避免意外加载原生/应用模块。原 119 项 schema→落图→runner→PNG→请求记录→证据→交付断言不变，独立执行及家族均退出 0。 |
| `scripts/test-agent-paid-edits.mjs` | 去除过时 2060–2079 专用范围，保留整数、合法端口及系统保留段拒绝。本轮由驱动分配 2180–2199；业务断言不变。 |
| `scripts/test-agent-paid-ui.mjs` | 同上，缺省 QA 端口改本轮范围内；三主题、360px、六节点、无页面/外网错误检查保留。 |
| `scripts/test-agent-media-ui.mjs` | 去除 2100–2119 旧 worker 范围并补整数/合法范围/保留段检查；原节点、问答、播放器、三主题和窄窗口断言保留。 |
| `scripts/fixtures/agent-paid-descriptors.json` | 完整快照增加 media 三项及 mark；原 paid 六类中只 imageEdit 的人工说明/操作枚举改变，原 21 个 schema 全部逐字节保留；新完整目录仍做精确全量序列化比较，不改成部分匹配。 |
| `docs/使用说明/MOMO创作助手-能力清单.md` | 同时保留“音频、配音与人工编辑”“本机 MCP”“付费图片编辑”三节，删掉已接入能力仍被列为待接入的旧说明。 |

`src/core/agentRuntime/derivedNodeHost.ts`：按用户要求核对无冲突自动合并，和进入工作区快照逐字节相同。事实读取依次处理 audio/videoDub、sceneComposite/mark、videoEnhance、relight/multiAngle、付费编辑及旧 cutout/hybrid/geometry；paidEdit 注入没有覆盖人工/媒体入口。该文件不计入本轮 23 个修改。

## 断言及快照调整理由

1. 几何 schema 总数精确为 **16=旧9＋mark1＋paid6**。分别锁定旧分支数量 crop2/resize2/gridSplit2/cutout1/hybrid2、mark 的唯一 operation 结构、付费三操作各2分支；拒绝自动 strokes 的原负例保留。不以总数掩盖任一边丢失。
2. catalog/w16f 的期望来自两边有意开放的能力并集。只有明确禁止音频才排除 audioGen；禁止图片仍拒绝 paid 图片，双禁令仍排除其他对应派生。无放宽未知字段、互斥、语义范围或交付门。
3. 完整描述快照仍严格序列化逐字节比较。更新前 registry 实际退出1，更新后退出0；根端独立核对原 imageEdit 15/15 分支、其余旧6个分支均逐字节相等，总派生分支21→25。具体计数和快照SHA见 [schema-contract.json](schema-contract.json)。旧 vectorize legacy 比较继续保留。
4. 四项浏览器测试的旧 worker 端口范围会拒绝本轮分配的2180–2199，故移除专用段，保留/加强通用整数、1024–65535和1761–1860拒绝校验；实际驱动仍只分配本任务范围。没有放宽任何产品断言。
5. paid 编辑链路首轮 bundle 失败源自新增媒体模块越过隔离边界，不是产品执行失败。用明确抛错桩隔离不在该用例执行的媒体/人工事实端口，未通过添加任意 loader 吞掉依赖。该专项实际119项通过，修后打包1/1通过。

## 基线比较与尚未验证

[family-comparison.json](family-comparison.json) 保存70个当前失败、实际错误摘要和日志SHA。paid携带的原家族报告为213通过/75失败；其README明确记载其中5项已修复复验，最终218通过/70失败。本次用完整携带名单扣除这5项后比较：**当前失败集合恰等于70项基线，没有新增或少报**。其中67项缺历史只读夹具，另外3项分别是 `dev-checkpoint` 的原项目标记、`reused-asset-delivery` 的原生脱敏配置快照、`video-duration-update` 的既有URL路径类型错误。没有制造历史夹具、放宽断言或修改预期失败/排除登记。

media README记录其初始71项基线和已修复的7项新增失败，但本工作区未带对应逐项JSON；不冒称对不存在的media旧清单逐项校验。本次media全部6项通过，所有现存失败都能在携带的paid最终基线中找到。主仓仍需补齐历史夹具后跑整套回归。

以下本轮未做，由 Claude 在主仓/沙箱外按原任务授权补验：

- 全家族完整回归与70个基线问题；当前worker只跑了Agent家族及两个指定外部专项。
- paid原README的六种真实目标（扩图、局部重绘、模型放大、改字、打光、多角度）：按原已选绘画/会员槽每目标一次，核对实际画面、原图保留、请求次数、关键词额外识图和未知结果不重投。详细原话及检查点见 [paid补验步骤](../paid/README.md)。
- media原README的缺音频模型阻塞、明确配置后的单次音频生成、替换/混音/取消、智能合成人工摆放、标记实际合并与追加；核对真实WebView2资产读取、音频听感、完整解码和原文件SHA。见 [media补验步骤](../media/README.md)。
- 原生桌面操作、真实GPU/ComfyUI/OCR/Python与真实媒体模型效果，均不由本轮离线结果代替。

## 证据与清理

本目录保存16张截图、汇总、逐文件说明、逐名失败比较及完整报告/日志压缩件，总量小于20MB。压缩均解压回读并校验原始SHA，没有把缓存命中、超时、跳过或部分打包计作执行成功。

清理前已核实本轮 `work/build-cache/p19-paidint` 的绝对边界、源码引用为0、链接点为0，完整证据均已复制并校验。随后自动审批在创建清理进程前以 `blocked by policy` 拒绝 `Remove-Item`，未给出更具体理由；没有删除或换工具/命令绕过。缓存保留659985356字节（629.4MiB），释放0字节；node_modules前后均27项，历史夹具和其他缓存未动。见 [cleanup.json](cleanup.json) 和 `summary.json.cleanup`。
