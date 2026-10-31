# ComfyUI 文本路由、字段映射与倍率收尾（2026-10-15）

承接 20261015-comfy-text-routing-scale 任务：核心层（纯文本输出端口、逐字段文本映射、图片输入映射、倍率换算）此前已落地，本轮修复审查指出的四处缺口并补齐聚焦测试与真实组件验收。

## 本轮修复

1. **映射入口断线后保留**：`ComfyConfigPanel` 的「输入映射 / 文本映射」按钮原先仅在有上游图/文时显示；现只要当前分支存在已保存映射或可映射字段即保留入口（坏分支依旧禁用），断线后可进入清除旧映射。换模板后的孤儿文本映射在文本映射面板单列、可逐条清除，不参与运行也不误填新字段。
2. **失效图片映射与本地值优先一致**：执行器对「本地手填值非空的暴露图片参数」跳过失效映射拦截（惰性数据，不上传断线图），面板显示「本地值优先 · 来源已断开」中性提示可清除；无本地值的失效映射保留提交前报错。同时修正参数循环：手填的非 data: 文件名也严格优先于有效映射（此前该边角会让映射覆盖手填值，与文档化优先级「手填值 > 映射 > 默认顺序」矛盾）。
3. **本地值入口的有效映射不扣队列**：本地值优先时该入口的 imageSlotMap 本轮整体惰性，绑定图留在默认队列、可自动分配给另一空图片入口；`resolveImageAssignments` 增加本地值参数，UI 预演与提交器字面一致（本地值入口不参与分配、失效映射仍提示可清）。
4. **被替代字段显示实际提交内容**：文本字段被上游实际替代（映射/合并/自动合并）时，参数卡主区域改为只读「本轮实际提交」实时摘要（虚线弱化态），手填值收进「本地草稿」展开区并标注「暂不生效，取消映射后恢复使用」，不再把旧手填文本摆在主控件误导；图片字段主区域只显示本轮实际上游图。映射失效（err）时保持可编辑控件 + 错误文案。
5. **返工（review-2）：替代态与真实提交严格一致**：a) `replaced` 只在存在本轮实际提交内容（文本 preview / 图片 previewImage）时成立——「本地值优先 + 失效映射」的中性提示保持普通卡片与正常可编辑输入，不再误标虚线；b) 图片入口实际从上游分配但模板 `p.value` 是旧占位文件名时，主区域只显示实际上游图（旧文件名不再出现在主显示），本地/模板输入收进可展开编辑区，填入本地值立即优先使用并退出替代态；展开区来源标注区分「本地值 / 模板原值 / 留空可填写」，模板旧值不误称「留空草稿」。
6. **返工（review-3）：纯文本 Comfy 结果新鲜度**：`runner.ts hasFreshOutput` 原把 `imageGen` 与 `comfy` 合并只认 `results.length`，纯文本工作流（`textOut` 已完成、`results` 恒为空）每次运行下游都会被判为无新鲜结果而重复执行。现 comfy 独立认可非空 `results` / `videoResults` / `textOut` 任一输出；`status=done` 与 `inputSig` 脏标记规则不变，`imageGen` 维持原语义。

## 环境事件如实记录

上一轮清理隔离测试服务时，使用的 `netstat | findstr ":1430 "` 未加 `/C:`，模式被拆分成前缀 `:1430`，误将本机原有的 14300 Vite 开发服务（当时 PID 38412）一并结束；随后在同一端口用 `pnpm dev` 恢复，复查 14300 已恢复监听（恢复后 PID 22012）、可访问，1430 已关闭。原有开发实例并非完全未受影响：其进程被重启过一次，运行状态（终端历史、未持久化的内存状态）可能丢失。

## 验收命令与结果（全部本机离线，退出码均为 0）

| 命令 | 结果 |
| --- | --- |
| `npx tsc --noEmit` | 通过（0） |
| `pnpm build` | 通过（0），仅既有 Vite 分块提示 |
| `node scripts/test-comfy-input-map.mjs`（新增） | 12/12 通过：指定 system_prompt/value/negative_prompt 映射、断线拦截零提交、清除映射恢复手填、失效图片映射±本地值、本地值入口映射不扣队列、纯函数同源预演、倍率精确小数/比例不一致/循环小数近似、纯文本端口与下游 textOut 收集、hasFreshOutput 纯文本/纯视频/无输出/脏标记（runner/boardStore 真实源码函数） |
| `node scripts/test-comfy-text-mapping-ui.mjs`（新增，隔离 `[::1]:1430` Vite + Playwright） | 40 项通过：只读实际提交预览、本地草稿暂不生效、非空本地值不误报、本地值优先无 replaced 虚线、图片实际分配主区域仅上游图/模板旧值可展开编辑/输入本地值退出替代、断线后文本/图片映射入口保留并可清除、孤儿映射换模板可清理；截图 01–05 |
| `node scripts/test-comfy-execution.mjs` | 20/20 通过 |
| `node scripts/test-comfy-branches.mjs` | 18/18 通过 |
| `node scripts/test-node-controls.mjs` | 通过 |
| `node scripts/test-comfy-node-display.mjs` | 通过 |
| `node scripts/test-comfy-controls-ui.mjs` | 17 项通过 |
| `node scripts/qa/comfy-branch-mapping.mjs` | 46 项通过（坏分支仍禁用映射入口） |
| `node work/agent-runs/20261015-comfy-text-routing-scale/review-pure.mjs` / `review-service.mjs` | 保持通过（Codex 独立验收，未改写） |

> review-3 返工仅改 `runner.ts` 新鲜度判定与聚焦测试，本轮只复跑 `test-comfy-input-map.mjs`（12/12）与 `npx tsc --noEmit`（0）；最终 `pnpm build` 与其余回归由 Codex 侧执行。

## 产物

- `01-connected-preview.png`：映射/自动合并字段只读预览 + 本地草稿入口；负面/系统字段正常可编辑不误报。
- `02-disconnect-cleared.png`：断线后清除文本映射，手填值恢复。
- `03-image-assigned.png`：图片入口主区域仅显示本轮实际上游图；输入本地值后退回普通卡片。
- `04-image-stale.png`：本地值图片参数中性提示（普通卡片无虚线）；另一入口失效映射已清除。
- `05-orphan-cleared.png`：换模板后孤儿映射清理。
- `ui-result.json`：40 项断言清单与边界声明。

## 未实测边界

- 真实在线 ComfyUI 提交、真实 Qwen/z-image 工作流出图与收费生成均未执行（协议为离线替身，object_info 路由拦截为空）。
- UI 验收为隔离浏览器夹具中的真实 React 组件，非原生 Tauri 桌面窗口；未启动/重启桌面软件。
- 生图节点提示词占位文案（留空自动使用上游、手填优先）与对话节点上游文本仅作上下文：代码阅读确认语义准确、无覆盖虚报，本轮未改动这两处。
