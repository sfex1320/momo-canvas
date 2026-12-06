# LibTV 与 MOMO 调研报告

2026-12-05 · 本机 LibTV Desktop 1.0.10 · MOMO 主仓 0.8.2 工作区

## 建议先做的事

1. **把项目提到画布上面。** 一个项目可以放多张画布、一份共享素材清单和一套或多套分镜。项目首页默认进素材与分镜，画布承担需要看全链路和自定义连线的工作。
2. **给创作助手接上项目和交付。** 首条完整流程做成「导入剧本 → 审阅分镜 → 批量粗剪 → 交给剪辑软件 → 分享成品」。复用导演台的分段、候选镜头、时间线、渲染和工程导出，再补普通项目的入口和结果回收。
3. **保留桌面黄金版作为保真超分基线，照片另测 Kandinsky ImageSR 2.0。** 位图转 SVG 先保持 MOMO 的结构化重建，用 Recraft Vectorizer Pro、VTracer 做对照。已有 SVG 转图片继续走高分辨率渲染，桌面已经使用 resvg。

## 一、LibTV 是怎么创建项目、画布和故事板的

### 两张截图展示的是什么

LibTV 产品入口叫「故事板」，里面的页面标题叫「项目素材」。图 2 显示分类素材总览，图 1 是点开其中一个文本节点后的详情。左右两图里的「文本节点 2」和「图片节点 1」对应画布节点，待确认占位也是卡片的一种状态。页面同时加载画布节点、剧本节点和项目文件卡片。它提供名称搜索、分类过滤、详情、定位、引用到对话和批量导出。故事板源码还区分剧本生成的分镜组与单独建立的图片分镜网格。

### 用户操作路径

| 用户操作 | 本机安装包能确认的行为 |
| --- | --- |
| 新建项目 | 客户端创建逻辑一次接收项目空间和首张画布的草稿，含节点及连接状态。路由分别保留项目空间和当前画布标识。 |
| 在项目里添加画布 | 截图上方「画布 1」旁的 `+` 进入同一项目的新建画布逻辑。使用当前 `workspaceId` 创建，成功后用新画布的数据切换。画布列表支持切换、重命名、复制、删除，并至少保留一张。 |
| 打开故事板 | 视图切换器提供「工作流／故事板」。切换只更新视图状态和选中项，沿用同一画布节点与连接。底部「返回节点画布」切回工作流。 |
| 在故事板里加素材 | 「项目素材」栏的 `+` 可以从资产库取素材，具备上传入口时也能多选本地图片、视频、音频。项目文件条目可以由项目空间加载。空文本或空绘画节点的一键创建入口，本轮只确认了画布节点可以在故事板显示和编辑。 |
| 在故事板里改内容 | 节点详情读原节点 ID。部分详情操作直接调用画布节点的更新、复制和删除处理，布局可以单独折叠或重排。用户可以通过素材卡片、详情和对话完成不少操作，再到工作流检查引用和依赖。 |

**对 MOMO 最有价值的点**是保留同一份节点身份，为用户提供可以直接编辑的卡片和详情。LibTV 故事板的数据组合含当前画布节点和项目空间文件。本轮没有证据表明它会自动把项目里所有画布的节点平铺成一个列表，MOMO 可以明确提供「当前画布／整个项目」两个筛选。

### 桌面功能一览

| 能力 | 调研发现 |
| --- | --- |
| 创作 | 节点工作流、参考素材、文图视频生成、剧本和分镜组、故事板视图。 |
| 本地素材 | 官网列出本地及 NAS 文件夹直连。本机代码能确认项目文件索引、文本详情和 Agent 素材入口。 |
| 剪辑 | 本机带独立剪辑界面、媒体服务、FFmpeg、FFprobe 和 MLT 动态库。官网列出加字幕、去水词和专业导出。待用真实样片验证自动剪辑效果。 |
| 软件联动 | 欢迎页的浏览器、Blender、DaVinci、读本地剧本是会话预设。安装包还包含桌面操作驱动、隔离执行组件和本地技能，找到随包的 Blender、飞书、ComfyUI。DaVinci 精剪效果和具体执行路径需要真实连通后验证。 |
| 分享和外部 Agent | 客户端有画布分享及对话分享路由，项目创建逻辑中有读取、编辑、发布、分享等权限数据。官方对外提供 Plugin 和会话 Skill，可创建会话、查结果和获取对应的画布链接。 |

来源：[LibTV 桌面端](https://www.liblib.tv/desktop) · [LibTV 官方 Plugin](https://www.liblib.tv/plugin) · [官方插件仓库](https://github.com/liblib-ai/marketplace) · [官方会话 Skill](https://github.com/libtv-labs/libtv-skills/blob/main/skills/libtv-skill/SKILL.md)。

### 本机代码证据

安装路径 `G:/LibTV/LibTV Desktop/resources/`，分析了 `app.asar` 的 Electron 主进程、预加载和无界面画布 worker，以及 `liblibtv/prod/apps/liblibtv` 中随包的 Next.js 服务端产物和浏览器模块。原始可读工程源码、可用 source map 和线上服务端内部没有获得。以下是已安装的发布版文件，可按文件名和符号复查。

| 本机文件 | 核查位置 |
| --- | --- |
| `app.asar` | `package.json` 版本 `1.0.10`。`main/canvas-headless-bundle.cjs` 与桌面主进程代码可见本地工具与画布任务边界，`preload/product.js` 是界面与宿主之间的桥接层。SHA-256 `21c99c0471b23a34e863498f41784c8969c0a47f86a61e676fff2baa73841577`。 |
| `build/server/chunks/ssr/*canvasCreateWithSpace*.js` | 同时处理项目空间和项目草稿，创建后路由保留 `spaceId` 和 `projectId`。这里的路由 `projectId` 对应当前画布 UUID，不能按字面理解成上层项目空间。 |
| `public/_next/static/chunks/1em80_kb9v-u7.js` | `switchWorkspaceCanvas`、`workspaceCanvasLimit`、创建及画布列表逻辑。SHA-256 前缀 `70cd9f89ad79b6fd`。 |
| `public/_next/static/chunks/1ldn3lltj0h2i.js` | `setAssetBoardMode` 用现有节点、连接与选区切换并保存模式。SHA-256 前缀 `91d1c256fbd6166e`。 |
| `public/_next/static/chunks/20nz7m1ykukv4.js` | 故事板总览、项目文件和剧本卡片聚合、`storyboardAddMaterial`、`updateNodeDataUser`、`sourceScriptNodeId`、`standaloneStoryboardImageGrid`、工作流切换。SHA-256 前缀 `d208d5b35969f1d9`。 |
| `public/_next/static/chunks/0qygzqgzcv_yt.js` | 本地助手的浏览器、Blender、DaVinci、剧本预设。`video-editor/`、`media-runtime/`、`canda/marketplaces/` 提供独立的桌面运行证据。 |

## 二、MOMO 怎么改成项目优先

目前 `BoardMeta` 只有画布自身身份，没有上层项目。`DirectorProject` 按 `boardId + nodeId` 唯一创建，画布节点删除与导演台归档还存在联动。MOMO 已有实验工作台「项目素材」、导演台资产库过滤、目录绑定和项目包导入，几处各有作用域。直接把多个画布挂到现有导演台项目，会触及这些绑定和历史任务的结果回写。 [画布存储](../../src/core/stores/boardStore.ts) · [导演台存储](../../src/core/stores/directorStore.ts) · [画布与导演台类型](../../src/core/types.ts) · [工作台项目素材](../../src/modules/workbench/ExperimentalWorkbench.tsx) · [项目目录绑定](../../src/core/studio/projectWorkspace.ts)。

```mermaid
flowchart LR
    P[创作项目] --> A[共享素材]
    P --> B[多张画布]
    P --> S[导演台分镜与时间线]
    B --> N[原节点与依赖]
    S --> T[镜头与采用版本]
    A --> V[素材与故事板页面]
    N --> V
    T --> V
    V --> E[编辑与批量操作]
```

建议新增轻量「创作项目」记录，挂接画布 ID、导演台项目 ID、素材引用和用户上次访问的位置。旧画布首次迁移各自归到同名项目，保留原画布、节点、导演台和任务 ID。先做可恢复的归档和明确的画布移动操作。项目素材可以被多张画布引用。素材加入页面时，界面显示目标画布及用法，引用生成时复用现有的输入、撤销和结果回写链路。

故事板建议提供「项目素材」和「分镜」两种密度。前者像截图一样管理文本、角色、场景、道具、各类媒体，后者按场与镜显示镜号、描述、时长、参考、生成版本和采用状态。MOMO 的导演台已经有分段、Take 和采用版本，故事板从其读取和编辑。普通节点卡片以 `boardId + nodeId` 回到原节点。镜头排序更新分镜与时间线，只在用户明确排版时改画布坐标。用户选择「参考图」「上个镜头尾帧」「脚本」时，界面替用户建立对应引用，必要时可以移除或定位原节点。

首版验收用一部三场戏的项目跑完整流程。新建「剧本分镜」「角色与场景」「镜头生成」三张画布，共用角色资产。从两种视图改同一内容、排序一场镜头、生成前查看引用、跨画布接收后台结果。重启后检查最近位置、排序、采用版本、任务和归档恢复。旧数据、多人项目权限隔离及跨标签页编辑冲突分别纳入桌面与 NAS 验收。

## 三、超分与矢量候选

### 图片超分

| 路线 | 现有证据与建议 |
| --- | --- |
| MOMO 桌面 PULSE + FFDNet 黄金版 | 主仓有 PULSE 4× ONNX 约 2.49 MB，FFDNet 约 3.41 MB，按噪声门控做结构保护去噪和防色带。历史报告中，111/111 干净输入的新旧 PULSE 输出逐字节一致，整图高频保持中位 95.19%，双核 CPU 1K→4K 中位 10.99 秒、306.5 MB。继续作文字、渐变、图形、弱纹理的默认保真基线。这里的「逐字节一致」对比的是新旧处理输出。 [黄金版交接](../architecture/sr-v041-cloud-handoff.md) · [权重及署名](../../models/THIRD_PARTY_MODELS.txt) |
| MOMO VOSR 2.0 + 可选 FaceUpDAT | 已有 ComfyUI 接入，模型按 2–4 倍运行，再对齐目标尺寸和原图 Alpha。FaceUpDAT 是局部人像纹理回贴，适合与候选做肖像对比。官方 VOSR 2.0 为单步 1.4B，项目代码 Apache-2.0，精确权重及依赖资产需核对发布页条款。工作区模型登记和文件可查，本轮未证明实际正在使用的 ComfyUI 有可运行的 VOSR 权重。 [MOMO VOSR 入口](../../src/core/enhanceVosr.ts) · [MOMO 模型登记](../../src/core/localModelRegistry.ts) · [VOSR 官方仓库](https://github.com/cswry/VOSR) |
| Kandinsky ImageSR 2.0 | **首选新增对照。** 同一套模型支持 1× 修复、2× 和 4×，官方代码及权重 MIT，附带的 VAE 来自 Apache-2.0 发布版。官方有 ComfyUI 接入和多种量化，带可调修复强度，适合低清照片。作者公布的 H100 延时只用于了解量级，本机确认是 RTX 5090 约 32 GB 显存，仍须实测冷启动、端到端用时、峰值显存、文字与人脸变化。 [作者仓库](https://github.com/kandinskylab/kandinsky-image-sr) · [官方模型卡](https://huggingface.co/kandinskylab/Kandinsky-ImageSR-2.0) |
| Real-ESRGAN 与 SwinIR | Real-ESRGAN 可作为轻量或动漫基准，SwinIR 可作为保真对照。MOMO 已有两张裁片的历史实跑，书法轻去噪加 SwinIR 字形 IoU 98.72%，SeedVR2 为 98.44%。人像中 SeedVR2 恢复更多参考边缘，也加了更多不匹配边缘。这组证据只适用于两张合成退化裁片。 [Real-ESRGAN](https://github.com/xinntao/Real-ESRGAN) · [SwinIR](https://github.com/JingyunLiang/SwinIR) · [本机同图对照](../../work/agent-runs/nov28-srcompare/README.md) |
| SeedVR2、DreamSR 与 Topaz Gigapixel | SeedVR2 继续以现有视频路线为主，MOMO 当前图片入口已停用。DreamSR 是高分辨率研究候选，等可复核权重及本机成本明确再加入。Topaz Gigapixel 适合作外部商业视觉参照，其保真与生成式档分别用同图对照。 [SeedVR2](https://github.com/IceClear/SeedVR2) · [DreamSR 论文](https://openaccess.thecvf.com/content/CVPR2026/html/Dong_DreamSR_Towards_Ultra-High-Resolution_Image_Super-Resolution_via_a_Receptive-Field_Enhanced_Diffusion_Transformer_CVPR_2026_paper.html) · [Topaz 产品页](https://www.topazlabs.com/topaz-gigapixel) |

视频超分单独比较。Kandinsky 6.0 Video SR 2.0 已发布两步 Q8_0 变体，官方标注权重组合约 12.3 GB，这个数字不等于运行显存。它是现有 SeedVR2 视频节点的后续对照候选。以人脸特写、平移、硬切、细字幕和透明合成前素材核对闪烁、运动边缘、色彩、帧数、时长与原声。Topaz Video Starlight Mini 可作商业画质对照。 [Kandinsky 视频超分](https://github.com/kandinskylab/kandinsky-video-sr) · [Topaz Starlight Mini](https://docs.topazlabs.com/topaz-video/project-starlight-series/starlight-mini)。

**NAS 基线已经发现差异。** 代码、模型登记和镜像目录有黄金版的部分共享内容。实际 `local_upscale` 路由调用 `processor_image.rs` 的噪声检测、抑纹、重采样、去色带，默认后端是 CPU 重采样。本轮在算力桥源码中没有找到替换该默认后端的注册，也没有找到这条路由执行 PULSE 或 FFDNet 的调用。桌面 `sr::run_core` 有这两个模型的推理逻辑。因此历史桌面数据只用于桌面基线，NAS 当前交付结果需单独测量。新版进入产品前，应先收敛两边的运行路径、可用性和结果摘要，再按项目约定编译和全测算力桥，校对 NAS 模型镜像、嵌入资源与平台路由。 [桌面 SR](../../src-tauri/src/sr.rs) · [算力桥](../../apps/local-bridge/src/processor_image.rs) · [NAS 模型镜像](../../apps/nas-server/storage/mirrors.mjs) · [双端契约](../architecture/cloud-sync-and-runtime-spec.md)。

### 矢量与图像的三个入口

| 目标 | 现状与候选 |
| --- | --- |
| **SVG → PNG** | 属于确定性渲染。桌面已有 resvg。本轮测试覆盖浏览器渲染的透明、渐变和目标尺寸，也隔离验证了桌面导出入口。升级要提高两端的字体、色彩、Alpha 和导出尺寸一致性。保持 SVG 一份，图像输出按指定像素或印刷尺寸派生。位图嵌入、字体缺失和不支持的 SVG 特性应在导出前提示。 [桌面导出代码](../../src-tauri/src/export.rs) · [resvg](https://github.com/linebender/resvg) |
| **图片 → 可编辑 SVG** | MOMO 已有 VTracer 0.6.5、结构化重建、文字与几何处理，算力桥的 `vectorize_image` 走默认 VTracer。建议把 Recraft Vectorizer Pro 当远程候选，VTracer 官方开源版本当本地基准。都需用真实稿核对曲线、拐角、字体、渐变、色阶和导出后可编辑性。旧 VTracer 实跑已经出现整图像素误差很低、文字和渐变结构仍失真的情况。 [MOMO 结构化矢量](../../src/core/vectorRebuild/runner.ts) · [算力桥矢量](../../apps/local-bridge/src/processor_image.rs) · [上轮实测](./2026-11-15-open-ai-canvas.md) · [Recraft Vectorizer Pro](https://www.recraft.ai/blog/vectorizer-pro) · [VTracer](https://github.com/visioncortex/vtracer) |
| **矢量作参考生成位图，或文字生成 SVG** | 前者可走已有图像重绘，用安全渲染后的矢量作为参考，同时保留原 SVG 和可见偏差。后者可对比 MOMO 的「直接绘制矢量」与 Recraft V4.1 Vector。评估能否改字、分组和回开，两者都适合创作候选。 [MOMO 直接绘制矢量](../../src/core/assistantSvgDraw.ts) · [Recraft API 型号](https://www.recraft.ai/pricing?tab=api) |

模型验收建议用同一份像素输入、同一目标尺寸、固定种子和盲评。保留干净对照和真实退化图，覆盖中文小字、Logo 直曲线、海报渐变、透明边缘、人像皮肤和模糊照片。PSNR、SSIM、边缘误差和耗时负责定位差异，字形、五官、品牌色和源图结构逐项人工判定。对照先做 PULSE 黄金版、VOSR 2.0、Kandinsky 低强度和默认强度，再决定是否扩大候选。位图转 SVG 增加真文本比例、路径数量、梯度与 Alpha、字体替换、导入 Illustrator 或 CorelDRAW 后的可编辑性。商用接入前核对具体代码、权重、插件和依赖的版本、授权、哈希及分发方式。

## 四、智能助手的缺口和优先级

| 场景 | MOMO 已有 | 优先补齐 |
| --- | --- | --- |
| 读取本地剧本、分镜和素材 | 助手能拖入 TXT、Markdown、CSV/TSV、JSON、字幕，能读本地路径、目录清单和部分文字摘录。单条资料摘录上限 8,000 字符。导演台支持剧本导入、目录绑定和分段。 | 从项目内选定文件或目录，提供可审阅的「导入为剧本／生成分镜草稿」。给每镜保留章、场、原文位置和时长来源，重导时预览变更。先复用现有文本和 H3 项目包，再扩展 DOCX、含文本 PDF 与分镜表的结构化读取。 |
| 批量粗剪 | 剪切、合并、抽帧、配音，导演台时间线、原生 FFmpeg MP4、字幕及 Premiere/剪映交接。已有 `director.set_clip_time_map` 和批量**生成**能力。 | 对用户指定的本地素材或项目镜头建立批量剪辑清单，解析时长、帧率、音轨，给出去黑场、去静音、排序、去重、压缩和字幕建议。用户审阅后生成时间线与预览，用现有渲染器出片，失败可按条目重跑。镜头检测、语音分段给出可修改切点。 [FFmpeg 滤镜](https://ffmpeg.org/ffmpeg-filters.html) · [PySceneDetect](https://www.scenedetect.com/docs/latest/cli) |
| 打开工具接着做 | 已有本机浏览器、Windows、Blender 和 DaVinci MCP 接入入口。DaVinci 配置当前允许的主要是读项目、时间线和素材池。 | 项目里显示可用工具和能做的操作。先做「打开导出目录／用已配置剪辑器打开交接内容」，验证 DaVinci 实际导入并能保持媒体链接，再扩展为结构化的时间线写入。Blender 可以把站位和运镜交成可继续编辑的预演工程。 [MOMO MCP 宿主与动作](../../src/core/services/localMcpHosts.ts) · [DaVinci Resolve 21.1 手册](https://documents.blackmagicdesign.com/UserManuals/DaVinci_Resolve_21.1_Reference_Manual.pdf) |
| 分享和结果回收 | MOMO 已有成片、工程和素材包，外部工具有参数审阅。 | 提供「打开」「生成交接包」「准备分享」三个动作。NAS 分享以项目权限、选定文件和有效期为准。通过飞书之类的连接器发送，先显示接收方、文件与链接权限。外部工具的结果写回原项目，附上执行结果、产物位置和失败原因。 |

MOMO 助手当前的缺口集中在**项目级上下文、批量剪辑入口和外部工具交接**。Agent 已有规划、任务记录、预算与恢复，导演台有项目摘要、分镜状态、片段时间映射、批量生成和渲染。可在 `capability` 登记现有流程的项目级入口，让 Agent 从已批准素材中读取、形成草案、按任务执行，然后用产物回读确认。批量剪辑的稳定执行可复用 FFmpeg，剪辑软件接手可从现有 Premiere XML 和剪映交付包起步。 [能力登记](../../src/core/capability/builtin.ts) · [助手资料入口](../../src/platform/assistantSources.ts) · [导演台导入](../../src/core/studio/dropImport.ts) · [剪辑与成片](../../src/core/directorRender.ts) · [交接导出](../../src/core/studio/editingExport.ts)。

建议分三次交付。第一轮做项目、画布、素材和可编辑故事板，完整复核旧数据迁移。第二轮把剧本导入和粗剪接到项目助手，形成「有来源的镜头草稿 → 可复核时间线 → 可重新编辑的交付包」。第三轮接实机 DaVinci／Blender 和分享，测试取消、断线、素材缺失和误写到其他项目的路径。桌面走本机工具，NAS 的本地文件通过用户选择或已配对的算力桥进入项目，服务端校验权限，成品和任务状态使用同一套业务字段。当前浏览器降级分支和原生时间映射、工程包存在能力差异，NAS 要获得同等功能需接共享的原生剪辑执行链。

## 五、本轮验证

| 已运行的检查 | 结果 |
| --- | --- |
| `scripts/test-agent-storyboard-planning.mjs` | 29 项通过，验证分镜规划合同与已有任务约束。 |
| `scripts/test-editing-export-title-gate.mjs` | 5 项通过，复用原导出入口和核心 XML，文件及 IPC 端口隔离。 |
| `scripts/test-enhance-vector.mjs` | 16 项通过，覆盖尺寸、透明、渐变、质量门、浏览器渲染和桌面导出接口。 |
| `scripts/test-enhance-vosr.mjs` | 9 项通过，使用模拟 ComfyUI 网络，验证真实模板调用、Alpha、边界、取消与错误。 |

合计 59 项离线检查通过。证据见 [分镜](../../work/agent-runs/2026-12-05-libtv-research/evidence/storyboard/storyboard-planning.json) · [剪辑交接](../../work/agent-runs/2026-12-05-libtv-research/evidence/edit/result.json) · [矢量](../../work/agent-runs/2026-12-05-libtv-research/evidence/vector/unit.json) · [VOSR](../../work/agent-runs/2026-12-05-libtv-research/evidence/vosr/vosr-summary.json)。

本轮交付为调研与改造方案。LibTV 的操作流程依据用户截图和本机发布包静态核对，未新建实际项目或调用生成。新超分候选未跑 GPU 同图，DaVinci 原生导入及线上 NAS 尚未实测。黄金版质量数据和 SeedVR2/SwinIR 同图数据来自对应的历史实测记录。
