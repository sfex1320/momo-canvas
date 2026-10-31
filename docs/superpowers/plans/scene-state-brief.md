# 智能合成状态、解析与提示词任务

先读本文件。只编辑 src/core/sceneComposite/{state,bindings,analysis,prompt}.ts 与 scripts/test-scene-state.mjs。共享类型 src/core/types.ts 已由主代理写好，不修改。不要编辑runtime/runner/UI。用户已批准直接实施；不派子代理、不提交、不启动 tauri dev。中文注释和错误。测试优先写行为用例，运行失败再实现。

接口必须固定：
```ts
normalizeScene(data:Partial<SceneCompositeData>):SceneCompositeData
createSceneLayer(source:SceneInput,sourceAspect?:number,backgroundAspect?:number):SceneLayer
applySceneRegion(layer:SceneLayer,region:SceneRegion):SceneLayer
sceneSignature(data:SceneCompositeData):string
sceneSources(nodes:AppNode[],edges:Array<{source:string,target:string}>,id:string):SceneInput[]
resolveSceneInputs(data:SceneCompositeData,sources:SceneInput[]):SceneCompositeData
parseSceneAnalysis(value:unknown):SceneAnalysis
buildScenePrompt(data:SceneCompositeData):string
mergeScenePrompt(own:string,upstreamTexts:string[],sceneTexts:string[],enabled?:boolean):string
```

state：schemaVersion1默认idle/autoAnalyze true/layers regions []/promptExtra ''。createSceneLayer生成中央等比quad，mode free，path默认可编辑S曲线(3-4点，含in/out)，其他控件合理默认 brightness1/temp0/opacity1/normal/contain/repeat[1,1]/offset[0,0]/crop[0,0,1,1]/strokes[]。签名只含背景、图层、区域、提示词等实际合成输入，排除结果、运行状态、analysis缓存；规范化加载损坏值需要可见错误/无效候选警告，不悄悄把无效四角变成成功。

bindings：按上游画布位置首次列图，group递归展开并过滤ignored，nodeMainImage兼容当前图片类（可直接读data源避免引入store），包括sceneComposite.result，comfy当前结果、enhanceLocal.result、角色卡多槽，稳定nodeId+slot。绑定跟随相同来源新选中图，但列表重排不换角色，源删除/忽略/断线明确中文错误。nodeId缺省表示本地素材照用。未绑定时只自动一次：第一图背景后续图新素材；inputsBound防自动补绑。背景换图清空旧区域和analysis缓存且旧几何不得悄悄适用新背景（可要求重新校准并保持旧输出但置error）；设计换图保留摆放清抠图/蒙版。讨论任何歧义发主代理。

analysis：导出 SCENE_ANALYSIS_SYSTEM 字符串，要求JSON {summary,regions:[{id,name,semantic,polygon:[[x,y]],holes:[...],quad?:[[...四点]],path?:[{p,in?,out?,left,right}]}]}；模型只返回真实可见区域，归一化坐标，曲道路需独立连续路径/两侧宽度，孔洞遮挡分离，人物等不当路面。parse严格数组长度/有限坐标/自交/退化/四角顺序/控制点数/宽度校验，有效候选保留无效项warnings；全无有效候选则抛中文错误；模型自报confidence不包装准确率。不执行模型调用，这由主runtime负责。

prompt：按可见图层最终位置/region/mode构建中文说明，保留人物身份、文字图案、构图镜头、曲线路径和遮挡，说明真实感编辑目的不编造对象。promptExtra附加。merge: own非空时仍合并sceneTexts唯一项，其余upstream文本仍维持旧行为（只有own为空时使用），enabled=false过滤sceneTexts并保留其他upstream；同样文字仅一次，不能改写手写字段。多个合成输入的图片编号由runner给sceneTexts加标签。

专项测试包括稳定绑定、换图失效、删除失败、本地输入、ignored/group/角色槽图序、signature状态稳定几何变化、解析坏四角/S路径/holes/空结果、own+scene合并与关闭、隐藏层不进提示词。完成写docs/superpowers/plans/scene-state-report.md记录命令结果并简短回复。
