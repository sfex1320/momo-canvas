# P15-U5：SeedVR2 增强核心

当前 worker 本人完成；未委派、未提交、未推送。本次范围以用户附带的 P15 通用约定为准，工作区未找到单独的 p15-common.md 或 CLAUDE.md。

## 交付文件

| 文件 | 职责 |
| --- | --- |
| src/core/enhanceSeedvr.ts | 可用性检查、执行、进度、取消、预热与结果说明 |
| src/core/enhanceSeedvrWorkflow.ts | object_info 驱动的 API 工作流、模型选择、尺寸请求与临时模板 |
| src/core/enhanceSeedvrPixels.ts | 缩小统计、空白检测、无振铃缩放与 Alpha 合回 |
| src/core/services/comfy.ts | 仅将既有 awaitComfyTask 加 export，无行为改动 |
| scripts/test-enhance-seedvr.mjs | 伪造 ComfyUI HTTP / WebSocket、真实浏览器 PNG / Alpha 验收 |
| docs/qa/p15/u5/ | 本说明、命令结果、汇总与日志 |

未改放大节点、参数面板、设置结构或 Rust。参考文件 work/build-cache/seedvr2-ref/ 只读，未新增依赖、Python 环境或真实模型请求。

## 接入契约

- checkSeedvrAvailability({host?,signal?}?)：host 缺省读取现有 settings.comfy.host；返回 ok/reason/message、host、missingNodes、models、defaults、objectInfo。离线、节点缺失、模型空清单、object_info 读取失败分别返回中文原因。元数据复用原服务的 60 秒缓存；清单取服务声明，不扫描用户模型目录。
- buildSeedvrWorkflow(objectInfo, {width,height}, target, options?)：从 enhanceSeedvrWorkflow.ts 导入；返回 workflow、template、target、request、models、seed、bindings。target 可为目标长边像素数或调用方已计算好的精确 {width,height}。
- runSeedvrUpscale(imageSrc, target, {host?,ditModel?,vaeModel?,seed?}?, {signal?,onProgress?}?)：返回 SeedvrResult。imageSrc 沿用既有字符串素材地址约定；本地资产读取复用 P6a 字节层。onProgress 接收结构化对象，含 stage/message/percent/elapsedMs/suspectedWarmup，可估计阶段另有 estimated 和原始 detail。
- 成功返回 src/width/height、实际 seedvrSize、resized、alphaPreserved、models、seed、request、blank 统计、notices、durationMs、warmup 和 promptId。resized 为真时，notices 明确写出插件尺寸及最终目标尺寸。
- 失败区分 unavailable / invalid / blank / comfy / cancelled。blank 返回 {ok:false,reason:'blank',message,blank,...}；由下一轮调用方退回本地管线。本模块不自行补跑，不自动切模型；cancelled 不应触发放大回退。
- 调用方在结果展示中采用 notices 与 warmup，直接展示可用性失败的 message。本轮按任务要求未接 UI，未作三主题或窄窗截图。

## 工作流与尺寸

节点输入由 object_info 的 required/optional 声明构建：图片、DiT、VAE 连接按类型绑定，输出槽按 output 类型定位；语义参数用当前声明的输入名或唯一的显示名/说明匹配，不能确定时明确报错。支持旧枚举及 V3 COMBO。新增必填输入有默认值则采用，无来源/无默认值则停止，未知可选输入交给插件默认值，不发送未声明参数。

默认优先当前清单中的 3B Q4_K_M，其次其他 3B Q4，再其次第一项；显式指定不在清单的模型会停止。缓存开启时必须配套有效 offload_device，优先 cpu，避免参考插件在 cache_model=true / offload_device=none 时直接拒绝。VAE 声明分块开关时启用，分块尺寸保留插件自己的默认值。单图片 batch_size=1。种子缺省固定 42，作为显式 seed 参数交给原模板执行器，避免执行器对未暴露的 seed 随机化。

数字长边目标沿用原图比例，宽高按 Math.round 计算。例如 3000×2000 → 长边 3840，最终目标为 3840×2560，短边请求 2560、长边上限请求 3840。请求按插件 min/max/step 向上对齐；奇数目标或插件舍入造成的输出偏差，在结果中用无振铃缩放对齐。超出插件参数范围明确失败。精确宽高目标以调用方给定尺寸为最终结果。

RGB 尺寸对齐和原图 Alpha 放大均使用非负权重：放大用中心对齐双线性，缩小用面积平均，不用 Lanczos。大图按行分段让出事件循环以响应取消，不保存整张浮点中间图。带 Alpha 时仅上传本地去 Alpha 的不透明 RGB，模型结果先过空白门禁，随后使用原图 Alpha 放大合回；不使用模型生成的 Alpha。

## 空白检测常量及依据

定义在 SEEDVR_BLANK_THRESHOLDS，使用 8 位亮度尺度：

| 常量 | 值 | 依据 |
| --- | --- | --- |
| sampleLongEdge | 64 | 面积平均缩小后统计整体亮度，抑制高频细节，保持低统计开销 |
| stdDev | 3 | 使用任务给定的近纯色保守阈值，严格小于 3 才进入空白候选 |
| whiteMean | 250 | 使用任务给定的近白阈值，严格大于 250 |
| blackMean | 5 | 使用任务给定的近黑阈值，严格小于 5 |
| sourceMeanChange | 3 | 同一亮度尺度区分原本纯白/纯黑与被反转的白色透明图案，不因原图低方差而放过明显退化 |

亮度为 Rec.709 加权值 (2126R+7152G+722B)/10000；整数权重避免纯灰 5 被浮点运算变成 4.999…，不改变阈值。采样对可见 Alpha 加权，完全透明输入在上传前拒绝。原图亮度有内容，或原图与结果均值相差至少 3，而输出标准差 <3 且均值 >250 / <5（或完全透明）时拒绝。正常白底原图输出白底不误拦。彩色低方差结果不在此极端亮度门禁的拒绝范围内。

这些是根据用户给定白图故障设计并经合成测试验证的门禁，不是对真实图片集测出的准确率；未用失败样本特判，也未放宽断言。

## 进度、预热与取消

执行复用 runComfyTemplate 的上传、排队、WebSocket、history 收尾、图片下载和错误处理。阶段包含 checking/uploading/queued/loading/upscaling/decoding/aligning/done/cancelled；无 WebSocket 时以 history 完成结果为准，不编造精确模型阶段。

参考复制的 video_upscaler.py progress_callback：编码 0–20%、放大 20–45%、解码 45–95%。这些区间仅用于当前插件的阶段估计，estimated=true，保留原始 detail；插件升级改变权重时仍可执行，但估计可能变化。

疑似预热阈值为 SEEDVR_WARMUP_THRESHOLD_MS=120000。用户提供的 3B 稳态约 18 秒、首张约 15 分钟，因此选择明显高于稳态的 2 分钟用于提示。只对本模块尚无成功记录的 host/DiT/VAE 组合推断，记录最多 32 项，不持久化、不读取 ComfyUI 内部缓存。不含排队时间，也不含 history 已确认之后的媒体回传和本地处理时间。无执行起点时 executionMs=null、suspected=false。它是推断，不能证明真实首次或 torch 编译。

取消在请求准备/预检阶段只结束本任务等待；任务已进入提交阶段时调用既有 interruptComfy（全局 /interrupt 并尽力 /queue clear）。这继承原服务的全局中断语义。history 已确认产出后不再全局中断；取消仍阻止本地结果交付。模块不调用 /free，让模型缓存保留。

## 验收结果

本次所有编译、测试临时文件及浏览器 profile 均位于 G:/Project/momo-wt/p15-u5/work/build-cache/p15-u5；QA 端口 1620。测试直接运行本机伪造 HTTP / WebSocket 服务，没有启动 Vite。只有用户配置和日志持久化被隔离；生产 HTTP、上传、模板执行、WebSocket 进度、history、PNG 解码与像素代码实际运行。浏览器无未捕获错误，真实 ComfyUI 请求 0、外部网络请求 0。

| 命令 | 退出码 | 结果 / 实测耗时 |
| --- | --- | --- |
| node scripts/test-enhance-seedvr.mjs（实现前） | 1（预期） | 缺少核心模块的断言失败，见 test-red.log |
| node scripts/test-enhance-seedvr.mjs（最终） | 0 | 28/28，22.653 秒 |
| node scripts/test-comfy-upload.mjs | 0 | 原上传器字节保持、空文件拒绝，0.395 秒 |
| node scripts/test-comfy-execution.mjs | 0 | 原执行器 20 组回归，19.667 秒 |
| node node_modules/typescript/bin/tsc --noEmit | 0 | 独立类型检查通过；最终构建再次运行 tsc 通过 |
| npm run build -- --configLoader runner --outDir work/build-cache/p15-u5/dist | 0 | 56.516 秒；Vite 阶段 17.70 秒 |
| git diff --check -- src/core/services/comfy.ts | 0 | 原文件仅多一个 export |

构建有 npm 的 store-dir 配置告警及动态/静态导入混用提示，未修改无关配置。28 项清单与逐项耗时在 summary.json；实际命令、退出码和总耗时在 test-command.json、comfy-command.json、build-command.json。

补充边界的前后对比：

| 场景 | 修正前（已复现） | 最终 |
| --- | --- | --- |
| 白色透明图案被模型变黑 | 未拦截 | reason=blank |
| 纯灰亮度恰为 5 | 浮点误判为 <5 | 均值 5，不拦截 |
| 模拟媒体回传多耗时 900 秒 | 被计作疑似预热 | 总耗时仍记录，预热 executionMs 排除这 900 秒 |
| Alpha 4→8 水平采样 | 无旧实现 | [0,16,48,80,112,160,223,255]，透明/半透明保留 |
| 18×14 结果 / 17×13 目标 | 无旧实现 | 实际 PNG 17×13，resized=true，结果说明包含对齐 |

失败证据保留在 test-boundary-red.log、test-warmup-red.log；对应定向复验为 test-boundary-green.log，退出码 0。最终无未解决的定向测试失败。

未执行：真实 ComfyUI / GPU、真实模型白图复现、真实首张/稳态耗时及桌面界面验收；由外部协调方在沙箱外完成。未运行整套回归，未启动或重启 MOMO。


## 缓存清理状态

自动审批审查拒绝本轮构建缓存清理命令，返回 blocked by policy；命令未执行，未重试或绕过。work/build-cache/p15-u5 下的 dist、node-compile-cache、npm-cache 因此保留，释放空间 0 字节。详见 cleanup.json。浏览器临时 profile 已由先前获准的测试正常收尾清理。
