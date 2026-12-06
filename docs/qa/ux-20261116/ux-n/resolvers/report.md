# ux-n A1/A2 测试解析器修复

工作区：`G:/Project/momo-wt/ux-m`。全部命令显式设置 `TEMP/TMP/TMPDIR=G:/Project/momo-wt/ux-m/work/build-cache/ux-n/tmp`；证据根目录为本目录，正式测试子进程的 `MOMO_QA_EVIDENCE` 指向各自证据子目录。Node v24.14.0。

状态：解析错误已修；14 个改动测试全部正式启动，3 项通过，11 项因工作区缺少历史夹具退出 1，相关业务断言未执行。另有 generic 原有 delta-v2/v3 共 10 个用例通过。不能把打包探针通过当成历史夹具业务通过。

## 改动与根因

原 onResolve 候选顺序包含空后缀，`existsSync` 会把目录判为有效候选；`h3Validation.ts` 的 `./validators` 因而返回目录路径，esbuild 报 `Cannot read file "src/core/studio/validators": Incorrect function.`。修复仅把测试候选判定收紧为 `existsSync(...) && statSync(...).isFile()`，目录继续查找 index 文件或交回 esbuild 原生解析。没有修改业务断言、桩的业务行为或产品代码。

GPT 尺寸测试的旧静态 TS 导入在裸 node 下遇到 modelMeta 新增的 `./grsaiHosts`，报 `ERR_MODULE_NOT_FOUND`。改用现有 `loadAgentTestModule`，沿项目原有 esbuild 加载真实模块；所有尺寸断言原样保留。`scripts/ts-resolve-hook.mjs` 与共享辅助文件未修改。

| 文件 | 修改 |
| --- | --- |
| `scripts/test-agent-explanation-review-schema-integration.mjs` | 1 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-explanation-review-schema.mjs` | 1 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-explanation-review-scope.mjs` | 2 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-generic-text-body.mjs` | 1 处候选判断补 isFile；补 statSync 导入 |
| `scripts/test-agent-goal-append-scope.mjs` | 2 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-goal-decision-schema.mjs` | 2 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-script-default-review-resume.mjs` | 2 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-script-narrative-review.mjs` | 2 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-semantic-canvas-sections.mjs` | 4 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-task-disposition.mjs` | 2 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-text-feedback-scope.mjs` | 2 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-agent-text-review-upstream.mjs` | 2 处候选判断补 isFile；复用既有 fs 导入 |
| `scripts/test-negative-image-reconcile.mjs` | 3 处候选判断补 isFile；补 statSync 导入 |
| `scripts/test-gpt-size-presets.mjs` | 改用已有 loadAgentTestModule，更新运行命令注释 |

对全部 scripts 的 onResolve 回调做 AST 盘点，见 [on-resolve-scan.json](on-resolve-scan.json)。已有 isFile 保护的解析器未改；conversation-adopt-current 只试显式 .ts/.tsx/.js 后缀，script-skill-migration 的另一处是已知 `?raw` 文件读取，均不属于空后缀目录误命中。未发现其他归属排除文件内的同类未保护候选。

另外对 865 个 `scripts/test-*.mjs` 的 66 条静态 TS 导入及 62 个可达运行时模块做 AST 追踪，修后未发现另一个静态 TS 入口的无扩展名运行时相对依赖。模板字符串中的 esbuild 入口不计为 Node 静态 import，详见 [transitive-static-ts-import-scan.json](transitive-static-ts-import-scan.json)。

## 原失败的修前复现

- `node scripts/test-gpt-size-presets.mjs`：退出 1，直接复现 `modelMeta.ts -> ./grsaiHosts`；[日志](test-gpt-size-presets.plain-before.log)、[命令/耗时](gpt-plain-before.json)。旧显式挂载 ts-resolve 命令本来通过，但回归实际裸 node 入口失败。
- 四个原 Agent 测试直接运行时先在历史夹具处退出 1；[before-results.json](before-results.json) 保留逐命令退出码、耗时与完整日志。未从工作区外复制真实运行夹具，也未制造替代账本。
- 取修前 scope 测试原始 mocks、原始 build 配置单独打包（不运行任何夹具或业务）：`node work/build-cache/ux-n/resolvers/exact-scope-build.mjs before` 退出 1，准确复现 `h3Validation.ts:11 ./validators` 错误；[日志](exact-scope-build.before.log)、[命令/耗时](exact-scope-command.before.json)。修后同一打包配置成功，见下一节。

## 正式测试结果

每行均实际启动原测试；退出 1 的项保留为夹具阻断，不标通过。详情见 [after-results.json](after-results.json)。

| 命令 | 退出码 | 秒 | 结果 | 日志 |
| --- | ---: | ---: | --- | --- |
| `node scripts/test-agent-explanation-review-schema-integration.mjs` | 1 | 0.125 | F1 缺失；业务断言未执行 | [日志](test-agent-explanation-review-schema-integration.after.log) |
| `node scripts/test-agent-explanation-review-schema.mjs` | 1 | 0.166 | F1 缺失；业务断言未执行 | [日志](test-agent-explanation-review-schema.after.log) |
| `node scripts/test-agent-explanation-review-scope.mjs` | 1 | 0.114 | F2 缺失；业务断言未执行 | [日志](test-agent-explanation-review-scope.after.log) |
| `node scripts/test-agent-generic-text-body.mjs` | 1 | 0.256 | F3 缺失；业务断言未执行 | [日志](test-agent-generic-text-body.after.log) |
| `node scripts/test-agent-goal-append-scope.mjs` | 1 | 0.593 | F4 缺失；业务断言未执行 | [日志](test-agent-goal-append-scope.after.log) |
| `node scripts/test-agent-goal-decision-schema.mjs` | 0 | 0.537 | 通过 | [日志](test-agent-goal-decision-schema.after.log) |
| `node scripts/test-agent-script-default-review-resume.mjs` | 1 | 0.284 | F5 缺失；业务断言未执行 | [日志](test-agent-script-default-review-resume.after.log) |
| `node scripts/test-agent-script-narrative-review.mjs` | 1 | 0.292 | F6 缺失；业务断言未执行 | [日志](test-agent-script-narrative-review.after.log) |
| `node scripts/test-agent-semantic-canvas-sections.mjs` | 1 | 0.236 | F1 缺失；业务断言未执行 | [日志](test-agent-semantic-canvas-sections.after.log) |
| `node scripts/test-agent-task-disposition.mjs` | 0 | 0.287 | 通过 | [日志](test-agent-task-disposition.after.log) |
| `node scripts/test-agent-text-feedback-scope.mjs` | 1 | 0.109 | F1 缺失；业务断言未执行 | [日志](test-agent-text-feedback-scope.after.log) |
| `node scripts/test-agent-text-review-upstream.mjs` | 1 | 0.120 | F7 缺失；业务断言未执行 | [日志](test-agent-text-review-upstream.after.log) |
| `node scripts/test-negative-image-reconcile.mjs` | 1 | 0.311 | F8 缺失；业务断言未执行 | [日志](test-negative-image-reconcile.after.log) |
| `node scripts/test-gpt-size-presets.mjs` | 0 | 0.187 | 通过 | [日志](test-gpt-size-presets.after.log) |
| `node scripts/test-agent-generic-text-body.mjs --delta-v2` | 0 | 0.273 | 通过 | [日志](test-agent-generic-text-body--delta-v2.after.log) |
| `node scripts/test-agent-generic-text-body.mjs --delta-v3` | 0 | 0.254 | 通过 | [日志](test-agent-generic-text-body--delta-v3.after.log) |

### 待提供的工作区夹具

以下路径全部是本工作区内的预期路径；恢复对应真实只读夹具后，仍需原命令重跑。每项被哪个命令阻断见上表，未将其归为无需处理的历史失败。

| 编号 | 精确缺失路径 |
| --- | --- |
| F1 | `G:/Project/momo-wt/ux-m/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v13-structured-review-settled.json` |
| F2 | `G:/Project/momo-wt/ux-m/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-v12-review-false.json` |
| F3 | `G:/Project/momo-wt/ux-m/work/agent-runs/20261028-backlog-completion/native/a1-progress-3.json` |
| F4 | `G:/Project/momo-wt/ux-m/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/semantic-layout-native-source-before-tools.json` |
| F5 | `G:/Project/momo-wt/ux-m/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-default-review-false-failure.json` |
| F6 | `G:/Project/momo-wt/ux-m/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/run-native-script-recheck-rejected.json` |
| F7 | `G:/Project/momo-wt/ux-m/work/agent-runs/20261027-autonomy-native-acceptance/revision-27b/operation-snapshot-note-two-reviews-failed.json` |
| F8 | `G:/Project/momo-wt/ux-m/work/build-cache/agent-native-fixtures/agent-runtime.json` |

## 独立解析验证与断言保留

- `node work/build-cache/ux-n/resolvers/probe-resolvers.mjs before/after` 复用每个修改文件的原 onResolve 回调与原 filter，打包真实 `h3Validation.ts`，仅把该文件的非 validators 宿主依赖外置，不执行产品代码。修前 13/14 个回调出现目录读取错误；goal-decision-schema 该路径修前即由 esbuild 原生解析通过，其 fallback 候选判断同步收紧。修后 14/14 个回调全部打包成功，metafile 确认真实 `validators/index.ts` 已加载。每个回调耗时见 [resolver-before.json](resolver-before.json)、[resolver-after.json](resolver-after.json)，完整日志见 [修前](resolver-before.log)、[修后](resolver-after.log)。这不是对被缺夹具阻断的业务断言的替代。
- `node work/build-cache/ux-n/resolvers/exact-scope-build.mjs`：退出 0；抽取 scope 原始完整 mocks/build 配置，417 个真实输入，CJS 输出 1,527,922 字节；[完整命令/耗时](exact-scope-command.json)、[日志](exact-scope-build.log)、[metafile](scope-exact-build-metafile.json)。未执行 bundle。
- AST 对比修前快照与修后 14 文件：614 个 assert 调用逐字一致，添加 26 个 isFile 判断；[assertion-preservation.json](assertion-preservation.json)。未删用例、未加 skip、未放宽期望失败。
- 针对本组 14 文件的 `git diff --check -- <上述全部文件>` 退出 0。

## Agent 文字审核为何解析到 H3

产品真实依赖的最短链（esbuild metafile）：

```text
contentReview.ts:21 collectUpstream
  -> runner.ts:61 renderToMp4
  -> directorRender.ts:12 mpToSize
  -> directorEngine.ts:771 await import("./studio/h3Validation")
  -> h3Validation.ts:11 "./validators"
  -> studio/validators/index.ts
```

文字审核用 collectUpstream 检查冻结上游语境仍匹配当前画布；runner 同时汇集导演渲染能力。H3 导入位于导演提示词精炼的逐段循环，读取该片段的真实参考快照，不是文字语义审核主动执行 H3 校验。

scope 测试已把 runner 隔离，因此原测试实际出现的另一条链为：

```text
contentReview.ts -> localExecutionScope.ts -> assetStore.ts
  -> boardStore.ts -> directorStore.ts -> directorMigration.ts
  -> directorEngine.ts -(dynamic import)-> h3Validation.ts -> validators/index.ts
```

完整原测试打包元数据证明：esbuild 会在 tree-shaking 前解析这条动态依赖；scope 最终 CJS 产物内 H3 两个文件的 `bytesInOutput` 均为 0。目录解析仍必须正确，不能靠替身屏蔽 H3 或删掉导入来掩盖错误。[scope-exact-build.json](scope-exact-build.json)

## 体积与按需判断

用真实、无桩 `contentReview.ts` 做 browser/ESM/minify/splitting 打包探针（write:false，仅保存元数据）：

- `contentReview -> h3Validation` 不存在纯静态依赖路径；H3 两文件都仅落在延迟块。
- `h3Validation.ts` 在该探针中贡献 2,634 B，`validators/index.ts` 贡献 13,032 B，合计 15,666 B；与入口同步可达块交集为零。
- 探针整个依赖图有 934 个输入、270 个 JS 输出，总 JS 5,175,941 B，同步可达 JS 2,594,355 B。该数包含以审核模块为独立入口产生的全部依赖，不能当应用主包大小或新增体积。
- 现有 H3 动态边界在此探针中有效，按需加载合理；本轮没有产品改动，也没有为了测试而调整加载边界。实际 Vite 应用主包门禁由主任务的最终构建报告负责。

复现命令 `node work/build-cache/ux-n/resolvers/dependency-impact.mjs` 退出 0；[命令/耗时](dependency-command.json)、[摘要](dependency-impact.json)、[metafile](content-review-metafile.json)、[日志](dependency-impact.log)。

## 范围与限制

没有提交、推送、调用外部 Agent/CLI、启动用户软件、运行整套回归、访问真实模型或复制外部真实夹具。未改产品代码、回归调度/策略/缓存钩子文件、共享 agent-test-support 或其他 Agent 归属文件。

证据均在本目录；构建探针 write:false，没有创建独立安装副本、Cargo target 或实际分块产物。首次创建 exact-scope 证据脚本时的相对辅助模块路径笔误造成一次脚本退出 1，已纠正；原始 [日志](exact-scope-build.attempt1.log) 和 [退出码](exact-scope-command.attempt1.json) 保留，不计为产品/测试通过。
