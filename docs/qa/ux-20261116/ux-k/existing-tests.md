# ux-k：6个相关既有测试的独立验收

结果：6个原测试入口均完成业务验收并退出0，共51张原测试截图。初轮另有2次启动失败，原因及完整日志保留如下，不当作产品测试通过。

## 执行条件

- 工作目录固定：`G:/Project/momo-wt/ux-k`。
- 全部子进程显式继承 `TEMP/TMP/TMPDIR=G:/Project/momo-wt/ux-k/work/build-cache/ux-k/tmp`。
- QA服务顺序执行，复用`MOMO_QA_PORT=2042`；前一项关闭浏览器/服务并退出后才启动下一项。Comfy恢复UI使用静态页面，不监听端口。
- 每项`MOMO_QA_CACHE`和`MOMO_QA_EVIDENCE`独立位于本目录`existing/<测试名>/cache`、`evidence`；重验的两项位于`existing/rerun/<测试名>/`。
- 不运行真实模型、ComfyUI或MOMO，不访问用户工程/账户；未修改源码或原测试文件，不改功能断言。
- 所有6次成功运行及2次初轮失败的`canvas.css`开始/结束SHA-256均为`22f532ad685c17f60060ec65f06223d9af3885c3addf5e13f4de1874bde2697b`，测试过程中没有CSS变化。
- 已独立核对每个原测试文件当前SHA与生成运行副本时记录的SHA相同。

## 命令、退出码与结果

以下各行命令均在上述环境下运行。运行副本保留原测试逻辑；路径适配详见下一节。

| 原测试入口 | 实际命令 | 退出码/检查 | 截图 |
| --- | --- | --- | ---: |
| `scripts/test-agent-p19-layout-ui.mjs` | `node work/build-cache/ux-k/existing/test-agent-p19-layout-ui/test-agent-p19-layout-ui.mjs` | 0；分区前后、真实组件间距、组提示显隐、三主题及390px窄窗通过；页面异常/外部请求均0 | 4 |
| `scripts/test-comfy-local-recovery-ui.mjs` | `node work/build-cache/ux-k/existing/test-comfy-local-recovery-ui/test-comfy-local-recovery-ui.mjs` | 0；7项恢复UI检查通过，原工具条/媒体位置不变；异常/请求均0 | 6 |
| `scripts/test-g26-edit-ui.mjs` | `node work/build-cache/ux-k/existing/test-g26-edit-ui/test-g26-edit-ui.mjs` | 0；6/6，标注通道、型号维护、回退原因与原配置保留通过；异常/外部请求均0 | 12 |
| `scripts/test-group-toolbar-runtime.mjs` | `node work/build-cache/ux-k/existing/test-group-toolbar-runtime/test-group-toolbar-runtime.mjs` | 0；107/107，真实组/节点/多选工具条、三主题尺寸及既有交互通过 | 4 |
| `scripts/test-image-caption-ui.mjs` | `node work/build-cache/ux-k/existing/rerun/test-image-caption-ui/test-image-caption-ui.mjs` | 0；15/15，原文预览、字体、透明/SVG像素、取消/迟到、三主题及1280/640px布局通过；异常/外部请求均0 | 6 |
| `scripts/test-multiselect-ui.mjs` | `node work/build-cache/ux-k/existing/rerun/test-multiselect-ui/test-multiselect-ui.mjs` | 0；20/20，选择组合、连线撤销、工具条跟随、窄窗更多、三主题通过；异常/外部请求均0 | 19 |

每项实际stdout/stderr为对应测试目录下`run.log`，JSON/截图在同目录`evidence/`。逐项命令、起止时间、进程退出码、显式环境与CSS SHA见：

- `existing/run-results.json`：首轮6项，前4项通过，后2项失败。
- `existing/rerun/run-results.json`：后2项重验，均通过。
- 各测试目录`runtime-transforms.json`：原脚本/副本SHA与逐项精确运行适配。

## 仅运行副本的适配

副本统一放在本任务G盘证据目录，故原相对路径不能直接照抄。没有改业务断言：

1. 将`from './qa/p13-integ-vite.mjs'`锁为原helper绝对文件URL，保持同一个真实helper。
2. p19、g26、配字脚本原本把`TEMP/TMP/TMPDIR`覆盖为各自cache；仅在副本删掉覆盖，让其继承本任务指定`ux-k/tmp`。
3. Comfy脚本中`new URL('../src/core/imageInfo.ts',import.meta.url)`的基址锁回原测试文件URL，读取同一真实`imageInfo.ts`。
4. 多选副本将硬编码`ux-a/tmp`、`ux-a/cache/ui`迁到指定环境目录；仅QA端口运行约束由1700–1719迁到2042–2047，默认2042。生产行为、功能断言和截图检查均不变。
5. 多选重验副本的`createRequire(import.meta.url)`锁回原测试文件路径，确保`require('../package.json')`仍解析项目真实package。初轮漏迁此处导致的失败已单列保留。
6. 配字/多选重验显式设`MOMO_P13_INTEG=1`，使用项目既有Vite helper的依赖预构建/noDiscovery模式，避免首次动态发现依赖使旧chunk过期。没有放宽120秒启动等待或5秒控件断言。

可复用的执行器为`existing/run-tests.mjs`与`existing/retry-tests.mjs`；前者首次整体退出1（4通过、2启动失败），后者退出0（2通过）。实际成功情况以每项脚本真实退出码为准。

## 初轮失败与定位

### 配字：Vite启动缓存失效，退出1

原脚本在`window.captionUi`120秒启动等待超时，尚未进入第一个业务断言，`checks=[]`。启动诊断出现：

```text
504 …/cache/vite/deps/chunk-3VF74UYU.js?v=d9f68ce2
504 …/cache/vite/deps/@tauri-apps_api_core.js?v=761b4e64
Outdated Optimize Dep
```

日志：`existing/test-image-caption-ui/run.log`；当次`evidence/results.json`保留空检查列表。用全新本轮cache及既有集成helper模式重验后15/15通过，没有代码或测试断言变化。该次失败归为测试启动环境，不声称产品失败，也不删除原证据。

### 多选：运行副本相对require遗漏，退出1

初轮在启动服务之前报`Cannot find module '../package.json'`。是审查方移动临时脚本后漏保留`createRequire`原解析基址的适配错误；不属于原产品或原测试的基线缺陷。

日志：`existing/test-multiselect-ui/run.log`。锁回原脚本解析基址后20/20通过，功能断言未变。

## 范围限制

这里独立运行的是用户指定搜索命中的6个既有测试，不替代主任务新增的真实SmartCanvas局部重绘行数/运行态矩阵。5个命中的`qa/*.mjs`脚本由主任务负责；本子任务不报告其结果。未跑整套回归、真实付费服务、原生MOMO或GPU任务。
