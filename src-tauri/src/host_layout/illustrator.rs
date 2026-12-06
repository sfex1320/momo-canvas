//! Illustrator 无损分层排版脚本生成器（ExtendScript .jsx + VBScript COM 启动器）。
//!
//! 特性：
//! - 将毫米精确换算为 PostScript 点（`mm * 72.0 / 25.4`），建立精确 Trim 画板；
//! - 建立锁定的出血与安全参考线图层（`guides = true`）；
//! - 原生几何写入 `pathItems`（矩形/圆角矩形/椭圆/直线）；
//! - SVG 矢量导入为可编辑 `groupItems` / `pageItems` 曲线组；
//! - 300DPI 位图通过 `placedItems` 置入并调用 `embed()` 无损嵌入；
//! - 文字创建原生可编辑 `textFrames`；
//! - 保存 PDF 兼容 `.ai` 并通过 `ExportType.PNG24`（`artBoardClipping = true`）导出 Trim 范围 `.preview.png`。

use super::photoshop::escape_js_string;
use super::validate_safe_abs_file_path;

const ILLUSTRATOR_JSX_TEMPLATE: &str = r####"#target illustrator
(function () {
  var MANIFEST_PATH = "__MOMO_MANIFEST_PATH__";
  var prevInteraction = app.userInteractionLevel;
  var prevCoordinates = app.coordinateSystem;
  var doc = null;
  var savedOk = false;

  function mmToPt(mm) {
    return ((mm || 0) * 72.0) / 25.4;
  }

  function parseHexRgb(hex, fr, fg, fb) {
    if (!hex || typeof hex !== "string") {
      return [fr, fg, fb];
    }
    var clean = hex.replace(/^#/, "");
    if (clean.length === 3) {
      clean = clean.charAt(0) + clean.charAt(0) + clean.charAt(1) + clean.charAt(1) + clean.charAt(2) + clean.charAt(2);
    }
    if (clean.length < 6) {
      return [fr, fg, fb];
    }
    var r = parseInt(clean.substring(0, 2), 16);
    var g = parseInt(clean.substring(2, 4), 16);
    var b = parseInt(clean.substring(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) {
      return [fr, fg, fb];
    }
    return [r, g, b];
  }

  function makeRgbColor(hex, fr, fg, fb) {
    var rgb = parseHexRgb(hex, fr, fg, fb);
    var c = new RGBColor();
    c.red = rgb[0];
    c.green = rgb[1];
    c.blue = rgb[2];
    return c;
  }

  function addGuideRect(guidesLayer, topPt, leftPt, wPt, hPt) {
    var rect = guidesLayer.pathItems.rectangle(topPt, leftPt, wPt, hPt);
    rect.filled = false;
    rect.stroked = true;
    rect.guides = true;
    return rect;
  }

  function addParametricVector(layer, el, topPt, leftPt, wPt, hPt) {
    var shapeKind = (el.shape || "rect").toLowerCase();
    var item = null;
    if (shapeKind === "ellipse" || shapeKind === "circle") {
      item = layer.pathItems.ellipse(topPt, leftPt, wPt, hPt);
    } else if (shapeKind === "line") {
      item = layer.pathItems.add();
      var midY = topPt - hPt * 0.5;
      item.setEntirePath([[leftPt, midY], [leftPt + wPt, midY]]);
    } else if (shapeKind === "capsule" || (el.cornerRadiusMm && el.cornerRadiusMm > 0)) {
      var rPt = (shapeKind === "capsule")
        ? Math.min(wPt, hPt) * 0.5
        : Math.min(Math.min(wPt, hPt) * 0.5, Math.max(0, mmToPt(el.cornerRadiusMm)));
      item = layer.pathItems.roundedRectangle(topPt, leftPt, wPt, hPt, rPt, rPt);
    } else {
      item = layer.pathItems.rectangle(topPt, leftPt, wPt, hPt);
    }

    item.name = el.name || el.id || "Path";
    var fillHex = el.fillHex;
    if ((!fillHex || fillHex === "none") && el.gradientStops && el.gradientStops.length > 0) {
      fillHex = el.gradientStops[0].colorHex;
    }
    if (fillHex && fillHex.toLowerCase() !== "none" && shapeKind !== "line") {
      item.filled = true;
      item.fillColor = makeRgbColor(fillHex, 240, 240, 240);
    } else {
      item.filled = false;
    }

    if (el.strokeHex && el.strokeWidthMm && el.strokeWidthMm > 0) {
      item.stroked = true;
      item.strokeColor = makeRgbColor(el.strokeHex, 40, 40, 40);
      item.strokeWidth = mmToPt(el.strokeWidthMm);
    } else if (shapeKind !== "line") {
      item.stroked = false;
    }

    item.opacity = Math.max(0, Math.min(100, (el.opacity !== undefined ? el.opacity : 1.0) * 100.0));
    if (el.rotationDeg && Math.abs(el.rotationDeg) > 0.01) {
      item.rotate(-el.rotationDeg);
    }
  }

  function importSvgGroup(targetDoc, layer, el, topPt, leftPt, wPt, hPt) {
    var svgFile = new File(el.assetPath);
    if (!svgFile.exists) {
      throw new Error("SVG 矢量素材不存在: " + el.assetPath);
    }
    var alreadyOpen = [];
    for (var n = 0; n < app.documents.length; n++) {
      alreadyOpen.push(app.documents[n]);
    }
    var svgDoc = app.open(svgFile);
    var ownsSvgDoc = true;
    for (var n = 0; n < alreadyOpen.length; n++) {
      if (svgDoc === alreadyOpen[n]) {
        ownsSvgDoc = false;
        break;
      }
    }
    try {
      app.activeDocument = targetDoc;
      var group = layer.groupItems.add();
      for (var k = svgDoc.pageItems.length - 1; k >= 0; k--) {
        if (svgDoc.pageItems[k].parent === svgDoc || svgDoc.pageItems[k].parent.typename === "Layer") {
          svgDoc.pageItems[k].duplicate(group, ElementPlacement.PLACEATBEGINNING);
        }
      }
    } finally {
      if (ownsSvgDoc) {
        svgDoc.close(SaveOptions.DONOTSAVECHANGES);
      }
      app.activeDocument = targetDoc;
    }
    if (group.pageItems.length === 0) {
      throw new Error("SVG 中没有可编辑的路径对象: " + el.name);
    }

    group.name = el.name || el.id || "SvgVectorGroup";
    var gb = group.geometricBounds;
    var curW = Math.max(0.1, gb[2] - gb[0]);
    var curH = Math.max(0.1, gb[1] - gb[3]);
    group.resize((wPt / curW) * 100.0, (hPt / curH) * 100.0);
    var gb2 = group.geometricBounds;
    group.translate(leftPt - gb2[0], topPt - gb2[1]);
    group.opacity = Math.max(0, Math.min(100, (el.opacity !== undefined ? el.opacity : 1.0) * 100.0));
    if (el.rotationDeg && Math.abs(el.rotationDeg) > 0.01) {
      group.rotate(-el.rotationDeg);
    }
  }

  function placeAndEmbedBitmap(layer, el, topPt, leftPt, wPt, hPt) {
    var bmpFile = new File(el.assetPath);
    if (!bmpFile.exists) {
      throw new Error("高清位图素材不存在: " + el.assetPath);
    }
    var placed = layer.placedItems.add();
    placed.file = bmpFile;
    placed.name = el.name || el.id || "EmbeddedBitmap";
    placed.width = wPt;
    placed.height = hPt;
    placed.position = [leftPt, topPt];
    if (el.rotationDeg && Math.abs(el.rotationDeg) > 0.01) {
      placed.rotate(-el.rotationDeg);
    }
    placed.opacity = Math.max(0, Math.min(100, (el.opacity !== undefined ? el.opacity : 1.0) * 100.0));
    placed.embed();
  }

  function addEditableTextFrame(layer, el, topPt, leftPt, wPt, hPt, warnings) {
    var rawText = (el.text !== undefined && el.text !== null) ? String(el.text) : "";
    var normalized = rawText.replace(/\r\n/g, "\r").replace(/\n/g, "\r");
    var tf = null;
    if (normalized.indexOf("\r") >= 0) {
      var box = layer.pathItems.rectangle(topPt, leftPt, wPt, hPt);
      tf = layer.textFrames.areaText(box);
    } else {
      tf = layer.textFrames.add();
      tf.position = [leftPt, topPt];
    }
    tf.name = el.name || el.id || "Text";
    tf.contents = normalized;

    var ptSize = (el.fontSizePt && el.fontSizePt > 0) ? el.fontSizePt : 18.0;
    var ca = tf.textRange.characterAttributes;
    ca.size = ptSize;
    ca.fillColor = makeRgbColor(el.colorHex || el.fillHex, 20, 20, 20);
    if (el.lineHeightRatio && el.lineHeightRatio > 0) {
      ca.autoLeading = false;
      ca.leading = ptSize * el.lineHeightRatio;
    }
    if (el.letterSpacingEm !== undefined && el.letterSpacingEm !== null) {
      ca.tracking = Math.round(el.letterSpacingEm * 1000.0);
    }

    var preferredFont = el.fontPostScriptName || el.fontFamily;
    if (preferredFont) {
      try {
        ca.textFont = app.textFonts.getByName(preferredFont);
      } catch (_fontErr) {
        warnings.push("Illustrator 未找到字体 PostScript 名称 " + preferredFont + "，已保留默认可编辑字体");
      }
    }

    var align = (el.align || "left").toLowerCase();
    var just = Justification.LEFT;
    if (align === "center") {
      just = Justification.CENTER;
    } else if (align === "right") {
      just = Justification.RIGHT;
    }
    for (var p = 0; p < tf.paragraphs.length; p++) {
      tf.paragraphs[p].paragraphAttributes.justification = just;
    }

    if (normalized.indexOf("\r") < 0) {
      var gb = tf.geometricBounds;
      var curW = gb[2] - gb[0];
      var targetX = leftPt;
      if (align === "center") {
        targetX = leftPt + (wPt - curW) * 0.5;
      } else if (align === "right") {
        targetX = leftPt + wPt - curW;
      }
      tf.translate(targetX - gb[0], topPt - gb[1]);
    }

    tf.opacity = Math.max(0, Math.min(100, (el.opacity !== undefined ? el.opacity : 1.0) * 100.0));
    if (el.rotationDeg && Math.abs(el.rotationDeg) > 0.01) {
      tf.rotate(-el.rotationDeg);
    }
  }

  try {
    app.userInteractionLevel = UserInteractionLevel.DONTDISPLAYALERTS;
    app.coordinateSystem = CoordinateSystem.DOCUMENTCOORDINATESYSTEM;
    var mf = new File(MANIFEST_PATH);
    if (!mf.exists) {
      throw new Error("排版清单不存在: " + MANIFEST_PATH);
    }
    mf.encoding = "UTF-8";
    if (!mf.open("r")) {
      throw new Error("无法打开排版清单: " + MANIFEST_PATH);
    }
    var rawJson = mf.read();
    mf.close();
    var job = (typeof JSON !== "undefined" && JSON.parse) ? JSON.parse(rawJson) : eval("(" + rawJson + ")");
    var warnings = [];

    var dpi = job.page.dpi || 300;
    var trimWidthPt = Math.max(1.0, mmToPt(job.page.trimWidthMm));
    var trimHeightPt = Math.max(1.0, mmToPt(job.page.trimHeightMm));
    var bleedPt = Math.max(0.0, mmToPt(job.page.bleedMm || 0));
    var safePt = Math.max(0.0, mmToPt(job.page.safeMm || 0));

    var preset = new DocumentPreset();
    preset.title = job.title || "MOMO_1to1_Layout";
    preset.width = trimWidthPt;
    preset.height = trimHeightPt;
    preset.units = RulerUnits.Millimeters;
    preset.colorMode = (String(job.page.colorMode || "RGB").toUpperCase() === "CMYK")
      ? DocumentColorSpace.CMYK
      : DocumentColorSpace.RGB;
    preset.rasterResolution = DocumentRasterResolution.HighResolution;
    if (bleedPt > 0) {
      preset.documentBleedOffset = [bleedPt, bleedPt, bleedPt, bleedPt];
      preset.documentBleedLink = true;
    }

    var startupPresets = app.startupPresetsList;
    doc = app.documents.addDocument(startupPresets[0], preset, false);
    doc.artboards[0].artboardRect = [0, trimHeightPt, trimWidthPt, 0];
    var elements = job.elements || [];
    var layer = null;
    var lastLayerName = "";

    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      var leftPt = mmToPt(el.xMm || 0);
      var topPt = trimHeightPt - mmToPt(el.yMm || 0);
      var wPt = Math.max(0.1, mmToPt(el.widthMm || 0.1));
      var hPt = Math.max(0.1, mmToPt(el.heightMm || 0.1));
      var role = String(el.role || "").toLowerCase();
      var layerName = "矢量曲线层";
      if (role === "background") {
        layerName = "背景层";
      } else if (el.kind === "smart-bitmap") {
        layerName = "高清位图层";
      } else if (el.kind === "editable-text") {
        layerName = "可编辑文字层";
      }
      if (layerName !== lastLayerName) {
        layer = (i === 0) ? doc.layers[0] : doc.layers.add();
        layer.name = layerName;
        lastLayerName = layerName;
      }

      if (el.kind === "parametric-vector") {
        addParametricVector(layer, el, topPt, leftPt, wPt, hPt);
      } else if (el.kind === "svg-vector") {
        importSvgGroup(doc, layer, el, topPt, leftPt, wPt, hPt);
      } else if (el.kind === "smart-bitmap") {
        placeAndEmbedBitmap(layer, el, topPt, leftPt, wPt, hPt);
      } else if (el.kind === "editable-text") {
        addEditableTextFrame(layer, el, topPt, leftPt, wPt, hPt, warnings);
      }
    }

    var guidesLayer = doc.layers.add();
    guidesLayer.name = "出血与安全参考线";
    if (bleedPt > 0) {
      addGuideRect(guidesLayer, trimHeightPt + bleedPt, -bleedPt, trimWidthPt + 2 * bleedPt, trimHeightPt + 2 * bleedPt);
    }
    addGuideRect(guidesLayer, trimHeightPt, 0, trimWidthPt, trimHeightPt);
    if (safePt > 0) {
      addGuideRect(guidesLayer, trimHeightPt - safePt, safePt, trimWidthPt - 2 * safePt, trimHeightPt - 2 * safePt);
    }
    guidesLayer.printable = false;
    guidesLayer.locked = true;

    var aiOpt = new IllustratorSaveOptions();
    aiOpt.pdfCompatible = true;
    aiOpt.embedLinkedFiles = true;
    aiOpt.compressed = true;
    doc.saveAs(new File(job.outputDocumentPath), aiOpt);
    savedOk = true;

    if (job.previewPngPath) {
      try {
        guidesLayer.locked = false;
        guidesLayer.visible = false;
        var pngOpt = new ExportOptionsPNG24();
        pngOpt.artBoardClipping = true;
        pngOpt.antiAliasing = true;
        pngOpt.transparency = true;
        var scalePct = (dpi / 72.0) * 100.0;
        pngOpt.horizontalScale = scalePct;
        pngOpt.verticalScale = scalePct;
        doc.exportFile(new File(job.previewPngPath.replace(/\.png$/i, "")), ExportType.PNG24, pngOpt);
      } catch (previewErr) {
        warnings.push("Illustrator 预览导出失败: " + previewErr.message);
      } finally {
        guidesLayer.visible = true;
        guidesLayer.locked = true;
      }
    }

    if (job.warningsPath && warnings.length > 0) {
      var wf = new File(job.warningsPath);
      wf.encoding = "UTF-8";
      if (wf.open("w")) {
        wf.write(warnings.join("\n"));
        wf.close();
      }
    }

    if (!job.keepOpenInHost && doc !== null) {
      doc.close(SaveOptions.DONOTSAVECHANGES);
      doc = null;
    }
  } finally {
    if (!savedOk && doc !== null) {
      try { doc.close(SaveOptions.DONOTSAVECHANGES); } catch (_e1) {}
    }
    try { app.userInteractionLevel = prevInteraction; } catch (_e2) {}
    try { app.coordinateSystem = prevCoordinates; } catch (_e3) {}
  }
})();
"####;

const ILLUSTRATOR_RUNNER_VBS_TEMPLATE: &str = r####"Option Explicit
Const aiDontDisplayWarnings = -1
Dim app, previousInteraction, hasInteraction, jsxPath
jsxPath = "__MOMO_JSX_PATH__"
Set app = Nothing
hasInteraction = False
On Error Resume Next
Err.Clear
Set app = CreateObject("Illustrator.Application")
If Err.Number <> 0 Then FinishRun "CreateApplication", 3, Err.Number, Err.Description
Err.Clear
previousInteraction = app.UserInteractionLevel
If Err.Number = 0 Then
  hasInteraction = True
  app.UserInteractionLevel = aiDontDisplayWarnings
  Err.Clear
End If
app.DoJavaScriptFile jsxPath
If Err.Number <> 0 Then FinishRun "DoJavaScriptFile", 4, Err.Number, Err.Description
FinishRun "", 0, 0, ""

Sub FinishRun(ByVal stage, ByVal code, ByVal number, ByVal description)
  On Error Resume Next
  If code <> 0 Then ReportError stage, number, description
  If hasInteraction And Not (app Is Nothing) Then
    Err.Clear
    app.UserInteractionLevel = previousInteraction
  End If
  WScript.Quit code
End Sub

Sub ReportError(ByVal stage, ByVal number, ByVal description)
  Dim text, encoded, i, value, character
  text = Left(CStr(description), 768)
  encoded = ""
  For i = 1 To Len(text)
    character = Mid(text, i, 1)
    value = AscW(character) And 65535
    If value < 32 Or value > 126 Or value = 34 Or value = 92 Then
      encoded = encoded & "\u" & Right("0000" & Hex(value), 4)
    Else
      encoded = encoded & character
    End If
  Next
  WScript.StdErr.WriteLine stage & " Err.Number=" & CStr(number) & " Description=""" & encoded & """"
End Sub
"####;

/// 生成供 Illustrator `DoJavaScriptFile` 执行的无损排版 ExtendScript（`.jsx`）。
pub fn build_jsx_script(manifest_json_path: &str) -> Result<String, String> {
    validate_safe_abs_file_path(manifest_json_path, "Illustrator 排版清单路径")?;
    let escaped_manifest = escape_js_string(manifest_json_path);
    Ok(ILLUSTRATOR_JSX_TEMPLATE.replace("__MOMO_MANIFEST_PATH__", &escaped_manifest))
}

/// 生成驱动 `Illustrator.Application` 执行 `.jsx` 文件的受控 VBScript（不关闭用户应用或其它文档）。
pub fn build_runner_vbs(jsx_path: &str) -> Result<String, String> {
    validate_safe_abs_file_path(jsx_path, "Illustrator JSX 脚本路径")?;
    let vbs_jsx = jsx_path.replace('"', "\"\"");
    Ok(ILLUSTRATOR_RUNNER_VBS_TEMPLATE.replace("__MOMO_JSX_PATH__", &vbs_jsx))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn illustrator_jsx_converts_mm_to_pt_creates_artboard_bleed_svg_embed_and_text() {
        let jsx = build_jsx_script(r"G:\temp\momo_host_layout\manifest.json").unwrap();
        assert!(jsx.contains("72.0) / 25.4"));
        assert!(jsx.contains("artboardRect"));
        assert!(jsx.contains("documentBleedOffset"));
        assert!(jsx.contains("rect.guides = true"));
        assert!(jsx.contains("layer.pathItems.rectangle"));
        assert!(jsx.contains("layer.pathItems.roundedRectangle"));
        assert!(jsx.contains("layer.pathItems.ellipse"));
        assert!(jsx.contains("svgDoc.pageItems"));
        assert!(jsx.contains("placed.embed()"));
        assert!(jsx.contains("layer.textFrames"));
        assert!(jsx.contains("IllustratorSaveOptions"));
        assert!(jsx.contains("ExportType.PNG24"));
    }

    #[test]
    fn illustrator_runner_vbs_never_quits_user_application() {
        let vbs = build_runner_vbs(r"G:\temp\momo_host_layout\layout.jsx").unwrap();
        assert!(vbs.contains(r#"CreateObject("Illustrator.Application")"#));
        assert!(vbs.contains("app.DoJavaScriptFile"));
        assert!(!vbs.to_ascii_lowercase().contains("app.quit"));
    }
}
