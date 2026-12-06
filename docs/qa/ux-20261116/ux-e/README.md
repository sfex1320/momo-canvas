# ux-e：只去细纹，保留底纹

工作区 G:/Project/momo-wt/ux-e。完成实现及相关验收，未提交、未推送、未启动用户应用、未调用外部编码或媒体服务。仅使用本次Codex及内置子代理。根CLAUDE.md不存在；src/scripts无附加AGENTS/CLAUDE；已读取根AGENTS、common brief、使用说明、up-s4及fix1。

## 实现与改动文件（14个）

| 文件 | 改动 |
| --- | --- |
| src/core/backgroundSmooth.ts（新增） | 固定原图RGB引导的联合双边，局部结构保护、Alpha加权、线性光、分条、有界内存 |
| src/core/backgroundFit.ts | 可选method/smoothScale、新smooth分支；复用逐块、羽化、失配保留；旧重建循环不变 |
| src/core/backgroundRepair.ts | 按实际稳健残差给方式建议，≤3 RGB级建议重建，否则建议去纹 |
| src/core/backgroundRepairWorker.ts | 去纹进度、预览半径缩放透传 |
| src/core/backgroundRepairRuntime.ts | 仅实际方式标签与摘要/详情计算，落地/入库语句原样 |
| src/modules/canvas/BackgroundRepairCard.tsx | 两种方式、说明、建议不代选、独立力度60/100、即时切换取消、手调颜色方向保留 |
| src/modules/canvas/backgroundRepair.css | 本卡片方式与滑块布局，全主题令牌 |
| scripts/test-background-smooth.mjs（新增） | 合成、前景/Alpha、逐块、单调、资源；quick分开指标且明示不验性能 |
| scripts/test-background-smooth-real.mjs（新增） | 五图真实Worker、整图与两局部、同坐标高频、云线、SHA |
| scripts/test-background-fit.mjs | 仅修正TEMP继承，业务断言不变 |
| scripts/test-background-repair-runtime.mjs | 实际标签/参数、建议、取消及归属测试 |
| scripts/test-background-repair-ui.mjs | 方式/预览往返/手调/快速切换、三主题、窄窗、两种方式所有权 |
| scripts/test-vector-background.mjs | 仅证据/TEMP环境覆盖，业务断言不变 |
| docs/使用说明/背景修复.md | 两种方式选择、力度、保护、参数与细笔触/抖动局限 |

默认仍重建。去纹默认力度60，对应两轮半径3/2px、颜色阈值14/10.5；紧支撑范围权重保留强色差轮廓，固定原图引导避免迭代聚集，小半径保留真实云笔触。保护像素不参与背景平均也不回贴；半透明按Alpha加权，Alpha原样，复用一级内Bayer抖动。预览缩放半径，原尺寸确认后重算。

没有修改NodeEditMenu.tsx、SmartCanvas.tsx、nodeEdit.ts、结果落地/收录语句、账户、依赖或全局配置。旧画布不迁移，新元数据可选，旧成品无method仍按原标签；矢量调整及Agent/MCP未改变。

## 验收

子进程TEMP/TMP/TMPDIR显式为work/build-cache/ux-e/tmp；最终npx的npm缓存同样在此。端口UI1780、矢量1781、真实图1791，复用已有依赖。初始fit基线脚本自带旧G盘临时路径，随后已修正继承本轮TEMP。

| 命令/检查 | 结果 | 退出码/证据 |
| --- | --- | --- |
| npx tsc --noEmit | 通过 | 0；tsc-final.log，仅现有npm store-dir提示 |
| node scripts/test-background-fit.mjs | 原13组指标及全部断言 | 0；fit-final.log、fit-final/metrics.json |
| 基线/最终PNG SHA256 | 6/6相同，含red-clean、poster-after、poster-selected三个修后结果 | 0；rebuild-byte-compat.json |
| node scripts/test-background-repair-runtime.mjs | 25/25，主代理独立执行 | 0；runtime-final.log |
| node scripts/test-background-repair-ui.mjs | 8/8真实Worker，主代理执行 | 0；ui-final.log、ui/evidence/result.json |
| node scripts/test-background-smooth.mjs | 6组指标及全部断言，含原尺寸/16M | 0；smooth-final.log、smooth/metrics.json；内置代理运行，主代理审查源码/日志/SHA |
| node scripts/test-background-smooth.mjs --quick | 主代理独立复验质量/保护；此命令未验性能 | 0；smooth-independent.log、smooth-quick/metrics.json |
| node scripts/test-background-smooth-real.mjs | 5图真实Worker，保护/Alpha均零变化 | 0；real/command.log、real/metrics.json |
| node scripts/test-vector-background.mjs | 拟合、合并、前景、安全门、恢复通过 | 0；vector-final.log、vector/result.json |
| node --check三个新增/扩展测试脚本；git diff --check | 通过 | 0 |

主代理检查实际diff、保护/Alpha及运行桥范围，目视三主题/390px操作区、真实01/06关键局部和04/08/05局部。只读审查发现切换丢手调模型，已修并以真实UI验证。未跑整套回归、完整生产或Rust构建、真人/GPU/ComfyUI/付费模型、Photoshop/Illustrator回开。

独立quick运行时沿早期通用PASS措辞，收尾脚本已明确quick不验性能且分目录，避免覆盖完整指标。smooth/metrics.json从同次smooth-final.log完整JSON恢复；未把quick耗时当作性能通过。

## 合成与资源结果

- 暗纹红底叠加1–3px斜纹、颗粒与8×8块：同背景高频3.22094→0.63306，下降80.35%；暗纹对比保留99.11%，真值RGB MAE0.8503。
- 非矩形A字形及子像素抗锯齿726像素0通道变化；主体逐字节不变。等亮异色台阶MAE0、窄金线对比保留100%。
- 云霞夹具MAE0.8401，最大相邻跳变14→7。Alpha、隐藏蓝不污染可见红、Alpha保护边缘、全透明空操作、零力度、力度两端单调、保留后收缩、修掉与失配原框均通过。
- 2400×1430自动保护纯核心（含拟合）2.930秒，≤6秒。
- 4000×4000整层（1600万像素）8.694秒；工作区解析上界416,984,000B（397.7MiB）；验收进程峰值RSS503,406,592B（480.1MiB）、ArrayBuffers301,422,752B。分配公式及不含调用方/解码编码的边界在完整metrics；RSS是整个Node验收进程，不代表浏览器全链峰值。

## 真实五图

输入只读G:/Project/momo智能画布/work/build-cache/yang-bg/raw/{06,04,01,08,05}.png，均2400×1430。自动保护、扩张2、羽化3、力度60。每图ID-smooth.png、原图｜只去细纹整图ID-whole.png、两处原尺寸ID-crop-1/2.png，共20张，均在real/。采样框、输入SHA在real/metrics.json。

高频为同一背景四邻域平均绝对拉普拉斯残差（RGB0–255）。同时保留2×2均值后指标以区分细纹与一级抖动，不用它替换原值。

| 图 | Worker秒 | 原始高频前→后 | 2×2后高频前→后 | 保护/Alpha变化 |
| --- | ---: | --- | --- | --- |
| 06 | 2.490 | .77487→.63396 | .94997→.40834 | 0/0 |
| 04 | 2.653 | .76153→.68264 | .88766→.46130 | 0/0 |
| 01 | 3.028 | .52863→.57969 | .58454→.26700 | 0/0 |
| 08 | 2.677 | .83184→.66078 | 1.01486→.44824 | 0/0 |
| 05 | 2.439 | .05780→.12262 | .05749→.05991 | 0/0 |

06祥云固定弧段20.85→20.36，保留97.66%；2×2高频下降57.02%。01光带方向与云霞保留，细笔触变柔；04大形自然。01/05单像素高频反增，05的2×2指标也微增，全部如实记录。原本很干净的05不需要处理。≥60%下降是合成门槛，不承诺每张真实图达此百分比。

## 界面与版本证据

三主题ui/evidence/background-smooth-{light,dark,black}.png；390×844窄窗background-smooth-narrow.png及background-smooth-narrow-actions.png。实际覆盖无原生select、无横向溢出、可滚动操作区、力度独立、手调123.4°/颜色往返、快速取消、建议不代选。

最终真实受测SHA与当前文件一致：
- backgroundFit.ts：2335F69B3CF2D5913E7CF854ED9380C3FF10F9877B698E8E4C1D18581A157379
- backgroundSmooth.ts：B18365E65BF35DB51387B8F8894A02AD805F6301B42C417D1AF1CD6AA79C35FD

失败历史：灰度/逐通道引导会抹祥云，更新引导/大半径会使01光带成面，均未接受。保留real-initial、real-guided、real-tukey-updated-guide、real-fixed-guide-large-radius；仅real为最终交付。首轮UI旧断言把滚动内容高当弹窗高，改为验真实弹窗及可见操作区后8/8通过。无剩余新测试失败，没有把跳过/限时计为通过。

局限：同宽同色的真实装饰与细纹不能可靠语义区分，低对比同色前景可能漏检，细笔触仍可能变柔；须看保护区。无手绘蒙版。Canvas半透明RGB可能舍入，纯核心保护逐字节不代表原压缩文件/浏览器隐藏RGB不变。原本干净的图可能仅增加一级内抖动，不必处理。

## 清理

仅清本轮ux-e内Vite/临时缓存和生成模块，保留日志/JSON/截图/真实对比。共享node_modules、主仓缓存、用户应用及真实源图不动。实际结果见cleanup.json。

清理实际结果：命令在创建进程前被自动执行策略拒绝（blocked by policy），未删除任何文件、释放0字节。没有换工具/命令绕过；本轮编译与临时缓存暂留，详见cleanup.json。
