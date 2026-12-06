# 导演台 × ComfyUI 隔离走查

日期：2026-11-16。工作区 G:/Project/momo-wt/ux-f，QA 端口 1800。真实 Chromium 新建隔离 context、DirectorStudio/StudioShell 组件与原执行模块；未读取用户 AppData，未调用真实 ComfyUI 或模型。

## 宿主与边界

- scripts/qa/ux-f-walkthrough.html、ux-f-walkthrough.tsx 是组件宿主；scripts/test-ux-f-walkthrough.mjs 启动本工作区 Vite 并运行 Playwright。缓存、TEMP/TMP/TMPDIR 全在 work/build-cache/ux-f。结束关闭自建 Vite 与浏览器，没有接管用户桌面。
- 替身 http://ux-f-comfy.invalid 的 /system_stats、/object_info、/upload/image、/prompt、/history、/view、/queue、/interrupt、/free 全由 route 接管，其他外部 HTTP 拒绝，WebSocket 故意不可用。
- 模板：MiniMaxH3ReferenceToVideo、三个 LoadImage、VHS_VideoCombine，没有视频/音频入口。输出为本目录 ffmpeg 生成的 64×64、3秒有效 MP4；不验证真实 H3 能否达到15秒、目标分辨率、画质或声音。
- 实际 UI 操作：中英两文件一起拖入；真实配方下拉选模板；采用/取消采用；离线点生成；点补缺；在途切项目确认；清理空项目确认与撤销。素材槽和项目创建用隔离API注入，大部分故障场景由API调用原runBatch/stop/cancel；开关通过项目数据设置，执行真实走原队列。

## 逐步记录

| 环节 | 做了什么 | 看到了什么 | 结论 |
|---|---|---|---|
| 新建/双语导入 | 在剧本库拖入同故事中英两个md，各4段显式PROMPT围栏 | 4段各15秒、对白逐字保留；中英配对；locked=true，结构锁开、中文/执行锁关 | 通过；旧locked不能代替执行稿锁 |
| 配方 | 真实项目默认配方下拉选三图替身 | 自动创建r2v，图片容量3，视频0，音频0 | 通过；四份实机工作流导入同步未验 |
| 参考 | 绑定人物甲/乙/场景，并手工首帧 | 无具名首帧入口时保留槽，但未投喂，预检及Take本次请求明示 | 修后符合设计 |
| 容量/编号 | 抽出multipart图片真实SHA256，对照prompt的LoadImage与Take槽快照 | 首段甲/乙/场景，2段起甲/乙/桥接；场景让位且有具体名单；无虚构Picture4 | 严格逐图通过；修前会丢桥接却快照声称4图 |
| 接力 | 4段批量，原grabFrame从有效视频取图；再令相邻前段失败 | 2段起有真实relaySourceTakeId；无视频槽不产生clip；前段无成功结果时不借更早段并清旧槽 | 通过素材路径；视觉连续性未验 |
| 视频规格 | 查15秒24fps提交；另换无规格入口模板 | num_frames=360；无入口Take applied={}，三项明确未应用 | 通过注入事实；假视频规格不作模型能力证明 |
| 清显存/种子 | 连续4段启用清显存，不手填seed | /free四次，seed四个不同值 | 通过；固定seed分支未单独验 |
| 轮询进度 | WS不可用，暂不完成history | /queue轮询显示正在生成 | 通过；真实WS进度未验 |
| 取消批量 | 先暂停history，取消，再允许当前段完成 | 当前段done，后3段未开始清理，无悬空queued | 通过 |
| 停止 | 暂停history立即硬停止 | /interrupt、清queue、/free；当前本地等待与后续批量结束 | 通过替身；真实自定义节点中断未验 |
| 关闭重开/切项目 | UI Store关开导演台；真实项目下拉和AskCard确认切换 | 原任务保留，成功写回原项目，切回可见 | 通过；不等于应用崩溃恢复 |
| 提交后断网 | prompt接受后网络中断，恢复网络手动重跑 | 普通Take变error，错误Failed to fetch；手动重跑新任务成功 | 只证明可新建，未恢复原任务，见建议 |
| 离线点生成 | 替身离线实际点击生成按钮 | 预检统一拦截，新增prompt=0，中文离线提示与「启动与连接设置」入口 | 通过拦截与设置入口；按本轮约束未实际启动真实ComfyUI |
| 资产/选片 | 核本项目谓词，实际采用/取消采用，保留1段采用 | 资产带project/segment/take；其余3段缺片；上游换采用提示下游接力过期 | 数据和界面通过，资产库弹窗筛选点击未单独验 |
| 初剪/导出 | 1/4采用打开初剪，调用FCP7/剪映原入口 | 缺片明确；浏览器导出提示需要桌面端；blob缺原生路径被交付计划拒绝 | 原生XML/草稿、部分采用的原生导出与回开均未验 |
| 重载 | flush项目/资产后reload | scenes/Take/slots逐字保留，但assets.items为空 | 项目记录恢复通过，浏览器媒体不完整恢复；原逻辑不持久化blob，原生未验 |
| 清理空项目 | 创建2个安全空项目，实际确认数量、归档、撤销 | 当前项目保留，2个归档并可恢复；普通click通过 | 修复Toast动作pointer-events后通过，不用force |
| 实际补缺按钮 | 前一步制造失败与缺段后点击实际缺片数量按钮 | 真UI预检后调用原队列并完成缺段 | 通过；补缺数按实时状态，非固定1 |

## 已修

- 未开始空Take在启动恢复和批次finally清理，已提交/严格来源Take仍走待核对；独立单元证据由主README汇总。
- 安全空项目清理与可撤销归档、空白导入复用；来源及范围见empty-projects.md。
- 项目打开/批量前死配方清理、无配方中文指引、共用模板模式推断；见dead-recipes.md。
- 容量裁剪优先保留桥接，图片编号、slotSnapshot与真正上传一致；无首帧及具体挤出名单显示在版本本次请求。
- Toast带动作按钮恢复指针事件，撤销清理实际可点击。

## 建议修、需要 Claude 决定

| 现象/影响 | 建议 | 范围 |
|---|---|---|
| 普通非bible Take提交后断网标error，无原promptId查询恢复入口；重跑可能重复生成 | 通用Take保存提交回执和promptId，断网进unknown，可查询回收原任务；未证终态前不自动重投 | 中至大：队列/Take/服务回执/UI及集成测试 |
| 浏览器项目恢复但媒体/资产索引不恢复，不能跨会话制作 | 明确临时媒体提示，或设计IndexedDB持久化与配额/迁移 | 提示小，完整媒体持久化中至大 |
| H3版本可切换，但没有并排A/B入口，context只留compareTakeId | 决定恢复同步A/B监看、音频互斥，或正式说明只支持切换 | 中：监看与布局 |
| 本地预检容量warn未总在提交前确认卡展示 | 决定是否展示参考裁剪预演；现有Take详情能回看 | 小至中 |


普通非bible Take的手动重跑成功只是新任务成功，不能称为原结果恢复；应先去ComfyUI原队列/历史核对，避免重复。

## 不是问题 / 符合设计

无视频/音频入口就不能投喂外部视频/录音；接力只取桥接图。手工首尾帧无入口时保留项目但不投喂。容量裁剪只影响本轮子集，不删原素材。applied只写真正注入项。取消批量等当前段结束，硬停止立即结束等待。切项目结果归原项目。中文稿保存，模型走英文六段执行稿，运行说明注入detailed_description。浏览器导出拒绝原生操作，没有伪造成功。离线提示的「启动与连接设置」已连到现有本机启动设置；本轮按约束不启动真实软件，不把未实机启动算产品缺陷。

## 证据

最终命令 node scripts/test-ux-f-walkthrough.mjs，退出码0；16/16检查通过，130次替身请求、13次替身提交，pageerror为0。JSON保存请求、提交、逐图hash、状态和pageerror；walkthrough.log保存输出。walkthrough-capacity-before.json为修前证据。

截图：screenshots/h3-light.png、h3-dark.png、h3-black.png、h3-narrow.png、take-request-capacity.png、take-unapplied-spec.png、post-partial.png、offline-precheck.png、switch-running-askcard.png、cleanup-askcard.png。

早轮两个夹具问题已修：导入先写scenes后异步配中文，断言需等zh完成；补缺数同时包含预先制造的失败段，不能写死1。multipart hash需只截图片part，不能把overwrite字段算入。以上未删除产品断言。

