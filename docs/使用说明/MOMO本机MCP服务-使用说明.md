# MOMO 本机 MCP 服务使用说明

在桌面版打开目标画布，进入「设置 → MCP 工具 → 本机 MCP 服务」，开启服务并点击「复制连接指令」，粘贴给同一台电脑上的 Agent。Agent 应先调用 `momo_workspace` 查询真实画布与节点 ID；写入和运行都要在 MOMO 的外部任务列表里点击「审阅并执行」。使用完成可关闭服务。复制指令包含连接密钥，不要粘贴到公开位置。

`canvas.create_workflow` 支持提示词、便签、生图、生视频、ComfyUI、本地放大（`enhanceLocal`）和智能矢量（`vectorize`）；`canvas.run_node` 支持运行后五种。放大和智能矢量必须有一条从已有图片来源或本次工作流的图片生成节点连入的边。可以先创建，再用返回的节点 ID 另行提交运行任务。提交后用 `momo_task_get` 查看状态；取消或失败后先检查原因，不自动重复提交。`requestId` 在本次会话防止重复执行，新运行使用新 ID。

放大参数按节点设置传入：

- `engine` 为 `local`（默认）、`vector`、`hybrid`（分区放大：照片与渐变用像素、文字与平面色块用矢量）或 `seedvr`。SeedVR2 会在运行前检查所配置的 ComfyUI 和所选模型；未就绪时报告原因，不自动换方式。`model` 为付费方式，需在 MOMO 内手动运行。
- `target` 可为 `"4k"`、`"8k"`、`"16k"`、`{"longEdge":2048}`，或 `{"mode":"print","wMm":100,"hMm":200,"dpi":300}`。还可设置 `preset`、`modelId`（本地模型 ID）、`tileSize`、`detailStrength`、`contentMode`、`dejpeg`、`faceRestore`、`bitDepth`、`outputFormat`、`seedvrDitModel` 和 `vectorColorCount`，必须使用节点支持的值。手动开启细节模型时请注意其许可。
- 智能矢量可设置 `preset`、`flatColors`、`exportWidthMm`、`exportScale`、`colorMode`、`hierarchical`、`colorPrecision`、`filterSpeckle`、`pathPrecision`、`geometry` 和 `quality`。未知字段、无效值及缺少图片来源会被拒绝。

例如，让 Agent 先查询工作区，然后按实际图片节点 ID 替换 `IMAGE_NODE_ID`，提交：

```json
{
  "capability": "canvas.create_workflow",
  "requestId": "make-local-upscale-1",
  "args": {
    "nodes": [{ "key": "up", "kind": "enhanceLocal", "data": { "engine": "local", "target": "4k", "contentMode": "poster" } }],
    "edges": [{ "from": "IMAGE_NODE_ID", "to": "up" }]
  }
}
```

创建完成后，取 `momo_task_get` 返回的 `result.nodeIds.up` 提交 `canvas.run_node`。运行完成后，同一个查询的 `result.dimensions` 为本次实际宽高；智能矢量的 `result.svgAsset` 提供 SVG 引用、可解析的本机路径和路径数。也可调用 `momo_node_result` 查询当前节点。完整 SVG 正文和媒体编码不会直接放进工具回复；矢量结果不会自动收入素材库。

任务会冻结画布输入、参考顺序和相关设置；审阅前变化需重新提交，运行中变化会停止任务。节点正常写入进度和处理结果不会中断运行。处理结果中的摘要说明实际路径及回退原因；设置页的任务卡也显示放大尺寸或 SVG 状态。既有远程生成仍遵循软件的预算和计费设置。
