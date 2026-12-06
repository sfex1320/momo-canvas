# stk4-fin PSD合并测试桩修正

本批只修改父代理列出的10份旧测试。未运行测试、esbuild或bundle预检；全仓唯一bundle-check由父代理负责。

## 原因与边界选择

红证据work/build-cache/stk4-fin/bundle-check.log列出10份旧用例的flushAssets/flushBoards缺导出。实际调用链是goalLifecycleHost加载真实derivedLifecycle，新增psdExport条件分支动态加载psdExportHost；静态打包继续载入其本地保存/设计交付图，才触达旧Store隔离桩。

10份用例原来均无PSD/psdExport合同用例；保留真实derivedLifecycle的全部普通分支、业务断言和门槛，在各自现有隔离表中追加psdExportHost精确拒绝边界。inspect/execute/review/export四项一旦被调用均抛出「本专项未开放PSD导出、保存或文件复查」，不返回成功、不接真实Store、不新增noop。其余导出未伪造；AgentPsdFile仅为type import，打包时应消除。psdFileSummary在该10项的实际图中没有运行值调用点，不复制纯函数实现。

## 逐文件修改

- scripts/test-agent-comfy-availability-guard.mjs：现有隔离表新增psdExportHost；归一化psdExportHost路径精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-board-criteria.mjs：现有隔离表新增psdExportHost；归一化psdExportHost路径精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-complete-race.mjs：现有隔离表新增psdExportHost；归一化psdExportHost路径精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-known-stop-resume.mjs：现有隔离表新增psdExportHost；模块名精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-layout-coverage.mjs：现有隔离表新增psdExportHost；归一化psdExportHost路径精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-layout-source-scope.mjs：现有隔离表新增psdExportHost；归一化psdExportHost路径精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-media-evidence.mjs：现有隔离表新增psdExportHost；归一化psdExportHost路径精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-multistep-delivery.mjs：现有隔离表新增psdExportHost；归一化psdExportHost路径精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-review-facts.mjs：现有隔离表新增psdExportHost；归一化psdExportHost路径精确匹配；四项执行导出统一拒绝调用。
- scripts/test-agent-goal-review-scope.mjs：现有隔离表新增psdExportHost；模块名精确匹配；四项执行导出统一拒绝调用。

## 静态核对与未决

- 只新增每文件2行（注释+拒绝桩），未修改现有store桩、现有业务断言、fixture或阈值。
- 保持10文件原CRLF；未改共享qa helper、产品源码或原测试资产。
- 源码实际PSD入口：bridge.ts分别调用inspect/execute/review；derivedLifecycle.ts只在kind=psdExport时调用review；AgentPsdResults.tsx仅按钮动态调用export。四项全部封闭，普通派生检查仍使用真实实现。
- 父代理需串行重跑相关旧测试/针对性打包验收；本子任务没有测试通过结论。
