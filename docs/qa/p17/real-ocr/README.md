# P17 真实 OCR/LaMa 去字端到端（合并 A1–A3 后）

- 运行：沙箱外 `scripts/p12-text-real-e2e.mjs`，夹具 `work/build-cache/parts-fixtures/autumn-poster-screenshot.png`，端口 1672。原始报告 5.5MB 已随临时目录清理，摘要见 `summary.json`。
- 通过：重复行、深色残留、框外像素、PDF 可检索；「模型不听话」场景 16/16 全过。
- 未通过（门槛未改，如实保留）：
  - single、mixed：「每条最终文字墨迹占满原位置」，3–5 行界面小字 IoU 0.43–0.69（门槛 0.70），中心偏移都在 0.25 以内；
  - merged：另有 2 行两次 OCR 文案不一致（「银杏留言板…」「相对短动」），精确匹配找不到对应行，所以 IoU 记 0，中心偏移也连带不过。
- 海报正文「秋日」「限定美好」全部通过。
