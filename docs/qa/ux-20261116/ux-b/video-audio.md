# 视频 / 音频参数审计

只读核对：`GenConfigPanel.tsx` 内的 `VideoConfigPanel` / `AudioConfigPanel` 承载参数，`VideoGenNode` / `AudioGenNode` 本身不含模型参数。`VideoDubNode` 是本地替换/混音，不消费模型，不按模型能力隐藏。

| 参数 | 既有能力真源 / 请求侧依据 | 显隐结论 |
| --- | --- | --- |
| 视频时长 | `specCapabilityFor` → `videoEngineCapability`；实际 `buildSiliconflowVideoBody` 明确不发送 duration；自定义 `customProtoSpecReport` 扫描 {{duration}} | 硅基隐藏；已知模板未引用隐藏；未知模板保持 |
| 视频分辨率 | `videoMeta.resolutions`、`specCapabilityFor.resolutions`；原各家请求体 `resolution/size/image_size`；模板 {{resolution}}/{{size}} | 原生均可调整；已知模板无变量隐藏 |
| 视频宽高比 | `videoMeta.aspects`；原请求体 `aspectRatio/ratio/size/image_size`；模板 {{aspect}}/{{size}} | 家族无独立比例已隐藏；已知模板无变量隐藏 |
| 生成音频 | `videoMeta.audioToggle` 与原请求体构造：Ark `generate_audio`、DashScope `audio`、智谱/OpenAI `with_audio`；Google/硅基未发送；模板 {{audio}} | 在原家族范围内隐藏确定不发送的协议 |
| 尾帧过渡 | `videoMeta.tail`、`describeVideoInputCapability.adapter.lastFrame`（调用原请求体探测） | dropped 隐藏；unknown 保持；图片不足为操作禁用，非能力缺失 |
| 参考图模式 | `videoMeta.maxRef`、`describeVideoInputCapability.adapter.referenceImages`（调用原请求体探测） | first-only/dropped 隐藏；unknown 保持；没有参考图时无操作意义 |
| 帧率 | 视频生成节点没有帧率控件；导演台由 `specCapabilityFor.fps` 控制，现原生适配器 `fps:null` 不发送 | 本次不新增控件、不改导演台 |
| 音频音色 | 非 custom 路线 `generateAudio` 始终发 voice（默认 alloy）；custom `genCustomAudio` 仅供 {{voice}} 模板消费 | 原生保持；已解析模板无 {{voice}} 隐藏；未解析保持 |
| 视频配音替换/混合 | `VideoDubNode`、本地编码；无模型 | 两项保留 |
| 并发路数、语言 | 程序并发/提示词转换，不是模型请求字段 | 保持 |

## 重要例外

`presetVideoParameters` 会把 APIMart 原模板的固定 `duration:5` 动态替换为 `{{duration}}`；双帧又改成 `frameImages/frameResolution/frameAudio`，单帧原模板宽高比固定 16:9，随后 customProto.apimartVideoAspectParameters 还会为 seedance-2.0/-fast/-mini 动态改写 size。不能只扫原始模板就把时长/尾帧/分辨率/音频隐藏。建议由既有 `describeVideoInputCapability` 的原请求体探测确认尾帧与参考图模式；对动态替换字段保守保留，画幅保守保持（已知型号支持，未知不隐藏）。后端是否接受字段不是本次离线验证范围。

## 旧数据兼容

只做 JSX 显隐与纯能力判断，不修改节点字段。底注仅对有保存值的隐藏字段显示；布尔值 `false` 也是已保存值；参考图模式仅 `refMode==='reference'` 才视作保存配置。音色以 trim 后非空为准。切回支持模型可继续读取原字段。

## 已执行检查

- `node --experimental-strip-types src/core/services/videoGenBodies.test.ts`：退出码 0，48 项请求体/规格检查通过（无网络）。
- 新增 `node scripts/test-ux-b-video-audio.mjs` 的首次运行：退出码 1，缺少将由主代理整合的共享函数，红灯证据 `video-audio-red.log`。
- 新增测试整合后：`node scripts/test-ux-b-video-audio.mjs` 退出码 0，14/14 通过；日志 `video-audio-test.log`，完整结果 `video-audio-tests/result.json`。首次红灯只说明未实施时缺共享函数，并非最终失败。

本分工未改产品节点文件、未改请求侧行为，辅助片段 `video-helpers.txt` 由主代理审查整合；新增测试 `scripts/test-ux-b-video-audio.mjs`。

- `node scripts/test-video-preset-duration.mjs`：退出码 0，4/4 通过；日志 `video-preset-duration.log`，结果 `video-preset-duration/result.json`。
- `node scripts/test-video-preset-preflight.mjs`：退出码 0，5/5 通过；日志 `video-preset-preflight.log`，结果 `video-preset-preflight/result.json`。


## 追加相关面板回归

环境：端口 1724；每项 `MOMO_QA_CACHE` / `MOMO_QA_EVIDENCE` 均位于 `work/build-cache/ux-b/related-videoagent/<项>/`；TEMP/TMP/TMPDIR 为 G 盘任务缓存。均为离线桩，不连接用户应用、账户或模型。

| 命令 | 退出码 | 证据 |
| --- | --- | --- |
| `node scripts/test-generation-controls.mjs` | 0 | `related-videoagent/generation-controls.log` |
| `node scripts/test-enhance-engines.mjs` | 0 | `related-videoagent/enhance-engines.log`；该脚本还自动导入 model 检查 |
| `node scripts/test-enhance-hybrid-runtime.mjs` | 0 | `related-videoagent/enhance-hybrid-runtime.log` |
| `node scripts/test-enhance-model.mjs` | 0 | `related-videoagent/enhance-model.log` |
| `node scripts/test-enhance-visibility.mjs` | 0 | `related-videoagent/enhance-visibility.log`；10 项、6 张截图 |

没有基线失败或新增失败。generation-controls 的 esbuild CJS 编译有既有 import.meta 提示，不影响退出码及断言。

