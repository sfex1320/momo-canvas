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
    let image_path = std::env::var_os("VECTOR_PARTS_TEST_IMAGE").map(PathBuf::from)
        .unwrap_or_else(|| project.join("转矢量测试/画板 1.png"));
    let input = fs::read(image_path).unwrap();
    let task = Task::start(format!("real-detect-{}", std::process::id()), false).unwrap();
    let result = detect(&root, &input, &task, &sink).unwrap();
    fs::write(
        root.join("real-detect-result.json"),
        serde_json::to_vec_pretty(&result).unwrap(),
    )
    .unwrap();
    assert!(result["detections"].is_array(), "检测必须成功返回部件列表");
    for group in 1..=3 {
        let expected_path = project.join(format!("work/vector-quality/eval/out/画板 1/gsam-t8-{group}.json"));
        let expected_bytes = match fs::read(&expected_path) {
            Ok(bytes) => bytes,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => {
                println!("跳过第 {group} 组逐项对比：参照文件不存在 {}；本轮仅断言检测成功", expected_path.display());
                continue;
            }
            Err(e) => panic!("读取参照文件失败：{e}"),
        };
        let expected: Value = serde_json::from_slice(&expected_bytes).unwrap();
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

// 所有下载测试仅监听回环地址，不依赖外网、Python 或模型。
fn download_server(count: usize, serve: impl Fn(usize, String, &mut std::net::TcpStream) + Send + 'static)
    -> (String, std::thread::JoinHandle<()>) {
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();
    let url = format!("http://{}/model", listener.local_addr().unwrap());
    listener.set_nonblocking(true).unwrap();
    let handle = std::thread::spawn(move || {
        let deadline = Instant::now() + Duration::from_secs(35);
        for i in 0..count {
            let mut stream = loop {
                match listener.accept() {
                    Ok((stream, _)) => break stream,
                    Err(e) if e.kind() == std::io::ErrorKind::WouldBlock => {
                        assert!(Instant::now() < deadline, "等待第 {} 个请求超时", i + 1);
                        std::thread::sleep(Duration::from_millis(10));
                    }
                    Err(e) => panic!("本地服务器失败：{e}"),
                }
            };
            // Windows 接受的 socket 可能继承 listener 的非阻塞标记。
            stream.set_nonblocking(false).unwrap();
            stream.set_read_timeout(Some(Duration::from_secs(3))).unwrap();
            let mut headers = Vec::new();
            while !headers.ends_with(b"\r\n\r\n") {
                let mut byte = [0];
                assert_eq!(stream.read(&mut byte).unwrap(), 1);
                headers.push(byte[0]);
                assert!(headers.len() < 16384);
            }
            serve(i, String::from_utf8(headers).unwrap().to_ascii_lowercase(), &mut stream);
        }
    });
    (url, handle)
}
fn reply(stream: &mut std::net::TcpStream, status: &str, headers: &str, body: &[u8]) {
    write!(stream, "HTTP/1.1 {status}\r\nConnection: close\r\n{headers}\r\n").unwrap();
    stream.write_all(body).unwrap();
    stream.flush().unwrap();
}
fn local_download(name: &str, prefix: &[u8], count: usize,
    serve: impl Fn(usize, String, &mut std::net::TcpStream) + Send + 'static,
    hash: &str) -> (Result<(), String>, PathBuf, Vec<Progress>) {
    let root = test_root(name);
    let path = root.join("model.bin");
    if !prefix.is_empty() { fs::write(path.with_extension("download"), prefix).unwrap(); }
    let (url, server) = download_server(count, serve);
    let task = Task::start(name.into(), true).unwrap();
    let events = Mutex::new(Vec::new());
    let result = download(&url, &path, 6, hash, &task, true, 5, &|p| events.lock().unwrap().push(p));
    server.join().unwrap();
    (result, path, events.into_inner().unwrap())
}
#[test]
fn download_resumes_after_disconnect() {
    let (result, path, events) = local_download("download-disconnect", b"", 2, |i, headers, stream| {
        if i == 0 {
            assert!(!headers.contains("range:"));
            reply(stream, "200 OK", "Content-Length: 6\r\n", b"abc");
        } else {
            assert!(headers.contains("range: bytes=3-\r\n"), "{headers}");
            reply(stream, "206 Partial Content", "Content-Length: 3\r\nContent-Range: bytes 3-5/6\r\n", b"def");
        }
    }, &digest(b"abcdef"));
    result.unwrap();assert_eq!(fs::read(&path).unwrap(), b"abcdef");
    assert!(events.iter().any(|p| p.stage == "网络中断，第 1 次重试" && p.received == 3));
    assert!(events.iter().any(|p| p.stage == "继续下载 model.bin" && p.received == 3));
}
#[test]
fn download_ignored_range_restarts() {
    let (result, path, _) = local_download("download-ignore", b"abc", 1, |_, headers, stream| {
        assert!(headers.contains("range: bytes=3-"));
        reply(stream, "200 OK", "Content-Length: 6\r\n", b"abcdef");
    }, &digest(b"abcdef"));
    result.unwrap();assert_eq!(fs::read(path).unwrap(), b"abcdef");
}
#[test]
fn download_416_restarts() {
    let (result, path, _) = local_download("download-416", b"abc", 2, |i, headers, stream| {
        if i == 0 {
            assert!(headers.contains("range: bytes=3-"));
            reply(stream, "416 Range Not Satisfiable", "Content-Length: 0\r\n", b"");
        } else {
            assert!(!headers.contains("range:"));
            reply(stream, "200 OK", "Content-Length: 6\r\n", b"abcdef");
        }
    }, &digest(b"abcdef"));
    result.unwrap();assert_eq!(fs::read(path).unwrap(), b"abcdef");
}
#[test]
fn download_complete_partial_needs_no_request() {
    let root = test_root("download-complete");let path = root.join("model.bin");
    fs::write(path.with_extension("download"), b"abcdef").unwrap();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();listener.set_nonblocking(true).unwrap();
    let task = Task::start("download-complete".into(), true).unwrap();
    download(&format!("http://{}/model", listener.local_addr().unwrap()), &path, 6, &digest(b"abcdef"), &task, true, 5, &|_| {}).unwrap();
    assert_eq!(fs::read(path).unwrap(), b"abcdef");
    assert_eq!(listener.accept().unwrap_err().kind(), std::io::ErrorKind::WouldBlock);
}
#[test]
fn download_wrong_hash_clears_partial() {
    let (result, path, _) = local_download("download-hash", b"", 1, |_, _, stream| {
        reply(stream, "200 OK", "Content-Length: 6\r\n", b"abcdef");
    }, &digest(b"xxxxxx"));
    assert!(result.unwrap_err().contains("校验失败，已清除半成品，请重试"));
    assert!(!path.exists());assert!(!path.with_extension("download").exists());
}
#[test]
fn download_cancel_retains_partial() {
    let root = test_root("download-cancel");let path = root.join("model.bin");
    fs::write(path.with_extension("download"), b"abc").unwrap();
    let (url, server) = download_server(1, |_, headers, _| {
        assert!(headers.contains("range: bytes=3-"));std::thread::sleep(Duration::from_millis(500));
    });
    let task = Task::start("download-cancel".into(), true).unwrap();let flag = task.canceled.clone();
    let cancel = std::thread::spawn(move || {std::thread::sleep(Duration::from_millis(250));flag.store(true, Ordering::Release);});
    let result = download(&url, &path, 6, &digest(b"abcdef"), &task, true, 5, &|_| {});
    cancel.join().unwrap();server.join().unwrap();
    assert_eq!(result.unwrap_err(), "已取消部件识别任务");
    assert_eq!(fs::read(path.with_extension("download")).unwrap(), b"abc");
}
#[test]
fn download_retries_exhausted_retains_partial() {
    let (result, path, events) = local_download("download-exhausted", b"a", 4, |_, headers, stream| {
        assert!(headers.contains("range: bytes=1-"));
        reply(stream, "206 Partial Content", "Content-Length: 5\r\nContent-Range: bytes 1-5/6\r\n", b"");
    }, &digest(b"abcdef"));
    assert!(result.unwrap_err().contains("已保留"));
    assert_eq!(fs::read(path.with_extension("download")).unwrap(), b"a");
    assert_eq!(events.iter().filter(|p| p.stage.contains("次重试")).count(), 3);
}
#[test]
fn download_oversized_response_rejected() {
    let (result, path, _) = local_download("download-oversized", b"", 1, |_, _, stream| {
        reply(stream, "200 OK", "Content-Length: 7\r\n", b"abcdefg");
    }, &digest(b"abcdef"));
    let error = result.unwrap_err();assert!(error.contains("锁定大小"));assert!(error.contains("校验失败"));
    assert!(!path.exists());assert!(!path.with_extension("download").exists());
}
#[test]
fn download_invalid_content_range_restarts() {
    for (name, range) in [("start", "bytes 2-4/6"), ("total", "bytes 3-5/7"), ("missing", "")] {
        let range = range.to_string();
        let (result, path, _) = local_download(&format!("download-range-{name}"), b"abc", 2, move |i, headers, stream| {
            if i == 0 {
                assert!(headers.contains("range: bytes=3-"));
                reply(stream, "206 Partial Content", &format!("Content-Length: 3\r\nContent-Range: {range}\r\n"), b"def");
            } else {
                assert!(!headers.contains("range:"));reply(stream, "200 OK", "Content-Length: 6\r\n", b"abcdef");
            }
        }, &digest(b"abcdef"));
        result.unwrap();assert_eq!(fs::read(path).unwrap(), b"abcdef");
    }
}
#[test]
fn download_redirect_keeps_range_across_hosts() {
    let (target, target_server) = download_server(1, |_, headers, stream| {
        assert!(headers.contains("range: bytes=3-"));assert!(!headers.contains("if-range:"));
        reply(stream, "206 Partial Content", "Content-Length: 3\r\nContent-Range: bytes 3-5/6\r\n", b"def");
    });
    let target = target.replace("127.0.0.1", "localhost");
    let (result, path, _) = local_download("download-redirect", b"abc", 1, move |_, headers, stream| {
        assert!(headers.contains("range: bytes=3-"));
        reply(stream, "302 Found", &format!("Location: {target}\r\nContent-Length: 0\r\n"), b"");
    }, &digest(b"abcdef"));
    target_server.join().unwrap();result.unwrap();assert_eq!(fs::read(path).unwrap(), b"abcdef");
}
#[test]
fn download_http_4xx_does_not_retry() {
    let (result, path, events) = local_download("download-404", b"abc", 1, |_, _, stream| {
        reply(stream, "404 Not Found", "Content-Length: 0\r\n", b"");
    }, &digest(b"abcdef"));
    assert!(result.unwrap_err().contains("404"));assert_eq!(fs::read(path.with_extension("download")).unwrap(), b"abc");
    assert!(!events.iter().any(|p| p.stage.contains("次重试")));
}
#[test]
fn download_oversized_partial_restarts() {
    let (result, path, _) = local_download("download-old-oversized", b"abcdefg", 1, |_, headers, stream| {
        assert!(!headers.contains("range:"));reply(stream, "200 OK", "Content-Length: 6\r\n", b"abcdef");
    }, &digest(b"abcdef"));
    result.unwrap();assert_eq!(fs::read(path).unwrap(), b"abcdef");
}

#[test]
fn partial_status_counts_downloads_and_size_matched_models_without_hashing() {
    let root = test_root("partial-status");let mut data = lock().unwrap();
    let model = &mut data.models[0];
    model.files[0].size = 3;model.files[0].sha256 = digest(b"abc");
    let folder = root.join("models").join(model.repo.replace('/', "_"));
    let complete = folder.join(&model.files[0].file);
    fs::create_dir_all(complete.parent().unwrap()).unwrap();fs::write(&complete, b"abc").unwrap();
    fs::create_dir_all(folder.join("nested")).unwrap();
    fs::write(folder.join("nested/model.download"), b"part").unwrap();
    fs::write(folder.join("unlocked.bin"), b"do not count").unwrap();
    let status = check_status_with_lock(&root, false, None, &data).unwrap();
    assert_eq!(status.state, "notInstalled");assert_eq!(status.partial_bytes, Some(7));
    assert_eq!(serde_json::to_value(status).unwrap()["partialBytes"], 7);
    fs::write(&complete, b"bad").unwrap();
    // 显示进度只看大小，即使同大小内容不符也计入；安装仍必须拒绝错误哈希。
    assert_eq!(check_status_with_lock(&root, false, None, &data).unwrap().partial_bytes, Some(7));
    assert!(!verify(&complete, 3, &digest(b"abc"), None).unwrap());
    fs::write(complete, b"short").unwrap();
    assert_eq!(check_status_with_lock(&root, false, None, &data).unwrap().partial_bytes, Some(4));
}
#[test]
fn download_cancel_during_backoff_retains_partial() {
    let root = test_root("download-cancel-backoff");let path = root.join("model.bin");
    fs::write(path.with_extension("download"), b"abc").unwrap();
    let (url, server) = download_server(1, |_, _, stream| {
        reply(stream, "206 Partial Content", "Content-Length: 3\r\nContent-Range: bytes 3-5/6\r\n", b"");
    });
    let task = Task::start("download-cancel-backoff".into(), true).unwrap();
    let start = Instant::now();
    let result = download(&url, &path, 6, &digest(b"abcdef"), &task, true, 5, &|event| {
        if event.stage.contains("次重试") { task.canceled.store(true, Ordering::Release); }
    });
    server.join().unwrap();assert_eq!(result.unwrap_err(), "已取消部件识别任务");
    assert!(start.elapsed() < Duration::from_secs(2));assert_eq!(fs::read(path.with_extension("download")).unwrap(), b"abc");
}
#[test]
fn download_short_successful_body_resumes() {
    let (result, path, _) = local_download("download-short", b"", 2, |i, headers, stream| {
        if i == 0 {
            reply(stream, "200 OK", "Content-Length: 3\r\n", b"abc");
        } else {
            assert!(headers.contains("range: bytes=3-"), "{headers}");
            reply(stream, "206 Partial Content", "Content-Length: 3\r\nContent-Range: bytes 3-5/6\r\n", b"def");
        }
    }, &digest(b"abcdef"));
    result.unwrap();assert_eq!(fs::read(&path).unwrap(), b"abcdef");
    assert!(verify(&path, 6, &digest(b"abcdef"), None).unwrap());
    assert!(!path.with_extension("download").exists());
}

#[test]
fn download_segmented_206_resumes_until_hash_verified() {
    let (result, path, events) = local_download("download-segmented", b"", 6, |i, headers, stream| {
        if i == 0 { assert!(!headers.contains("range:")); }
        else { assert!(headers.contains(&format!("range: bytes={i}-")), "{headers}"); }
        reply(stream, "206 Partial Content", &format!("Content-Length: 1\r\nContent-Range: bytes {i}-{i}/6\r\n"), &b"abcdef"[i..i+1]);
    }, &digest(b"abcdef"));
    result.unwrap();assert_eq!(fs::read(&path).unwrap(), b"abcdef");
    assert!(verify(&path, 6, &digest(b"abcdef"), None).unwrap());
    assert!(!path.with_extension("download").exists());
    assert_eq!(events.iter().filter(|p| p.stage.contains("次重试")).count(), 5);
}

#[test]
fn download_progress_resets_retries_after_stalled_attempts() {
    let (result, path, events) = local_download("download-progress-reset", b"", 9, |i, headers, stream| {
        let offset = i / 2;
        if offset == 0 { assert!(!headers.contains("range:")); }
        else { assert!(headers.contains(&format!("range: bytes={offset}-")), "{headers}"); }
        if i % 2 == 0 && i < 8 {
            reply(stream, "503 Service Unavailable", "Content-Length: 0\r\n", b"");
        } else {
            // 有字节写入但提前断流；最后一次正常补完。
            let end = if i == 8 { 6 } else { offset + 1 };
            reply(stream, "206 Partial Content", &format!("Content-Length: {}\r\nContent-Range: bytes {offset}-5/6\r\n", 6-offset), &b"abcdef"[offset..end]);
        }
    }, &digest(b"abcdef"));
    result.unwrap();assert_eq!(fs::read(&path).unwrap(), b"abcdef");
    assert!(verify(&path, 6, &digest(b"abcdef"), None).unwrap());
    let retries: Vec<_> = events.iter().filter(|p| p.stage.contains("次重试")).map(|p| p.stage.as_str()).collect();
    assert_eq!(retries, vec!["网络中断，第 1 次重试", "网络中断，第 1 次重试", "网络中断，第 2 次重试", "网络中断，第 1 次重试", "网络中断，第 2 次重试", "网络中断，第 1 次重试", "网络中断，第 2 次重试", "网络中断，第 1 次重试"]);
}

#[test]
fn download_short_body_cancel_retains_new_bytes() {
    let root = test_root("download-short-cancel");let path = root.join("model.bin");
    let (url, server) = download_server(1, |_, _, stream| {
        reply(stream, "200 OK", "Content-Length: 3\r\n", b"abc");
    });
    let task = Task::start("download-short-cancel".into(), true).unwrap();
    let result = download(&url, &path, 6, &digest(b"abcdef"), &task, true, 5, &|event| {
        if event.stage.contains("次重试") { task.canceled.store(true, Ordering::Release); }
    });
    server.join().unwrap();assert_eq!(result.unwrap_err(), "已取消部件识别任务");
    assert_eq!(fs::read(path.with_extension("download")).unwrap(), b"abc");
    assert!(!path.exists());
}

#[test]
fn download_oversized_chunked_response_rejected() {
    let (result, path, _) = local_download("download-oversized-chunked", b"abc", 1, |_, _, stream| {
        reply(stream, "206 Partial Content", "Transfer-Encoding: chunked\r\nContent-Range: bytes 3-5/6\r\n", b"4\r\ndefg\r\n0\r\n\r\n");
    }, &digest(b"abcdef"));
    assert!(result.unwrap_err().contains("锁定大小"));
    assert!(!path.exists());assert!(!path.with_extension("download").exists());
}
#[test]
fn download_complete_bad_partial_checked_without_request() {
    let root = test_root("download-complete-bad");let path = root.join("model.bin");
    fs::write(path.with_extension("download"), b"xxxxxx").unwrap();
    let listener = std::net::TcpListener::bind("127.0.0.1:0").unwrap();listener.set_nonblocking(true).unwrap();
    let task = Task::start("download-complete-bad".into(), true).unwrap();
    let error = download(&format!("http://{}/model", listener.local_addr().unwrap()), &path, 6, &digest(b"abcdef"), &task, true, 5, &|_| {}).unwrap_err();
    assert!(error.starts_with("部件模型下载失败："));assert!(error.contains("校验失败，已清除半成品，请重试"));
    assert!(!path.with_extension("download").exists());assert!(!path.exists());
    assert_eq!(listener.accept().unwrap_err().kind(), std::io::ErrorKind::WouldBlock);
}
#[test]
fn download_different_source_resumes_retained_bytes() {
    let root = test_root("download-change-source");let path = root.join("model.bin");
    let task = Task::start("download-change-source-first".into(), true).unwrap();
    let (url, server) = download_server(1, |_, _, stream| {
        reply(stream, "200 OK", "Content-Length: 6\r\n", b"abc");
    });
    let result = download(&url, &path, 6, &digest(b"abcdef"), &task, true, 5, &|event| {
        if event.stage.contains("次重试") { task.canceled.store(true, Ordering::Release); }
    });
    server.join().unwrap();assert!(result.unwrap_err().contains("已取消"));
    assert_eq!(fs::read(path.with_extension("download")).unwrap(), b"abc");
    let (mirror, server) = download_server(1, |_, headers, stream| {
        assert!(headers.contains("range: bytes=3-"));assert!(!headers.contains("if-range:"));
        reply(stream, "206 Partial Content", "Content-Length: 3\r\nContent-Range: bytes 3-5/6\r\nETag: different-source\r\n", b"def");
    });
    let task = Task::start("download-change-source-second".into(), true).unwrap();
    download(&mirror.replace("127.0.0.1", "localhost"), &path, 6, &digest(b"abcdef"), &task, true, 5, &|_| {}).unwrap();
    server.join().unwrap();assert_eq!(fs::read(path).unwrap(), b"abcdef");
}
