# 合并后隔离测试新增执行边界

## 红证据与来源

- 父代理唯一bundle-check进程的日志：`work/build-cache/stk4-fin/bundle-check.log`。image-output-checks及image-output-options均报无法解析`./psdExportHost`；local-execution-scope报无法解析`./svgDrawExecution`。本子任务没有运行测试、esbuild或预检。
- `reviewAgentOutputs`当前首分支仅在task.kind为psdExport时动态调用reviewAgentPsdExport。image-output-checks按AST抽取此生产函数到root的stdin，既有derivedOutputHost/derivedNodeHost/multiStepRunner均已显式拒绝；PSD新分支未补入，因此解析器按root错误寻找宿主。
- image-output-options自身从root导出真实规划/选模/MCP模块，实际生产文件的相对导入不需改写；其末尾动态导入image-output-checks执行合成像素核验，bundle-check还原这个嵌套build时继承同一缺桩。修checks后覆盖两项，不为options增加重复解析逻辑。
- local-execution-scope的compileFunction在agentRuntime目录组装bridge与runner.ts的AST；runner.runCanvasTaskNode新增矢量分支导入`./svgDrawExecution`原应相对src/core，但AST片段在agentRuntime。bridge的inspectAgentTask/executeAgentTask新增`./psdExportHost`分支同样不属于本Comfy专项。

## 最窄修复

- image-output-checks：既有denied解析名单仅追加psdExportHost；reviewAgentPsdExport导出为显式throw拒绝桩。图像PNG/GIF/SVG的像素/字节检查继续真实；task.kind误入PSD立即拒绝，不能产生通过证明。
- local-execution-scope：compileFunction插件仅精确拦截`./svgDrawExecution`和`./psdExportHost`，runSvgDrawNode与PSD inspect/execute/review全部显式throw。没有将执行模块设成external从而允许运行时require，也未加载其Store/持久化/模型依赖。
- 不改共享helper、业务断言、允许/拒绝范围或真实Comfy队列。未改resolveDir，避免影响该函数同时抽取的bridge与已有派生纯模块。
- 实际变更文件仅scripts/test-agent-image-output-checks.mjs和scripts/test-agent-local-execution-scope.mjs；scripts/test-agent-image-output-options.mjs经追踪无需改动。测试结果由父代理统一串行运行后登记。
