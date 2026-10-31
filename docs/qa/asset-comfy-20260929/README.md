# 资产库拖拽、Qwen 2.1 参考图与参数布局补修

日期：2026-09-29。

## 处理结果

- 资产库拖出隐藏状态原先只在部分结束事件清理，关闭后仍可能残留，重新打开继续隐身。现在开关库、取消、投放及拖拽完成均收尾；旧会话迟到回调不能清理新会话。快捷栏投放不关闭库，画布落点仍按原逻辑关闭库。
- 原生拖影原先直接接收 `thumb || path`，缩略图可能是 WebP data URL（插件只接受 PNG data URL），无缩略图则是原尺寸图片。现在生成有封面、名称的卡片预览 PNG，最大 320×480；HTML5 分支明确使用整张 DOM 卡片。投放内容仍是原资产文件。
- Qwen 2.1 统一工作台模板未保留 LoadImage，参考图又是可选输入，原通用逻辑只补必填图片，因此连图无法生效。新增只作用于 `Qwen21UnifiedEncode` 的提交副本适配，按顺序创建所需入口；PE 与编码器复用同号图片，画幅节点可读取图 1；空入口删除，0/1/2–10 张对应文生图/单图编辑/多图编辑。超过容量或图号有空位明确报错。输入映射显示全部十个入口，源文件与持久模板不写回。
- 瀑布流与运行按钮固定在首行右上角。面板根据参数数量和真实工具栏宽度扩宽，上限 1280px；自动模式按列宽适配，保留手动 1–6 列与窄窗口降列。

## 原始热气球 PNG 的透明度

原文件 `图像_00013_.png`，1696×2528、RGBA；PNG 的工作流元数据确实包含 `transparent: true`。

- 总像素：4,287,488。
- Alpha 最小值 176，最大值 255；全透明像素 **0**。
- 半透明像素 3,309,812，全不透明像素 977,676。
- 本机 `Qwen21UnifiedEncode` 的透明开关仅添加透明描述后交给模型编码，输出直接 VAE 解码再 SaveImage；没有强制背景归零的步骤。

因此这张图的白雾状背景存在于 ComfyUI 原始输出，不能归因于 MOMO 预览透明度。RGBA 格式不等于背景全透明。已有图需精修蒙版去底；不能全局硬阈值裁 Alpha 后宣称气球绳索、篮筐、抗锯齿边缘已保真。本轮只检查、记录并补充开关悬停说明，未修改原图。

## 验证

- `node scripts/qa/asset-comfy-layout.mjs`：19 项真实组件、三种宽度、拖拽收尾、自动/手动列数检查；Tauri 分支只替换 IPC，验证卡片 PNG 和快捷栏发送，未实际操作 Windows 软件。
- `node scripts/test-comfy-execution.mjs`：20 组服务执行回归，包括 0/1/3/10 张、超量、显式映射、上传复用、取消与回传。
- `node scripts/qa/qwen-live-contract.mjs`：只读当前本机在线 `object_info` 与实际定制模板，0/1/3/10 张通过真实服务提交前校验；在 `/prompt` 边界截停，未上传或运行模型。
- `node scripts/test-comfy-branches.mjs`：18 组分支协议回归通过。
- `node scripts/qa/comfy-branches.mjs`：72 项分支组件回归通过。
- `node scripts/test-comfy-widget-meta.mjs` 与 `node scripts/test-comfy-controls-ui.mjs`：控件元数据与 17 项控件交互通过。
- `pnpm build`：通过；有既存分包大小、静态/动态导入提示。

证据：`ui.json`、`layout.png`、`live-contract.json`、`alpha.json`。未新增真实模型出图，不宣称模型编辑质量或 Windows 原生桌面完整拖放验收通过。
