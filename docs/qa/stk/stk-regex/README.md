# stk-regex 验证记录

## 修改与范围

- 将共享配字文字 schema 的环视改为“至少一个非空白、非控制字符”的正则；本地 `normalizeCaptionSpec` / `validateCaptionSpec` 未改动，仍拒绝全空白。
- 新守卫覆盖完整 `agentPlanJsonSchema`、总控冻结前后及证据分支、七类正文生成、字段返工（含动态汉字长度正则）、设计对象生成和各类正文审核。通过真实 `chatStream` 的 Codex 适配链，在离线桥接边界截获转换后实际将发送的 schema，递归检查 pattern 不含环视或反向引用，并以 `new RegExp(pattern, 'u')` 编译。
- 检查了 `src/core` 的 `jsonSchema`、`outputSchema`、`json_schema` 及 `pattern` 引用。当前其他结构化输出仅用于 Ollama，OpenAI 普通聊天路径未传结构化 schema；未发现其他同类问题。
- 派生目录快照在本轮开始时已有未提交修改。相对本轮修改前备份，只有同一共享配字正则的两处序列化值发生变化：配字任务和表情包批量配字；其他字节不变。
- 这次只修正内部传输格式，用户可见配字行为与界面不变。以下验收不访问真实模型，不代表会员通道已再次真实运行。
- TEMP、TMP、TMPDIR、测试输出和构建缓存均位于本工作区 `work/build-cache/stk-regex`；回归端口为 2960–2979。

## 修复前守卫：退出码 1

`node scripts/test-agent-schema-regex-support.mjs` 实际输出：

```text
FAIL 完整规划 / 原始.properties.tasks.items.anyOf[9].properties.data.properties.text.pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 完整规划 / 原始.properties.tasks.items.anyOf[30].properties.data.properties.captions.items.anyOf[1].pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 完整规划 / Codex实际发送.properties.tasks.items.anyOf[9].properties.data.properties.text.pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 完整规划 / Codex实际发送.properties.tasks.items.anyOf[30].properties.data.properties.captions.anyOf[0].items.anyOf[1].pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 总控决定冻结与工具 / 原始.anyOf[1].properties.tasks.items.anyOf[9].properties.data.properties.text.pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 总控决定冻结与工具 / 原始.anyOf[1].properties.tasks.items.anyOf[30].properties.data.properties.captions.items.anyOf[1].pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 总控决定冻结与工具 / Codex实际发送.properties.value.anyOf[1].properties.tasks.items.anyOf[9].properties.data.properties.text.pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 总控决定冻结与工具 / Codex实际发送.properties.value.anyOf[1].properties.tasks.items.anyOf[30].properties.data.properties.captions.anyOf[0].items.anyOf[1].pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 总控决定完整证据 / 原始.anyOf[1].properties.tasks.items.anyOf[9].properties.data.properties.text.pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 总控决定完整证据 / 原始.anyOf[1].properties.tasks.items.anyOf[30].properties.data.properties.captions.items.anyOf[1].pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 总控决定完整证据 / Codex实际发送.properties.value.anyOf[1].properties.tasks.items.anyOf[9].properties.data.properties.text.pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
FAIL 总控决定完整证据 / Codex实际发送.properties.value.anyOf[1].properties.tasks.items.anyOf[30].properties.data.properties.captions.anyOf[0].items.anyOf[1].pattern: 不支持环视 "^(?!\\s*$)[^\\u0000-\\u0009\\u000b-\\u001f\\u007f]*$"
```

## 修复后守卫：退出码 0

```text
PASS 18 组实际 schema，检查 366 个 pattern（含 Codex 适配后）
```

新旧正则以控制字符、空白、换行、Unicode 与正文组合做等价性比较；另外确认本地校验拒绝全空白并接受有效配字。

## 指定回归：驱动退出码 1

命令：

```powershell
$env:MOMO_QA_PORT='2960'
$env:MOMO_QA_PORT_END='2979'
node scripts/run-p13-integ.mjs test-agent-schema-regex-support.mjs test-image-caption.mjs test-agent-derived-caption.mjs test-agent-derived-registry.mjs test-codex-structured-output.mjs test-agent-goal-model-context.mjs test-agent-ctx-replay.mjs
```

该驱动自动增加构建和冒烟测试。七项指定测试全部退出 0；配字单元测试通过 147 项断言，派生配字测试通过 52 项断言（含真实像素检查）。完整驱动输出：

```text
PASSED tsc exit=0 33172ms
PASSED build exit=0 29746ms
FAILED test-p13-integration-runtime.mjs exit=1 350ms
PASSED test-run-flow-outcome.mjs exit=0 395ms
PASSED test-image-caption.mjs exit=0 759ms
PASSED test-agent-goal-model-context.mjs exit=0 1364ms
PASSED test-codex-structured-output.mjs exit=0 1913ms
PASSED test-agent-derived-registry.mjs exit=0 2681ms
PASSED test-agent-schema-regex-support.mjs exit=0 2885ms
PASSED test-vector-structure-optimize.mjs exit=0 4992ms
PASSED test-agent-ctx-replay.mjs exit=0 9131ms
PASSED test-agent-derived-caption.mjs exit=0 12422ms
PASSED test-parts-vector-runner-runtime.mjs exit=0 14141ms
PASSED test-p13-integ-driver.mjs exit=0 29840ms
FAILED test-vector-parts-vision-runtime.mjs exit=1 131793ms
PASSED test-run-chips-runtime.mjs exit=0 22341ms
{"speed":"full","passed":14,"expectedFailed":0,"failed":2,"notRun":0,"unexpectedPasses":[],"cached":0,"elapsedMs":221111,"maxParallel":12,"oldEvidenceChanges":[],"oldEvidenceChangeCount":0,"summary":"G:\\Project\\momo-wt\\stk-intfix\\work\\build-cache\\stk-regex\\summary.json","exitCode":1}
EXIT_CODE=1
```

两项自动附加的失败均发生在当前工作区缺少真实测试夹具的路径：

- `test-p13-integration-runtime.mjs`：`work/build-cache/parts-fixtures/real-20261106/job.fixture.json` 不存在，入口读取报 ENOENT。
- `test-vector-parts-vision-runtime.mjs`：`work/build-cache/parts-fixtures/autumn-poster-screenshot.png` 不存在；浏览器报 `InvalidStateError: The source image could not be decoded`，随后等待界面元素超时。

未用合成图片或其他工作区的文件替代真实夹具。

## TypeScript：退出码 0

`npx tsc --noEmit` 实际输出（npm 的既有配置警告不影响退出码）：

```text
npm warn Unknown env config "store-dir". This will stop working in the next major version of npm.
EXIT_CODE=0
```

## 临时目录

本轮 `work/build-cache/stk-regex` 包含约 191,886,048 字节的测试、构建和日志文件。结束前已确认目录内无重解析点，源码和脚本未引用该目录；递归清理命令被执行策略拒绝（工具仅提示 blocked by policy），因此目录保留，未改用其他方式删除。
