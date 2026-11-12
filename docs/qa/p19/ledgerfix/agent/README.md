# P19 ledgerfix：Agent 家族复核

仅本工作区离线运行。没有修改产品/测试源码、预期失败登记或驱动，没有启动MOMO、读取AppData或调用真实模型/GPU/OCR/ComfyUI。

| 执行 | passed | failed | 实际退出码 | 秒 |
| --- | ---: | ---: | ---: | ---: |
| 原 full --family=agent --no-cache | 214 | 83 | 1 | 664.043 |
| f2b1ece4 失败项对照（71项，非全族） | 1 | 70 | 1 | 282.220 |
| 12项依赖定位修正复跑 | 12 | 0 | 0 | 114.170 |
| initial-manual-video 空闲窗口复跑 | 1 | 0 | 0 | 174.634 |

原full共295个叶子，加独立tsc/build为297行结果；表中passed包含这两个检查。原退出码1没有覆盖。原full有12项因错误的MOMO_QA_NODE_MODULES工作区覆盖找不到playwright；移除此覆盖后沿用驱动原有运行时依赖，12项全部退出0。同一补丁、原断言及超时均保留。

原initial-manual-video超时退出124（327.128秒），其后输出43/43断言也没有改记通过。f2b1ece4同项退出0，257.248秒。当前补丁空闲窗口复跑退出0，174.634秒。

当前逐项复核视图为227通过、70失败；已匹配f2b1ece4既有失败70项，待排除新增失败0项。这是逐项视图，不宣称原full通过。69项在主错误/失败用例及路径归一后与基线相同；dev-checkpoint的深快照先遇Filename too long，再在同快照短输出目录复跑退出1，复现当前同一“V2主规范不匹配”错误。V2文档git diff为空，归档/工作区/覆盖后快照三份SHA相同，无LF/CRLF差异。对照脚本的71份源码SHA均未变。

失败分类：历史夹具缺失67项、缺脱敏原生配置夹具1项、URL路径类型错误1项、V2主规范哈希不匹配1项、其它0项。逐项特征、退出码、脚本SHA及原始日志SHA见baseline-comparison.json；最新视图见verification.json。未制造缺失历史夹具、修改规范或放宽断言。

原冷存储核心、persist和新增orphans测试均退出0，完整JSON结果在core/。full、修正复跑及空闲复跑的产品源码摘要相同且productUnchanged=true。没有新增产品界面，因此本目录不复制浏览器回归截图。

QA端口为2228–2239，默认全速12/6，NODE_OPTIONS仅本次8GiB；TEMP/TMP/TMPDIR、缓存和证据先写本任务G盘cache。原全族尾段与失败项基线曾短时共用端口池，相关日志无EADDRINUSE或端口占用特征；后续driver全部顺序执行。仅使用git archive生成缓存内最小快照，2169文件/24756734字节，不另建worktree。父端清理命令在执行前被策略拒绝（仅返回blocked by policy），缓存及唯一自建node_modules junction原样保留，没有跟随链接点删除共享依赖；目标记录在verification.json，最终状态见 ../cleanup.json。

未进行整套产品回归、真实用户文件系统迁移或原生桌面验收；缺夹具的70项应由主仓或沙箱外补齐原夹具后验收。
