# up-s6 测试桩导出修复

本次只修改三个测试文件，未修改产品代码、共享测试辅助、断言或已有未提交改动；未委派外部服务、提交、推送或启动 MOMO。第三个文件来自任务要求的同类桩检索。

## 修改

- `scripts/test-agent-multi-chain.mjs`：`comfyOutput` 桩从真实模块转出 `localComfyHost`、`comfyOutputRoots` 两个纯函数；新增拒绝式 `checkVosrAvailability` I/O 边界桩，避免分镜/角色卡测试进入 VOSR 服务探活。
- `scripts/test-canvas-task-runner.mjs`：共享 `types.ts` 使用真实导出，避免导入扫描只取前面的 `import type`，漏掉后面的 `isEnhanceEngineRetired`。
- `scripts/test-scene-runner.mjs`：检索发现相同扫描逻辑，实际运行复现缺失 `isEnhanceEngineRetired`；同样让共享 `types.ts` 使用真实实现。

## 复现与验收

测试进程初始 `TEMP`、`TMP`、`TMPDIR` 均为 `G:/Project/momo-wt/rust-1/work/build-cache/up-s5/tmp`。`MOMO_QA_EVIDENCE` 指向本目录下各测试专用子目录。多阶段测试使用 `MOMO_QA_PORT=2214`；它自身会把临时目录重设为工作区内既有的 `work/build-cache/p19-multiint/chain`，仍在 G 盘。

| 命令 | 修改前 | 修改后 |
| --- | --- | --- |
| `node scripts/test-agent-multi-chain.mjs` | 退出 1；`localComfyHost` 与五个 Comfy 服务导出缺失 | 退出 0；70 项生产链路断言通过，真实模型请求 0 |
| `node scripts/test-canvas-task-runner.mjs` | 退出 1；`isEnhanceEngineRetired` 缺失 | 退出 0；全部用例通过 |
| `node scripts/test-scene-runner.mjs` | 退出 1；`isEnhanceEngineRetired` 缺失 | 退出 0；全部用例通过 |
| `node scripts/test-agent-comfy-recovery.mjs` | — | 退出 0；恢复链路通过 |
| `node scripts/test-agent-review-stability.mjs` | — | 退出 0；20 项稳定性回归通过 |
| `node scripts/run-p13-integ.mjs --bundle-check` | — | 退出 0；640 通过、0 失败、205 无法静态预检；通过项中 105 项为部分覆盖 |
| `git diff --check -- scripts/test-agent-multi-chain.mjs scripts/test-canvas-task-runner.mjs scripts/test-scene-runner.mjs` | — | 退出 0 |

另用 TypeScript AST 对比三个文件与修改前 HEAD 的全部 `assert` / `check` 调用表达式，31 / 116 / 46 个调用表达式逐字一致，退出 0；详见 `assertion-audit.json`。

两个 runner 测试保留了原有 esbuild CJS `import.meta` 警告；修改前已存在，未隐藏或放宽。

## 同类桩检索

已执行 `rg -n -e 'comfyOutput|comfyVosr2|enhanceVosr|skinTextureLocal|backgroundFit' -e 'matchAll.*import' scripts -g '*.mjs'`，完整结果见 `stub-search.txt`；另用 TypeScript AST 核查模块名、对象键与解析器正则，排除仅引用真实模块而非替换模块的匹配。

- `comfyOutput`：除本次多阶段测试外，检查 `test-agent-comfy-recovery.mjs`、`test-agent-review-stability.mjs`、`test-agent-text-only-task-scope.mjs`、`test-comfy-local-recovery-ui.mjs`、`test-comfy-node-display.mjs`。前三项由 `completeAgentUnusedModule` / `completeAgentMockExports` 补齐未使用导出并在调用时拒绝；两个 UI 桩提供实际消费者所用的 `comfyFileFromView` / `comfyOutputRoots`。未发现其他缺失导出。另核对 `test-comfy-branches.mjs` 的抽取变量清单，已有 `comfyOutputRoots`。
- `types`：补查到 `test-scene-runner.mjs` 的相同缺口，已复现、修复并实际运行通过。`test-canvas-task-execution.mjs` 的同类扫描器未遗漏当前使用的运行时导出。
- `enhanceVosr`：`test-agent-derived-availability.mjs` 与 `test-local-mcp-processing.mjs` 已提供消费者所需的 `checkVosrAvailability`，无需修改。
- `comfyVosr2`、`skinTextureLocal`、`backgroundFit`：未发现直接替换这些模块而遗漏当前使用导出的测试桩。

以上未修改的测试不扩大行为或断言。`test-agent-text-only-task-scope.mjs` 本次仅静态检查：工作区缺少 `work/agent-runs/20261017-ollama-recovery/goal-original-selected-image.txt`，未将其业务回归标为通过。

## 范围

本次验证为隔离宿主、模拟模型/传输与无界面浏览器 PNG 解码；未执行真实 GPU、付费模型、ComfyUI 推理、Rust 构建、原生应用回开或整套业务回归。旧画布、旧节点和旧成品没有产品代码或数据迁移改动，界面无变化。

通用约束引用的 `docs/superpowers/plans/2026-11-15-momo-upscale-upgrade.md` 在本工作区不存在；本次按明确的 up-s6 brief 和实际调用链完成测试桩修补。

## 打包预检与清理

打包预检使用 `MOMO_QA_CACHE=G:/Project/momo-wt/rust-1/work/build-cache/up-s6/bundle-cache`、`MOMO_QA_EVIDENCE=G:/Project/momo-wt/rust-1/work/build-cache/up-s6/precheck`，全速运行 564524 毫秒，退出 0。完整记录见 `bundle-check.log` 和 `precheck/bundle-check/summary.json`。

本次三个修改文件中，多阶段链路与画布 runner 均通过静态打包预检；场景 runner 无法静态还原，已用实际运行验证通过。未修改的恢复与稳定性测试也无法静态还原，已分别实际运行通过。预检不等于整套业务回归。

清理前已解析并核对全部目标位于本工作区的 `work/build-cache/up-s6/precheck` 内；166 个临时目录包含 0 个文件、0 字节文件内容，无链接点；主仓 `node_modules` 条目数为 27；`git grep` 未发现源码直接引用此临时路径。清理计划见 `cleanup-plan.json`。随后自动审批策略在启动命令前拒绝了 `Remove-Item` 清理操作，仅给出 `blocked by policy`，未提供更具体原因；本次未删除目录、未释放空间，也未更换工具或命令绕过，目录与证据全部保留。未操作既有缓存或常驻 Rust 工作区。
