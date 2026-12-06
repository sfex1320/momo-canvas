# ux-d：nodeEdit 之外的编辑成品收录核查

核查依据为本工作区实际代码，未调用真实模型或本机 ComfyUI。`nodeEdit.ts` 内的裁剪、宫格、分镜、尺寸、去噪、标记和付费编辑由主 worker 的表补齐。本表的「之前」指本轮修改前。

| 操作 / 实际落点 | 之前 | 本轮后 | `model` 标签 | `prompt` 标签 | 成组情况 |
| --- | --- | --- | --- | --- | --- |
| 背景修复，新下游图片；`backgroundRepairRuntime.applyBackgroundRepair` | 已收录 | 保留，新增实际字节去重、来源和成功悬停说明 | `背景修复 · 纯色/线性渐变/径向渐变/柔光曲面`，按真实拟合结果 | 原为报告详情；现在为源节点名或提示词 + 报告详情 | 单张，不分组 |
| 背景修复，图层组成员「替换该图层」；同上 | 已收录 | 保留，仍为同一步可撤销写回；原资产保留 | 同上 | 同上 | 单张，不分组 |
| 本地放大；`runner.runEnhanceLocal` | 已收录，**仅生产门禁通过时** | 未改此既有合同；警告/失败图片留在节点，允许手动保存 | 实际本地主模型 `main.model.displayName` | `超清放大 宽×高` | 单张，不分组 |
| VOSR 超分；`runner.runEnhanceVosrNode` | 已收录 | 保留，菜单 worker 同步当前显示名 | `VOSR 2.0`；实际应用皮肤质感时为 `VOSR 2.0 + FaceUpDAT 皮肤质感（轻/中）` | 当前 `VOSR 超分 宽×高`；旧成品原标签不改 | 单张，不分组 |
| 矢量放大；`runner.runEnhanceLocal` 的 `vector` 分支 | 已收录 PNG 与 SVG | 保留 | `本地矢量` | `矢量放大 宽×高` | 同一 `enhance-随机ID`；`png` / `svg`，PNG 封面；本轮不改既有随机批次 |
| 分区放大（实验）；同上 `hybrid` 分支 | 已收录，**仅生产门禁通过时** | 保留 | 实际本地主模型名 | `分区放大 宽×高` | 单张，不分组 |
| 模型重绘；同上 `model` 分支 | 已收录 | 保留 | 实际绘画模型 `card.model` | `模型重绘 · 增强侧重 · 宽×高` | 单张，不分组 |
| 模型重绘接本地放大；同上接续分支 | 已收录，**仅最终生产门禁通过时** | 保留 | `绘画模型 → 本地主模型名` | `模型重绘 → 本地放大 宽×高` | 单张，不分组 |
| SeedVR2 图片增强 | 历史实现曾收录，但新入口已下架，重跑被拦 | 保留历史成品、标签和兼容读取，不恢复图片入口 | 历史 `SeedVR2 · 实际DIT模型` | 历史 `SeedVR2 增强 宽×高（生成式模型，可能改动细节）` | 历史单张 |
| 关键词抠图；`SemanticCutoutCard.adopt` | 已收录，但缺 `boardId` / `nodeId`，未接失败处理 | 采用为图片节点后收录，预览不收录；补画布与节点归属、内容去重和所有权守卫 | 之前 `视觉定位 + SAM 2.1`；新收录 `关键词抠图` | 之前 `关键词抠图：关键词`；新为 `源节点名/提示词 · 关键词抠图 · 关键词 · 透明抠图` | 单张，不分组 |
| 旧智能矢量 SVG；`runner.runVectorize`、`EditPanels` | **不自动收录**；明确保留「收入资产库」按钮 | 保留此显式产品合同；不是遗漏的 PNG 成品 | 手动 `VTracer 智能矢量` | 手动入口未提供 prompt | SVG 单张，矢量分类 |
| 现代矢量重建候选；`VectorRebuildPanel.collectSmart` | SVG 手动收录；候选预览不自动进图片库 | 保留候选审阅和 SVG 手动入口 | `VTracer 智能矢量` | 手动入口未提供 prompt | SVG 单张，矢量分类 |
| 矢量重建「替换原图」或「输出为新节点」；`vectorRebuild/apply.ts` | **应用后的 PNG 未收录** | 补已提交 PNG 自动收录、生成节点当前结果槽支持、失败不影响应用；原资产保留 | `矢量重建` | `源节点名/提示词 · 矢量重建 · 矢量重建结果` | 单张，不分组 |
| 拆件内的单件矢量「应用到拆件」 | 只变草稿的已选候选，没有新的画布图片 | 保留；随后「组装到画布」时收录真实输出成员 | 组装时 `拆件组装` | 组装时来源 + 操作 + 成员名 | 随组装成组 |
| 智能合成「更新输出」；`sceneComposite/runtime.ts` | 已收录 | 保留 | `本地合成` | 最终摆放融合提示词；视觉描述失败时为实际位置与贴合规则说明 | 单张，不分组 |
| 智能合成中的背景融合；`sceneComposite/fusion.ts` | 已收录 | 保留，属于独立模型产物 | 实际绘画模型 `card.model` | 实际融合提示词 | 单张，不分组 |
| 拆件单件：原像素提取 / 蒙版 / 文字透明底 / 模型原始图；`quickElements.storeImage` | 已收录（模型原图即便之后任务终止仍按原画布保留，这是已有付费证据合同） | 保留 | 模型原始图为 `card.model`；本地提取、蒙版、文字空底未提供 model | 模型原始图为真实重绘提示词；本地分支未提供 prompt；操作体现在资产 name | 同 `job.id`，`attempt:item:crop/raw/clean/mask/text-only` 等槽位；旧逻辑每轮 attempt 独立 |
| 拆件「原位组装到画布」和更新同一组；`partsAssembly.assembleParts` | **组装成品成员未收录**（单件上一步原素材已有收录，但文字层、选定矢量和最终成员可能不同） | 补已提交的可见图层成员收录，不为图库额外重渲整幅 4K；组装结果更新沿用同槽位替换 | `拆件组装` | `总稿名 · 拆件组装 · 成员名` | `parts-assembly-画布ID-jobID`，槽位为稳定 itemId / `item::text::textId` / `__background__`；第一张封面 |
| 拆件导出 PNG 素材包 / PSD / TIFF / PDF / SVG | 用户选择文件或浏览器下载；非新的画布图片节点 | 保留原导出行为；组装到画布的图片成员已由上一行自动收录 | 不新增文件导出资产 | 不新增文件导出资产 | 不新增分组 |

设置核查：`SaveTab.tsx` 的「自动保存」只控制另存磁盘文件，与资产库分开；未发现资产库自动收录开关，本轮未新增开关。新收录成功在 `reportDetail` 写「已存入资产库」，不额外弹窗。

## 代码与范围

- `src/core/localEditLandingAssets.ts`：已提交图片的统一收录桥，读取真实 `nodeMainImage`，显式 `boardId`，opt-in SHA 去重，stable group/slot，收录过程中再次检查所有权；失败进 `pushError`。
- `src/core/partsAssembly.ts`：提交成功后收录真实组成员；不额外做整幅合成，组装本身不依赖收录成功。
- `src/core/vectorRebuild/apply.ts`：替换和新建图片后收录 PNG；支持原来就能应用的 image/imageGen/enhanceLocal 等结果槽；SVG 仍按原合同手动收录。
- `src/modules/canvas/SemanticCutoutCard.tsx`：采用前复核当前源，调用同一桥；预览阶段不收录，成品具备正确画布与节点归属。
- `src/core/backgroundRepairRuntime.ts`：既有收录补内容去重、来源文字与成功悬停说明。
- 测试边界更新：纯指纹/导出测试显式隔离新收录执行边界，避免拉入真实持久化、Agent skill seeds 和模型模块；行为断言不删减。

## 验证

所有下列命令均在本工作区执行。缓存/证据位于 `work/build-cache/ux-d/`，真实服务与真实模型调用次数为 0。

| 命令 | 结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| `node scripts/test-local-edit-landing-assets.mjs` | 9 项通过：标签、来源、归属、分组/封面、稳定重做槽位、取消/失权、失败非致命、真实生成节点主图读取、真实组装提交/重做 | 0 | `landing-assets/results.json` |
| `node scripts/test-background-repair-runtime.mjs` | 21 项通过，新增内容去重/source 断言；保留新节点、原位、撤销与取消守卫全部覆盖 | 0 | `background-runtime.log`、`background-runtime/` |
| `node scripts/test-vector-rebuild-lifecycle.mjs` | 通过，增加已应用 PNG 收录、imageGen/enhanceLocal 结果槽、收录失败不影响应用；原迟到/CAS/取消/撤销覆盖保留 | 0 | `vector-lifecycle.log`、`vector-lifecycle/review-core-assets-final-results.json` |
| `node scripts/test-semantic-cutout-flow.mjs` | 通过，真实 React 采用按钮验证元数据及成功说明；预览不收录；三主题和窄屏均无浏览器异常 | 0 | `cutout-flow.log`、`cutout-flow/flow.json` |
| `node scripts/test-parts-assemble.mjs` | 13 项通过 | 0 | `parts-assemble.log` |
| `node scripts/test-parts-fingerprint.mjs` | 11 项通过 | 0 | `parts-fingerprint.log` |
| `node scripts/test-parts-export.mjs` | 35 组通过；导出编码/文字/层次合同保持，收录由独立用例验证 | 0 | `parts-export.log`、`parts-export/` |
| `node scripts/test-parts-cross-origin.mjs` | 17 项通过，data/blob 与跨源像素读取合同保持；双端口 1778 / 1779 | 0 | `parts-cross-origin.log`、`parts-cross-origin/` |

开发中首次 `test-parts-assemble` 失败为测试宿主遗漏新动态收录边界，导致实际 Agent skill 的 `?raw` 文件进入纯函数 bundle；现已补显式执行边界替身并通过。没有放宽产品校验或测试阈值。

## 已有产品边界 / 待定项

1. 智能矢量 SVG 的自动收录被原代码明确关闭；本轮保留手动矢量入库，仅补「应用 PNG」收录。避免把尚未审阅的候选自动视为成品。
2. 本地/分区/模型接本地放大的生产门禁失败结果保留在节点但不自动收录；本轮保留。用户仍可通过手动保存入口保留图片。
3. 智能合成输出原实现先收录再发布持久地址，桌面版收录失败会令更新输出失败；该流程本来已经收录，本轮未改这一既有持久化合同，交主协调者判断后续行为调整。
4. 本轮未验证真实 GPU、ComfyUI、付费模型、原生桌面应用及 Photoshop/Illustrator 回开。
