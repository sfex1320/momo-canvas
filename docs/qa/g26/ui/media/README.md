# GIF / SVG 结果界面

修改范围：`src/ui/Thumb.tsx`、`src/ui/ZoomPanImage.tsx`、`src/modules/assets/AssetLibrary.tsx`；新增 `src/ui/imageMedia.tsx`、`src/ui/imageMedia.css`、`scripts/test-g26-media-ui.mjs`、`scripts/qa/g26-media.{html,tsx}`。图片节点、生成主图与结果条继续复用 Thumb，无需修改这些节点文件。

- GIF（包括小体积、单帧 GIF）默认转为静态 WebP 首帧，缓存和并发去重沿用原实现；只把悬停实例的 img 切到原 GIF，移开恢复。帧数按 GIF 块结构读实际内容，不借用当前生成参数，不把压缩数据或注释内的分隔字节当帧。
- 格式识别只看 dataURL MIME 或资产 MIME；资产 URL 的灯箱也按资产记录识别。SVG 由 img 展示，角标和悬停详情可见，无内联 SVG 内容。
- 资产卡复用已存缩略图；GIF/SVG 另存为名称按 MIME 补正确扩展名。打开文件位置仍调用 `revealItemInDir(item.path)`，不指向缩略图。

| 验证命令 | 退出码 | 结果 |
| --- | --- | --- |
| `node scripts/test-g26-media-ui.mjs` | 0 | 9/9；零外部请求、零页面异常 |
| `node scripts/test-thumb-main-eager.mjs src/ui/Thumb.tsx docs/qa/g26/ui/media/thumb-eager` | 0 | 6/6；离屏 eager、缓存与迟到结果保护 |
| `node scripts/test-thumb-main-intrinsic.mjs src/ui/Thumb.tsx docs/qa/g26/ui/media/thumb-intrinsic` | 0 | 8/8；原图尺寸与布局保持 |

运行媒体测试使用 `MOMO_QA_PORT=2822`、`MOMO_QA_CACHE=work/build-cache/g26-ui/media`、`MOMO_QA_EVIDENCE=docs/qa/g26/ui/media`，TEMP/TMP/TMPDIR 均在本工作区 G 盘。脚本校验合法端口，不写死端口段；Vite 忽略 work/docs/src-tauri。最终 stdout 为 `test.log`、`thumb-eager.log`、`thumb-intrinsic.log`，业务结果为 `results.json` 和两个 thumb 子目录的 `result.json`。

初次红灯记录在 `red/results.json`（exit 1）：静态首帧、悬停播放与灯箱标识尚未实现而失败。初版资产夹具另缺 boardId，修正为本测试画布后执行相同断言，未降低验收标准。

独立审查补测：同一无后缀 GIF URL 登记两条资产时，旧实现把 MIME 与「唯一尺寸记录」绑定，缩略图误用原 GIF。`duplicate-red/results.json` 记录新增用例先失败（其余 8 项通过，exit 1）；最小修复仅让 MIME 采用匹配资产的格式，尺寸仍保留「唯一记录或实际解码」规则。复测 9/9、两项原有 Thumb 测试全部通过；新用例同时核对静帧、实际两帧、悬停/移开和 160×100 实际尺寸，不采信两条冲突的登记尺寸。

两个已有 Thumb 测试只在 assetFiles 替身里增补只读 `fetchBytes` 导出：新增 GIF 首帧与帧数读取依赖既有像素安全加载入口；业务断言未变。样式由 ZoomPanImage 导入，避免纯 Thumb 的无输出路径 esbuild 验收因 CSS 导入而中断。

截图：`nodes-{light,dark,black}-{1280,820}.png`、`assets-{light,dark,black}-{1280,820}.png`，共 12 张；已查看云白宽屏节点、深邃黑窄屏节点与资产卡。窄屏在正常画布缩放下完整展示两种媒体，未发生节点重叠。

待主仓核心集成：节点与 App 灯箱原样向 `saveImageAs` 传原 src，但基线 `src/core/services/imageSaver.ts` 的 `saveImageAs/autoSaveImage` 仍强制 cfg.format（png/jpg/webp）及栅格化。遵守 UI 文件范围未修改该核心文件；需 g26-core 接入 MIME 保留 GIF/SVG 后补验证这两处原生另存为及自动保存。浏览器资产库另存为已实际验证扩展名。无真实模型、原生桌面或用户 AppData 操作。
