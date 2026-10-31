/**
 * 系统代理状态查询：前端死代理检测用 —— 公网请求秒败时排查
 * 「Windows 系统代理还开着、但代理程序（VPN/Clash 等）已经退出」的残留状态
 * （tauri-plugin-http 的 reqwest 默认跟随系统代理，此时所有公网请求都会被
 * 送进无人监听的本地端口，表现为换哪个中转站都秒败）。
 *
 * Windows 读注册表 IE 代理设置（与 reqwest/WinHTTP 同源）；其他平台返回未启用。
 */
use serde::Serialize;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemProxy {
    /// 系统代理是否开启
    pub enabled: bool,
    /// 代理地址（如 127.0.0.1:7890）；未开启或未配置时为 None
    pub server: Option<String>,
}

#[tauri::command]
pub fn get_system_proxy() -> SystemProxy {
    read_proxy()
}

#[cfg(target_os = "windows")]
fn read_proxy() -> SystemProxy {
    use windows::core::HSTRING;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_DWORD, RRF_RT_REG_SZ};

    const SUBKEY: &str = "Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings";

    let mut enabled: u32 = 0;
    let mut size = 4u32;
    let rc = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            &HSTRING::from(SUBKEY),
            &HSTRING::from("ProxyEnable"),
            RRF_RT_REG_DWORD,
            None,
            Some(&mut enabled as *mut u32 as *mut _),
            Some(&mut size),
        )
    };
    if rc.0 != 0 || enabled == 0 {
        return SystemProxy { enabled: false, server: None };
    }

    let mut buf = [0u16; 512];
    let mut bsize = (buf.len() * 2) as u32;
    let rc = unsafe {
        RegGetValueW(
            HKEY_CURRENT_USER,
            &HSTRING::from(SUBKEY),
            &HSTRING::from("ProxyServer"),
            RRF_RT_REG_SZ,
            None,
            Some(buf.as_mut_ptr() as *mut _),
            Some(&mut bsize),
        )
    };
    let server = if rc.0 == 0 {
        let len = ((bsize / 2) as usize).min(buf.len());
        let s = String::from_utf16_lossy(&buf[..len]).trim_end_matches('\0').trim().to_string();
        (!s.is_empty()).then_some(s)
    } else {
        None
    };
    SystemProxy { enabled: true, server }
}

#[cfg(not(target_os = "windows"))]
fn read_proxy() -> SystemProxy {
    SystemProxy { enabled: false, server: None }
}
