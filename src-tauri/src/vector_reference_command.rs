use std::path::Path;
use std::process::Command;

pub(super) fn reference_command(
    exe: &Path,
    task_dir: &Path,
    tolerance: f64,
    palette_colors: usize,
    threads: usize,
) -> Result<Command, String> {
    if !tolerance.is_finite() || !(0.5..=8.0).contains(&tolerance) {
        return Err("参考Quality tau无效：须为0.5至8的有限数值".into());
    }
    if !(2..=16).contains(&palette_colors) {
        return Err("参考Quality主体色数无效：须为2至16".into());
    }
    if !(1..=4).contains(&threads) {
        return Err("参考Quality线程数无效：须为1至4".into());
    }

    let input = task_dir.join("prepared-reference.png");
    let output = task_dir.join("prepared-reference.svg");
    let mut command = Command::new(exe);
    command
        .arg(&input)
        .arg("-o")
        .arg(&output)
        .arg("--mode")
        .arg("quality")
        .arg("--max-dim")
        .arg("0")
        .arg("--restore")
        .arg("off")
        .arg("--sr")
        .arg("off")
        .arg("--native-alpha")
        .arg("--min-area")
        .arg("0")
        .arg("--tau")
        .arg(format!("{tolerance:.2}"))
        .arg("--no-gradients")
        .arg("--colors")
        .arg(palette_colors.to_string())
        .arg("-q")
        .env("RAYON_NUM_THREADS", threads.to_string())
        .current_dir(task_dir);
    Ok(command)
}

// 仅已核验新能力的参考分支传原图；旧入口及其参数顺序保持不变。
pub(super) fn reference_source_command(
    exe: &Path,
    task_dir: &Path,
    tolerance: f64,
    palette_colors: usize,
    threads: usize,
) -> Result<Command, String> {
    let mut command = reference_command(exe, task_dir, tolerance, palette_colors, threads)?;
    command
        .arg("--source-band-original")
        .arg(task_dir.join("prepared-original.png"));
    Ok(command)
}

#[cfg(test)]
mod tests {
    use super::{reference_command, reference_source_command};
    use std::ffi::OsString;
    use std::path::{Path, PathBuf};
    use std::process::Command;

    fn build(tolerance: f64, colors: usize, threads: usize) -> Result<Command, String> {
        reference_command(
            Path::new("tools/ink vec/引擎.exe"),
            Path::new("任务 目录/参考 任务"),
            tolerance,
            colors,
            threads,
        )
    }

    fn args(command: &Command) -> Vec<OsString> {
        command.get_args().map(OsString::from).collect()
    }

    fn assert_chinese_error(result: Result<Command, String>) {
        let error = result.err().expect("无效输入必须返回 Err");
        assert!(!error.is_empty());
        assert!(
            error
                .chars()
                .any(|ch| ('\u{4e00}'..='\u{9fff}').contains(&ch)),
            "错误应为中文：{error}"
        );
    }

    #[test]
    fn constructs_exact_quality_command_with_unicode_paths_as_arguments() {
        let command = build(1.234, 7, 3).unwrap();
        assert_eq!(
            command.get_program(),
            Path::new("tools/ink vec/引擎.exe").as_os_str()
        );
        let task_dir = Path::new("任务 目录/参考 任务");
        let mut expected = vec![
            task_dir.join("prepared-reference.png").into_os_string(),
            OsString::from("-o"),
            task_dir.join("prepared-reference.svg").into_os_string(),
        ];
        expected.extend(
            [
                "--mode",
                "quality",
                "--max-dim",
                "0",
                "--restore",
                "off",
                "--sr",
                "off",
                "--native-alpha",
                "--min-area",
                "0",
                "--tau",
                "1.23",
                "--no-gradients",
                "--colors",
                "7",
                "-q",
            ]
            .into_iter()
            .map(OsString::from),
        );
        assert_eq!(args(&command), expected);
        assert_eq!(
            command.get_current_dir(),
            Some(Path::new("任务 目录/参考 任务"))
        );
        let envs: Vec<_> = command.get_envs().collect();
        assert_eq!(
            envs,
            vec![(
                std::ffi::OsStr::new("RAYON_NUM_THREADS"),
                Some(std::ffi::OsStr::new("3"))
            )]
        );
    }

    #[test]
    fn preserves_geometry_defaults_and_has_no_editability_or_model_inference() {
        let actual = args(&build(2.0, 8, 2).unwrap());
        for forbidden in [
            "--editability",
            "--no-geometry",
            "--no-detect-strokes",
            "--no-harmonize",
        ] {
            assert!(
                !actual.iter().any(|arg| arg == forbidden),
                "不应包含 {forbidden}"
            );
        }
        assert!(!actual
            .iter()
            .any(|arg| arg == "--model" || arg == "--detect-strokes"));
        assert!(actual.windows(2).any(|pair| pair == ["--mode", "quality"]));
        assert!(actual.iter().any(|arg| arg == "--native-alpha"));
    }

    #[test]
    fn accepts_tau_and_palette_boundaries_and_formats_tau() {
        for (tau, rendered) in [(0.5, "0.50"), (8.0, "8.00")] {
            for colors in [2, 16] {
                let command = build(tau, colors, 1).unwrap();
                let actual = args(&command);
                let tau_index = actual.iter().position(|arg| arg == "--tau").unwrap();
                assert_eq!(actual[tau_index + 1], rendered);
                let colors_index = actual.iter().position(|arg| arg == "--colors").unwrap();
                assert_eq!(actual[colors_index + 1], colors.to_string().as_str());
            }
        }
    }

    #[test]
    fn rejects_nonfinite_and_out_of_range_tau() {
        for tau in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 0.49, 8.01] {
            assert_chinese_error(build(tau, 8, 2));
        }
    }

    #[test]
    fn rejects_palette_outside_two_through_sixteen() {
        for colors in [0, 1, 17, usize::MAX] {
            assert_chinese_error(build(2.0, colors, 2));
        }
    }

    #[test]
    fn accepts_thread_boundaries_and_rejects_out_of_range_threads() {
        for threads in [1, 4] {
            let command = build(2.0, 8, threads).unwrap();
            let envs: Vec<_> = command.get_envs().collect();
            assert_eq!(
                envs[0].1,
                Some(std::ffi::OsStr::new(threads.to_string().as_str()))
            );
        }
        for threads in [0, 5, usize::MAX] {
            assert_chinese_error(build(2.0, 8, threads));
        }
    }

    #[test]
    fn joins_fixed_file_names_to_task_dir_without_splitting_spaces() {
        let task_dir = PathBuf::from("含 空格/独立 参考");
        let command = reference_command(Path::new("engine.exe"), &task_dir, 0.5, 2, 4).unwrap();
        let actual = args(&command);
        assert_eq!(
            actual[0],
            task_dir.join("prepared-reference.png").as_os_str()
        );
        assert_eq!(
            actual[2],
            task_dir.join("prepared-reference.svg").as_os_str()
        );
        assert_eq!(actual.len(), 20);
    }

    #[test]
    fn source_command_preserves_old_arguments_and_appends_one_unicode_path() {
        let exe = Path::new("工具 目录/引擎.exe");
        let task_dir = Path::new("任务 目录/原图 参考");
        let old = reference_command(exe, task_dir, 2.0, 8, 2).unwrap();
        let source = reference_source_command(exe, task_dir, 2.0, 8, 2).unwrap();
        let old_args = args(&old);
        let source_args = args(&source);
        assert_eq!(&source_args[..old_args.len()], old_args.as_slice());
        assert_eq!(source_args.len(), 22);
        assert_eq!(source_args[20], "--source-band-original");
        assert_eq!(source_args[21], task_dir.join("prepared-original.png"));
        assert_eq!(source.get_program(), old.get_program());
        assert_eq!(source.get_current_dir(), old.get_current_dir());
        assert_eq!(
            source.get_envs().collect::<Vec<_>>(),
            old.get_envs().collect::<Vec<_>>()
        );
    }

    #[test]
    fn source_command_preserves_validation() {
        let exe = Path::new("engine.exe");
        let task_dir = Path::new("task");
        for (tau, colors, threads) in [(f64::NAN, 8, 2), (2.0, 1, 2), (2.0, 8, 0)] {
            assert_chinese_error(reference_source_command(
                exe, task_dir, tau, colors, threads,
            ));
        }
    }
}
