# Canvas Bridge

实现：`src/core/agentRuntime/bridge.ts`，复用 `aiWire.applyWirePlan`、`boardStore.insertFragment/updateData`、`runner.collectUpstream/runCanvasTaskNode`。

规划 JSON 仅包含原生 prompt/note/llmText/imageGen/videoGen/comfy 节点和字段白名单。依赖、已有输入、输出端口、重复ID、循环在落图前检查；坏计划整体拒绝。固定ID来自运行ID+任务ID，新图一次撤销事务插入到原图右侧，不移动已有节点。

节点输入签名包含当前真实上游、顺序、节点参数、模型配置和模板。用户改输入或切画布会中止本任务；响应后与写回前再次核对，忽略取消的服务不能覆盖新稿。恢复时已完成任务也核对输入/输出指纹，变化后要求局部返工。

旧结果、任务不明和手动在途请求不能被冒领。产出仍由原runner落原图库，质量报告写为原生便签，用户可以编辑、缩放、保存、撤销和手动继续。新模式没有直接修改React Flow内部对象。

画布与任务文件独立保存：若在落图边界中断，保留 applying 和固定ID供核对，禁止静默重复插图。原画布撤销/历史仍是恢复入口。
