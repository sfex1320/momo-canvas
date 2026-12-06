# 导演 / Studio / H3 匹配测试清单

本轮使用非递归、忽略大小写的条件 director|studio|h3 检查 scripts/test-*.mjs。初次读取149项；root新增 test-ux-h-batch-precheck.mjs 后为150项。matches.txt 与 current-resource-inventory.json 是最终150项范围；不以 --family=director 代替该集合。

- execution-assignment.json 固定root与本worker的文件归属及原脚本SHA256。root负责8个 test-ux-h-*、test-ux-f-walkthrough、test-run-task-coverage；本worker负责118个普通叶子、19个其余独占项、1个画布聚合入口，以及2个旧入口的只读inventory。
- 普通叶子保持full 12 / browser 6，端口2252–2279。其余测试及嵌套驱动独占串行，端口2240–2251；开始前root已确认释放这一段。Windows保留段1761–1860完全避开。
- 调用createPlan时显式tests数组，只选该批文件；args为 --skip-build --no-cache。没有额外链路冒烟、生产构建或TSC；匹配项没有requiresDist。runPlan仍执行实际脚本、计算执行指纹及保存每项退出码/脚本SHA256。
- MOMO_QA_CACHE、EVIDENCE、OUT、DIST、RESULTS_CACHE、VITE_CACHE与TEMP/TMP/TMPDIR均在本worktree work/build-cache/ux-h-fix2。node_modules和现有QA依赖只读；未安装/下载依赖，未启用真实环境组。
- driver逐项把TEMP/TMP/TMPDIR、缓存、证据及Vite缓存分配到本测试专属目录，并注入MOMO_QA_PORT / QA_PORT及依赖采集钩子。测试自己的 --no-listen 未被全局改变；p18采集测试按它原代码为两项增强测试使用该参数。
- test-parts-p11-regression、test-parts-w5-regression 的 --run 分支绑定AppData Python和真实OCR/蒙版，按现有排除登记禁止启用。本轮只运行无 --run 的默认只读枚举分支，均exit0；标为inventory-only，未声称执行断言。
- test-director-audio-title-render 默认直接rustc编译原生产函数，依赖当前worktree src-tauri/target/debug/deps与.fingerprint中的既有rlib。两者缺失；本轮运行原入口得到实际ENOENT，未补建Rust或应用。
- test-agent-initial-manual-video 无FFmpeg环境覆盖入口，原硬编码位于用户ComfyUI目录。本轮经root批准仅在spawnSync处把那一个精确可执行路径替换为既有独立FFmpeg，见standalone-ffmpeg-hook.mjs及regression-rest/serial/ffmpeg-override.jsonl。原测试未修改，43项技术检查实际通过。
- test-psd-sticker-group 使用已有@napi-rs/canvas和真实系统中文字体，并另需本地历史corgi JSON；不调用模型。历史工作区快照、Agent只读副本、parts/sofa/stk夹具缺失时保留实际非零码，不从主仓或AppData恢复、不制造替代夹具。
- canvas-subscription聚合入口动态选择92个子测试。经root批准，aggregate-path-hook.mjs只改两个精确输出/缓存表达式；原脚本命令与源SHA保留，前后SHA及精确改写写在regression-rest/canvas-aggregate/path-rewrites.jsonl。不修改断言、历史夹具、模型或网络分支，不修改仓库文件。
- vector-structure-review的浏览器分支只在 --browser 启用，本轮未传；vector-structure-analysis的真实302环回测试只在 --http-redirect 启用，本轮未传。资源分类与driver的保守browser lane区别见current-resource-inventory.json。

叶子原始结果为99通过、19失败，详见leaf-summary-compact.json与leaf-failure-classification.json。其中16项缺夹具、1项缺视频时长历史夹具且URL诊断掩盖原ENOENT、1项已知time-map旧mock导出缺失、1项take-details旧AST宿主缺新输入；最后一项由root修宿主并独立exit0，root最终记录覆盖原始失败。

canvas-drag-perf的合成助手任务缺少data，导致agentRunDetailModel读取prompt失败；精确堆栈和源身份在canvas-drag-perf-limitation.json。测试及两个相关UI模块与index、HEAD的LF规范化字节一致；未进行或声称基线浏览器重跑。

本目录和regression-rest下保留原始日志、JSON、SHA、执行harness、路径适配证据。worker未删除任何产物。root报告自动策略拒绝清理后，本轮停止全部手动清理；全部产物保留，releasedBytes=0，见cleanup-status.json。


最终独占19项为11通过/8失败；画布聚合原入口exit1，其92个子项为84通过/5失败/3条原生快照NOT_RUN。remaining-results.json保留全部150项，原始统计110通过、28失败、2项只读inventory、10项交root归并；root的10项最终通过及take-details重验通过需由root最终总表覆盖。ledger-verification.json已独立确认140个worker执行入口日志齐全且全部位于本任务目录，两个路径改写均唯一命中、仓库原字节保留，409次FFmpeg精确替换均使用独立可执行文件。
