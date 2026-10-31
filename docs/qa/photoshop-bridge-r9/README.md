# Photoshop 专用模型桥 R9 源码与离线验收

2026-10-04。按既有MOMO AGENTS，复用私有画布单项计划、模型设置、真实费用审阅、落盘提交意图和资产账本，补subject-mask/reference-style/texture实际请求/执行/发布路线。没有新增节点或模型设置；普通三个分支入口与旧Photoshop image-edit来源兼容。

所有四种模型任务均有真实executionKind，当前worker上线才发布能力。reference-style冻结第二张实际图像的ID/SHA/owner及snapshot，并在费用审阅再核。subject-mask要求原尺寸、等RGB灰阶、不透明、非退化输出；前端算法和Rust服务均校验，实际发布PNG L8＋真实sRGB块、8位alpha规范元数据，原始模型文件仍由现有资产库保留。texture/reference-style原尺寸硬守门，不静默缩放。四任务用户提示词统一6000字符。

自定义单图模板保留image-edit/subject-mask/texture；只有`{{images}}`或`{{image}}`和`{{image2}}`并存才发布reference-style，创建/审阅/提交均核当前任务子集，第二张实际参考不能被模板丢弃后继续收费。旧worker缺子集时保持image-edit兼容。

本轮测试：请求5、专用计划6、worker8、PNG交换2、现有费用账本执行17，完整前端tsc通过；隔离include生产Rust bridge-server的probe10项通过。测试均为隔离资产/runner、没有实际付费模型、桌面/应用操作或Photoshop。原生Undo/保存回开、语义蒙版质量、风格一致性和完整Tauri发布加载尚未认证。

跨工程说明和SHA清单在`G:\Project\Photoshop 插件\docs\evidence\r9-legacy-momo-source-report.json`及同名Markdown；本项目未被自动启动、重启或发布，本轮仅完成源码与内部验证。新任务依赖MOMO正常发布构建、用户自然关闭/重开新版加载后才可在Photoshop握手获得能力，不能以源码存在冒充正在运行的服务已更新。
