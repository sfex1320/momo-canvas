# P19 goalrun：旧放大测试投影适配

家族首跑中 sections 为118通过、21失败（退出1）；grid-context找不到旧enhanceLocal候选（退出1）。两项都因新增必需的derived-upscale，而旧真实记录没有该检查。生产拒绝行为保持。原失败日志保存在red/。

仅修改两个离线测试：先断言未经适配的旧真实放大证据仍被当前生产入口拒绝，再只对内存测试副本按明确尺寸调用真实agentDerivedOutputChecks生成新增项。sections读取旧PNG快照完整保留的IHDR（849×849），输出尺寸为旧记录3840×3840；grid的简化布局快照无节点data，使用同一来源且未设置target的矢量849×849元数据作明确离线输入，输出为旧放大3840×3840元数据。原值、输入、生成项和原因在两项子目录的summary/legacy-projection-adaptations JSON中。

这些是离线布局/压缩测试的当前合同投影，未重新读取或验收旧真实文件，不能把新增项称为旧文件真实复验。磁盘两份旧JSON未修改，生产未新增兼容缺检查的路径。原布局、像素、来源、元数据篡改、60000字上限、归档和complete断言全部保留。

最后复验：sections 140/140通过（原139项+1项旧证据继续拒绝），grid-context退出0；37个实际PNG、36资产、183项检查、11项元数据篡改拒绝完整保留，实际请求45346字，最终completed。两项仅离线桩模型，不监听端口。命令、退出码、脚本SHA、日志在summary.json及各run-result.json。
