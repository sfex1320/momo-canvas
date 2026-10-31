# 几何与渲染任务

先读本文件。只编辑 src/core/sceneComposite/geometry.ts、render.ts、renderWorker.ts（可额外私有渲染文件）、scripts/test-scene-geometry.mjs、scripts/test-scene-render.mjs。不编辑 types.ts 或其他人的文件。共享类型已在 src/core/types.ts：ScenePoint/Quad/PathPoint/Mesh/Layer/Region/CompositeData。

用户已批准通用智能合成：自由摆放、平面四角、S 形道路路径铺贴、网格变形；自动初稿可手调，不能用提示词冒充实际变形。中文注释。工作区有其他任务，不撤销、不提交、不新建 worktree。不要启动 tauri dev。不再请求用户确认。不派子代理。

接口固定：

```ts
mapQuad(quad: SceneQuad,u:number,v:number):ScenePoint
samplePath(path:ScenePathPoint[],t:number,aspect:number):{point:ScenePoint,left:ScenePoint,right:ScenePoint}
layerMesh(layer:SceneLayer,aspect:number):SceneMesh
validateMesh(mesh:SceneMesh):void
renderScene(data:SceneCompositeData,opts?:{maxEdge?:number,signal?:AbortSignal}):Promise<{src:string,width:number,height:number}>
```

aspect 是背景宽/高。path p/in/out 均归一化坐标，left/right 半宽为背景宽度单位。mesh cols/rows 为顶点数量 points 行优先，uv 可选。quad 左上右上右下左下。必须可处理矩形/梯形和局部网格；不能靠整体仿射假装透视。路径曲率与宽度可变，用稳定曲线采样+弧长 UV，不得网格折叠；全局镜像在 flipX/Y 处理，不靠反转网格方向。

renderScene 读 background.src、layers[].source.src。每层 fill contain/cover/stretch/repeat，repeat 和 offset，crop归一化源框，flip，opacity，blend(normal/multiply/screen)，brightness(1默认)、temperature(-1..1)、feather(背景像素)，sourcePolygon(源图归一化抠图)，strokes(背景归一化遮挡笔刷，radius背景宽度单位，erase=true擦除，false恢复)。regionId 可限制到 polygon，holes 永远扣除；所有 layer 不加 region 时正常自由合成。保留背景之外未编辑像素。

预览 opts.maxEdge 可降采样；默认按原尺寸，超出 32MP 或边长16384明确报错不静默缩小。预览与导出同算法。主线程仅做小工作；优先 OffscreenCanvas worker 渲染，兼容不可用环境且取消不中途发布过期图。图片读取需可注入测试或分离纯 raster 核心；无需新依赖，测试可找到现有 @napi-rs/canvas 或使用纯像素渲染输入。

先写行为测试运行失败再实现：几何角点/透视中点手算，S形不同走向，宽度渐变，折叠拒绝；像素合成alpha、层序、hole、sourcePolygon、区域外保留；不要只测源码字符串。实现完成把验证命令/结果/限制写 docs/superpowers/plans/scene-geometry-report.md，简短回复结果。可查官方技术文档，勿调用付费模型。
