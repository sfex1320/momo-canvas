# T3：快速转矢量持续报错（2026-11-02）

> T3b审查修正已实施：透明flat2先由同一受约束引擎按保色模式运行，仅后续几何门禁失败才降级。最新真实原生矩阵为22/22产出、17组受约束引擎、5组几何降级，见[T3b记录](t3b/README.md)和[重新生成的矩阵](matrix.md)。六张合成夹具中white-icon为不透明白底，另外五张透明图均保色产出。下文保留T3历史过程和结论，旧12/10统计及Alpha预检直接降级策略已被T3b取代；T3机器结果保存在[t3b/t3-results.json](t3b/t3-results.json)。

## 结论与复现

修复前22组实际参数请求中10组失败。修复后22组均产出真实路径SVG及PNG：12组继续使用`inkvec-constrained`，10组**明确降级为`inkvec-quality`**。全部质量是`NEEDS_REVIEW`，没有把执行成功标成质量PASS。逐图错误全文、耗时、路径/锚点数以及SVG、PNG、叠加对比链接见[matrix.md](matrix.md)；机器结果见[after-results.json](after-results.json)，总览见[contact-sheet.png](contact-sheet.png)。

原图duck按2880×2880完整处理，另有192副本与T2同条件对照；三个画板按849×849完整处理。本机不存在合并命名的“画板 1-3.png”，实际为`转矢量测试/画板 1.png`、`画板 2.png`、`画板 3.png`。其余六类为程序合成的透明Logo、白底图标、透明白字贴纸、细线插画、孔洞、多色色块；没有调用模型或外部服务。

两组配置都沿用前端实际请求：`engine=inkvec-constrained`、`operation=trace`、`tolerance=1`、`protectDetails=true`、空锁色/保护框/局部选择；分别开启新稿默认`flatColors=2`及关闭平面Logo。`outputBackground=preserve`按T2合同留在前端，不传Rust。每组修前请求与worker原始输出在`before-*-request.json`、`before-*.json`和[before-results.json](before-results.json)；白底图标最初夹带透明切口，已修正合成样图并单独重跑，其正确基线是[before-white-icon-results.json](before-white-icon-results.json)，汇总表已采用这份记录，未把夹带透明的旧图当白底证据。

## 根因与失败环节

- `tools/vector/worker/src/trace.rs:258`：平面Logo入口拒绝非完全不透明原图。新稿默认两色与透明图片组合，会在Alpha/模式预检失败。没有解码失败或原图被铺白的证据。
- 同文件`:283`：原尺寸duck在保色模式超过原尺度分区预算，原文“原尺度分区过于复杂，未删除小结构来强行降档”。
- `tools/vector/worker/src/topology.rs:887`等：192 duck在拟合/拓扑门禁报“候选出现自交、非关联边交叉或重叠”。画板1保色模式的细化候选也被拒绝，像素格回退再触发`:1928`“孔洞包含检查超过预算”。
- 原生资源定位、进程启动、参数转换和JSON返回结构在本次样图中未发现失败。两份资源的实际版本、文件长度、SHA256与manifest一致，见[resource-identity.json](resource-identity.json)。随程序worker是`flat-logo-v1`，当前源码是build25；本轮修复使用现有随程序工件验收，未替换worker/Inkvec资源，未把源码版本当实际运行版本。
- `VectorRebuildPanel.tsx:85`原先将多类几何错误合成“图形太复杂”的建议，无法区分Alpha模式、预算或交叉。原生进程错误还只保留前500字符，通用前端`errMsg`会再次截短。现在面板详情保留诊断原文并注明环节；报错中心继续使用项目统一`pushError`短消息规则。

修前流程停在worker，后续SVG审计、PNG解码、前端校验和节点回填未执行。修后每组经过真实Rust的`validate_input_header`、`validate_config`、`run_worker`/`run_quick_trace`、产物结构与源身份校验、SVG审计、resvg预览和Alpha检查；随后用这些实际产物通过浏览器中的真实runner、前端审计、预览解码、CAS回填和面板导出。原生AppHandle资源定位、真实IPC、AppData资产落盘和系统保存对话框仍属于桌面未验证范围。

## 改动与行为

本任务产品补丁仅涉及：

- `src-tauri/src/vector_rebuild.rs`：已确认的分区/拟合/透明模式限制允许一次高保真降级；只适用于没有保护框、锁色、文字恢复、已有document或局部选择的整图请求。取消、超时、资源缺失、哈希不符、解码/协议错误不触发换引擎。回传实际`engine=inkvec-quality`、版本标记、质量issue和原始错误，不返回伪造的共享边文档；若降级也失败，保存两次错误。平面主体色数及源像素容差在降级中不保证，结果明确说明。手动高保真入口原行为不改。
- 同文件：首次降级矩阵仍被T2 Alpha门判FAIL，原尺寸duck有695个、192副本有4个确证内部像素变全透明，见[first-fallback-results.json](first-fallback-results.json)。现在仅对“原图3×3完全同RGBA、中心Alpha>0、实际渲染Alpha=0”的像素，以原色/原Alpha补回1×1 SVG路径，显式组名`quick-alpha-interior-recovery`，数量写入实际版本及日志；最多10000个，超预算保留原候选交给原Alpha门判FAIL。透明背景不补、未确证弱孤点不补、不降低T2门槛。修后duck仍有79261个原Alpha1–5弱像素为透明，保留可定位告警，不能宣称完整Alpha精确复原。
- `src-tauri/src/vector_worker_process.rs`：在已有1MiB管道硬上限内保留完整stderr，不在500字处截掉根因；Job取消和资源上限保留。
- `src/core/vectorRebuild/runner.ts`：仅接受带完整版本/profile/issue凭据、符合无约束整图条件的实际引擎变化；原尺寸和SVG安全门保留。预览必须为真实PNG、能解码且尺寸一致；失败按输入、原生、前端、SVG、PNG或落库/回填环节记录。失败/取消均结束任务；修复普通快速任务取消早于Rust注册时首事件补取消的竞态。
- `src/modules/canvas/VectorRebuildPanel.tsx`：页脚常驻“已降级为高保真描摹 · 待复核/不达标”，详情列明方式与原文；透明模式、拟合、双重失败分别给中文短句。局部重算条件继续按候选实际引擎和document判断。

测试/证据文件：扩展`scripts/test-vector-rebuild-lifecycle.mjs`；新增`scripts/test-quick-vectorize-native.mjs`、`scripts/qa/quick-vectorize.mjs`、`scripts/qa/quick-vectorize-report.mjs`及本目录。`vector_rebuild.rs`内新增策略、弱Alpha修复、真实原生矩阵及取消测试。未修改允许范围外的产品文件，没有提交、推送、建分支/worktree、委派或嵌套Codex。

T2的`outputBackground`、零Alpha路径清理、保留白图案/透明孔洞、输出新节点、原图及版本安全全部保留。原文件哈希核验11项一致，见[source-hashes.json](source-hashes.json)；真实T2浏览器回归也通过。

## 执行命令与结果

TEMP/TMP/TMPDIR均设为`G:/Project/momo智能画布/work/build-cache/tmp`。Cargo metadata确认native target为`G:/Project/momo智能画布/src-tauri/target`；诊断worker构建target为`tools/vector/worker/target`。全部构建、缓存与临时文件在G盘。没有启动/重启MOMO，没有执行`tauri dev/build`。

|命令|实际结果与证据|
|---|---|
|`QUICK_VECTOR_PHASE=before node scripts/test-quick-vectorize-native.mjs`|22组原始worker请求，10组失败；`before-native.log`、原始请求/结果。白底样图单独修正重跑，如前述。此模式用于采集基线，不将其退出0当功能通过。|
|`cargo test --manifest-path src-tauri/Cargo.toml vector_rebuild --offline --locked -- --nocapture`|103通过、0失败、9忽略；`cargo-vector-final.log`。忽略项未当通过，矩阵与取消分别显式执行。|
|`cargo test --manifest-path src-tauri/Cargo.toml quick_native_matrix --offline --locked -- --ignored --nocapture`|1测试通过，22请求产出、22个NEEDS_REVIEW、0 FAIL；`native-matrix.log`、`after-results.json`。每张包含SVG/PNG/叠加图；原图字节前后相等。|
|`cargo test --manifest-path src-tauri/Cargo.toml quick_native_cancel_worker_and_fallback --offline --locked -- --ignored --nocapture`|1通过；真实Windows Job运行中取消，以及降级事件时取消均返回“已取消”；`native-cancel.log`。|
|`node scripts/test-vector-rebuild-lifecycle.mjs`|49/49；无凭据换引擎、保护区、错误预览、完整长错误、重试、普通任务取消注册竞态、新节点/原图安全；`lifecycle-final.log`及`review-core-assets-final-results.json`。新增降级用例修前明确failed≠done，见`lifecycle-red.log`。|
|`node scripts/test-vector-rebuild-native.mjs`|既有Inkvec直连、旗标、资源SHA全部通过；`test-vector-rebuild-native.mjs.log`。|
|`node scripts/test-vector-rebuild-core.mjs`|核心合同通过；同名`.log`及`core-checks/`。|
|`node scripts/test-vector-rebuild-ui.mjs`|静态合同与真实DOM通过；`ui-final.log`。|
|`node scripts/test-vector-rebuild-ui-actions.mjs`|35/35；`ui-actions-final.log`。|
|`node scripts/test-vector-rebuild-dpi.mjs`|通过；同名`.log`。|
|`node scripts/qa/vector-alpha.mjs`|T2 9项浏览器回归通过，0 pageerror；`alpha-browser-regression.log`。使用用户已有1430 Vite，没有关闭它。|
|`node scripts/qa/quick-vectorize.mjs`|22/22真实原生产物经浏览器/隔离runner、面板、预览、SVG写出，0 pageerror；详见`browser-final.log`与`browser-results.json`。宿主文件写入边界捕获后实际另存为本目录`browser-export-*.svg`，不是操作系统保存对话框验收。|
|`node scripts/qa/quick-vectorize-report.mjs`|逐源文件SHA、22组质量和浏览器结果断言；22份最终导出SVG另经独立渲染器重渲染，校验透明背景、透明孔洞及原白字，见`export-audit.json`。`report.log`、`summary.json`、`matrix.md`、`contact-sheet.png`。|
|`npx tsc --noEmit`|退出0、0类型错误；`tsc-final.log`。|
|`pnpm build`等价入口|已安装runtime的`pnpm.cjs --config.verify-deps-before-run=false build`，执行项目原有`tsc && vite build`，退出0；`build-final.log`。PATH无pnpm，未安装依赖或修改全局配置。仅有既有大chunk警告。|

诊断中还离线构建了当前worker源码，`work/build-cache/quick-vector-worker-build.log`记录成功；没有把该工件覆盖随程序资源。首次Alpha修复测试链接遇`LNK1104`，原因是另一条本任务原生矩阵仍在运行、占用同一测试EXE，见`alpha-recovery.log`；等待矩阵退出后串行重验通过。没有将该失败当作通过。浏览器隔离脚本最初缺少mock解析目录和默认快捷键边界，修正脚本后完成验收；`browser.log`保留首次成功的4样本记录，最终以`browser-final.log`及22组结果为准。

## 未验证及Claude桌面复核步骤

**未验证**：Tauri原生GUI、真实IPC注册/资产目录写入、系统保存对话框点击、用户正在运行的桌面宿主是否已使用本次Rust补丁。Rust改动需要由最终验收方在无任务/未保存编辑风险时重建并重启宿主；本轮遵守约束没有代为执行。

**未验证**：商业级轮廓精度、任意透明渐变完整复原和所有复杂图形。原尺寸duck的弱Alpha告警仍存在；平面两色会按原设置合并颜色，画板蓝色细节在两色结果中减少是明确两色分区的既有行为，保色结果另列。源像素修补路径保留格点形状，不能称为这些局部的平滑Bezier恢复。所有候选继续待复核。

Claude桌面验收：

1. 在已重新构建的宿主导入原尺寸duck和三个原画板；图片→编辑→矢量重建→快速转矢量。分别保留默认平面Logo和关闭它运行。duck及画板1保色请求应产出并显著显示“已降级为高保真描摹”；画板两色、其余可过门禁请求保持受约束引擎。查看质量详情中的原文、实际引擎、丢失的保证和弱Alpha提示，不能显示质量PASS。
2. 对六类合成样图重复；切换棋盘/黑/白底与原图/矢量/叠加。白字、透明外部、孔洞和白底应保持；原尺寸duck放大检查脸部、脚、外轮廓及弱Alpha范围。
3. 运行中点取消，含刚提交和出现降级提示的时刻；确认按钮恢复、草稿终态canceled、原生本任务进程结束，能够再次开始。加保护框或锁色后触发门禁，应failed并有详情，不自行换引擎；移除相应约束后重试。
4. 导出SVG及PNG到新的G盘文件；SVG应含真实路径、无`image`/base64栅格嵌入，PNG/重开SVG透明背景保持。导出到原图或画布引用文件应被保护；系统对话框取消不得写文件。
5. 点“输出为新节点”，核原节点图片、版本及原文件不变；结果节点重开能预览并继续导出SVG。需要替换时仅用明确的“应用为新版本”，验证撤销恢复。检查失败/取消后关闭再打开面板没有残留running，错误详情仍可查。

构建通过不等于桌面功能验收，也不等于已更新发行版。
