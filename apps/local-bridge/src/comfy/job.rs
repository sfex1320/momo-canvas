use std::{
    io,
    mem::{size_of, zeroed},
    os::windows::io::{AsRawHandle, FromRawHandle, OwnedHandle},
    process::Child,
};
use windows_sys::Win32::{
    Foundation::{HANDLE, INVALID_HANDLE_VALUE},
    System::{
        Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, Thread32First, Thread32Next, TH32CS_SNAPTHREAD, THREADENTRY32,
        },
        JobObjects::{
            AssignProcessToJobObject, CreateJobObjectW, JobObjectExtendedLimitInformation,
            SetInformationJobObject, JOBOBJECT_EXTENDED_LIMIT_INFORMATION,
            JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
        },
        Threading::{OpenThread, ResumeThread, THREAD_SUSPEND_RESUME},
    },
};

// Python 以挂起状态创建，进入 Job 后才运行第一条指令；关闭句柄同时清理后代。
pub(super) fn attach(child: &Child) -> io::Result<OwnedHandle> {
    unsafe {
        let raw = CreateJobObjectW(std::ptr::null(), std::ptr::null());
        if raw.is_null() {
            return Err(io::Error::last_os_error());
        }
        let job = OwnedHandle::from_raw_handle(raw);
        let mut limits: JOBOBJECT_EXTENDED_LIMIT_INFORMATION = zeroed();
        limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        if SetInformationJobObject(
            raw,
            JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast::<std::ffi::c_void>(),
            size_of::<JOBOBJECT_EXTENDED_LIMIT_INFORMATION>() as u32,
        ) == 0
            || AssignProcessToJobObject(raw, child.as_raw_handle() as HANDLE) == 0
        {
            return Err(io::Error::last_os_error());
        }
        let snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPTHREAD, 0);
        if snapshot == INVALID_HANDLE_VALUE {
            return Err(io::Error::last_os_error());
        }
        let _snapshot = OwnedHandle::from_raw_handle(snapshot);
        let mut entry: THREADENTRY32 = zeroed();
        entry.dwSize = size_of::<THREADENTRY32>() as u32;
        let mut more = Thread32First(snapshot, &mut entry);
        while more != 0 {
            if entry.th32OwnerProcessID == child.id() {
                let thread = OpenThread(THREAD_SUSPEND_RESUME, 0, entry.th32ThreadID);
                if thread.is_null() {
                    return Err(io::Error::last_os_error());
                }
                let _thread = OwnedHandle::from_raw_handle(thread);
                if ResumeThread(thread) == u32::MAX {
                    return Err(io::Error::last_os_error());
                }
                return Ok(job);
            }
            more = Thread32Next(snapshot, &mut entry);
        }
        Err(io::Error::other("未找到自有进程的主线程"))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        os::windows::process::CommandExt,
        process::{Command, Stdio},
        time::{Duration, Instant},
    };
    use windows_sys::Win32::{
        Foundation::WAIT_OBJECT_0,
        System::Threading::{
            OpenProcess, WaitForSingleObject, CREATE_NO_WINDOW, CREATE_SUSPENDED,
            PROCESS_SYNCHRONIZE,
        },
    };

    fn fixture() -> Command {
        let mut command = Command::new(std::env::current_exe().unwrap());
        command
            .args(["--exact", "comfy::job::tests::process_fixture"])
            .creation_flags(CREATE_NO_WINDOW)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        command
    }

    // 用验收程序自身模拟 Python 及其后代，避免拉起用户安装的软件。
    #[test]
    fn process_fixture() {
        let Some(marker) = std::env::var_os("MOMO_BRIDGE_TEST_JOB_PID") else {
            return;
        };
        if std::env::var_os("MOMO_BRIDGE_TEST_DESCENDANT").is_some() {
            std::fs::write(marker, std::process::id().to_string()).unwrap();
            std::thread::sleep(Duration::from_secs(15));
        } else {
            let mut child = fixture()
                .env("MOMO_BRIDGE_TEST_DESCENDANT", "1")
                .spawn()
                .unwrap();
            child.wait().unwrap();
        }
    }

    #[test]
    fn dropping_job_terminates_only_its_process_tree() {
        let tmp = tempfile::tempdir().unwrap();
        let marker = tmp.path().join("pid");
        let mut root = fixture()
            .creation_flags(CREATE_NO_WINDOW | CREATE_SUSPENDED)
            .env("MOMO_BRIDGE_TEST_JOB_PID", &marker)
            .spawn()
            .unwrap();
        let job = attach(&root).unwrap_or_else(|e| {
            let _ = root.kill();
            let _ = root.wait();
            panic!("{e}")
        });
        let deadline = Instant::now() + Duration::from_secs(5);
        let pid = loop {
            if let Some(pid) = std::fs::read_to_string(&marker)
                .ok()
                .and_then(|v| v.parse::<u32>().ok())
            {
                break pid;
            }
            assert!(Instant::now() < deadline, "测试后代进程未就绪");
            std::thread::sleep(Duration::from_millis(20));
        };
        // 持有进程对象句柄，PID 后续即便被复用也不会误认验收结果。
        unsafe {
            let raw = OpenProcess(PROCESS_SYNCHRONIZE, 0, pid);
            assert!(!raw.is_null());
            let descendant = OwnedHandle::from_raw_handle(raw);
            drop(job);
            assert_eq!(
                WaitForSingleObject(descendant.as_raw_handle(), 3000),
                WAIT_OBJECT_0
            );
        }
        root.wait().unwrap();
    }
}
