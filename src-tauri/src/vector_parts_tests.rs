use super::*;

fn test_root(name: &str) -> PathBuf {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .join("work/build-cache/vr-i2-tests")
        .join(format!("{name}-{}", std::process::id()));
    if root.exists() {
        fs::remove_dir_all(&root).unwrap();
    }
    fs::create_dir_all(&root).unwrap();
    root
}
#[test]
fn parses_unchanged_lock() {
    let data = lock().unwrap();
    assert_eq!(data.python.version, "3.11.15");
    assert_eq!(data.uv.version, "0.11.26");
    assert_eq!(data.models[0].files.len(), 7);
    assert_eq!(data.detection.prompt_groups.len(), 3);
    assert!(REQUIREMENTS.contains("torch==2.11.0+cpu"));
}
#[test]
fn paths_stay_under_root() {
    let root = test_root("paths");
    for bad in [
        "../a",
        "a/../b",
        "G:/other",
        "/absolute",
        "a\\b",
        "a//b",
        ".",
        "",
    ] {
        assert!(bounded(&root, bad).is_err(), "{bad}");
    }
    assert_eq!(
        bounded(&root, "models/a.bin").unwrap(),
        root.join("models/a.bin")
    );
    fs::remove_dir_all(root).unwrap();
}

#[cfg(windows)]
fn junction(link: &Path, target: &Path) {
    use std::os::windows::process::CommandExt;
    let output = std::process::Command::new("cmd.exe")
        .args(["/C", "mklink", "/J"])
        .raw_arg(format!("\"{}\" \"{}\"", link.display(), target.display()))
        .output()
        .unwrap();
    assert!(
        output.status.success(),
        "{}",
        String::from_utf8_lossy(&output.stderr)
    );
}

#[cfg(windows)]
#[test]
fn python_inventory_accepts_only_locked_version_junction() {
    let root = test_root("python-junction");
    let python = root.join("python");
    let full = python.join("cpython-3.11.15-windows-x86_64-none");
    let alias = python.join("cpython-3.11-windows-x86_64-none");
    fs::create_dir_all(&full).unwrap();
    fs::write(full.join("python.exe"), b"locked").unwrap();
    junction(&alias, &full);
    let task = Task::start("python-junction-test".into(), false).unwrap();
    let mut files = Vec::new();
    inventory(&root, "python", &task, &mut files).unwrap();
    assert_eq!(files.len(), 1);
    assert!(files[0].file.contains("cpython-3.11.15-windows"));
    assert!(bounded(&root, "python/cpython-3.11-windows-x86_64-none/python.exe").is_err());
    fs::remove_dir(&alias).unwrap();
    let outside = test_root("python-junction-outside");
    fs::write(outside.join("keep"), b"keep").unwrap();
    junction(&alias, &outside);
    assert!(inventory(&root, "python", &task, &mut Vec::new()).is_err());
    fs::remove_dir(&alias).unwrap();
    let wrong = python.join("wrong-name");
    junction(&wrong, &full);
    assert!(inventory(&root, "python", &task, &mut Vec::new()).is_err());
    fs::remove_dir(&wrong).unwrap();
    assert_eq!(fs::read(outside.join("keep")).unwrap(), b"keep");
    fs::remove_dir_all(outside).unwrap();
    fs::remove_dir_all(root).unwrap();
}

#[cfg(windows)]
#[test]
fn python_inventory_rejects_file_symlink() {
    let root = test_root("python-file-symlink");
    let python = root.join("python");
    fs::create_dir_all(&python).unwrap();
    let target = python.join("file");
    let link = python.join("file-link");
    fs::write(&target, b"file").unwrap();
    match std::os::windows::fs::symlink_file(&target, &link) {
        Ok(()) => {
            let task = Task::start("python-file-symlink-test".into(), false).unwrap();
            assert!(inventory(&root, "python", &task, &mut Vec::new()).is_err());
        }
        Err(e) if e.raw_os_error() == Some(1314) => {
            eprintln!("文件符号链接测试未执行：当前 Windows 账户缺少创建权限（1314）");
        }
        Err(e) => panic!("创建文件符号链接失败：{e}"),
    }
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn locked_python_and_venv_home_use_full_version() {
    let root = test_root("python-path");
    let data = lock().unwrap();
    let exe = locked_python(&root, &data).unwrap();
    assert_eq!(
        exe,
        root.join("python/cpython-3.11.15-windows-x86_64-none/python.exe")
    );
    let config = root.join("runtime/pyvenv.cfg");
    atomic_write(
        &config,
        format!("home = {}\n", exe.parent().unwrap().display()).as_bytes(),
    )
    .unwrap();
    assert!(venv_home_matches(&root, &data).unwrap());
    fs::write(
        &config,
        format!(
            "home = {}\n",
            root.join("python/cpython-3.11-windows-x86_64-none")
                .display()
        ),
    )
    .unwrap();
    assert!(!venv_home_matches(&root, &data).unwrap());
    fs::remove_dir_all(root).unwrap();
}

#[cfg(windows)]
#[test]
fn venv_home_accepts_only_verified_locked_python_junction() {
    let root = test_root("venv-junction");
    let outside = test_root("venv-junction-outside");
    let data = lock().unwrap();
    let full = locked_python(&root, &data)
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf();
    let alias = root.join("python/cpython-3.11-windows-x86_64-none");
    let other_version = root.join("python/cpython-3.12-windows-x86_64-none");
    let config = root.join("runtime/pyvenv.cfg");
    fs::create_dir_all(&full).unwrap();
    fs::create_dir_all(config.parent().unwrap()).unwrap();
    let write_home =
        |path: &Path| fs::write(&config, format!("home = {}\n", path.display())).unwrap();

    write_home(&full);
    assert!(venv_home_matches(&root, &data).unwrap());
    junction(&alias, &full);
    write_home(&alias);
    assert!(venv_home_matches(&root, &data).unwrap());
    fs::remove_dir(&alias).unwrap();
    junction(&alias, &outside);
    assert!(!venv_home_matches(&root, &data).unwrap());
    write_home(&outside);
    assert!(!venv_home_matches(&root, &data).unwrap());
    junction(&other_version, &full);
    write_home(&other_version);
    assert!(!venv_home_matches(&root, &data).unwrap());
    fs::remove_dir(&other_version).unwrap();
    fs::remove_dir(&alias).unwrap();
    fs::remove_dir_all(outside).unwrap();
    fs::remove_dir_all(root).unwrap();
}
#[cfg(windows)]
#[test]
fn uninstall_does_not_follow_junctions() {
    let parent = test_root("uninstall-junction");
    let root = parent.join("vector-parts");
    let python = root.join("python");
    let full = python.join("cpython-3.11.15-windows-x86_64-none");
    let outside = parent.join("outside");
    fs::create_dir_all(&full).unwrap();
    fs::create_dir_all(&outside).unwrap();
    fs::write(outside.join("keep"), b"keep").unwrap();
    junction(&python.join("cpython-3.11-windows-x86_64-none"), &full);
    junction(&python.join("external"), &outside);
    uninstall_root(&root).unwrap();
    assert!(!root.exists());
    assert_eq!(fs::read(outside.join("keep")).unwrap(), b"keep");
    fs::remove_dir_all(parent).unwrap();
}
#[test]
fn rejects_wrong_sha() {
    let root = test_root("sha");
    let path = root.join("payload");
    fs::write(&path, b"abc").unwrap();
    assert!(verify(&path, 3, &digest(b"abc"), None).unwrap());
    assert!(!verify(&path, 3, &digest(b"xyz"), None).unwrap());
    assert!(!verify(&path, 2, &digest(b"abc"), None).unwrap());
    fs::remove_dir_all(root).unwrap();
}
#[test]
fn cancel_is_task_scoped() {
    let mut tasks = TaskTable::default();
    let a = tasks.start("a", false).unwrap();
    let b = tasks.start("b", false).unwrap();
    tasks.cancel("a");
    assert!(a.load(Ordering::Acquire));
    assert!(!b.load(Ordering::Acquire));
    tasks.cancel("early");
    assert!(tasks.start("early", false).unwrap().load(Ordering::Acquire));
    assert!(tasks.start("b", false).is_err());
}
#[test]
fn registry_state_machine() {
    let root = test_root("states");
    assert_eq!(check_status(&root, false).unwrap().state, "notInstalled");
    assert_eq!(check_status(&root, true).unwrap().state, "installing");
    fs::write(root.join("registry.json"), "bad").unwrap();
    assert_eq!(check_status(&root, false).unwrap().state, "damaged");
    let mut registry = Registry {
        schema_version: 1,
        fingerprint: "old".into(),
        model_version: "old".into(),
        job_memory_limit: 2,
        measured_peak_commit: 1,
        files: vec![],
    };
    atomic_write(
        &root.join("registry.json"),
        &serde_json::to_vec(&registry).unwrap(),
    )
    .unwrap();
    assert_eq!(check_status(&root, false).unwrap().state, "needsUpdate");
    registry.fingerprint = fingerprint();
    atomic_write(
        &root.join("registry.json"),
        &serde_json::to_vec(&registry).unwrap(),
    )
    .unwrap();
    assert_eq!(check_status(&root, false).unwrap().state, "damaged");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn installed_manifest_detects_missing_and_modified_files() {
    let root = test_root("manifest");
    let mut data = lock().unwrap();
    let mut files = Vec::new();
    for (name, bytes) in [
        ("uv/uv.exe", b"exe".as_slice()),
        ("runtime/Scripts/python.exe", b"python".as_slice()),
        ("worker.py", WORKER.as_bytes()),
        ("runtime-lock.json", LOCK.as_bytes()),
        ("requirements-lock.txt", REQUIREMENTS.as_bytes()),
    ] {
        atomic_write(&bounded(&root, name).unwrap(), bytes).unwrap();
        files.push(LockedFile {
            file: name.into(),
            size: bytes.len() as u64,
            sha256: digest(bytes),
            mtime: None,
        });
    }
    let home = locked_python(&root, &data)
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf();
    atomic_write(
        &root.join("runtime/pyvenv.cfg"),
        format!("home = {}\n", home.display()).as_bytes(),
    )
    .unwrap();
    #[cfg(windows)]
    {
        fs::create_dir_all(&home).unwrap();
        fs::write(home.join("python.exe"), b"locked").unwrap();
        junction(&root.join("python/cpython-3.11-windows-x86_64-none"), &home);
        let task = Task::start("manifest-python-junction".into(), false).unwrap();
        inventory(&root, "python", &task, &mut files).unwrap();
    }
    for model in &mut data.models {
        for file in &mut model.files {
            file.size = 3;
            file.sha256 = digest(b"abc");
            let name = format!("models/{}/{}", model.repo.replace('/', "_"), file.file);
            atomic_write(&bounded(&root, &name).unwrap(), b"abc").unwrap();
            files.push(LockedFile {
                file: name,
                size: 3,
                sha256: file.sha256.clone(),
                mtime: None,
            });
        }
    }
    let registry = Registry {
        schema_version: 1,
        fingerprint: fingerprint(),
        model_version: model_version(&data),
        job_memory_limit: 2048,
        measured_peak_commit: 1024,
        files,
    };
    let mut original = serde_json::to_value(&registry).unwrap();
    // inventory 会给新安装写 mtime；这里明确模拟全部没有 mtime 的旧注册表。
    for file in original["files"].as_array_mut().unwrap() {
        file.as_object_mut().unwrap().remove("mtime");
    }
    original["futureMemoryField"] = json!({"keep": [1, 2, 3]});
    original["files"][0]["futureFileField"] = json!("keep");
    atomic_write(
        &root.join("registry.json"),
        &serde_json::to_vec(&original).unwrap(),
    )
    .unwrap();
    assert_eq!(
        check_status_with_lock(&root, false, None, &data)
            .unwrap()
            .state,
        "installed"
    );
    let mut migrated: Value =
        serde_json::from_slice(&fs::read(root.join("registry.json")).unwrap()).unwrap();
    assert!(
        migrated["files"]
            .as_array()
            .unwrap()
            .iter()
            .all(|f| f["mtime"].is_string()),
        "旧注册表成功校验后必须追加 mtime"
    );
    for file in migrated["files"].as_array_mut().unwrap() {
        file.as_object_mut().unwrap().remove("mtime");
    }
    assert_eq!(
        migrated, original,
        "迁移只追加 mtime，不能丢弃未知字段或改写安装证据"
    );
    fs::write(
        root.join("runtime/pyvenv.cfg"),
        format!(
            "home = {}\n",
            root.join("python/cpython-3.11-windows-x86_64-none")
                .display()
        ),
    )
    .unwrap();
    #[cfg(windows)]
    {
        assert_eq!(
            check_status_with_lock(&root, false, None, &data)
                .unwrap()
                .state,
            "installed"
        );
        let alias = root.join("python/cpython-3.11-windows-x86_64-none");
        let wrong = root.join("python/wrong-target");
        fs::create_dir_all(&wrong).unwrap();
        fs::remove_dir(&alias).unwrap();
        junction(&alias, &wrong);
        assert_eq!(
            check_status_with_lock(&root, false, None, &data)
                .unwrap()
                .state,
            "damaged"
        );
        fs::remove_dir(&alias).unwrap();
        junction(&alias, &home);
    }
    #[cfg(not(windows))]
    assert_eq!(
        check_status_with_lock(&root, false, None, &data)
            .unwrap()
            .state,
        "damaged"
    );
    fs::write(
        root.join("runtime/pyvenv.cfg"),
        format!("home = {}\n", home.display()),
    )
    .unwrap();
    fs::write(root.join("uv/uv.exe"), b"bad").unwrap();
    assert_eq!(
        check_status_with_lock(&root, false, None, &data)
            .unwrap()
            .state,
        "damaged"
    );
    fs::write(root.join("uv/uv.exe"), b"exe").unwrap();
    fs::remove_file(root.join("runtime/Scripts/python.exe")).unwrap();
    assert_eq!(
        check_status_with_lock(&root, false, None, &data)
            .unwrap()
            .state,
        "damaged"
    );
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn quick_metadata_falls_back_to_hash_and_full_detects_forged_mtime() {
    let root = test_root("quick-metadata");
    let path = root.join("payload");
    fs::write(&path, b"abc").unwrap();
    let time = fs::metadata(&path).unwrap().modified().unwrap();
    let mut file = LockedFile {
        file: "payload".into(),
        size: 3,
        sha256: digest(b"abc"),
        mtime: Some(file_mtime(&fs::metadata(&path).unwrap()).unwrap()),
    };
    let check = |file: &LockedFile, full| {
        check_files(&root, std::slice::from_ref(file), full, None, &|_| {})
            .unwrap()
            .is_some()
    };
    assert!(check(&file, false));
    // 同大小且伪造 mtime：快检按约定不读内容，显式完整校验必须发现。
    fs::write(&path, b"xyz").unwrap();
    File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_modified(time)
        .unwrap();
    assert!(check(&file, false));
    assert!(!check(&file, true));
    // mtime 不同，即使大小相同也必须哈希，不能直接刷新元数据。
    file.mtime = Some("0".into());
    assert!(!check(&file, false));
    fs::write(&path, b"abc").unwrap();
    assert!(check(&file, false), "仅时间变化但内容正确时仍已安装");
    fs::write(&path, b"abcd").unwrap();
    file.mtime = Some(file_mtime(&fs::metadata(&path).unwrap()).unwrap());
    assert!(!check(&file, false), "大小变化不能只相信 mtime");
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn legacy_inventory_checks_every_hash_and_cancellation_is_scoped() {
    let root = test_root("legacy-hashes");
    fs::write(root.join("a"), b"abc").unwrap();
    fs::write(root.join("b"), b"bad").unwrap();
    let files = vec![
        LockedFile {
            file: "a".into(),
            size: 3,
            sha256: digest(b"abc"),
            mtime: None,
        },
        LockedFile {
            file: "b".into(),
            size: 3,
            sha256: digest(b"abc"),
            mtime: Some(file_mtime(&fs::metadata(root.join("b")).unwrap()).unwrap()),
        },
    ];
    assert!(
        check_files(&root, &files, false, None, &|_| {})
            .unwrap()
            .is_none(),
        "缺少任一 mtime 时旧清单全量核验"
    );
    let task = Task::start("cancel-full-check".into(), false).unwrap();
    vector_parts_cancel(task.id.clone());
    assert!(check_files(&root, &files, true, Some(&task), &|_| {})
        .unwrap_err()
        .contains("已取消"));
    fs::remove_dir_all(root).unwrap();
}

#[cfg(windows)]
#[test]
fn quick_directory_metadata_rejects_registered_junctions() {
    let root = test_root("quick-junction");
    let outside = test_root("quick-junction-outside");
    fs::write(outside.join("keep"), b"abc").unwrap();
    junction(&root.join("linked"), &outside);
    let file = LockedFile {
        file: "linked/keep".into(),
        size: 3,
        sha256: digest(b"abc"),
        mtime: Some(file_mtime(&fs::metadata(outside.join("keep")).unwrap()).unwrap()),
    };
    assert!(check_files(&root, &[file], false, None, &|_| {})
        .unwrap_err()
        .contains("重解析点"));
    fs::remove_dir(root.join("linked")).unwrap();
    assert_eq!(fs::read(outside.join("keep")).unwrap(), b"abc");
    fs::remove_dir_all(root).unwrap();
    fs::remove_dir_all(outside).unwrap();
}

#[test]
fn checkpoints_reject_changed_files() {
    let root = test_root("checkpoint");
    let task = Task::start("checkpoint-test".into(), false).unwrap();
    atomic_write(&root.join("payload/a"), b"abc").unwrap();
    save_checkpoint(&root, "checkpoints/test.json", "payload", &task).unwrap();
    assert!(checkpoint_valid(&root, "checkpoints/test.json", &task).unwrap());
    fs::write(root.join("payload/a"), b"abd").unwrap();
    assert!(!checkpoint_valid(&root, "checkpoints/test.json", &task).unwrap());
    fs::remove_dir_all(root).unwrap();
}

#[cfg(windows)]
#[test]
fn cancel_terminates_only_requested_job() {
    let root = test_root("job-cancel");
    let a = Task::start("i2-job-a".into(), false).unwrap();
    let b = Task::start("i2-job-b".into(), false).unwrap();
    let cwd_a = root.clone();
    let cwd_b = root.clone();
    let args = vec![
        "-NoProfile".into(),
        "-NonInteractive".into(),
        "-Command".into(),
        "[System.Threading.Thread]::Sleep(1500)".into(),
    ];
    let args_a = args.clone();
    let exe = PathBuf::from(std::env::var_os("SystemRoot").unwrap())
        .join("System32/WindowsPowerShell/v1.0/powershell.exe");
    let exe_a = exe.clone();
    let first = std::thread::spawn(move || {
        process(
            &exe_a,
            &args_a,
            &cwd_a,
            &[],
            &a,
            Duration::from_secs(10),
            None,
            &|_| {},
            6,
        )
    });
    let second = std::thread::spawn(move || {
        process(
            &exe,
            &args,
            &cwd_b,
            &[],
            &b,
            Duration::from_secs(10),
            None,
            &|_| {},
            6,
        )
    });
    std::thread::sleep(Duration::from_millis(200));
    vector_parts_cancel("i2-job-a".into());
    assert!(first.join().unwrap().unwrap_err().contains("已取消"));
    assert!(second.join().unwrap().is_ok(), "取消不得终止另一任务的 Job");
    fs::remove_dir_all(root).unwrap();
}

fn mask_pixels(value: &Value, width: u64, height: u64) -> Vec<u8> {
    match value["format"].as_str().unwrap() {
        "rle" => {
            let mut pixels = Vec::new();
            for (i, n) in value["counts"].as_array().unwrap().iter().enumerate() {
                pixels.extend(std::iter::repeat_n(
                    if i % 2 == 1 { 255 } else { 0 },
                    n.as_u64().unwrap() as usize,
                ));
            }
            assert_eq!(pixels.len(), (width * height) as usize);
            pixels
        }
        "png" => {
            use base64::Engine;
            let png = base64::engine::general_purpose::STANDARD
                .decode(value["base64"].as_str().unwrap())
                .unwrap();
            image::load_from_memory(&png).unwrap().to_luma8().into_raw()
        }
        _ => panic!("未知掩码"),
    }
}

#[test]
fn real_test_root_rejects_escape_paths() {
    let project = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_path_buf();
    let cache = project.join("work/build-cache");
    assert!(real_test_root(&project, Some(&cache.join("new-test"))).is_ok());
    assert!(real_test_root(&project, Some(&cache)).is_err());
    assert!(real_test_root(&project, Some(&cache.join("../outside"))).is_err());
    assert!(real_test_root(&project, Some(Path::new("C:/outside"))).is_err());
    assert!(real_test_root(&project, Some(Path::new("relative"))).is_err());
}

#[cfg(windows)]
#[test]
fn real_test_root_rejects_junction_outside_cache() {
    let project = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_path_buf();
    let root = test_root("real-root-junction");
    let link = root.join("outside");
    junction(&link, &project);
    assert!(real_test_root(&project, Some(&link.join("new"))).is_err());
    fs::remove_dir(&link).unwrap();
    fs::remove_dir_all(root).unwrap();
}

#[test]
fn reference_threads_must_match_worker() {
    assert!(matching_threads(&json!({"cpu_threads": 8}), &json!({"cpuThreads": 8})).is_ok());
    assert!(
        matching_threads(&json!({"cpu_threads": 12}), &json!({"cpuThreads": 8}))
            .unwrap_err()
            .contains("参照线程数与产品不一致")
    );
    assert!(matching_threads(&json!({}), &json!({})).is_err());
}

fn real_test_root(project: &Path, override_root: Option<&Path>) -> Result<PathBuf, String> {
    let cache = project.join("work/build-cache");
    let root = override_root
        .map(Path::to_path_buf)
        .unwrap_or_else(|| cache.join("vr-i2-real-install"));
    let relative = root
        .strip_prefix(&cache)
        .map_err(|_| "测试根目录必须位于项目 work/build-cache 之下")?;
    if !root.is_absolute()
        || relative.as_os_str().is_empty()
        || relative
            .components()
            .any(|c| !matches!(c, std::path::Component::Normal(_)))
    {
        return Err("测试根目录必须位于项目 work/build-cache 之下".into());
    }
    let canonical_project = fs::canonicalize(project).map_err(|e| e.to_string())?;
    let canonical_cache = fs::canonicalize(&cache).map_err(|e| e.to_string())?;
    if !canonical_cache.starts_with(&canonical_project) {
        return Err("项目构建缓存目录不在项目之下".into());
    }
    let mut existing = root.as_path();
    while !existing.exists() {
        existing = existing.parent().ok_or("测试根目录无有效上级目录")?;
    }
    let resolved = fs::canonicalize(existing).map_err(|e| e.to_string())?;
    if !resolved.starts_with(&canonical_cache) || (root.exists() && resolved == canonical_cache) {
        return Err("测试根目录必须位于项目 work/build-cache 之下".into());
    }
    Ok(root)
}

fn matching_threads(reference: &Value, result: &Value) -> Result<(), String> {
    let reference_threads = reference["cpu_threads"].as_u64();
    let worker_threads = result["cpuThreads"].as_u64();
    if reference_threads.filter(|n| *n > 0).is_none() || reference_threads != worker_threads {
        return Err(format!(
            "参照线程数与产品不一致：参照 {reference_threads:?}，产品 {worker_threads:?}"
        ));
    }
    Ok(())
}

/// 仅接受已由外部脚本复制到项目缓存的环境，不接收真实 AppData 根目录。
#[test]
#[ignore = "需先复制真实安装到 work/build-cache，再在副本演练迁移和计时；零下载"]
fn copied_install_quick_status_benchmark() {
    let project = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_path_buf();
    let override_root = std::env::var_os("VECTOR_PARTS_STATUS_COPY").expect("必须显式指定安装副本");
    let root = real_test_root(&project, Some(Path::new(&override_root))).unwrap();
    assert!(
        root.join(".i2e-status-copy").is_file(),
        "只允许外部演练脚本创建的副本"
    );
    let registry_path = root.join("registry.json");
    let mut original: Value = serde_json::from_slice(&fs::read(&registry_path).unwrap()).unwrap();
    assert_eq!(original["files"].as_array().unwrap().len(), 23341);
    assert_eq!(original["fingerprint"], fingerprint());
    // 副本必须重定位 venv home；仅此测试夹具的 cfg 及其登记证据跟随副本。
    let home = locked_python(&root, &lock().unwrap())
        .unwrap()
        .parent()
        .unwrap()
        .to_path_buf();
    let cfg_path = root.join("runtime/pyvenv.cfg");
    let cfg = fs::read_to_string(&cfg_path)
        .unwrap()
        .lines()
        .map(|line| {
            if line
                .split_once('=')
                .is_some_and(|(key, _)| key.trim() == "home")
            {
                format!("home = {}", home.display())
            } else {
                line.into()
            }
        })
        .collect::<Vec<_>>()
        .join("\n")
        + "\n";
    fs::write(&cfg_path, cfg.as_bytes()).unwrap();
    for file in original["files"].as_array_mut().unwrap() {
        file.as_object_mut().unwrap().remove("mtime");
        if file["file"] == "runtime/pyvenv.cfg" {
            file["size"] = json!(cfg.len());
            file["sha256"] = json!(digest(cfg.as_bytes()));
        }
    }
    atomic_write(
        &registry_path,
        &serde_json::to_vec_pretty(&original).unwrap(),
    )
    .unwrap();
    let start = Instant::now();
    assert_eq!(check_status(&root, false).unwrap().state, "installed");
    let migration = start.elapsed();
    let migrated_bytes = fs::read(&registry_path).unwrap();
    let mut migrated: Value = serde_json::from_slice(&migrated_bytes).unwrap();
    assert!(migrated["files"]
        .as_array()
        .unwrap()
        .iter()
        .all(|f| f["mtime"].is_string()));
    for file in migrated["files"].as_array_mut().unwrap() {
        file.as_object_mut().unwrap().remove("mtime");
    }
    assert_eq!(original, migrated, "除 mtime 外全部登记证据保持不变");
    let mut timings = Vec::new();
    for _ in 0..3 {
        let start = Instant::now();
        assert_eq!(check_status(&root, false).unwrap().state, "installed");
        timings.push(start.elapsed().as_secs_f64());
        assert_eq!(
            fs::read(&registry_path).unwrap(),
            migrated_bytes,
            "快检不重写无变化的注册表"
        );
    }
    let report = json!({"files":23341,"migrationSeconds":migration.as_secs_f64(),"quickSeconds":timings,"root":root,"sourceUntouched":true});
    println!("{report}");
    fs::write(
        root.join("i2e-status-benchmark.json"),
        serde_json::to_vec_pretty(&report).unwrap(),
    )
    .unwrap();
    assert!(timings.iter().all(|n| *n <= 2.0), "快检目标不超过 2 秒");
}

/// 由沙箱外执行；只在指定 G 盘测试根安装，不读取/修改用户的正式安装。
#[test]
#[ignore = "真实下载约 1.4GB 并运行本机 Python，需在沙箱外执行"]
fn real_install_and_detect() {
    let project = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .parent()
        .unwrap()
        .to_path_buf();
    let override_root = std::env::var_os("VECTOR_PARTS_TEST_ROOT").map(PathBuf::from);
    let root = real_test_root(&project, override_root.as_deref()).unwrap();
    fs::create_dir_all(&root).unwrap();
    let tmp = project.join("work/build-cache/tmp");
    fs::create_dir_all(&tmp).unwrap();
    for key in ["TEMP", "TMP", "TMPDIR"] {
        std::env::set_var(key, &tmp);
    }
    let task = Task::start(format!("real-install-{}", std::process::id()), true).unwrap();
    let source = std::env::var("VECTOR_PARTS_SOURCE").unwrap_or_else(|_| "official".into());
    let sink = |event: Progress| {
        println!(
            "{} {}/{} {} / {}",
            event.stage, event.completed, event.steps, event.received, event.total
        )
    };
    assert_eq!(
        install(&root, &source, &task, false, &sink).unwrap().state,
        "installed"
    );
    drop(task);
    let input = fs::read(project.join("转矢量测试/画板 1.png")).unwrap();
    let task = Task::start(format!("real-detect-{}", std::process::id()), false).unwrap();
    let result = detect(&root, &input, &task, &sink).unwrap();
    fs::write(
        root.join("real-detect-result.json"),
        serde_json::to_vec_pretty(&result).unwrap(),
    )
    .unwrap();
    for group in 1..=3 {
        let expected: Value = serde_json::from_slice(
            &fs::read(project.join(format!(
                "work/vector-quality/eval/out/画板 1/gsam-t8-{group}.json"
            )))
            .unwrap(),
        )
        .unwrap();
        matching_threads(&expected, &result)
            .unwrap_or_else(|error| panic!("第 {group} 组：{error}"));
        let actual: Vec<_> = result["detections"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|d| d["group"] == group)
            .collect();
        let reference = expected["detections"].as_array().unwrap();
        assert_eq!(actual.len(), reference.len(), "第 {group} 组数量");
        for (a, b) in actual.iter().zip(reference) {
            assert_eq!(a["label"], b["label"]);
            assert_eq!(a["index"], b["index"]);
            assert_eq!(a["mask_pixels"], b["mask_pixels"]);
            for key in ["score", "sam_iou"] {
                assert!(
                    (a[key].as_f64().unwrap() - b[key].as_f64().unwrap()).abs() < 1e-4,
                    "第 {group} 组 {key}"
                );
            }
            for (a, b) in a["box_xyxy"]
                .as_array()
                .unwrap()
                .iter()
                .zip(b["box_xyxy"].as_array().unwrap())
            {
                assert!((a.as_f64().unwrap() - b.as_f64().unwrap()).abs() < 0.02);
            }
            let expected_mask = image::open(
                project
                    .join("work/vector-quality/eval/out/画板 1")
                    .join(b["mask_png"].as_str().unwrap()),
            )
            .unwrap()
            .to_luma8();
            assert_eq!(
                mask_pixels(
                    &a["mask"],
                    result["width"].as_u64().unwrap(),
                    result["height"].as_u64().unwrap()
                ),
                expected_mask.into_raw(),
                "第 {group} 组原尺寸二值掩码"
            );
        }
    }
    println!(
        "实测内存 {}；Job上限 {}",
        result["memory"],
        check_status(&root, false)
            .unwrap()
            .job_memory_limit
            .unwrap()
    );
}
