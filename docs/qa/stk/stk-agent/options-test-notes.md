# 生图参数综合测试

- 新增 `scripts/test-agent-image-output-options.mjs`，打包真实 `plan`、`models`、`goalPlan`、`incrementalPlan`、本机 MCP 模块；配置读取使用实际 `settingsStore` 的只读解析函数，状态与模型执行边界隔离，所有网络请求拒绝。
- 白名单、JSON schema、枚举/类型/范围、透明/GIF/SVG/复杂度选模、替代模型键与无可用模型提示、Grsai 路由、模型能力目录、SVG 图片来源、追加/增量、完整输入指纹、本机 MCP 都使用行为断言。
- 综合测试也调用 `test-agent-image-output-checks.mjs` 的真实浏览器合成像素/字节检查，复用 PNG/GIF/SVG 用例与 bridge/交付门接线断言，不重复实现媒体解析规则。
- 所有输出使用 `MOMO_QA_EVIDENCE`；没有 Vite、监听端口、AppData、用户模型、收费请求或账户修改。

## 红测

命令（TEMP/TMP/TMPDIR 已设为本工作区 `work/build-cache/stk-agent`）：

```powershell
$env:MOMO_QA_EVIDENCE='G:/Project/momo-wt/stk-agent/docs/qa/stk/stk-agent/options-test/red'
node scripts/test-agent-image-output-options.mjs --baseline
```

退出码 **1**。基线 `ca72a625` 的 1 项通过、10 项失败：缺少生图字段与 schema、错误组合无法识别、选模不拒绝、模型目录无能力信息、增量计划接受错误组合、本机 MCP 不接受参数。既有完整节点数据指纹测试通过，说明该指纹已自动包含新增字段。

`--baseline` 通过工作区 Git 的只读 `show ca72a625:<文件>` 覆盖本专项的五个已跟踪模块，不写回源文件，不影响缺省绿测。首轮隔离桩缺导出与实施中短暂缺导出的失败未当成产品红测；最终红测为可运行的基线行为验证。

## 断言变动

- 没有修改既有测试断言。
- 本次新测试在首次可用版本中将帧数错误识别写为 `帧数|gifFrameCount`，因为同一共享结构校验会标明参数字段名；仍须实际拒绝 17 帧，未放宽范围或通过条件。

## 绿测

```powershell
$env:MOMO_QA_EVIDENCE='G:/Project/momo-wt/stk-agent/docs/qa/stk/stk-agent/options-test/green'
node scripts/test-agent-image-output-options.mjs
```

第一轮退出码 **0**，**13 组通过、0 失败**；其中串联本地图片输出检查 **29 项通过**。附加核验了增量返工的有效透明设置可进入 `ready`，而错误模型、SVG 图片来源、缺失能力校验回调和未知字段均不能放行。

5 模型夹具的能力字段增加 **271 个 JSON 字符**：完整模型目录 4763 → 5034，压缩后规划模型上下文 4379 → 4650。记录的是字符数，不冒充 token 数；完整 60000 字上下文预算由项目专项回归另行核验。

证据：`options-test/green/result.json`，以及 `options-test/green/output-checks/summary.json`。网络请求 **0**，设置写入 **0**。未修改任何生产文件与既有测试断言，未执行真实模型或收费验证。

## 混合任务图片来源补充回归

主审查发现 runtime 在设置独立生图来源 `imageNodeIds` 后又展开 `derivedResources`，混合任务中会丢失独立 SVG 任务引用的照片。新增一组测试从真实 `runtime.ts` AST 抽出首次规划与后续追加的 `validateAgentPlanResources` 第二参数对象，实际求值并要求同时保留 `photo` 和 `derived-photo`。不把源码字符串匹配当成行为通过，也未修改生产代码。

- 修复前：`MOMO_QA_EVIDENCE=.../options-test/runtime-resources-red`，同一综合命令退出 **1**，13 组通过、1 组失败；两处实际值均只有 `derived-photo`。
- 主 agent 修复为来源并集后：`MOMO_QA_EVIDENCE=.../options-test/runtime-resources-green`，同一综合命令退出 **0**，**14 组通过、0 失败**，联跑本地检查仍为 **29 项通过**。
- 两次证据均包含 `result.json`、`runtime-image-resources.json`（实际求值结果与源文件 SHA256），以及本地输出检查 `output-checks/summary.json`。没有放宽或替换既有断言。
