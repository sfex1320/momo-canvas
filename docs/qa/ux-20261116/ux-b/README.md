# ux-b：生成参数浮层整理

## 改动与兼容

在 `G:/Project/momo-wt/ux-b` 实施。未提交、未推送，未触碰 SmartCanvas.tsx、NodeEditMenu.tsx、nodeEdit.ts、Workspace.tsx。未调用真实模型、付费媒体或用户 ComfyUI，也未启动用户应用；浏览器验证为独立无界面实例。

| 文件 | 改动 |
| --- | --- |
| src/modules/canvas/GenConfigPanel.tsx | 生图输出/复杂度、创意度/种子并排；按能力隐藏控件；统一底注；视频/音频/电商图显隐；质量能力未知时保留入口 |
| src/modules/canvas/generationParameterNotice.ts（新增） | 只读汇总有保存值的隐藏项，区分 GPT 负向并入、Gemini 不发送与透明背景拒绝 |
| src/modules/canvas/generationControls.css | 两列按实际可用宽度自适应；单项铺满；限制 flex 压缩；单行灰色底注，长内容悬停查看 |
| src/ui/GptImage26Controls.tsx | 输出/复杂度同一行；GIF/SVG 附加项占整行；不再单独占一块解释不支持 |
| src/ui/gptImage26Controls.css | 网格控件不被压缩；GIF/SVG 内部也能窄宽回落 |
| src/ui/AspectSelector.tsx | 角色卡、电商图共用的质量控件在确定不支持时隐藏，保存值不清空 |
| src/core/modelMeta.ts | 补充纯发送能力汇总；Gemini 独立种子/负向、视频/音色适配器与模板占位符；质量未知保留；不引 store |
| scripts/test-g26-gen-ui.mjs | 更新旧灰显断言；代表模型显示集合、节点切换、并排与真实窄窗、视频/音频、角色卡/电商图；38 张截图 |
| scripts/test-image-param-support.mjs | 扩充真实请求录制对照、切回恢复、模板精确占位符、未知能力、灰色底注与质量判定 |
| scripts/test-ux-b-video-audio.mjs（新增） | 原视频请求构造器对照、APIMart 动态模板、音色、海螺旧比例回归 |
| docs/使用说明/GPT Image 2.6.md | 更新参数布局、隐藏、原值恢复与透明背景兼容说明 |
| docs/使用说明/生成节点参数.md（新增） | 各生成面板入口、显隐行为与旧数据说明 |

隐藏只影响渲染，未增加清空 seed/negative/quality/GIF/SVG/voice/视频参数的写回。原有 SVG 单路单张与 Codex 数量归一化保持。助手、Agent、MCP、旧画布的数据结构、请求参数与加载路径不变。切回支持模型后读取原值继续编辑和发送。

## 重叠根因与布局

`NodeParamsPop` 经 Portal 到 body，外层 `.pop-layer` 是纵向 flex，参数卡受 max-height 限制；原内部网格仍参与 flex 压缩，网格实际内容可越过被压缩的字段区域。修复为参数内容不参与 flex 压缩、由外层滚动；不附加 `.gen-panel`，继续保持 `.gp-scope` 隔离。

输出/复杂度和创意度/种子采用 `repeat(auto-fit, minmax(min(100%, 175px), 1fr))`。400px 浮层并排；370px 视口触发浮层 max-width 兜底后回落单列；只有一个可见字段时自动铺满。GIF/SVG 附加设置不塞进半列。测试除了面板整体无横向溢出，还检查字段子控件不越过字段下沿、两个字段等宽同顶、窄窗上下排列、单字段铺满。

## 参数 × 能力判断来源

| 节点/参数 | 已有单一来源与补充判断 | 界面/实际发送 |
| --- | --- | --- |
| 生图各家族尺寸、比例、像素档位 | imageFamily、familyPresets、BANANA_ASPECTS/BANANA_SIZES、GPT_RATIOS/GPT_TIERS、resolveImageSize/imagePixelTierPatch | 保留既有家族参数推断与自动尺寸；不是依据型号名称另造 API 支持名单 |
| 草稿/标准/精修；Codex 单路单张 | imageTierControl、imageMultiplicityPatch | 沿用既有通道档位与数量合同 |
| 独立种子 | imageSeedSupport → imageGenerationSupport；Gemini 实际 genGemini 不序列化；已解析模板 exact {{seed}} | GPT/Codex/原生 Gemini 隐藏；OpenAI 中转 nano-banana、Seedream、Flux、Qwen、Kolors、generic 保持；未知模板保持 |
| 独立反向提示词 | imageNegativeSupport → imageGenerationSupport；原生 Gemini 适配器省略；模板 exact {{negative}} | GPT/Codex 隐藏但按原规则并入发送副本；Gemini 隐藏且不新加提示词合并；中转其他模型沿原规则 |
| 透明背景 | transparentBackgroundSupport，先 grsaiGptRoute | 确定不支持的模型隐藏；保存的透明背景仍走原请求拒绝合同，底注不谎称静默降级；GIF/SVG 互斥提示保留 |
| 输出 GIF/SVG、复杂度 | gptImage26Features、filterGptImageOptions、gptImageOutputOptions | 与请求共用能力函数；换到非 2.6/不支持通道时隐藏，非默认已保存值才汇总 |
| GIF 帧数/时长/单帧尺寸；SVG 模型/推理 | gptImage26Features + 当前 outputFormat；gptImageOptions 原校验 | 只在所选输出模式下显示；原互斥、参考图、张数、范围校验不改 |
| 生成质量；角色卡/电商图质量 | imageQualityNotice + Grsai 路由；实际 quality 模板占位符（含 URL/请求头/轮询） | Codex 与已解析未消费质量的模板隐藏；未知模板不推断不支持 |
| 创意度 | refCount 与 runner.creativityPhrase 现有条件 | 有参考图显示；属于提示词控制，不是模型独立字段；无参考图不占半行 |
| 视频时长/分辨率/比例 | videoMeta、specCapabilityFor → videoEngineCapability 与原请求构造器；补充 videoGenerationSupport | 硅基时长已知不发送则隐藏；已解析模板只显示消费字段；未知通道保持；海螺旧比例仍参与尺寸，不能误报不发送 |
| 视频音频开关 | videoMeta.audioToggle + 原 Ark/DashScope/Zhipu/OpenAI 构造器；videoGenerationSupport | Google/硅基已知未发送则隐藏，false 也算已保存值 |
| 尾帧与多图参考 | videoMeta.tail/maxRef + describeVideoInputCapability 原构造器探测 | dropped/first-only 隐藏，unknown 保持；缺第二张图仍按原交互禁用，不冒充不支持 |
| APIMart 动态视频参数 | presetVideoParameters、apimartVideoAspectParameters、describeVideoInputCapability | 固定模板在发送前动态替换，不能仅凭原模板字面值隐藏；保留动态参数，多图参考仍按实际 first-only 隐藏 |
| 音频/配音音色 | generateAudio 原 speech 适配器、genCustomAudio 的 {{voice}} → audioVoiceSupport | 原生语音保持；已解析无 voice 模板隐藏；未知模板保持；已填音色用灰字解释 |
| 电商图随机种子 | 同一个 imageGenerationSupport | 确定不支持时隐藏，原值保留 |
| 文字生成、风格、角色卡素材、长图文案、打光/多角度语义参数 | LlmTextNode、StylePresetNode、RelightNode、MultiAngleNode 现有提示词组装 | 这些参数表达生成内容，不是模型独立请求字段，保持；未发现需按模型禁用的独立数值参数 |
| 本地视频配音替换/混音 | VideoDubNode 本地编码 | 不调用模型，保留本地控制 |
| ComfyUI 模板生图 | 模板暴露参数 | 依任务明确排除，本次不调整 |

新增能力函数是纯模块，未引入 store。模板使用实际 render 的精确 `{{name}}` 语法，不把 `{{ name }}` 算作可消费字段。不清空或改写模板。详见 `video-audio.md`。

## 删改文案

- 删除尺寸设置下的整段「自动按首图原尺寸请求……实际结果受模型支持范围限制」。
- 香蕉/Gemini 的自动比例解释收进 InfoTip。
- 删除通用预设尺寸后的重复「自定义宽高或选预设」。
- 创意度长解释收进 InfoTip，常驻仅保留当前值与短标签。
- 删除种子后「留空随机，仅支持的模型生效」，输入占位保留「随机」。
- 反向提示词长后缀收进 InfoTip。
- 删除不支持控件下的逐项长解释，合并为只在有保存值时显示的一行灰字；溢出省略并可悬停查看全文。
- 视频家族的长说明收进 InfoTip；无比例选择器时删除无需操作的段落。
- 电商长图种子家族长解释收进 InfoTip。
- 音色悬停去掉协议/占位符实现术语，改为用户能填写的音色名称例子。
- 保留 GIF/透明背景互斥、GIF 账号权限/蒙版限制、SVG 参考图和单张限制、自定义尺寸边界、需要两路图等操作提示。

## 验证命令与结果

所有缓存与证据均在本任务 G 盘目录内；端口 1721、1724、1725、1726。`npx tsc --noEmit` 退出码 0；日志 `tsc.log`，原始退出码 `tsc-exit.txt`。`git diff --check` 退出码 0。

| 命令 | 退出码 | 结果/证据 |
| --- | --- | --- |
| node scripts/test-g26-gen-ui.mjs | 0 | 19/19；`g26-ui.log`、`g26/results.json`，38 张截图，0 模型调用、0 页面异常 |
| node scripts/test-image-param-support.mjs | 0 | 10/10 分组；真实适配器仅录制发送体，代表模型 JSON/FormData、原生 Gemini、Codex；`final-checks/test-image-param-support/` |
| node scripts/test-ux-b-video-audio.mjs | 0 | 14/14；6 种协议实际构造器、未知模板、APIMart、海螺、音色；`final-checks/test-ux-b-video-audio/` |
| node scripts/test-capability-meta.mjs | 0 | `final-checks/test-capability-meta/` |
| node scripts/test-generation-controls.mjs | 0 | 档位及 Codex 数量合同；`final-checks/test-generation-controls/` |
| node scripts/test-gpt-image-26.mjs | 0 | `final-checks/test-gpt-image-26/` |
| node scripts/test-gpt-image-26-runner.mjs | 0 | `checks/test-gpt-image-26-runner/log.txt` |
| node scripts/test-gpt-image-26-inputs.mjs | 0 | `checks/test-gpt-image-26-inputs/log.txt` |
| node scripts/test-gpt-image-26-assets.mjs | 0 | `checks/test-gpt-image-26-assets/log.txt` |
| node scripts/test-gpt-image-26-vision.mjs | 0 | `checks/test-gpt-image-26-vision/log.txt` |
| node scripts/test-gpt-image-26-vector-inputs.mjs | 0 | `checks/test-gpt-image-26-vector-inputs/log.txt` |
| node scripts/test-gpt-image-26-markup.mjs | 1 | 既有夹具缺失，见下节；未声称浏览器 Alpha/标注全通过 |
| node scripts/test-enhance-engines.mjs | 0 | `related-videoagent/enhance-engines/` |
| node scripts/test-enhance-hybrid-runtime.mjs | 0 | `related-videoagent/enhance-hybrid-runtime/` |
| node scripts/test-enhance-model.mjs | 0 | `related-videoagent/enhance-model/` |
| node scripts/test-enhance-visibility.mjs | 0 | 参数浮层样式隔离，10 项、6 张图；`related-videoagent/enhance-visibility/` |
| node --experimental-strip-types src/core/services/videoGenBodies.test.ts | 0 | 48 项原请求体/规格检查；`video-bodies-test.log` |
| node scripts/test-video-preset-duration.mjs | 0 | 4/4；`video-preset-duration/` |
| node scripts/test-video-preset-preflight.mjs | 0 | 5/5；`video-preset-preflight/` |
| node node_modules/vite/bin/vite.js build --config work/build-cache/ux-b/production/qa-vite.config.mjs --configLoader runner | 0 | 原配置及 manualChunks 保留，完整 hidden sourcemap；`production/build.log` |
| node scripts/test-p18-w4-bundle.mjs | 0 | 主包 1,892,936 字节（<2,000,000），实际文件/映射字节一致；`production/bundle-test.log`、`production/production-bundle.json` |
| node scripts/test-p18-w4-panels.mjs | 0 | 15/15；`production/panels-test.log`、`production/panels-final-evidence/` |

复跑清单按 `rg -l -g 'test-*.mjs' GenConfigPanel scripts` 确认：W4 bundle/panels 两项均运行。其他带 gp-scope 的相关浮层测试已运行，未跑整套回归。详细环境变量、初轮与最终源码身份见 `production/README.md`、`production/final-identity.json`。

## 失败与未执行范围

- **既有环境/夹具缺失**：`test-gpt-image-26-markup` 在读取 `work/build-cache/g26-fixtures/g26-transparent.png` 时 ENOENT，退出码 1；工作树未带历史真实透明 PNG，因此这项浏览器测试未执行完成。未伪造夹具、未删除或放宽断言。日志 `checks/test-gpt-image-26-markup/log.txt`。
- **本轮曾发现并解决**：旧 UI 种子仍存在与新增共享函数缺失的预期红灯见 `red.log`、`request-tests-red.log`、`video-audio-red.log`；修正后已绿。首次生产 sourcemap:true 的未映射 URL 注释导致报告器归属差 43 字节，QA 构建改为保留映射的 hidden sourcemap 后复验通过，未改产品代码/门槛；详见 production/README.md。
- **本轮最终新失败**：无。真实付费模型、原生桌面、GPU 与完整 Rust 构建不在本次验证范围，未执行。

## 截图

主证据目录 `g26/`，每组都有 light（云白）、dark（深空蓝）、black（深邃黑）与对应 `-narrow` 的 370px 宽截图：

- `ux-{theme}-gpt-ref.png` / `ux-{theme}-gpt-ref-narrow.png`：GPT 2.6 有参考图。
- `ux-{theme}-gpt-text.png` / `ux-{theme}-gpt-text-narrow.png`：GPT 2.6 无参考图。
- `ux-{theme}-flux.png` / `ux-{theme}-flux-narrow.png`：支持种子和反向提示词的 Flux，创意度/种子并排及窄窗回落。
- `ux-{theme}-video.png` / `ux-{theme}-video-narrow.png`：生视频 Google Veo，显示支持项与隐藏项底注。
- `params-{theme}-{static,gif,svg}.png`、`params-narrow-{static,gif,svg}.png`：输出变体、附加字段与短窗口滚动，原有操作限制保留。

`g26/results.json` 保存每轮几何与断言，单行底注省略时可通过 title 查看全文。生产参数面板另有 `production/panels-final-evidence/` 截图。

## 构建产物清理

项目要求收尾清理本轮自建编译与临时目录。自动审批拒绝了清理命令，仅返回 `blocked by policy`；命令整体未执行，未声称通过路径检查或删除。没有换命令、工具或权限模式重试。`production/dist`、`production/test-cache`、`production/final-test-cache`、`production/tmp` 及本轮浏览器/Vite 临时缓存仍在本任务目录中；README、日志、结果 JSON 和截图均保留。
