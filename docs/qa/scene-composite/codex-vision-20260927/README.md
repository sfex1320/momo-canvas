# Codex 视觉附件与后台会话修复

日期：2026-09-27。

## 根因

Codex 分支原来使用 `images.map(shrinkForVision)`。数组遍历会将索引作为第二个参数传入，覆盖 `shrinkForVision` 的 `maxSide=1600` 默认值。因此第一张、第二张变成 1×1，第三张变成约 2×1。不是图片完全没发送，而是图片内容在发送前丢失。

只读核验了与截图文字相符的旧失败会话附件：两例均为 1×1、761 字节。摘要见 `attachment-receipt.json`，未复制完整对话或账号配置。

上轮验收直接调用 Rust 视觉桥，绕过了出错的 TypeScript 压缩入口，不能证明用户实际传图路径正确。本轮补齐该缺口。

## 修复

- `llm.ts` 提取共用 `prepareVisionMessages`，Codex 和其他视觉协议均显式传图片给压缩函数，保留顺序和宽高比。
- 无 `conversationId` 的后台文字/识图请求通过官方 `thread/start.ephemeral=true` 创建临时会话，不保存成新的 Codex 桌面任务。稳定身份的用户对话继续 `thread/resume`；文件任务保留记录。
- 图片生成仍使用独立图片任务，以防旧生成要求串入新改图。没有把每次识别变成绘画请求，也没有删除已有对话。

## 验证证据

1. `scripts/test-codex-vision.mjs` 经过真实 `chatStream` 与压缩函数，只隔离图片解码宿主、IPC。修复前失败：实际 1×1、1×1、2×1；修复后通过：1536×1024、900×1600、1600×800。此测试不是只检查源码字符串。
2. 浏览器生产预处理实际读取室内背景与人物，发送前分别为 1536×1024、576×1024。`background.png` 与 `person.jpg` 是从验收页呈现的待发送附件留存的真实字节；`attachments.png` 是验收截图。
3. `fake_background_vision_is_ephemeral` 在修复前失败、修复后通过。`fake_text_conversation_reuses_thread` 同时通过，确认真实 Rust 桥接发送的临时会话字段与正常续聊隔离。参数依据本机 Codex CLI 导出的协议 schema，而非猜测。
4. 真实会员改图调用 `real_scene_image_return`：附上上述背景，要求只把桌面改成浅绿色，约 49.93 秒返回 1 张 1536×1024 PNG。结果 `returned-image.png`，元信息 `image-receipt.json`，原始流程日志 `real-image.log`。返回图已人工查看，桌面确为浅绿色；没有把输入图当结果。
5. `test-codex-console.mjs`、`test-scene-runtime.mjs`、`test-scene-runner.mjs` 通过，`pnpm build` 通过，保留现有体积警告。
6. 真实整屋识别完成，耗时 286.91 秒。模型正确描述室内场景，20 个区域通过生产解析器；中央主墙、茶几台面和左下座椅的 3 个候选区域因孔洞无效被拒绝，不能把 20 个结构有效区域当作整屋边缘准确率通过。结果见 `vision-response.json`、`plan.json`、`vision-receipt.json`。临时线程 ID 对应的持久会话文件不存在，实际验证了后台识图不再堆积新对话。传图修复不等于识别速度和轮廓精度已解决。

真实场景识别使用生产前端处理后的背景及生产识别提示词，走 `real_scene_keyword_regions`。测试拆分了浏览器预处理与原生桥接，尚不等于原生桌面 GUI 一键全流程验收，也不代表所有识别区域边缘均准确。
