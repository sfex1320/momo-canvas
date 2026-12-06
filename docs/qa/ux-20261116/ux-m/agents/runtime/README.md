# 模糊锐化运行桥子任务

修改范围：
- `src/core/blurSharpenRuntime.ts`：节点会话执行、Worker 信号、运行登记、单步撤销新节点/连线、按实际操作入库。
- `scripts/test-blur-sharpen-runtime.mjs`：真实任务控制/落位模块，画布/图片计算/资产边界桩。

验收：
- 首轮 TDD：`node scripts/test-blur-sharpen-runtime.mjs` 退出码 1，缺少待实现模块（预期红灯）。
- 实现后：26/26 通过，退出码 0。完整输出 `test.log`；条目 `runtime.json`。
- 覆盖原图不变、下游节点与边同一步撤销、绝对位置/避让、局部/整图标签、真实参数、资产 `boardId`/内容去重、互斥、取消及迟到回包、换源/切板/删源/关会话/改参数守卫、收录阶段取消/删改成品/切板、收录失败不回滚。
- 本子任务不运行整仓类型检查，父任务完成共享接口后统一执行。未调用真实媒体模型、用户桌面软件或原生服务。

接口：
- `applyBlurSharpen(id)`，从 `mediaEdit` 读取 `filterSessionId/filterSource/filterMode/blurRadius/sharpenAmount/mask/brush`。
- `blurSharpenTaskId(id)` 为 `blurSharpen:${id}`；任务登记 `editor: media`、`mediaMode: blurSharpen`。
- Worker 输出 `local` 为有效非空选区。运行桥不向正式请求传预览尺寸。
- 所有取消消息含“已取消”，适配现有 `isAbortError` 的消息识别规则。
