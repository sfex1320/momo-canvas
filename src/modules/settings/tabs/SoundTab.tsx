/**
 * 设置面板 · 音效提醒页
 */
import type { CSSProperties } from "react";
import { Switch } from "../../../ui/kit";
import { useSettings } from "../../../core/stores/settingsStore";
import { toast } from "../../../core/stores/uiStore";
import { playDone, playError } from "../../../core/sound";
import { IcPlay, IcUpload } from "../../../ui/icons";
import { type SoundCfg } from "../../../core/types";
import { SetCard, SetPage, SetRow } from "../SetUI";

export function SoundTab() {
  const sound = useSettings((s) => s.settings.sound);
  const update = useSettings((s) => s.update);
  const patch = (p: Partial<SoundCfg>) => update("sound", { ...sound, ...p });

  /** 上传自定义提示音（存为 dataURL；1.5MB 以内） */
  const upload = (key: "doneAudio" | "errAudio") => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "audio/*";
    input.onchange = () => {
      const f = input.files?.[0];
      if (!f) return;
      if (f.size > 1.5 * 1024 * 1024) {
        toast("音频太大（限 1.5MB 内）：建议用短促的提示音片段", "err");
        return;
      }
      const r = new FileReader();
      r.onload = () => {
        patch({ [key]: r.result as string });
        toast("自定义提示音已保存，点「试听」确认效果", "ok");
      };
      r.readAsDataURL(f);
    };
    input.click();
  };

  const soundRow = (label: string, key: "doneAudio" | "errAudio", play: () => void, builtin: string) => (
    <SetRow label={label} desc={sound[key] ? "自定义音频" : `内置：${builtin}`}>
      <button className="btn sm" onClick={play}><IcPlay size={14} /> 试听</button>
      <button className="btn sm" onClick={() => upload(key)}><IcUpload size={14} /> 上传…</button>
      {sound[key] ? <button className="btn sm" onClick={() => patch({ [key]: undefined })}>恢复内置</button> : null}
    </SetRow>
  );

  return (
    <SetPage title="音效提醒" desc="任务完成或出错时的提示音与语音播报。">
      <SetCard title="提示音" help="完成音在点击「生成/运行」的目标节点跑完后响起；报错音随报错中心触发。">
        <SetRow label="启用音效提醒">
          <Switch label="启用音效提醒" on={sound.enabled} onChange={(v) => patch({ enabled: v })} />
        </SetRow>
        <SetRow label="音量">
          <span className="set-range">
            <input type="range" aria-label="提示音音量" style={{...({ "--p": `${sound.volume * 100}%` } as CSSProperties), backgroundSize: `${Math.max(0, Math.min(100, (Number(sound.volume) - Number(0)) / (Number(1) - Number(0) || 1) * 100))}% var(--sp-1), 100% var(--sp-1)`}} min={0} max={1} step={0.05} value={sound.volume} onChange={(e) => patch({ volume: Number(e.target.value) })} />
            <b>{Math.round(sound.volume * 100)}%</b>
          </span>
        </SetRow>
        {soundRow("完成提示音", "doneAudio", playDone, "上扬双音")}
        {soundRow("报错提示音", "errAudio", playError, "下沉双音")}
      </SetCard>

      <SetCard title="语音播报">
        <SetRow label="语音播报" desc="用系统语音念出节点名与结果，如“生成图像完成”" help="使用 Windows 内置中文语音，无需联网。">
          <button
            className="btn sm"
            onClick={() => {
              // 试听不受开关限制，方便先听效果再决定开不开
              const u = new SpeechSynthesisUtterance("生成图像完成");
              u.lang = "zh-CN";
              u.volume = sound.volume;
              speechSynthesis.speak(u);
            }}
          >
            <IcPlay size={14} /> 试听
          </button>
          <Switch label="语音播报" on={sound.speak} onChange={(v) => patch({ speak: v })} />
        </SetRow>
      </SetCard>
    </SetPage>
  );
}
