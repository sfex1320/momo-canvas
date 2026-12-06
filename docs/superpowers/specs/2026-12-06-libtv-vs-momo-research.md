# LibTV 桌面版 vs MOMO 智能画布：深度逆向调研与升级蓝图

> [!NOTE]
> 本报告基于对本机已安装的 **LibTV 桌面版**（`G:/LibTV/LibTV Desktop`，含 Electron 壳 `app.asar`、`canda-kernel` 插件市场、Next.js 生产包 1,723 个前端模块与中英文词条字典）及 **MOMO 智能画布**（`codex/momo-workbench` 分支，含本地 Tauri Rust 核与 NAS 云端桥）的静态源码级实查对比，并结合本机已部署的 **Photoshop 2026 (`ps-mcp.py`)**、**CorelDRAW 2022 (`coreldraw-mcp`)**、**Illustrator 2026 (`illustrator-mcp`)** 与 **ComfyUI (`Ming-Image-Layer`)** 环境制定。

---

## 一、两款软件底层定位与全局对比矩阵

| 对比维度 | LibTV 桌面版（哩布哩布 AI） | MOMO 智能画布（v0.8.2 `codex/momo-workbench`） | 胜负判定与 MOMO 升级切入点 |
| :--- | :--- | :--- | :--- |
| **桌面架构与部署** | Electron + 本地 Next.js Server + 74MB `canda-kernel` + 内嵌 Python 3.13/Git；强绑公有云账号与积分 | 轻量 Tauri v2 + Rust 原生核（DirectML ONNX）+ **本地永久免登录 / 群晖 NAS 10 人私有云双端同源**（`docs/architecture/cloud-sync-and-runtime-spec.md`） | **MOMO 架构大幅领先**；可增强 `Titlebar.tsx` 的跨项目多标签固定与预览体验（对齐 LibTV `product-tabs`） |
| **前端画布与 UI 交互** | 顶部多标签壳；图片上方快捷工具条（高清/抠图/扩图/擦除/编辑元素/编辑文本/图层分离）；非模态图层舞台（`opening-layer-stage`）；输入框内联 `[图片]/[节点]/[模型]/[技能]` 芯片与上下文压缩条 | 试验工作台首页（`ExperimentalWorkbench.tsx`）+ `@xyflow/react` 节点画布 + 5 类编组 + 自适应底部添加坞 + 320–720px 右侧助手（`AgentPanel.tsx`）；拆层编辑为全屏模态弹窗（`LayerEditor.tsx`） | **UI 细节吸收 LibTV 四大亮点**：① 跨项目固定画布标签；② 画板内非模态图层微调/单层重绘；③ 聊天框 `@节点/@技能/@图层` 芯片与上下文压缩仪表；④ 宫格图直接点选格子一键超分 |
| **超分模型与高清增强** | 纯云端扣积分 API（`topaz-image-upscaler`、`volcano-video-upscaler`）；UI 分「原图超清」与「更多细节（带细节权重滑杆）」+ 宫格选格超分 | 本地免额 Rust `v0.4.1`（5×5 噪声门控 → FFDNet 去噪 → 8×8 抑纹 → PULSE 4× → Bayer 防色带，`src-tauri/src/sr.rs`）+ ComfyUI `VOSR 2.0` + `FaceUpDAT` 皮肤细纹 + 16 位色深 / 16K 解码 | **底层算法 MOMO 碾压**；前端增加 **「原图保真 vs 更多细节（0–100% 细节权重）」** 双模式语义封装 + **宫格选格一键裁剪超分** + **1:1 排版低清位图按 300DPI 自动触发超分** |
| **图像转矢量与原生矢量** | **无**（全包 0 图像转矢量引擎，仅支持 UI 图标 SVG） | **5 大转矢量引擎**（`vtracer` / `structured-redraw` / `inkvec+potrace` 精绘 / Comfy `UnlimitedSVG` / `llm-svg` 三联图自检）+ PP-OCRv5 活字校对 + Tukey 背景渐变拟合 + 对话绘 SVG | **MOMO 独占绝对优势**；补齐 **版式几何基础图元（圆角矩形/胶囊/线条/纯色渐变块）参数化识别**（避免简单色块走像素描摹产生碎锚点）及 `.cdr` 拖入导入预览 |
| **图像分层与结构化海报** | `imageLayerSeparation`：框选或留空自动拆分为锁定背景 + 多前景层，支持单层翻转/调序/描述重绘、0 积分合并新位图；**无分层 PSD 导出、无智能对象、无出血控制、无商业海报生成引擎** | 支持分层 PSD 导出（含原生点文字层与 `ag-psd` 读回校验）+ 海报拆层面板；但原创海报（`originalPoster.ts`）**强绑已有资产、锁死 4 比例、硬编码 `bleedPx=0`、无智能对象、无矢量形状层** | **核心突破区**：打通「自由一键做海报」+ 补齐 PSD **智能对象（Smart Object）/ 矢量形状层 / 出血外扩与裁切安全参考线（Guides）** |
| **Agent 与宿主软件生态** | `canda-kernel` + 自定义 MCP + `unified-computer-use`；偏影视后期（内置 PR XML / 剪映草稿 / AE / DaVinci / Blender），**零平面印刷宿主联动** | 双轨架构（单步直达 `≤1200` 字预算 + 受限 DAG 自主规划 `16` 项派生能力 + 程序事实核验 + VLM 审图局部返工）；已有 SVG→AI/CDR 单向导出（`export.rs`） | **打造行业独一份杀手锏**：联动本机 **Photoshop + CorelDRAW + Illustrator**，实现「给一张参考图 → 1:1 矢量优先 + 高清位图重绘 + 智能对象 + 出血控制自动化还原排版」 |

---

## 二、本机三大专业设计软件环境与底层关键排雷

1. **Adobe Photoshop 2026**（`F:/adobe/up/Adobe Photoshop 2026/Photoshop.exe` + `C:/Users/96311/tools/adb-mcp/mcp/ps-mcp.py`）：
   - **关键排雷 1**：现有 `ps-mcp.py` 第 386–400 行的 `place_image` 在置入图片产生 `SMARTOBJECT` 后，**会调用 `rasterizeLayer` 将其强制栅格化为普通像素层**，且不支持写入文档出血参考线（Guides）与原生 SVG 智能对象置入。因此内置 PS 无损桥必须通过 ActionManager `placeEvent` 置入并保留嵌入型智能对象，严禁调用 `rasterizeLayer`。
   - **关键排雷 2**：`ag-psd@31.0.2` 的 `imageResources.js` 第 403/416 行内部已包含 `/ 32` 与 `* 32` 定点数换算，因此向 `gridAndGuidesInformation.guides` 传入 `location` 时**必须直接传像素值 `px`**（禁止在外部重复乘以 `32`）。
2. **CorelDRAW 2022**（`f:/Cdr 2022/...` + `C:/Users/96311/tools/coreldraw-mcp/server/server.py`）：
   - 已具备 **74 项结构化能力**：支持毫米级 `create_document`、`add_guideline`、`create_layer`、`create_rectangle` / `create_ellipse` / `create_line`、`set_fill_cmyk` / `set_fountain_fill`、`import_svg`、`import_image`、`create_text_frame`、`check_text_overflow_all` 与 `render_preview`。
3. **Adobe Illustrator 2026**（`illustrator-mcp-server` + `export.rs` COM 桥）：
   - 支持带 Bleed 画板创建、图层管理、几何图元创建、可编辑 SVG 组导入、位图嵌入置入、文字排版与预览导出。
