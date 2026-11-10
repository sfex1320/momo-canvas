# P18 Agent 真实验收（MOMO 调试实例，Codex 会员额度，免费本地能力）

目标：「把画布上的线稿免费本地放大到 4K；把同一原图转智能矢量；用真实排版工具整理成三个分区：原图、放大、矢量」。全程只用新建测试画布、会员额度对话调用、本地放大和矢量，付费图片/视频接口调用 0。用户批准 3 个目标，后追加批准 1 个，共 4 个。

| 目标 | run | 到达哪一步 | 暴露并修复的问题 |
|---|---|---|---|
| 1 | `agent_Y_vn2ovAJmVzwL` | 规划、两节点执行成功（放大 3840×3840 门禁通过；矢量 36 路径），任务卡 needs_review | ① 放大节点新增输出字段未进「输出字段清单」，被判为用户改了输入（G1fix，单一清单＋AST 守卫）；② VTracer 的 `<!-- Generator -->` 头让 SVG 检查误判（G1fix） |
| 2 | 未落 run | 规划校验失败 | ③ Codex 严格模式 null 字段在同 kind 双分支上未还原（G1fix2） |
| 3 | `agent_bIbCqk1iS7C0Ix` | 两任务 succeeded，排版 unmet；`names` 调用记 unknown，原任务按设计拒绝继续 | ④ 派生产物不算可证明成果、原图无分区归属、措辞未解析、`names` 应为 blocked（G2fix） |
| 4 | `agent_LaUKGcWZfod5rP` | 两任务 succeeded；**一步排版真实成功**（画布出现 原图/放大/矢量 分区组）；总控发出 complete，被交付门以「多一个『其他』组、三区存在歧义」拒绝 | ⑤ 总控请求超 6 万字（G2fix2、G2fix3、G2fix4 去重，上限未改）；⑥ 纯过程记录不再单独成组（G2fix3） |

**未真实走通的一步**：第 4 个目标的最终 complete。修复（过程记录不成组、请求去重）只在真实账本夹具和离线测试上验证过；该测试画布已带有修复前建的「其他」组，原任务继续时仍判歧义，且请求仍略超上限（61890 字，G2fix4 针对此项）。需要再跑一个新目标才能证明端到端完成，未执行。

**已真实验证**：Agent 自主规划 `enhanceLocal`/`vectorize`；两种派生节点执行与本地确定性校验全部通过；按原文分区的一步排版生成正确的三个分区组；`names`、未知回执的安全拒绝按设计工作。

夹具：`scripts/fixtures/agent-real-derived-run.json`（目标 3）、`scripts/fixtures/agent-real-derived-run-layout.json`（目标 4）。
