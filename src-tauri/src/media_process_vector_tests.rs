//! 真实Windows进程控例需专有helper，默认ignored；显式验收不得将0测试算通过。
#[cfg(windows)]
#[test]
#[ignore = "需显式Windows专有helper和原始=Q:环境fixture"]
fn real_raw_drive_key_survives_environment_override() {
    let baseline = collect(spawn_media(&helper(), &["drive".into()], MediaPipes::Both).unwrap());
    assert_eq!(baseline.0, 0);
    assert_eq!(baseline.1.trim(), "=Q:=Q:\\MOMO_DRIVE_SENTINEL");
    let inherited = collect(
        spawn_media_with_options(
            &helper(),
            &["drive".into()],
            MediaPipes::Both,
            MediaSpawnOptions {
                env_overrides: &[("RAYON_NUM_THREADS", "4")],
                ..Default::default()
            },
        )
        .unwrap(),
    );
    assert_eq!(baseline, inherited);
}
#[cfg(windows)]
use super::{spawn_media, spawn_media_with_options, MediaPipes, MediaSpawnOptions};
#[cfg(windows)]
use std::{
    io::{BufRead, BufReader, Read},
    path::PathBuf,
    time::{Duration, Instant},
};

#[cfg(windows)]
fn helper() -> String {
    std::env::var("MOMO_MEDIA_HELPER").expect("需设置专有MOMO_MEDIA_HELPER")
}
#[cfg(windows)]
fn collect(mut child: super::MediaChild) -> (i32, String, String) {
    let out = child.stdout.take().map(|mut p| {
        std::thread::spawn(move || {
            let mut s = String::new();
            p.read_to_string(&mut s).unwrap();
            s
        })
    });
    let err = child.stderr.take().map(|mut p| {
        std::thread::spawn(move || {
            let mut s = String::new();
            p.read_to_string(&mut s).unwrap();
            s
        })
    });
    let deadline = Instant::now() + Duration::from_secs(12);
    let status = loop {
        if let Some(s) = child.try_wait().unwrap() {
            break s;
        }
        if Instant::now() > deadline {
            child.kill().unwrap();
            child.wait().unwrap();
            panic!("专有helper超时");
        }
        std::thread::sleep(Duration::from_millis(10));
    };
    (
        status.code().unwrap(),
        out.map(|h| h.join().unwrap()).unwrap_or_default(),
        err.map(|h| h.join().unwrap()).unwrap_or_default(),
    )
}
#[cfg(windows)]
fn alive(pid: u32) -> bool {
    use windows::Win32::{
        Foundation::{CloseHandle, WAIT_TIMEOUT},
        System::Threading::{OpenProcess, WaitForSingleObject, PROCESS_SYNCHRONIZE},
    };
    match unsafe { OpenProcess(PROCESS_SYNCHRONIZE, false, pid) } {
        Ok(h) => {
            let active = unsafe { WaitForSingleObject(h, 0) } == WAIT_TIMEOUT;
            unsafe { CloseHandle(h).unwrap() };
            active
        }
        Err(_) => false,
    }
}
#[cfg(windows)]
fn gone(pid: u32) {
    let end = Instant::now() + Duration::from_secs(3);
    while alive(pid) && Instant::now() < end {
        std::thread::sleep(Duration::from_millis(10));
    }
    assert!(!alive(pid), "残留专有PID {pid}");
}

#[cfg(windows)]
#[test]
fn environment_drive_keys_unicode_and_case_overrides_are_lossless() {
    let w = |s: &str| s.encode_utf16().collect::<Vec<_>>();
    let mut nonunicode = w("opaque");
    nonunicode.push(0xd800);
    let entries = vec![
        (w("=C:"), w("C:\\独立目录")),
        (w("rAyOn_NuM_ThReAdS"), w("99")),
        (w("Opaque"), nonunicode.clone()),
        (w("ÅKEY"), w("old")),
    ];
    let block = super::platform::encode_environment(
        entries,
        &[
            ("RAYON_NUM_THREADS", "4"),
            ("åkey", "新值"),
            ("NEW", "黄色"),
        ],
    )
    .unwrap();
    assert_eq!(&block[block.len() - 2..], &[0, 0]);
    let values = block
        .split(|&n| n == 0)
        .filter(|v| !v.is_empty())
        .map(|v| v.to_vec())
        .collect::<Vec<_>>();
    assert_eq!(values.len(), 5);
    assert_eq!(
        values
            .iter()
            .filter(|v| String::from_utf16_lossy(v)
                .to_lowercase()
                .starts_with("rayon_num_threads="))
            .count(),
        1
    );
    assert!(values.contains(&w("=C:=C:\\独立目录")));
    let mut opaque = w("Opaque=");
    opaque.extend(nonunicode);
    assert!(values.contains(&opaque));
    assert!(values.contains(&w("åkey=新值")));
    assert!(values.contains(&w("NEW=黄色")));
}

#[cfg(windows)]
#[test]
#[ignore = "需显式Windows专有helper验收"]
fn real_default_argv_pipes_exit_and_options_default_match() {
    let args = vec![
        "dump".into(),
        "".into(),
        "a b".into(),
        "引号\"尾\\".into(),
        "\\\\\"".into(),
        "末尾\\\\".into(),
    ];
    let old = collect(spawn_media(&helper(), &args, MediaPipes::Both).unwrap());
    let new = collect(
        spawn_media_with_options(
            &helper(),
            &args,
            MediaPipes::Both,
            MediaSpawnOptions::default(),
        )
        .unwrap(),
    );
    assert_eq!(old, new);
    assert_eq!(old.0, 0);
    assert_eq!(old.2.trim(), "stderr-proof");
    let lines = old.1.lines().skip(2).collect::<Vec<_>>();
    let expected = args[1..]
        .iter()
        .map(|a| {
            a.encode_utf16()
                .map(|c| format!("{c:04x}"))
                .collect::<String>()
        })
        .collect::<Vec<_>>();
    assert_eq!(lines, expected);
    for pipes in [MediaPipes::Stdout, MediaPipes::Stderr] {
        let c = spawn_media_with_options(
            &helper(),
            &["dump".into()],
            pipes,
            MediaSpawnOptions::default(),
        )
        .unwrap();
        assert_eq!(c.stdout.is_some(), matches!(pipes, MediaPipes::Stdout));
        assert_eq!(c.stderr.is_some(), matches!(pipes, MediaPipes::Stderr));
        assert_eq!(collect(c).0, 0);
    }
    assert_eq!(
        collect(spawn_media(&helper(), &["exit".into(), "37".into()], MediaPipes::Both).unwrap()).0,
        37
    );
}

#[cfg(windows)]
#[test]
#[ignore = "需显式Windows专有helper验收"]
fn real_child_cwd_environment_and_exact_job_limit() {
    let cwd = PathBuf::from(std::env::var("MOMO_MEDIA_CWD").unwrap());
    let parent_cwd = std::env::current_dir().unwrap();
    let parent_env = std::env::var_os("RAYON_NUM_THREADS");
    let overrides = [("rAyOn_NuM_ThReAdS", "4")];
    let c = spawn_media_with_options(
        &helper(),
        &["dump".into()],
        MediaPipes::Both,
        MediaSpawnOptions {
            job_memory_limit: Some(2 * 1024 * 1024 * 1024),
            cwd: Some(&cwd),
            env_overrides: &overrides,
        },
    )
    .unwrap();
    let (bytes, flags) = c.test_limits().unwrap();
    assert_eq!(bytes, 2 * 1024 * 1024 * 1024);
    assert_eq!(flags & 0x2000, 0x2000);
    assert_eq!(flags & 0x200, 0x200);
    assert_eq!(flags & 0x100, 0, "必须汇总Job而非单进程内存门");
    let result = collect(c);
    assert_eq!(result.0, 0);
    assert_eq!(result.1.lines().next().unwrap(), cwd.to_str().unwrap());
    assert_eq!(result.1.lines().nth(1), Some("4"));
    assert_eq!(std::env::current_dir().unwrap(), parent_cwd);
    assert_eq!(std::env::var_os("RAYON_NUM_THREADS"), parent_env);
    let old = spawn_media(&helper(), &["exit".into(), "0".into()], MediaPipes::Both).unwrap();
    assert_eq!(old.test_limits().unwrap().0, 0);
    assert_eq!(collect(old).0, 0);
}

#[cfg(windows)]
#[test]
#[ignore = "需显式Windows专有helper验收"]
fn real_bad_options_return_before_any_executable_is_started() {
    let sentinel = PathBuf::from(std::env::var("MOMO_MEDIA_EVIDENCE").unwrap()).join(format!(
        "bad-options-never-start-{}-{}.txt",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    assert!(!sentinel.exists());
    let probe_args = vec!["touch".into(), sentinel.to_str().unwrap().into()];
    let relative = PathBuf::from("relative");
    let missing = PathBuf::from("C:/MOMO_nonexistent_options_QA_127ece3b");
    let nul = PathBuf::from("C:/bad\0dir");
    for opts in [
        MediaSpawnOptions {
            job_memory_limit: Some(0),
            ..Default::default()
        },
        MediaSpawnOptions {
            job_memory_limit: Some(usize::MAX),
            ..Default::default()
        },
        MediaSpawnOptions {
            cwd: Some(&relative),
            ..Default::default()
        },
        MediaSpawnOptions {
            cwd: Some(&missing),
            ..Default::default()
        },
        MediaSpawnOptions {
            cwd: Some(&nul),
            ..Default::default()
        },
    ] {
        let e = spawn_media_with_options(&helper(), &probe_args, MediaPipes::Both, opts)
            .err()
            .unwrap();
        assert_eq!(e.kind(), std::io::ErrorKind::InvalidInput);
        assert!(!sentinel.exists(), "坏参数不得启动专有helper");
    }
    for pairs in [
        [("", "x")],
        [("BAD=KEY", "x")],
        [("BAD\0KEY", "x")],
        [("GOOD", "bad\0value")],
    ] {
        let e = spawn_media_with_options(
            &helper(),
            &probe_args,
            MediaPipes::Both,
            MediaSpawnOptions {
                env_overrides: &pairs,
                ..Default::default()
            },
        )
        .err()
        .unwrap();
        assert_eq!(e.kind(), std::io::ErrorKind::InvalidInput);
        assert!(!sentinel.exists(), "坏参数不得启动专有helper");
    }
    let too_many = vec![("SAME", "value"); 4097];
    let oversized = "a".repeat(2 * 1024 * 1024);
    for pairs in [too_many.as_slice(), &[("X", oversized.as_str())][..]] {
        let e = spawn_media_with_options(
            &helper(),
            &probe_args,
            MediaPipes::Both,
            MediaSpawnOptions {
                env_overrides: pairs,
                ..Default::default()
            },
        )
        .err()
        .unwrap();
        assert_eq!(e.kind(), std::io::ErrorKind::InvalidInput);
        assert!(!sentinel.exists(), "超预算环境不能启动helper");
    }
    assert_eq!(
        collect(spawn_media(&helper(), &probe_args, MediaPipes::Both).unwrap()).0,
        0
    );
    assert_eq!(std::fs::read(&sentinel).unwrap(), b"owned-helper-started");
}

#[cfg(windows)]
#[test]
fn environment_option_budget_checks_utf16_units_and_count_exactly() {
    let limit = 2 * 1024 * 1024;
    let exact = "a".repeat(limit - 3);
    let pairs = [("X", exact.as_str())];
    assert!(super::validate_options(&MediaSpawnOptions {
        env_overrides: &pairs,
        ..Default::default()
    })
    .is_ok());
    let over = exact + "a";
    let pairs = [("X", over.as_str())];
    assert!(super::validate_options(&MediaSpawnOptions {
        env_overrides: &pairs,
        ..Default::default()
    })
    .is_err());
    let exact_count = vec![("X", ""); 4096];
    assert!(super::validate_options(&MediaSpawnOptions {
        env_overrides: &exact_count,
        ..Default::default()
    })
    .is_ok());
    let over_count = vec![("X", ""); 4097];
    assert!(super::validate_options(&MediaSpawnOptions {
        env_overrides: &over_count,
        ..Default::default()
    })
    .is_err());
    let astral = "😀".repeat((limit - 3) / 2 + 1);
    let pairs = [("X", astral.as_str())];
    assert!(super::validate_options(&MediaSpawnOptions {
        env_overrides: &pairs,
        ..Default::default()
    })
    .is_err());
}

#[cfg(windows)]
#[test]
#[ignore = "需显式Windows专有helper验收"]
fn real_memory_is_aggregate_across_two_subprocesses() {
    let c = spawn_media_with_options(
        &helper(),
        &["pair".into()],
        MediaPipes::Both,
        MediaSpawnOptions {
            job_memory_limit: Some(72 * 1024 * 1024),
            ..Default::default()
        },
    )
    .unwrap();
    assert_eq!(c.test_limits().unwrap().0, 72 * 1024 * 1024);
    let result = collect(c);
    assert_eq!(result.0, 0);
    assert!(
        result.1.contains("FIRST:ALLOC_OK:"),
        "{} {}",
        result.1,
        result.2
    );
    assert!(
        result.1.contains("SECOND:73:ALLOC_DENIED"),
        "{} {}",
        result.1,
        result.2
    );
    let control = collect(spawn_media(&helper(), &["pair".into()], MediaPipes::Both).unwrap());
    assert_eq!(control.0, 0);
    assert!(control.1.contains("SECOND:0:ALLOC_OK:"), "{}", control.1);
}

#[cfg(windows)]
#[test]
#[ignore = "需显式Windows专有helper验收"]
fn real_kill_timeout_drop_and_normal_exit_clear_owned_descendants() {
    for mode in ["kill", "timeout", "drop", "exit"] {
        let args = if mode == "exit" {
            vec!["descendant".into(), "exit".into()]
        } else {
            vec!["descendant".into()]
        };
        let mut c = spawn_media_with_options(
            &helper(),
            &args,
            MediaPipes::Both,
            MediaSpawnOptions {
                job_memory_limit: Some(72 * 1024 * 1024),
                ..Default::default()
            },
        )
        .unwrap();
        let pid = c.id();
        let mut line = String::new();
        BufReader::new(c.stdout.take().unwrap())
            .read_line(&mut line)
            .unwrap();
        let descendant = line.trim().parse::<u32>().unwrap();
        assert!(alive(descendant));
        match mode {
            "kill" => {
                c.kill().unwrap();
                assert!(!c.wait().unwrap().success());
            }
            "timeout" => {
                let end = Instant::now() + Duration::from_millis(100);
                while Instant::now() < end {
                    assert!(c.try_wait().unwrap().is_none());
                    std::thread::sleep(Duration::from_millis(5));
                }
                c.kill().unwrap();
                c.wait().unwrap();
            }
            "drop" => drop(c),
            "exit" => {
                assert!(c.wait().unwrap().success());
            }
            _ => unreachable!(),
        }
        gone(pid);
        gone(descendant);
    }
}
