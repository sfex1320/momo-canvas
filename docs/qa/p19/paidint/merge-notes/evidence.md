# P19 paid/media 公共证据宿主合并记录

本次只使用内置文件与命令能力；未调用外部编码服务、另起 Codex CLI、递归派发或安装依赖。读过根 AGENTS.md、P19 paid/media/derived README 及相关公共调用点。生产写入限定在分配的四个文件；其中实际改动三个冲突文件，derivedNodeHost.ts 仅审查，和 initial 快照逐字节相同。TEMP/TMP/TMPDIR 均显式设为当前工作区 work/build-cache/p19-paidint/evidence。

## 逐文件合并

- `derivedOutputHost.ts`：审核参数同时保留媒体侧 `sources?: string[]` 和付费侧 `paidProtocol`、`paidOriginalAssets`。保留全来源及全部最终输出在内容检查前后的 SHA-256 校验，保留音频不读取图片宽高以及视频真实解码尺寸分支。付费图片路径继续强制唯一原图归属、原绘画请求恰好一次且 done、原图收录、Codex 原图来源字段及关键词定位原回执；事实读取使用对象合并，不能覆盖刚写入的 paidRequest。原 attempt/签名/检查门均不变。
- `derivedQuality.ts`：资产有效性采用媒体侧条件，audio 的 width/height 必须不存在，其他输出仍必须实际正宽高；资产 SHA、类型、attempt/task 归属和去重不变。在该通用门之后保留付费侧完整 paidRequest 校验：通过 derived-paid-request、唯一原图、原请求 ID 与原图 ID 一致、关键词定位状态/模型/ID 同源。未放宽必需检查或失败检查处理。
- `goalDeliveryEvidence.ts`：以媒体侧完整候选为基础保留 audio 媒体种类、audioFacts、dubFacts，并合入付费侧关于确定性检查和真实画面验收的说明。候选的 task/attempt/asset 归属、当前输入输出指纹、真实文件 SHA、checksFingerprint 和完整检查投影均不改。
- `derivedNodeHost.ts`：无显式冲突，已核对自动合并。readAgentNewDerivedFacts 先分派 audioGen/videoDub、sceneComposite/mark、videoEnhance，再分派 relight/multiAngle 和付费 imageEdit，最后保留 cutout/hybrid/geometry。媒体和人工检查收到完整 node.data，付费路径收到冻结参数与原事实。PaidImageEditOptions 为纯类型导入，运行时 paidEdit 注入和单来源图片/视频处理器限制保持。该文件未再修改。

## 隐性问题与边界复核

- audioGen 的 costClass 同样是 paid。直接照搬付费侧 inspection 三元式会把音频称为“绘画模型处理”并描述图片尺寸与编辑区域。现对 paid 音频保留准确说明：已选音频模型，检查格式、完整解码、时长与来源，声音内容和听感仍需实际验收；图片付费说明原样保留。这是唯一超出机械冲突拼接的修正。
- 已只读核对 bridge 同时传入全部 sources 与付费原图/协议，isAgentPaidImageTask 还要求 outputKind=image，因此付费音频不会误套图片原请求门。文字来源不作为媒体文件 fetch（agentDerivedSourcePaths 对 text 返回空数组），仍由原任务签名绑定。
- 已只读核对人工 facts 在检查前后复核全部源图片 SHA、来源节点绑定、人工记录、合成布局签名及输出尺寸/字节。公共宿主的全来源 SHA 门仍叠加保留，不用单一背景替代素材证明。
- 已只读核对 S3 重新调用同一事实宿主：视频配音先核对唯一视频和音频来源，媒体/人工/付费分派未相互吞掉。未知防重、预算、来源冻结的执行实现不在本轮白名单内，未修改。

## 验证状态

- 按协调者要求尚未跑任何测试、类型检查或构建，等待共享依赖和后续测试安排。不能据此宣称业务已验收。
- 只做差异与格式核验：四文件没有冲突标记，原 CRLF 保留（lone LF=0）；`git diff --check -- <四文件>` 退出 0。
- 建议后续覆盖：derived-output-host/evidence/output-signature、media-integration/offline-chain/manual-media、三项 paid *-chain，以及 goal media evidence/S3 的正反来源路径。具体执行由 root 安排。
- 界面无变化：本次仅合并后台证据宿主与交付事实说明，沿用 paid/media 已有节点入口和结果展示。未提交、推送或清理共享文件。

## 当前文件指纹

| 文件 | SHA-256 | 字节 | CRLF | 与 initial 相同 |
|---|---|---:|---:|---|
| `src/core/agentRuntime/derivedOutputHost.ts` | `ba7d1a7e3fe12b1024d6353fc45573dcb4a51dfc3e5028937d94ae4f1c5e2d6b` | 7397 | 54 | 否 |
| `src/core/agentRuntime/derivedQuality.ts` | `06eb6400274c1d0f957a1f80ebc71f69040f311b320d8994af83929b8c0a7fed` | 6567 | 49 | 否 |
| `src/core/agentRuntime/goalDeliveryEvidence.ts` | `f038cf05782f06c45ba05fd8e523d1607e85c293fbf2e57ade32603f4298f9bc` | 17377 | 113 | 否 |
| `src/core/agentRuntime/derivedNodeHost.ts` | `91fd19e2726acf17632adf2464db774604e5716bd0dd8193df3d429e4145ba0e` | 9183 | 85 | 是 |
