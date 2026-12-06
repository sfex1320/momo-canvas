# ux-j：导演台走查收尾

分类：测试执行与调度问题；本子任务未改产品代码。

## 根因和计时证据

- 原脚本只给整项退出码，不记录步骤耗时。对原脚本仅增加计时的副本 baseline-profile.mjs 运行成功，总耗时43,908ms。最慢业务步骤「尾帧接力串行生成四段并每段释放显存」11,546ms；Vite 服务就绪累计5,002ms，首屏完成累计9,140ms。这条路径执行真实视频解码、帧提取和每段ComfyUI history轮询，CPU并发负载会放大耗时。
- 单独运行未复现整套308秒超时，不能宣称已独立稳定复现。除资源竞争外，原用例封装会吞掉一步错误后继续依赖同一项目状态的后续步骤，每个后续选择器最多再等60秒，可能把首错放大为整项超时。现在保留首错和报告后立即终止依赖链，避免无效级联等待。
- 固定1500ms现改为等本轮实际轮询进度；提交后100ms现改为等本轮「已加入队列」事件并核对提交数。都截取本轮eventStart后事件，旧批次进度不能满足条件。

## 修改文件

- scripts/test-ux-f-walkthrough.mjs：加入逐步骤和服务/页面启动耗时，完整细节继续写MOMO_QA_EVIDENCE/walkthrough-results.json，控制台只打印必要摘要；条件等待替换固定sleep；状态链失败即停止；默认端口从Windows保留段1800改2034，仍优先MOMO_QA_PORT；Vite明确configLoader:'runner'。既有16步、真实视频/轮询、重载持久化、三主题/窄窗截图全部保留。
- scripts/qa/p13-integ-policy.mjs：只增 test-ux-f-walkthrough.mjs:{lane:'serial'} 一条，进入最后独占段。默认300000ms门槛保持，不增加重试，不改执行内核。

## 验证

cwd均为G:/Project/momo-wt/ux-j，进程TEMP/TMP/TMPDIR显式work/build-cache/ux-j/tmp，浏览器MOMO_QA_PORT=2034，证据各置独立子目录。

| 命令/检查 | 结果 | 退出码 | 证据 |
| --- | --- | --- | --- |
| node work/build-cache/ux-j/walkthrough/baseline-profile.mjs（仅加计时） | 16/16通过；43,908ms | 0 | baseline.log、baseline-exit.json、baseline/walkthrough-results.json |
| node --check scripts/test-ux-f-walkthrough.mjs | 语法通过 | 0 | 终端结果 |
| node scripts/test-ux-f-walkthrough.mjs | 16/16通过、无页面错误；37,050ms | 0 | after.log、after-exit.json、after/walkthrough-results.json |
| createPlan+schedulingPhases定向断言 | serial末段、300000ms、timingSensitive=false | 0 | policy-check.json |
| node scripts/test-integ-driver-fingerprint.mjs | 核心/外围/逐项策略边界全部通过 | 0 | fingerprint.log、fingerprint-exit.json、fingerprint-evidence/driver-fingerprint-results.json |
| git diff --check -- scripts/test-ux-f-walkthrough.mjs scripts/qa/p13-integ-policy.mjs | 通过 | 0 | 终端结果 |

基线和修后各用新Vite缓存目录，但期间并发负载和动态模块首载不同，43.9→37.1秒只作本机观察，不把全部差值归因于等待修改。修后四段接力7,089ms，仍为最慢业务步骤；其他步骤均低于3,500ms。未重跑整套回归。

首次临时策略核验误写不存在的导出exclusiveStages，命令退出1；按实际导出schedulingPhases重新验证通过。只是临时检查命令错误，未改产品或驱动。

## 指纹范围

当前integ-inputs.mjs的driverCoreFiles不含p13-integ-policy.mjs全文，执行指纹保存每项生效的lane、timeout、dependencies。现有自测实测：改别的测试策略两项缓存仍命中；改某测试自己的策略仅该项失效；改执行内核两项全失效。本次只变walkthrough自身策略，不改driver core或policyVersion，不应由本条override导致所有业务缓存冷跑。保守闭包测试仍可能按其自身采集范围失效，以实际--explain-cache为准。

## 截图和兼容

baseline/screenshots与after/screenshots均有同样10张文件：cleanup-askcard.png、h3-black.png、h3-dark.png、h3-light.png、h3-narrow.png、offline-precheck.png、post-partial.png、switch-running-askcard.png、take-request-capacity.png、take-unapplied-spec.png。16个步骤名称/顺序一致且均通过；goto仍保持原调用（未添加更弱的waitUntil），默认60000ms交互等待与300000ms整项门槛均未降低或提高。

本子任务界面和产品行为无变化，不涉及旧画布/节点或真实项目数据；模型/ComfyUI请求均由隔离替身处理，未启动用户软件。

## 清理受阻

按根AGENTS尝试清理自建缓存，目标绝对路径：
- G:/Project/momo-wt/ux-j/work/build-cache/ux-j/walkthrough/baseline/vite
- G:/Project/momo-wt/ux-j/work/build-cache/ux-j/walkthrough/after/vite
- G:/Project/momo-wt/ux-j/work/build-cache/ux-j/walkthrough/fingerprint-cache

先检查全树无链接点，命令也包含Resolve-Path并断言每项目标位于walkthrough目录。自动执行策略拒绝了含Remove-Item的命令，返回CreateProcess Rejected，stated reason为blocked by policy。命令未执行、未清理，已停止且未换命令/工具绕过；不能报告释放空间。原始返回摘录见cleanup-rejection.txt。

主审追加：脚本TEMP初始化改为继承外层process.env.TEMP（path.resolve），缺省回落G盘证据目录tmp，再同步TMP/TMPDIR。node --check和git diff --check退出0；此后未重复完整走查，主审将独立运行最终版本。上述37,050ms结果对应此纯临时目录修正前版本，其余执行代码一致。
