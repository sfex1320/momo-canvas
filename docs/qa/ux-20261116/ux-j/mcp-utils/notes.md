# ux-j：MCP 名称与矢量测试边界收尾

## 根因与归类

- `test-local-mcp-processing.mjs`：测试预期过期。实际审阅文案已经从统一方式清单读到「VOSR 超分」，断言还要求旧名「VOSR 2.0」。只更新成功审阅名称断言；可用性失败替身的「VOSR 2.0 缺少插件权重」是错误传递夹具，保留原样以证明透传。
- MCP 对外说明同步：`tools.ts` 的工具说明原来只写 VOSR，`runtime.ts` 连接指令只写 vosr/VOSR，`tasks.ts` 审阅说明还合写 SeedVR2/VOSR。统一写「VOSR 超分」，并把图片已下架的 SeedVR2 与仍支持的视频放大分清。历史资产标签、engine值、签名及读取兼容均未动。只修改字符串，无控制流变化。
- `test-vector-reference-projective-integration.mjs`：测试边界缺导出，不是 utils 引入重依赖。`assetStore.ts` 本来就是 store，导入 `utils.ts` 的纯函数合理；`utils.ts` 只静态导入 `errorText.ts` 和 `nanoid`，不导入任何 store。入库按 `apply.ts` 的 `await import('../localEditLandingAssets')` 实际操作触发，后缀才是 `localEditLandingAssets.ts -> assetStore.ts -> utils.ts / services/assetFiles.ts`。非 splitting 的单文件 esbuild 会链接这条动态分支，所以旧边界需要对应导出。
- 实际 11 处缺导出中，3 个属于 utils（hashDataUrl / sanitizeFilename / dataUrlToBytes），其余 8 个属于 assetFiles（assetToBlobUrl / controlledImageAssetId / extFromMime / kindFromExt / makeImageThumb / makeVideoThumb / mimeFromExt / sniffExt），不应把 11 个都算作 utils。

## 按文件改动与范围理由

1. `scripts/test-local-mcp-processing.mjs`：成功审阅断言改为 `/VOSR 超分/`。
2. `src/core/localMcp/tools.ts`：对外工具说明写全现行显示名。
3. `src/core/localMcp/runtime.ts`：连接指令明确 `vosr（VOSR 超分）` 及本机 ComfyUI/插件权重要求。
4. `src/core/localMcp/tasks.ts`：审阅说明写「VOSR 超分与视频放大需本机 ComfyUI」，避免对新图片方式继续宣传 SeedVR2。
5. `scripts/test-vector-reference.mjs`：这是 integration 通过读取源码生成 protocol.mjs 时共用的前导，故必须改此共享测试宿主，而不是给 integration 再复制整套替身。utils 新增导出直接来自真实纯模块；assetFiles 的格式识别、缩略图、稳定身份、Blob缓存函数按 AST 从真实源码提取并校验存在；仅磁盘 readFile 仍从隔离 `__q.files` 读真实夹具字节，未知路径明确失败。未新增空桩，未改产品资产核心，未增加 loader。

## 同类替身审计

- 按要求全仓查 `boundary:utils|mock:.*utils` 没有源码字面匹配（运行报错中的 boundary:utils 是 esbuild 拼成的虚拟模块名）。扩展扫描所有 scripts/**/*.mjs 的 utils / assetStore 映射定义，结果见 `utils-audit.json`：66处 utils 定义，分布61个文件；49处 assetStore 边界定义。该 JSON 保存每处文件、行号及实际代码，便于主审复查。
- 与本问题同源的共享前导消费者只有 `test-vector-reference-projective-integration.mjs` 与 `test-vector-reference-redraw-lifecycle.mjs`；两者以及 `test-vector-reference.mjs` 本体都已实跑通过。
- 同类矢量全局 utils 边界逐项核对：`test-vector-rebuild-core.mjs`、`test-vector-structure-analysis.mjs` 的入口是 runner/draft/structureReview，不导入 apply 收录链；`test-vector-rebuild-ui-actions.mjs` 已用 fail-loud 的 assetStore.collect 边界隔离资产磁盘；`test-vector-text-task-registration.mjs` 的宿主只测文字任务入口。无需扩充无关替身。其他 utils 映射多为精确调用点/执行边界桩，未作批量机械补全，未跑61项无关回归。

## 验证命令与退出码

全部使用工作区 `G:/Project/momo-wt/ux-j`，`TEMP=TMP=TMPDIR=G:/Project/momo-wt/ux-j/work/build-cache/ux-j/tmp`；浏览器均 headless，不接管用户桌面。

| 命令 | 环境差异 | 退出码 | 证据 |
| --- | --- | --- | --- |
| node scripts/test-local-mcp-processing.mjs（修前） | 无 | 1，旧名断言复现 | before-mcp.log |
| node scripts/test-vector-reference-projective-integration.mjs（修前） | MOMO_QA_PORT=2024；EVIDENCE=本目录/before-vector | 1，11缺导出复现 | before-vector.log |
| node scripts/test-local-mcp-processing.mjs（修后） | 无 | 0 | mcp-processing.log |
| node scripts/test-local-mcp-runtime.mjs | 无 | 0 | mcp-runtime.log |
| node scripts/test-local-mcp.mjs | 无 | 0 | mcp-tools.log |
| node scripts/test-vector-reference-projective-integration.mjs | MOMO_QA_PORT=2024；EVIDENCE=本目录/vector | 0，19项通过 | vector.log、vector/RESULT.json |
| node scripts/test-vector-reference.mjs | 无 | 0 | vector-reference.log |
| node scripts/test-vector-reference-redraw-lifecycle.mjs | MOMO_QA_PORT=2025；EVIDENCE=本目录/vector-redraw-lifecycle | 0，5项通过 | vector-redraw-lifecycle.log |

辅助修复过程中有一次 Windows 路径/resolveDir 未设置导致的中间打包失败（exit 1）；已改用规范化绝对路径并给虚拟边界设置真实 resolveDir，再跑上表所有相关测试。最终日志为上表修后文件。

未跑整套回归；类型与主包验收由主代理统一执行。没有改动界面外观，无新截图要求；vector目录保留实际SVG/momoflow/PNG回开证据。没有提交、推送、用户软件启动、真实模型调用、账户或数据写入。
