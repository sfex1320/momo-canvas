//! CorelDRAW 无损分层排版脚本生成器（受控 VBScript + UTF-8 JSON 清单解析）。
//!
//! 特性：
//! - 设置毫米文档单位、页面裁切宽高与 `Bleed` 出血边距；
//! - 创建裁切与安全辅助线，按叠放顺序组织背景、曲线、位图与文字层；
//! - 原生几何走 `CreateRectangle2` / `CreateEllipse2` / `CreateLineSegment`；
//! - SVG 矢量走 `ImportEx(..., cdrSVG)` 保持可编辑曲线组；
//! - 超分位图走 `ImportEx(..., cdrPNG)` 置入 300DPI 透明图层；
//! - 保存 `.cdr` 并可选导出 Trim 框 `.preview.png`；`FinishLayout` 确保异常也恢复 `Optimization` 与 `Visible`，绝不关闭用户宿主进程。

use super::validate_safe_abs_file_path;

const CORELDRAW_VBS_TEMPLATE: &str = r####"Option Explicit
' CorelDRAW 毫米单位设置（TypeLib cdrUnit.cdrMillimeter = 3）与文件过滤器常量
Const cdrMillimeter = 3
Const cdrSVG = 1345
Const cdrPNG = 802
Const cdrCDR = 1795
Const cdrAllPages = 0
Const cdrCurrentPage = 1
Const cdrBottomLeft = 5
Const cdrNormalAntiAliasing = 1
Const cdrCurrentVersion = 0
Const cdrRGBColorImage = 4
Const cdrLeftAlignment = 1
Const cdrCenterAlignment = 3
Const cdrRightAlignment = 2

Dim MANIFEST_PATH
MANIFEST_PATH = "__MOMO_MANIFEST_PATH__"

Dim app, doc, previousVisible, previousOptimization, hasVisible, hasOptimization, savedOk, keepOpenInHost
Set app = Nothing
Set doc = Nothing
hasVisible = False
hasOptimization = False
savedOk = False
keepOpenInHost = False

On Error Resume Next
SetLocale 1033
Err.Clear
Dim rawJson, job, page, elementsCount
rawJson = ReadUtf8File(MANIFEST_PATH)
If Err.Number <> 0 Or Len(rawJson) = 0 Then
  FinishLayout "ReadManifest", 2, Err.Number, "无法读取 UTF-8 排版清单"
End If

Err.Clear
Set job = ParseJsonObject(rawJson)
If Err.Number <> 0 Or (job Is Nothing) Then
  FinishLayout "ParseManifest", 2, Err.Number, Err.Description
End If

keepOpenInHost = CBool(DictGetOr(job, "keepOpenInHost", False))
Set page = job("page")
Dim trimWidthMm, trimHeightMm, bleedMm, safeMm, dpi
trimWidthMm = CDbl(DictGetOr(page, "trimWidthMm", 210.0))
trimHeightMm = CDbl(DictGetOr(page, "trimHeightMm", 297.0))
bleedMm = CDbl(DictGetOr(page, "bleedMm", 3.0))
safeMm = CDbl(DictGetOr(page, "safeMm", 5.0))
dpi = CLng(DictGetOr(page, "dpi", 300))

Err.Clear
Set app = CreateObject("CorelDRAW.Application")
If Err.Number <> 0 Then
  Err.Clear
  Set app = CreateObject("CorelDRAW.Application.24")
End If
If Err.Number <> 0 Then FinishLayout "CreateApplication", 3, Err.Number, Err.Description

Err.Clear
previousVisible = app.Visible
If Err.Number = 0 Then hasVisible = True
Err.Clear
previousOptimization = app.Optimization
If Err.Number = 0 Then hasOptimization = True
Err.Clear
app.Optimization = True
Err.Clear

Set doc = app.CreateDocument
If Err.Number <> 0 Then FinishLayout "CreateDocument", 4, Err.Number, Err.Description

Err.Clear
doc.Unit = cdrMillimeter
If Err.Number <> 0 Then FinishLayout "SetUnit", 5, Err.Number, Err.Description

doc.ActivePage.SizeWidth = trimWidthMm
If Err.Number <> 0 Then FinishLayout "SetPageWidth", 5, Err.Number, Err.Description
Err.Clear
doc.ActivePage.SizeHeight = trimHeightMm
If Err.Number <> 0 Then FinishLayout "SetPageHeight", 5, Err.Number, Err.Description
Err.Clear
doc.ActivePage.Bleed = bleedMm
If Err.Number <> 0 Then FinishLayout "SetPageBleed", 5, Err.Number, Err.Description
doc.DrawingOriginX = -trimWidthMm / 2.0
doc.DrawingOriginY = -trimHeightMm / 2.0
If Err.Number <> 0 Then FinishLayout "SetDrawingOrigin", 5, Err.Number, Err.Description

' 建立辅助线图层（写入出血裁切线与内缩安全线）及标准四层结构：背景层、矢量曲线层、高清位图层、可编辑文字层
Dim guidesLayer
Set guidesLayer = doc.ActivePage.CreateLayer("辅助线层")
If Err.Number <> 0 Then FinishLayout "CreateGuideLayer", 5, Err.Number, Err.Description
guidesLayer.Editable = True
AddGuideLine guidesLayer, 0.0, -bleedMm, 0.0, trimHeightMm + bleedMm
AddGuideLine guidesLayer, trimWidthMm, -bleedMm, trimWidthMm, trimHeightMm + bleedMm
AddGuideLine guidesLayer, -bleedMm, 0.0, trimWidthMm + bleedMm, 0.0
AddGuideLine guidesLayer, -bleedMm, trimHeightMm, trimWidthMm + bleedMm, trimHeightMm
If safeMm > 0.0 Then
  AddGuideLine guidesLayer, safeMm, safeMm, trimWidthMm - safeMm, safeMm
  AddGuideLine guidesLayer, safeMm, trimHeightMm - safeMm, trimWidthMm - safeMm, trimHeightMm - safeMm
  AddGuideLine guidesLayer, safeMm, safeMm, safeMm, trimHeightMm - safeMm
  AddGuideLine guidesLayer, trimWidthMm - safeMm, safeMm, trimWidthMm - safeMm, trimHeightMm - safeMm
End If
guidesLayer.Printable = False
guidesLayer.Editable = False
Err.Clear

Dim elementsDict, idx, el, kind, role, targetLayer, layerName, lastLayerName
lastLayerName = ""
Set elementsDict = job("elements")
elementsCount = CLng(elementsDict("__len"))
For idx = 0 To elementsCount - 1
  Set el = elementsDict(CStr(idx))
  kind = CStr(DictGetOr(el, "kind", ""))
  role = LCase(CStr(DictGetOr(el, "role", "")))
  Dim xMm, yMm, wMm, hMm, leftX, topY, bottomY, rightX
  xMm = CDbl(DictGetOr(el, "xMm", 0.0))
  yMm = CDbl(DictGetOr(el, "yMm", 0.0))
  wMm = CDbl(DictGetOr(el, "widthMm", 1.0))
  If wMm < 0.1 Then wMm = 0.1
  hMm = CDbl(DictGetOr(el, "heightMm", 1.0))
  If hMm < 0.1 Then hMm = 0.1
  leftX = xMm
  rightX = xMm + wMm
  topY = trimHeightMm - yMm
  bottomY = trimHeightMm - (yMm + hMm)

  If role = "background" Then
    layerName = "背景层"
  ElseIf kind = "smart-bitmap" Then
    layerName = "高清位图层"
  ElseIf kind = "editable-text" Then
    layerName = "可编辑文字层"
  Else
    layerName = "矢量曲线层"
  End If
  If layerName <> lastLayerName Then
    Set targetLayer = doc.ActivePage.CreateLayer(layerName)
    If Err.Number <> 0 Then FinishLayout "CreateLayer", 5, Err.Number, Err.Description
    lastLayerName = layerName
  End If

  If kind = "parametric-vector" Then
    BuildParametricShape targetLayer, el, leftX, bottomY, rightX, topY, wMm, hMm
  ElseIf kind = "svg-vector" Then
    ImportAsset targetLayer, doc, el, cdrSVG, leftX, bottomY, wMm, hMm
  ElseIf kind = "smart-bitmap" Then
    ImportAsset targetLayer, doc, el, cdrPNG, leftX, bottomY, wMm, hMm
  ElseIf kind = "editable-text" Then
    BuildEditableText targetLayer, el, leftX, bottomY, rightX, topY, wMm, hMm
  End If
  If Err.Number <> 0 Then FinishLayout "CreateElement", 5, Err.Number, Err.Description
Next

' 保存原生 .cdr 文档
Dim outDocPath, saveOpt
outDocPath = CStr(DictGetOr(job, "outputDocumentPath", ""))
Err.Clear
Set saveOpt = app.CreateStructSaveAsOptions()
saveOpt.Filter = cdrCDR
saveOpt.Version = cdrCurrentVersion
saveOpt.Overwrite = True
saveOpt.Range = cdrAllPages
saveOpt.EmbedICCProfile = True
doc.SaveAs outDocPath, saveOpt
If Err.Number <> 0 Then FinishLayout "SaveAsCdr", 6, Err.Number, Err.Description
savedOk = True

' 可选导出裁切框范围 .preview.png（供 1:1 叠图复检）
Dim previewPngPath
previewPngPath = CStr(DictGetOr(job, "previewPngPath", ""))
If Len(previewPngPath) > 0 Then
  Err.Clear
  Dim expFilter
  Set expFilter = doc.ExportBitmap(previewPngPath, cdrPNG, cdrCurrentPage, cdrRGBColorImage, 0, 0, dpi, dpi, cdrNormalAntiAliasing, False, True)
  If Err.Number = 0 Then expFilter.Finish
  Err.Clear
End If

FinishLayout "", 0, 0, ""

Sub AddGuideLine(ByVal layerObj, ByVal x1, ByVal y1, ByVal x2, ByVal y2)
  On Error Resume Next
  Dim g
  Set g = layerObj.CreateGuide(x1, y1, x2, y2)
  If Err.Number <> 0 Then FinishLayout "CreateGuide", 5, Err.Number, Err.Description
End Sub

Sub BuildParametricShape(ByVal layerObj, ByVal el, ByVal leftX, ByVal bottomY, ByVal rightX, ByVal topY, ByVal wMm, ByVal hMm)
  Dim shapeKind, shp, rMm
  shapeKind = LCase(CStr(DictGetOr(el, "shape", "rect")))
  rMm = CDbl(DictGetOr(el, "cornerRadiusMm", 0.0))
  If shapeKind = "ellipse" Or shapeKind = "circle" Then
    Set shp = layerObj.CreateEllipse2(leftX + wMm / 2.0, bottomY + hMm / 2.0, wMm / 2.0, hMm / 2.0)
  ElseIf shapeKind = "line" Then
    Set shp = layerObj.CreateLineSegment(leftX, bottomY + hMm / 2.0, rightX, bottomY + hMm / 2.0)
  Else
    If shapeKind = "capsule" Then rMm = MinDbl(wMm, hMm) / 2.0
    Set shp = layerObj.CreateRectangle2(leftX, topY, wMm, hMm, rMm, rMm, rMm, rMm)
  End If
  If shp Is Nothing Then Exit Sub
  shp.Name = CStr(DictGetOr(el, "name", "Shape"))
  Dim fillHex, strokeHex, strokeWidthMm, rgb
  fillHex = CStr(DictGetOr(el, "fillHex", ""))
  If Len(fillHex) > 0 And LCase(fillHex) <> "none" Then
    rgb = ParseHexRgb(fillHex, 240, 240, 240)
    shp.Fill.UniformColor.RGBAssign rgb(0), rgb(1), rgb(2)
  Else
    shp.Fill.ApplyNoFill
  End If
  strokeHex = CStr(DictGetOr(el, "strokeHex", ""))
  strokeWidthMm = CDbl(DictGetOr(el, "strokeWidthMm", 0.0))
  If Len(strokeHex) > 0 And strokeWidthMm > 0.0 Then
    rgb = ParseHexRgb(strokeHex, 40, 40, 40)
    shp.Outline.SetProperties strokeWidthMm
    shp.Outline.Color.RGBAssign rgb(0), rgb(1), rgb(2)
  ElseIf shapeKind <> "line" Then
    shp.Outline.SetNoOutline
  End If
  Dim rotDeg
  rotDeg = CDbl(DictGetOr(el, "rotationDeg", 0.0))
  If Abs(rotDeg) > 0.01 Then shp.Rotate -rotDeg
  ApplyOpacity shp, el
End Sub

Sub ImportAsset(ByVal layerObj, ByVal docObj, ByVal el, ByVal filterId, ByVal leftX, ByVal bottomY, ByVal wMm, ByVal hMm)
  Dim assetPath, importOptions, importFilter, imported, shp, rotDeg
  assetPath = CStr(DictGetOr(el, "assetPath", ""))
  Set importOptions = app.CreateStructImportOptions()
  importOptions.LinkBitmapExternally = False
  importOptions.MaintainLayers = False
  docObj.ClearSelection
  Set importFilter = layerObj.ImportEx(assetPath, CLng(filterId), importOptions)
  importFilter.Finish
  Set imported = docObj.SelectionRange
  If imported.Count = 0 Then Err.Raise 1001, "MOMO", "导入素材后未得到可编辑对象"
  If imported.Count > 1 Then
    Set shp = imported.Group
  Else
    Set shp = imported(1)
  End If
  shp.Name = CStr(DictGetOr(el, "name", "Asset"))
  shp.SetBoundingBox leftX, bottomY, wMm, hMm, False, cdrBottomLeft
  rotDeg = CDbl(DictGetOr(el, "rotationDeg", 0.0))
  If Abs(rotDeg) > 0.01 Then shp.Rotate -rotDeg
  ApplyOpacity shp, el
End Sub

Sub BuildEditableText(ByVal layerObj, ByVal el, ByVal leftX, ByVal bottomY, ByVal rightX, ByVal topY, ByVal wMm, ByVal hMm)
  Dim content, fontName, fontSizePt, alignStr, shp, rgb
  content = CStr(DictGetOr(el, "text", ""))
  fontName = CStr(DictGetOr(el, "fontFamily", DictGetOr(el, "fontPostScriptName", "Arial")))
  fontSizePt = CDbl(DictGetOr(el, "fontSizePt", 18.0))
  If InStr(content, vbLf) > 0 Or InStr(content, vbCr) > 0 Then
    Set shp = layerObj.CreateParagraphText(leftX, topY, rightX, bottomY, content, 0, -1, fontName, CSng(fontSizePt))
  Else
    Set shp = layerObj.CreateArtisticText(leftX, topY - (fontSizePt * 0.3527), content, 0, -1, fontName, CSng(fontSizePt))
  End If
  If shp Is Nothing Then Exit Sub
  shp.Name = CStr(DictGetOr(el, "name", "Text"))
  rgb = ParseHexRgb(CStr(DictGetOr(el, "colorHex", "#141414")), 20, 20, 20)
  shp.Fill.UniformColor.RGBAssign rgb(0), rgb(1), rgb(2)
  shp.Outline.SetNoOutline
  alignStr = LCase(CStr(DictGetOr(el, "align", "left")))
  If alignStr = "center" Then
    shp.Text.Story.Alignment = cdrCenterAlignment
  ElseIf alignStr = "right" Then
    shp.Text.Story.Alignment = cdrRightAlignment
  Else
    shp.Text.Story.Alignment = cdrLeftAlignment
  End If
  Dim rotDeg
  rotDeg = CDbl(DictGetOr(el, "rotationDeg", 0.0))
  If Abs(rotDeg) > 0.01 Then shp.Rotate -rotDeg
  ApplyOpacity shp, el
End Sub

Sub ApplyOpacity(ByVal shp, ByVal el)
  Dim opacity
  opacity = CDbl(DictGetOr(el, "opacity", 1.0))
  If opacity < 0.0 Then opacity = 0.0
  If opacity < 1.0 Then shp.Transparency.ApplyUniformTransparency CLng((1.0 - opacity) * 100.0)
End Sub

Function MinDbl(ByVal a, ByVal b)
  If a < b Then MinDbl = a Else MinDbl = b
End Function

Function ParseHexRgb(ByVal hexStr, ByVal fr, ByVal fg, ByVal fb)
  Dim s, r, g, b
  s = Trim(hexStr)
  If Left(s, 1) = "#" Then s = Mid(s, 2)
  If Len(s) = 3 Then
    s = Mid(s, 1, 1) & Mid(s, 1, 1) & Mid(s, 2, 1) & Mid(s, 2, 1) & Mid(s, 3, 1) & Mid(s, 3, 1)
  End If
  If Len(s) < 6 Then
    ParseHexRgb = Array(fr, fg, fb)
    Exit Function
  End If
  On Error Resume Next
  r = CLng("&H" & Mid(s, 1, 2))
  g = CLng("&H" & Mid(s, 3, 2))
  b = CLng("&H" & Mid(s, 5, 2))
  If Err.Number <> 0 Then
    Err.Clear
    ParseHexRgb = Array(fr, fg, fb)
  Else
    ParseHexRgb = Array(r, g, b)
  End If
End Function

Function DictGetOr(ByVal d, ByVal key, ByVal fallback)
  If d Is Nothing Then
    DictGetOr = fallback
  ElseIf Not d.Exists(key) Then
    DictGetOr = fallback
  ElseIf IsObject(d(key)) Then
    Set DictGetOr = d(key)
  ElseIf IsNull(d(key)) Or IsEmpty(d(key)) Then
    DictGetOr = fallback
  Else
    DictGetOr = d(key)
  End If
End Function

Function ReadUtf8File(ByVal filePath)
  Dim stm
  Set stm = CreateObject("ADODB.Stream")
  stm.Type = 2
  stm.Charset = "utf-8"
  stm.Open
  stm.LoadFromFile filePath
  ReadUtf8File = stm.ReadText(-1)
  stm.Close
End Function

' 轻量标准 JSON 递归解析器（仅解析本机 Rust 生成的受控 manifest.json，零外部 IE 组件依赖）
Dim gJsonText, gJsonPos, gJsonLen

Function ParseJsonObject(ByVal src)
  gJsonText = src
  gJsonPos = 1
  gJsonLen = Len(src)
  JsonSkipWs
  Set ParseJsonObject = JsonReadObject()
End Function

Sub JsonSkipWs()
  Dim ch
  Do While gJsonPos <= gJsonLen
    ch = Mid(gJsonText, gJsonPos, 1)
    If ch = " " Or ch = vbTab Or ch = vbCr Or ch = vbLf Or AscW(ch) = &HFEFF Then
      gJsonPos = gJsonPos + 1
    Else
      Exit Do
    End If
  Loop
End Sub

Function JsonReadValue()
  JsonSkipWs
  Dim ch
  ch = Mid(gJsonText, gJsonPos, 1)
  If ch = "{" Then
    Set JsonReadValue = JsonReadObject()
  ElseIf ch = "[" Then
    Set JsonReadValue = JsonReadArray()
  ElseIf ch = """" Then
    JsonReadValue = JsonReadString()
  ElseIf ch = "t" Then
    gJsonPos = gJsonPos + 4
    JsonReadValue = True
  ElseIf ch = "f" Then
    gJsonPos = gJsonPos + 5
    JsonReadValue = False
  ElseIf ch = "n" Then
    gJsonPos = gJsonPos + 4
    JsonReadValue = Null
  Else
    JsonReadValue = JsonReadNumber()
  End If
End Function

Function JsonReadObject()
  Dim dict, key, val
  Set dict = CreateObject("Scripting.Dictionary")
  gJsonPos = gJsonPos + 1
  JsonSkipWs
  If Mid(gJsonText, gJsonPos, 1) = "}" Then
    gJsonPos = gJsonPos + 1
    Set JsonReadObject = dict
    Exit Function
  End If
  Do While gJsonPos <= gJsonLen
    JsonSkipWs
    key = JsonReadString()
    JsonSkipWs
    If Mid(gJsonText, gJsonPos, 1) = ":" Then gJsonPos = gJsonPos + 1
    JsonSkipWs
    If Mid(gJsonText, gJsonPos, 1) = "{" Or Mid(gJsonText, gJsonPos, 1) = "[" Then
      Set val = JsonReadValue()
      Set dict(key) = val
    Else
      val = JsonReadValue()
      dict(key) = val
    End If
    JsonSkipWs
    If Mid(gJsonText, gJsonPos, 1) = "," Then
      gJsonPos = gJsonPos + 1
    ElseIf Mid(gJsonText, gJsonPos, 1) = "}" Then
      gJsonPos = gJsonPos + 1
      Exit Do
    Else
      Exit Do
    End If
  Loop
  Set JsonReadObject = dict
End Function

Function JsonReadArray()
  Dim arrDict, count, val
  Set arrDict = CreateObject("Scripting.Dictionary")
  count = 0
  gJsonPos = gJsonPos + 1
  JsonSkipWs
  If Mid(gJsonText, gJsonPos, 1) = "]" Then
    gJsonPos = gJsonPos + 1
    arrDict("__len") = 0
    Set JsonReadArray = arrDict
    Exit Function
  End If
  Do While gJsonPos <= gJsonLen
    JsonSkipWs
    If Mid(gJsonText, gJsonPos, 1) = "{" Or Mid(gJsonText, gJsonPos, 1) = "[" Then
      Set val = JsonReadValue()
      Set arrDict(CStr(count)) = val
    Else
      val = JsonReadValue()
      arrDict(CStr(count)) = val
    End If
    count = count + 1
    JsonSkipWs
    If Mid(gJsonText, gJsonPos, 1) = "," Then
      gJsonPos = gJsonPos + 1
    ElseIf Mid(gJsonText, gJsonPos, 1) = "]" Then
      gJsonPos = gJsonPos + 1
      Exit Do
    Else
      Exit Do
    End If
  Loop
  arrDict("__len") = count
  Set JsonReadArray = arrDict
End Function

Function JsonReadString()
  Dim buf, ch, esc, hexCode
  buf = ""
  gJsonPos = gJsonPos + 1
  Do While gJsonPos <= gJsonLen
    ch = Mid(gJsonText, gJsonPos, 1)
    gJsonPos = gJsonPos + 1
    If ch = """" Then
      Exit Do
    ElseIf ch = "\" Then
      esc = Mid(gJsonText, gJsonPos, 1)
      gJsonPos = gJsonPos + 1
      Select Case esc
        Case """", "\", "/"
          buf = buf & esc
        Case "n"
          buf = buf & vbLf
        Case "r"
          buf = buf & vbCr
        Case "t"
          buf = buf & vbTab
        Case "u"
          hexCode = Mid(gJsonText, gJsonPos, 4)
          gJsonPos = gJsonPos + 4
          buf = buf & ChrW(CLng("&H" & hexCode))
        Case Else
          buf = buf & esc
      End Select
    Else
      buf = buf & ch
    End If
  Loop
  JsonReadString = buf
End Function

Function JsonReadNumber()
  Dim startPos, ch
  startPos = gJsonPos
  Do While gJsonPos <= gJsonLen
    ch = Mid(gJsonText, gJsonPos, 1)
    If InStr("0123456789+-eE.", ch) > 0 Then
      gJsonPos = gJsonPos + 1
    Else
      Exit Do
    End If
  Loop
  JsonReadNumber = CDbl(Mid(gJsonText, startPos, gJsonPos - startPos))
End Function

Sub FinishLayout(ByVal stage, ByVal code, ByVal number, ByVal description)
  On Error Resume Next
  If code <> 0 Then ReportError stage, number, description
  If Not (doc Is Nothing) Then
    If (code <> 0) Or (Not keepOpenInHost) Then
      Err.Clear
      doc.Dirty = False
      doc.Close
    End If
    Set doc = Nothing
  End If
  If hasOptimization And Not (app Is Nothing) Then
    Err.Clear
    app.Optimization = previousOptimization
  End If
  If hasVisible And Not (app Is Nothing) Then
    Err.Clear
    If keepOpenInHost And savedOk Then
      app.Visible = True
    Else
      app.Visible = previousVisible
    End If
  End If
  If Not (app Is Nothing) Then
    Err.Clear
    app.Refresh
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

/// 生成供 `cscript //nologo` 执行的 CorelDRAW 无损分层排版 VBScript。
pub fn build_vbs_script(manifest_json_path: &str) -> Result<String, String> {
    validate_safe_abs_file_path(manifest_json_path, "CorelDRAW 排版清单路径")?;
    let escaped_manifest = manifest_json_path.replace('"', "\"\"");
    Ok(CORELDRAW_VBS_TEMPLATE.replace("__MOMO_MANIFEST_PATH__", &escaped_manifest))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn coreldraw_vbs_sets_mm_bleed_four_layers_imports_and_restores_state() {
        let vbs = build_vbs_script(r"G:\temp\momo_host_layout\manifest.json").unwrap();
        assert!(vbs.contains("Const cdrMillimeter = 3"));
        assert!(vbs.contains("doc.Unit = cdrMillimeter"));
        assert!(vbs.contains("doc.ActivePage.SizeWidth = trimWidthMm"));
        assert!(vbs.contains("doc.ActivePage.SizeHeight = trimHeightMm"));
        assert!(vbs.contains("doc.ActivePage.Bleed = bleedMm"));
        assert!(vbs.contains(r#"CreateLayer("辅助线层")"#));
        assert!(vbs.contains("CreateLayer(layerName)"));
        assert!(vbs.contains("CreateGuide(x1, y1, x2, y2)"));
        assert!(vbs.contains("CreateRectangle2"));
        assert!(vbs.contains("CreateEllipse2"));
        assert!(vbs.contains("CreateLineSegment"));
        assert!(vbs.contains("ImportAsset targetLayer, doc, el, cdrSVG"));
        assert!(vbs.contains("ImportAsset targetLayer, doc, el, cdrPNG"));
        assert!(vbs.contains("importOptions.LinkBitmapExternally = False"));
        assert!(vbs.contains("SetBoundingBox leftX, bottomY, wMm, hMm, False, cdrBottomLeft"));
        assert!(vbs.contains("CreateArtisticText"));
        assert!(vbs.contains("CreateParagraphText"));
        assert!(vbs.contains("ExportBitmap(previewPngPath, cdrPNG"));
        assert!(vbs.contains("app.Optimization = previousOptimization"));
        assert!(vbs.contains("app.Visible = previousVisible"));
        assert!(!vbs.to_ascii_lowercase().contains("app.quit"));
    }
}
