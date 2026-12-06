//! 矢量导出（阶段二）：SVG → 原生 .ai / .cdr，经 Illustrator / CorelDRAW 的 COM 自动化。
//!
//! - 检测：reg query HKCR\{Illustrator,CorelDRAW}.Application（不启动应用，最快）。
//! - 转换：内嵌 VBScript（cscript //nologo 运行）——Illustrator 单例 Open(svg)+SaveAs(.ai)，
//!   CorelDRAW CreateDocument+ImportEx(svg,cdrSVG=1345)+Finish+SaveAs(.cdr,Filter=1795)。
//! - 健壮性：spawn_blocking 不阻塞 UI；超时仅终止本次 cscript，不关闭目标软件；
//!   正常结束和COM失败均清本次文档、恢复原交互状态；校验产物存在 + AI 头为 %PDF。
//! - 仅 Windows；未装对应软件时前端禁用按钮（detect 返回 false）。
use serde::Serialize;
use std::sync::atomic::{AtomicU8, AtomicU64, Ordering};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

type SResult<T> = Result<T, String>;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CdrPreviewPayload {
    pub data_url: String,
    pub width: u32,
    pub height: u32,
    pub entry_name: String,
}

struct CdrPreview {
    png: Vec<u8>,
    width: u32,
    height: u32,
    entry_name: String,
}

impl CdrPreview {
    fn into_payload(self) -> CdrPreviewPayload {
        use base64::{engine::general_purpose::STANDARD, Engine};
        let mut data_url = String::from("data:image/png;base64,");
        STANDARD.encode_string(&self.png, &mut data_url);
        CdrPreviewPayload {
            data_url,
            width: self.width,
            height: self.height,
            entry_name: self.entry_name,
        }
    }
}

fn read_cdr_preview<R: std::io::Read + std::io::Seek>(mut file: R) -> SResult<CdrPreview> {
    use image::ImageFormat;
    use std::io::{Cursor, Read};

    const MAX_PREVIEW_BYTES: u64 = 64 * 1024 * 1024;
    let mut header = [0; 4];
    file.read_exact(&mut header)
        .map_err(|_| "CDR 文件太短或无法读取")?;
    if &header == b"RIFF" {
        return Err("该文件为早期 RIFF 格式 CDR，请在 CorelDRAW 中另存为 X4 及以上版本或导出 SVG/PDF 后导入".into());
    }
    file.rewind()
        .map_err(|err| format!("读取 CDR 文件失败：{err}"))?;
    let mut zip =
        zip::ZipArchive::new(file).map_err(|_| "无法打开 CDR 的 ZIP 容器，文件可能已损坏")?;
    let mut candidates = Vec::new();
    for index in 0..zip.len() {
        let Some(name) = zip.name_for_index(index) else {
            continue;
        };
        let name = name.to_ascii_lowercase();
        let Some(relative) = name.strip_prefix("previews/") else {
            continue;
        };
        if relative.contains(['\\', ':', '\0'])
            || relative
                .split('/')
                .any(|part| matches!(part, "" | "." | ".."))
        {
            continue;
        }
        let (priority, format) = match relative {
            "page1.png" => (0, ImageFormat::Png),
            "thumbnail.png" => (1, ImageFormat::Png),
            other if other.ends_with(".png") => (2, ImageFormat::Png),
            other if other.ends_with(".bmp") => (3, ImageFormat::Bmp),
            _ => continue,
        };
        candidates.push((priority, index, format));
    }
    candidates.sort_unstable_by_key(|&(priority, index, _)| (priority, index));

    for (_, index, format) in candidates {
        let Ok(mut entry) = zip.by_index(index) else {
            continue;
        };
        if !entry.is_file() || entry.size() > MAX_PREVIEW_BYTES {
            continue;
        }
        let entry_name = entry.name().to_owned();
        let mut bytes = Vec::new();
        if (&mut entry)
            .take(MAX_PREVIEW_BYTES + 1)
            .read_to_end(&mut bytes)
            .is_err()
            || bytes.len() as u64 != entry.size()
            || bytes.len() as u64 > MAX_PREVIEW_BYTES
        {
            continue;
        }
        let mut reader = image::ImageReader::with_format(Cursor::new(&bytes), format);
        let mut limits = image::Limits::default();
        limits.max_image_width = Some(16_384);
        limits.max_image_height = Some(16_384);
        reader.limits(limits);
        let Ok(image) = reader.decode() else { continue };
        let (width, height) = (image.width(), image.height());
        let png = if format == ImageFormat::Png {
            bytes
        } else {
            let mut png = Cursor::new(Vec::new());
            image
                .write_to(&mut png, ImageFormat::Png)
                .map_err(|err| format!("转换 CDR 的 BMP 预览失败：{err}"))?;
            png.into_inner()
        };
        return Ok(CdrPreview {
            png,
            width,
            height,
            entry_name,
        });
    }
    Err("CDR 文件没有可读取的 PNG 或 BMP 预览，请在 CorelDRAW 中另存并启用预览，或导出 SVG/PDF 后导入".into())
}

fn cdr_preview_from_path(cdr_path: &std::path::Path) -> SResult<CdrPreview> {
    use crate::host_layout::{is_link_or_reparse_point, validate_safe_abs_file_path};
    let raw = cdr_path.to_str().ok_or("CDR 路径须为 UTF-8")?;
    let path = validate_safe_abs_file_path(raw, "CDR 文件路径")?;
    if !path
        .extension()
        .and_then(|ext| ext.to_str())
        .is_some_and(|ext| ext.eq_ignore_ascii_case("cdr"))
    {
        return Err("请选择 .cdr 文件".into());
    }
    let meta = std::fs::symlink_metadata(path).map_err(|_| "CDR 文件不存在或无法访问")?;
    if !meta.is_file() || is_link_or_reparse_point(&meta) {
        return Err("CDR 路径须指向实际文件".into());
    }
    let resolved = path.canonicalize().map_err(|_| "无法解析 CDR 文件路径")?;
    let resolved_raw = resolved.to_str().ok_or("解析后的 CDR 路径须为 UTF-8")?;
    #[cfg(windows)]
    let resolved_raw = resolved_raw.strip_prefix(r"\\?\").unwrap_or(resolved_raw);
    validate_safe_abs_file_path(resolved_raw, "解析后的 CDR 路径")?;
    let file = std::fs::File::open(resolved).map_err(|err| format!("打开 CDR 文件失败：{err}"))?;
    read_cdr_preview(file)
}

#[allow(dead_code)] // The Tauri command also needs the entry name and decoded dimensions.
pub fn extract_cdr_preview_png_bytes(cdr_path: &std::path::Path) -> SResult<Vec<u8>> {
    cdr_preview_from_path(cdr_path).map(|preview| preview.png)
}

#[tauri::command]
pub async fn import_cdr_preview(path: String) -> SResult<CdrPreviewPayload> {
    tauri::async_runtime::spawn_blocking(move || {
        cdr_preview_from_path(std::path::Path::new(&path)).map(CdrPreview::into_payload)
    })
    .await
    .map_err(|err| format!("读取 CDR 预览任务失败：{err}"))?
}

#[cfg(test)]
mod cdr_preview_tests {
    use super::*;
    use base64::{engine::general_purpose::STANDARD, Engine};
    use image::{DynamicImage, ImageFormat, RgbImage};
    use std::io::{Cursor, Write};

    fn image_bytes(format: ImageFormat, width: u32, height: u32) -> Vec<u8> {
        let mut bytes = Cursor::new(Vec::new());
        DynamicImage::ImageRgb8(RgbImage::new(width, height))
            .write_to(&mut bytes, format)
            .unwrap();
        bytes.into_inner()
    }

    fn cdr_zip(entries: &[(&str, &[u8])]) -> Vec<u8> {
        let mut archive = zip::ZipWriter::new(Cursor::new(Vec::new()));
        for (name, bytes) in entries {
            archive
                .start_file(
                    *name,
                    zip::write::SimpleFileOptions::default()
                        .compression_method(zip::CompressionMethod::Deflated),
                )
                .unwrap();
            archive.write_all(bytes).unwrap();
        }
        archive.finish().unwrap().into_inner()
    }

    #[test]
    fn cdr_preview_prefers_page1_and_preserves_png_bytes_and_dimensions() {
        let thumbnail = image_bytes(ImageFormat::Png, 2, 3);
        let page = image_bytes(ImageFormat::Png, 37, 23);
        let zip = cdr_zip(&[
            ("previews/thumbnail.png", &thumbnail),
            ("previews/page1.png", &page),
        ]);
        let preview = read_cdr_preview(Cursor::new(zip)).unwrap();
        assert_eq!(preview.entry_name, "previews/page1.png");
        assert_eq!((preview.width, preview.height), (37, 23));
        assert_eq!(preview.png, page);
        let payload = serde_json::to_value(preview.into_payload()).unwrap();
        assert_eq!(payload["entryName"], "previews/page1.png");
        assert_eq!(payload["width"], 37);
        let base64 = payload["dataUrl"]
            .as_str()
            .unwrap()
            .strip_prefix("data:image/png;base64,")
            .unwrap();
        assert_eq!(STANDARD.decode(base64).unwrap(), page);
    }

    #[test]
    fn cdr_preview_skips_bad_candidates_and_transcodes_bmp() {
        let png = image_bytes(ImageFormat::Png, 1, 1);
        let bmp = image_bytes(ImageFormat::Bmp, 8, 6);
        let zip = cdr_zip(&[
            ("previews/page1.png", &png[..33]),
            ("previews/thumbnail.png", b"broken"),
            ("Previews/PRINT.BMP", &bmp),
            ("not-previews/page1.png", &png),
        ]);
        let preview = read_cdr_preview(Cursor::new(zip)).unwrap();
        assert_eq!(preview.entry_name, "Previews/PRINT.BMP");
        assert_eq!((preview.width, preview.height), (8, 6));
        let decoded = image::load_from_memory_with_format(&preview.png, ImageFormat::Png).unwrap();
        assert_eq!((decoded.width(), decoded.height()), (8, 6));
    }

    #[test]
    fn cdr_preview_reports_riff_and_rejects_missing_or_unsafe_paths() {
        let error = read_cdr_preview(Cursor::new(b"RIFF\x08\0\0\0CDR7"))
            .err()
            .unwrap();
        assert!(error.contains("RIFF") && error.contains("另存") && error.contains("X4"));
        let zip = cdr_zip(&[
            ("previews/../page1.png", b"broken"),
            ("content.png", b"ignored"),
        ]);
        assert!(read_cdr_preview(Cursor::new(zip)).is_err());
        for path in ["G:", "G:\\", "relative.cdr"] {
            assert!(extract_cdr_preview_png_bytes(std::path::Path::new(path)).is_err());
        }
    }

    #[test]
    fn cdr_preview_command_reads_an_existing_file() {
        struct CdrFixture(std::path::PathBuf);
        impl Drop for CdrFixture {
            fn drop(&mut self) {
                let _ = std::fs::remove_file(&self.0);
            }
        }

        let path = CdrFixture(std::env::temp_dir().join(format!(
            "momo-cdr-preview-{}-{}.CDR",
            std::process::id(),
            unique_nanos()
        )));
        let page = image_bytes(ImageFormat::Png, 17, 11);
        std::fs::write(&path.0, cdr_zip(&[("previews/other.png", &page)])).unwrap();
        assert_eq!(extract_cdr_preview_png_bytes(&path.0).unwrap(), page);
        let payload =
            tauri::async_runtime::block_on(import_cdr_preview(path.0.to_str().unwrap().to_owned()))
                .unwrap();
        assert_eq!((payload.width, payload.height), (17, 11));
        assert_eq!(payload.entry_name, "previews/other.png");
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppsStatus {
    pub illustrator: bool,
    pub coreldraw: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportResult {
    pub path: String,
    pub bytes: usize,
    pub format: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub warning: Option<String>,
}

const SVG2AI_VBS: &str = r#"Option Explicit
Const aiDontDisplayWarnings = -1
Const aiDoNotSaveChanges = 2
If WScript.Arguments.Count < 2 Then WScript.Quit 2
Dim src, dst
src = WScript.Arguments(0)
dst = WScript.Arguments(1)
Dim app, doc, opt, previousInteraction, hasInteraction
Set app = Nothing
Set doc = Nothing
hasInteraction = False
On Error Resume Next
Err.Clear
Set app = CreateObject("Illustrator.Application")
If Err.Number <> 0 Then FinishExport "CreateApplication", 3, Err.Number, Err.Description
Err.Clear
previousInteraction = app.UserInteractionLevel
If Err.Number <> 0 Then FinishExport "GetUserInteractionLevel", 3, Err.Number, Err.Description
hasInteraction = True
Err.Clear
app.UserInteractionLevel = aiDontDisplayWarnings
If Err.Number <> 0 Then FinishExport "SetUserInteractionLevel", 3, Err.Number, Err.Description
Err.Clear
Set doc = app.Open(src)
If Err.Number <> 0 Then FinishExport "Open", 4, Err.Number, Err.Description
Err.Clear
Set opt = CreateObject("Illustrator.IllustratorSaveOptions")
If Err.Number <> 0 Then FinishExport "CreateSaveOptions", 5, Err.Number, Err.Description
Err.Clear
opt.PDFCompatible = True
If Err.Number <> 0 Then FinishExport "PDFCompatible", 5, Err.Number, Err.Description
Err.Clear
opt.EmbedLinkedFiles = True
If Err.Number <> 0 Then FinishExport "EmbedLinkedFiles", 5, Err.Number, Err.Description
Err.Clear
opt.FontSubsetThreshold = 100
If Err.Number <> 0 Then FinishExport "FontSubsetThreshold", 5, Err.Number, Err.Description
Err.Clear
doc.SaveAs dst, opt
If Err.Number <> 0 Then FinishExport "SaveAs", 5, Err.Number, Err.Description
FinishExport "", 0, 0, ""

Sub FinishExport(ByVal stage, ByVal code, ByVal number, ByVal description)
  On Error Resume Next
  If code <> 0 Then ReportError stage, number, description
  If Not doc Is Nothing Then
    Err.Clear
    doc.Close aiDoNotSaveChanges
    If Err.Number <> 0 Then
      ReportError "Close", Err.Number, Err.Description
      If code = 0 Then code = 7
    End If
    Set doc = Nothing
  End If
  If hasInteraction Then
    Err.Clear
    app.UserInteractionLevel = previousInteraction
    If Err.Number <> 0 Then
      ReportError "RestoreUserInteractionLevel", Err.Number, Err.Description
      If code = 0 Then code = 7
    End If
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
"#;

const SVG2CDR_VBS: &str = r#"Option Explicit
Const cdrSVG = 1345, cdrCDR = 1795, cdrAllPages = 0, cdrCurrentVersion = 0, cdrMillimeter = 3
If WScript.Arguments.Count < 4 Then WScript.Quit 2
Dim src, dst, wMM, hMM
src = WScript.Arguments(0)
dst = WScript.Arguments(1)
wMM = CDbl(WScript.Arguments(2))
hMM = CDbl(WScript.Arguments(3))
Dim app, doc, opt, importOptions, importFilter, previousVisible, previousOptimization, hasVisible, hasOptimization
Set app = Nothing
Set doc = Nothing
hasVisible = False
hasOptimization = False
On Error Resume Next
Err.Clear
Set app = CreateObject("CorelDRAW.Application")
If Err.Number <> 0 Then FinishExport "CreateApplication", 3, Err.Number, Err.Description
Err.Clear
previousVisible = app.Visible
If Err.Number <> 0 Then FinishExport "GetVisible", 3, Err.Number, Err.Description
hasVisible = True
Err.Clear
previousOptimization = app.Optimization
If Err.Number <> 0 Then FinishExport "GetOptimization", 3, Err.Number, Err.Description
hasOptimization = True
Err.Clear
app.Visible = False
If Err.Number <> 0 Then FinishExport "SetVisible", 3, Err.Number, Err.Description
Err.Clear
app.Optimization = True
If Err.Number <> 0 Then FinishExport "SetOptimization", 3, Err.Number, Err.Description
Err.Clear
Set doc = app.CreateDocument
If Err.Number <> 0 Then FinishExport "CreateDocument", 4, Err.Number, Err.Description
Err.Clear
doc.Unit = cdrMillimeter
If Err.Number <> 0 Then FinishExport "Unit", 5, Err.Number, Err.Description
Err.Clear
doc.ActivePage.SizeWidth = wMM
If Err.Number <> 0 Then FinishExport "PageWidth", 5, Err.Number, Err.Description
Err.Clear
doc.ActivePage.SizeHeight = hMM
If Err.Number <> 0 Then FinishExport "PageHeight", 5, Err.Number, Err.Description
Err.Clear
Set importOptions = app.CreateStructImportOptions()
If Err.Number <> 0 Then FinishExport "CreateImportOptions", 5, Err.Number, Err.Description
Err.Clear
Set importFilter = doc.ActiveLayer.ImportEx(src, CLng(cdrSVG), importOptions)
If Err.Number <> 0 Then FinishExport "ImportEx", 5, Err.Number, Err.Description
Err.Clear
importFilter.Finish
If Err.Number <> 0 Then FinishExport "Finish", 5, Err.Number, Err.Description
Err.Clear
Set opt = app.CreateStructSaveAsOptions()
If Err.Number <> 0 Then FinishExport "CreateSaveOptions", 6, Err.Number, Err.Description
Err.Clear
opt.Filter = cdrCDR
If Err.Number <> 0 Then FinishExport "Filter", 6, Err.Number, Err.Description
Err.Clear
opt.Version = cdrCurrentVersion
If Err.Number <> 0 Then FinishExport "Version", 6, Err.Number, Err.Description
Err.Clear
opt.Overwrite = True
If Err.Number <> 0 Then FinishExport "Overwrite", 6, Err.Number, Err.Description
Err.Clear
opt.Range = cdrAllPages
If Err.Number <> 0 Then FinishExport "Range", 6, Err.Number, Err.Description
Err.Clear
opt.EmbedICCProfile = False
If Err.Number <> 0 Then FinishExport "EmbedICCProfile", 6, Err.Number, Err.Description
Err.Clear
opt.IncludeCMXData = False
If Err.Number <> 0 Then FinishExport "IncludeCMXData", 6, Err.Number, Err.Description
Err.Clear
doc.SaveAs dst, opt
If Err.Number <> 0 Then FinishExport "SaveAs", 6, Err.Number, Err.Description
FinishExport "", 0, 0, ""

Sub FinishExport(ByVal stage, ByVal code, ByVal number, ByVal description)
  On Error Resume Next
  If code <> 0 Then ReportError stage, number, description
  If Not doc Is Nothing Then
    Err.Clear
    doc.Dirty = False
    If Err.Number <> 0 Then
      ReportError "DiscardOwnDocumentChanges", Err.Number, Err.Description
      If code = 0 Then code = 7
    Else
      Err.Clear
      doc.Close
      If Err.Number <> 0 Then
        ReportError "Close", Err.Number, Err.Description
        If code = 0 Then code = 7
      End If
    End If
    Set doc = Nothing
  End If
  If hasOptimization Then
    Err.Clear
    app.Optimization = previousOptimization
    If Err.Number <> 0 Then
      ReportError "RestoreOptimization", Err.Number, Err.Description
      If code = 0 Then code = 7
    End If
  End If
  If hasVisible Then
    Err.Clear
    app.Visible = previousVisible
    If Err.Number <> 0 Then
      ReportError "RestoreVisible", Err.Number, Err.Description
      If code = 0 Then code = 7
    End If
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
"#;

const SVG2PDF_VBS: &str = r#"Option Explicit
Const aiDontDisplayWarnings = -1
If WScript.Arguments.Count < 2 Then WScript.Quit 2
Dim src, dst
src = WScript.Arguments(0)
dst = WScript.Arguments(1)
Dim app, doc, opt
On Error Resume Next
Set app = CreateObject("Illustrator.Application")
If Err.Number <> 0 Then WScript.Quit 3
Err.Clear
app.UserInteractionLevel = aiDontDisplayWarnings
Set doc = app.Open(src)
If Err.Number <> 0 Then WScript.Quit 4
Err.Clear
Set opt = CreateObject("Illustrator.PDFSaveOptions")
opt.PreserveEditability = False
doc.SaveAs dst, opt
If Err.Number <> 0 Then WScript.Quit 5
Err.Clear
doc.Close 1
WScript.Quit 0
"#;

/// 探测本机是否安装 Illustrator / CorelDRAW（查 COM ProgID 注册，不启动应用）
pub fn detect_apps() -> AppsStatus {
    AppsStatus {
        illustrator: reg_exists("HKEY_CLASSES_ROOT\\Illustrator.Application"),
        coreldraw: reg_exists("HKEY_CLASSES_ROOT\\CorelDRAW.Application"),
    }
}

fn reg_exists(key: &str) -> bool {
    Command::new("reg")
        .args(["query", key])
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map(|s| s.success())
        .unwrap_or(false)
}

// 同一COM单例的交互状态不能交错保存/恢复；不同应用独立占位，不排队启动第二个任务。
const EXPORT_IDLE: u8 = 0;
const EXPORT_RUNNING: u8 = 1;
const EXPORT_INTERRUPTED: u8 = 2;
static AI_EXPORT_BUSY: AtomicU8 = AtomicU8::new(EXPORT_IDLE);
static CDR_EXPORT_BUSY: AtomicU8 = AtomicU8::new(EXPORT_IDLE);
struct ExportApplicationGuard {
    state: &'static AtomicU8,
    interrupted: bool,
}
impl ExportApplicationGuard {
    fn acquire(format: &str) -> SResult<Self> {
        let (flag, app) = match format {
            "ai" => (&AI_EXPORT_BUSY, "Illustrator"),
            "cdr" => (&CDR_EXPORT_BUSY, "CorelDRAW"),
            _ => return Err("无效的COM导出目标".into()),
        };
        Self::acquire_for(flag, app)
    }
    fn acquire_for(flag: &'static AtomicU8, app: &str) -> SResult<Self> {
        flag.compare_exchange(
            EXPORT_IDLE,
            EXPORT_RUNNING,
            Ordering::AcqRel,
            Ordering::Acquire,
        )
        .map_err(|state| {
            if state == EXPORT_INTERRUPTED {
                format!(
                    "{} 上次导出被中断。请先核验目标软件的任务、文档和交互状态，再重开MOMO后重试。",
                    app
                )
            } else {
                format!("{} 正在导出，请等待当前任务完成后重试", app)
            }
        })?;
        Ok(Self {
            state: flag,
            interrupted: false,
        })
    }
    fn run_script(&mut self, cmd: Command, timeout: Duration) -> SResult<i32> {
        let mut interrupted = false;
        let result = run_with_timeout(cmd, timeout, &mut interrupted);
        self.interrupted |= interrupted;
        result
    }
}
impl Drop for ExportApplicationGuard {
    fn drop(&mut self) {
        // 客户端中断不能证明COM服务端已结束；只在进程重开时清除此占位。
        let state = if self.interrupted {
            EXPORT_INTERRUPTED
        } else {
            EXPORT_IDLE
        };
        self.state.store(state, Ordering::Release);
    }
}

static NEXT_EXPORT_ATTEMPT: AtomicU64 = AtomicU64::new(0);
struct ExportAttempt {
    directory: std::path::PathBuf,
    script: std::path::PathBuf,
    input: std::path::PathBuf,
}
impl ExportAttempt {
    fn new(script_name: &str, body: &str, svg: &str) -> SResult<Self> {
        Self::new_in(&std::env::temp_dir(), script_name, body, svg)
    }
    fn new_in(parent: &std::path::Path, script_name: &str, body: &str, svg: &str) -> SResult<Self> {
        use std::io::Write;
        for _ in 0..8 {
            let directory = parent.join(format!(
                "momo-vector-export-{}-{}-{}",
                std::process::id(),
                unique_nanos(),
                NEXT_EXPORT_ATTEMPT.fetch_add(1, Ordering::Relaxed)
            ));
            match std::fs::create_dir(&directory) {
                Ok(()) => {}
                Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(error) => return Err(format!("创建导出临时目录失败：{}", error)),
            }
            let attempt = Self {
                script: directory.join(script_name),
                input: directory.join("input.svg"),
                directory,
            };
            for (path, bytes, label) in [
                (&attempt.script, body.as_bytes(), "脚本"),
                (&attempt.input, svg.as_bytes(), "输入SVG"),
            ] {
                std::fs::OpenOptions::new()
                    .write(true)
                    .create_new(true)
                    .open(path)
                    .and_then(|mut file| file.write_all(bytes))
                    .map_err(|error| format!("写导出临时{}失败：{}", label, error))?;
            }
            return Ok(attempt);
        }
        Err("创建独占导出临时目录冲突，请稍后重试".into())
    }
}
impl Drop for ExportAttempt {
    fn drop(&mut self) {
        // 只删除本次两个已知文件及空目录，不递归清理、不碰其它attempt。
        let _ = std::fs::remove_file(&self.script);
        let _ = std::fs::remove_file(&self.input);
        let _ = std::fs::remove_dir(&self.directory);
    }
}

/// SVG 文本 → 原生 .ai / .cdr。w_mm/h_mm 仅 CorelDRAW 页面尺寸用。
/// format="eps" 走独立导出（不依赖 AI/CDR，见 run_eps）。
pub fn run(svg: &str, format: &str, out_path: &str, w_mm: f64, h_mm: f64) -> SResult<ExportResult> {
    if let Some(outlined) = OutlinedFormat::from_route(format) {
        return run_illustrator_outlined(svg, format, outlined, out_path);
    }
    if format == "pdf" { return run_pdf(svg, out_path, w_mm, h_mm); }
    if format == "png" { return run_png(svg, out_path, w_mm as u32); }
    if format == "eps" {
        return run_eps(svg, out_path);
    }
    // CDR的SVG文字导入有真实中文字形异常；只能接收独立转曲副本。
    if format == "cdr" { reject_unverified_live_text(svg)?; }
    let (script_name, body, need_dim): (&str, &str, bool) = match format {
        "ai" => ("momo_svg2ai.vbs", SVG2AI_VBS, false),
        "pdf" => ("momo_svg2pdf.vbs", SVG2PDF_VBS, false),
        "cdr" => ("momo_svg2cdr.vbs", SVG2CDR_VBS, true),
        _ => return Err(format!("暂不支持的导出格式：{}", format)),
    };
    let app_name = if format == "cdr" {
        "CorelDRAW"
    } else {
        "Illustrator"
    };

    let mut application_guard = ExportApplicationGuard::acquire(format)?;
    let attempt = ExportAttempt::new(script_name, body, svg)?;

    let mut cmd = Command::new("cscript");
    cmd.args(["//nologo", attempt.script.to_str().unwrap()]);
    cmd.arg(attempt.input.to_str().unwrap());
    cmd.arg(out_path);
    if need_dim {
        cmd.arg(format!("{}", w_mm));
        cmd.arg(format!("{}", h_mm));
    }
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());

    let run = application_guard.run_script(cmd, Duration::from_secs(180));

    run.map_err(|error| format!("导出失败（{}）：{}", app_name, error))?;
    if !std::path::Path::new(out_path).exists() {
        return Err("导出后未找到输出文件".into());
    }
    let meta = std::fs::metadata(out_path).map_err(|e| format!("读输出文件失败：{}", e))?;
    if meta.len() == 0 {
        return Err("输出文件为空".into());
    }
    // 格式头校验（文档 §27.2：禁止只看扩展名）：AI(pdfCompatible) 与 PDF 都应以 %PDF 开头
    if format == "ai" || format == "pdf" {
        let head = std::fs::read(out_path).map_err(|e| e.to_string())?;
        if !head.starts_with(b"%PDF") {
            return Err(format!(
                "{} 文件头不是 %PDF（pdfCompatible 的 AI / PDF 应以 PDF 头开始）",
                format.to_uppercase()
            ));
        }
    }
    Ok(ExportResult {
        path: out_path.to_string(),
        bytes: meta.len() as usize,
        format: format.to_string(),
        warning: None,
    })
}

const OUTLINE_TEXT_VBS: &str = r#"Dim count, frame, outline
Do
  Err.Clear
  count = doc.TextFrames.Count
  If Err.Number <> 0 Then FinishExport "CountTextFrames", 5, Err.Number, Err.Description
  If count = 0 Then Exit Do
  Set frame = doc.TextFrames.Item(1)
  If Err.Number <> 0 Then FinishExport "GetTextFrame", 5, Err.Number, Err.Description
  Set outline = frame.CreateOutline()
  If Err.Number <> 0 Then FinishExport "CreateOutline", 5, Err.Number, Err.Description
  If doc.TextFrames.Count >= count Then FinishExport "CreateOutline", 5, 0, "Text frame remains"
  If Err.Number <> 0 Then FinishExport "CountTextFrames", 5, Err.Number, Err.Description
Loop
"#;

const SVG2PDF_OUTLINE_VBS: &str = r#"Set opt = CreateObject("Illustrator.PDFSaveOptions")
If Err.Number <> 0 Then FinishExport "CreateSaveOptions", 5, Err.Number, Err.Description
opt.PreserveEditability = False
If Err.Number <> 0 Then FinishExport "PreserveEditability", 5, Err.Number, Err.Description
"#;

const SVG2EPS_AI_VBS: &str = r#"Set opt = CreateObject("Illustrator.EPSSaveOptions")
If Err.Number <> 0 Then FinishExport "CreateSaveOptions", 5, Err.Number, Err.Description
opt.EmbedAllFonts = True
If Err.Number <> 0 Then FinishExport "EmbedAllFonts", 5, Err.Number, Err.Description
opt.IncludeDocumentThumbnails = False
If Err.Number <> 0 Then FinishExport "IncludeDocumentThumbnails", 5, Err.Number, Err.Description
opt.SaveMultipleArtboards = True
If Err.Number <> 0 Then FinishExport "SaveMultipleArtboards", 5, Err.Number, Err.Description
opt.ArtboardRange = "1"
If Err.Number <> 0 Then FinishExport "ArtboardRange", 5, Err.Number, Err.Description
"#;

#[derive(Clone, Copy)]
enum OutlinedFormat {
    Pdf,
    Eps,
}

impl OutlinedFormat {
    fn from_route(format: &str) -> Option<Self> {
        match format {
            "pdf-outlined" => Some(Self::Pdf),
            "eps-ai" => Some(Self::Eps),
            _ => None,
        }
    }

    fn extension(self) -> &'static str {
        match self {
            Self::Pdf => "pdf",
            Self::Eps => "eps",
        }
    }

    fn check_header(self, mut input: impl std::io::Read) -> SResult<()> {
        let expected: &[u8] = match self {
            Self::Pdf => b"%PDF",
            Self::Eps => b"%!PS-Adobe",
        };
        let mut actual = [0; 10];
        let actual = &mut actual[..expected.len()];
        if input.read_exact(actual).is_err() || &*actual != expected {
            return Err(format!("Illustrator 产物文件头不是 {}", String::from_utf8_lossy(expected)));
        }
        Ok(())
    }

    fn script(self) -> SResult<String> {
        let (open, save_options) = SVG2AI_VBS
            .split_once("Set opt = CreateObject(")
            .ok_or("Illustrator 导出脚本缺少打开段")?;
        let (_, finish) = save_options
            .split_once("doc.SaveAs dst, opt")
            .ok_or("Illustrator 导出脚本缺少保存段")?;
        let options = match self {
            Self::Pdf => SVG2PDF_OUTLINE_VBS,
            Self::Eps => SVG2EPS_AI_VBS,
        };
        Ok(format!("{open}{OUTLINE_TEXT_VBS}{options}doc.SaveAs dst, opt{finish}"))
    }

    fn validate_destination(self, path: &str) -> SResult<&std::path::Path> {
        let bytes = path.as_bytes();
        let rooted = matches!(bytes, [drive, b':', b'\\' | b'/', ..] if drive.is_ascii_alphabetic());
        let unsafe_component = |part: &str| {
            let stem = part.split('.').next().unwrap_or_default().trim_end().to_ascii_uppercase();
            part.is_empty()
                || part.ends_with([' ', '.'])
                || part.chars().any(|ch| ch.is_control() || "<>:\"|?*".contains(ch))
                || matches!(stem.as_str(), "CON" | "PRN" | "AUX" | "NUL")
                || stem.strip_prefix("COM").or_else(|| stem.strip_prefix("LPT"))
                    .is_some_and(|suffix| matches!(suffix, "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "¹" | "²" | "³"))
        };
        if !rooted || path[3..].split(['\\', '/']).any(unsafe_component) {
            return Err("Illustrator 导出路径须为带盘符的安全绝对路径，不支持 UNC".into());
        }
        let path = std::path::Path::new(path);
        if !path.extension().and_then(|ext| ext.to_str())
            .is_some_and(|ext| ext.eq_ignore_ascii_case(self.extension()))
        {
            return Err(format!("Illustrator 导出路径必须以 .{} 结尾", self.extension()));
        }
        Ok(path)
    }
}

struct OutlinedAttempt {
    attempt: ExportAttempt,
    format: OutlinedFormat,
}

impl OutlinedAttempt {
    fn output(&self) -> std::path::PathBuf {
        self.attempt.directory.join(format!("output.{}", self.format.extension()))
    }

    fn products(&self) -> SResult<Vec<std::path::PathBuf>> {
        let mut paths = Vec::new();
        for entry in std::fs::read_dir(&self.attempt.directory).map_err(|e| e.to_string())? {
            let entry = entry.map_err(|e| e.to_string())?;
            let path = entry.path();
            if path.extension().and_then(|ext| ext.to_str())
                .is_some_and(|ext| ext.eq_ignore_ascii_case(self.format.extension()))
                && entry.file_type().map_err(|e| e.to_string())?.is_file()
            {
                paths.push(path);
            }
        }
        Ok(paths)
    }

    fn product(&self) -> SResult<std::path::PathBuf> {
        let mut paths = self.products()?;
        let main = self.output();
        if matches!(self.format, OutlinedFormat::Eps) {
            // 多画板 EPS 可能同时生成主文件和画板文件，此处只交付所请求的单一画板。
            if paths.iter().any(|path| path != &main) {
                paths.retain(|path| path != &main);
            }
        } else {
            paths.retain(|path| path == &main);
        }
        match paths.len() {
            1 => Ok(paths.remove(0)),
            0 => Err("Illustrator 未生成导出文件".into()),
            _ => Err("Illustrator 生成多个画板文件，无法确定唯一交付件".into()),
        }
    }
}

impl Drop for OutlinedAttempt {
    fn drop(&mut self) {
        if let Ok(paths) = self.products() {
            for path in paths {
                let _ = std::fs::remove_file(path);
            }
        }
    }
}

fn run_illustrator_outlined(
    svg: &str,
    route: &str,
    format: OutlinedFormat,
    out_path: &str,
) -> SResult<ExportResult> {
    let destination = format.validate_destination(out_path)?;
    let parent = destination.parent().ok_or("Illustrator 导出路径缺少父目录")?;
    let doc = roxmltree::Document::parse(svg).map_err(|e| format!("SVG解析失败：{e}"))?;
    if doc.root_element().tag_name().name() != "svg" {
        return Err("Illustrator 导出输入不是 SVG".into());
    }
    if doc.descendants().any(|node| node.has_tag_name("text")) {
        let mut options = svg2pdf::usvg::Options::default();
        options.fontdb_mut().load_system_fonts();
        let error = verify_live_text_fonts(svg, &mut options)?;
        svg2pdf::usvg::Tree::from_str(svg, &options).map_err(|e| format!("SVG 文字预检失败：{e}"))?;
        if let Some(message) = error.lock().map_err(|_| "读取 SVG 字体预检结果失败")?.take() {
            return Err(message);
        };
    }
    if !detect_apps().illustrator {
        return Err("此转曲格式需要本机安装 Illustrator；可先导出 SVG".into());
    }
    let mut application_guard = ExportApplicationGuard::acquire("ai")?;
    let attempt = OutlinedAttempt {
        attempt: ExportAttempt::new_in(parent, "outlined.vbs", &format.script()?, svg)?,
        format,
    };
    let mut cmd = Command::new("cscript");
    cmd.arg("//nologo").arg(&attempt.attempt.script)
        .arg(&attempt.attempt.input).arg(attempt.output());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x08000000);
    }
    application_guard.run_script(cmd, Duration::from_secs(180))
        .map_err(|error| format!("转曲导出失败（Illustrator）：{error}"))?;
    let product = attempt.product()?;
    let mut file = std::fs::File::open(&product).map_err(|e| format!("读取转曲产物失败：{e}"))?;
    format.check_header(&mut file)?;
    let bytes = file.metadata().map_err(|e| format!("读取转曲产物大小失败：{e}"))?.len() as usize;
    drop(file);
    std::fs::rename(&product, destination).map_err(|e| format!("替换转曲交付件失败：{e}"))?;
    Ok(ExportResult { path: out_path.into(), bytes, format: route.into(), warning: None })
}

/// 独立矢量 PDF：拒绝会栅格化的滤镜/图片，避免“套壳 PDF”误当生产矢量。
/// 原生渲染导出不猜测字体或漏掉文字；文字候选须使用已验证的独立转曲副本。
fn reject_unverified_live_text(svg:&str)->SResult<()> {
    if svg.len()>64*1024*1024{return Err("SVG超过导出预算".into());}
    let doc=roxmltree::Document::parse(svg).map_err(|e|format!("SVG解析失败：{e}"))?;
    if doc.descendants().any(|n|n.is_element()&&["text","tspan"].contains(&n.tag_name().name())) {
        return Err("含可编辑文字的SVG请先导出文字转曲副本，再转PDF/PNG/EPS/CDR，避免缺字、字体替换或显示异常".into());
    }
    Ok(())
}
fn run_pdf(svg:&str,out_path:&str,w_mm:f64,h_mm:f64)->SResult<ExportResult>{
    let (bytes,warning)=pdf_bytes_from_svg(svg,w_mm,h_mm,false,false)?;
    std::fs::write(out_path,&bytes).map_err(|e|e.to_string())?;
    Ok(ExportResult{path:out_path.into(),bytes:bytes.len(),format:"pdf".into(),warning})
}
fn pdf_bytes_from_svg(svg:&str,w_mm:f64,h_mm:f64,allow_embedded_images:bool,allow_live_text:bool)->SResult<(Vec<u8>,Option<String>)>{
    if !allow_embedded_images && !allow_live_text { reject_unverified_live_text(svg)?; }
    else {
        if !allow_embedded_images && svg.len()>64*1024*1024{return Err("SVG超过导出预算".into());}
        let doc=roxmltree::Document::parse(svg).map_err(|e|format!("SVG解析失败：{e}"))?;
        for node in doc.descendants().filter(|n|n.is_element()) {
            if !allow_live_text && ["text","tspan"].contains(&node.tag_name().name()) { return Err("含可编辑文字的SVG请先转曲，再导出PDF".into()); }
            if node.tag_name().name()=="filter" || node.attributes().any(|a|a.name()=="filter" || (a.name()=="style" && a.value().split(';').any(|v|v.split(':').next().unwrap_or("").trim().eq_ignore_ascii_case("filter")))) {
                return Err("原位矢量 PDF 不接受滤镜，请先转为路径".into());
            }
            if node.tag_name().name()=="image" {
                let mut found=false;
                for attr in node.attributes().filter(|a|a.name()=="href") {
                    found=true;
                    if !attr.value().starts_with("data:image/png;base64,") && !attr.value().starts_with("data:image/jpeg;base64,") {
                        return Err("PDF图片仅允许内嵌PNG/JPEG的base64 data URL，不接受文件路径或外部链接".into());
                    }
                }
                if !found { return Err("PDF图片缺少内嵌PNG/JPEG的base64 data URL".into()); }
            }
        }
    }
    let lower=svg.to_lowercase();
    if (!allow_embedded_images&&lower.contains("<image"))||lower.contains("<filter")||lower.contains("filter="){return Err("纯矢量 PDF 不接受嵌入位图或滤镜，请先转为路径".into());}
    if !w_mm.is_finite()||!h_mm.is_finite()||w_mm<=0.||h_mm<=0.||w_mm>20000.||h_mm>20000.{return Err("导出尺寸必须在 0–20000 mm 之间".into());}
    let mut opts=svg2pdf::usvg::Options::default();opts.fontdb_mut().load_system_fonts();
    let font_error=if allow_live_text {Some(verify_live_text_fonts(svg,&mut opts)?)} else {None};
    opts.image_href_resolver.resolve_string=Box::new(|_,_|None);
    let tree=svg2pdf::usvg::Tree::from_str(svg,&opts).map_err(|e|format!("SVG 解析失败：{e}"))?;
    if let Some(error)=font_error.as_ref().and_then(|error|error.lock().unwrap().take()){return Err(error);}
    if (w_mm/h_mm-tree.size().width() as f64/tree.size().height() as f64).abs()>0.01{return Err("导出宽高比与矢量稿不一致，请保持原稿比例".into());}
    let dpi=(tree.size().width() as f64*25.4/w_mm) as f32;
    let (tree,warning)=match parts_layered_pdf(svg,&opts,dpi,allow_live_text){
        Ok(Some(bytes))=>return Ok((bytes,None)),
        Ok(None)=>(tree,None),
        Err(_)=>{
            // 只恢复图层增强阶段；输入和字体已验证，原生单层转换失败仍向上报错。
            // data-part-hidden 是图层元数据，to_pdf 不会识别，必须先删掉整个隐藏子树。
            let visible=parts_pdf_visible_svg(svg)?;
            let tree=svg2pdf::usvg::Tree::from_str(&visible,&opts).map_err(|e|format!("SVG 解析失败：{e}"))?;
            if let Some(error)=font_error.as_ref().and_then(|error|error.lock().unwrap().take()){return Err(error);}
            (tree,Some("本次 PDF 未生成图层，已按单层导出".into()))
        }
    };
    let bytes=svg2pdf::to_pdf(&tree,svg2pdf::ConversionOptions{embed_text:allow_live_text,..Default::default()},svg2pdf::PageOptions{dpi}).map_err(|e|format!("PDF 转换失败：{e}"))?;
    Ok((bytes,warning))
}
fn parts_pdf_visible_svg(svg:&str)->SResult<String>{
    let doc=roxmltree::Document::parse(svg).map_err(|e|format!("SVG解析失败：{e}"))?;
    let mut visible=String::with_capacity(svg.len());let mut cursor=0;
    for node in doc.descendants().filter(|n|n.is_element()&&n.attribute("data-part-hidden")==Some("true")){
        let range=node.range();
        // 文档顺序先遇到父节点；跳过已被隐藏父组的范围覆盖的后代，避免重复删除。
        if range.start<cursor{continue;}
        visible.push_str(&svg[cursor..range.start]);cursor=range.end;
    }
    visible.push_str(&svg[cursor..]);Ok(visible)
}

// 一个转换上下文收集全部字形；只包装 Form，不改字体、图片或压缩流。
struct PartsPdfLayer { name:String, hidden:bool, parent:Option<usize> }
struct PartsPdfUnit { svg:String, layers:Vec<usize>, id:String }
struct PartsPdfRaw<'a>(&'a [u8]);
impl pdf_writer::Primitive for PartsPdfRaw<'_> { fn write(self,buf:&mut Vec<u8>){buf.extend_from_slice(self.0);} }

fn parts_svg_tags<'a>(node:roxmltree::Node<'_, '_>,svg:&'a str)->(&'a str,&'a str){
    let source=&svg[node.range()];let mut quote=None;
    let end=source.char_indices().find_map(|(i,c)|{
        if let Some(q)=quote {if c==q{quote=None;}}else if c=='\''||c=='"'{quote=Some(c);}else if c=='>'{return Some(i+1);}None
    }).unwrap();
    (&source[..end],&source[source.rfind("</").unwrap_or(source.len())..])
}
fn parts_pdf_collect(node:roxmltree::Node<'_, '_>,svg:&str,ancestors:&mut Vec<(String,String)>,chain:&mut Vec<usize>,layers:&mut Vec<PartsPdfLayer>,units:&mut Vec<PartsPdfUnit>){
    if !node.is_element()||["title","desc","metadata","defs","style"].contains(&node.tag_name().name()){return;}
    let part=node.attribute("data-part");let group=node.attribute("data-part-group");
    let meta=part.or(group).map(|id|{
        let name=node.children().find(|n|n.is_element()&&n.tag_name().name()=="title").map(|n|n.descendants().filter_map(|c|c.text().filter(|_|c.is_text())).collect::<String>()).filter(|s|!s.is_empty()).unwrap_or_else(||id.into());
        let index=layers.len();layers.push(PartsPdfLayer{name,hidden:node.attribute("data-part-hidden")==Some("true"),parent:chain.last().copied()});chain.push(index);index
    });
    // 没有部件元数据的子树整体保留；有元数据的容器拆成同序 Form，保留祖先表现属性。
    let container=part.is_none()&&node.descendants().skip(1).any(|n|n.has_attribute("data-part")||n.has_attribute("data-part-group"));
    if group.is_some()||container {
        let (open,close)=parts_svg_tags(node,svg);ancestors.push((open.into(),close.into()));
        for child in node.children(){parts_pdf_collect(child,svg,ancestors,chain,layers,units);}
        ancestors.pop();
    }else{
        let mut content=String::new();for (open,_) in ancestors.iter(){content.push_str(open);}
        content.push_str(&svg[node.range()]);for (_,close) in ancestors.iter().rev(){content.push_str(close);}
        units.push(PartsPdfUnit{svg:content,layers:chain.clone(),id:String::new()});
    }
    if meta.is_some(){chain.pop();}
}
fn parts_pdf_find(bytes:&[u8],needle:&[u8])->Option<usize>{bytes.windows(needle.len()).position(|b|b==needle)}
#[cfg(test)]
thread_local! { static PARTS_PDF_FAIL_LAYERS: std::cell::Cell<bool> = const { std::cell::Cell::new(false) }; }
/// 仅解析当前 svg2pdf/pdf-writer 产生的 Chunk；按 /Length 跨过二进制，不按 endobj 猜边界。
fn parts_pdf_objects(chunk:&pdf_writer::Chunk)->SResult<Vec<(pdf_writer::Ref,&[u8])>>{
    #[cfg(test)]
    if PARTS_PDF_FAIL_LAYERS.with(|fail|fail.get()){return Err("测试注入：PDF图层对象结构不符".into());}
    let bytes=chunk.as_bytes();let mut cursor=0;let mut objects=Vec::new();
    for id in chunk.refs(){
        let header=format!("{} 0 obj\n",id.get());
        if !bytes[cursor..].starts_with(header.as_bytes()){return Err("PDF图层对象头无效".into());}
        let start=cursor+header.len();let rest=&bytes[start..];
        let endobj=parts_pdf_find(rest,b"\nendobj\n\n").ok_or("PDF图层对象未结束")?;
        let end=if let Some(stream)=parts_pdf_find(rest,b"\nstream\n").filter(|&s|s<endobj){
            let dict=std::str::from_utf8(&rest[..stream]).map_err(|_|"PDF图层字典无效")?;
            let length=dict.split("/Length ").nth(1).and_then(|s|s.split_whitespace().next()).and_then(|s|s.parse::<usize>().ok()).ok_or("PDF图层流缺少长度")?;
            let end=stream.checked_add(8).and_then(|s|s.checked_add(length)).ok_or("PDF图层流长度溢出")?;
            if !rest.get(end..).is_some_and(|s|s.starts_with(b"\nendstream\nendobj\n\n")){return Err("PDF图层流边界无效".into());}end+10
        }else{endobj};
        objects.push((id,&rest[..end]));cursor=start+end+9;
    }
    if cursor!=bytes.len(){return Err("PDF图层对象长度不一致".into());}Ok(objects)
}
fn parts_pdf_dict(bytes:&[u8])->SResult<&str>{
    std::str::from_utf8(&bytes[..parts_pdf_find(bytes,b"\nstream\n").unwrap_or(bytes.len())]).map_err(|_|"PDF图层字典无效".into())
}
fn parts_pdf_root_forms(dict:&str)->SResult<Vec<pdf_writer::Ref>>{
    let Some(tail)=dict.split("/XObject <<").nth(1) else{return Ok(Vec::new());};
    let tokens:Vec<_>=tail.split(">>").next().unwrap().split_whitespace().collect();let mut forms=Vec::new();
    for entry in tokens.chunks(4){
        if entry.len()!=4||entry[2]!="0"||entry[3]!="R"{return Err("PDF图层Form引用无效".into());}
        let index=entry[0].strip_prefix("/xo").and_then(|s|s.parse::<usize>().ok()).ok_or("PDF图层Form名称无效")?;
        let id=entry[1].parse::<i32>().ok().filter(|&n|n>0).ok_or("PDF图层Form编号无效")?;forms.push((index,pdf_writer::Ref::new(id)));
    }
    forms.sort_by_key(|&(index,_)|index);Ok(forms.into_iter().map(|(_,id)|id).collect())
}
// 外层隔离仅用于让 svg2pdf 生成 Form；移除额外透明合成与紧 BBox，避免边缘裁切和抗锯齿舍入。
fn parts_pdf_form_body(body:&[u8],width:f32,height:f32)->SResult<(Vec<u8>,[f32;4])>{
    let mut dict=parts_pdf_dict(body)?.to_string();
    let bbox:Vec<f32>=dict.split("/BBox [").nth(1).and_then(|s|s.split(']').next()).ok_or("PDF图层缺少边界")?.split_whitespace().map(|s|s.parse().map_err(|_|"PDF图层边界无效")).collect::<Result<_,_>>()?;
    if bbox.len()!=4{return Err("PDF图层边界无效".into());}
    let pad=width.max(height);let bounds=[bbox[0].min(0.)-pad,bbox[1].min(0.)-pad,bbox[2].max(width)+pad,bbox[3].max(height)+pad];
    let start=dict.find("/BBox [").unwrap();let end=start+dict[start..].find(']').unwrap()+1;
    dict.replace_range(start..end,&format!("/BBox [{} {} {} {}]",bounds[0],bounds[1],bounds[2],bounds[3]));
    if let Some(start)=dict.find("/Group <<"){let end=start+dict[start..].find(">>").ok_or("PDF图层透明组无效")?+2;dict.replace_range(start..end,"");}
    let original=parts_pdf_dict(body)?.len();let mut bytes=dict.into_bytes();bytes.extend_from_slice(&body[original..]);Ok((bytes,bounds))
}
fn parts_pdf_order(order:&mut pdf_writer::Array<'_>,layers:&[PartsPdfLayer],refs:&[pdf_writer::Ref],parent:Option<usize>){
    for (i,_) in layers.iter().enumerate().rev().filter(|(_,l)|l.parent==parent){
        order.item(refs[i]);
        if layers.iter().any(|l|l.parent==Some(i)){parts_pdf_order(&mut order.push().array(),layers,refs,Some(i));}
    }
}
fn parts_layered_pdf(svg:&str,opts:&svg2pdf::usvg::Options<'_>,dpi:f32,embed_text:bool)->SResult<Option<Vec<u8>>>{
    use pdf_writer::{Content,Finish,Name,Pdf,Rect,Ref,Str,TextStr};
    let doc=roxmltree::Document::parse(svg).map_err(|e|format!("SVG解析失败：{e}"))?;
    if !doc.descendants().any(|n|n.is_element()&&(n.has_attribute("data-part")||n.has_attribute("data-part-group"))){return Ok(None);}
    let root=doc.root_element();let mut layers=Vec::new();let mut units=Vec::new();let mut shared=String::new();
    for child in root.children().filter(|n|n.is_element()){
        if ["defs","style"].contains(&child.tag_name().name()){shared.push_str(&svg[child.range()]);}
        else{parts_pdf_collect(child,svg,&mut Vec::new(),&mut Vec::new(),&mut layers,&mut units);}
    }
    let mut prefix="__momo_pdf_unit_".to_string();while svg.contains(&prefix){prefix.push('_');}
    let (open,close)=parts_svg_tags(root,svg);let mut prepared=format!("{open}{shared}");
    for (i,unit) in units.iter_mut().enumerate(){
        unit.id=format!("{prefix}{i}");prepared.push_str(&format!("<g id=\"{}\" style=\"isolation:isolate\">{}</g>",unit.id,unit.svg));
    }prepared.push_str(close);
    let tree=svg2pdf::usvg::Tree::from_str(&prepared,opts).map_err(|e|format!("SVG 解析失败：{e}"))?;
    let (chunk,root_ref)=svg2pdf::to_chunk(&tree,svg2pdf::ConversionOptions{embed_text,..Default::default()}).map_err(|e|format!("PDF 转换失败：{e}"))?;
    let objects=parts_pdf_objects(&chunk)?;let root_object=objects.iter().find(|(id,_)|*id==root_ref).ok_or("PDF图层缺少根Form")?;
    let forms=parts_pdf_root_forms(parts_pdf_dict(root_object.1)?)?;
    let rendered:Vec<_>=units.iter().filter(|u|tree.node_by_id(&u.id).is_some()).collect();
    if forms.len()!=rendered.len(){return Err("PDF图层Form与部件数量不一致".into());}
    let mut alloc=Ref::new(chunk.refs().map(|id|id.get()).max().unwrap_or(0)+1);
    let catalog_ref=alloc.bump();let pages_ref=alloc.bump();let page_ref=alloc.bump();let content_ref=alloc.bump();
    let ocgs:Vec<_>=layers.iter().map(|_|alloc.bump()).collect();let mut wrappers=std::collections::HashMap::new();
    for (&form,unit) in forms.iter().zip(&rendered){if !unit.layers.is_empty(){wrappers.insert(form,(alloc.bump(),unit));}}
    let mut pdf=Pdf::new();let mut bounds=std::collections::HashMap::new();
    for &(id,body) in &objects{
        let actual=wrappers.get(&id).map(|&(actual,_)|actual).unwrap_or(id);
        if forms.contains(&id){let (bytes,bbox)=parts_pdf_form_body(body,tree.size().width(),tree.size().height())?;bounds.insert(id,bbox);pdf.indirect(actual).primitive(PartsPdfRaw(&bytes));}
        else if id==root_ref{
            // to_chunk 的默认单位方块 Matrix 有额外小数舍入；页面直接沿用旧 to_pdf 的 DPI 变换。
            let dict=parts_pdf_dict(body)?;let start=dict.find("/Matrix [").ok_or("PDF图层根Form缺少变换")?;let end=start+dict[start..].find(']').ok_or("PDF图层根Form变换无效")?+1;
            let mut bytes=body.to_vec();bytes.drain(start..end);pdf.indirect(actual).primitive(PartsPdfRaw(&bytes));
        }else{pdf.indirect(actual).primitive(PartsPdfRaw(body));}
    }
    for (&form,&(actual,unit)) in &wrappers{
        let bbox=bounds.get(&form).ok_or("PDF图层缺少部件边界")?;
        let mut content=Content::new();for &index in &unit.layers{content.begin_marked_content_with_properties(Name(b"OC")).properties_named(Name(format!("MC{index}").as_bytes()));}
        content.x_object(Name(b"Part"));for _ in &unit.layers{content.end_marked_content();}
        let bytes=content.finish();let mut wrapper=pdf.form_xobject(form,&bytes);wrapper.bbox(Rect::new(bbox[0],bbox[1],bbox[2],bbox[3]));
        let mut resources=wrapper.resources();resources.x_objects().pair(Name(b"Part"),actual);
        {let mut properties=resources.insert(Name(b"Properties")).dict();for &index in &unit.layers{properties.pair(Name(format!("MC{index}").as_bytes()),ocgs[index]);}}
        resources.finish();wrapper.finish();
    }
    for (layer,&id) in layers.iter().zip(&ocgs){
        let name:Vec<u8>=[0xfe,0xff].into_iter().chain(layer.name.encode_utf16().flat_map(u16::to_be_bytes)).collect();
        pdf.indirect(id).dict().pair(Name(b"Type"),Name(b"OCG")).pair(Name(b"Name"),Str(&name));
    }
    {let mut catalog=pdf.catalog(catalog_ref);catalog.pages(pages_ref);catalog.pair(Name(b"PageMode"),Name(b"UseOC"));
        let mut properties=catalog.insert(Name(b"OCProperties")).dict();properties.insert(Name(b"OCGs")).array().items(ocgs.iter().copied());
        let mut default=properties.insert(Name(b"D")).dict();default.pair(Name(b"BaseState"),Name(b"ON"));
        default.insert(Name(b"ON")).array().items(layers.iter().zip(&ocgs).filter(|(l,_)|!l.hidden).map(|(_,id)|*id));
        default.insert(Name(b"OFF")).array().items(layers.iter().zip(&ocgs).filter(|(l,_)|l.hidden).map(|(_,id)|*id));
        parts_pdf_order(&mut default.insert(Name(b"Order")).array(),&layers,&ocgs,None);
    }
    let ratio=72./dpi;let width=tree.size().width()*ratio;let height=tree.size().height()*ratio;
    pdf.pages(pages_ref).count(1).kids([page_ref]);
    {let mut page=pdf.page(page_ref);page.parent(pages_ref).media_box(Rect::new(0.,0.,width,height)).contents(content_ref);
        page.resources().x_objects().pair(Name(b"Sheet"),root_ref);
        let mut group=page.group();group.transparency().isolated(true).knockout(false);
        if let Some((id,_))=objects.iter().find(|(_,body)|parts_pdf_dict(body).is_ok_and(|d|d.contains("/N 3\n"))){group.color_space().icc_based(*id);}else{group.color_space().device_rgb();}
    }
    let mut content=Content::new();content.transform([ratio,0.,0.,ratio,0.,0.]).x_object(Name(b"Sheet"));pdf.stream(content_ref,&content.finish());
    pdf.document_info(alloc.bump()).producer(TextStr("svg2pdf"));Ok(Some(pdf.finish()))
}

fn installed_font_family(db:&svg2pdf::usvg::fontdb::Database,name:&str)->Option<String>{
    let key=name.to_lowercase();
    db.faces().flat_map(|face|face.families.iter()).find(|(family,_)|family.to_lowercase()==key).map(|(family,_)|family.clone())
}
/// 先核验每条声明；解析时只查询同族字体，禁止 usvg 默认衬线/缺字回退。
fn verify_live_text_fonts(svg:&str,opts:&mut svg2pdf::usvg::Options<'_>)->SResult<std::sync::Arc<std::sync::Mutex<Option<String>>>>{
    use svg2pdf::usvg::{fontdb,FontFamily};
    use std::sync::{Arc,Mutex};
    let doc=roxmltree::Document::parse(svg).map_err(|e|format!("SVG解析失败：{e}"))?;
    for node in doc.descendants().filter(|n|n.is_element()&&["text","tspan"].contains(&n.tag_name().name())){
        let declared=node.ancestors().filter(|n|n.is_element()).find_map(|n|{
            let inline=n.attribute("style").and_then(|style|style.split(';').rev().find_map(|entry|entry.split_once(':').filter(|(key,_)|key.trim().eq_ignore_ascii_case("font-family")).map(|(_,value)|value.trim())));
            inline.or_else(||n.attribute("font-family")).filter(|value|!["inherit","unset"].contains(&value.trim()))
        }).ok_or("文字缺少本机字体：未指定 font-family")?;
        let families=svgtypes::parse_font_families(declared).map_err(|_|format!("文字字体声明无效：{declared}"))?;
        let family=match families.first(){Some(FontFamily::Named(name))=>name.clone(),_=>declared.trim().into()};
        if installed_font_family(&opts.fontdb,&family).is_none(){return Err(format!("文字缺少本机字体：{family}，请安装同名字体后重试"));}
    }
    let error=Arc::new(Mutex::new(None));let selection_error=error.clone();
    opts.font_resolver.select_font=Box::new(move |font,db|{
        let name=match font.families().first(){Some(FontFamily::Named(name))=>name.clone(),other=>other.map(ToString::to_string).unwrap_or_default()};
        if let Some(family)=installed_font_family(db,&name){
            let families=[fontdb::Family::Name(&family)];
            if let Some(id)=db.query(&fontdb::Query{families:&families,weight:fontdb::Weight(font.weight()),style:font.style().into(),stretch:font.stretch().into()}){return Some(id);}
        }
        *selection_error.lock().unwrap()=Some(format!("文字缺少本机字体：{name}，不允许替换字体"));None
    });
    let fallback_error=error.clone();
    opts.font_resolver.select_fallback=Box::new(move |ch,used,db|{
        let name=used.first().and_then(|id|db.face(*id)).map(|face|face.post_script_name.as_str()).unwrap_or("未指定");
        *fallback_error.lock().unwrap()=Some(format!("字体 {name} 缺少字形「{ch}」，不允许替换字体"));None
    });
    Ok(error)
}

/// 大SVG经临时文件传入；先限大小再有界读取，原子替换保护已有成品。
pub fn parts_vector_pdf_from_path(svg_path:&str,out_path:&str,w_mm:f64,h_mm:f64,allow_embedded_images:bool,allow_live_text:bool)->SResult<ExportResult>{
    use std::io::{Read,Write};
    const LIMIT:u64=256*1024*1024;
    let file=std::fs::File::open(svg_path).map_err(|e|format!("打开SVG临时文件失败：{e}"))?;
    let meta=file.metadata().map_err(|e|format!("读取SVG文件大小失败：{e}"))?;
    if !meta.is_file(){return Err("SVG临时路径不是文件".into());}
    if meta.len()>LIMIT{return Err("SVG临时文件超过256MiB上限".into());}
    let mut input=Vec::new();file.take(LIMIT+1).read_to_end(&mut input).map_err(|e|format!("读取SVG临时文件失败：{e}"))?;
    if input.len() as u64>LIMIT{return Err("SVG临时文件超过256MiB上限".into());}
    let svg=std::str::from_utf8(&input).map_err(|e|format!("SVG不是有效UTF-8：{e}"))?;
    let (bytes,warning)=pdf_bytes_from_svg(svg,w_mm,h_mm,allow_embedded_images,allow_live_text)?;
    let path=std::path::Path::new(out_path);
    let mut temp_name=path.file_name().ok_or("PDF输出路径无效")?.to_os_string();
    temp_name.push(format!(".momo-pdf-{}-{}.tmp",std::process::id(),unique_nanos()));
    let temp_path=path.with_file_name(temp_name);
    let mut output=std::fs::OpenOptions::new().write(true).create_new(true).open(&temp_path).map_err(|e|format!("创建PDF临时文件失败：{e}"))?;
    let written=(||->std::io::Result<()>{output.write_all(&bytes)?;output.sync_all()})();drop(output);
    if let Err(error)=written.and_then(|_|std::fs::rename(&temp_path,path)){
        let cleanup=std::fs::remove_file(&temp_path);
        return Err(format!("写入或替换PDF失败：{}{}",error,cleanup.err().map(|e|format!("；清理临时文件失败：{e}")).unwrap_or_default()));
    }
    Ok(ExportResult{path:out_path.into(),bytes:bytes.len(),format:"pdf".into(),warning})
}
/// 从矢量曲线直接重新栅格化，不放大原图的马赛克。w_px 是用户指定的输出像素宽。
fn run_png(svg:&str,out_path:&str,w_px:u32)->SResult<ExportResult>{
    reject_unverified_live_text(svg)?;
    let mut opts=resvg::usvg::Options::default();opts.image_href_resolver.resolve_string=Box::new(|_,_|None);
    let tree=resvg::usvg::Tree::from_str(svg,&opts).map_err(|e|e.to_string())?;
    let scale=w_px as f32/tree.size().width();let h=(tree.size().height()*scale).round() as u32;
    if w_px<1||w_px>32768||h<1||h>32768||w_px as u64*h as u64>64_000_000{return Err("PNG 输出限制为 6400 万像素，请降低倍率".into());}
    let mut pix=resvg::tiny_skia::Pixmap::new(w_px,h).ok_or("无法分配输出画布")?;
    resvg::render(&tree,resvg::tiny_skia::Transform::from_scale(scale,scale),&mut pix.as_mut());
    pix.save_png(out_path).map_err(|e|e.to_string())?;let bytes=std::fs::metadata(out_path).map_err(|e|e.to_string())?.len() as usize;
    Ok(ExportResult{path:out_path.into(),bytes,format:"png".into(),warning:None})
}

fn unique_nanos() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

/* ---------------- EPS 独立导出（批次6，文档 §15：不依赖 AI/CDR 的印刷交换格式） ---------------- */

/// SVG → EPS：usvg 解析（组/变换已烘平到绝对坐标）→ PostScript 路径填充。
/// 降级约定（印刷应急通道，不是全保真转换器）：
/// 渐变/图案取首停止色当纯填充；无填充的描边路径以描边色填充；文字/位图跳过（计入日志）。
pub fn run_eps(svg: &str, out_path: &str) -> SResult<ExportResult> {
    reject_unverified_live_text(svg)?;
    let opt = resvg::usvg::Options::default();
    let tree =
        resvg::usvg::Tree::from_str(svg, &opt).map_err(|e| format!("解析 SVG 失败：{}", e))?;
    let size = tree.size();
    let (w, h) = (size.width().ceil().max(1.0), size.height().ceil().max(1.0));
    let mut ps = format!(
        "%!PS-Adobe-3.0 EPSF-3.0\n%%BoundingBox: 0 0 {} {}\n%%Creator: MOMO 智能画布\n%%EndComments\n",
        w as u32, h as u32
    );
    let mut skipped = 0u32;
    walk_eps(tree.root(), h, &mut ps, &mut skipped);
    ps.push_str("showpage\n%%EOF\n");
    std::fs::write(out_path, &ps).map_err(|e| format!("写 EPS 失败：{}", e))?;
    let meta = std::fs::metadata(out_path).map_err(|e| e.to_string())?;
    if skipped > 0 {
        eprintln!(
            "[EPS] 跳过 {} 个不支持的元素（文字/位图/无填充描边）",
            skipped
        );
    }
    Ok(ExportResult {
        path: out_path.to_string(),
        bytes: meta.len() as usize,
        format: "eps".to_string(),
        warning: None,
    })
}

fn paint_color(paint: &resvg::usvg::Paint) -> Option<(f32, f32, f32)> {
    use resvg::usvg::Paint;
    let c = match paint {
        Paint::Color(c) => *c,
        // 渐变降级：首停止色（文档约定「渐变降级为填充」）
        Paint::LinearGradient(lg) => lg.stops().first()?.color(),
        Paint::RadialGradient(rg) => rg.stops().first()?.color(),
        Paint::Pattern(_) => return None,
    };
    Some((
        c.red as f32 / 255.0,
        c.green as f32 / 255.0,
        c.blue as f32 / 255.0,
    ))
}

fn walk_eps(group: &resvg::usvg::Group, page_h: f32, ps: &mut String, skipped: &mut u32) {
    use resvg::usvg::Node;
    for node in group.children() {
        match node {
            Node::Group(sub) => walk_eps(sub, page_h, ps, skipped),
            Node::Path(p) => {
                if !p.is_visible() {
                    continue;
                }
                let Some((r, g, b)) = p
                    .fill()
                    .and_then(|f| paint_color(f.paint()))
                    .or_else(|| p.stroke().and_then(|s| paint_color(s.paint())))
                else {
                    *skipped += 1;
                    continue;
                };
                let t = p.abs_transform();
                // usvg 坐标 → EPS 坐标（y 轴翻转，原点左下）
                let map = move |x: f32, y: f32| -> (f32, f32) {
                    (
                        t.sx * x + t.kx * y + t.tx,
                        page_h - (t.ky * x + t.sy * y + t.ty),
                    )
                };
                ps.push_str(&format!(
                    "{:.3} {:.3} {:.3} setrgbcolor\nnewpath\n",
                    r, g, b
                ));
                let mut cur = (0f32, 0f32);
                for seg in p.data().segments() {
                    use resvg::usvg::tiny_skia_path::PathSegment;
                    match seg {
                        PathSegment::MoveTo(p0) => {
                            let (x, y) = map(p0.x, p0.y);
                            ps.push_str(&format!("{:.2} {:.2} moveto\n", x, y));
                            cur = (p0.x, p0.y);
                        }
                        PathSegment::LineTo(p0) => {
                            let (x, y) = map(p0.x, p0.y);
                            ps.push_str(&format!("{:.2} {:.2} lineto\n", x, y));
                            cur = (p0.x, p0.y);
                        }
                        PathSegment::QuadTo(p1, p2) => {
                            // PS 无二阶贝塞尔：升阶为三阶（c1 = P0 + 2/3(P1−P0)，c2 = P2 + 2/3(P1−P2)）
                            let c1 = (
                                cur.0 + 2.0 / 3.0 * (p1.x - cur.0),
                                cur.1 + 2.0 / 3.0 * (p1.y - cur.1),
                            );
                            let c2 = (
                                p2.x + 2.0 / 3.0 * (p1.x - p2.x),
                                p2.y + 2.0 / 3.0 * (p1.y - p2.y),
                            );
                            let (x1, y1) = map(c1.0, c1.1);
                            let (x2, y2) = map(c2.0, c2.1);
                            let (x3, y3) = map(p2.x, p2.y);
                            ps.push_str(&format!(
                                "{:.2} {:.2} {:.2} {:.2} {:.2} {:.2} curveto\n",
                                x1, y1, x2, y2, x3, y3
                            ));
                            cur = (p2.x, p2.y);
                        }
                        PathSegment::CubicTo(p1, p2, p3) => {
                            let (x1, y1) = map(p1.x, p1.y);
                            let (x2, y2) = map(p2.x, p2.y);
                            let (x3, y3) = map(p3.x, p3.y);
                            ps.push_str(&format!(
                                "{:.2} {:.2} {:.2} {:.2} {:.2} {:.2} curveto\n",
                                x1, y1, x2, y2, x3, y3
                            ));
                            cur = (p3.x, p3.y);
                        }
                        PathSegment::Close => ps.push_str("closepath\n"),
                    }
                }
                ps.push_str("fill\n");
            }
            _ => *skipped += 1, // 文字/位图：EPS 通道不支持
        }
    }
}

fn run_with_timeout(mut cmd: Command, timeout: Duration, interrupted: &mut bool) -> SResult<i32> {
    *interrupted = false;
    use std::io::Read;
    // 持续排空管道，但最多保留8KiB诊断，避免COM错误文本阻塞子进程或撑大错误状态。
    cmd.stdout(Stdio::null()).stderr(Stdio::piped());
    let mut child = cmd
        .spawn()
        .map_err(|e| format!("启动 cscript 失败：{}", e))?;
    let mut stderr = child.stderr.take().ok_or("无法读取 cscript 错误管道")?;
    let reader = std::thread::spawn(move || {
        let mut retained = Vec::new();
        let mut buffer = [0u8; 1024];
        loop {
            match stderr.read(&mut buffer) {
                Ok(0) | Err(_) => break,
                Ok(count) => {
                    let keep = count.min(8192 - retained.len());
                    retained.extend_from_slice(&buffer[..keep]);
                }
            }
        }
        retained
    });
    let deadline = Instant::now() + timeout;
    let result = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Ok(status.code().unwrap_or(-1)),
            Err(error) => break Err(format!("等待 cscript 失败：{}", error)),
            Ok(None) if Instant::now() >= deadline => {
                break Err(format!(
                    "导出超时（{}s），仅终止本次 cscript；目标软件未关闭，若COM调用阻塞请检查本次文档及原交互状态。",
                    timeout.as_secs_f64()
                ));
            }
            Ok(None) => std::thread::sleep(Duration::from_millis(20)),
        }
    };
    if result.is_err() {
        *interrupted = true;
        // 不使用taskkill /T，避免连带终止用户已有或由COM宿主创建的目标软件。
        let _ = child.kill();
        let _ = child.wait();
    }
    let diagnostic = script_diagnostic(&reader.join().unwrap_or_default());
    let suffix = if diagnostic.is_empty() {
        String::new()
    } else {
        format!("：{}", diagnostic)
    };
    match result {
        Ok(0) => Ok(0),
        Ok(code) => Err(format!("cscript 退出码 {}{}", code, suffix)),
        Err(error) => Err(format!("{}{}；本应用导出已保留占位。请先核验目标软件的任务、文档和交互状态，再重开MOMO后重试。", error, suffix)),
    }
}

fn script_diagnostic(bytes: &[u8]) -> String {
    // VBS将描述中的非ASCII字符写成JSON转义，避免系统ANSI代码页损坏真正的COM原因。
    String::from_utf8_lossy(bytes)
        .lines()
        .map(|line| {
            if let Some((prefix, description)) = line.split_once(" Description=") {
                if let Ok(decoded) = serde_json::from_str::<String>(description) {
                    return format!("{} Description={}", prefix, decoded);
                }
            }
            line.to_string()
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/* ---------------- 单测（只测不启动应用的部分）---------------- */
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn outlined_export_templates_outline_before_saving_and_restore_interaction() {
        for (format, expected_options) in [
            (OutlinedFormat::Pdf, &["Illustrator.PDFSaveOptions", "opt.PreserveEditability = False"][..]),
            (OutlinedFormat::Eps, &[
                "Illustrator.EPSSaveOptions",
                "opt.EmbedAllFonts = True",
                "opt.IncludeDocumentThumbnails = False",
                "opt.SaveMultipleArtboards = True",
                "opt.ArtboardRange = \"1\"",
            ][..]),
        ] {
            let script = format.script().unwrap();
            let save = script.find("doc.SaveAs dst, opt").unwrap();
            for step in [
                "src = WScript.Arguments(0)", "dst = WScript.Arguments(1)",
                "previousInteraction = app.UserInteractionLevel", "doc.TextFrames.Count",
                "frame.CreateOutline()", "Text frame remains",
            ].into_iter().chain(expected_options.iter().copied()) {
                assert!(script[..save].contains(step), "{step}");
            }
            let finish = &script[save..];
            assert!(finish.contains("FinishExport \"SaveAs\""));
            assert!(finish.contains("doc.Close aiDoNotSaveChanges"));
            assert!(finish.contains("app.UserInteractionLevel = previousInteraction"));
            assert!(finish.contains("Sub ReportError"));
            assert!(!script.contains("Illustrator.IllustratorSaveOptions"));
        }
    }

    #[test]
    fn outlined_export_headers_are_format_specific() {
        let pdf = b"%PDF-1.7";
        let eps = b"%!PS-Adobe-3.0 EPSF-3.0";
        assert!(OutlinedFormat::Pdf.check_header(&pdf[..]).is_ok());
        assert!(OutlinedFormat::Eps.check_header(&eps[..]).is_ok());
        assert!(OutlinedFormat::Pdf.check_header(&eps[..]).is_err());
        assert!(OutlinedFormat::Eps.check_header(&pdf[..]).is_err());
        assert!(OutlinedFormat::Pdf.check_header(&b"%PD"[..]).is_err());
        assert!(OutlinedFormat::Eps.check_header(&b"%!PS-Adobe"[..0]).is_err());
    }

    #[test]
    fn outlined_export_routes_and_windows_path_whitelist() {
        assert!(matches!(OutlinedFormat::from_route("pdf-outlined"), Some(OutlinedFormat::Pdf)));
        assert!(matches!(OutlinedFormat::from_route("eps-ai"), Some(OutlinedFormat::Eps)));
        for legacy in ["pdf", "eps", "ai", "cdr", "png", "eps-ai & calc"] {
            assert!(OutlinedFormat::from_route(legacy).is_none(), "{legacy}");
        }
        assert!(OutlinedFormat::Pdf.validate_destination(r"G:\交付 文件\file.PDF").is_ok());
        for invalid in [
            r"file.pdf", r"G:file.pdf", r"\file.pdf", r"\\host\share\file.pdf",
            r"\\?\G:\file.pdf", r"G:\draft\..\file.pdf", r"G:\NUL.pdf",
            r#"G:\draft\" & calc & ".pdf"#, r"G:\draft:stream\file.pdf",
            r"G:\file.pdf ", r"G:\file.eps",
        ] {
            assert!(run("<svg/>", "pdf-outlined", invalid, 10.0, 10.0).is_err(), "{invalid}");
        }
        assert!(run("<svg/>", "eps-ai", r"G:\file.pdf", 10.0, 10.0).is_err());
    }

    #[test]
    fn outlined_export_eps_selects_single_artboard_and_cleans_staging() {
        let directory = ExportDirectoryFixture::new();
        let attempt = OutlinedAttempt {
            attempt: ExportAttempt::new_in(&directory.0, "export.vbs", "", "<svg/>").unwrap(),
            format: OutlinedFormat::Eps,
        };
        assert!(attempt.product().is_err());
        let main = attempt.output();
        let artboard = main.with_file_name("output-01.eps");
        std::fs::write(&main, b"%!PS-Adobe main").unwrap();
        assert_eq!(attempt.product().unwrap(), main);
        std::fs::write(&artboard, b"%!PS-Adobe artboard").unwrap();
        assert_eq!(attempt.product().unwrap(), artboard);
        std::fs::write(main.with_file_name("output-02.eps"), b"%!PS-Adobe extra").unwrap();
        assert!(attempt.product().is_err());
        drop(attempt);
        assert_eq!(directory.count(), 0);
    }

    struct ExportDirectoryFixture(std::path::PathBuf);
    impl ExportDirectoryFixture {
        fn new() -> Self {
            let directory = std::env::temp_dir().join(format!(
                "momo-export-directory-test-{}-{}",
                std::process::id(),
                unique_nanos()
            ));
            std::fs::create_dir(&directory).unwrap();
            Self(directory)
        }
        fn count(&self) -> usize {
            std::fs::read_dir(&self.0).unwrap().count()
        }
    }
    impl Drop for ExportDirectoryFixture {
        fn drop(&mut self) {
            // 测试产物只删直接文件，不递归；attempt必须自己回收目录。
            for entry in std::fs::read_dir(&self.0).unwrap() {
                let entry = entry.unwrap();
                if entry.file_type().unwrap().is_file() {
                    let _ = std::fs::remove_file(entry.path());
                }
            }
            std::fs::remove_dir(&self.0).unwrap();
        }
    }
    #[test]
    fn concurrent_attempt_cleanup_keeps_other_attempt_files() {
        let directory = ExportDirectoryFixture::new();
        let parent = directory.0.clone();
        let ready = std::sync::Arc::new(std::sync::Barrier::new(2));
        let worker_ready = ready.clone();
        let (tx, rx) = std::sync::mpsc::channel();
        let worker = std::thread::spawn(move || {
            let a = ExportAttempt::new_in(&parent, "export.vbs", "script A", "input A").unwrap();
            worker_ready.wait();
            drop(a);
            tx.send(()).unwrap();
        });
        let b = ExportAttempt::new_in(&directory.0, "export.vbs", "script B", "input B").unwrap();
        ready.wait();
        rx.recv().unwrap();
        worker.join().unwrap();
        assert_eq!(std::fs::read_to_string(&b.script).unwrap(), "script B");
        assert_eq!(std::fs::read_to_string(&b.input).unwrap(), "input B");
        assert_eq!(directory.count(), 1);
        drop(b);
        assert_eq!(directory.count(), 0);
    }
    #[test]
    fn attempt_partial_write_failure_only_cleans_own_files() {
        let directory = ExportDirectoryFixture::new();
        let retained =
            ExportAttempt::new_in(&directory.0, "export.vbs", "retained", "retained input")
                .unwrap();
        // 第一个写入成功，第二个create_new碰到同名文件而失败，必须回收部分产物。
        assert!(ExportAttempt::new_in(&directory.0, "input.svg", "partial", "input").is_err());
        assert_eq!(directory.count(), 1);
        assert_eq!(
            std::fs::read_to_string(&retained.script).unwrap(),
            "retained"
        );
        assert_eq!(
            std::fs::read_to_string(&retained.input).unwrap(),
            "retained input"
        );
        // 首次写脚本失败也不能遗留空attempt目录。
        assert!(ExportAttempt::new_in(&directory.0, "missing/export.vbs", "x", "x").is_err());
        assert_eq!(directory.count(), 1);
        drop(retained);
        assert_eq!(directory.count(), 0);
    }
    #[test]
    fn application_guard_rejects_same_app_allows_other_app_and_releases_on_errors() {
        let ai = ExportApplicationGuard::acquire("ai").unwrap();
        let busy = match ExportApplicationGuard::acquire("ai") {
            Err(error) => error,
            Ok(_) => panic!("同一目标应用不应同时进入第二个导出"),
        };
        assert!(busy.contains("Illustrator") && busy.contains("正在导出"));
        let cdr = ExportApplicationGuard::acquire("cdr").unwrap();
        assert!(ExportApplicationGuard::acquire("cdr").is_err());
        // 两个COM目标都忙时，现有独立PDF/PNG/EPS仍实际成功，不占应用guard。
        let directory = ExportDirectoryFixture::new();
        let svg = r#"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path d="M0 0H40V20H0Z" fill="red"/></svg>"#;
        for format in ["pdf", "png", "eps"] {
            let path = directory.0.join(format!("independent.{format}"));
            let result = run(svg, format, path.to_str().unwrap(), 10., 5.).unwrap();
            assert!(result.bytes > 0);
        }
        // 实际CDR字体导入存在中文显示异常：拒绝须早于COM占位和临时文件。
        let live = r#"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><text x="0" y="12">MOMO 中文</text></svg>"#;
        let blocked = directory.0.join("live-text.cdr");
        let cdr_error = run(live, "cdr", blocked.to_str().unwrap(), 10., 5.).err().expect("必须拒绝CDR文字");
        assert!(cdr_error.contains("转曲"), "CDR文字须先拒绝，不能先进入应用占位：{cdr_error}");
        assert!(!blocked.exists());
        // 同一helper不应误封AI；两项都会在已持有的guard处返回busy，不触发COM。
        assert!(run(live,"ai",blocked.to_str().unwrap(),10.,5.).err().expect("应用已有任务须返回busy").contains("正在导出"));
        assert!(run(svg,"cdr",blocked.to_str().unwrap(),10.,5.).err().expect("应用已有任务须返回busy").contains("正在导出"));
        drop(ai);
        drop(cdr);
        assert!(ExportApplicationGuard::acquire("ai").is_ok());
        assert!(ExportApplicationGuard::acquire("cdr").is_ok());
        let result = (|| -> SResult<()> {
            let _guard = ExportApplicationGuard::acquire("ai")?;
            // 模拟真实临时输入写入失败的提前返回路径。
            let _attempt = ExportAttempt::new_in(&directory.0, "input.svg", "partial", "input")?;
            Ok(())
        })();
        assert!(result.is_err());
        assert!(ExportApplicationGuard::acquire("ai").is_ok());
        assert!(ExportApplicationGuard::acquire("cdr").is_ok());
    }

    #[test]
    fn interrupted_script_keeps_only_own_app_guard_until_restart() {
        static OWN_FLAG: AtomicU8 = AtomicU8::new(0);
        static OTHER_FLAG: AtomicU8 = AtomicU8::new(0);
        let mut guard = ExportApplicationGuard::acquire_for(&OWN_FLAG, "测试应用A").unwrap();
        let (cmd, _fixture) = export_script("WScript.Sleep 30000");
        let started = Instant::now();
        let error = guard
            .run_script(cmd, Duration::from_millis(200))
            .unwrap_err();
        drop(guard);
        assert!(
            ExportApplicationGuard::acquire_for(&OWN_FLAG, "测试应用A").is_err(),
            "脚本中断后不能把应用当作已空闲"
        );
        let retry_error = match ExportApplicationGuard::acquire_for(&OWN_FLAG, "测试应用A") {
            Err(e) => e,
            Ok(_) => panic!("中断占位必须持续到进程重开"),
        };
        for message in [&error, &retry_error] {
            assert!(
                message.contains("核验")
                    && message.contains("文档")
                    && message.contains("交互状态")
                    && message.contains("重开MOMO"),
                "{message}"
            );
        }
        assert!(started.elapsed() < Duration::from_secs(3));
        let other = ExportApplicationGuard::acquire_for(&OTHER_FLAG, "测试应用B").unwrap();
        let directory = ExportDirectoryFixture::new();
        let svg = r#"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><path d="M0 0H40V20H0Z" fill="red"/></svg>"#;
        for format in ["pdf", "png", "eps"] {
            let path = directory.0.join(format!("after-interruption.{format}"));
            assert!(
                run(svg, format, path.to_str().unwrap(), 10., 5.)
                    .unwrap()
                    .bytes
                    > 0
            );
        }
        drop(other);
        assert!(ExportApplicationGuard::acquire_for(&OTHER_FLAG, "测试应用B").is_ok());
    }
    #[test]
    fn completed_scripts_release_app_guard_on_success_and_ordinary_error() {
        static OWN_FLAG: AtomicU8 = AtomicU8::new(0);
        for (script, success) in [
            ("WScript.Quit 0", true),
            (
                "WScript.StdErr.WriteLine \"SaveAs denied\"\nWScript.Quit 5",
                false,
            ),
        ] {
            let mut guard = ExportApplicationGuard::acquire_for(&OWN_FLAG, "测试应用").unwrap();
            let (cmd, _fixture) = export_script(script);
            let result = guard.run_script(cmd, Duration::from_secs(3));
            assert_eq!(result.is_ok(), success);
            drop(guard);
            assert!(
                ExportApplicationGuard::acquire_for(&OWN_FLAG, "测试应用").is_ok(),
                "正常结束和已完成清理的脚本错误不能永久占位"
            );
        }
    }

    struct ExportScriptFixture(std::path::PathBuf);
    impl Drop for ExportScriptFixture {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }
    fn export_script(body: &str) -> (Command, ExportScriptFixture) {
        let path = std::env::temp_dir().join(format!(
            "momo-export-test-{}-{}.vbs",
            std::process::id(),
            unique_nanos()
        ));
        std::fs::write(&path, body).unwrap();
        let mut cmd = Command::new("cscript.exe");
        cmd.args(["//nologo"]).arg(&path);
        cmd.stdout(Stdio::null()).stderr(Stdio::piped());
        (cmd, ExportScriptFixture(path))
    }
    #[test]
    fn script_failure_keeps_exit_code_and_unicode_com_cause() {
        let (cmd, _fixture) = export_script(
            r#"WScript.StdErr.WriteLine "SaveAs Err.Number=70 Description=""\u62D2\u7EDD\u4FDD\u5B58"""
WScript.Quit 5"#,
        );
        let error = run_with_timeout(cmd, Duration::from_secs(3), &mut false).unwrap_err();
        assert!(
            error.contains("5") && error.contains("SaveAs") && error.contains("70"),
            "{error}"
        );
        assert!(error.contains("拒绝保存"), "{error}");
    }
    #[test]
    fn script_large_stderr_is_drained_but_retained_diagnostic_is_bounded() {
        let (cmd, _fixture) = export_script(
            r#"WScript.StdErr.WriteLine "Import Err.Number=6110 Description=""actual import denied"""
WScript.StdErr.Write String(200000, "x")
WScript.Quit 5"#,
        );
        let started = Instant::now();
        let error = run_with_timeout(cmd, Duration::from_secs(3), &mut false).unwrap_err();
        assert!(
            error.contains("Import") && error.contains("actual import denied"),
            "{error}"
        );
        assert!(error.len() < 9000, "diagnostic bytes={}", error.len());
        assert!(started.elapsed() < Duration::from_secs(3));
    }
    #[test]
    fn script_timeout_is_error_and_only_owns_script_process() {
        let (cmd, _fixture) = export_script("WScript.Sleep 30000");
        let started = Instant::now();
        let error = run_with_timeout(cmd, Duration::from_millis(200), &mut false).unwrap_err();
        assert!(
            error.contains("超时") && error.contains("仅终止本次 cscript"),
            "{error}"
        );
        assert!(started.elapsed() < Duration::from_secs(3));
    }
    #[test]
    fn independent_pdf_keeps_paths_and_mm(){
        let svg=r#"<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200" viewBox="0 0 400 200"><path d="M10 10H390V190H10Z" fill="red"/></svg>"#;
        let fixture=ExportDirectoryFixture::new();let dir=fixture.0.to_string_lossy();
        let pdf=format!("{dir}/平面拆件.pdf");run_pdf(svg,&pdf,200.,100.).unwrap();
        let bytes=std::fs::read(&pdf).unwrap();let text=String::from_utf8_lossy(&bytes);assert!(text.starts_with("%PDF"));assert!(!text.contains("/Subtype /Image"));assert!(text.contains("/MediaBox"));
        let png=format!("{dir}/平面拆件-4x.png");run_png(svg,&png,1600).unwrap();let img=image::open(png).unwrap();assert_eq!((img.width(),img.height()),(1600,800));
        assert!(run_png(svg,"unused.png",32000).is_err());assert!(run_pdf(svg,"unused.pdf",200.,500.).is_err());
    }
    #[test]
    fn live_text_requires_verified_outline_copy_for_native_render_exports(){
        let svg=r##"<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><text font-family="MOMO-MISSING-FONT" font-size="12">AB</text></svg>"##;
        let dir=ExportDirectoryFixture::new();
        let png=dir.0.join("out.png");let pdf=dir.0.join("out.pdf");let eps=dir.0.join("out.eps");
        let results=[run_png(svg,png.to_str().unwrap(),40),run_pdf(svg,pdf.to_str().unwrap(),10.,5.),run_eps(svg,eps.to_str().unwrap())];
        for result in results{assert!(matches!(result,Err(e) if e.contains("文字")&&e.contains("转曲")));}
        assert!(!png.exists()&&!pdf.exists()&&!eps.exists());
    }
    #[test]fn pdf_rejects_raster_and_filters(){assert!(run_pdf("<svg><image href='x'/></svg>","unused.pdf",1.,1.).is_err());assert!(run_pdf("<svg><filter/></svg>","unused.pdf",1.,1.).is_err());}

    #[test]
    fn vbs_scripts_present() {
        assert!(SVG2AI_VBS.contains("IllustratorSaveOptions") && SVG2AI_VBS.contains("SaveAs"));
        assert!(
            SVG2CDR_VBS.contains("CreateDocument")
                && SVG2CDR_VBS.contains("1345")
                && SVG2CDR_VBS.contains("1795")
        );
        assert!(
            SVG2PDF_VBS.contains("PDFSaveOptions"),
            "PDF 脚本应含 PDFSaveOptions"
        );
    }

    #[test]
    fn eps_export_writes_postscript() {
        // 独立 EPS：红色矩形 path + 渐变圆（降级首停止色），校验 PS 头/颜色/路径命令
        let svg = "<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100\" height=\"80\">\
            <defs><linearGradient id=\"g1\"><stop offset=\"0\" stop-color=\"#00ff00\"/><stop offset=\"1\" stop-color=\"#0000ff\"/></linearGradient></defs>\
            <path d=\"M10 10 L90 10 L90 70 L10 70 Z\" fill=\"#dc1e1e\"/>\
            <circle cx=\"50\" cy=\"40\" r=\"20\" fill=\"url(#g1)\"/></svg>";
        let out = format!("{}/eps_test.eps", env!("OUT_DIR"));
        let r = run_eps(svg, &out).expect("EPS 导出应成功");
        let ps = std::fs::read_to_string(&out).unwrap();
        assert!(ps.starts_with("%!PS-Adobe-3.0 EPSF-3.0"), "应为 EPS 文件头");
        assert!(
            ps.contains("%%BoundingBox: 0 0 100 80"),
            "应有正确 BoundingBox"
        );
        assert!(
            ps.contains("0.863 0.118 0.118 setrgbcolor"),
            "应含矩形红色：{}",
            &ps[..ps.len().min(600)]
        );
        assert!(
            ps.contains("0.000 1.000 0.000 setrgbcolor"),
            "渐变应降级为首停止色（绿）"
        );
        assert!(
            ps.contains("lineto") && ps.contains("curveto") && ps.contains("fill"),
            "应有路径命令与填充"
        );
        assert!(ps.ends_with("%%EOF\n"), "应以 %%EOF 收尾");
        assert!(r.bytes > 100, "EPS 不应为空壳");
        eprintln!("EPS 导出：{} 字节", r.bytes);
    }

    #[test]
    fn detect_apps_runs() {
        // 不断言结果（CI 可能没装），只保证 reg query 不 panic、返回结构合法
        let s = detect_apps();
        let _ = s.illustrator;
        let _ = s.coreldraw;
    }
}
#[cfg(test)]
mod parts_pdf_tests {
    use super::*;
    struct PdfDir(std::path::PathBuf);
    impl PdfDir { fn new() -> Self { let path=std::env::temp_dir().join(format!("momo-parts-pdf-{}-{}",std::process::id(),unique_nanos()));std::fs::create_dir(&path).unwrap();Self(path) } }
    impl Drop for PdfDir { fn drop(&mut self) { for entry in std::fs::read_dir(&self.0).unwrap() { std::fs::remove_file(entry.unwrap().path()).unwrap(); } std::fs::remove_dir(&self.0).unwrap(); } }
    use base64::Engine;
    const VECTOR: &str = r##"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480" viewBox="0 0 800 480"><path d="M80 96H320V296H80Z" fill="#168447"/><circle cx="580" cy="244" r="80" fill="#285ac8"/></svg>"##;
    fn image_svg(href: &str, attribute: &str) -> String {
        format!(r#"<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="800" height="480"><image x="10" y="20" width="120" height="100" {attribute}="{href}"/></svg>"#)
    }
    fn png_url() -> String {
        let mut png=std::io::Cursor::new(Vec::new());
        image::RgbaImage::from_pixel(2,2,image::Rgba([22,132,71,255])).write_to(&mut png,image::ImageFormat::Png).unwrap();
        format!("data:image/png;base64,{}",base64::engine::general_purpose::STANDARD.encode(png.into_inner()))
    }
    fn page_size(bytes: &[u8]) -> Vec<f64> {
        let text=String::from_utf8_lossy(bytes);let tail=text.split("/MediaBox").nth(1).expect("PDF页面框");
        tail.split('[').nth(1).unwrap().split(']').next().unwrap().split_whitespace().map(|n|n.parse().unwrap()).collect()
    }
    #[test]
    fn export_parts_pdf_vector_page_mm() {
        let (bytes,_)=pdf_bytes_from_svg(VECTOR,800./300.*25.4,480./300.*25.4,false,false).unwrap();
        assert!(bytes.starts_with(b"%PDF"));let page=page_size(&bytes);
        assert!((page[2]-192.).abs()<=0.5&&(page[3]-115.2).abs()<=0.5);
        assert!(!String::from_utf8_lossy(&bytes).contains("/Subtype /Image"));
    }

    #[test]
    fn export_parts_pdf_layers_have_hierarchy_names_and_default_off() {
        let svg=r##"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480"><rect width="800" height="480" fill="#fff"/><g data-part-group="group"><title>秋日组</title><g data-part="board"><title>底板</title><rect x="20" y="30" width="200" height="100" fill="#168447"/></g><g data-part="hidden" data-part-hidden="true"><title>隐藏图层</title><circle cx="300" cy="200" r="50" fill="#285ac8"/></g></g><g data-part="empty"><title>空图层</title></g></svg>"##;
        let (bytes,warning)=pdf_bytes_from_svg(svg,80.,48.,false,false).unwrap();let pdf=String::from_utf8_lossy(&bytes);
        assert!(warning.is_none(),"正常分层导出没有回退提示");
        assert!(pdf.contains("/OCProperties"),"必须生成可选内容组");
        assert_eq!(pdf.matches("/Type /OCG").count(),4,"组、底板、隐藏层及空层都保留");
        let mut ids=Vec::new();
        for name in ["秋日组","底板","隐藏图层","空图层"] {
            let hex=format!("<FEFF{}>",name.encode_utf16().map(|c|format!("{c:04X}")).collect::<String>());
            assert!(pdf.contains(&hex),"名称必须用 UTF-16BE：{name}");
            let prefix=&pdf[..pdf.find(&hex).unwrap()];
            ids.push(prefix.rsplit_once(" 0 obj\n").unwrap().0.split_whitespace().last().unwrap().parse::<i32>().unwrap());
        }
        let compact: String=pdf.chars().filter(|c|!c.is_whitespace()).collect();
        assert!(compact.contains(&format!("/Order[{}0R{}0R[{}0R{}0R]]",ids[3],ids[0],ids[2],ids[1])),"图层面板按顶到底显示组与子层");
        assert!(compact.contains(&format!("/OFF[{}0R]",ids[2])),"只关闭隐藏图层");
        assert!(pdf.contains("/OC /MC"),"内容必须关联 OCG");
        assert_eq!(page_size(&bytes),page_size(&pdf_bytes_from_svg(VECTOR,80.,48.,false,false).unwrap().0));
    }
    #[test]
    fn export_parts_pdf_layered_text_shares_subset_and_tounicode() {
        let Some(family)=chinese_system_family() else {return;};
        let svg=format!(r#"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480"><g data-part-group="text"><title>文字组</title><g data-part="a"><title>奔跑</title><text x="20" y="60" font-family="{family}" font-size="48">奔跑</text></g><g data-part="b" data-part-hidden="true"><title>新程</title><text x="20" y="120" font-family="{family}" font-size="48">新程</text></g></g></svg>"#);
        let (bytes,_)=pdf_bytes_from_svg(&svg,80.,48.,false,true).unwrap();let pdf=String::from_utf8_lossy(&bytes);
        assert_eq!(pdf.matches("/Type /OCG").count(),3);
        assert_eq!(pdf.matches("/ToUnicode").count(),1,"各层共享字符映射");
        assert_eq!(pdf.matches("/FontFile2").count(),1,"各层不能重复嵌入字体子集");
        assert!(!pdf.contains("/Subtype /Image"));
    }
    #[test]
    fn export_parts_pdf_layered_missing_glyph_keeps_error_format() {
        let plain=live_svg("Arial");let layered=plain.replace("<text ","<g data-part=\"a\"><title>缺字图层</title><text ").replace("</svg>","</g></svg>");
        let expected=pdf_bytes_from_svg(&plain,80.,48.,false,true).unwrap_err();
        assert!(expected.starts_with("字体 ")&&expected.contains(" 缺少字形「")&&expected.ends_with("」，不允许替换字体"),"{expected}");
        assert_eq!(pdf_bytes_from_svg(&layered,80.,48.,false,true).unwrap_err(),expected);
    }
    fn with_layer_failure<T>(run:impl FnOnce()->T)->T {
        struct Reset(bool);
        impl Drop for Reset { fn drop(&mut self){PARTS_PDF_FAIL_LAYERS.with(|fail|fail.set(self.0));} }
        let _reset=Reset(PARTS_PDF_FAIL_LAYERS.with(|fail|fail.replace(true)));
        run()
    }
    #[test]
    fn export_parts_pdf_layer_failure_falls_back_to_visible_content() {
        let visible=r##"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480"><rect width="800" height="480" fill="#eee"/><g data-part="visible"><text x="20" y="80" font-family="Arial" font-size="32">VISIBLE</text></g></svg>"##;
        let hidden=r##"<g data-part="hidden" data-part-hidden="true"><title>隐藏文字</title><rect width="800" height="480" fill="red"/><text x="20" y="160" font-family="Arial" font-size="32">HIDDEN</text><g data-part-hidden="true"><circle cx="400" cy="200" r="150"/></g></g><g data-part-group="parent" data-part-hidden="true"><g data-part="child"><text x="20" y="240" font-family="Arial" font-size="32">HIDDENCHILD</text></g></g>"##;
        let svg=visible.replace("</svg>",&format!("{hidden}</svg>"));
        let plain=visible.replace(" data-part=\"visible\"","");
        let (expected,warning)=pdf_bytes_from_svg(&plain,80.,48.,false,true).unwrap();assert!(warning.is_none());
        let dir=PdfDir::new();let input=dir.0.join("hidden.svg");let output=dir.0.join("fallback.pdf");std::fs::write(&input,svg).unwrap();
        let result=with_layer_failure(||parts_vector_pdf_from_path(input.to_str().unwrap(),output.to_str().unwrap(),80.,48.,false,true)).unwrap_or_else(|e|panic!("图层增强失败仍应导出：{e}"));
        // 与仅含可见内容的原转换逐字节相同，隐藏图形、文字及其字体子集都不能进入文件。
        assert_eq!(std::fs::read(&output).unwrap(),expected);
        assert_eq!(serde_json::to_value(result).unwrap()["warning"],"本次 PDF 未生成图层，已按单层导出");
    }
    #[test]
    fn export_parts_pdf_layer_failure_preserves_font_errors() {
        let missing=live_svg("Arial").replace("<text ","<g data-part=\"missing\"><text ").replace("</svg>","</g></svg>");
        let expected=pdf_bytes_from_svg(&missing,80.,48.,false,true).unwrap_err();
        assert!(expected.contains(" 缺少字形「")&&expected.ends_with("」，不允许替换字体"));
        assert_eq!(with_layer_failure(||pdf_bytes_from_svg(&missing,80.,48.,false,true)).unwrap_err(),expected);
        let unknown=live_svg("MOMO-Missing-Font-For-P13");
        assert!(with_layer_failure(||pdf_bytes_from_svg(&unknown,80.,48.,false,true)).unwrap_err().contains("文字缺少本机字体"));
    }
    #[test]
    fn export_parts_pdf_layer_failure_preserves_conversion_errors_and_existing_file() {
        // 格式和 PNG 头合法，但 IDAT 已损坏；usvg 可解析，svg2pdf 两种转换都必须拒绝。
        let mut png=base64::engine::general_purpose::STANDARD.decode(png_url().split(',').nth(1).unwrap()).unwrap();
        let idat=png.windows(4).position(|bytes|bytes==b"IDAT").unwrap();png[idat+4]^=0xff;
        let svg=image_svg(&format!("data:image/png;base64,{}",base64::engine::general_purpose::STANDARD.encode(png)),"href").replace("<image ","<g data-part=\"invalid-image\"><image ").replace("</svg>","</g></svg>");
        let expected=pdf_bytes_from_svg(&svg,80.,48.,true,false).unwrap_err();assert!(expected.starts_with("PDF 转换失败："),"{expected}");
        assert_eq!(with_layer_failure(||pdf_bytes_from_svg(&svg,80.,48.,true,false)).unwrap_err(),expected);
        let dir=PdfDir::new();let input=dir.0.join("invalid.svg");let output=dir.0.join("previous.pdf");
        std::fs::write(&input,svg).unwrap();std::fs::write(&output,b"previous").unwrap();
        assert!(with_layer_failure(||parts_vector_pdf_from_path(input.to_str().unwrap(),output.to_str().unwrap(),80.,48.,true,false)).is_err());
        assert_eq!(std::fs::read(output).unwrap(),b"previous");
    }
    #[test]
    #[ignore]
    fn export_parts_pdf_fallback_samples() {
        // 仅显式离线验收时写入调用者指定的 G 盘缓存；强制失败点不会编译进产品。
        let manifest=std::env::var("MOMO_QA_PDF_CASES").expect("请指定退回样例清单");
        let cases:serde_json::Value=serde_json::from_slice(&std::fs::read(manifest).unwrap()).unwrap();
        with_layer_failure(||for case in cases.as_array().unwrap(){
            let svg=case["svg"].as_str().unwrap();let pdf=case["pdf"].as_str().unwrap();
            let result=parts_vector_pdf_from_path(svg,pdf,case["wMm"].as_f64().unwrap(),case["hMm"].as_f64().unwrap(),case["images"].as_bool().unwrap_or(true),case["text"].as_bool().unwrap_or(true));
            if let Some(expected)=case["error"].as_str(){let error=result.err().expect("应保留原转换错误");assert!(error.contains(expected),"{error}");std::fs::write(format!("{pdf}.error.txt"),error).unwrap();}
            else{let result=result.unwrap_or_else(|e|panic!("{svg}: {e}"));assert!(result.warning.is_some());std::fs::write(format!("{pdf}.result.json"),serde_json::to_vec(&result).unwrap()).unwrap();}
        });
    }
    fn chinese_system_family() -> Option<String> {
        let mut db=svg2pdf::usvg::fontdb::Database::new();db.load_system_fonts();
        for name in ["Microsoft YaHei","SimHei"] {
            if db.faces().any(|f|f.families.iter().any(|(family,_)|family==name)){return Some(name.into());}
        }
        eprintln!("跳过中文原生文字测试：本机未安装 Microsoft YaHei 或 SimHei");None
    }
    fn live_svg(family:&str) -> String {
        format!(r#"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480"><text x="100" y="120" font-family="{family}" font-size="48"><tspan>奔跑</tspan></text></svg>"#)
    }
    #[test]
    fn export_parts_pdf_live_text_embeds_chinese_font_and_tounicode() {
        let Some(family)=chinese_system_family() else {return;};
        let (bytes,_)=pdf_bytes_from_svg(&live_svg(&family),80.,48.,false,true).expect("原生中文字应可导出");
        let pdf=String::from_utf8_lossy(&bytes);
        assert!(pdf.contains("/FontFile2")||pdf.contains("/FontFile3")||pdf.contains("/CIDFont"),"应嵌入字体子集");
        assert!(pdf.contains("/ToUnicode"),"中文必须可选择、可搜索");
        assert!(!pdf.contains("/Subtype /Image"),"原生字不能渲染成图片");
    }
    #[test]
    fn export_parts_pdf_vertical_tspans_keep_live_chinese_text() {
        let Some(family)=chinese_system_family() else {return;};
        // 与 P9c SVG 相同：单 text、每字显式坐标，不使用 writing-mode。
        let svg=format!(r#"<svg xmlns="http://www.w3.org/2000/svg" width="800" height="480"><text transform="matrix(1 0 0 1 160 80)" font-family="{family}" font-size="48" text-anchor="middle"><tspan x="0" y="0">共</tspan><tspan x="0" y="52">赴</tspan><tspan x="0" y="104">新</tspan><tspan x="0" y="156">程</tspan></text></svg>"#);
        let (bytes,_)=pdf_bytes_from_svg(&svg,80.,48.,false,true).expect("竖排逐字 tspan 应保留可编辑文字");
        let pdf=String::from_utf8_lossy(&bytes);
        assert!(pdf.contains("/FontFile2")||pdf.contains("/FontFile3")||pdf.contains("/CIDFont"),"应嵌入真实本机字体子集");
        assert!(pdf.contains("/ToUnicode"),"竖排中文必须保留字符映射");
        assert!(!pdf.contains("/Subtype /Image"),"竖排字不能变成位图");
        assert!(pdf_bytes_from_svg(&svg,80.,48.,false,false).unwrap_err().contains("文字"));
    }
    #[test]
    fn export_parts_pdf_live_text_missing_font_names_error() {
        let missing="MOMO-P5C-Missing-Family-20261104";
        let error=pdf_bytes_from_svg(&live_svg(missing),80.,48.,false,true).unwrap_err();
        assert!(error.contains(missing)&&error.contains("字体"),"{error}");
    }
    #[test]
    fn export_parts_pdf_live_text_exact_family_case_and_inheritance() {
        let Some(family)=chinese_system_family() else {return;};
        for svg in [live_svg(&family.to_lowercase()),live_svg(&family).replace(&format!("font-family=\"{family}\""),&format!("style=\"font-family:'{family}'\""))] {
            assert!(pdf_bytes_from_svg(&svg,80.,48.,false,true).is_ok());
        }
        let missing=format!("{family} Missing");
        for svg in [live_svg(&missing),live_svg(&family).replace("<tspan>",&format!("<tspan font-family=\"{missing}\">")),live_svg(&format!("'{missing}', '{family}'"))] {
            assert!(pdf_bytes_from_svg(&svg,80.,48.,true,true).unwrap_err().contains(&missing));
        }
    }
    #[test]
    fn export_parts_pdf_live_text_false_still_rejects() {
        for images in [false,true] {
            let error=pdf_bytes_from_svg(&live_svg("Microsoft YaHei"),80.,48.,images,false).unwrap_err();
            assert!(error.contains("文字")&&error.contains("转曲"),"{error}");
        }
    }
    #[test]
    fn export_parts_pdf_live_text_preserves_image_filter_size_guards() {
        assert!(pdf_bytes_from_svg(&image_svg(&png_url(),"href"),80.,48.,false,true).unwrap_err().contains("纯矢量"));
        assert!(pdf_bytes_from_svg(&image_svg(&png_url(),"href"),80.,48.,true,true).is_ok());
        for images in [false,true] {
            assert!(pdf_bytes_from_svg(&image_svg("file:///G:/a.png","href"),80.,48.,images,true).is_err());
            for content in ["<filter id='f'/>","<g style='filter:url(#f)'/>"] {
                assert!(pdf_bytes_from_svg(&VECTOR.replace("</svg>",&format!("{content}</svg>")),80.,48.,images,true).is_err());
            }
            assert!(pdf_bytes_from_svg(VECTOR,80.,80.,images,true).unwrap_err().contains("宽高比"));
            assert!(pdf_bytes_from_svg(VECTOR,0.,48.,images,true).is_err());
        }
        let dir=PdfDir::new();let svg=dir.0.join("input.svg");let out=dir.0.join("output.pdf");
        std::fs::write(&svg,live_svg("MOMO-P5C-Missing-Family")).unwrap();std::fs::write(&out,b"previous").unwrap();
        assert!(parts_vector_pdf_from_path(svg.to_str().unwrap(),out.to_str().unwrap(),80.,48.,true,true).is_err());
        assert_eq!(std::fs::read(&out).unwrap(),b"previous");assert_eq!(std::fs::read_dir(&dir.0).unwrap().count(),2);
    }
    #[test]
    fn export_parts_pdf_embedded_png_and_xlink() {
        for attribute in ["href","xlink:href"] {
            let svg=image_svg(&png_url(),attribute);
            assert!(pdf_bytes_from_svg(&svg,80.,48.,false,false).unwrap_err().contains("纯矢量"));
            let (bytes,_)=pdf_bytes_from_svg(&svg,80.,48.,true,false).unwrap();
            assert!(bytes.starts_with(b"%PDF"));assert!(String::from_utf8_lossy(&bytes).contains("/Subtype /Image"));
        }
    }
    #[test]
    fn export_parts_pdf_rejects_external_and_non_whitelisted_images() {
        for href in ["G:/private.png","./local.png","http://example.com/a.png","https://example.com/a.png","file:///G:/a.png","data:image/webp;base64,AAAA","data:image/svg+xml;base64,AAAA",""] {
            for attribute in ["href","xlink:href"] {
                assert!(pdf_bytes_from_svg(&image_svg(href,attribute),80.,48.,true,false).unwrap_err().contains("PNG/JPEG"));
            }
        }
        let svg=image_svg(&png_url(),"href").replace("/></svg>"," xlink:href=\"file:///G:/a.png\"/></svg>");
        assert!(pdf_bytes_from_svg(&svg,80.,48.,true,false).unwrap_err().contains("PNG/JPEG"));
        assert!(pdf_bytes_from_svg(&image_svg("","href").replace("href=\"\"",""),80.,48.,true,false).is_err());
    }
    #[test]
    fn export_parts_pdf_rejects_text_filters_ratio_and_invalid_size() {
        for allow in [false,true] {
            for content in ["<text>字</text>","<tspan>字</tspan>","<filter id='f'/>","<g filter='url(#f)'/>"] {
                let svg=VECTOR.replace("</svg>",&format!("{content}</svg>"));assert!(pdf_bytes_from_svg(&svg,80.,48.,allow,false).is_err());
            }
            assert!(pdf_bytes_from_svg(VECTOR,80.,80.,allow,false).unwrap_err().contains("宽高比"));
            for w in [0.,-1.,f64::NAN,20001.] {assert!(pdf_bytes_from_svg(VECTOR,w,48.,allow,false).is_err());}
        }
    }
    #[test]
    fn export_parts_pdf_file_limit_and_atomic_cleanup() {
        let dir=PdfDir::new();let svg=dir.0.join("input.svg");let out=dir.0.join("output.pdf");
        let file=std::fs::File::create(&svg).unwrap();file.set_len(256*1024*1024+1).unwrap();drop(file);
        assert!(parts_vector_pdf_from_path(svg.to_str().unwrap(),out.to_str().unwrap(),80.,48.,false,false).err().unwrap().contains("256MiB"));
        assert!(!out.exists());std::fs::write(&svg,VECTOR).unwrap();std::fs::write(&out,b"previous").unwrap();
        let result=parts_vector_pdf_from_path(svg.to_str().unwrap(),out.to_str().unwrap(),80.,48.,false,false).unwrap();
        assert_eq!(result.bytes,std::fs::read(&out).unwrap().len());assert!(std::fs::read(&out).unwrap().starts_with(b"%PDF"));
        assert_eq!(std::fs::read_dir(&dir.0).unwrap().count(),2);
        std::fs::write(&svg,image_svg("file:///G:/a.png","href")).unwrap();let previous=std::fs::read(&out).unwrap();
        assert!(parts_vector_pdf_from_path(svg.to_str().unwrap(),out.to_str().unwrap(),80.,48.,true,false).is_err());assert_eq!(std::fs::read(&out).unwrap(),previous);
        std::fs::write(&svg,VECTOR).unwrap();let blocked=dir.0.join("blocked.pdf");std::fs::create_dir(&blocked).unwrap();
        assert!(parts_vector_pdf_from_path(svg.to_str().unwrap(),blocked.to_str().unwrap(),80.,48.,false,false).is_err());
        assert_eq!(std::fs::read_dir(&dir.0).unwrap().count(),3);std::fs::remove_dir(blocked).unwrap();
    }
    // 固定重构前run_pdf转换代码，与vector_export实际入口逐字节比较。
fn legacy_pdf_bytes(svg:&str,w_mm:f64,h_mm:f64)->SResult<Vec<u8>>{
    reject_unverified_live_text(svg)?;
    let lower=svg.to_lowercase();
    if lower.contains("<image")||lower.contains("<filter")||lower.contains("filter="){return Err("纯矢量 PDF 不接受嵌入位图或滤镜，请先转为路径".into());}
    if !w_mm.is_finite()||!h_mm.is_finite()||w_mm<=0.||h_mm<=0.||w_mm>20000.||h_mm>20000.{return Err("导出尺寸必须在 0–20000 mm 之间".into());}
    let mut opts=svg2pdf::usvg::Options::default();opts.fontdb_mut().load_system_fonts();
    opts.image_href_resolver.resolve_string=Box::new(|_,_|None);
    let tree=svg2pdf::usvg::Tree::from_str(svg,&opts).map_err(|e|format!("SVG 解析失败：{e}"))?;
    if (w_mm/h_mm-tree.size().width() as f64/tree.size().height() as f64).abs()>0.01{return Err("导出宽高比与矢量稿不一致，请保持原稿比例".into());}
    let dpi=(tree.size().width() as f64*25.4/w_mm) as f32;
    let bytes=svg2pdf::to_pdf(&tree,svg2pdf::ConversionOptions{embed_text:false,..Default::default()},svg2pdf::PageOptions{dpi}).map_err(|e|format!("PDF 转换失败：{e}"))?;
    Ok(bytes)
}

    #[test]
    fn export_parts_pdf_legacy_vector_export_bytes_unchanged() {
        let expected=legacy_pdf_bytes(VECTOR,80.,48.).unwrap();
        let (bytes,warning)=pdf_bytes_from_svg(VECTOR,80.,48.,false,false).unwrap();assert_eq!(bytes,expected);assert!(warning.is_none());
        let dir=PdfDir::new();let out=dir.0.join("legacy.pdf");
        let result=run(VECTOR,"pdf",out.to_str().unwrap(),80.,48.).unwrap();
        assert!(serde_json::to_value(&result).unwrap().get("warning").is_none(),"其他调用方不增加空字段");
        assert_eq!(result.bytes,expected.len());assert_eq!(std::fs::read(out).unwrap(),expected);
    }
    #[test]
    #[ignore]
    fn export_parts_pdf_samples() {
        // 显式生成P5样例；常规测试不读写docs，目录由本次命令提供。
        let dir=std::path::PathBuf::from(std::env::var("MOMO_PARTS_PDF_SAMPLE_DIR").expect("请指定P5样例目录"));
        for (name,allow) in [("vector",false),("mixed",true)] {
            parts_vector_pdf_from_path(dir.join(format!("sample-inplace-{name}.svg")).to_str().unwrap(),dir.join(format!("sample-inplace-{name}.pdf")).to_str().unwrap(),800./300.*25.4,480./300.*25.4,allow,true).unwrap();
        }
    }
}
