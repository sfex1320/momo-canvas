# MOMO 智能画布 · 第五引擎「AI 语义精绘矢量（`llm-svg`）」详细实施计划

> 编制时间：2026-12-03｜目标分支：`codex/poster-tools`（主仓 `G:\Project\momo智能画布`）
> 协作模式：Gemini 负责方案、接口契约、派发审查与真图验收打包；Codex (`gpt-6.2-sol`) 在纯 ASCII 隔离工作区完成核心引擎与 UI 实现；Claude Code (`glm-5.4`) 做独立红线复核。

---

## 一、环境与前置依赖清单

| 依赖项 | 用途 | 当前机器状态 | 说明 |
|---|---|---|---|
| **已配置支持视觉的对话模型**（满足任一即可） | 驱动第 5 引擎语义理解、补全残缺与生成/修正 SVG | ✅ 本机已配置 **Codex 会员（`codex-membership::codex-chat`）**、OpenAI、MiniMax 等 | 支持 Claude（Anthropic 协议）、GPT Codex 会员、OpenAI、Gemini、MiniMax 等所有在「设置 → 模型」中配置且 `vision: true` 的对话模型；纯文本模型会被明确拦截提示 |
| **桌面端 Tauri 运行环境** | Codex 会员桥接与本地资产/Illustrator/PDF 导出 | ✅ 已有（便携版 Release） | 非 Codex 的云端 API 模型在浏览器与桌面版均可运行；Codex 会员通道需要桌面端 |
| **前端构建与浏览器测试环境** | TypeScript、Vite 7、Playwright Chromium | ✅ 已就绪 | 生产构建主入口包红线 `< 2,000,000` 字节（当前 `1,956,718` 字节，新引擎必须全部动态懒加载） |
| **旧 4 引擎零改动约束** | `structured-redraw`、`smart-vector`、`fine-vector`、`unlimited-svg` | ✅ 保持原样 | 不改动任何已有引擎算法、签名与 `tools/vector-parts/runtime-lock.json` |

---

## 二、用户锁定参数与核心体验

1. **默认精修轮次**：默认 **`2` 轮**（可选 `1 轮快速` / `2 轮精修（推荐）` / `3 轮精细`）。
2. **思考模式**：**默认开启**（`thinking: true`，提升几何结构与补全还原度），并在面板提供**手动开关按钮**，用户可一键关闭提速。
3. **阶段范围（1–3 阶段全量一次落地）**：
   - 阶段 1：第 5 引擎整图/单件语义精绘（坐标网格标尺图 + 精确 HEX 主色板 + 2 轮三联差异热力图视觉自检闭环 + 截断自动修复 + 保底选优）；
   - 阶段 2：真图实测验收（含本机真实 Codex 会员通道实跑样图对比 1 轮 vs 2 轮效果）；
   - 阶段 3：接入「框选局部重描」支持局部语义补画回贴 + 基于当前 SVG 的对话式增量微调 + 无缝衔接拆件技能树（步骤 ④ 单件转矢量 → 步骤 ⑤ 原位矢量总稿 SVG/PDF/PSD）与统一导出（SVG / AI / PDF 转曲 / EPS 转曲 / PNG）。

---

## 三、架构设计与精确文件清单

### Wave 1：核心算法、闭环管线与流式通道（Codex `gpt-6.2-sol`）

1. **[修改] `src/core/types.ts`**
   - `VectorRebuildEngine` 活动引擎新增 `"llm-svg"`；
   - 新增 `LlmSvgConfig`：
     ```ts
     export type LlmSvgConfig = {
       modelId?: string;
       maxRounds: 1 | 2 | 3;          // 默认 2
       thinking: boolean;             // 默认 true
       gridGuide: boolean;            // 默认 true（四周 0..1000 刻度与 10x10 定位网格）
       paletteGuide: boolean;         // 默认 true（提取 Top 10 精确 HEX 主色板）
       preserveTextAsPaths: boolean;  // 默认 false（false=配合现有双轨去字/活字；true=由大模型一并画成路径）
       brief?: string;                // 补全、去水印、对称纠偏等可选要求（≤600字）
     };
     ```
   - 新增 `LlmSvgRoundReport`：`{ round: number; rmse: number; edgeIou: number; alphaIou: number; elementCount: number; byteLength: number; elapsedMs: number; selected: boolean; repaired?: boolean; note?: string }`；
   - `VectorRebuildConfig` 新增 `llmSvg?: LlmSvgConfig`；
   - `VectorRebuildCandidate` 新增 `llmSvgReport?: { model: string; thinking: boolean; rounds: LlmSvgRoundReport[]; brief?: string }`。

2. **[修改] `src/core/services/llm.ts`**
   - `StreamOpts` 增量支持可选 `maxTokens?: number`；
   - 仅在 `streamAnthropic` 中将 `max_tokens: 8192` 改为 `max_tokens: opts.maxTokens ?? 8192`（原调用行为 100% 不变，避免破坏任何既有测试或中转站兼容）。

3. **[新建] `src/core/vectorRebuild/llmSvg.ts`**（纯运行模块，动态按需加载）
   - `normalizeLlmSvgConfig(input)`：规范化配置（默认 `maxRounds: 2, thinking: true, gridGuide: true, paletteGuide: true, preserveTextAsPaths: false`）。
   - `extractDominantPalette(pixels, maxColors = 10)`：跳过透明像素，量化聚类并输出 Top HEX 色号与占比百分比。
   - `renderGridGuidePng(pixels, gridDivs = 10)`：在副本四周加轻量白边与 `0–1000` 标尺刻度、10×10 极浅网格线，生成供视觉模型对齐坐标的参考图（不改原图）。
   - `renderComparisonTriptych(sourcePixels, renderedPixels)`：
     - 同尺寸计算 `rmse`、`edgeIou`、`alphaIou`；
     - 将画布分成 5×5 网格找出误差最高的 Top 3 区域（用 `0–1000` 坐标区间表述）；
     - 拼出高清晰三联对照图：`[左: 原图 | 中: 当前SVG回渲 | 右: 红色像素差异热力图+坐标网格]`。
   - `extractAndAuditLlmSvg(reply, targetSize)`：
     - 剥除 `<think>...</think>` 与 Markdown 代码围栏，提取唯一完整 `<svg>...</svg>`；
     - 规范化根 `width` / `height` / `viewBox` 至 `targetSize`；
     - 调用 `auditSvg` 严格白名单验证（零 `<image>`、零脚本、零外链、非空图元）。
   - `runLlmSvgVectorize(args)`：
     - 校验所选视觉对话模型 `chatCaps(card).vision === true`（绝不静默换模型）；
     - 轮次 1：发送参考图（原图 + 可选坐标网格图）与结构化提示词（明确 `0–1000` 映射或精确 `viewBox`、主色板、`<g id="part-..." data-part="..." data-part-role="...">` 语义分组、用户去水印/补全要求）；
     - 截断/审计失败自动修复 1 次（把确切错误信息回传模型要求补闭合或移除非法标签）；
     - 轮次 2..N：本地回渲 → 生成三联差异热力图 + Top 3 误差区域提示 → 连同上轮 SVG 代码回传模型精修；
     - 保底不退化：综合比较每轮 `score = edgeIou * 0.65 + (1 - rmse) * 0.35`（透明图计入 `alphaIou`），始终选中最优轮次作为最终 SVG，保留全部 `rounds` 指标。
   - `refineLlmSvgWithInstruction(args)`：基于已有候选 SVG + 原图 + 当前渲染图 + 用户一句话修改指令，增量修改 SVG 并重新回渲评分。

4. **[修改] `src/core/vectorRebuild/draft.ts`、`src/core/vectorRebuild/runner.ts`、`src/core/vectorRebuild.ts`**
   - 注册活动引擎 `"llm-svg"`（「AI 语义精绘」）；
   - `runVectorRebuild` 支持 `"llm-svg"`（集成 `budgetGate`、`estimateCost`、Codex 会员免付费弹窗、双轨活字 `prepareAdvancedInput` / `withLiveText`、流式进度推送、随时取消、虚拟拆件宿主 `partsTarget`）；
   - `runVectorLocalRetrace` 支持 `"llm-svg"`（框选局部裁切 + padding → 大模型局部语义补画 → `compositeLocalRetraceSvg` 精确回贴）；
   - 导出 `refineVectorCandidateByLlm`（支持「按要求精修当前稿」与「再对照原图精修一轮」）。

5. **[新建] `scripts/test-vector-llm-svg-core.mjs`**
   - 全面单测与 Playwright 浏览器测试：默认 2 轮 + 思考开关、主色板与网格图生成、三联差异图与指标、截断自动修复 1 次、2 轮中第 2 轮变差时自动保底保留第 1 轮、对话式增量微调、框选局部补画回贴、非视觉模型拦截、取消中止、拆件虚拟宿主写回。

---

### Wave 2：UI 面板、局部补画入口与交互测试（Codex `gpt-6.2-sol`）

1. **[新建] `src/modules/canvas/VectorLlmSvgControls.tsx`**（动态懒加载，零主包增量）
   - 视觉对话模型选择器（列出全部支持识图的已配置模型，带会员/预估费用标签）；
   - 精修轮次切换：`1 轮（快速）` / `2 轮（推荐）` / `3 轮（精细）`；
   - **思考模式手动开关按钮**（默认开启，明确文案提示「开启思考还原度更高，关闭可提速」）；
   - 辅助选项：坐标网格标尺（默认开）、精确主色板（默认开）、文字由大模型画成路径（默认关）；
   - 补全/去水印要求文本框（带快捷示例标签：去水印、补全遮挡、对称规整）；
   - 生成结果后的**对话式增量微调栏**：修改指令输入框 + 「按要求修改当前稿」按钮 + 「对照原图再精修 1 轮」按钮 + 每轮对齐度（Edge IoU / RMSE）明细展示；
   - 复杂大图（最长边 `> 2048px`）温和提示条（建议先拆件或用精绘矢量底稿 + 局部补画）。

2. **[修改] `src/modules/canvas/VectorRebuildPanel.tsx` & `src/modules/canvas/vectorNewEngines.css`**
   - 第 1 步引擎列表新增 `llm-svg`（「AI 语义精绘」），`VectorLlmSvgControls` 通过 `lazy()` 按需加载；
   - 框选局部重描引擎菜单新增「AI 语义补画」；
   - 付费模型运行前复用付费确认（Codex 会员免弹窗）；
   - 兼容虚拟拆件宿主（步骤 ④ 点单件「转矢量」直接可用）。

3. **[修改/新建测试]**
   - 更新 `scripts/test-vector-rebuild-core.mjs` 与 `scripts/test-vector-wave3a-panel.mjs` 的活动引擎清单断言为 5 项；
   - 新建 `scripts/test-vector-llm-svg-ui.mjs`（端到端浏览器交互测试：切到第 5 引擎、开关思考模式、切轮次、跑 2 轮闭环、对话微调、局部补画、浅/深/纯黑三主题窄窗不溢出）。

---

### Wave 3：交叉审查、真图实测与打包交付（Gemini + Claude Code）

1. Claude Code (`glm-5.4`) 对主仓合入结果执行独立只读红线复核（零主包膨胀、旧 4 引擎零退化、不碰云上与下载中心代码）；
2. 全套自动化测试全绿：`tsc --noEmit`、`npm run build`（主入口包 `< 2,000,000` 字节）、全套 10 项矢量与带真实 CSP 全链路测试；
3. **本机真实 Codex 会员实测**：用真实美陈样图跑一遍 1 轮 vs 2 轮闭环，记录真实耗时、Edge IoU、RMSE 与元素数；
4. 重新编译 Tauri 便携新包（随包自带 `inkvec.exe 0.3.1` + `potrace.exe 1.16`）、更新桌面快捷方式、保持 `交付/` 最新 2 个打包版并清理临时工作区。
