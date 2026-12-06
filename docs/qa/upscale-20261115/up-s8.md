# up-s8：矢量重建 UI 禁用合同与背景调整对齐

日期：2026-11-15。工作区：`G:/Project/momo-wt/rust-1`。未提交、未推送，未启动或重启用户软件；使用隔离 Vite 和无界面浏览器验收。

## 结论与改动

- 本次源码只修改 `scripts/test-vector-rebuild-ui.mjs`，保留全部原有未提交改动；产品代码无需修改。
- 已复核 `VectorRebuildPanel.tsx`：`running` 经 `backgroundDisabled` 进入 `frozen`，`backgroundBusy` 直接进入 `frozen`。底部「替换原图 / 应用到拆件」和「输出为新节点」（另存）两个按钮的 `disabled` 均包含 `frozen` 与 `failBlock`，运行中、背景调整忙碌时均不可应用，质量 FAIL 时同样不可应用。`failBlock` 仍为 `quality?.status === "FAIL"`。核心 `src/core/vectorRebuild/apply.ts` 也保留 FAIL 拒绝及运行中输出拒绝。
- 原静态断言只接受 `frozen` 直接包含 `running`，遗漏了当前一层具名中间变量。现在按 AST 只沿正向 `||` 操作数及括号展开，最多解析一层具名变量；不匹配字符串。增加正反样例，拒绝 `&&`、取反、无关字符串/引用、循环引用与超过一层的别名。
- 原来只要求找到任意一个应用按钮；现在根据真实 AST `apply(...)` 调用定位两个按钮，逐个验证都含 `failBlock` 和 `frozen`，另增独立的 `backgroundBusy` 冻结断言。
- 单独运行也复现 `ERR_CONNECTION_REFUSED`。根因是测试只有未使用的 `spawn` 导入和从未赋值的 `viteProc`，没有启动服务器；不是已启动的 IPv4 服务器与 IPv6 地址不一致。现复用项目 QA Vite helper，测试自己创建服务、等待监听，`finally` 关闭。监听明确绑定 `::1`，与 QA 页来源白名单及访问地址 `[::1]` 一致。端口沿用 `MOMO_QA_PORT`，默认值未另行改成新的硬编码端口；缓存支持现有 QA 环境变量，配置加载使用 `runner`。

## 实际验证

以下命令均从本工作区根目录执行。初始 PowerShell 环境为：

```powershell
$taskRoot = Join-Path $PWD 'work/build-cache/up-s8'
$env:TEMP = "$taskRoot/tmp"
$env:TMP = $env:TEMP
$env:TMPDIR = $env:TEMP
```

| 命令 | 端口/设置 | 结果与退出码 | 日志 |
| --- | --- | --- | --- |
| 修改前 `node scripts/test-vector-rebuild-ui.mjs` | `MOMO_QA_PORT=1620` | 失败，退出码 1；旧「FAIL 禁止应用」断言失败，行为段连接被拒 | [before.log](before.log) |
| 修改后 `node scripts/test-vector-rebuild-ui.mjs` | `MOMO_QA_PORT=1620`，`VECTOR_REBUILD_EVIDENCE_DIR=work/build-cache/up-s8/rebuild-ui`，`MOMO_QA_CACHE=work/build-cache/up-s8/cache`，`MOMO_QA_VITE_CACHE=work/build-cache/up-s8/cache/vite` | 通过，退出码 0；38 项静态合同、23 项真实 DOM 行为检查，共 61 项，无未捕获页面错误 | [rebuild-ui.log](rebuild-ui.log) |
| `node scripts/test-vector-background.mjs` | `MOMO_QA_PORT=1621`，传入本任务证据/缓存环境变量 | 通过，退出码 0；背景合并、拟合、原尺寸前景保护、安全门、渐变近似说明、取消/不安全输入拒绝 | [vector-background.log](vector-background.log) |
| `node scripts/test-vector-background-candidate.mjs` | 沿用本任务 TEMP/TMP/TMPDIR | 通过，退出码 0；候选回读/恢复、原稿保留、拒绝过期几何及伪造 PASS | [vector-background-candidate.log](vector-background-candidate.log) |
| `node scripts/test-vector-background-ui.mjs` | `MOMO_QA_PORT=1622`，`MOMO_QA_EVIDENCE=work/build-cache/up-s8/vector-background-ui`，`MOMO_QA_CACHE=work/build-cache/up-s8/background-ui-cache`，`MOMO_QA_VITE_CACHE=work/build-cache/up-s8/background-ui-cache/vite` | 通过，退出码 0；三主题/390px、人工确认、保存/撤销、旧预览失效、前景警告、现代面板独立候选及恢复 | [vector-background-ui.log](vector-background-ui.log)、[result.json](vector-background-ui/result.json) |
| `npx tsc --noEmit` | `npm_config_cache=work/build-cache/up-s8/npm-cache` | 通过，退出码 0；仅 npm 对已有 `store-dir` 环境配置的弃用预告，无 TypeScript 错误 | [tsc.log](tsc.log) |
| `git diff --check -- scripts/test-vector-rebuild-ui.mjs` | 无 | 通过，退出码 0 | 无输出 |

行为段完整执行原脚本所有现存 Playwright 用例，未跳过、未以桩代替行为段。覆盖焦点进入/Tab/Esc、真实像素缩放及宽高比、孔洞/描边/变换几何命中、问题定位滚动、统计与无页面异常。应用禁用的运行中、背景忙碌和 FAIL 保护由上述 AST 合同与源码复核确认；只读布局 fixture 的按钮本来也因 `layoutOnly` 禁用，未将其禁用状态冒充这些独立条件的运行时证明。

全部同前缀背景测试共三项，已全部运行。结束后只读检查确认 1620、1621、1622 无监听，测试服务已关闭。

## 范围、兼容及环境说明

- 无产品或持久化格式变更，旧画布、旧节点、旧成品行为保持；背景 UI 测试另验证旧矢量结果保存后 `selfSig` 保留，以及画布撤销恢复；候选测试验证已有候选原样保留、回读与恢复。
- 背景核心和 UI 是真实浏览器 SVG 栅格化/界面测试；候选合同为离线测试，重建布局页使用既有只读 fixture。未运行真实 GPU/真人图片/付费媒体、完整 Rust 构建或 Photoshop/Illustrator 原生回开，本任务不要求这些验证。
- 公共 brief 引用的 `docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md` 在当前工作区缺失；按现有 AGENTS.md、公共 brief 与本次明确任务要求完成最窄修复，未访问其他项目实现。
- 所有进程启动时明确传入本任务 G 盘 TEMP/TMP/TMPDIR。既有 `test-vector-background.mjs` 内部将产物与缓存固定写到本工作区 `work/build-cache/up-s5/core`，两项背景浏览器测试内部还将临时目录设为本工作区 `work/build-cache/up-s5/tmp`，仍全部在 G 盘。本次遵守只修改指定测试的范围，未改这些既有路径或清理该目录；本次命令日志与可配置的证据/缓存均留在 up-s8。
- 没有剩余验收失败或新产品失败。修改前复现的两项测试缺陷均已解决。
- 清理本任务 `cache`、`background-ui-cache`、`npm-cache`、`tmp` 的 PowerShell 命令在执行前被执行策略拒绝，工具仅返回 `blocked by policy`，未给出更具体原因。未换命令或工具绕过，未清理任何目录，释放空间 0；本任务缓存/临时文件与证据保留。该条清理阻塞不影响上述验收结果。
