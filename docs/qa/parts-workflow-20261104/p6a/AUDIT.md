# P6a 像素读取审计

修复前的原始命中保存在 [audit-rg-all.txt](audit-rg-all.txt)、[拆件及导出链路原文](audit-rg-chain.txt)。完整逐处清单为 [audit-call-sites.md](audit-call-sites.md) / [JSON](audit-call-sites.json)：全 src 共 68 个加载位置，含 43 个 loadImg 调用（包含 3 个 map 回调）及 25 个 new Image。下列行号均指本轮修复前源码；嵌套回调中的 sink 和跨函数返回画布须结合调用关系阅读。

取证命令：

```powershell
rg -n 'loadImg|new Image\(|getImageData\(|toDataURL\(|toBlob\(' src
rg -n 'loadImg|new Image\(|loadImage\(|getImageData\(|toDataURL\(|toBlob\(' src/core/maskCanvas.ts src/core/quickElements.ts src/core/partsAssembly.ts src/core/partsText.ts src/core/partsVector.ts src/core/layering.ts src/core/poster src/core/services/assetFiles.ts
```

## 拆件和导出调用链

| 文件 | 加载位置 → 像素读取/编码位置 | 处理 |
|---|---|---|
| quickElements.ts | detectQuickElementsLocal 147 → getImageData 151 | 共享 loadImg 修复 |
| quickElements.ts | describeQuickElements 181 → 叠框图 toDataURL 195 | 共享入口；原参考图转换保留 |
| quickElements.ts | inspectResult 235 → getImageData 239 | 共享入口，加中文上下文及限长 |
| quickElements.ts | runQuickElements 295 → 裁片 toDataURL 298 → storeImage → inspectResult；clean → chromaKey → storeImage → inspectResult；redraw → 原始结果落库 → inspectResult | 请求和落库逻辑原样保留 |
| quickElements.ts | applyQuickElementMask 335 取尺寸 → storeImage → inspectResult | 用此公开入口直接复现结果落库后的污染 |
| quickElements.ts | downloadQuickElements 383 → toDataURL 385 | 共享 loadImg 修复 |
| partsAssembly.ts | pixels 56 → getImageData 61；preparePartsAssembly 读取总稿及逐件结果 | 共享 loadImg 修复 |
| partsAssembly.ts | partsPreviewLayers → composePositionedLayers → positionedLayer | 共享 loadImg 修复 |
| partsAssembly.ts | partsVectorSvg 173 → toDataURL 174 → buildPartsSvg；供 SVG/PDF 共用 | 共享 loadImg 修复 |
| partsAssembly.ts | exportParts 221/229/238 → toDataURL 222/230/239（位图件、原始结果、总稿 ZIP） | 共享 loadImg 修复 |
| partsVector.ts | 无 loadImg / new Image；buildPartsSvg 只接收前一步编码的本地 PNG/JPEG/WebP data URL，并校验格式 | 无需改动 |
| partsText.ts | canvasFrom 43 → recognize 的 getImageData 49、黑白衬底 toDataURL 54；recognizePartText 75 取色 | 共享 loadImg 修复 |
| partsText.ts | removePartText → canvasFrom 原图/修补图 → getImageData 97 → toDataURL 99；preparePartText → renderText → toDataURL 113 | 共享入口；去字、OCR、字体与采用逻辑不变 |
| layering.ts | completeBackgroundToDataUrl 35 → getImageData 40/54、toDataURL 104 | 共享 loadImg 修复 |
| layering.ts | canvasFrom 108、positionedLayer 125 → composePositionedLayers 的 toDataURL 140；layeredPsdBytes → ag-psd 内部 getImageData；exportPhotoshopTiff → toDataURL 190 | PSD/TIF/预览均经共享入口 |
| maskCanvas.ts | maskToOpenAiMask 30 → toDataURL 36；annotateMaskOnImage 41 → toDataURL 55；maskCoverage 60 → getImageData 63；cropByRect 71 → toDataURL 80 | 共享 loadImg 修复 |
| maskCanvas.ts | chromaKey 92 → getImageData 97、toDataURL 174；flattenToSolid 179 → toDataURL 184；buildOutpaintCanvas 194 → toDataURL 224 | 共享 loadImg 修复 |
| maskCanvas.ts | composeInpaint 299 → getImageData 303/305/307、toDataURL 309；composeOutpaint 313 → getImageData 320、toDataURL 328 | 共享 loadImg 修复 |
| poster/textLayout.ts | loadPosterImage 原为 new Image；partsText.partFontMatches → matchPosterFonts 的 signature/getImageData 52；inspectPosterLayer → getImageData 73；fontRenderer 向渲染器转交图片 | 改为共享 loadImg，补全拆件文字链路 |
| poster/export.ts | 默认 renderer.loadImage 原为 new Image → positioned 的 drawImage 92 → renderJob/getImageData 110/118 → PSD 内部编码 | 改为共享 loadImg，补全默认 PSD 渲染器 |
| poster 其余模块 | isolation、maskSplit、originalSplit、qwenRegion、modelRepair、originalPoster、pipeline、pdf、photoshopPackage 使用 renderer.loadImage 及其合成结果；像素和编码命中已完整留在 rg 原文 | 随 fontRenderer / 默认 renderer 统一修复，不改业务 |
| vectorRebuild/store.ts | probeVectorAsset 的 new Image 18 → 后续透明像素 getImageData 41 | 已 fetchBytes → Blob URL → Image，finally 回收，无需再改 |
| vectorRebuild/runner.ts | redrawPreview 的 new Image 81 → toBlob 91 | 已对内存 SVG 创建 Blob URL，并在 finally 回收，无需再改 |
| services/assetFiles.ts | makeImageThumb 的 new Image 134 → toDataURL 144 | storeFile / assetStore 调用前已创建 Blob URL；保持字节入口及落库原样 |

## 其他 loadImg 使用者

- artboard.renderArtboard：41 → toDataURL 45。
- elementSplit.layerGroupForExport：86 取背景尺寸、97 逐层解码，转交既有合成/导出链路。
- nodeEdit.splitGridCells：197 → toDataURL 204。
- markCanvas.composeMarkedImage：6 → toDataURL 14。
- semanticMask.composeSemanticMask：5/12 → getImageData 10/12、toDataURL 16。
- stitchCanvas.stitchVertical / stitchGrid / stackLayers：map(loadImg) 35/95/119 → toDataURL 80/109/147。
- PrecisionCutout.imagePixels：15 → getImageData 19；ProductionPanel.exportCut：26 → getImageData 29。

这些调用均随共享入口获得修复，无需逐文件迁移。仅 newQuickElements 49、原效果图解码核验 279、精修输入尺寸核验 335 等少量位置只取尺寸/核验图片；高频尺寸缓存由独立 imageInfo 和 imageSizeMeta 承担，不使用 loadImg。

## 全局 new Image 的其余命中

完整函数、行号、sink 见逐处清单。以下不属于本期拆件和导出直读漏洞：

- services/imageClipboard、assets/assetDragPreview、VectorReferenceRedrawStage：先读字节或已有 Blob，再用对象 URL 解码，已有回收。
- utils.shrinkForVision / convertImage：data URL 输入；imageUpload：参考图上传压缩路径，本期明确禁止改变模型请求逻辑。
- imageInfo、utils.imageSizeMeta、NodeEditMenu、sceneComposite.useScenePreview 以及 SceneEditor 的尺寸回调：只取尺寸，无像素编码。
- EditSurface 的标注/蒙版预览：将本地标注画布 data URL 画回，不直接读取资产像素。
- sceneComposite 的 renderIO/refinement/SceneEditor.applyToSurface 及 ecomContinuity：独立的场景/电商路径；未扩展本期行为或替换其已有 crossOrigin 策略。
- imageAlpha：生图诊断采样，失败回未知；本期按用户要求不改变 Alpha 业务逻辑。

## 选型与字节来源

采用 **A**。loadImg 绝大多数调用直接用于 canvas 或向后续像素链路提供 Image；统一改入口能覆盖预览、裁片、蒙版、PSD/TIF 及额外导出路径，避免遗漏。原生可编辑文字、图层顺序、位置、尺寸安全上限、Alpha 判定、模型请求及落库均未改变。

复用 `src/core/services/assetFiles.ts` 已导出的 **fetchBytes(src)**：Tauri 下 `localAssetPath` 还原 asset.localhost / asset: / file: / Windows 路径，交给 plugin-fs.readFile；HTTP(S) 交给现有 xfetch。字节层未作修改。loadImg 仅对非 data/blob 输入取字节并创建 Blob URL，成功或解码失败均在 finally 回收；调用方提供的 blob URL 不回收。延迟导入字节层，避免 data/blob 用户初始化网络与 store。

未设置 crossOrigin。错误使用中文短来源（主机或本地来源类别）、compactError 清洗及限长；inspectResult 增加“读取结果像素失败：”，保留后续英文诊断并限长。
