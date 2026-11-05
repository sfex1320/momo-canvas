# L1 多角度 / 多光源 / 遮挡验收

本轮直接在主仓修改；无委派、无提交/推送、无分支/worktree、无桌面启动/重启、无真实模型请求。浏览器沿用已有 `http://[::1]:1430`，未启动或停止该服务。TEMP/TMP/TMPDIR 显式设为 `G:/Project/momo智能画布/work/build-cache/tmp`；前端产物在项目 `dist`。未改 Rust，未执行 Cargo；已核对 `.cargo/config.toml` 的 target 和缓存均为 G 盘。

## 复现与根因

- 修前备份：`work/build-cache/angle-light/baseline/src/ui/SpherePad.tsx:98`，`naz = wrap(d.az + dx / width * 300 * speed)`，始终将向右移动换成方位角增加。
- 实际投影是 `x = R sin(az) cos(el)`、`y = −R sin(el)`。背面 `cos(az) < 0`，`∂x/∂az = R cos(az) cos(el) < 0`，于是同样的方位角增量使标记向左。角度增量也不等于屏幕位移，在侧面和顶部会失去直接操纵感。
- [reproduction.json](reproduction.json)：在真实浏览器组件中只替换回修前 onMove 公式，背面指针向右 20 px，标记实际向左约 38.8 px；[修前截图](before-back-drag.png)。这是修前公式重放，不冒充原生 GUI 复现。
- 修复位置：`src/core/cameraLight.ts:9` 统一正投影，`:17` 反投影，`:27` 处理侧面交界；`src/ui/SpherePad.tsx:102` 从按下时的投影和指针位移求角度，保留抓取偏移，取消/指针捕获沿用原逻辑。

## 改动清单

| 文件 | 行为 |
| --- | --- |
| `src/core/cameraLight.ts` | 正/反投影、轮廓连续跨半球；光源属性/遮挡与相机前景遮挡进入原提示词构造函数 |
| `src/ui/SpherePad.tsx` | 直接操纵；编号显示全部光源、可直接选中/拖动其他光源；关闭灯用弱化标记 |
| `src/core/types.ts` | 可选 `mainLight`、`auxiliaryLights`、光源属性/遮挡、前景遮挡类型；原字段与默认读取保留 |
| `src/modules/canvas/nodes/RelightNode.tsx` | 主光 + 最多 4 辅助光，开关/名称/亮度/水平/俯仰/颜色/属性/遮挡，新增/删除/排序，共用一个参数区 |
| `src/modules/canvas/nodes/MultiAngleNode.tsx` | 前景遮挡：无/轻微/明显，树叶/玻璃反光/栏杆/人群前景/自定义；角度滑杆连续同步 |
| `src/modules/canvas/canvas.css` | 编号、光源列表、折叠参数，使用现有令牌；不改 U1 滑杆样式 |
| `scripts/test-angle-light.mjs` | 几何、旧提示词兼容、多光源与两类遮挡、自定义光源单元断言 |
| `scripts/fixtures/angle-light-legacy.json` | 修前函数生成的 110 组固定 SHA-256 提示词指纹，测试不依赖本机备份 |
| `scripts/qa/angle-light.html` / `.tsx` / `.mjs` | 真实节点浏览器交互、截图、原 runner/HTTP 适配器隔离验收 |
| `scripts/qa/sphere-interaction.mjs` | 新增方位滑杆后，将旧亮度测试限定到首个滑杆；原业务断言不变 |

最多 4 个辅助光可覆盖主光、补光、轮廓光、背景光等五点布光，同时避免 330 px 节点内标记过密、提示词相互冲突。只限制 UI 新增数量，不截掉导入数据。

属性包含自然日光、窗光、烛光、台灯、霓虹、反光板反光、轮廓光、补光、自定义（可填写说明）。光路遮挡为无/局部/明显，可填树叶、百叶窗、人物等描述。颜色沿用原颜色控件；每次编辑作用于当前选中光源，主光的方位、亮度、颜色仍存原字段。

旧节点缺扩展字段、空辅助光、默认开灯/自然日光/无遮挡时提示词逐字不变。关闭辅助光不写入其照明描述；关闭主光明确要求不加主光。智能模式与新光源并用时，提示词要求遵守明确指定的光源约束。重置恢复默认并清除新设置。

## 验证范围与证据

- 单元：312 组前/背/侧/顶方向与投影跟手断言，4 组左右两侧从前到背/从背到前的连续性；110 组旧提示词指纹，每组同时验证默认扩展字段兼容；多灯、禁用灯、主光关闭、智能模式、两类遮挡与自定义属性。
- 浏览器：48 组相机/光源真实 SVG 拖动方向、无跳变、角度滑杆数值同步；两类控件经轮廓回拖连续进入另一半球；辅助灯新增/命名/属性/亮度/光路遮挡/开关/排序/删除/数量上限与直接拖动其他标记；相机轻微/明显遮挡和类型。
- 真实 `runCurrentNode → runner → generateImage → OpenAI 图生图 HTTP`，仅 HTTP 响应隔离；请求提示词与预览一致（仅归一化 multipart 协议的 LF→CRLF 换行），下游文本输出与同一构造函数一致，任务结束后运行登记清空。完整请求文本见 [browser-results.json](browser-results.json)。未修改 runner 或 runControl。
- 三主题 × 1024/1280/1440 共九张截图，均检查表单无溢出。截图 `light-*.png`、`dark-*.png`、`black-*.png`；原组件回归继续检查节点不误拖、画布不误平移、Shift 精调、取消/移出松手、预设及复制提示词。
- 对六个生产文件逐一比较进入任务时的备份与最终源码；`source-review.json` 保存 SHA-256。未回退前序 U1/R1/R1b，未改写其他已有改动。

## 命令与退出码

逐条最终退出码和原始日志保存在 [final-checks.json](final-checks.json) 与 [regressions.json](regressions.json)。其中重复的球面/资产回归以 final-checks 为最终版本。

| 命令 | 最终退出码 |
| --- | ---: |
| `npx tsc --noEmit` | 0 |
| `npm run build` | 0 |
| `node scripts/test-background-run.mjs` | 0 |
| `node scripts/qa/background-run.mjs` | 0 |
| `node scripts/test-hotkeys.mjs` | 0 |
| `node scripts/qa/canvas-hotkeys.mjs` | 0 |
| `node scripts/qa/ui-fixes.mjs` | 0 |
| `node scripts/test-comfy-input-map.mjs` | 0 |
| `node scripts/qa/sphere-interaction.mjs angle-light-final` | 0 |
| `node scripts/qa/asset-clipboard-review.mjs angle-light-final` | 0 |
| `node scripts/test-angle-light.mjs` | 0 |
| `node scripts/qa/angle-light.mjs` | 0 |

球面基线 `MOMO_QA_PORT=1430 node scripts/qa/sphere-interaction.mjs angle-light-baseline` 退出 0；原用例只检查角度改变，没有检查屏幕跟手方向，本轮补上几何与真实 SVG 断言。`git diff --check`（本轮涉及的已跟踪源文件）退出 0。

检索 `rg -l 'cameraLight|MultiAngle|Relight' scripts` 找到的既有入口是 `scripts/test-comfy-input-map.mjs`、`scripts/qa/sphere-interaction.tsx` 和 `scripts/qa/asset-clipboard-review.tsx`；后两者分别由同名 `.mjs` 运行器加载。三个既有运行器均执行；新增脚本也执行。

开发过程保留的失败：新增单元首跑退出 1（预期红灯，缺少反投影函数）；首轮 tsc 退出 1（项目目标库不支持 Array.at，已改索引）；新 QA 首轮错误解析到同名 `.mjs`（改显式 `.tsx`）；随后缺画布归属被生产守卫拒绝（补真实结构）；最后发现 multipart 标准换行规范化（比较时只归一化换行，未改业务断言）。后者日志保存在 `angle-light-browser-attempt2.log`。这些不算通过，最终结果以最终命令日志为准。构建保留已有大 chunk 提示，不把提示当功能验证。

已知既有失败清单中的导演台持久化、交付、提示词持久化及 Comfy 目录同步脚本未纳入本轮、不修。

## 未验证与边界

- **未验证**：原生 Tauri GUI、原生文件落盘/软件重开、真实付费模型的多灯与遮挡成图质量；隔离 HTTP 返回的是本地测试图。
- 3D 控件中央光晕只预演当前选中的光源，不是完整多光源物理渲染器；模型请求包含全部启用光源。
- 正交球面投影存在可达边界：指针拖出轮廓时标记停在轮廓；回拖可从另一半球进入。俯仰继续保留原相机 ±60°、灯光 ±85° 上限，到上限连续钳制，不宣称可拖过极点无限翻转。
