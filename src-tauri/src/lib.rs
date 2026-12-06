mod store_serialization;
mod app_shortcuts;
mod comfy_launcher;
mod runtime_env;
mod mirror_download;
mod comfy_local_read;
mod assistant_sources;
mod texture_line;
mod enhance2;
mod codex_bridge;
mod runtime_log;
mod owned_process_cleanup;
mod proxy_core;
mod local_asr;
mod vector_parts;
mod poster_local;
mod flat_art;
mod export;
mod host_layout;
mod vector_external;
mod face;
mod geom;
mod layer_export;
mod local_llm;
mod media_probe;
mod media_video_decode;
mod production_tools;
mod media_render;
mod media_process;
mod media_extract;
mod model_cache;
mod denoise;
mod skin_texture;
mod image_readback;
mod project_pack;
mod sr;
#[cfg(test)] mod sr_bench;
mod vec;
mod vec_score;
mod dpapi;
mod shortcut;
mod sysmon;
mod eagle_bridge;
mod eagle_plugin_server;
mod photoshop_bridge_server;
mod comfy_sync;
mod comfy_bridge;
mod comfy_models;
mod mcp_local;
mod sysproxy;

use tauri::ipc::Channel;

/// 本地超分（阶段一）：吃输入图字节 + 模型路径 + 配置，跑 DirectML 推理，原子写输出。
/// 进度经 on_event Channel 回前端；任务可被 enhance_cancel 取消（tile 粒度）。
#[tauri::command]
async fn enhance_upscale(
    task_id: String,
    input_bytes: Vec<u8>,
    out_path: String,
    model_path: String,
    config: sr::EnhanceConfig,
    on_event: Channel<sr::SrEvent>,
) -> Result<sr::EnhanceResult, String> {
    // 推理是 CPU+GPU 混合的同步阻塞活，放进 spawn_blocking 不阻塞 Tauri 主线程/异步运行时
    let res = tauri::async_runtime::spawn_blocking(move || {
        sr::run(
            &task_id,
            &input_bytes,
            &out_path,
            &model_path,
            &config,
            &on_event,
        )
    })
    .await
    .map_err(|e| format!("推理任务异常: {}", e))?;
    res
}

/// 取消某个进行中的超分任务（tile 之间生效）
#[tauri::command]
fn enhance_cancel(task_id: String) {
    sr::request_cancel(&task_id);
}

/// 图像转矢量（VTracer，本地 CPU）。位图 → 安全 SVG，写 out_path，回 SVG 文本 + 统计。
/// 批次5：多候选 + 质量档，进度经 on_event Channel 回前端（分析/候选 k/N/评分/后处理/完成）。
#[tauri::command]
async fn vectorize_image(
    task_id: String,
    input_bytes: Vec<u8>,
    reference_bytes: Option<Vec<u8>>,
    out_path: String,
    config: vec::VectorizeConfig,
    on_event: Channel<vec::VecEvent>,
) -> Result<vec::VectorizeResult, String> {
    tauri::async_runtime::spawn_blocking(move || {
        vec::run(
            &task_id,
            &input_bytes,
            reference_bytes.as_deref(),
            &out_path,
            &config,
            &on_event,
        )
    })
    .await
    .map_err(|e| format!("矢量化任务异常: {}", e))?
}

/// 取消矢量化任务。VTracer 单个候选内部不可中断，在当前候选结束后、评分或下一候选前生效。
#[tauri::command]
fn vectorize_cancel(task_id: String) {
    vec::request_cancel(&task_id);
}

host_layout::tauri_commands!();

/// 探测本机是否安装 Illustrator / CorelDRAW（前端据此显隐 AI/CDR 导出按钮）
#[tauri::command]
fn vector_export_apps() -> export::AppsStatus {
    export::detect_apps()
}

/// SVG → 原生 .ai / .cdr（COM 自动化，spawn_blocking 不阻塞 UI；超时只终止本任务 cscript）
#[tauri::command]
async fn vector_export(
    svg: String,
    format: String,
    out_path: String,
    w_mm: f64,
    h_mm: f64,
) -> Result<export::ExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || export::run(&svg, &format, &out_path, w_mm, h_mm))
        .await
        .map_err(|e| format!("导出任务异常: {}", e))?
}

#[tauri::command]
async fn parts_vector_pdf(svg_path: String, out_path: String, w_mm: f64, h_mm: f64, allow_embedded_images: bool, allow_live_text: bool) -> Result<export::ExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || export::parts_vector_pdf_from_path(&svg_path, &out_path, w_mm, h_mm, allow_embedded_images, allow_live_text))
        .await
        .map_err(|e| format!("原位矢量 PDF 任务异常：{}", e))?
}

#[tauri::command]
async fn layer_export_photoshop_tiff(
    png_path: String,
    layer_info_path: String,
    out_path: String,
    dpi: u32,
) -> Result<layer_export::LayerExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || layer_export::export_photoshop_tiff_from_paths(&png_path, &layer_info_path, &out_path, dpi))
        .await
        .map_err(|e| format!("分层 TIFF 任务异常：{}", e))?
}

#[tauri::command]
async fn layer_export_rgb_tiff(png_path: String, out_path: String, dpi: u32) -> Result<layer_export::LayerExportResult, String> {
    tauri::async_runtime::spawn_blocking(move || layer_export::export_rgb_tiff_from_path(&png_path, &out_path, dpi))
        .await
        .map_err(|e| format!("印刷 TIFF 任务异常：{}", e))?
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let mut context = tauri::generate_context!();
    let qa_profile = if cfg!(debug_assertions) && context.config().identifier == "site.jinpengi.momo.workbench.qa" {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../work/build-cache/momo-workbench/native-qa").canonicalize()
            .expect("workbench QA directory must exist");
        let profile = std::path::PathBuf::from(std::env::var_os("MOMO_WORKBENCH_QA_PROFILE").expect("missing workbench QA profile"))
            .canonicalize().expect("workbench QA profile must exist");
        assert!(profile.starts_with(&root) && profile != root, "invalid workbench QA profile");
        Some(profile)
    } else { None };
    let qa_window = qa_profile.as_ref().map(|_| {
        let window = &mut context.config_mut().app.windows[0];
        window.create = false;
        if std::env::args_os().any(|arg| arg == "--workbench-preview") {
            window.visible = true;
            window.title = "MOMO 全能工作台 · 试验版".into();
        }
        window.clone()
    });
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_store::Builder::new().default_serialize_fn(store_serialization::serialize_store).build());
    let builder = if qa_profile.is_none() {
        builder.plugin(tauri_plugin_window_state::Builder::default().build())
    } else { builder };
    let app = builder
        // 资产原生拖出（拖到资源管理器/第三方软件）
        .plugin(tauri_plugin_drag::init())
        // 自动更新（安装版）+ 进程重启
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_process::init())
        // 系统资源监控（CPU/内存/GPU/显存），画布右上角仪表盘轮询
        .manage(sysmon::SysmonState::new())
        // 本地桥前端事件需要主窗口句柄
        .setup(move |app| {
            runtime_log::install(app.handle(), qa_profile.as_deref());
            if let (Some(profile), Some(config)) = (&qa_profile, &qa_window) {
                tauri::WebviewWindowBuilder::from_config(app, config)?
                    .data_directory(profile.join("webview2"))
                    .build()?;
            }
            let _ = eagle_plugin_server::APP_HANDLE.set(app.handle().clone());
            let _ = photoshop_bridge_server::APP_HANDLE.set(app.handle().clone());
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            host_layout_detect,
            host_layout_execute,
            host_layout_stage_assets,
            export::import_cdr_preview,
            proxy_core::proxy_core_start,
            proxy_core::proxy_core_stop,
            proxy_core::proxy_core_status,
            proxy_core::proxy_env_detect,
            mcp_local::mcp_local_start,
            mcp_local::mcp_local_stop,
            mcp_local::mcp_local_status,
            mcp_local::mcp_local_publish,
            mcp_local::mcp_local_poll,
            mcp_local::mcp_local_complete,
            photoshop_bridge_server::photoshop_bridge_start,
            photoshop_bridge_server::photoshop_bridge_stop,
            photoshop_bridge_server::photoshop_bridge_assets,
            photoshop_bridge_server::photoshop_bridge_read_asset,
            photoshop_bridge_server::photoshop_bridge_worker,
            photoshop_bridge_server::photoshop_bridge_model_jobs,
            photoshop_bridge_server::photoshop_bridge_model_update,
            photoshop_bridge_server::photoshop_bridge_model_publish,
            poster_local::poster_local,
            poster_local::poster_cancel,
            local_asr::local_asr_status,
            local_asr::local_asr_bind,
            local_asr::local_asr_scan,
            local_asr::local_asr_install,
            local_asr::local_asr_transcribe,
            local_asr::local_asr_cancel,
            vector_parts::vector_parts_status,
            vector_parts::vector_parts_install,
            vector_parts::vector_parts_detect,
            vector_parts::vector_parts_cancel,
            vector_parts::vector_parts_uninstall,
            codex_bridge::codex_bridge_status,
            codex_bridge::codex_bridge_generate,
            codex_bridge::codex_original_tasks,
            codex_bridge::codex_recover_original,
            codex_bridge::codex_bridge_text,
            codex_bridge::codex_bridge_cancel,
            production_tools::production_detect,
            production_tools::production_run,
            texture_line::texture_line_installation,
            texture_line::texture_line_job,
            production_tools::production_cancel,
            enhance_upscale,
            enhance_cancel,
            denoise::denoise_run,
            denoise::denoise_cancel,
            skin_texture::skin_texture_run,
            skin_texture::skin_texture_cancel,
            vectorize_image,
            vectorize_cancel,
            vector_export_apps,
            vector_external::vector_external_status,
            vector_external::vector_external_trace,
            vector_external::vector_external_cancel,
            vector_external::open_with_illustrator,
            vector_export,
            parts_vector_pdf,
            layer_export_photoshop_tiff,
            layer_export_rgb_tiff,
            // 本地 GGUF 推理引擎（llama-server）受控子进程管理
            local_llm::detect_llama_server,
            local_llm::set_llama_server_path,
            local_llm::start_local_llm,
            local_llm::stop_local_llm,
            local_llm::get_local_llm_status,
            local_llm::get_local_llm_logs,
            // API Key 落盘加密（DPAPI，绑定当前 Windows 用户）
            dpapi::dpapi_encrypt,
            dpapi::dpapi_decrypt,
            // 便携版首次启动创建桌面快捷方式
            shortcut::create_desktop_shortcut,
            app_shortcuts::shortcut_inspect,
            comfy_launcher::comfy_launcher_discover,
            comfy_launcher::comfy_launch_direct,
            comfy_launcher::comfy_bg_status,
            comfy_launcher::comfy_bg_logs,
            comfy_launcher::comfy_bg_stop,
            runtime_env::runtime_env_detect,
            mirror_download::runtime_mirror_download,
            mirror_download::runtime_mirror_cancel,
            mirror_download::runtime_install_component,
            app_shortcuts::shortcut_launch,
            // 系统资源监控（画布仪表盘）
            sysmon::system_stats,
            // Eagle 资产桥：流式复制/指纹 + 插件环回桥
            eagle_bridge::eagle_file_fingerprint,
            eagle_bridge::eagle_copy_into_assets,
            eagle_bridge::eagle_locate_item_file,
            eagle_plugin_server::eagle_bridge_start,
            eagle_plugin_server::eagle_bridge_stop,
            eagle_plugin_server::eagle_plugin_dir,
            // 导演台 2.0：媒体探测/正式渲染（外部 ffmpeg）/可移植项目包
            media_probe::media_locate,
            media_probe::media_probe,
            media_video_decode::media_video_decode,
            media_video_decode::media_video_decode_cancel,
            media_render::media_render,
            media_render::media_render_cancel,
            // 导演台 3.0：媒体提取（22 帧微参考/稳定尾帧/缩略图/裁剪，方案 §9.2）
            media_extract::extract_micro_reference,
            media_extract::extract_bridge_frame,
            media_extract::extract_thumbnail,
            media_extract::trim_media,
            project_pack::pack_export,
            project_pack::pack_import,
            project_pack::pack_copy_assets,
            // Comfy 工作流无感同步：扫描/监听/哈希/探测/正文与版本存储（规格 §4.2）
            comfy_sync::comfy_sync_scan,
            comfy_sync::comfy_sync_hash_file,
            comfy_sync::comfy_sync_read_file,
            comfy_local_read::comfy_local_read,
            comfy_local_read::comfy_local_read_cancel,
            assistant_sources::assistant_read_path,
            assistant_sources::assistant_read_web,
            comfy_sync::comfy_sync_detect_dirs,
            comfy_sync::comfy_sync_path_kind,
            comfy_sync::comfy_sync_watch,
            comfy_sync::comfy_sync_unwatch,
            comfy_sync::comfy_sync_write_workflow,
            comfy_sync::comfy_sync_read_workflow,
            comfy_sync::comfy_sync_write_revision,
            comfy_sync::comfy_sync_list_revisions,
            comfy_sync::comfy_sync_read_revision,
            comfy_sync::comfy_sync_delete_revisions,
            comfy_sync::comfy_sync_delete_workflow,
            // M2 双向写回：原子替换源文件（授权根目录校验在命令内）
            comfy_sync::comfy_sync_write_source,
            // M3 同步桥：ComfyUI 前端扩展（保存即时通知 / 在 ComfyUI 中打开）的本地服务与一键安装
            comfy_bridge::comfy_bridge_start,
            comfy_bridge::comfy_bridge_stop,
            comfy_bridge::comfy_bridge_set_pending_open,
            comfy_bridge::comfy_bridge_install,
            comfy_models::comfy_model_scan,
            comfy_models::comfy_model_register,
            // 系统代理状态（死代理检测：公网请求秒败时排查 VPN 没开但代理残留）
            sysproxy::get_system_proxy
        ])
        .build(context)
        .expect("error while building tauri application");

    app.run(|_app_handle, event| {
        // 应用退出时停掉所有 MOMO 自己启动的 llama-server（不影响用户外部启动的）
        // ExitRequested：窗口请求关闭时；Exit：应用真正退出时（含 app.exit / 系统关机）
        // 两个都处理，确保任何退出路径都清理子进程
        match event {
            tauri::RunEvent::ExitRequested { code, .. } => {
                mirror_download::cancel_all();
                comfy_launcher::stop_all();
                proxy_core::cleanup_on_exit();
                runtime_log::record(&format!("请求退出 code={code:?}"));
                local_asr::stop_all();
                vector_parts::stop_all();
                vector_external::stop_all();
                poster_local::stop_all();
                local_llm::stop_all();
                codex_bridge::stop_all();
                eagle_plugin_server::cleanup_on_exit(&_app_handle);
                photoshop_bridge_server::stop();
                comfy_bridge::cleanup_on_exit();
                mcp_local::cleanup_on_exit();
            }
            tauri::RunEvent::Exit => {
                mirror_download::cancel_all();
                comfy_launcher::stop_all();
                proxy_core::cleanup_on_exit();
                runtime_log::record("进程退出");
                local_asr::stop_all();
                vector_parts::stop_all();
                vector_external::stop_all();
                poster_local::stop_all();
                local_llm::stop_all();
                codex_bridge::stop_all();
                eagle_plugin_server::cleanup_on_exit(&_app_handle);
                photoshop_bridge_server::stop();
                comfy_bridge::cleanup_on_exit();
                mcp_local::cleanup_on_exit();
            }
            _ => {}
        }
    });
}
