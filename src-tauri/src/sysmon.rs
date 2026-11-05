//! 固定一秒采样，IPC 只读快照。Windows 优先使用任务管理器同源计数器。
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use nvml_wrapper::Nvml;
use serde::Serialize;
use sysinfo::System;

#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GpuStats {
    name: String, util: Option<f32>, vram_used: Option<u64>, vram_total: Option<u64>, source: String,
}
#[derive(Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemStats {
    cpu: Option<f32>, mem_used: u64, mem_total: u64, cpu_source: String, mem_source: String,
    gpu_name: Option<String>, gpu_util: Option<f32>, vram_used: Option<u64>, vram_total: Option<u64>, gpus: Vec<GpuStats>,
}
pub struct SysmonState { latest: Arc<Mutex<SystemStats>> }
impl SysmonState {
    pub fn new() -> Self {
        let latest = Arc::new(Mutex::new(SystemStats::default()));
        let output = Arc::downgrade(&latest);
        std::thread::spawn(move || {
            // 原生句柄仅在本线程创建、使用与销毁，不跨线程传递裸指针。
            let mut sampler = Sampler::new();
            loop {
                let start = Instant::now();
                let Some(output) = output.upgrade() else { break };
                *output.lock().unwrap_or_else(|p| p.into_inner()) = sampler.sample();
                drop(output);
                std::thread::sleep(Duration::from_secs(1).saturating_sub(start.elapsed()));
            }
        });
        Self { latest }
    }
}
#[tauri::command]
pub fn system_stats(state: tauri::State<SysmonState>) -> SystemStats {
    state.latest.lock().unwrap_or_else(|p| p.into_inner()).clone()
}
struct Sampler {
    sys: System, nvml: Option<Nvml>, warmed: bool,
    #[cfg(windows)] pdh: Option<win::Counters>,
}
impl Sampler {
    fn new() -> Self {
        let mut sys = System::new(); sys.refresh_cpu_usage();
        Self { sys, nvml: Nvml::init().ok(), warmed: false, #[cfg(windows)] pdh: win::Counters::new() }
    }
    fn sample(&mut self) -> SystemStats {
        self.sys.refresh_cpu_usage(); self.sys.refresh_memory();
        let mut stats = SystemStats {
            cpu: self.warmed.then(|| self.sys.global_cpu_usage().clamp(0.0, 100.0)),
            mem_used: self.sys.used_memory(), mem_total: self.sys.total_memory(),
            cpu_source: "sysinfo（备用）".into(), mem_source: "sysinfo（备用）".into(), ..Default::default()
        };
        #[cfg(windows)] if let Some(pdh) = self.pdh.as_mut() { pdh.sample(&mut stats); }
        self.warmed = true;
        // WDDM 缺项时按名称匹配全部 NVIDIA 卡，不再硬取第 0 张。
        if let Some(nvml) = &self.nvml {
            for i in 0..nvml.device_count().unwrap_or(0) {
                let Ok(dev) = nvml.device_by_index(i) else { continue };
                let Ok(name) = dev.name() else { continue };
                let index = stats.gpus.iter().position(|g| g.name == name).unwrap_or_else(|| {
                    stats.gpus.push(GpuStats { name, ..Default::default() }); stats.gpus.len() - 1
                });
                let gpu = &mut stats.gpus[index]; let mut fallback = false;
                if gpu.util.is_none() { gpu.util = dev.utilization_rates().ok().map(|u| u.gpu as f32); fallback = true; }
                if gpu.vram_used.is_none() {
                    if let Ok(m) = dev.memory_info() { gpu.vram_used = Some(m.used); gpu.vram_total = Some(m.total); fallback = true; }
                }
                if fallback { gpu.source.push_str(" / NVML（备用）"); }
            }
        }
        // 专用显存最大的硬件卡作为稳定主卡；其余卡由前端悬停查看。
        if let Some(gpu) = stats.gpus.iter().max_by_key(|g| (g.vram_total.unwrap_or(0), g.util.is_some() || g.vram_used.is_some())) {
            stats.gpu_name = Some(gpu.name.clone()); stats.gpu_util = gpu.util;
            stats.vram_used = gpu.vram_used; stats.vram_total = gpu.vram_total;
        }
        stats
    }
}
#[cfg(windows)]
mod win {
    use super::*;
    use std::collections::HashMap;
    use windows::{core::PCWSTR, Win32::{Graphics::Dxgi::{CreateDXGIFactory1, IDXGIFactory1}, System::Performance::*}};
    pub struct Counters {
        query: PDH_HQUERY, cpu: Option<PDH_HCOUNTER>, available: Option<PDH_HCOUNTER>, modified: Option<PDH_HCOUNTER>,
        engines: Option<PDH_HCOUNTER>, memory: Option<PDH_HCOUNTER>, adapters: Vec<(String, GpuStats)>,
    }
    impl Drop for Counters { fn drop(&mut self) { unsafe { PdhCloseQuery(self.query); } } }
    fn value(v: &PDH_FMT_COUNTERVALUE) -> Option<f64> {
        if v.CStatus > PDH_CSTATUS_NEW_DATA { return None; }
        let n = unsafe { v.Anonymous.doubleValue };
        (n.is_finite() && n >= 0.0).then_some(n)
    }
    fn single(counter: Option<PDH_HCOUNTER>) -> Option<f64> {
        let mut v = PDH_FMT_COUNTERVALUE::default();
        (unsafe { PdhGetFormattedCounterValue(counter?, PDH_FMT_DOUBLE, None, &mut v) } == 0).then(|| value(&v)).flatten()
    }
    fn array(counter: Option<PDH_HCOUNTER>) -> Vec<(String, f64)> {
        let Some(counter) = counter else { return vec![] };
        // 进程实例可能在两次读取间增减：MORE_DATA 时有界重读，u64 确保结构体对齐。
        for _ in 0..3 {
            let (mut size, mut count) = (0, 0);
            if unsafe { PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, None) } != PDH_MORE_DATA || size == 0 { return vec![]; }
            let mut buffer = vec![0u64; (size as usize + 7) / 8];
            let ptr = buffer.as_mut_ptr().cast::<PDH_FMT_COUNTERVALUE_ITEM_W>();
            let status = unsafe { PdhGetFormattedCounterArrayW(counter, PDH_FMT_DOUBLE, &mut size, &mut count, Some(ptr)) };
            if status == PDH_MORE_DATA { continue; } if status != 0 { return vec![]; }
            return unsafe { std::slice::from_raw_parts(ptr, count as usize) }.iter().filter_map(|item| {
                Some((unsafe { item.szName.to_string().ok()? }, value(&item.FmtValue)?))
            }).collect();
        }
        vec![]
    }
    fn add(query: PDH_HQUERY, path: &str) -> Option<PDH_HCOUNTER> {
        let path: Vec<u16> = path.encode_utf16().chain(Some(0)).collect(); let mut counter = PDH_HCOUNTER::default();
        (unsafe { PdhAddEnglishCounterW(query, PCWSTR(path.as_ptr()), 0, &mut counter) } == 0).then_some(counter)
    }
    fn luid(instance: &str) -> Option<String> {
        let tail = &instance[instance.find("luid_")?..]; Some(tail[..tail.find("_phys_")?].to_lowercase())
    }
    // 同一物理引擎的进程占用相加，再取最忙引擎。不同引擎不能直接相加。
    fn utilization(samples: Vec<(String, f64)>) -> HashMap<String, f32> {
        let mut engines: HashMap<(String, String), f64> = HashMap::new();
        for (name, v) in samples {
            let Some(id) = luid(&name) else { continue }; let Some(start) = name.find("_phys_") else { continue };
            *engines.entry((id, name[start..].to_owned())).or_default() += v;
        }
        let mut result: HashMap<String, f32> = HashMap::new();
        for ((id, _), v) in engines { let entry = result.entry(id).or_default(); *entry = entry.max(v.clamp(0.0, 100.0) as f32); } result
    }
    impl Counters {
        pub fn new() -> Option<Self> {
            let mut query = PDH_HQUERY::default(); if unsafe { PdhOpenQueryW(PCWSTR::null(), 0, &mut query) } != 0 { return None; }
            let mut adapters = vec![];
            if let Ok(factory) = unsafe { CreateDXGIFactory1::<IDXGIFactory1>() } {
                let mut i = 0;
                while let Ok(adapter) = unsafe { factory.EnumAdapters1(i) } {
                    i += 1; let Ok(desc) = (unsafe { adapter.GetDesc1() }) else { continue };
                    if desc.Flags & 2 != 0 { continue; } // 排除软件渲染器。
                    let end = desc.Description.iter().position(|v| *v == 0).unwrap_or(128);
                    let id = format!("luid_0x{:08x}_0x{:08x}", desc.AdapterLuid.HighPart as u32, desc.AdapterLuid.LowPart);
                    adapters.push((id, GpuStats { name: String::from_utf16_lossy(&desc.Description[..end]), vram_total: Some(desc.DedicatedVideoMemory as u64), source: "Windows GPU Engine / GPU Adapter Memory".into(), ..Default::default() }));
                }
            }
            let result = Self { query, cpu: add(query, r"\Processor Information(_Total)\% Processor Utility"),
                available: add(query, r"\Memory\Available Bytes"), modified: add(query, r"\Memory\Modified Page List Bytes"),
                engines: add(query, r"\GPU Engine(*)\Utilization Percentage"), memory: add(query, r"\GPU Adapter Memory(*)\Dedicated Usage"), adapters };
            unsafe { PdhCollectQueryData(query); } Some(result)
        }
        pub fn sample(&mut self, stats: &mut SystemStats) {
            if unsafe { PdhCollectQueryData(self.query) } != 0 { return; }
            if let Some(cpu) = single(self.cpu) { stats.cpu = Some(cpu.clamp(0.0, 100.0) as f32); stats.cpu_source = "Windows Processor Utility · 1 秒".into(); }
            if let (Some(available), Some(modified)) = (single(self.available), single(self.modified)) {
                stats.mem_used = stats.mem_total.saturating_sub(available as u64).saturating_sub(modified as u64);
                stats.mem_source = "Windows 使用中（含压缩，排除可用与已修改页）".into();
            }
            let utils = utilization(array(self.engines)); let mut memory: HashMap<String, u64> = HashMap::new();
            for (instance, v) in array(self.memory) { if let Some(id) = luid(&instance) { *memory.entry(id).or_default() += v as u64; } }
            stats.gpus = self.adapters.iter().map(|(id, gpu)| GpuStats { util: utils.get(id).copied(), vram_used: memory.get(id).copied(), ..gpu.clone() }).collect();
        }
    }
    #[cfg(test)]
    mod tests {
        use super::*;
        #[test]
        fn aggregates_processes_per_engine_then_takes_busiest() {
            let samples = [("pid_1_luid_0x00000000_0x00000001_phys_0_eng_0_engtype_3D",30.0),("pid_2_luid_0x00000000_0x00000001_phys_0_eng_0_engtype_3D",45.0),("pid_3_luid_0x00000000_0x00000001_phys_0_eng_1_engtype_Compute",90.0),("pid_4_luid_0x00000000_0x00000002_phys_0_eng_0_engtype_3D",5.0)];
            let values = utilization(samples.into_iter().map(|(s,n)|(s.into(),n)).collect());
            assert_eq!(values["luid_0x00000000_0x00000001"],90.0); assert_eq!(values["luid_0x00000000_0x00000002"],5.0);
        }
        #[test]
        fn live_windows_counters() {
            let mut sampler = Sampler::new();
            for _ in 0..5 { std::thread::sleep(Duration::from_secs(1)); let stats = sampler.sample();
                println!("SYSMON_SAMPLE {}",serde_json::to_string(&stats).unwrap()); assert!(stats.cpu.is_some()); assert!(stats.mem_used <= stats.mem_total);
                if stats.gpus.iter().any(|g| g.util.is_some()) { assert!(stats.gpu_util.is_some(), "相同显存的无计数器适配器不能盖过有效主卡"); }
            }
        }
    }
}
