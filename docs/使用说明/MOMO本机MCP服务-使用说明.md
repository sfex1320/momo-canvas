# MOMO 本机 MCP 服务使用说明

在桌面版打开目标画布，进入「设置 → MCP 工具 → 本机 MCP 服务」，开启服务并点击「复制连接指令」，粘贴给同一台电脑上的 Agent。Agent 应先调用 `momo_workspace` 查询真实画布与节点 ID；写入和运行都要在 MOMO 的外部任务列表里点击「审阅并执行」。使用完成可关闭服务。复制指令包含连接密钥，不要粘贴到公开位置。

`canvas.create_workflow` 支持提示词、便签、生图、生视频、ComfyUI、本地放大（`enhanceLocal`）、智能矢量（`vectorize`）、图片编辑（`imageEdit`）和视频放大（`videoEnhance`）；`canvas.run_node` 支持运行生成、ComfyUI 和处理节点。图片处理连接图片来源；视频放大连接一段视频。可以先创建，再用返回的节点 ID 另行提交运行任务。提交后用 `momo_task_get` 查看状态；取消或失败后先检查原因，不自动重复提交。`requestId` 在本次会话防止重复执行，新运行使用新 ID。

放大参数按节点设置传入：

- `engine` 为 `local`（默认）、`vector`、`hybrid`（分区放大：照片与渐变用像素、文字与平面色块用矢量）或 `seedvr`。SeedVR2 会在运行前检查所配置的 ComfyUI 和所选模型；未就绪时报告原因，不自动换方式。`model` 为付费方式，需在 MOMO 内手动运行。
- `target` 可为 `"4k"`、`"8k"`、`"16k"`、`{"longEdge":2048}`，或 `{"mode":"print","wMm":100,"hMm":200,"dpi":300}`。还可设置 `preset`、`modelId`（本地模型 ID）、`tileSize`、`detailStrength`、`contentMode`、`dejpeg`、`faceRestore`、`bitDepth`、`outputFormat`、`seedvrDitModel` 和 `vectorColorCount`，必须使用节点支持的值。手动开启细节模型时请注意其许可。
- 智能矢量可设置 `preset`、`flatColors`、`exportWidthMm`、`exportScale`、`colorMode`、`hierarchical`、`colorPrecision`、`filterSpeckle`、`pathPrecision`、`geometry` 和 `quality`。未知字段、无效值及缺少图片来源会被拒绝。

图片编辑和视频放大可以使用以下参数；工具目录里的参数结构直接来自软件的能力登记表：

- 裁剪：`{"operation":"crop","aspect":"16:9","anchor":"center"}`，或填写原图相对坐标 `rect:{x,y,w,h}`（0–1）。
- 改尺寸：`{"operation":"resize","longEdge":2048}`，或同时填写 `width`、`height`；每边须为16–8192像素。
- 切图：`{"operation":"gridSplit","rows":2,"cols":3}`，最多6行6列；也可填写递增的 `xs`、`ys` 相对切线。返回的图片引用按切片顺序排列。
- 抠图：`{"operation":"cutout","keyword":"人物"}`，可指定工作区返回的对话模型 `modelId`；未指定时冻结当前默认对话模型。需要支持识图的对话模型与本机 SAM/Python。目标定位会发送图片，按对话模型计费或占套餐，费用可能未知；每次审阅最多一次识图调用。运行前请核对任务卡上的模型，点击「审阅并执行」即允许这次调用。
- 视频放大：`{"resolution":720,"batchSize":5,"keepAudio":true}`；短边支持720、1080、1440、2160，批大小为1–33内的4n+1。可指定 `ditModel`、`vaeModel`。需要本机 ComfyUI、SeedVR2 视频节点与模型、可用显存和内存。输出会检查实际尺寸、完整帧数和原音轨；无法核实时保留结果供检查。

抠图或视频环境不可用时会显示原因，不会自动更换处理方式或模型。图片编辑结果会核对尺寸；裁剪与切图还会核对原图对应像素，抠图会核对透明通道与目标。检查不通过时保留结果并提示检查。`enhanceLocal.engine` 的 `hybrid` 是实验性的分区放大，只有调用方明确传入才使用；`imageEdit` 不提供分区放大入口。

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
