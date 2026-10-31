# build15 平面Logo与引擎流程修复验收

本项属于现有MOMO矢量重建专项，正文1.1/第18节授权不变；不替代Agent/绘画，不新建软件/节点。用户明确目标为黄色Logo、红色背景，过渡像素用于测量边缘而非独立设计色块。

证据根目录：`work/agent-runs/20261021-vector-quality-repair/`（下称W2）。客户原图、SVG、PNG、AI及源点只在本机local-only保留；未上传Kimi/GLM、外部网站或放入便携包。根端本机审阅真实结果，独立交叉审查使用代码与合成输入。

## 实现与当前事实

- 受约束引擎新增显式平面主体色分区：新草稿默认2色（含背景），旧稿不强制迁移。2..16整数硬门，不透明输入限定明确；透明输入保留原Alpha路线。原有保护、选择、原图对比、局部重算、取消、撤销、质量定位均复用。
- 原尺寸抗锯齿混合像素归属、官方亚像素细化与边界优化后，使用精确接点谱系、严格源/贝塞尔/孔洞拓扑检查。源局部冲突有原测量和位移记录，保护区更严；不能把像素接点当设计关键点。受影响边依次尝试带精确见证的局部折线、保留保护点的有限RDP、原测量折线，每边最多3次改变，总预算min(3E+1,512)。每轮重验源/曲线/环，不退回整图像素格，不降低测量或拓扑门。
- 切引擎保留手动偏好，实际提交按引擎能力投影；不支持的保护/锁色/文字/平面设置明确标“本轮不参与”。候选冻结实际请求，旧预览不会因改设置被冒充新结果。质量FAIL允许再整图生成，仍禁止应用。
- 参数说明区分受约束0.05..2源像素容差、质量档0.5..8无量纲tau、VTracer固定预设无效容差隐藏；锁定填充不合并分区。
- 真实质量档调用已存在，但本轮GUI发现SVG标准渐变color-interpolation被native及前端各自拒绝。原失败保留，修复只允许两种gradient标签的auto/sRGB/linearRGB枚举，原脚本/外链/未知值/其它标签过滤保留。修后在真实Tauri界面完成三个引擎独立整图、实际PNG预览及SVG保存。

## 已实测证据（持续更新）

| 项目 | 实际结果 | 证据 |
| --- | --- | --- |
| ROOT核心/动作 | 29/29、35/35，独立复跑同结果 | root-flat-core.log、root-flat-ui.log、final-independent-*.log |
| 布局 | 原4条过时fixture断言失败保留；修正调用点和真实场景后全部通过 | regression-rebuild-ui.log、root-layout-GREEN.log |
| 类型/格式/前端构建 | 最终tsc、eslint、前端build实际exit0；没有全仓Rust批量格式化 | root-final-tsc.log、root-final-lint.log、root-final-front-build.log |
| worker完整回归 | 最终93单元+9集成，全部通过；8份旧黄金文档与SVG逐值保持 | worker-simplify-metrics-full.log |
| 新几何独立复核 | 真实RED中的孔洞/面积两P1及预算P2已关闭；精确curve/witness、局部原子性与旧闭环合同隔离已交叉审查 | curve-proof-cross-review.md、partial-fallback-cross-review.md |
| 原图CLI | 首轮128轮19.30秒失败保留；有限进展修后19.099秒，最终简化版23.817秒真实exit0 | formal-flat-original-{1,2,3}/report.json |
| 原图结构 | 最终127面、157共享边、2填充、2472个Cubic、35058个Line；无sourceBoundaryFallback；相对前版59156个Line减少约40.7% | formal-flat-original-3/report.json |
| 原图局部前版 | 3.045秒，仅1关联边重算，其余156边逐值一致；源/面/flatProfile保持；最终GUI局部另列证据 | formal-flat-local-1/report.json |
| 真实MOMO最终局部 | 7/7 PASS、pageErrors空：下一整图偏好4时，当前候选仍按2色refit，候选8→9、parent准确、generation0→1；源记录/全部face/flatProfile/全部源几何/156条非关联边/8份旧候选前后逐值哈希保持；新1024²PNG真实解码并核全字节SHA；恢复整图偏好2，不应用主图 | native-flat-local-actual-2/native-flat-local-qa-report.json |
| 原生桥接 | 最终worker下43/43，含全部5项真实helper/黄金/生命周期测试 | root-native-final-all.log |
| 真实MOMO最终闭环 | 12必测项全PASS、pageErrors空：原5候选保留，运行中取消回收helper，flat30.056秒/127对象、quality70.163秒/201对象、VTracer46.041秒/1302对象，均实际解码并原生fs保存SVG；应用/撤销/落盘重载重开通过。VTracer质量仍FAIL且不能应用，不能把执行成功当视觉通过 | native-flat-actual-5/native-flat-qa-report.json |
| Illustrator30.0实际API | 打开最终GUI实际导出SVG：251路径、37530锚点、红黄2色、0嵌入/置入位图；实际编辑副路径锚点后删除，745212字节AI保存回开路径/点总数及3474抽样点中917曲线句柄保持。用户原文档数量和saved状态保持，恢复原活动文档，释放COM对象 | illustrator-flat-actual-final/report.local-only.json、illustrator-flat-qa-final.log |
| 双层SVG安全校验 | 原有效渐变RED保留，native43/43与前端52/52均通过；非法标签/值/URL仍拒绝 | native-gradient-fix/、frontend-gradient-fix/、root-svg-gradient-GREEN.log |
| 保守路径简化 | 显式保护点精确保留、无关曲线不变、原图/孔洞/曲线门保持；独立真实Document export/refit发现的误差层级P1有RED后修复，最终93+9通过 | simplify-fallback-evidence/、simplify-fallback-independent-review.md、simplify-document-RED.log |
| 许可来源 | 固定66依赖、来源/空hash/遗漏/越界/非法hash/版本6项正负断言通过；无新网络模型/依赖下载 | root-source-notices.log、worker-runtime.json |

Illustrator首次脚本因Windows PowerShell无BOM路径误读、第二次因ExtendScript无内置JSON而未产生有效报告；均保留。修正有限诊断序列化与路径点抽样后真实通过，最终简化版另存全新报告，不把早期失败写成成功。抽样句柄保持不等于全量坐标逐值或全部轮廓视觉合格。主GUI早期版本在质量档真实失败，后一次脚本错误期待version文案含SHA；均保留失败证据，最终改以真实版本及前后文件SHA核验，没有放宽质量门。

局部GUI首轮因真实store保存晚于测试20秒等待而失败；之后只读检查确证选中face-104、配置恢复2已生效。保留原失败和脚本，等待上限改45秒，N+1/终态/所有守恒断言未删改，第二轮7项全部通过。局部脚本比较源记录和主图身份；磁盘原素材全字节SHA另由主GUI及CLI证明，不把记录哈希混同文件哈希。

## 本地交付

最终便携目录为 `W2/portable/MOMO-Vector-QA-build15-flat-logo-20261021/`，ZIP为 `W2/deliverables/MOMO-Vector-QA-build15-flat-logo-20261021.zip`，140692043字节，SHA256 `6ec8e1e370d3b167cc07b143ee442b92734760ca096bf52737451ea2ad89410d`。28个文件加自身清单均核对字节、SHA及ZIP CRC；不含客户输入/结果/画布/settings/profile。未公开发布或覆盖用户正在运行的EXE。

交付EXE SHA `9f62046c483d912069d9abdb9709ddccd8b7966be2a6b67848f444fc84b17e21`，默认可见/无CDP/沿用原QA应用ID；最终worker SHA `f1e072da9c9b7ca81b13d016f3d31a121b9da895bea470abf6482f552f42b744`。自有测试EXE SHA `009bf36edd9d4660b94970412d809777377360d14c91f3ef47e5d8be29290510` 使用独立ID/隐藏窗口/CDP，同源构建配置差异明确，不冒充交付EXE直接GUI验收。完整build日志和 `package-build15-verified.json` 留存。

先保存并正常关闭旧内测，再运行新目录momo-canvas.exe；不要同时打开两个内测。图片节点→编辑→更多工具→矢量重建，选择受约束重建，勾平面Logo、主体色数（含背景）2、容差先用0.5，再整图重建。旧候选不会因改参数自动变成新版。真实SVG和AI仅在本机 `W2/native-flat-actual-5/inkvec-constrained.local-only.svg`、`W2/illustrator-flat-actual-final/roundtrip.local-only.ai` 保留。

## 保留的失败与边界

**本轮不标专业重绘PASS。** 旧24项质量15 REVIEW/9 FAIL/0 PASS保持。新增自创GT最终简化版仍1 FAIL/2 NEEDS_REVIEW/0专业PASS：圆环/细点/缝通过已测边界门，但关键点未验证；飘带极锐尖角最大2.136px超原1.5px门，失败保留。独立探针确证硬标签先截尖，原coverage仍有信息；人工ROI测量可估尖但尚无自动、负例完备的恢复合同，不伪造sourcePoints自证0误差。详见W2/flat-tip-investigation.md、flat-gt/formal-flat-simplified/。

84条受影响边仍部分或全部保留测量折线；Illustrator锚点仍多，不能宣称节点简化或所有尖角已完成。平面化改善过渡伪色与大轮廓，不等于语义重画。ICC/CMYK、印刷、完整客户盲测、任意透明输入和全部目标软件操作仍未全面验收。候选保持NEEDS_REVIEW，FAIL仍阻止应用。

本次独立QA保留多份早期大候选，boards.json约205MB；实测选择/参数保存可能晚于脚本20秒等待。最终均落盘，测试等待45秒，不把这写成所有大历史草稿即时保存性能通过。删除旧候选或重建全局持久化不在此次定向修复内，原记录保留。

## 协同、进程与恢复

Kimi已有可验证周429不空转；GLM一次951秒有限调用超时，只留两份测试草稿，没有交付产品修复。保存自有PID/日志后停止该次进程，没有改账户/模型；Codex按既有授权接手，并负责根端整合、逐段diff审查、真实图/GUI和独立交叉复核。多个写入任务只在独立managed worktree，文件白名单和种子SHA明确，未把客户图传给实施方。

用户旧内测EXE及正常MOMO不由本轮停止或重启。测试仅使用独立fix20261021应用ID、隐藏窗口与19392端口。旧自有QA正常关窗后若残留进程，先核PID/创建时间/完整路径/无helper/已落盘终态才回收，相关记录保留；不据此宣称原Agent退出问题修复。

最终自有QA确认9候选/配置2/全部任务终态真实落盘后请求正常关窗；宿主在12秒观察窗后延迟退出。第二次守卫发现PID已不存在，未执行Stop-Process；最终无19392监听、forcedStop=false，用户旧QA及正常MOMO仍运行。证据own-final-disk-proof.json、own-final-close-proof.json、own-final-exit-proof.json；首个时间格式守卫误判及回收未执行日志原样保留。

恢复先读W2/task.json、latest-source-checkpoint.json和每阶段SHA；只逐项合并本专项文件，保留types的并行Agent字段、lib/Cargo及文档中其他任务改动、零字节.git/index.lock。不执行reset/stash/add/commit，不运行旧一键恢复覆盖共享工作区。最终便携包信息以W2/package-build15-verified.json和RECOVERY最新build15节为准；用户旧进程不会因此自动升级。
