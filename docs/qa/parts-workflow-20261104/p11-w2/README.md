# P11-W2：模型背景、透明铺底与识别框锁

基线 `780fb66`，工作区 `G:/Project/momo-wt/p11-w2`。只使用离线桩和隔离 Chromium；没有真实模型请求，没有启动或重启 MOMO，没有提交或推送。

## 行为前后

| 场景 | 改前 | 改后 |
|---|---|---|
| Codex、其他不支持透明参数的模型 | 固定请求透明，通用预检拒绝 | 拆件不传透明参数，使用纯色键底并在本地应用蒙版 |
| OpenAI GPT Image 2.5，自动或形状蒙版 | 请求透明 PNG | 请求体及提示词逐字保持一致；不透明返回可本地处理 |
| 不抠底，模型原图已有透明 | 退回透明 `rawSrc` | 在 Worker 内铺底，`src` 不透明，`rawSrc` 保留原模型输出 |
| 已就绪件调整识别框 | 拖动或改尺寸会使已付费结果过期 | 缺省锁框，主动解锁后才允许修改；重绘成功再次上锁 |
| 重新识别、合并 | 可能覆盖已完成部件 | 重新识别保留锁件对象、框和结果，排除与锁框相交的新框；合并含锁件时提示先解锁 |

背景决策由 `partRedrawBackground(card, mask, colors?)` 集中提供，返回 `{background, localMask, keyColor?, prompt}`。透明能力为真且非 `none` 时才使用透明参数；否则从裁片前景主色出发，在白、黑、绿、品红、蓝中选择最小 RGB 色差最大的键色。裁片主色采用有界采样，排除透明像素和已检测的均匀底色。未来不支持透明的 ComfyUI 输出可以复用这一决策和 `runPartsPixelTask({type:'mask', ...})` 后处理协议。

本地后处理失败时保留模型原结果并显示提示。普通生图、助手等路径的 `assertBackground` 及 `transparentBackgroundSupport` 未修改。透明结果仍需人工检查边缘和完整性，本轮没有验证真实模型出图质量。

`none` 铺底优先级为总稿均匀底色 → 总稿对应框边缘色 → `assembly.backgroundColor` → 白色。半透明像素按原 Alpha 合成，不透明前景原样保留；结果显示「不抠底 · 保留整图」，发生填充时说明「已用底色 #xxxxxx 补满透明区域」，隐藏满屏近底色提示。

`boxUnlocked?: boolean` 不参与指纹。锁定件的框选层没有缩放手柄，拦截指针和方向键移动；弹窗数值只读，并提供锁按钮。解锁显示内联灰色提示；列表和批量设置显示锁图标。删除和 5 秒撤销继续可用。`PosterPlanOverlay` 只新增可选的 `locked`、`onUnlock` 属性，不传时海报精修及④行为不变；未修改 `QuickElementsPanel`、组装及导出文件。

为避免修改 W1 拥有的面板调用点，`mergeQuickItems` 保持旧两参数调用兼容，并支持可选第三参数 `job`。旧调用缺少完整草稿上下文时，保守核对结果指纹中的本件字段；全局要求已变但本件字段未变的旧结果也可能要求先解锁。显式解锁总是允许合并，`quickElementReady` 的精确判断没有改变。

## 验证

- `test-parts-redraw-background.mjs`：52 项通过，覆盖模型/蒙版决策、键色选择、真实队列的请求和后处理、失败保留原始结果及识别保锁。[日志](./redraw-background.log)
- `test-parts-ready-compat.mjs`：读取现有指纹夹具，对 `780fb66` 的真实规则逐件比较，432 个变体的就绪判定和指纹完全一致；9 组支持透明通道的请求体和提示词与基线逐字相同。[结果](./ready-compat.json)
- `test-parts-nomask-fill.mjs`：8 组通过，真实 module Worker 与主线程 PNG/诊断逐字节一致，覆盖铺底优先级、半透明合成、原始数据保留、键色及核心保护。[结果](./nomask-fill.json)
- `test-parts-box-lock-runtime.mjs`：6 组通过，真实组件覆盖只读、拖动/方向键、解锁、Codex 桩重绘后上锁、重新识别保留及删除撤销。[结果](./box-lock-runtime.json)
- `tsc --noEmit --incremental false` 退出 0；`npm run build -- --configLoader runner` 退出 0。构建保留现有大分块警告。[构建日志](./build.log)
- 全部 26 个旧拆件/快速拆件脚本与失败项的基线对照见 [回归表](./regression.md)。运行快照只调整启动、缓存、端口、输出等基础设施，旧断言未修改；原脚本哈希、源码哈希及替换明细见 [完整结果](./regression.json)。

最终旧回归为 12 个退出 0、14 个退出 1：7 个基线同因既有失败，3 个基线通过的有意行为差异，3 个有意差异与基线其他失败混合项，1 个基线 P6c 套件超时项。P6c 基线原退出 124 保留，未结束的弹窗/覆盖层子命令补跑均退出 0；PSD 缓存改到授权工作区后补跑通过。旧回归未满足全绿条件。最终 802 份生产源码哈希与回归快照一致；汇总见 [summary.json](./summary.json)。

Codex 桩运行时还核验了按请求键色返回的不透明原图：`rawSrc` 保持不透明，经过真实像素链路的 `src` 具有真实透明 Alpha，且重绘后重新锁框。

新锁框测试首先在改动前复现「就绪件输入仍可编辑」，见 [失败日志](./box-lock-red.log)。浏览器验收固定端口 1432，监听忽略 `work`、`docs`、`src-tauri`，依赖保持只读，构建和临时文件均在本工作区 G 盘目录。

## 截图

[浅色](./locked-light.png) · [深色](./locked-dark.png) · [纯黑](./locked-black.png)。均为③构件设置中的灰色背景说明和锁定状态；其他旧回归截图留在构建缓存，不重复交付。

## 修改范围

- 核心：`quickElementRules.ts`、`quickElements.ts`、`partsPixelWorker.ts`、`partsMask.ts`、`partsClean.ts`、`types.ts`。
- 界面：`PosterPlanOverlay.tsx`、`PartItemPopover.tsx`、`PartsBatchPopover.tsx`、`PartsPreview.tsx`、`PartRow.tsx`、`PartsStepToolbar.tsx`、`quickElements.css`。
- 新增脚本：`scripts/test-parts-redraw-background.mjs`、`scripts/test-parts-ready-compat.mjs`、`scripts/test-parts-nomask-fill.mjs`、`scripts/test-parts-box-lock-runtime.mjs`、`scripts/test-parts-p11-regression.mjs`，以及本目录证据。

## 旧断言与本次行为差异

按本次允许改动范围保留旧脚本及原断言，旧回归未全绿。已通过基线对照确认以下预期差异；完整数量与组合套件结果以回归表为准，新增脚本验证本次新语义：

| 旧脚本 | 旧断言 | 本次需求与新验收 |
|---|---|---|
| `test-quick-elements.mjs:25` | `gpt-image-2` 也必须发送 `background:'transparent'` | 不支持透明时省略透明参数，背景决策/队列测试已覆盖 |
| `test-parts-mask-runtime.mjs:33` | 先选不抠底，再继续操作原 full-bleed 提示条 | `none` 时立即隐藏满屏近底色提示；铺底与新 UI 文案由新测试覆盖 |
| `test-parts-p9a-runtime.mjs:77` | 已有部件时必须先清空才能重新框选 | 允许重新识别，保留锁定件和结果；真实锁框运行测试已覆盖 |
| `test-quick-elements-runtime.mjs:107` | 已有计划时再次本地检测必须抛错 | 同上；基线先通过该断言，随后另因旧文字对比夹具缺失而失败，两者不是同因 |

缺少历史夹具/冻结源码、性能基线 JSON，以及旧指纹脚本用 `new Function` 解析 ES 模块导出导致的失败，均用 `780fb66` 同源快照逐项复测后记录。隔离快照早期遗漏资源造成的失败单独保留为运行器尝试，不归入既有代码失败。
