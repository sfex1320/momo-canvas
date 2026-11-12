# P19 listsize 验收

基线为 snap18 `7055e1e1`。只修改默认 `--list` / `--dry-run` / `--inputs` 的输入清单表示；界面无变化，本次属于回归工具输出修复。

## 改动文件

- `scripts/run-p13-integ.mjs`：默认清单共用路径字典与连续编号范围，导出 `restoreInputSet`；同时导出已有投影 `planOutput` 供纯数据压力测试调用。
- `scripts/test-p13-integ-driver.mjs`：两处源码输入断言先还原，原 `some(f=>f.startsWith('src-tauri/'))` 拒绝条件、分组断言、16MiB 缓冲均保持。
- `scripts/test-p16-integ-output.mjs`：先还原，再逐测试检查 `includes('src/entry.ts')`；缓冲和全部旧门槛保持。
- `scripts/test-p19-integ-list-size.mjs`：新增两套690组压力用例、旧格式兼容和非法范围检查。
- 本目录：README、汇总 JSON、预检报告和命令日志。

`git grep -n inputSets` 已检查全部跟踪文件：代码消费方只有上述三处；驱动内部仍使用原始完整数组，P14 README 为历史说明。两项旧测试通过 URL 动态导入还原函数，避免静态资源审计递归扫描驱动中提到的工具名；驱动自测仍验证 cpu/browser 原分组。

## 默认格式与还原

`inputSets` 为 `{format:'path-ranges-v1', files:[...], sets:{原fileSet哈希:范围字符串}}`。

`files` 是当前输出引用的全部路径，按驱动原有排序规则去重，每个路径只出现一次。`sets` 的键保持原 `inputs.fileSet` 哈希；值用从0开始的**36进制**字典编号，逗号分项、短横线表示包含首尾的连续范围。例：`0-2,a-b` 表示0、1、2、10、11；`''` 表示空清单。共同的大段路径可用一个范围表达，元信息及附加路径正常随测试数增长，避免“测试数×共同文件数”的重复输出。

在项目根目录使用导出的函数即可还原，无须自行处理编号：

```js
import {readFile} from 'node:fs/promises';
import {restoreInputSet} from './scripts/run-p13-integ.mjs';
const plan=JSON.parse(await readFile('list.json','utf8'));
const files=restoreInputSet(plan.inputSets,plan.tests[0].inputs.fileSet);
```

返回独立的完整路径数组，顺序与原驱动一致；旧版清单和 `--verbose` 的哈希→数组格式也能直接读取。缺失组、未知版本、非法字符、倒序/重叠/越界范围、非安全整数及无效字典项明确抛错。范围格式不使用递归引用。

## 真实副本实测

只读输入：`work/build-cache/p19-listsize/real/{list-17mb.json,results.json}`。本地收到的清单实际为 **17,569,098字节**（任务描述曾记录17,552,226），含811个执行项、690组输入；两份文件的前后 SHA-256 均一致，见 [summary.json](summary.json)。未向主仓写回任何副本。

| 范围 | 修前字节 | 修后字节 | 修前耗时 | 修后耗时 |
| --- | ---: | ---: | ---: | ---: |
| 原捕获清单投影＋序列化 | 17,569,098 | 1,946,375 | 80.32ms | 80.05ms |
| 本工作区真实CLI，读取只读results副本 | 17,567,527 | 1,948,312 | 48.730s | 48.410s |

原副本和当前工作区CLI的690组分别逐组、逐项还原一致；默认输出除 `inputSets` 和格式说明外逐项一致，当前工作区这些其余字段序列化后也逐字节一致。捕获清单中的6295个不同路径只存一份，体积减少88.92%。耗时为单次实测，不作为扫描提速结论；任务提供的主仓原始CLI耗时约52秒未在主仓复测。

同状态对比方法：保存基线驱动源码，在本工作区临时模块中只重定位模块导入及CLI入口，让旧模块的 `runnerFile` 仍指向当前驱动路径，避免源码路径/哈希差异干扰指纹。旧、新模块读取相同文件、参数和环境；输出通过文件流捕获，没有改变消费测试的 `maxBuffer`。临时项目真实CLI进一步逐字节比较三种verbose清单及两种缓存解释，并包含 `src/a.ts` 内容变化的解释。

| 同状态CLI输出 | 修前字节 | 修后字节 | 逐字节比较 |
| --- | ---: | ---: | --- |
| `--list --verbose` | 36,418 | 36,418 | 一致 |
| `--dry-run --verbose` | 36,421 | 36,421 | 一致 |
| `--inputs --verbose` | 36,420 | 36,420 | 一致 |
| `--explain-cache` | 10,444 | 10,444 | 一致 |
| `--explain-cache --verbose` | 8,568 | 8,568 | 一致 |

`planOutput(plan,true)` 仍返回原计划对象，旧、新投影对同一完整计划序列化也一致。`createPlan`、指纹、缓存读写/命中、测试选择、调度、并发、端口和 `cacheOutput` 未改。

## 合成压力与断言

统一规模：690组，每组5900条共同路径、1～2条附加项，部分组还移除一条共同路径；输出 **495,581字节**。69组时为272,718字节，增加621组只增加222,863字节。旧输出逻辑先失败于171,217,016字节，见 [红灯日志](logs/list-size-red.log)。

混合规模：5900/2500/300条路径的三个独立依赖簇，共690组，每组另加文件；输出 **579,412字节**。两套均严格小于2,000,000字节，全部1380组在JSON序列化再解析后逐项一致。还覆盖空清单、特殊字符、36进制边界、旧数组顺序/重复项、调用方修改返回值及损坏范围；上一单基准方案在混合用例上失败于26,903,128字节后改为当前格式。

三处既有断言的唯一变化是先调用还原函数：像素测试继续拒绝Rust输入，驱动自测继续拒绝Rust输入，P16继续要求每项含`src/entry.ts`。没有跳过测试、减少检查项或放宽门槛。P16的80000文件压力仍保留，完整计划37,207,315字节，默认清单11,468字节，原16MiB缓冲读取成功。

## 运行结果

每项测试单独启动，测试自身证据使用各自的 `MOMO_QA_EVIDENCE`。`TEMP/TMP/TMPDIR` 均指向本工作区 `work/build-cache/p19-listsize` 或其测试子目录；QA端口2780–2799，依赖只读、未安装。类型检查及构建与无共享输出的验收并行，耗时记录为各命令墙钟时间。

| 单项命令（均为node scripts/…） | 退出码 | 秒 |
| --- | ---: | ---: |
| `test-p19-integ-list-size.mjs` | 0 | 2.196 |
| `test-p13-integ-driver.mjs` | 0 | 18.543 |
| `test-p16-integ-output.mjs` | 0 | 111.742 |
| `test-p14-integ-runner.mjs` | 0 | 67.513 |
| `test-p16-integ-runner.mjs` | 0 | 3.098 |
| `test-p18-integ-deps.mjs` | 0 | 260.926 |
| `test-p18-integ-outside.mjs` | 0 | 4.749 |
| `test-p19-integ-cache-size.mjs` | 0 | 2.412 |

| 门禁命令 | 退出码 | 秒 |
| --- | ---: | ---: |
| `node scripts/run-p13-integ.mjs --bundle-check` | 0 | 669.533 |
| `npx --no-install tsc --noEmit` | 0 | 53.106 |
| `npm run build -- --configLoader runner --outDir work/build-cache/p19-listsize/dist` | 0 | 76.581 |

静态预检：passed=569、failed=0、unsupported=183、partial=93。unsupported/partial仅按驱动原分类记录，未当作测试执行通过；完整结果见 [bundle-summary.json](bundle-summary.json)。P18依赖检查完成8个探针、8个采集入口和8个缓存边界。日志见 [logs](logs/)，源文件SHA-256、各项环境和退出码见 [summary.json](summary.json)。构建仅出现既有大chunk提示及继承的npm store-dir警告，退出码为0。

## 主仓交接与范围

**驱动文件本身进入每个测试的指纹，本次改动会让下一次整套回归全部冷跑；任务已明确告知Claude，本worker未跑整套。** 本工作区 `test-p13-integ-driver.mjs` 通过不代表主仓规模已验收，仍需Claude在主仓复跑该项，保留原16MiB缓冲。无需本任务额外安排真实显卡、ComfyUI、OCR/Python、网络或付费模型验收。

`scripts/qa/p13-integ-policy.mjs`、`scripts/qa/p18-integ-outside.json`、产品源码和Rust均未改；无登记增删建议。没有启动/重启MOMO、使用电脑控制、修改AppData、调用外部编码服务、提交或推送。界面无变化，无截图验收需求。

代码验收已完成，清理未完成：自动审批审查拒绝递归删除本任务生成产物，工具仅返回 CreateProcess rejected: blocked by policy，未提供更细原因。未换命令或工具绕过；没有删除文件。生成目录和辅助脚本暂留在 work/build-cache/p19-listsize（不含real副本约 104.78 MiB），清单见 summary.json。real两份副本保持原 SHA-256，node_modules仍为27个直接条目。
