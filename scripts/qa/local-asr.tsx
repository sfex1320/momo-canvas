// 只用于浏览器离线界面回归：所有原生调用均为替身，不下载、不访问用户文件。
import React from "react";
import { createRoot } from "react-dom/client";
import "../../src/styles/theme.css";
import "../../src/styles/base.css";
import "../../src/modules/settings/settings.css";
const status = { root: "C:\\Users\\测试用户\\AppData\\Roaming\\site.jinpengi.momo\\local-asr", executable: "C:\\模型\\whisper-cli.exe", engineReady: true,
  models: [{ id: "whisper-base", name: "Whisper Base · 均衡", path: "C:\\模型\\ggml-base.bin", ready: true }],
  presets: [
    { id: "whisper-tiny", name: "Whisper Tiny · 轻量", note: "约 78 MB，速度优先，适合短句；中英文", file: "ggml-tiny.bin" },
    { id: "whisper-base", name: "Whisper Base · 均衡", note: "约 148 MB，默认推荐；中英文", file: "ggml-base.bin" },
    { id: "whisper-small", name: "Whisper Small · 精度优先", note: "约 488 MB，内存与识别耗时更高；中英文", file: "ggml-small.bin" },
  ],
};
Object.assign(window, { __TAURI_INTERNALS__: { invoke: async (cmd: string) => {
  if (cmd === "local_asr_status" || cmd === "local_asr_bind") return status;
  if (cmd === "local_asr_scan") return { candidates: [{kind:"model",path:"D:\\语音模型\\ggml-small.bin"},{kind:"engine",path:"D:\\语音模型\\Release\\whisper-cli.exe"}], truncated: false };
  throw new Error(`界面回归未启用此操作：${cmd}`);
} } });
const { useSettings } = await import("../../src/core/stores/settingsStore");
useSettings.setState({ settings: { ...useSettings.getState().settings, models: { providers: [], defaults: { asr: "local-asr::whisper-base" } } } });
const { LocalAsrCard } = await import("../../src/modules/settings/LocalAsrCard");
const { prepareAsrWav } = await import("../../src/core/services/asrWav");
// 真实 WebAudio 解码/重采样：48kHz 双声道 → 16kHz 单声道，不需要麦克风权限。
const source = new Uint8Array(44 + 4800 * 4), view = new DataView(source.buffer);
const label = (at: number, s: string) => [...s].forEach((c,i) => view.setUint8(at+i,c.charCodeAt(0)));
label(0,"RIFF");view.setUint32(4,source.length-8,true);label(8,"WAVEfmt ");view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,2,true);view.setUint32(24,48000,true);view.setUint32(28,192000,true);view.setUint16(32,4,true);view.setUint16(34,16,true);label(36,"data");view.setUint32(40,source.length-44,true);
for(let i=0;i<4800;i++){view.setInt16(44+i*4,1000,true);view.setInt16(46+i*4,1000,true);}
let audioResult: string;
try {
  const wav = await prepareAsrWav(new Blob([source],{type:"audio/wav"}));
  const output = new DataView(wav.buffer);
  if(wav.length!==3244 || output.getUint16(22,true)!==1 || output.getUint32(24,true)!==16000 || Math.abs(output.getInt16(1044,true)-1000)>10) throw Error("音频重采样不符合预期");
  audioResult="通过：真实 WebAudio 48kHz 双声道解码并转换为 16kHz 单声道 WAV。";
} catch(e) { audioResult=`失败：${String(e)}`; }
document.documentElement.setAttribute("data-theme", "light");
createRoot(document.getElementById("root")!).render(<main style={{maxWidth:850,margin:"30px auto",padding:20}}><h2>本地 ASR 设置回归（模拟状态）</h2><p role="status">{audioResult}</p><LocalAsrCard /></main>);
