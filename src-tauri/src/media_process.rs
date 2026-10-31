//! 后期管线自有子进程。Windows在创建时原子加入私有Job，宿主崩溃也不会遗留子进程。

use std::io;
use std::path::Path;

/// 只作用于新子进程；默认值保持原继承环境、目录与无内存上限的Job。
#[derive(Clone, Copy, Default)]
pub struct MediaSpawnOptions<'a> {
    pub job_memory_limit: Option<usize>,
    pub cwd: Option<&'a Path>,
    pub env_overrides: &'a [(&'a str, &'a str)],
}
fn validate_options(options: &MediaSpawnOptions<'_>) -> io::Result<()> {
    if options.job_memory_limit.is_some_and(|n| n == 0 || n > isize::MAX as usize) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "Job汇总内存上限不合法"));
    }
    if let Some(cwd) = options.cwd {
        if !cwd.is_absolute() || cwd.as_os_str().as_encoded_bytes().contains(&0) || !cwd.is_dir() {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "子进程目录必须是现存绝对目录且无NUL"));
        }
    }
    let env_units = options.env_overrides.iter().try_fold(0usize, |n, (k,v)|
        n.checked_add(k.encode_utf16().count())?.checked_add(v.encode_utf16().count())?.checked_add(2));
    if options.env_overrides.len() > 4096 || env_units.is_none_or(|n| n > 2 * 1024 * 1024) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "子进程环境覆盖超预算"));
    }
    if options.env_overrides.iter().any(|(k,v)| k.is_empty() || k.contains(['=', '\0']) || v.contains('\0')) {
        return Err(io::Error::new(io::ErrorKind::InvalidInput, "子进程环境覆盖键值不合法"));
    }
    Ok(())
}

#[derive(Clone, Copy)]
pub enum MediaPipes { Both, Stdout, Stderr }

#[cfg(not(windows))]
pub type MediaChild = std::process::Child;

#[cfg(not(windows))]
pub fn spawn_media(executable: &str, args: &[String], pipes: MediaPipes) -> io::Result<MediaChild> {
    spawn_media_with_options(executable, args, pipes, MediaSpawnOptions::default())
}
#[cfg(not(windows))]
pub fn spawn_media_with_options(executable: &str, args: &[String], pipes: MediaPipes, options: MediaSpawnOptions<'_>) -> io::Result<MediaChild> {
    use std::process::{Command, Stdio};
    validate_options(&options)?;
    if options.job_memory_limit.is_some() {
        return Err(io::Error::new(io::ErrorKind::Unsupported, "当前平台不支持Windows Job汇总内存门"));
    }
    let mut command = Command::new(executable);
    command.args(args).stdin(Stdio::null())
        .stdout(if matches!(pipes, MediaPipes::Both | MediaPipes::Stdout) { Stdio::piped() } else { Stdio::null() })
        .stderr(if matches!(pipes, MediaPipes::Both | MediaPipes::Stderr) { Stdio::piped() } else { Stdio::null() });
    if let Some(cwd) = options.cwd { command.current_dir(cwd); }
    command.envs(options.env_overrides.iter().copied()).spawn()
}

#[cfg(windows)]
pub use platform::{spawn_media, spawn_media_with_options, MediaChild};

#[cfg(windows)]
mod platform {
    use super::{io, validate_options, MediaPipes, MediaSpawnOptions};
    use std::fs::File;
    use std::mem::{size_of, size_of_val};
    use std::os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle, RawHandle};
    use std::os::windows::process::ExitStatusExt;
    use std::os::windows::ffi::OsStrExt;
    use std::process::ExitStatus;
    use windows::core::{w, PCWSTR, PWSTR};
    use windows::Win32::Foundation::{HANDLE, HANDLE_FLAGS, HANDLE_FLAG_INHERIT, SetHandleInformation, WAIT_OBJECT_0, WAIT_TIMEOUT};
    use windows::Win32::Security::SECURITY_ATTRIBUTES;
    use windows::Win32::Storage::FileSystem::{CreateFileW, FILE_ATTRIBUTE_NORMAL, FILE_GENERIC_READ, FILE_GENERIC_WRITE, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING};
    use windows::Win32::System::JobObjects::{CreateJobObjectW, JobObjectExtendedLimitInformation, SetInformationJobObject, TerminateJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE, JOB_OBJECT_LIMIT_JOB_MEMORY};
    use windows::Win32::System::Pipes::CreatePipe;
    use windows::Win32::System::Threading::{CreateProcessW, DeleteProcThreadAttributeList, GetExitCodeProcess, InitializeProcThreadAttributeList, UpdateProcThreadAttribute, WaitForSingleObject, CREATE_NO_WINDOW, CREATE_UNICODE_ENVIRONMENT, EXTENDED_STARTUPINFO_PRESENT, LPPROC_THREAD_ATTRIBUTE_LIST, PROCESS_INFORMATION, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, PROC_THREAD_ATTRIBUTE_JOB_LIST, STARTF_USESTDHANDLES, STARTUPINFOEXW};

    fn error(e: windows::core::Error) -> io::Error {
        let code = e.code().0 as u32;
        if code & 0xffff0000 == 0x80070000 { io::Error::from_raw_os_error((code & 0xffff) as i32) }
        else { io::Error::other(e.to_string()) }
    }
    fn handle(owned: &OwnedHandle) -> HANDLE { HANDLE(owned.as_raw_handle()) }
    // 调用者只传入刚由Windows API创建成功的独占句柄。
    unsafe fn own(raw: HANDLE) -> OwnedHandle { OwnedHandle::from_raw_handle(raw.0 as RawHandle) }

    pub struct MediaChild {
        process: OwnedHandle,
        job: Option<OwnedHandle>,
        pid: u32,
        status: Option<ExitStatus>,
        pub stdout: Option<File>,
        pub stderr: Option<File>,
    }
    impl MediaChild {
        pub fn id(&self) -> u32 { self.pid }
        pub fn kill(&mut self) -> io::Result<()> {
            if let Some(job) = &self.job { unsafe { TerminateJobObject(handle(job), 1).map_err(error)?; } }
            Ok(())
        }
        pub fn try_wait(&mut self) -> io::Result<Option<ExitStatus>> {
            if let Some(status) = self.status { return Ok(Some(status)); }
            match unsafe { WaitForSingleObject(handle(&self.process), 0) } {
                WAIT_TIMEOUT => Ok(None),
                WAIT_OBJECT_0 => self.finished().map(Some),
                _ => Err(io::Error::last_os_error()),
            }
        }
        pub fn wait(&mut self) -> io::Result<ExitStatus> {
            if let Some(status) = self.status { return Ok(status); }
            if unsafe { WaitForSingleObject(handle(&self.process), u32::MAX) } != WAIT_OBJECT_0 {
                return Err(io::Error::last_os_error());
            }
            self.finished()
        }
        #[cfg(test)]
        pub(super) fn test_limits(&self) -> io::Result<(usize, u32)> {
            use windows::Win32::System::JobObjects::QueryInformationJobObject;
            let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
            let job = self.job.as_ref().ok_or_else(|| io::Error::other("Job已关闭"))?;
            unsafe { QueryInformationJobObject(Some(handle(job)), JobObjectExtendedLimitInformation,
                &mut limits as *mut _ as _, size_of_val(&limits) as u32, None).map_err(error)?; }
            Ok((limits.JobMemoryLimit, limits.BasicLimitInformation.LimitFlags.0))
        }
        fn finished(&mut self) -> io::Result<ExitStatus> {
            let mut code = 0;
            unsafe { GetExitCodeProcess(handle(&self.process), &mut code).map_err(error)?; }
            let status = ExitStatus::from_raw(code);
            self.status = Some(status);
            // 主进程结束后也关闭Job，避免其后代继续占用资源或输出管道。
            self.job.take();
            Ok(status)
        }
    }

    struct Attributes { _storage: Vec<usize>, list: LPPROC_THREAD_ATTRIBUTE_LIST }
    impl Attributes {
        fn new() -> io::Result<Self> {
            let mut bytes = 0;
            unsafe { let _ = InitializeProcThreadAttributeList(None, 2, None, &mut bytes); }
            if bytes == 0 { return Err(io::Error::last_os_error()); }
            // usize数组提供Windows要求的指针对齐；初始化失败时不调用Delete。
            let mut storage = vec![0usize; bytes.div_ceil(size_of::<usize>())];
            let list = LPPROC_THREAD_ATTRIBUTE_LIST(storage.as_mut_ptr().cast());
            unsafe { InitializeProcThreadAttributeList(Some(list), 2, None, &mut bytes).map_err(error)?; }
            Ok(Self { _storage: storage, list })
        }
    }
    impl Drop for Attributes { fn drop(&mut self) { unsafe { DeleteProcThreadAttributeList(self.list); } } }

    fn output_pipe(piped: bool, security: &SECURITY_ATTRIBUTES, nul: HANDLE) -> io::Result<(Option<File>, Option<OwnedHandle>, HANDLE)> {
        if !piped { return Ok((None, None, nul)); }
        let (mut read, mut write) = (HANDLE::default(), HANDLE::default());
        unsafe { CreatePipe(&mut read, &mut write, Some(security), 0).map_err(error)?; }
        let (read, write) = unsafe { (own(read), own(write)) };
        unsafe { SetHandleInformation(handle(&read), HANDLE_FLAG_INHERIT.0, HANDLE_FLAGS(0)).map_err(error)?; }
        let child = handle(&write);
        Ok((Some(File::from(read)), Some(write), child))
    }

    // Windows CRT argv规则：空串、引号前反斜线及尾部反斜线均保真，不经shell解释。
    fn quote(value: &str, command: &mut String) {
        command.push('"');
        let mut slashes = 0;
        for c in value.chars() {
            if c == '\\' { slashes += 1; continue; }
            command.extend(std::iter::repeat_n('\\', if c == '"' { slashes * 2 + 1 } else { slashes }));
            slashes = 0;
            command.push(c);
        }
        command.extend(std::iter::repeat_n('\\', slashes * 2));
        command.push('"');
    }

    // 直接读取Windows原始环境块，保留 =C: 等特殊驱动器键和非Unicode继承值。
    #[link(name="kernel32")]
    extern "system" {
        fn GetEnvironmentStringsW() -> *mut u16;
        fn FreeEnvironmentStringsW(block: *mut u16) -> i32;
        fn CompareStringOrdinal(a: *const u16, an: i32, b: *const u16, bn: i32, ignore_case: i32) -> i32;
    }
    struct EnvironmentSnapshot(*mut u16);
    impl Drop for EnvironmentSnapshot {
        fn drop(&mut self) { unsafe { FreeEnvironmentStringsW(self.0); } }
    }
    fn compare_keys(a: &[u16], b: &[u16]) -> io::Result<std::cmp::Ordering> {
        use std::cmp::Ordering;
        let value = unsafe { CompareStringOrdinal(a.as_ptr(), a.len() as i32, b.as_ptr(), b.len() as i32, 1) };
        match value { 1 => Ok(Ordering::Less), 2 => Ok(Ordering::Equal), 3 => Ok(Ordering::Greater), _ => Err(io::Error::last_os_error()) }
    }
    fn environment_block(overrides: &[(&str, &str)]) -> io::Result<Vec<u16>> {
        // 只在有显式覆盖时构造；默认调用继续让CreateProcess直接继承原环境。
        const MAX_UNITS: usize = 2 * 1024 * 1024;
        let raw = unsafe { GetEnvironmentStringsW() };
        if raw.is_null() { return Err(io::Error::last_os_error()); }
        let snapshot = EnvironmentSnapshot(raw);
        let mut entries = Vec::<(Vec<u16>, Vec<u16>)>::new();
        let mut offset = 0usize;
        loop {
            if offset >= MAX_UNITS { return Err(io::Error::new(io::ErrorKind::InvalidInput, "环境快照超预算")); }
            if unsafe { *snapshot.0.add(offset) } == 0 { break; }
            let start = offset;
            while offset < MAX_UNITS && unsafe { *snapshot.0.add(offset) } != 0 { offset += 1; }
            if offset >= MAX_UNITS || entries.len() >= 4096 { return Err(io::Error::new(io::ErrorKind::InvalidInput, "环境快照超预算")); }
            let entry = unsafe { std::slice::from_raw_parts(snapshot.0.add(start), offset-start) };
            let split = entry.iter().enumerate().skip(1).find_map(|(i,&v)| (v == b'=' as u16).then_some(i))
                .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "继承环境项缺分隔符"))?;
            entries.push((entry[..split].to_vec(), entry[split+1..].to_vec()));
            offset += 1;
        }
        encode_environment(entries, overrides)
    }
    pub(super) fn encode_environment(mut entries: Vec<(Vec<u16>, Vec<u16>)>, overrides: &[(&str, &str)]) -> io::Result<Vec<u16>> {
        const MAX_UNITS: usize = 2 * 1024 * 1024;
        for (key,value) in overrides {
            let key: Vec<_> = key.encode_utf16().collect();
            let mut keep = Vec::with_capacity(entries.len()+1);
            for entry in entries {
                if compare_keys(&entry.0, &key)? != std::cmp::Ordering::Equal { keep.push(entry); }
            }
            keep.push((key, value.encode_utf16().collect()));
            entries = keep;
        }
        let mut sort_error = None;
        entries.sort_by(|a,b| match compare_keys(&a.0,&b.0) {
            Ok(value) => value,
            Err(error) => { sort_error = Some(error); std::cmp::Ordering::Equal }
        });
        if let Some(error) = sort_error { return Err(error); }
        let size = entries.iter().try_fold(1usize, |n,(k,v)| n.checked_add(k.len())?.checked_add(v.len())?.checked_add(2))
            .filter(|&n| n <= MAX_UNITS).ok_or_else(|| io::Error::new(io::ErrorKind::InvalidInput, "子进程环境块超预算"))?;
        let mut block = Vec::with_capacity(size.max(2));
        for (key,value) in entries { block.extend(key); block.push(b'=' as u16); block.extend(value); block.push(0); }
        block.push(0);
        if block.len() == 1 { block.push(0); }
        Ok(block)
    }

    pub fn spawn_media(executable: &str, args: &[String], pipes: MediaPipes) -> io::Result<MediaChild> {
        spawn_media_with_options(executable, args, pipes, MediaSpawnOptions::default())
    }
    pub fn spawn_media_with_options(executable: &str, args: &[String], pipes: MediaPipes, options: MediaSpawnOptions<'_>) -> io::Result<MediaChild> {
        validate_options(&options)?;
        let environment = if options.env_overrides.is_empty() { None } else { Some(environment_block(options.env_overrides)?) };
        let cwd = options.cwd.map(|p| p.as_os_str().encode_wide().chain(Some(0)).collect::<Vec<_>>());
        if executable.is_empty() || executable.contains('\0') || args.iter().any(|arg| arg.contains('\0')) {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "媒体命令含空路径或NUL"));
        }
        let application: Vec<u16> = executable.encode_utf16().chain(Some(0)).collect();
        let mut command = String::new();
        quote(executable, &mut command);
        for arg in args { command.push(' '); quote(arg, &mut command); }
        let mut command: Vec<u16> = command.encode_utf16().chain(Some(0)).collect();
        if command.len() > 32767 { return Err(io::Error::new(io::ErrorKind::InvalidInput, "媒体命令超过Windows长度上限")); }

        // 非继承Job先配置好；任一失败都在启动前返回，绝不降级为无归属进程。
        let job = unsafe { own(CreateJobObjectW(None, PCWSTR::null()).map_err(error)?) };
        let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if let Some(bytes) = options.job_memory_limit {
            limits.BasicLimitInformation.LimitFlags |= JOB_OBJECT_LIMIT_JOB_MEMORY;
            limits.JobMemoryLimit = bytes;
        }
        unsafe { SetInformationJobObject(handle(&job), JobObjectExtendedLimitInformation, &limits as *const _ as _, size_of_val(&limits) as u32).map_err(error)?; }
        let security = SECURITY_ATTRIBUTES { nLength: size_of::<SECURITY_ATTRIBUTES>() as u32, bInheritHandle: true.into(), ..Default::default() };
        let nul = unsafe { own(CreateFileW(w!("NUL"), FILE_GENERIC_READ.0 | FILE_GENERIC_WRITE.0, FILE_SHARE_READ | FILE_SHARE_WRITE, Some(&security), OPEN_EXISTING, FILE_ATTRIBUTE_NORMAL, None).map_err(error)?) };
        let (stdout, _stdout_child, out_handle) = output_pipe(matches!(pipes, MediaPipes::Both | MediaPipes::Stdout), &security, handle(&nul))?;
        let (stderr, _stderr_child, err_handle) = output_pipe(matches!(pipes, MediaPipes::Both | MediaPipes::Stderr), &security, handle(&nul))?;
        let mut inherited = vec![handle(&nul), out_handle, err_handle];
        inherited.sort_unstable_by_key(|h| h.0 as usize);
        inherited.dedup_by_key(|h| h.0 as usize);
        let jobs = [handle(&job)];
        let attributes = Attributes::new()?;
        unsafe {
            UpdateProcThreadAttribute(attributes.list, 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST as usize, Some(inherited.as_ptr().cast()), size_of_val(inherited.as_slice()), None, None).map_err(error)?;
            UpdateProcThreadAttribute(attributes.list, 0, PROC_THREAD_ATTRIBUTE_JOB_LIST as usize, Some(jobs.as_ptr().cast()), size_of_val(&jobs), None, None).map_err(error)?;
        }
        let mut startup = STARTUPINFOEXW::default();
        startup.StartupInfo.cb = size_of::<STARTUPINFOEXW>() as u32;
        startup.StartupInfo.dwFlags = STARTF_USESTDHANDLES;
        startup.StartupInfo.hStdInput = handle(&nul);
        startup.StartupInfo.hStdOutput = out_handle;
        startup.StartupInfo.hStdError = err_handle;
        startup.lpAttributeList = attributes.list;
        let mut info = PROCESS_INFORMATION::default();
        let mut flags = CREATE_NO_WINDOW | EXTENDED_STARTUPINFO_PRESENT;
        if environment.is_some() { flags |= CREATE_UNICODE_ENVIRONMENT; }
        unsafe {
            CreateProcessW(PCWSTR(application.as_ptr()), Some(PWSTR(command.as_mut_ptr())), None, None, true, flags,
                environment.as_ref().map(|v| v.as_ptr().cast()), cwd.as_ref().map_or(PCWSTR::null(), |v| PCWSTR(v.as_ptr())),
                &startup.StartupInfo, &mut info).map_err(error)?;
        }
        // CreateProcess成功前已由内核完成Job关联，不存在spawn后Assign的崩溃窗口。
        let process = unsafe { own(info.hProcess) };
        drop(unsafe { own(info.hThread) });
        Ok(MediaChild { process, job: Some(job), pid: info.dwProcessId, status: None, stdout, stderr })
    }
}

#[cfg(test)]
#[path="media_process_vector_tests.rs"]
mod vector_tests;
