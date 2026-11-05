# 全部 Image / loadImg 调用点（修复前）

共 68 处，包含 map 回调。函数体无 sink 可能向调用方返回 Image/canvas；跨函数消费见 AUDIT.md。完整原文命中见 audit-rg-all.txt。

| 文件:行 | 所在函数/回调 | 加载入口 | 同函数体 sink:行 |
|---|---|---|---|
| src/core/artboard.ts:41 | renderArtboard | loadImg | toDataURL:45 |
| src/core/ecomContinuity.ts:22 | ecomEdge | new Image | toDataURL:28 |
| src/core/elementSplit.ts:86 | layerGroupForExport | loadImg | toDataURL:72 |
| src/core/elementSplit.ts:97 | layerGroupForExport | loadImg | toDataURL:72 |
| src/core/imageAlpha.ts:5 | imageAlpha | new Image | getImageData:24 |
| src/core/imageInfo.ts:48 | p | new Image | 转交调用方或只取尺寸/预览 |
| src/core/imageUpload.ts:7 | decode | new Image | 转交调用方或只取尺寸/预览 |
| src/core/layering.ts:35 | completeBackgroundToDataUrl | loadImg | getImageData:40, getImageData:54, toDataURL:104 |
| src/core/layering.ts:108 | canvasFrom | loadImg | 转交调用方或只取尺寸/预览 |
| src/core/layering.ts:125 | positionedLayer | loadImg | 转交调用方或只取尺寸/预览 |
| src/core/markCanvas.ts:6 | composeMarkedImage | loadImg | toDataURL:14 |
| src/core/markCanvas.ts:6 | composeMarkedImage | loadImg | toDataURL:14 |
| src/core/maskCanvas.ts:12 | loadImg | new Image | 转交调用方或只取尺寸/预览 |
| src/core/maskCanvas.ts:30 | maskToOpenAiMask | loadImg | toDataURL:36 |
| src/core/maskCanvas.ts:41 | annotateMaskOnImage | loadImg | toDataURL:55 |
| src/core/maskCanvas.ts:41 | annotateMaskOnImage | loadImg | toDataURL:55 |
| src/core/maskCanvas.ts:60 | maskCoverage | loadImg | getImageData:63 |
| src/core/maskCanvas.ts:71 | cropByRect | loadImg | toDataURL:80 |
| src/core/maskCanvas.ts:92 | chromaKey | loadImg | getImageData:97, toDataURL:174 |
| src/core/maskCanvas.ts:179 | flattenToSolid | loadImg | toDataURL:184 |
| src/core/maskCanvas.ts:194 | buildOutpaintCanvas | loadImg | toDataURL:224, toDataURL:224 |
| src/core/maskCanvas.ts:299 | composeInpaint | loadImg | getImageData:303, getImageData:305, getImageData:307, toDataURL:309 |
| src/core/maskCanvas.ts:299 | composeInpaint | loadImg | getImageData:303, getImageData:305, getImageData:307, toDataURL:309 |
| src/core/maskCanvas.ts:299 | composeInpaint | loadImg | getImageData:303, getImageData:305, getImageData:307, toDataURL:309 |
| src/core/maskCanvas.ts:313 | composeOutpaint | loadImg | getImageData:320, getImageData:320, toDataURL:328 |
| src/core/maskCanvas.ts:313 | composeOutpaint | loadImg | getImageData:320, getImageData:320, toDataURL:328 |
| src/core/nodeEdit.ts:197 | splitGridCells | loadImg | toDataURL:204 |
| src/core/partsAssembly.ts:56 | pixels | loadImg | getImageData:61 |
| src/core/partsAssembly.ts:173 | partsVectorSvg | loadImg | toDataURL:174 |
| src/core/partsAssembly.ts:221 | exportParts | loadImg | toDataURL:222, toDataURL:230, toDataURL:239 |
| src/core/partsAssembly.ts:229 | exportParts | loadImg | toDataURL:222, toDataURL:230, toDataURL:239 |
| src/core/partsAssembly.ts:238 | exportParts | loadImg | toDataURL:222, toDataURL:230, toDataURL:239 |
| src/core/partsText.ts:43 | canvasFrom | loadImg | 转交调用方或只取尺寸/预览 |
| src/core/poster/export.ts:18 | browserRenderer | new Image | 转交调用方或只取尺寸/预览 |
| src/core/poster/textLayout.ts:7 | loadPosterImage | new Image | 转交调用方或只取尺寸/预览 |
| src/core/quickElements.ts:49 | newQuickElements | loadImg | 转交调用方或只取尺寸/预览 |
| src/core/quickElements.ts:147 | detectQuickElementsLocal | loadImg | getImageData:151 |
| src/core/quickElements.ts:181 | describeQuickElements | loadImg | toDataURL:195 |
| src/core/quickElements.ts:235 | inspectResult | loadImg | getImageData:239 |
| src/core/quickElements.ts:279 | runQuickElements | loadImg | toDataURL:298 |
| src/core/quickElements.ts:295 | runQuickElements | loadImg | toDataURL:298 |
| src/core/quickElements.ts:335 | applyQuickElementMask | loadImg | 转交调用方或只取尺寸/预览 |
| src/core/quickElements.ts:383 | downloadQuickElements | loadImg | toDataURL:385 |
| src/core/sceneComposite/refinement.ts:9 | sceneRegionCrop | new Image | toDataURL:18 |
| src/core/sceneComposite/renderIO.ts:14 | decode | new Image | 转交调用方或只取尺寸/预览 |
| src/core/semanticMask.ts:5 | composeSemanticMask | loadImg | getImageData:10, getImageData:12, toDataURL:16 |
| src/core/semanticMask.ts:12 | composeSemanticMask | loadImg | getImageData:10, getImageData:12, toDataURL:16 |
| src/core/services/assetFiles.ts:134 | makeImageThumb | new Image | toDataURL:144 |
| src/core/services/imageClipboard.ts:34 | imageToPngBlob | new Image | toBlob:49 |
| src/core/stitchCanvas.ts:35 | stitchVertical | loadImg（回调） | toDataURL:80, toDataURL:80 |
| src/core/stitchCanvas.ts:95 | stitchGrid | loadImg（回调） | toDataURL:109 |
| src/core/stitchCanvas.ts:119 | stackLayers | loadImg（回调） | toDataURL:147 |
| src/core/utils.ts:77 | shrinkForVision | new Image | toDataURL:92 |
| src/core/utils.ts:102 | convertImage | new Image | toDataURL:113 |
| src/core/utils.ts:163 | imageSizeMeta | new Image | 转交调用方或只取尺寸/预览 |
| src/core/vectorRebuild/runner.ts:81 | redrawPreview | new Image | toBlob:91 |
| src/core/vectorRebuild/store.ts:18 | [hash, image] | new Image | 转交调用方或只取尺寸/预览 |
| src/modules/assets/assetDragPreview.ts:104 | task | new Image | toDataURL:120 |
| src/modules/canvas/EditSurface.tsx:177 | MarkOverlay | new Image | 转交调用方或只取尺寸/预览 |
| src/modules/canvas/EditSurface.tsx:611 | MaskOverlay | new Image | 转交调用方或只取尺寸/预览 |
| src/modules/canvas/NodeEditMenu.tsx:39 | NodeEditMenu | new Image | 转交调用方或只取尺寸/预览 |
| src/modules/canvas/PrecisionCutout.tsx:15 | imagePixels | loadImg | getImageData:19 |
| src/modules/canvas/ProductionPanel.tsx:26 | exportCut | loadImg | getImageData:29 |
| src/modules/canvas/sceneComposite/SceneEditor.tsx:84 | SceneEditor | new Image | 转交调用方或只取尺寸/预览 |
| src/modules/canvas/sceneComposite/SceneEditor.tsx:109 | ratio | new Image | 转交调用方或只取尺寸/预览 |
| src/modules/canvas/sceneComposite/SceneEditor.tsx:132 | applyToSurface | new Image | 转交调用方或只取尺寸/预览 |
| src/modules/canvas/sceneComposite/useScenePreview.ts:33 | useScenePreview | new Image | 转交调用方或只取尺寸/预览 |
| src/modules/canvas/VectorReferenceRedrawStage.tsx:41 | VectorReferenceRedrawStage | new Image | 转交调用方或只取尺寸/预览 |
