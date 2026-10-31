# P0 原生与真实媒体报告（2026-10-16）

验收范围为本机Tauri、既有Ollama及既有ComfyUI。T01–T15工程用例通过，具体混合证据分类见 `acceptance-report.md`；不是全目标泛化成功率或生成审美保证。

## 环境与演示

- 既有Momo：`pnpm tauri dev`，真实WebView/Tauri IPC和AppData文件，未用localStorage兜底。
- Ollama：原配置`w5gKFyrb::qwen3.5:9b`。只改验收时内存中的助手选模，不改全局默认、认证或计费服务。
- ComfyUI：原安装、全自定义节点、8909端口；图像模板`SGkN-6oE`，源工作流只读。未安装/下载模型。
- 演示画布：`8NSOcqKn`，名称“P0 原生真实媒体验收 20261016”；主任务`agent_dMprHqFkzXhuuZ`。主链为目标→英文提示词→本地z-image图像。
- 原生UI测试以本机WebView驱动输入/点击真实组件；桌面工具的坐标接口异常后停止其输入。没有将浏览器隔离页面称为原生界面。

## 真实结果

512原图、1536中间版本及1536最新版本均在原图库文件目录；3份SHA/尺寸、原节点、来源与lineage已独立复核。上游正文只执行1次，主Comfy账本4次：首次完成、一次定向取消、两次正常退出后恢复。三份实际图均保留；attempt版本包含取消，资产lineage是有效版本链。

18组脚本和构建通过。脚本多数含隔离执行端口，分类不混用：

| 证据 | 分类与用途 |
|---|---|
| `native-autonomous.json` | 真实UI自然语言规划→2节点自主执行；前一失败另存 |
| `native-question.json` | 真实模型必要标题追问→补答→答案进入实际prompt |
| `native-first-media-verified.json` | 真实关键确认3节点、依赖顺序、512 PNG、原图库、job history |
| `native-supplement.json` | 显式fixture DAG，真实Ollama请求重叠/手动范围/限额；真实Comfy零尺寸错误两次后停止、改64后成功。64图是后端故障fixture，不是AI创作图 |
| `native-cancel.json` | 真实UI暂停，自有Comfy job被中断，另一受控队列哨兵成功，未全局清队列 |
| `native-terminal-cancel.json` | 真实UI取消，本地文本中止、下游0提交；原生校验器拒绝shell工具 |
| `process-interruption.json`、`native-restarted-state.log` | 原生退出前submitted，重开unknown/待核对，未自动重提 |
| `native-running-across-close.json` | 第二次明确queue_running时关闭，服务端success晚于关闭7.648秒 |
| `agent_dMprHqFkzXhuuZ-recovered.json`及`*-verified.json` | 同host/job/attempt恢复既有文件，新增生成0；代码路径只查询/下载，与history ID集合对照 |
| `agent_dMprHqFkzXhuuZ-restart-verified.json` | 完成状态正常关闭/新WebView进程重开，节点/尝试/文件SHA/Comfy history集合不变 |
| `native-preservation.json` | 原12节点内容/位置/连线、原566资产、旧文件及局部返工版本链保留 |
| `native-canvas.png`、`native-library.png` | 真实原生WebView中的节点与原图库可解码预览 |
| `P0原生真实图像小样.momoflow`、`native-export-verified.json` | 原分享包导出/回读3节点2边、内嵌实际PNG；不含账本、凭据，不自动执行 |
| `final-checks.json`、`final-build.log` | 18组回归及前端构建，隔离端口不算真实API |

第一轮正常关闭发生在Comfy已成功但Momo尚未确认写回时，不能用它证明GPU跨关闭执行；第二轮才补齐该证据。均为软件正常关闭，不是强杀、崩溃或断电。恢复清单中的WebView请求是Tauri IPC，不能仅凭它计算直接HTTP POST；采用同job、同attempt、源码只读恢复和history不增的组合证据。

## 本轮修复

1. Comfy回执异步持久化到原attempt，保存冻结host/id/输出范围；即使迟于停止也保留回执。
2. 准备参数/上传完成后，紧贴真正POST重新做提交和配置校验。明确Comfy执行失败进入有限重试，未知情况不重投。
3. 仅用本机单job原子取消API；旧版仅按ID删待排队项，绝不降级全局中断或清队列。
4. 原任务查询/恢复共用原输出选择与下载；输入/模型/模板/画布/归属变化阻止写回；来源、parent/root lineage保留。
5. 规划Schema限定已启用技能，自定义正文要求非空custom；真实资源存在性错误进入同模型一次受限校正。
6. 已答问题成为高优先级补充，答案进入原prompt并持久保留；重复问题和累计超过三问拒绝。
7. 失败、unknown及待审部分产物留在attempt，不能覆盖上一完整有效资产引用。

## 未通过与未验收

- 512图仍出现站内标牌符号，“无招牌文字”的视觉要求未通过。主计划假设还误提未调用的Codex绘画模型；实际执行证据是Comfy回执，不把模型摘要当事实。
- 真实视频、影片纵深/空间连续性、商业海报多比例与OCR/一致性盲测未运行；P1不计完成。
- 云端生成取消及停止计费、所有历史模板实图、断电/强杀、网络分区未验收。
- 窄窗口内若供应商已接受但ID尚未回传/落盘，仍只能unknown并人工核对，不自动重发。
- 原始规划失败和驱动器失败均保留。前者修复后重跑通过，后者包含旧attempt误判、undefined序列化比较、模块HMR引用及选择器错误；不能删除失败来抬高成功率。

## 证据与回滚

根目录 `work/agent-runs/20261016-agent-p0-native/`。`native-backup/`为验收前原生索引；`runtime-fix/before`为子代理本轮增量文本重建快照，注明非字节原件。root各次修复前文本另存`*-before/`，原始混杂Git工作区不重置、不覆盖。应用、任务、图库分别保存，不能声称跨文件数据库事务。

故障专用临时模板已按精确ID移除；原52个模板的workflow/参数核对不变，测试日志/任务不删除。临时9222调试参数只用于验收进程，交付时以无该参数的标准入口重开；不更改全局环境或Tauri配置。服务保持在线，队列清空仅为任务自然结束的观察结果，未调用全局清队列。
