# MiniMax Design 公开行为调研

核验日期：2026-10-16。A＝官方产品说明，B＝官方源码/技术文档，C＝可观察界面，D＝Momo 独立设计。官网宣传与运行验收分开。

| 事项 | 核验结论 | 证据 |
|---|---|---|
| 官网归属 | 公司官网产品导航关联中文/国际 Design 站，两者可访问 | A：[公司官网](https://www.minimax.cn/)、[中文站](https://design.minimax.cn/)、[国际站](https://design.minimax.io/) |
| 意图/规划 | 官方描述主 Agent 理解意图、拆解分配、自动或手动选模 | A：上述 Design 官网；未公开精确追问算法、DAG合同或调度状态机 |
| 专业协作 | 文案、图像、视频、音频 Agent，脚本/分镜/媒体/剪辑在同一画布 | A：Design 官网；不能推断私有进程数或模型实例数 |
| Skills/Harness | 官方明确提及对话创建 Skill、广场流程、插件、专业知识和多轮检查 | A：Design 官网；没有据此声称发现其 Harness 源码 |
| 画布/资产 | 官方介绍自动连接节点、本地保存、资产中心和剪辑工具衔接 | A；内部文件格式/事务/恢复协议未证实 |
| 核心确认 | 官方说明关键节点询问方向 | A；未取得“制作两分钟短片”的可重复完整问答记录 |
| 用户截图 | 可见文档卡、媒体卡、Skill列表、积分不足、检查余额和停止入口 | C：本次用户附件；不证明并发、出片成功或崩溃恢复 |
| SDK/API | 官网关联 API 为模型开放平台 | A/B；未找到操控 Design 桌面工程/画布/Agent 的正式应用 SDK 合同 |
| 源码 | 有 H3 模型/技能和其他官方 Agent 仓库 | B；未找到 Design 应用本体官方源码，不能混称 |
| 失败继续 | 错误和审核入口可观察 | C；未运行商业应用验收幂等、恢复或重试上限 |

官方关联飞书指南本次未能读取，不引用其未读内容。Momo 的持久 DAG、审批、事务桥、质量报告和局部返工属于 D 级独立工程设计。

## H3 本地能力与实际环境分开

[官方 H3 发布说明](https://www.minimax.io/blog/minimax-h3)、[MiniMax-AI/MiniMax-H3](https://github.com/MiniMax-AI/MiniMax-H3)、[官方模型卡](https://huggingface.co/MiniMaxAI/MiniMax-H3)公开 H3-Base 的本地权重/代码与 FL2VA、Ref2VA 路线。不能把当前 H3 写成仅云端。官方标注单段4–15秒、24fps、原生短边768px等能力；这些不能直接作为本机模板能力或实测速度。

完整2K流程还涉及托管 Context-IR、Regenerate-2K 等模块，不能声称整套已离线开源。[Comfy 官方教程](https://docs.comfy.org/tutorials/video/minimax/minimax-h3)提供本地接入和版本要求；本轮优先复用 Momo 的真实模板与 object_info，不自动升级环境或下载权重。[Context-IR API](https://platform.minimax.io/docs/api-reference/video-generation-v2-h3-context-ir)与本地 ComfyUI 请求合同不同。

[H3 Community License](https://huggingface.co/MiniMaxAI/MiniMax-H3/raw/main/LICENSE)不是 MIT/Apache；涉及地域、商用标识、营收条件和再分发要求，不能概括成无条件商用。发布或打包模型前应核对实际部署用途和当前原文。

现场：Momo 配置的 ComfyUI 服务拒绝连接；Ollama 在线。本轮未启动 ComfyUI、未下载 H3、未生成 H3 视频。后续必须逐项核对模板入口、权重、实际资源与输出，不由 RTX 型号直接推断可用。
