//! Photoshop 无损分层排版脚本生成器（ExtendScript .jsx + VBScript COM 启动器）。
//!
//! 铁律：SVG 矢量与超分透明位图一律通过 ActionManager `placeEvent` 置入为嵌入型智能对象，
//! 按目标边界框无损缩放与定位，全程禁止任何图层栅格化操作。

use super::validate_safe_abs_file_path;

/// 将字符串转义为全 ASCII 安全的 JavaScript 双引号字面量内容（不含外层引号）。
pub fn escape_js_string(input: &str) -> String {
    let mut out = String::with_capacity(input.len() + 16);
    for ch in input.chars() {
        match ch {
            '\\' => out.push_str("\\\\"),
            '"' => out.push_str("\\\""),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (' '..='~').contains(&c) => out.push(c),
            c => {
                let mut buf = [0u16; 2];
                for unit in c.encode_utf16(&mut buf).iter() {
                    out.push_str(&format!("\\u{:04X}", unit));
                }
            }
        }
    }
    out
}

const PHOTOSHOP_JSX_TEMPLATE: &str = r####"#target photoshop
(function () {
  var MANIFEST_PATH = "__MOMO_MANIFEST_PATH__";
  var prevRuler = app.preferences.rulerUnits;
  var prevType = app.preferences.typeUnits;
  var prevDialogs = app.displayDialogs;
  var doc = null;
  var previewDoc = null;
  var savedOk = false;

  function parseHexRgb(hex, fallbackR, fallbackG, fallbackB) {
    if (!hex || typeof hex !== "string") {
      return [fallbackR, fallbackG, fallbackB];
    }
    var clean = hex.replace(/^#/, "");
    if (clean.length === 3) {
      clean = clean.charAt(0) + clean.charAt(0) + clean.charAt(1) + clean.charAt(1) + clean.charAt(2) + clean.charAt(2);
    }
    if (clean.length < 6) {
      return [fallbackR, fallbackG, fallbackB];
    }
    var r = parseInt(clean.substring(0, 2), 16);
    var g = parseInt(clean.substring(2, 4), 16);
    var b = parseInt(clean.substring(4, 6), 16);
    if (isNaN(r) || isNaN(g) || isNaN(b)) {
      return [fallbackR, fallbackG, fallbackB];
    }
    return [r, g, b];
  }

  function makeSolidColor(hex, fr, fg, fb) {
    var rgb = parseHexRgb(hex, fr, fg, fb);
    var c = new SolidColor();
    c.rgb.red = rgb[0];
    c.rgb.green = rgb[1];
    c.rgb.blue = rgb[2];
    return c;
  }

  function mmToPx(mm, dpi) {
    return Math.round(((mm || 0) / 25.4) * dpi);
  }

  function moveActiveToTop(targetDoc) {
    try {
      targetDoc.activeLayer.move(targetDoc, ElementPlacement.PLACEATBEGINNING);
    } catch (_e) {}
  }

  function addParametricShapeLayer(targetDoc, el, boundsPx, dpi) {
    var fillHex = el.fillHex;
    if ((!fillHex || fillHex === "none") && el.gradientStops && el.gradientStops.length > 0) {
      fillHex = el.gradientStops[0].colorHex;
    }
    var rgb = parseHexRgb(fillHex, 240, 240, 240);
    var idMk = charIDToTypeID("Mk  ");
    var desc = new ActionDescriptor();
    var ref = new ActionReference();
    ref.putClass(stringIDToTypeID("contentLayer"));
    desc.putReference(charIDToTypeID("null"), ref);

    var layerDesc = new ActionDescriptor();
    var colorLayer = new ActionDescriptor();
    var rgbDesc = new ActionDescriptor();
    rgbDesc.putDouble(charIDToTypeID("Rd  "), rgb[0]);
    rgbDesc.putDouble(charIDToTypeID("Grn "), rgb[1]);
    rgbDesc.putDouble(charIDToTypeID("Bl  "), rgb[2]);
    colorLayer.putObject(charIDToTypeID("Clr "), charIDToTypeID("RGBC"), rgbDesc);
    layerDesc.putObject(charIDToTypeID("Type"), stringIDToTypeID("solidColorLayer"), colorLayer);

    var shapeDesc = new ActionDescriptor();
    shapeDesc.putInteger(stringIDToTypeID("unitValueQuadVersion"), 1);
    shapeDesc.putUnitDouble(charIDToTypeID("Top "), charIDToTypeID("#Pxl"), boundsPx[1]);
    shapeDesc.putUnitDouble(charIDToTypeID("Left"), charIDToTypeID("#Pxl"), boundsPx[0]);
    shapeDesc.putUnitDouble(charIDToTypeID("Btom"), charIDToTypeID("#Pxl"), boundsPx[3]);
    shapeDesc.putUnitDouble(charIDToTypeID("Rght"), charIDToTypeID("#Pxl"), boundsPx[2]);

    var shapeKind = el.shape || "rect";
    var shapeClass = charIDToTypeID("Rctn");
    if (shapeKind === "ellipse" || shapeKind === "circle") {
      shapeClass = charIDToTypeID("Elps");
    } else if (shapeKind === "capsule" || (el.cornerRadiusMm && el.cornerRadiusMm > 0)) {
      var wPx = Math.max(1, boundsPx[2] - boundsPx[0]);
      var hPx = Math.max(1, boundsPx[3] - boundsPx[1]);
      var rPx = (shapeKind === "capsule")
        ? Math.min(wPx, hPx) * 0.5
        : Math.min(Math.min(wPx, hPx) * 0.5, Math.max(0, mmToPx(el.cornerRadiusMm, dpi)));
      shapeDesc.putUnitDouble(stringIDToTypeID("topRight"), charIDToTypeID("#Pxl"), rPx);
      shapeDesc.putUnitDouble(stringIDToTypeID("topLeft"), charIDToTypeID("#Pxl"), rPx);
      shapeDesc.putUnitDouble(stringIDToTypeID("bottomLeft"), charIDToTypeID("#Pxl"), rPx);
      shapeDesc.putUnitDouble(stringIDToTypeID("bottomRight"), charIDToTypeID("#Pxl"), rPx);
    }
    layerDesc.putObject(charIDToTypeID("Shp "), shapeClass, shapeDesc);
    desc.putObject(charIDToTypeID("Usng"), stringIDToTypeID("contentLayer"), layerDesc);
    executeAction(idMk, desc, DialogModes.NO);

    var layer = targetDoc.activeLayer;
    layer.name = el.name || el.id || "Shape";
    layer.opacity = Math.max(0, Math.min(100, (el.opacity !== undefined ? el.opacity : 1.0) * 100.0));
    if (el.rotationDeg && Math.abs(el.rotationDeg) > 0.01) {
      layer.rotate(el.rotationDeg, AnchorPosition.MIDDLECENTER);
    }
    moveActiveToTop(targetDoc);
  }

  // 置入 SVG 矢量与高清 PNG 为嵌入型智能对象，严禁任何图层栅格化
  function placeEmbeddedSmartObject(targetDoc, el, boundsPx) {
    var assetFile = new File(el.assetPath);
    if (!assetFile.exists) {
      throw new Error("智能对象素材文件不存在: " + el.assetPath);
    }
    var idPlc = stringIDToTypeID("placeEvent");
    var desc = new ActionDescriptor();
    desc.putPath(charIDToTypeID("null"), assetFile);
    desc.putEnumerated(charIDToTypeID("FTcs"), charIDToTypeID("QCSt"), charIDToTypeID("Qcsa"));
    desc.putBoolean(stringIDToTypeID("linked"), false);
    executeAction(idPlc, desc, DialogModes.NO);

    var layer = targetDoc.activeLayer;
    if (layer.kind !== LayerKind.SMARTOBJECT) {
      throw new Error("Photoshop 未能以智能对象置入素材: " + el.name);
    }
    layer.name = el.name || el.id || "SmartObject";
    var curBounds = layer.bounds;
    var curLeft = curBounds[0].as("px");
    var curTop = curBounds[1].as("px");
    var curW = Math.max(1.0, curBounds[2].as("px") - curLeft);
    var curH = Math.max(1.0, curBounds[3].as("px") - curTop);
    var targetW = Math.max(1.0, boundsPx[2] - boundsPx[0]);
    var targetH = Math.max(1.0, boundsPx[3] - boundsPx[1]);
    var scaleX = (targetW / curW) * 100.0;
    var scaleY = (targetH / curH) * 100.0;
    layer.resize(scaleX, scaleY, AnchorPosition.TOPLEFT);

    var afterBounds = layer.bounds;
    var dx = boundsPx[0] - afterBounds[0].as("px");
    var dy = boundsPx[1] - afterBounds[1].as("px");
    if (Math.abs(dx) > 0.01 || Math.abs(dy) > 0.01) {
      layer.translate(UnitValue(dx, "px"), UnitValue(dy, "px"));
    }
    if (el.rotationDeg && Math.abs(el.rotationDeg) > 0.01) {
      layer.rotate(el.rotationDeg, AnchorPosition.MIDDLECENTER);
    }
    layer.opacity = Math.max(0, Math.min(100, (el.opacity !== undefined ? el.opacity : 1.0) * 100.0));
    moveActiveToTop(targetDoc);
  }

  function addEditableTextLayer(targetDoc, el, boundsPx, warnings) {
    var layer = targetDoc.artLayers.add();
    layer.kind = LayerKind.TEXT;
    layer.name = el.name || el.id || "Text";
    var ti = layer.textItem;
    var rawText = (el.text !== undefined && el.text !== null) ? String(el.text) : "";
    ti.contents = rawText.replace(/\r\n/g, "\r").replace(/\n/g, "\r");
    var ptSize = (el.fontSizePt && el.fontSizePt > 0) ? el.fontSizePt : 18.0;
    ti.size = UnitValue(ptSize, "pt");
    var preferredFont = el.fontPostScriptName || el.fontFamily;
    if (preferredFont) {
      try {
        ti.font = preferredFont;
      } catch (_fontErr) {
        warnings.push("Photoshop 未找到字体 " + preferredFont + "，已保留可编辑文字层默认字体");
      }
    }
    if (el.lineHeightRatio && el.lineHeightRatio > 0) {
      ti.useAutoLeading = false;
      ti.leading = UnitValue(ptSize * el.lineHeightRatio, "pt");
    }
    if (el.letterSpacingEm !== undefined && el.letterSpacingEm !== null) {
      ti.tracking = Math.round(el.letterSpacingEm * 1000.0);
    }
    ti.color = makeSolidColor(el.colorHex || el.fillHex, 20, 20, 20);
    var align = (el.align || "left").toLowerCase();
    if (align === "center") {
      ti.justification = Justification.CENTER;
    } else if (align === "right") {
      ti.justification = Justification.RIGHT;
    } else {
      ti.justification = Justification.LEFT;
    }
    ti.position = [UnitValue(boundsPx[0], "px"), UnitValue(boundsPx[1] + ptSize, "px")];
    var tb = layer.bounds;
    var anchorTargetX = boundsPx[0];
    if (align === "center") {
      anchorTargetX = (boundsPx[0] + boundsPx[2]) * 0.5 - (tb[2].as("px") - tb[0].as("px")) * 0.5;
    } else if (align === "right") {
      anchorTargetX = boundsPx[2] - (tb[2].as("px") - tb[0].as("px"));
    }
    var dx = anchorTargetX - tb[0].as("px");
    var dy = boundsPx[1] - tb[1].as("px");
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
      layer.translate(UnitValue(dx, "px"), UnitValue(dy, "px"));
    }
    if (el.rotationDeg && Math.abs(el.rotationDeg) > 0.01) {
      layer.rotate(el.rotationDeg, AnchorPosition.MIDDLECENTER);
    }
    layer.opacity = Math.max(0, Math.min(100, (el.opacity !== undefined ? el.opacity : 1.0) * 100.0));
    moveActiveToTop(targetDoc);
  }

  try {
    app.preferences.rulerUnits = Units.PIXELS;
    app.preferences.typeUnits = TypeUnits.POINTS;
    app.displayDialogs = DialogModes.NO;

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
    var bleedMm = job.page.bleedMm || 0;
    var safeMm = job.page.safeMm || 0;
    var bleedPx = mmToPx(bleedMm, dpi);
    var totalWidthPx = Math.max(1, mmToPx(job.page.trimWidthMm + 2 * bleedMm, dpi));
    var totalHeightPx = Math.max(1, mmToPx(job.page.trimHeightMm + 2 * bleedMm, dpi));
    var trimRightPx = mmToPx(bleedMm + job.page.trimWidthMm, dpi);
    var trimBottomPx = mmToPx(bleedMm + job.page.trimHeightMm, dpi);
    var docMode = (String(job.page.colorMode || "RGB").toUpperCase() === "CMYK")
      ? NewDocumentMode.CMYK
      : NewDocumentMode.RGB;
    var docName = job.title || "MOMO_1to1_Layout";

    doc = app.documents.add(
      UnitValue(totalWidthPx, "px"),
      UnitValue(totalHeightPx, "px"),
      dpi,
      docName,
      docMode,
      DocumentFill.TRANSPARENT
    );

    doc.guides.add(Direction.VERTICAL, UnitValue(bleedPx, "px"));
    doc.guides.add(Direction.VERTICAL, UnitValue(trimRightPx, "px"));
    doc.guides.add(Direction.HORIZONTAL, UnitValue(bleedPx, "px"));
    doc.guides.add(Direction.HORIZONTAL, UnitValue(trimBottomPx, "px"));
    doc.guides.add(Direction.VERTICAL, UnitValue(mmToPx(bleedMm + safeMm, dpi), "px"));
    doc.guides.add(Direction.VERTICAL, UnitValue(mmToPx(bleedMm + job.page.trimWidthMm - safeMm, dpi), "px"));
    doc.guides.add(Direction.HORIZONTAL, UnitValue(mmToPx(bleedMm + safeMm, dpi), "px"));
    doc.guides.add(Direction.HORIZONTAL, UnitValue(mmToPx(bleedMm + job.page.trimHeightMm - safeMm, dpi), "px"));

    var elements = job.elements || [];

    for (var i = 0; i < elements.length; i++) {
      var el = elements[i];
      var leftPx = Math.round((((el.xMm || 0) + bleedMm) / 25.4) * dpi);
      var topPx = Math.round((((el.yMm || 0) + bleedMm) / 25.4) * dpi);
      var wPx = Math.max(1, Math.round(((el.widthMm || 0) / 25.4) * dpi));
      var hPx = Math.max(1, Math.round(((el.heightMm || 0) / 25.4) * dpi));
      var boundsPx = [leftPx, topPx, leftPx + wPx, topPx + hPx];

      if (el.kind === "parametric-vector") {
        addParametricShapeLayer(doc, el, boundsPx, dpi);
      } else if (el.kind === "svg-vector" || el.kind === "smart-bitmap") {
        placeEmbeddedSmartObject(doc, el, boundsPx);
      } else if (el.kind === "editable-text") {
        addEditableTextLayer(doc, el, boundsPx, warnings);
      }
    }

    var psdFile = new File(job.outputDocumentPath);
    var psdOpt = new PhotoshopSaveOptions();
    psdOpt.layers = true;
    psdOpt.embedColorProfile = true;
    psdOpt.alphaChannels = true;
    psdOpt.maximizeCompatibility = true;
    doc.saveAs(psdFile, psdOpt, false, Extension.LOWERCASE);
    savedOk = true;

    if (job.previewPngPath) {
      try {
        previewDoc = doc.duplicate("momo_layout_preview_tmp", true);
        if (bleedMm > 0) {
          previewDoc.crop([
            UnitValue(bleedPx, "px"),
            UnitValue(bleedPx, "px"),
            UnitValue(trimRightPx, "px"),
            UnitValue(trimBottomPx, "px")
          ]);
        }
        if (previewDoc.mode === DocumentMode.CMYK) {
          previewDoc.changeMode(ChangeMode.RGB);
        }
        var pngOpt = new PNGSaveOptions();
        pngOpt.compression = 6;
        pngOpt.interlaced = false;
        previewDoc.saveAs(new File(job.previewPngPath), pngOpt, true, Extension.LOWERCASE);
      } catch (previewErr) {
        warnings.push("Photoshop 预览导出失败: " + previewErr.message);
      } finally {
        if (previewDoc !== null) {
          try { previewDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (_closePreview) {}
          previewDoc = null;
        }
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
    if (previewDoc !== null) {
      try { previewDoc.close(SaveOptions.DONOTSAVECHANGES); } catch (_e1) {}
    }
    if (!savedOk && doc !== null) {
      try { doc.close(SaveOptions.DONOTSAVECHANGES); } catch (_e2) {}
    }
    try { app.preferences.rulerUnits = prevRuler; } catch (_e3) {}
    try { app.preferences.typeUnits = prevType; } catch (_e4) {}
    try { app.displayDialogs = prevDialogs; } catch (_e5) {}
  }
})();
"####;

const PHOTOSHOP_RUNNER_VBS_TEMPLATE: &str = r####"Option Explicit
Const psDisplayNoDialogs = 3
Dim app, prevDialogs, hasDialogs, jsxPath
jsxPath = "__MOMO_JSX_PATH__"
Set app = Nothing
hasDialogs = False
On Error Resume Next
Err.Clear
Set app = CreateObject("Photoshop.Application")
If Err.Number <> 0 Then FinishRun "CreateApplication", 3, Err.Number, Err.Description
Err.Clear
prevDialogs = app.DisplayDialogs
If Err.Number = 0 Then
  hasDialogs = True
  app.DisplayDialogs = psDisplayNoDialogs
  Err.Clear
End If
app.DoJavaScriptFile jsxPath
If Err.Number <> 0 Then FinishRun "DoJavaScriptFile", 4, Err.Number, Err.Description
FinishRun "", 0, 0, ""

Sub FinishRun(ByVal stage, ByVal code, ByVal number, ByVal description)
  On Error Resume Next
  If code <> 0 Then ReportError stage, number, description
  If hasDialogs And Not (app Is Nothing) Then
    Err.Clear
    app.DisplayDialogs = prevDialogs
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

/// 生成供 Photoshop `DoJavaScriptFile` 执行的无损排版 ExtendScript（`.jsx`）。
pub fn build_jsx_script(manifest_json_path: &str) -> Result<String, String> {
    validate_safe_abs_file_path(manifest_json_path, "Photoshop 排版清单路径")?;
    let escaped_manifest = escape_js_string(manifest_json_path);
    Ok(PHOTOSHOP_JSX_TEMPLATE.replace("__MOMO_MANIFEST_PATH__", &escaped_manifest))
}

/// 生成驱动 `Photoshop.Application` 执行 `.jsx` 文件的受控 VBScript（不关闭用户应用或其它文档）。
pub fn build_runner_vbs(jsx_path: &str) -> Result<String, String> {
    validate_safe_abs_file_path(jsx_path, "Photoshop JSX 脚本路径")?;
    let vbs_jsx = jsx_path.replace('"', "\"\"");
    Ok(PHOTOSHOP_RUNNER_VBS_TEMPLATE.replace("__MOMO_JSX_PATH__", &vbs_jsx))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn photoshop_jsx_uses_smart_objects_guides_and_never_triggers_forbidden_calls() {
        let jsx = build_jsx_script(r"G:\temp\momo_host_layout\manifest.json").unwrap();
        assert!(jsx.contains("app.documents.add("));
        assert!(jsx.contains("mmToPx(job.page.trimWidthMm + 2 * bleedMm, dpi)"));
        assert_eq!(jsx.matches("doc.guides.add(Direction.VERTICAL").count(), 4);
        assert_eq!(
            jsx.matches("doc.guides.add(Direction.HORIZONTAL").count(),
            4
        );
        assert!(jsx.contains(r#"stringIDToTypeID("placeEvent")"#));
        assert!(jsx.contains(r#"putBoolean(stringIDToTypeID("linked"), false)"#));
        assert!(jsx.contains("layer.resize(scaleX, scaleY"));
        assert!(jsx.contains("LayerKind.TEXT"));
        assert!(jsx.contains("PhotoshopSaveOptions"));

        // 严禁任何图层栅格化调用（拆串拼接，保证源码文件自身也不出现违规标识符）
        let forbidden_action = concat!("rasterize", "Layer");
        let forbidden_method = concat!(".rasterize", "(");
        let forbidden_layer_call = concat!("Layer.", "rasterize");
        assert!(!jsx.contains(forbidden_action));
        assert!(!jsx.contains(forbidden_method));
        assert!(!jsx.contains(forbidden_layer_call));

        let own_source = include_str!("photoshop.rs");
        assert!(!own_source.contains(forbidden_action));
        assert!(!own_source.contains(forbidden_method));
        assert!(!own_source.contains(forbidden_layer_call));
    }

    #[test]
    fn photoshop_runner_vbs_never_quits_user_application() {
        let vbs = build_runner_vbs(r"G:\temp\momo_host_layout\layout.jsx").unwrap();
        assert!(vbs.contains(r#"CreateObject("Photoshop.Application")"#));
        assert!(vbs.contains("app.DoJavaScriptFile"));
        assert!(!vbs.to_ascii_lowercase().contains("app.quit"));
    }
}
