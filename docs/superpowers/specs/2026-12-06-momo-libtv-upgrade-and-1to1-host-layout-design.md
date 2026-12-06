# MOMO 智能画布对标 LibTV 全面升级与 1:1 宿主软件自动化还原排版架构设计规范

- **日期**：2026-12-06
- **状态**：用户已批准实施，移交至 `codex/momo-workbench`（`G:/Project/momo-wt/momo-workbench`）执行
- **衔接主规划**：与 `docs/superpowers/plans/2026-12-04-momo-all-in-one-workbench.md`（MOMO 全能工作台改造计划 §3 平面闭环与局部专业工具交接）直接衔接
- **强制上位契约**：
  1. `docs/architecture/cloud-sync-and-runtime-spec.md`（本地桌面版与群晖 NAS 云上版单仓同源、M1–M6 六项硬性同步门禁）
  2. 主包体积红线：桌面端与 Web 端构建主入口 JS 严格 `< 2,000,000` 字节（`scripts/test-p18-w4-bundle.mjs`），新增重型面板一律使用 `React.lazy` 按需分包加载
  3. 创作助手系统词增量预算严格 `≤ 1,200` 字（`scripts/test-capability-meta.mjs`）
  4. 会话铁律：**不执行 `git commit`、不执行 `git push`、不擅自启动用户的桌面 GUI 软件**

---

## 1. 用户已拍板的核心决策

1. **推进模式**：采用无文件冲突的多波次并行拆分架构（Wave 1 四路底层核心并发 → Wave 2 三路编排与懒加载 UI 并发），在 `codex/momo-workbench` 分支上实施。
2. **宿主软件联动通道**：**双通道融合**——内置原生 COM/JSX 无损桥（支持不栅格化的智能对象 Smart Object、出血参考线 Guides、CorelDRAW 原生曲线、Illustrator 画板）+ 兼容调用本机已配的 PS / CDR / Illustrator MCP，并提供离线增强 PSD / 多层 SVG 直出兜底。
3. **出血与安全边距标准**：**默认印刷标准：外扩 `3mm` 出血（Bleed）+ 内缩 `5mm` 安全线（Safe Margin）**，同时支持在面板和对话中按需切换 `0mm / 2mm / 3mm / 5mm` 及常用画幅预设（A4、海报 60×90cm、展架 80×180cm、社媒 1080×1440px、原图比例自定义毫米）。

---

## 2. 核心子系统技术规范

### 2.1 1:1 版式逆向解构与出血安全线几何求解核（`src/core/layoutReplica/`）

- **统一毫米坐标系约定**：`MmRect = { xMm, yMm, widthMm, heightMm }` 的原点 `(0, 0)` 固定在 **成品裁切框（Trim Box）左上角**：
  - 出血外扩框（Bleed Box）范围为 `[-bleedMm, -bleedMm, trimWidthMm + 2*bleedMm, trimHeightMm + 2*bleedMm]`；
  - 安全内缩框（Safe Box）范围为 `[safeMm, safeMm, trimWidthMm - 2*safeMm, trimHeightMm - 2*safeMm]`；
  - 转 PSD 像素坐标时统一加 `bleedPx` 偏移：`px = Math.round(((mm + bleedMm) / 25.4) * dpi)`，PSD 画布总宽高为 `trimPx + 2 * bleedPx`。
- **四路元素路由（`ReplicaElement['kind']`）**：
  1. `'parametric-vector'`（基础版式几何：底色、线性/径向渐变块、直角/圆角矩形、椭圆、胶囊按钮、分割线）→ 参数化原生几何重建，禁止走像素描摹。
  2. `'svg-vector'`（Logo、图标、扁平装饰插画）→ 裁剪对应区域交由 `fine-vector (inkvec)` 或 `llm-svg` 生成纯净闭合 `<svg>`。
  3. `'smart-bitmap'`（摄影人像、美食、3D 产品、复杂光影纹理）→ 裁剪 ROI 作为参考图交由生图模型重绘干净无字透明主体；若像素低于目标框 `300 DPI` 所需尺寸，自动触发本地 `PULSE v0.4.1` 4× 超分补足像素。
  4. `'editable-text'`（标题、副标、正文、标签文案）→ OCR + VLM 识别文本与样式，匹配本机已安装真实字体 `postScriptName`。
- **出血外扩与安全区内聚求解（`bleedSolver.ts`）**：
  - 贴边背景与延展装饰（原图距边缘 `≤ max(1.5% 边长, 12px)`）自动外扩至 `-bleedMm` 铺满出血线；
  - 文字、Logo 与非出血独立主体强制校验并平移收敛至 `[safeMm, trim - safeMm]` 安全框内，记录 `BleedAdjustment` 清单；超宽元素输出显式 `PreflightWarning`。
- **1:1 叠图复检（`reviewDiff.ts`）**：对比参考图与宿主导回预览图（裁去外扩出血边对齐 Trim Box），输出整体相似度、分块最大色差热力网格与偏移修正建议。

### 2.2 工业级 PSD 智能对象与出血编码器（`src/core/psdSmartCodec.ts`）

基于 `ag-psd@31.0.2`，保持既有 `psdExportCodec.ts` 零破坏，新增支持：
- **出血与安全参考线**：写入 `imageResources.gridAndGuidesInformation.guides`（注意：`ag-psd` 内部已做 `* 32` 定点数换算，`location` **直接传像素值 `px`**）：当 `bleedPx > 0` 时写入 4 条裁切线（`bleedPx`、`bleedPx + trimWidthPx`、`bleedPx`、`bleedPx + trimHeightPx`）+ 4 条安全线（`bleedPx + safePx` 等）；当 `bleedPx === 0` 且 `safePx > 0` 时写入 4 条安全线。
- **嵌入型智能对象（`placedLayer` + `linkedFiles`）**：将 `.svg` 矢量字节流（`type: 'svg '`, `placedLayer.type: 'vector'`）和 300DPI 超分透明 `.png` 字节流（`type: 'png '`, `placedLayer.type: 'raster'`）完整写入 `Psd.linkedFiles`，并在图层挂载 `placedLayer` 8 点四角坐标 `transform: [left, top, right, top, right, bottom, left, bottom]` 与同框预览像素缓冲。
- **原生矢量形状层（`vectorMask` + `vectorFill`）**：对直角矩形、圆角矩形、椭圆写入归一化 `[0..1]` 画布比例 `BezierPath` 节点与 `vectorFill` 纯色/渐变填充。
- **严格读回校验 `verifySmartPsdBytes`**：调用 `readPsd(bytes, { useImageData: true, skipLinkedFilesData: false })` 读回核验参考线坐标、每个 `linkedFiles` 原始字节 SHA-256、`placedLayer.transform`、`vectorMask` 路径以及原生可编辑文字层。

### 2.3 双端同源三大宿主软件双通道排版桥（`src-tauri/src/host_layout/` + `apps/local-bridge/` + `mcpAdapter.ts`）

- **M1 双端同源**：Rust 执行器位于 `src-tauri/src/host_layout/{mod,photoshop,coreldraw,illustrator}.rs`，`apps/local-bridge/src/host_layout.rs` 通过 `#[path]` 直接共享编译，并在 `apps/local-bridge/src/main.rs` 开放 `"host_layout_detect"` 与 `"host_layout_execute"` 能力。
- **内置无损脚本执行器**：
  - **Photoshop**：生成受控 `.jsx` 脚本 + JSON 参数清单，经 `Photoshop.Application` COM 运行。使用 `placeEvent` 置入 SVG/超分 PNG 为嵌入型智能对象并缩放到位（**严禁调用 `rasterizeLayer`**），写入参考线、形状层与原生文字层，保存 `.psd` 并导出 Trim 区 `.preview.png`。
  - **CorelDRAW**：生成受控 VBScript + JSON 清单，经 `CorelDRAW.Application` COM 运行。建立毫米文档、`Bleed` 与辅助线，分四层写入原生几何曲线、`ImportEx` 可编辑 SVG 曲线组、300DPI 透明位图与原生文本，保存 `.cdr` 并导出 `.preview.png`；同时在 `export.rs` 补齐 `.cdr` 转 SVG/PNG 预览导入。
  - **Illustrator**：生成受控 `.jsx` 脚本 + JSON 清单，经 `Illustrator.Application` COM 运行。建立带出血画板，写入原生路径、导入可编辑 SVG 组、嵌入 300DPI 位图与 `TextFrame`，保存 `.ai` 并导出 `.preview.png`。
- **MCP 融合通道（`src/core/hostLayout/mcpAdapter.ts`）**：自动识别并兼容调用已连接的 `photoshop`、`coreldraw`、`illustrator` MCP 工具；调用 `ps-mcp` 时自动绕开其会栅格化图层的 `place_image` 缺陷。

### 2.4 对标 LibTV 的高频功能与前端交互升级

1. **自由「一键做海报」（`src/core/poster/freePosterSpec.ts`）**：支持从一句话创意 + 可选参考图生成含 `3mm` 出血与 `5mm` 安全线的结构化多层海报画板组，支持多比例自适应延展。
2. **非模态画板图层舞台（`src/modules/canvas/InlineLayerStage.tsx`，懒加载）**：选中画板组即可原位拖拽单层、缩放、翻转、调序、单层描述重绘、切换出血/安全线显示、0 积分本地实时合并。
3. **超分双语义档位与宫格选格一键超分（`src/core/upscaleModes.ts`、`src/core/gridSelectUpscale.ts`）**：「原图超清（保真）」vs「更多细节（0–100% 细节权重滑杆）」；宫格结果图点选任意格子一键无损裁切 + 批量超分入组。
4. **1:1 还原排版抽屉面板与助手增强（`ReplicaLayoutDrawer.tsx`、`AgentPanel.tsx`、`Titlebar.tsx`）**：懒加载 1:1 排版面板；助手输入框 `@[节点/图片/模型/技能]` 芯片内联引用与上下文占用率+一键压缩条；标题栏跨项目固定画布标签。


---

## 3. 新增专项（由主智能体 Gemini 亲自操刀实现）：电影级黑洞启动页、光之涟漪展开与全组件艺术动效体系

> **分工约定**：本章节涉及的视觉着色器、时间线编排与全软件 UI 交互微动效，由主智能体（Gemini）遵循 `disney-animation-rule-skill`（迪士尼动画法则：预备蓄力 Anticipation、非对称加减速、跟随与重叠 Overlapping Action、落位回弹 Settle）**亲自编写实现**，不外包给 GPT-6.2-Sol，确保最高艺术表现力。

### 3.1 启动页右侧黑洞与等待页重塑（`index.html` WebGL + Canvas 2D 双栈升级）

针对现存痛点（`momo-workbench/index.html` 仍停留在旧版 191 行简陋圆圈；主仓 886 行版本虽有粒子盘但缺乏真实引力透镜光环、坍缩戏剧张力不足、且超时等待页退化为死黑屏），执行以下升级：

1. **电影级黑洞光学着色器（`#momo-volume-light` & `#momo-volume-particles`）**：
   - **广义相对论引力透镜双光弧（Gravitational Lensing）**：在事件视界（Event Horizon）外缘精确渲染一圈锐利白炽的**光子环（Photon Ring）**，以及吸积盘后方光线经强引力弯折形成的上下非对称透镜穹顶光晕；
   - **相对论多普勒聚束增亮（Doppler Beaming）**：吸积盘朝向观察者旋转的一侧呈现高能炽白—流金—电光蓝移耀斑，背离一侧平滑过渡至琥珀深红与星云紫，彻底消除扁平贴图感；
   - **吸积盘螺旋纤维与两极相对论喷流（Relativistic Jets）**：增强涡旋湍流纹理与双极极光喷流的景深粒子透视。
2. **五阶段戏剧化坍缩时间线（Disney Action Blocking）**：
   - `Phase 1 (Entering)`：左侧品牌徽标与右侧黑洞从深空微尘中错峰浮现；
   - `Phase 2 (Loading / Breathing Wait)`：若后台仍在加载（即使超过 5 秒），**绝不退化为死黑文字页**，黑洞保持低功耗慢速呼吸旋转与微光星尘流转，状态灯柔和脉动；
   - `Phase 3 (Anticipation & Infall 预备蓄力与引力坍缩)`：收到就绪信号瞬间，光子环先向外微张 `6%` 增亮蓄力（`80ms` Anticipation），随即吸积盘呈对数螺旋狂暴卷入视界核心；
   - `Phase 4 (Convergence & Singularity Hold 奇点合体与屏息)`：黑洞奇点与品牌徽标向屏幕正中高速聚拢合体，凝结为一颗高密度白炽奇点星核，短暂停顿 `110ms`（Apex Hold 屏息蓄势）；
   - `Phase 5 (Luminous Ripple Reveal 光之涟漪展开)`：引爆色散光波涟漪揭开黑色帷幕。

### 3.2 黑色界面展开：「光之涟漪（Luminous Caustic & Chromatic Ripples）」着色器

修复原 `#momo-reveal-wave` 仅输出 `vec4(0.0, 0.0, 0.0, alpha)` 纯黑挖洞无光感的根本缺陷：
- **发光色散波前（Chromatic Crest）**：在波前 `edge ≈ 0` 处叠加真彩色发光能量环——前缘微距青蓝折射（`#5ee7ff`）、核心流金暖白高光（`#fff6ea`）、内缘星云紫余晖（`#a87ffb`），利用加性/预乘混合让黑色幕布边缘像被流光点燃融化；
- **多层水波焦散干涉（Harmonic Caustic Ripples）**：在主波峰内侧生成 3 道带角度微扰与指数衰减的次级光波涟漪，随半径扩大自然消散；
- **底层工作区联动浮现**：在光波扫过的同时，`#root` 主工作台执行 `scale(0.986) -> scale(1)` 与微景深清晰化过渡，形成“奇点绽放 → 光波荡漾 → 画布凝结”的无缝电影级转场。

### 3.3 全软件组件艺术动效系统（`src/styles/motion-art.css` + 主题光涟漪切换）

在不破坏任何现有布局尺寸测量（如 `Titlebar` / `useCanvasDockLayout` 离屏测量）与自动化测试（严格适配 `prefers-reduced-motion: reduce` 与 QA 环境零延迟）的前提下，赋予全站组件灵动生命力：

1. **微物理按钮与工具坞交互**：
   - 悬停柔光抬升与边框微光流转，按下 `scale(0.965)` 快速蓄力（`85ms`），松开走克制弹性曲线 `--ease-spring: cubic-bezier(0.28, 1.35, 0.52, 1)` 落位；底部添加坞图标具备邻近微抬升韵律。
2. **容器、弹窗、浮层与侧栏的编排入场（Choreographed Stagger）**：
   - `PopLayer` 下拉菜单、`Modal` 对话框、右侧 `AgentPanel` 与左侧 `.wb-assets` 素材栏采用带缩放锚点（`transform-origin` 对准触发源）的非对称丝滑入场；
   - 工作台首页 `.wb-sample` 轮播切换与 `.wb-project-card` / `.wb-asset-card` 卡片网格支持错峰级联浮现（`--stagger-idx`）与悬停微透视光泽。
3. **画布节点与运行态能量感**：
   - 新建画布节点落位时的轻盈凝聚弹性动画；运行中（`status === 'running'`）节点外框呈现柔和旋转流光环（CSS `@property` 角度插值），完成瞬间触发一次柔和完成光晕脉冲。
4. **三主题切换光涟漪（View Transition Ripple）**：
   - 点击标题栏切换「云白 / 深空蓝 / 深邃黑」主题时，基于浏览器原生 `document.startViewTransition` 从按钮圆心向外扩散一圈柔和光环涟漪完成整屏换肤（不支持时优雅回退）。
