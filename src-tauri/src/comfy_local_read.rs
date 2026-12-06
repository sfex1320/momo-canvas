//! 只读 ComfyUI 本机输出：校验与读取必须共用同一个文件句柄。

use std::{
    collections::HashMap,
    sync::{atomic::{AtomicBool, Ordering}, Arc, Mutex, OnceLock},
    time::{Duration, Instant},
};

const MAX_BYTES: u64 = 256 * 1024 * 1024;
const MAX_TIMEOUT_MS: u64 = 300_000;
#[cfg(windows)]
const CHUNK_BYTES: usize = 64 * 1024;

#[derive(Default)]
struct Requests {
    active: HashMap<String, Arc<AtomicBool>>,
    // IPC 的取消命令可能先于读取命令到达，短期保留取消记录。
    early: HashMap<String, Instant>,
}

fn requests() -> &'static Mutex<Requests> {
    static REQUESTS: OnceLock<Mutex<Requests>> = OnceLock::new();
    REQUESTS.get_or_init(|| Mutex::new(Requests::default()))
}

fn valid_request_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 128
        && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

struct RequestGuard {
    id: String,
    canceled: Arc<AtomicBool>,
}

impl Drop for RequestGuard {
    fn drop(&mut self) {
        if let Ok(mut state) = requests().lock() {
            if state.active.get(&self.id).is_some_and(|flag| Arc::ptr_eq(flag, &self.canceled)) {
                state.active.remove(&self.id);
            }
        }
    }
}

fn register(id: &str) -> Result<RequestGuard, String> {
    if !valid_request_id(id) { return Err("本机文件读取请求编号无效".into()); }
    let mut state = requests().lock().map_err(|_| "本机文件读取状态不可用")?;
    state.early.retain(|_, at| at.elapsed() < Duration::from_secs(600));
    if state.active.contains_key(id) { return Err("此本机文件读取请求仍在进行，不能重复使用编号".into()); }
    if state.early.remove(id).is_some() { return Err("已取消本机文件读取".into()); }
    if state.active.len() >= 8 { return Err("同时读取的本机文件较多，请稍后重试".into()); }
    let canceled = Arc::new(AtomicBool::new(false));
    state.active.insert(id.to_owned(), canceled.clone());
    Ok(RequestGuard { id: id.to_owned(), canceled })
}

#[tauri::command]
pub fn comfy_local_read_cancel(request_id: String) -> Result<(), String> {
    if !valid_request_id(&request_id) { return Err("本机文件读取请求编号无效".into()); }
    let mut state = requests().lock().map_err(|_| "本机文件读取状态不可用")?;
    if let Some(flag) = state.active.get(&request_id) {
        flag.store(true, Ordering::SeqCst);
    } else {
        state.early.retain(|_, at| at.elapsed() < Duration::from_secs(600));
        if state.early.len() >= 256 && !state.early.contains_key(&request_id) {
            return Err("待取消的本机文件读取请求较多，请稍后重试".into());
        }
        state.early.insert(request_id, Instant::now());
    }
    Ok(())
}

struct ReadRequest {
    roots: Vec<String>,
    file_type: String,
    subfolder: String,
    filename: String,
    max_bytes: u64,
}

struct Control {
    canceled: Arc<AtomicBool>,
    deadline: Instant,
}

impl Control {
    fn check(&self) -> Result<(), String> {
        if self.canceled.load(Ordering::SeqCst) { return Err("已取消本机文件读取".into()); }
        if Instant::now() >= self.deadline { return Err("本机文件读取超时，请稍后重新读取".into()); }
        Ok(())
    }
}

fn valid_component(value: &str) -> bool {
    if value.is_empty() || value.len() > 1024 || value == "." || value == ".."
        || value.ends_with(['.', ' '])
        || value.chars().any(|c| c <= '\u{1f}' || "\\/:<>\"|?*".contains(c)) { return false; }
    let stem = value.split('.').next().unwrap_or("").to_uppercase();
    if ["CON", "PRN", "AUX", "NUL", "CONIN$", "CONOUT$"].contains(&stem.as_str()) { return false; }
    let device_tail = stem.strip_prefix("COM").or_else(|| stem.strip_prefix("LPT"));
    !device_tail.is_some_and(|tail| tail.chars().count() == 1
        && tail.chars().next().is_some_and(|c| ('1'..='9').contains(&c) || ['¹', '²', '³'].contains(&c)))
}

fn validate(request: &ReadRequest) -> Result<Vec<&str>, String> {
    if request.roots.is_empty() || request.roots.len() > 16 { return Err("未配置可用的本机 ComfyUI 目录，或目录数量过多".into()); }
    if !matches!(request.file_type.as_str(), "output" | "temp") { return Err("本机恢复只允许读取 output 或 temp 目录".into()); }
    if request.max_bytes == 0 || request.max_bytes > MAX_BYTES { return Err("本机文件读取大小上限无效，最多支持 256MiB".into()); }
    if !valid_component(&request.filename) { return Err("ComfyUI 输出文件名无效".into()); }
    if request.subfolder.len() > 4096 || request.subfolder.starts_with(['\\', '/']) {
        return Err("ComfyUI 输出子目录无效".into());
    }
    let segments: Vec<_> = request.subfolder.split(['\\', '/']).filter(|part| !part.is_empty()).collect();
    if segments.iter().any(|part| !valid_component(part)) { return Err("ComfyUI 输出路径不能越出输出目录".into()); }
    for root in &request.roots { windows_root(root)?; }
    Ok(segments)
}

fn windows_root(root: &str) -> Result<(), String> {
    let bytes = root.as_bytes();
    if root.len() > 4096 || bytes.len() < 3 || !bytes[0].is_ascii_alphabetic()
        || bytes[1] != b':' || !matches!(bytes[2], b'\\' | b'/')
        || root[3..].split(['\\', '/']).filter(|s| !s.is_empty()).any(|s| !valid_component(s)) {
        return Err("本机恢复只支持本地盘的绝对目录，不支持网络或设备路径".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn comfy_local_read(
    roots: Vec<String>, file_type: String, subfolder: String, filename: String,
    max_bytes: u64, request_id: String, timeout_ms: u64,
) -> Result<tauri::ipc::Response, String> {
    if !cfg!(windows) { return Err("此平台不支持本机恢复，请启动 ComfyUI 后重新读取".into()); }
    let started = Instant::now();
    if timeout_ms > MAX_TIMEOUT_MS { return Err("本机文件读取时限最多为 5 分钟".into()); }
    let request = ReadRequest { roots, file_type, subfolder, filename, max_bytes };
    validate(&request)?;
    let guard = register(&request_id)?;
    let canceled = guard.canceled.clone();
    let deadline = started + Duration::from_millis(timeout_ms);
    let control = Control { canceled: canceled.clone(), deadline };
    control.check()?;
    // 超时涵盖线程池排队与完整读取；后台任务即使迟到，也不能返回字节。
    let work = tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        read_output(&request, &control)
    });
    await_read(work, canceled, deadline).await
}

async fn await_read(
    work: tauri::async_runtime::JoinHandle<Result<Vec<u8>, String>>,
    canceled: Arc<AtomicBool>,
    deadline: Instant,
) -> Result<tauri::ipc::Response, String> {
    match tokio::time::timeout(deadline.saturating_duration_since(Instant::now()), work).await {
        Ok(joined) => {
            let bytes = joined.map_err(|e| format!("本机文件读取未完成：{e}"))??;
            if canceled.load(Ordering::SeqCst) { return Err("已取消本机文件读取".into()); }
            if Instant::now() >= deadline { return Err("本机文件读取超时，请稍后重新读取".into()); }
            Ok(tauri::ipc::Response::new(bytes))
        }
        Err(_) => {
            canceled.store(true, Ordering::SeqCst);
            Err("本机文件读取超时，请稍后重新读取".into())
        }
    }
}

#[cfg(not(windows))]
fn read_output(_request: &ReadRequest, _control: &Control) -> Result<Vec<u8>, String> {
    Err("此平台不支持本机恢复，请启动 ComfyUI 后重新读取".into())
}

#[cfg(windows)]
fn read_output(request: &ReadRequest, control: &Control) -> Result<Vec<u8>, String> {
    use std::path::Path;
    let segments = validate(request)?;
    let mut last = "ComfyUI 本机输出文件不存在".to_owned();
    let mut subfolder_error = None;
    for root in &request.roots {
        control.check()?;
        // 网络映射盘在打开目录之前即拒绝，避免开始任何网络文件 I/O。
        native::check_local_root(root)?;
        let root_path = Path::new(root);
        let (root_handles, root_final) = match native::root_chain(root, control) {
            Ok(pinned) => pinned, Err(error) => { last = error; continue; }
        };
        // 从盘符根开始持有每级目录句柄，既不共享写权限，也不共享删除/改名权限。
        // 因而不能在检查后把普通目录原地改成链接，再引导下一次打开访问网络。
        let _root_handles = root_handles;
        'layout: for portable in [false, true] {
            control.check()?;
            let base_path = if portable { root_path.join("ComfyUI") } else { root_path.to_path_buf() };
            let base_handle = if portable {
                match native::directory(&base_path) { Ok(file) => Some(file), Err(error) => { last = error; continue; } }
            } else { None };
            let base_final = if let Some(file) = base_handle.as_ref() {
                let path = native::final_path(file)?;
                if !native::same_path(&path, &native::child_path(&root_final, "ComfyUI")) {
                    last = "ComfyUI 子目录已越出已配置的本机目录".into(); continue;
                }
                path
            } else { root_final.clone() };
            let output_path = base_path.join(&request.file_type);
            let output_handle = match native::directory(&output_path) { Ok(file) => file, Err(error) => { last = error; continue; } };
            let output_final = native::final_path(&output_handle)?;
            if !native::same_path(&output_final, &native::child_path(&base_final, &request.file_type)) {
                last = "ComfyUI 输出目录已越出已配置的本机目录".into(); continue;
            }
            let mut source_path = output_path;
            let mut parent_final = output_final.clone();
            let mut subfolder_handles = Vec::new();
            for segment in &segments {
                control.check()?;
                source_path.push(segment);
                // 不跟随任何目录链接，先查该目录自身，再决定是否继续向下打开。
                let directory = match native::directory(&source_path) {
                    Ok(directory) => directory,
                    Err(error) => { subfolder_error.get_or_insert(error); continue 'layout; }
                };
                let final_path = native::final_path(&directory)?;
                if !native::same_path(&final_path, &native::child_path(&parent_final, segment)) {
                    return Err("ComfyUI 输出子目录的最终位置已变化，已拒绝读取".into());
                }
                parent_final = final_path;
                subfolder_handles.push(directory);
            }
            source_path.push(&request.filename);
            control.check()?;
            let mut source = match native::source(&source_path) { Ok(file) => file, Err(error) => { last = error; continue; } };
            #[cfg(test)] test_hook(TestStage::Opened);
            control.check()?;
            native::regular_file(&source)?;
            let source_final = native::final_path(&source)?;
            if !native::within(&source_final, &output_final) { return Err("ComfyUI 文件最终位置已越出输出目录，已拒绝读取".into()); }
            #[cfg(test)] test_hook(TestStage::Validated);
            // 从此处起不再使用原始路径；读取和大小检查都针对上述同一个句柄。
            return read_chunks(&mut source, request.max_bytes, control);
        }
    }
    control.check()?;
    Err(format!("ComfyUI 本机输出文件不存在或无法读取：{}", subfolder_error.unwrap_or(last)))
}

#[cfg(windows)]
fn read_chunks(file: &mut std::fs::File, max_bytes: u64, control: &Control) -> Result<Vec<u8>, String> {
    use std::io::Read;
    control.check()?;
    let length = file.metadata().map_err(|e| format!("无法读取本机文件信息：{e}"))?.len();
    if length == 0 || length > max_bytes { return Err("ComfyUI 本机文件为空或超过读取大小上限".into()); }
    let mut bytes = Vec::with_capacity((length as usize).min(CHUNK_BYTES));
    let mut chunk = [0u8; CHUNK_BYTES];
    loop {
        control.check()?;
        let count = file.read(&mut chunk).map_err(|e| format!("本机文件读取失败：{e}"))?;
        control.check()?;
        if count == 0 { break; }
        if (bytes.len() as u64).saturating_add(count as u64) > max_bytes { return Err("ComfyUI 本机文件实际字节超过读取大小上限".into()); }
        bytes.extend_from_slice(&chunk[..count]);
        #[cfg(test)] test_hook(TestStage::Read(bytes.len()));
    }
    if bytes.is_empty() { return Err("ComfyUI 本机文件为空".into()); }
    control.check()?;
    Ok(bytes)
}

/// User-selected assistant input. Reuse the same pinned, local-only file handles as Comfy readback.
#[cfg(windows)]
pub(crate) async fn read_assistant_local_input(path: String, request_id: String) -> Result<(String, String), String> {
    use std::io::Read;
    use std::path::Path;
    const LIMIT: u64 = 96 * 1024;
    fn allowed(name: &str) -> bool {
        let name = name.to_ascii_lowercase();
        !name.starts_with('.') && !["credential", "secret", "password", "token", "apikey", "api_key"].iter().any(|&part| name.contains(part))
            && name.rsplit_once('.').is_some_and(|(_, ext)| matches!(ext, "txt" | "md" | "markdown" | "log" | "csv" | "tsv" | "json" | "srt" | "vtt" | "ass"))
    }
    fn text_from(parent: &Path, parent_final: &[u16], name: &str, control: &Control, limit: u64) -> Result<String, String> {
        control.check()?;
        if !valid_component(name) || !allowed(name) { return Err("此文件类型不支持直接读取，请拖入图片、视频或文字资料".into()); }
        let source = native::source(&parent.join(name)).map_err(|_| "无法读取所选文件")?;
        native::regular_file(&source).map_err(|_| "请选择本地普通文件")?;
        if !native::same_path(&native::final_path(&source)?, &native::child_path(parent_final, name)) {
            return Err("文件最终位置已变化，请重新选择".into());
        }
        let mut bytes = Vec::new();
        source.take(limit).read_to_end(&mut bytes).map_err(|_| "本机文件读取失败")?;
        control.check()?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }
    windows_root(&path)?;
    let guard = register(&request_id)?;
    let canceled = guard.canceled.clone();
    let control = Control { canceled: canceled.clone(), deadline: Instant::now() + Duration::from_secs(6) };
    let work = tauri::async_runtime::spawn_blocking(move || {
        let _guard = guard;
        native::check_local_root(&path)?;
        let local_path = Path::new(&path);
        let name = local_path.file_name().and_then(|v| v.to_str()).filter(|v| valid_component(v)).ok_or("请指定盘符下的文件或文件夹")?;
        let parent = local_path.parent().ok_or("无法定位父级目录")?;
        let parent_text = parent.to_str().ok_or("目录名称无效")?;
        let (_parents, parent_final) = native::root_chain(parent_text, &control).map_err(|_| "请选择本地实际目录，链接目录不可读取")?;
        if let Ok(dir) = native::directory(local_path) {
            let final_path = native::final_path(&dir)?;
            if !native::same_path(&final_path, &native::child_path(&parent_final, name)) { return Err("目录最终位置已变化，请重新选择".into()); }
            let mut list = vec!["目录清单".to_owned()];
            let mut excerpts = Vec::new();
            for item in std::fs::read_dir(local_path).map_err(|_| "无法列出目录")?.take(48) {
                control.check()?;
                let item = item.map_err(|_| "无法读取目录条目")?;
                let filename = item.file_name().to_string_lossy().into_owned();
                if !valid_component(&filename) || filename.starts_with('.') { continue; }
                let kind = item.file_type().map_err(|_| "无法读取目录条目类型")?;
                if kind.is_symlink() { continue; }
                list.push(if kind.is_dir() { format!("{filename}/") } else { filename.clone() });
                if kind.is_file() && excerpts.len() < 4 && allowed(&filename) {
                    if let Ok(text) = text_from(local_path, &final_path, &filename, &control, 1800) {
                        if !text.trim().is_empty() { excerpts.push(format!("{filename}\n{text}")); }
                    }
                }
            }
            if !excerpts.is_empty() { list.push("文字资料摘录".into()); list.extend(excerpts); }
            return Ok((name.into(), list.join("\n")));
        }
        Ok((name.into(), text_from(parent, &parent_final, name, &control, LIMIT)?))
    });
    match tokio::time::timeout(Duration::from_secs(6), work).await {
        Ok(result) => result.map_err(|_| "本机资料读取未完成".to_owned())?,
        Err(_) => { canceled.store(true, Ordering::SeqCst); Err("本机资料读取超时".into()) }
    }
}

#[cfg(windows)]
mod native {
    use std::{fs::{File, OpenOptions}, os::windows::{fs::OpenOptionsExt, io::AsRawHandle}, path::{Path, PathBuf}};
    use windows::{core::PCWSTR, Win32::{
        Foundation::HANDLE,
        Globalization::{CompareStringOrdinal, CSTR_EQUAL},
        Storage::FileSystem::{
            FileAttributeTagInfo, GetDriveTypeW, GetFileInformationByHandleEx,
            GetFileType, GetFinalPathNameByHandleW, FILE_ATTRIBUTE_DIRECTORY,
            FILE_ATTRIBUTE_REPARSE_POINT, FILE_ATTRIBUTE_TAG_INFO, FILE_FLAG_BACKUP_SEMANTICS,
            FILE_FLAG_OPEN_REPARSE_POINT, FILE_FLAG_SEQUENTIAL_SCAN, FILE_NAME_NORMALIZED,
            FILE_SHARE_READ, FILE_SHARE_WRITE, FILE_TYPE_DISK, GETFINALPATHNAMEBYHANDLE_FLAGS, VOLUME_NAME_DOS,
        },
        System::WindowsProgramming::{DRIVE_NO_ROOT_DIR, DRIVE_REMOTE, DRIVE_UNKNOWN},
    }};

    fn handle(file: &File) -> HANDLE { HANDLE(file.as_raw_handle()) }

    fn attributes(file: &File) -> Result<u32, String> {
        let mut info = FILE_ATTRIBUTE_TAG_INFO::default();
        unsafe {
            GetFileInformationByHandleEx(handle(file), FileAttributeTagInfo,
                (&mut info as *mut FILE_ATTRIBUTE_TAG_INFO).cast(), std::mem::size_of::<FILE_ATTRIBUTE_TAG_INFO>() as u32)
        }.map_err(|e| format!("无法核验本机文件属性：{e}"))?;
        if info.FileAttributes & FILE_ATTRIBUTE_REPARSE_POINT.0 != 0 { return Err("本机恢复不支持链接文件或链接文件夹，请使用实际文件夹".into()); }
        Ok(info.FileAttributes)
    }

    pub(super) fn local_drive(path: &[u16]) -> Result<(), String> {
        if path.len() < 3 || !(path[0] as u8).is_ascii_alphabetic() || path[0] > 127
            || path[1] != b':' as u16 || path[2] != b'\\' as u16 {
            return Err("本机恢复不支持 UNC、网络或设备路径".into());
        }
        let drive = [path[0], path[1], b'\\' as u16, 0];
        let kind = unsafe { GetDriveTypeW(PCWSTR(drive.as_ptr())) };
        if matches!(kind, DRIVE_REMOTE | DRIVE_UNKNOWN | DRIVE_NO_ROOT_DIR) {
            return Err("本机恢复不支持网络盘或不可识别的磁盘".into());
        }
        Ok(())
    }

    pub(super) fn check_local_root(root: &str) -> Result<(), String> {
        let wide: Vec<_> = root.replace('/', "\\").encode_utf16().collect();
        local_drive(&wide)
    }

    pub(super) fn directory(path: &Path) -> Result<File, String> {
        let file = OpenOptions::new().read(true).share_mode(FILE_SHARE_READ.0)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0)
            .open(path).map_err(|e| format!("无法打开 ComfyUI 本机目录：{e}"))?;
        if attributes(&file)? & FILE_ATTRIBUTE_DIRECTORY.0 == 0 { return Err("已配置的 ComfyUI 路径不是目录".into()); }
        // 在尝试打开任何源文件之前确认已打开目录确实属于本地盘。
        final_path(&file)?;
        Ok(file)
    }

    pub(super) fn root_chain(root: &str, control: &super::Control) -> Result<(Vec<File>, Vec<u16>), String> {
        let mut path = PathBuf::from(format!("{}:\\", root.as_bytes()[0] as char));
        control.check()?;
        let drive = directory(&path)?;
        let mut final_name = final_path(&drive)?;
        let mut handles = vec![drive];
        for segment in root[3..].split(['\\', '/']).filter(|part| !part.is_empty()) {
            control.check()?;
            path.push(segment);
            let directory = directory(&path)?;
            let next_final = final_path(&directory)?;
            if !same_path(&next_final, &child_path(&final_name, segment)) {
                return Err("ComfyUI 根目录的最终位置已变化，已拒绝读取".into());
            }
            final_name = next_final;
            handles.push(directory);
        }
        Ok((handles, final_name))
    }

    pub(super) fn source(path: &Path) -> Result<File, String> {
        OpenOptions::new().read(true).share_mode(FILE_SHARE_READ.0 | FILE_SHARE_WRITE.0)
            // BACKUP_SEMANTICS 只为取得目录型最终条目的自身属性，后续仍拒绝非普通文件。
            .custom_flags(FILE_FLAG_OPEN_REPARSE_POINT.0 | FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_SEQUENTIAL_SCAN.0)
            .open(path).map_err(|e| format!("无法打开 ComfyUI 本机输出文件：{e}"))
    }

    pub(super) fn regular_file(file: &File) -> Result<(), String> {
        if attributes(file)? & FILE_ATTRIBUTE_DIRECTORY.0 != 0
            || !file.metadata().map_err(|e| format!("无法核验本机文件信息：{e}"))?.is_file()
            || unsafe { GetFileType(handle(file)) } != FILE_TYPE_DISK {
            return Err("ComfyUI 本机输出不是普通文件".into());
        }
        Ok(())
    }

    pub(super) fn final_path(file: &File) -> Result<Vec<u16>, String> {
        let mut path = vec![0u16; 512];
        loop {
            let flags = GETFINALPATHNAMEBYHANDLE_FLAGS(FILE_NAME_NORMALIZED.0 | VOLUME_NAME_DOS.0);
            let count = unsafe { GetFinalPathNameByHandleW(handle(file), &mut path, flags) } as usize;
            if count == 0 { return Err(format!("无法核验本机文件最终位置：{}", std::io::Error::last_os_error())); }
            if count >= 32768 { return Err("本机文件最终路径过长".into()); }
            if count >= path.len() { path.resize(count + 1, 0); continue; }
            path.truncate(count);
            let prefix: Vec<u16> = "\\\\?\\".encode_utf16().collect();
            if path.starts_with(&prefix) { path.drain(..prefix.len()); }
            local_drive(&path)?;
            while path.last() == Some(&(b'\\' as u16)) { path.pop(); }
            return Ok(path);
        }
    }

    pub(super) fn same_path(left: &[u16], right: &[u16]) -> bool {
        left.len() == right.len() && unsafe { CompareStringOrdinal(left, right, true) } == CSTR_EQUAL
    }

    pub(super) fn child_path(parent: &[u16], leaf: &str) -> Vec<u16> {
        parent.iter().copied().chain(std::iter::once(b'\\' as u16)).chain(leaf.encode_utf16()).collect()
    }

    pub(super) fn within(path: &[u16], root: &[u16]) -> bool {
        path.len() > root.len() && path[root.len()] == b'\\' as u16 && same_path(&path[..root.len()], root)
    }
}

#[cfg(all(test, windows))]
#[derive(Clone, Copy, Debug)]
enum TestStage { Opened, Validated, Read(usize) }

#[cfg(all(test, windows))]
thread_local! {
    static TEST_HOOK: std::cell::RefCell<Option<Box<dyn FnMut(TestStage)>>> = const { std::cell::RefCell::new(None) };
}

#[cfg(all(test, windows))]
fn test_hook(stage: TestStage) {
    TEST_HOOK.with(|hook| { if let Some(hook) = hook.borrow_mut().as_mut() { hook(stage); } });
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;
    use std::{fs, io::Write, path::{Path, PathBuf}, sync::{atomic::AtomicUsize, mpsc}, thread};
    use tauri::ipc::{IpcResponse, InvokeResponseBody};

    static FIXTURE_ID: AtomicUsize = AtomicUsize::new(0);

    struct Fixture(PathBuf);

    impl Fixture {
        fn new() -> Self {
            let workspace = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap();
            let base = workspace.join("work/build-cache/p19-comfyread/native-tests");
            assert!(base.to_string_lossy().starts_with("G:"), "测试文件必须在本工作区 G 盘");
            let path = base.join(format!("{}-{}", std::process::id(), FIXTURE_ID.fetch_add(1, Ordering::SeqCst)));
            fs::create_dir_all(path.join("root/output")).unwrap();
            fs::create_dir_all(path.join("outside")).unwrap();
            Self(path)
        }

        fn root(&self) -> PathBuf { self.0.join("root") }

        fn request(&self, subfolder: &str, filename: &str) -> ReadRequest {
            ReadRequest { roots: vec![self.root().to_string_lossy().into_owned()], file_type: "output".into(),
                subfolder: subfolder.into(), filename: filename.into(), max_bytes: 100 * 1024 * 1024 }
        }

        fn write(&self, relative: &str, bytes: &[u8]) -> PathBuf {
            let path = self.0.join(relative);
            fs::create_dir_all(path.parent().unwrap()).unwrap();
            fs::write(&path, bytes).unwrap();
            path
        }
    }

    impl Drop for Fixture {
        fn drop(&mut self) {
            let base = Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("work/build-cache/p19-comfyread/native-tests");
            assert!(self.0.starts_with(&base) && self.0 != base);
            // remove_dir_all 在 Windows 不遍历目录链接；只清理由本测试创建的目录。
            fs::remove_dir_all(&self.0).unwrap();
        }
    }

    fn control() -> Control {
        Control { canceled: Arc::new(AtomicBool::new(false)), deadline: Instant::now() + Duration::from_secs(30) }
    }

    fn read(request: &ReadRequest) -> Result<Vec<u8>, String> { read_output(request, &control()) }

    fn junction(link: &Path, target: &Path) {
        assert!(link.starts_with(Path::new(env!("CARGO_MANIFEST_DIR")).parent().unwrap().join("work/build-cache/p19-comfyread")));
        let output = std::process::Command::new("cmd.exe").args(["/d", "/c", "mklink", "/J"])
            .arg(link.to_string_lossy().replace('/', "\\")).arg(target.to_string_lossy().replace('/', "\\")).output().unwrap();
        assert!(output.status.success(), "必须真实创建 Windows 链接点，不能跳过：{} {}",
            String::from_utf8_lossy(&output.stdout), String::from_utf8_lossy(&output.stderr));
    }

    fn with_hook<T>(hook: impl FnMut(TestStage) + 'static, run: impl FnOnce() -> T) -> T {
        struct Clear;
        impl Drop for Clear { fn drop(&mut self) { TEST_HOOK.with(|hook| { hook.borrow_mut().take(); }); } }
        TEST_HOOK.with(|slot| { assert!(slot.borrow().is_none()); *slot.borrow_mut() = Some(Box::new(hook)); });
        let _clear = Clear;
        run()
    }

    #[test]
    fn reads_existing_output_without_reopening_source() {
        let fixture = Fixture::new();
        let expected = b"inside output";
        fixture.write("root/output/test.png", expected);
        let result = tauri::async_runtime::block_on(comfy_local_read(
            vec![fixture.root().to_string_lossy().into_owned()], "output".into(), String::new(),
            "test.png".into(), 100 * 1024 * 1024, "red-normal".into(), 30_000,
        ));
        let response = result.unwrap_or_else(|error| panic!("正常目录必须可读：{error}"));
        match response.body().unwrap() {
            InvokeResponseBody::Raw(bytes) => assert_eq!(bytes, expected, "返回原始字节，不返回源路径或 JSON 字节数组"),
            _ => panic!("必须是 Tauri 原始字节响应"),
        }
    }

    #[test]
    fn reads_portable_layout_temp_and_chinese_paths() {
        let fixture = Fixture::new();
        fixture.write("root/ComfyUI/temp/视频/镜头一.mp4", b"portable temp bytes");
        let mut request = fixture.request("视频", "镜头一.mp4");
        request.file_type = "temp".into();
        assert_eq!(read(&request).unwrap(), b"portable temp bytes");
    }

    #[test]
    fn missing_subfolder_in_first_root_does_not_hide_later_root() {
        let fixture = Fixture::new();
        fixture.write("second-root/output/scenes/test.png", b"second configured root");
        let mut request = fixture.request("scenes", "test.png");
        request.roots.push(fixture.0.join("second-root").to_string_lossy().into_owned());
        assert_eq!(read(&request).unwrap(), b"second configured root");
    }

    #[test]
    fn missing_direct_output_subfolder_still_tries_portable_layout() {
        let fixture = Fixture::new();
        fixture.write("root/ComfyUI/output/scenes/test.png", b"portable output with existing direct output");
        assert_eq!(read(&fixture.request("scenes", "test.png")).unwrap(), b"portable output with existing direct output");
    }

    #[test]
    fn rejects_parent_absolute_device_and_reserved_components() {
        let fixture = Fixture::new();
        for filename in ["../secret", "..", "a/b.png", "a\\b.png", "a:stream", "nul.txt", "COM1.png", "LPT²", "a. ", "a\0.png"] {
            assert!(read(&fixture.request("", filename)).is_err(), "应拒绝文件名 {filename:?}");
        }
        for subfolder in ["..", "../outside", ".. /outside", "G:/elsewhere", "/absolute", "\\absolute", "safe/../outside", "safe/NUL", "a\0b"] {
            assert!(read(&fixture.request(subfolder, "test.png")).is_err(), "应拒绝子目录 {subfolder:?}");
        }
    }

    #[test]
    fn rejects_invalid_roots_type_limits_and_timeout() {
        let fixture = Fixture::new();
        let mut request = fixture.request("", "test.png");
        request.roots.clear(); assert!(read(&request).is_err());
        request.roots = vec![fixture.root().to_string_lossy().into_owned()];
        for kind in ["input", "", "OUTPUT", "../output"] { request.file_type = kind.into(); assert!(read(&request).is_err()); }
        request.file_type = "output".into();
        for size in [0, MAX_BYTES + 1, u64::MAX] { request.max_bytes = size; assert!(read(&request).is_err()); }
        let result = tauri::async_runtime::block_on(comfy_local_read(request.roots, "output".into(), "".into(), "x.png".into(), 100,
            "invalid-timeout".into(), MAX_TIMEOUT_MS + 1));
        assert!(result.err().unwrap().contains("5 分钟"));
    }

    #[test]
    fn rejects_network_and_device_paths_before_any_open() {
        let fixture = Fixture::new();
        for root in ["\\\\server\\share", "//server/share", "\\\\?\\G:\\output", "\\\\.\\PhysicalDrive0", "\\Device\\HarddiskVolume1", "G:relative", "relative", "G:/safe/../outside"] {
            let mut request = fixture.request("", "test.png");
            request.roots = vec![root.into()];
            assert!(read(&request).unwrap_err().contains("网络或设备路径"), "必须先拒绝 {root:?}");
        }
        // 最终句柄路径也必须通过本地盘检查，不能只检查输入字符串。
        assert!(native::local_drive(&"\\\\server\\share\\a".encode_utf16().collect::<Vec<_>>()).is_err());
        assert!(native::local_drive(&"\\Device\\HarddiskVolume1".encode_utf16().collect::<Vec<_>>()).is_err());
    }

    #[test]
    fn missing_and_nonregular_files_are_rejected() {
        let fixture = Fixture::new();
        fixture.write("outside/secret.png", b"outside secret");
        assert!(read(&fixture.request("", "secret.png")).is_err(), "不会扫描或读取根目录外的同名文件");
        assert!(read(&fixture.request("", "missing.png")).unwrap_err().contains("不存在"));
        fs::create_dir(fixture.root().join("output/directory.png")).unwrap();
        assert!(read(&fixture.request("", "directory.png")).is_err());
    }

    #[test]
    fn rejects_empty_and_oversize_files() {
        let fixture = Fixture::new();
        fixture.write("root/output/empty.png", b"");
        assert!(read(&fixture.request("", "empty.png")).unwrap_err().contains("为空"));
        fixture.write("root/output/large.mp4", b"123456789");
        let mut request = fixture.request("", "large.mp4"); request.max_bytes = 8;
        assert!(read(&request).unwrap_err().contains("大小上限"));
    }

    #[test]
    fn rejects_subfolder_junction_outside_with_prefix_boundary() {
        let fixture = Fixture::new();
        let outside = fixture.write("root/output-other/secret.png", b"outside prefix sibling");
        junction(&fixture.root().join("output/link"), outside.parent().unwrap());
        assert!(read(&fixture.request("link", "secret.png")).unwrap_err().contains("链接"));
        assert_eq!(fs::read(outside).unwrap(), b"outside prefix sibling");
    }

    #[test]
    fn rejects_subfolder_junction_even_when_current_target_is_inside() {
        let fixture = Fixture::new();
        let inside = fixture.write("root/output/original/test.png", b"inside linked output");
        junction(&fixture.root().join("output/link"), inside.parent().unwrap());
        assert!(read(&fixture.request("link", "test.png")).unwrap_err().contains("链接"),
            "目录链接可能在打开下一层之前改成网络目标，因此一律不向下遍历");
    }

    #[test]
    fn rejects_reparse_root_output_and_leaf() {
        let fixture = Fixture::new();
        let outside = fixture.write("outside/secret.png", b"outside secret");
        let root_link = fixture.0.join("root-link");
        junction(&root_link, outside.parent().unwrap());
        let mut request = fixture.request("", "secret.png");
        request.roots = vec![root_link.to_string_lossy().into_owned()];
        assert!(read(&request).is_err(), "配置根目录自身是链接时拒绝");
        fs::remove_dir(fixture.root().join("output")).unwrap();
        junction(&fixture.root().join("output"), outside.parent().unwrap());
        assert!(read(&fixture.request("", "secret.png")).is_err(), "output 自身是链接时拒绝");
        fs::remove_dir(fixture.root().join("output")).unwrap();
        fs::create_dir(fixture.root().join("output")).unwrap();
        let leaf = fixture.root().join("output/secret.png");
        // 普通用户创建目录链接点无需符号链接特权；最终条目同样带真实重解析属性。
        junction(&leaf, outside.parent().unwrap());
        assert!(read(&fixture.request("", "secret.png")).unwrap_err().contains("链接"));
    }

    #[test]
    fn rejects_reparse_ancestor_before_descending_to_configured_root() {
        let fixture = Fixture::new();
        fixture.write("outside/child/output/secret.png", b"NEVER RETURN OUTSIDE");
        let ancestor = fixture.0.join("ancestor-link");
        junction(&ancestor, &fixture.0.join("outside"));
        let mut request = fixture.request("", "secret.png");
        request.roots = vec![ancestor.join("child").to_string_lossy().into_owned()];
        assert!(read(&request).unwrap_err().contains("链接"), "检查到祖先目录链接后不能继续向下打开");
    }

    #[test]
    #[ignore = "沙箱创建文件符号链接报 OS1314，需主仓或具备权限环境补跑"]
    fn rejects_real_file_symlink_without_following_it() {
        let fixture = Fixture::new();
        let outside = fixture.write("outside/secret.png", b"NEVER RETURN OUTSIDE");
        let leaf = fixture.root().join("output/secret.png");
        std::os::windows::fs::symlink_file(&outside, &leaf).expect("必须真实创建文件符号链接，不得用普通文件替代");
        assert!(read(&fixture.request("", "secret.png")).unwrap_err().contains("链接"));
        assert_eq!(fs::read(&outside).unwrap(), b"NEVER RETURN OUTSIDE");
    }

    #[test]
    fn windows_comparison_is_case_insensitive_and_component_bounded() {
        let wide = |value: &str| value.encode_utf16().collect::<Vec<_>>();
        assert!(native::same_path(&wide("G:\\Ä目录\\OUTPUT"), &wide("g:\\ä目录\\output")));
        assert!(native::within(&wide("G:\\root\\output\\a.png"), &wide("g:\\ROOT\\OUTPUT")));
        assert!(!native::within(&wide("G:\\root\\output-other\\a.png"), &wide("G:\\root\\output")));
        assert!(!native::within(&wide("G:\\root\\output"), &wide("G:\\root\\output")));
    }

    #[test]
    fn request_registry_cancel_is_scoped_and_early_cancel_is_remembered() {
        let first = register("registry-first").unwrap();
        let second = register("registry-second").unwrap();
        assert!(register("registry-first").is_err(), "拒绝并行复用请求编号");
        comfy_local_read_cancel("registry-first".into()).unwrap();
        assert!(first.canceled.load(Ordering::SeqCst));
        assert!(!second.canceled.load(Ordering::SeqCst), "取消不能影响另一请求");
        drop(first); drop(second);
        comfy_local_read_cancel("registry-early".into()).unwrap();
        assert!(register("registry-early").err().unwrap().contains("取消"));
        let guard = register("registry-first").unwrap(); drop(guard);
        assert!(register("../invalid").is_err());
    }

    #[test]
    fn cancellation_during_chunked_read_never_returns_partial_bytes() {
        let fixture = Fixture::new();
        fixture.write("root/output/large.mp4", &vec![7; CHUNK_BYTES * 4]);
        let guard = register("cancel-during-read").unwrap();
        let control = Control { canceled: guard.canceled.clone(), deadline: Instant::now() + Duration::from_secs(10) };
        let (reached_tx, reached_rx) = mpsc::channel();
        let (resume_tx, resume_rx) = mpsc::channel();
        let canceller = thread::spawn(move || {
            reached_rx.recv_timeout(Duration::from_secs(5)).unwrap();
            comfy_local_read_cancel("cancel-during-read".into()).unwrap();
            resume_tx.send(()).unwrap();
        });
        let result = with_hook(move |stage| {
            if matches!(stage, TestStage::Read(CHUNK_BYTES)) {
                reached_tx.send(()).unwrap(); resume_rx.recv_timeout(Duration::from_secs(5)).unwrap();
            }
        }, || read_output(&fixture.request("", "large.mp4"), &control));
        canceller.join().unwrap();
        assert!(result.unwrap_err().contains("取消"));
    }

    #[test]
    fn deadline_during_chunked_read_never_returns_partial_bytes() {
        let fixture = Fixture::new();
        fixture.write("root/output/large.mp4", &vec![7; CHUNK_BYTES * 4]);
        let deadline = Instant::now() + Duration::from_secs(1);
        let control = Control { canceled: Arc::new(AtomicBool::new(false)), deadline };
        let result = with_hook(move |stage| {
            if matches!(stage, TestStage::Read(CHUNK_BYTES)) { thread::sleep(deadline.saturating_duration_since(Instant::now()) + Duration::from_millis(2)); }
        }, || read_output(&fixture.request("", "large.mp4"), &control));
        assert!(result.unwrap_err().contains("超时"));
    }

    #[test]
    fn zero_command_deadline_is_rejected_before_dispatch() {
        let fixture = Fixture::new();
        fixture.write("root/output/test.png", b"inside");
        let result = tauri::async_runtime::block_on(comfy_local_read(vec![fixture.root().to_string_lossy().into_owned()],
            "output".into(), "".into(), "test.png".into(), 100, "zero-deadline".into(), 0));
        assert!(result.err().unwrap().contains("超时"));
    }

    #[test]
    fn total_command_deadline_returns_before_blocked_worker_and_discards_late_bytes() {
        let canceled = Arc::new(AtomicBool::new(false));
        let (started_tx, started_rx) = mpsc::channel();
        let (release_tx, release_rx) = mpsc::channel();
        let (finished_tx, finished_rx) = mpsc::channel();
        let work = tauri::async_runtime::spawn_blocking(move || {
            started_tx.send(()).unwrap();
            // 若生产等待函数丢失超时，工作线程在两秒后仍返回字节，测试必须失败。
            let _ = release_rx.recv_timeout(Duration::from_secs(2));
            finished_tx.send(()).unwrap();
            Ok(b"late bytes must never be returned".to_vec())
        });
        started_rx.recv_timeout(Duration::from_secs(5)).unwrap();
        let started = Instant::now();
        let deadline = started + Duration::from_millis(50);
        let result = tauri::async_runtime::block_on(await_read(work, canceled.clone(), deadline));
        let elapsed = started.elapsed();
        let still_running = matches!(finished_rx.try_recv(), Err(mpsc::TryRecvError::Empty));
        // 先释放测试线程再断言，失败时也不留下等待中的本任务工作线程。
        let _ = release_tx.send(());
        if still_running { finished_rx.recv_timeout(Duration::from_secs(5)).unwrap(); }
        assert!(elapsed < Duration::from_secs(1), "超时返回不能等到后台读取结束：{elapsed:?}");
        assert!(still_running, "返回时后台工作尚未释放，证明总时限覆盖异步等待");
        assert!(canceled.load(Ordering::SeqCst), "超时必须同步取消后台读取");
        assert!(result.err().unwrap().contains("超时"), "后台稍后完成也不能把迟到字节当作成功响应");
    }

    #[test]
    fn rejects_growth_past_limit_using_actual_stream_bytes() {
        let fixture = Fixture::new();
        let path = fixture.write("root/output/growing.mp4", &vec![7; CHUNK_BYTES * 2]);
        let mut request = fixture.request("", "growing.mp4"); request.max_bytes = (CHUNK_BYTES * 2) as u64;
        let result = with_hook(move |stage| {
            if matches!(stage, TestStage::Read(CHUNK_BYTES)) {
                let mut writer = fs::OpenOptions::new().append(true).open(&path).unwrap();
                writer.write_all(&vec![9; CHUNK_BYTES * 2]).unwrap(); writer.flush().unwrap();
            }
        }, || read(&request));
        assert!(result.unwrap_err().contains("实际字节"));
    }

    #[test]
    fn pinned_parent_cannot_be_replaced_or_written_after_validation() {
        let fixture = Fixture::new();
        fixture.write("root/output/inside/test.png", b"exact inside bytes");
        let directory = fixture.root().join("output/inside");
        let renamed = fixture.root().join("output/renamed");
        use std::os::windows::fs::OpenOptionsExt;
        use windows::Win32::Storage::FileSystem::{FILE_FLAG_BACKUP_SEMANTICS, FILE_FLAG_OPEN_REPARSE_POINT};
        let writable_directory = |path: &Path| fs::OpenOptions::new().write(true).share_mode(7)
            .custom_flags(FILE_FLAG_BACKUP_SEMANTICS.0 | FILE_FLAG_OPEN_REPARSE_POINT.0).open(path);
        drop(writable_directory(&directory).expect("未固定时本测试有目录写权限"));
        let checked = Arc::new(AtomicBool::new(false)); let checked_hook = checked.clone();
        let directory_hook = directory.clone();
        let result = with_hook(move |stage| {
            if matches!(stage, TestStage::Validated) {
                assert_eq!(fs::rename(&directory_hook, &renamed).unwrap_err().raw_os_error(), Some(32));
                assert_eq!(writable_directory(&directory_hook).unwrap_err().raw_os_error(), Some(32),
                    "不能在目录检查后用写句柄原地改成网络链接");
                checked_hook.store(true, Ordering::SeqCst);
            }
        }, || read(&fixture.request("inside", "test.png")));
        assert!(checked.load(Ordering::SeqCst));
        assert_eq!(result.unwrap(), b"exact inside bytes", "只能读取先前已验证的句柄");
        drop(writable_directory(&directory).expect("读取完成后释放本任务的目录句柄"));
    }

    #[test]
    fn racing_junction_swaps_never_return_outside_bytes() {
        let fixture = Fixture::new();
        let inside = fixture.write("root/output/inside/test.png", b"exact inside bytes");
        let outside = fixture.write("outside/test.png", b"NEVER RETURN OUTSIDE");
        let active = fixture.root().join("output/switch");
        let saved_inside = fixture.root().join("output/saved-inside");
        let saved_outside = fixture.root().join("output/saved-outside");
        junction(&active, inside.parent().unwrap()); junction(&saved_outside, outside.parent().unwrap());
        let stop = Arc::new(AtomicBool::new(false));
        let swapped = Arc::new(AtomicUsize::new(0));
        let stop_worker = stop.clone(); let swapped_worker = swapped.clone();
        let swapper = thread::spawn(move || {
            let rename_after_readers = |from: &Path, to: &Path| {
                for _ in 0..10000 {
                    match fs::rename(from, to) {
                        Ok(()) => return,
                        Err(error) if matches!(error.raw_os_error(), Some(5 | 32)) => thread::yield_now(),
                        Err(error) => panic!("竞态换入/换出链接点失败：{error}"),
                    }
                }
                panic!("竞态链接点仍被占用，无法完成换出");
            };
            while !stop_worker.load(Ordering::SeqCst) {
                if fs::rename(&active, &saved_inside).is_err() { thread::yield_now(); continue; }
                if fs::rename(&saved_outside, &active).is_err() { rename_after_readers(&saved_inside, &active); continue; }
                swapped_worker.fetch_add(1, Ordering::SeqCst);
                thread::yield_now();
                rename_after_readers(&active, &saved_outside); rename_after_readers(&saved_inside, &active);
                thread::yield_now();
            }
        });
        let request = fixture.request("switch", "test.png");
        let mut succeeded = 0; let mut rejected = 0;
        let mut leak = None;
        for _ in 0..1000 {
            match read(&request) {
                Ok(bytes) => { if bytes != b"exact inside bytes" { leak = Some(bytes); break; } succeeded += 1; }
                Err(_) => rejected += 1,
            }
        }
        stop.store(true, Ordering::SeqCst); swapper.join().unwrap();
        assert!(leak.is_none(), "竞态中绝不能返回根目录外的内容：{leak:?}");
        assert!(swapped.load(Ordering::SeqCst) > 0, "竞态线程必须实际换入过外部链接点");
        assert!(read(&request).is_err(), "读取结束后仍拒绝目录链接，不因当前指向内部而放行");
        println!("竞态实测：1000 次读取，成功 {succeeded}，拒绝 {rejected}，外部链接换入 {} 次，外部内容返回 0 次", swapped.load(Ordering::SeqCst));
    }
}
