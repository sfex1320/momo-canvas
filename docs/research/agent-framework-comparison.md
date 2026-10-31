# Agent 框架与媒体技术比较

核验日期：2026-10-16。许可/平台来自一手仓库和文档；集成成本是基于本项目现状的工程判断。已检查公开发布记录，匿名GitHub API受限时未编造精确最后提交日期。

| 方案 | 真实仓库/许可 | Windows/WebView 与本项目适配 |
|---|---|---|
| LangGraph | [Python](https://github.com/langchain-ai/langgraph)、[JS](https://github.com/langchain-ai/langgraphjs)，MIT | JS可用；检查点/中断/图调度适合参考，具体存储须适配Tauri，不能直接假设Node SQLite能运行。迁移成本中 |
| Deep Agents | [Python](https://github.com/langchain-ai/deepagents)、[JS](https://github.com/langchain-ai/deepagentsjs)，MIT | 当前JS有`deepagents/browser`，不是仅Python。默认文件/子Agent工具需收窄成Momo授权工具，成本中高 |
| OpenAI Agents | [JS SDK](https://github.com/openai/openai-agents-js)，MIT | 工具、handoff、审批和RunState可用；完整SDK的宿主支持需核对，Realtime浏览器支持不等于所有API适配WebView。多供应商/收费幂等仍由Momo解决 |
| CrewAI | [官方仓库](https://github.com/crewAIInc/crewAI)，MIT | Python，Windows有安装说明；引入常驻桥与第二套状态/模型成本高 |
| Microsoft Agent Framework | [官方仓库](https://github.com/microsoft/agent-framework)，MIT | .NET/Python与Windows可用；增加非TS运行时，P0侵入高 |
| Dify | [官方仓库](https://github.com/langgenius/dify)，Apache附加条件 | 多租户/前端标识另有条件；Windows自部署常用Docker/WSL2，多服务，不适合替换本地画布 |
| Flowise | [官方仓库](https://github.com/FlowiseAI/Flowise)，Apache主体，enterprise/指定文件商业条款 | Node服务；不是能直接嵌入现有React Flow的无状态组件，重叠大 |
| n8n | [官方仓库](https://github.com/n8n-io/n8n)，Sustainable Use等条款 | Node/Docker可用，商业嵌入需核对许可；适合外部连接器参考 |
| Agent Skills | [规范](https://agentskills.io/specification)、[仓库](https://github.com/agentskills/agentskills)，规范Apache 2.0 | Markdown可低成本复用；每个技能/脚本许可另算，说明文本不授予工具权限 |
| MCP | [TS SDK](https://github.com/modelcontextprotocol/typescript-sdk)、[规范](https://modelcontextprotocol.io/specification) | Tool边界，不是调度器。当前仓库LICENSE有MIT→Apache迁移说明，安装时锁定版本核对；复用现有MCP |
| 轻量TS状态机 | 本项目源码 | 与已有runner、Zustand、persist最低侵入；必须自证持久化、锁、取消、费用、恢复和测试 |

选择：P0采用轻量TS Runtime，保留未来替换内部调度实现的端口。无需新增依赖。参考[LangGraph中断](https://docs.langchain.com/oss/javascript/langgraph/interrupts)与[持久化](https://docs.langchain.com/oss/javascript/langgraph/checkpointers)、[OpenAI审批示例](https://github.com/openai/openai-agents-js/blob/main/examples/agent-patterns/human-in-the-loop.ts)。任一框架的序列化都不自动解决远端收费去重。

## 媒体工具

- [ComfyUI](https://github.com/Comfy-Org/ComfyUI)：GPL-3.0，Windows/HTTP/队列已有支持；参考[官方API示例](https://github.com/Comfy-Org/ComfyUI/blob/master/script_examples/websockets_api_example.py)，复用本项目模板、上传、状态和资产链路。
- [FFmpeg](https://ffmpeg.org/download.html)：主体LGPL，可选GPL构建影响二进制发行条件，[许可说明](https://ffmpeg.org/legal.html)。优先复用已有时间线与CLI，记录实际构建选项；不新增渲染服务。
- [Remotion](https://github.com/remotion-dev/remotion)：React视频渲染适合动态图形，但引入Node/浏览器环境；[自定义许可](https://raw.githubusercontent.com/remotion-dev/remotion/main/LICENSE.md)有组织规模与商业条件，不能称全部MIT。P0不引入。

## 可靠性保证

提交意图先保存；依赖满足才调度；总并发/每模型/本地GPU与节点在途锁；仅取消自己拥有的任务；未知提交恢复进入核对，不自动重投；费用未知明确显示并受次数授权；局部闭包返工保留旧资产。上述保证均需真实代码和测试，不能只靠系统提示词。
