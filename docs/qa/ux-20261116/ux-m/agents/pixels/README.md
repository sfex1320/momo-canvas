# 模糊锐化像素内核与 Worker 交付

允许修改的四个文件：`src/core/blurSharpen.ts`、`src/core/blurSharpenClient.ts`、`src/core/blurSharpenWorker.ts`、`scripts/test-blur-sharpen.mjs`。

- 线性 sRGB 通道处理；模糊预乘 Alpha 后卷积，再解预乘。锐化保留原 Alpha。
- 半径指高斯标准差。小于 2px 使用精确可分离核（3σ 截断）；其余使用三次盒式方差匹配近似。先延伸原始边缘到三次核的总支撑范围，避免中间边缘重复延伸造成偏色。
- 锐化半径：`clamp(原图长边 / 1600, 0.6, 2.4)` px。软阈值为原像素附近 3 个 sRGB 灰阶对应的线性差；反锐化变化限于原像素每通道 ±8 阶，并在暗/亮端衰减。
- 羽化：`clamp(max(笔刷直径 × 0.12, 原图长边 × 0.002), 2, 32)` px。用 3/4 chamfer 内向距离及 smoothstep，仅在原选区内混合，选区外直接复制。全空蒙版按整图处理。
- 缩小预览按原图像素参数乘缩放比。结果 `local` 表示有效非空选区，`radiusPx` / `featherPx` 为原图单位，`effectiveRadiusPx` / `effectiveFeatherPx` 为本次处理单位。
- 8 位 PNG 输出，采用固定亚 LSB 有序抖动；与现有 Canvas 本地编辑相同，浏览器解码到 8 位 sRGB，不保留原 ICC 或 16 位容器。GIF 用第一帧、SVG 安全栅格化。超限明确拒绝，不静默缩小原图。
- 上限：单边 8192 / 2400 万像素，输入字节 128MiB。核心逐通道复用两个 Float32 缓冲；非不透明输入额外保留一个 Alpha Float32 缓冲，选区只留一个 Uint8 距离缓冲。
- 客户端在 Worker 成功、失败、取消时立即 terminate；不回退到主线程计算。传递可转移图像/蒙版字节，不把大 dataURL 发进 Worker。

## 测试

`node scripts/test-blur-sharpen.mjs`：退出码 **0**，11/11 通过，完整日志 `core-test.log`、指标 `results.json`。

TDD 红灯：新增测试先于实现执行，因缺失 `src/core/blurSharpen.ts` 退出 **1**，日志在上一级 `pixels-red.log`。

高斯与朴素二维参考的 sigma 0.5 / 1.5 / 4 / 8：平均绝对误差 0.145 / 0.224 / 0.337 / 0.361 阶，最大 1 / 1 / 2 / 1 阶；黑白边界中间值 191。

2400×1430、sigma20、原尺寸纯内核：581 / 993 / 1105 ms，中位 **993ms**。核心缓冲 58,857,188 字节（17.15B/px，含输入输出；不含 PNG 编码器和浏览器解码器）。进程 RSS 约 189MB。该计时仅说明纯内核，Worker 解码/编码总耗时由集成界面测试另记。

一次并行集成期间的 `npx tsc --noEmit` 退出 **2**，只有共享文件正在修改所致的 `backgroundFit.ts` 未使用变量与 `uiStore.openMediaEdit` 模式联合未补项错误，未涉及本四个文件；日志 `tsc.log`。最终整体 tsc 由父任务验收。
