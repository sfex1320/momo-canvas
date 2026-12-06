# 三项媒体链测试隔离合同收尾

本轮唯一全仓 bundle-check 的已有红证据：`work/build-cache/stk4-fin/bundle-check.log`。没有运行额外测试、esbuild 或预检。

| 文件 | 红证据 | 静态调用链与修复 |
| --- | --- | --- |
| `scripts/test-agent-media-integration.mjs` | runner 桩缺 `collectUpstreamParts` | 入口导出 `derivedLifecycle`，新增 PSD 分支惰性导入 `psdExportHost`，其文件/Store 链进一步拉入 `runtime` 和 runner；原音频协议与音频 S3 并不调用此分支。在现有 resolver 单独匹配 `psdExportHost` 并导出明确抛错的检查、执行、读回边界，保留真实音频计划、预算、证据与 S3 模块。 |
| `scripts/test-agent-media-offline-chain.mjs` | boardStore 桩缺 `defaultData` | 同一新增 PSD host 链拉入真实 Runtime/bridge，越过本用例原先以 AST 抽取的 landing、runner 与模型模块。在现有 basename 隔离表补 PSD host 三项抛错函数，保留原真实声明提取、计划落图、调度、音频/配音执行、完整音频像素/样本与完成证据检查。 |
| `scripts/test-agent-multi-chain.mjs` | boardStore 桩缺 `flushBoards` | 本用例直接保留真实 bridge，bridge 的 PSD 惰性分支拉入 host 的保存链；分镜/角色卡场景不开放 PSD。在现有 ports 表补 PSD host 三项抛错函数，原 bridge、scheduler、CanvasRunnerPolicy、多阶段生成器和图片请求账本照常使用。 |

约束：未补空成功或 noop，未接真实 Store，未更改业务断言或阈值，未变更共享 helper。PSD 分支误选会因明确异常导致原业务断言失败；不是把新能力假装成功。既有音频/分镜所用只读纯函数与真实代码均未替换。最终定点运行和失败 probe 由主代理串行完成。
