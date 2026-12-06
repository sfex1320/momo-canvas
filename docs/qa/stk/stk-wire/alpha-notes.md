# Alpha 核验变更记录

新增断言：

- 纯像素 Alpha 250–254：核心数固定 1200；RGBA 中 Alpha 必须精确相等；RGB 两字节往返误差允许、三字节拒绝。Alpha 255 既有逐字节用例不变。
- 透明占比在拆分与独立检查间相同，并落在含主体与透明留边的合理范围，防止近不透明主体被误算为透明。
- 本地真实 g26-transparent.png 缩放拼成 3×3；检查仍有 Alpha 254 核心，按对象拆分、9 张、核心>0、pixelsEqual/corePixelsEqual/edgePassed 为真，透明占比不是接近100%。不修改原夹具，不发模型请求。
- 不修改既有断言和边缘阈值。

本子任务仅运行 `node --check scripts/test-sticker-split.mjs`，退出码 0；业务测试由主智能体统一串行运行并汇总。

实现文件：`src/core/imageAlphaRules.ts`（共用阈值与单像素往返规则）、`src/core/stickerSplit.ts`（核心与透明统计、同源比较）、`src/core/runner.ts`（生成诊断动态读取共用阈值）、`scripts/test-sticker-split.mjs`（新增断言及缓存路径）。原有 CRLF 保持。

主智能体已运行纯像素 RED，退出码 1；新增用例按预期失败于 `0 !== 1200`（核心计数）。日志 `work/build-cache/stk-wire/red-alpha.log`。产品修复后测试待主智能体统一运行。
