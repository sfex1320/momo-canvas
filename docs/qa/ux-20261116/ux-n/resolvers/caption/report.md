# caption-ui 独立启动 504 排查（只读）

没有修改测试、产品或驱动；没有启动重复的修后测试。只读检查原测试、共用 Vite helper、现有日志及本机 Vite 7.3.6 的实际实现。

## 证据

- 原 scripts/qa/image-caption.html 的唯一 module 脚本为 /caption-ui-entry.tsx。
- 原 test-image-caption-ui.mjs:108 的 optimizeDeps.entries 仅指该 HTML；caption-ui-isolated.resolveId 把脚本解析成零字符开头的 caption-ui:entry.tsx，实际内容在插件 load 中临时生成。hmr:false。
- 本机 node_modules/vite/dist/node/chunks/config.js 的 esbuildScanPlugin 在 scan 阶段解析入口后调用 shouldExternalizeDep。该函数对非绝对 ID 或包含零字符的 ID 返回 true，扫描器因而不会读取虚拟入口中的真实 imports。仅配置 HTML entries 无法让该入口参与初始依赖扫描。
- Vite 的 getOptimizedDepId 给依赖 URL 附 browserHash。依赖优化后版本不匹配会抛 ERR_OUTDATED_OPTIMIZED_DEP，服务中间件明确回复 HTTP 504 / Outdated Optimize Dep。原独立日志 ux-n/caption-ui-after/run.log 的 @tauri-apps_api_core.js?v=7807cc4f 与 chunk-W3KT7IH4.js?v=cb430062 均精确命中该错误；这不是配字业务断言失败。
- scripts/qa/p13-integ-vite.mjs:11 在 MOMO_P13_INTEG 未设时直接采用测试自带配置；设为 1 时使用 noDiscovery:true 和既有完整 include，避免运行时漏扫重建。主协调端对照 ux-n/caption-ui-integ-env/run.log 已实际 15/15 通过，包括三主题/窄窗与像素断言。

## 最窄测试内修法

由主协调端实施：把现有 entry 字符串写到 join(cache,'caption-ui-entry.tsx')，optimizeDeps.entries 直接指定这个真实文件；页面仍请求 /caption-ui-entry.tsx，其 resolveId 指向同一真实文件。移除仅这个虚拟入口的 load 分支以及不再使用的 transformWithEsbuild 导入。node-edit/runner 两个受控虚拟边界保持原样。

这样扫描器与实际页面使用同一份入口，正常扫描入口的静态与可发现动态依赖，避免后续补发现使已发出的依赖 URL 过期。改动局限在本测试；无需修改共用 helper、调度驱动、产品加载逻辑，无需重试、加大等待时间、抑制 504 或放宽断言。修后应由主协调端在 MOMO_P13_INTEG 未设、全新 G 缓存下运行完整原测试验证。
