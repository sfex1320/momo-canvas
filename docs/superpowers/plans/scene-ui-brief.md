# 智能合成编辑器任务

先读本文件。只编辑 src/modules/canvas/nodes/SceneCompositeNode.tsx、src/modules/canvas/sceneComposite/ 下的组件和 CSS、scripts/qa/scene-composite.html 与 scene-composite.tsx。如需入口注册只告诉主代理。共享类型在 src/core/types.ts，主代理维护，不要修改。工作区很多现有修改不要覆盖。用户已批准直接开发，不再确认、不派子代理、不提交、不启动 tauri dev。

智能合成是通用节点，不限制产品类型。节点含主合成图（单击只选中）、编辑开关，节点附属较宽编辑面板（不要独立工作台）；NodeShell 常驻预览沿用。所有颜色用主题token，NumberInput/ModelPicker/PopSelect复用。固定背景与素材绑定，新增素材多图层。

可用/即将实现接口：
```ts
// core/sceneComposite/state.ts
normalizeScene(data:Partial<SceneCompositeData>):SceneCompositeData
createSceneLayer(source:SceneInput,sourceAspect?:number,backgroundAspect?:number):SceneLayer
applySceneRegion(layer:SceneLayer,region:SceneRegion):SceneLayer
sceneSignature(data:SceneCompositeData):string
// core/sceneComposite/bindings.ts
sceneSources(nodes:AppNode[],edges:Array<{source:string,target:string}>,id:string):SceneInput[]
// core/sceneComposite/runtime.ts
patchScene(id:string,patch:Partial<SceneCompositeData>):void
syncSceneInputs(id:string):void
analyzeScene(id:string,force?:boolean):Promise<void>
runSceneComposite(id:string):Promise<void>
importSceneFile(file:File):Promise<SceneInput>
spawnSceneGeneration(id:string):Promise<void>
saveSceneOutput(id:string):Promise<void>
stopScene(id:string):void
// core/sceneComposite/render.ts
renderScene(data:SceneCompositeData,opts?:{maxEdge?:number,signal?:AbortSignal}):Promise<{src:string,width:number,height:number}>
// geometry.ts
layerMesh(layer:SceneLayer,aspect:number):SceneMesh
samplePath(path:ScenePathPoint[],t:number,aspect:number):{point:ScenePoint,left:ScenePoint,right:ScenePoint}
```

数据类型已定义。brightness=1，temperature=-1..1；ScenePathPoint left/right 半宽以背景宽度为单位，p/in/out均绝对归一化坐标。mesh cols/rows为顶点数。strokes遮挡笔刷为背景坐标；sourcePolygon为源图坐标。

必须功能：
- 上游选择与本地文件导入背景/素材，交换角色；订阅nodes/edges原数组，不返回新引用selector。syncSceneInputs在上游变化effect中调用，幂等不可无限更新。
- 图层选择、复制、前后顺序、隐藏、删除，区域列表/改名/选目标/增加区域/顶点可编辑、区域holes。
- 图上SVG覆盖层：自由平移/缩放/旋转，平面四角/边中点/对角辅助线，路径p点及in/out切线手柄/左右宽度手柄/增删点，网格点拖动；拖动控制点不请求模型，只本地更新预览。
- 模式 free/plane/path/mesh；默认plane/path来自区域，free保持人物比例；选择mesh时从layerMesh产生有效网格。网格点不能被渲染后台自动重置。
- 多边形前景蒙版（在源图预览上画）和背景遮挡笔刷/恢复，图层crop/flip/fill/repeat/offset/opacity/blend/brightness/temperature/feather数值。
- 自动识别可关闭，analysisStatus/error清楚；analysis候选区域显式采用不覆盖人工。新图autoAnalyze=true时调用analyzeScene，运行器自己缓存去重。
- undo/redo可以用boardStore现有历史；拖动可以在编辑器本地缓存一次手势再commit或管理每节点历史，不能每像素填爆撤销。
- 手动输出、PNG保存、创建下游生成节点（仅创建不生成）；数据result是最后成功预览，outputKey与sceneSignature不同须标记待更新。
- 编辑预览用renderScene maxEdge=1000左右，debounce并取消过期渲染；组件卸载释放URL和listener。

根节点可以引用runFlow运行以保持正常runner语义；analyze独立。尽量拆组件，避免一个巨型文件。自行写可打开的QA静态入口/fixtures测试真实交互，不伪造真实识别质量。完成报告写docs/superpowers/plans/scene-ui-report.md，写清验证与限制。
