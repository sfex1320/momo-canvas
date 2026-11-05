import {selectCodexCreation} from "../../core/stores/agentStore";
import {useEffect,useState} from "react";
import {CodexConsole} from "../agent/CodexConsole";
import {toast,useUi} from "../../core/stores/uiStore";
import {codexStatus,codexExecutable,saveCodexExecutable,type CodexStatus,type CodexLimits} from "../../core/codexBridge";
import {errMsg,isTauri} from "../../core/utils";
import {openExternal} from "../../core/external";
import {describeModelSelection,useSettings} from "../../core/stores/settingsStore";
import {useLocalGguf} from "../../core/stores/localGgufStore";
import {Switch} from "../../ui/kit";
import {CodexOriginalTasks} from './CodexOriginalTasks';
import {SetCard,SetRow} from "./SetUI";

const CODEX_CHAT="codex-membership::codex-chat",CODEX_IMAGE="codex-membership::codex-image";

/** Codex 会员：按“连接 → 额度 → 用途 → 文件任务”的顺序排成独立页面，长说明收进 ⓘ。 */
export function CodexBridgeCard(){
 const [consoleOpen,setConsoleOpen]=useState(false);
 const [status,setStatus]=useState<CodexStatus>(),[busy,setBusy]=useState(false),[error,setError]=useState("");
 const models=useSettings(s=>s.settings.models);
 const allowCredits=useSettings(s=>s.settings.codexAllowCredits);
 useLocalGguf(s=>s.models);
 const refresh=async()=>{setBusy(true);setError("");setStatus(undefined);try{setStatus(await codexStatus());}catch(e){setError(errMsg(e));}finally{setBusy(false);}};
 useEffect(()=>{if(isTauri)void refresh();},[]);
 useEffect(()=>{const update=(e:Event)=>setStatus(s=>s?{...s,limits:(e as CustomEvent<CodexLimits>).detail}:s);window.addEventListener("momo-codex-limits",update);return()=>window.removeEventListener("momo-codex-limits",update);},[]);
 const choose=async()=>{const {open}=await import("@tauri-apps/plugin-dialog");const p=await open({title:"选择 codex.exe",filters:[{name:"Codex",extensions:["exe"]}],defaultPath:(await codexExecutable())||undefined});if(typeof p==="string"){await saveCodexExecutable(p);await refresh();}};
 const bindLocal=async()=>{setBusy(true);setStatus(undefined);setError("");try{await saveCodexExecutable("");setStatus(await codexStatus());}catch(e){setError(errMsg(e));}finally{setBusy(false);}};
 const limits=status?.limits?.rateLimits;
 const connected=status?.account.type==="chatgpt";
 const toggle=(role:"chat"|"image",on:boolean)=>{
  const result=useSettings.getState().setCodexDefault(role,on);
  if(!on){
   const actual=describeModelSelection(role);
   toast(result.restored?`${result.fallback?"原默认不可用，已改为":"已恢复为"} ${actual.providerName} · ${actual.modelLabel}`:`没有其他可用的${role==="chat"?"对话":"生图"}模型：默认已清空，未单独指定时仍会使用 Codex`,"ok");
  }
 };
 const badge=!isTauri?<span className="set-badge dim">需桌面版</span>:busy?<span className="set-badge dim">检查中…</span>:connected?<span className="set-badge ok">已连接</span>:status?<span className="set-badge warn">未登录</span>:<span className="set-badge dim">未检查</span>;
 return <>
  <SetCard title="① 连接" badge={badge} className="codex-bridge-card"
   help={<>使用本机 Codex 的 ChatGPT 登录与共享额度。画布按需启动后台进程，无需保持 Codex 窗口开启；网络沿用本机环境，不会自动切换到付费 API。<br/><br/>换电脑：先在新电脑安装 Codex 并用 ChatGPT 登录，再点“绑定本机”，按需分别开启默认对话或默认生图。额度跟随登录账号，项目文件需另外迁移。</>}
   actions={<button className="btn sm" onClick={()=>void openExternal("https://learn.chatgpt.com/docs/auth")}>登录说明</button>}>
   <SetRow label={connected?`${status!.account.planType??"ChatGPT"} 会员`:status?"请先在 Codex 中用 ChatGPT 登录":"本机 Codex"}
    desc={status?.executable?<span title={status.executable} className="set-ellipsis">{status.executable}</span>:(isTauri?"自动检测本机安装的 Codex":"连接 Codex 需要桌面版")}>
    <div className="set-actions">
     <button className="btn sm primary" disabled={busy||!isTauri} onClick={()=>void refresh()}>{busy?"连接中…":"检查连接"}</button>
     <button className="btn sm" disabled={busy||!isTauri} title="清除旧电脑的程序路径，自动检测本机 Codex；不退出或更换 Codex 账号" onClick={()=>void bindLocal()}>绑定本机</button>
     <button className="btn sm" disabled={busy||!isTauri} onClick={()=>void choose().catch(e=>setError(errMsg(e)))}>选择程序…</button>
    </div>
   </SetRow>
   {error&&<p className="set-hint danger" role="alert">{error}</p>}
  </SetCard>

  <SetCard title="② 额度" help="每次生成 1 张；尺寸由 Codex 生图能力决定。积分续用默认关闭；不会购买、充值或兑换重置券。">
   {connected?<div className="codex-quota">{(["primary","secondary"] as const).map(k=>{const w=limits?.[k];return w?<div key={k} className="codex-quota-row"><span>{w.windowDurationMins===10080?"每周额度":w.windowDurationMins?`${w.windowDurationMins/60} 小时额度`:"共享额度"}</span><progress max={100} value={Math.max(0,100-w.usedPercent)}/><b>{Math.max(0,100-w.usedPercent)}%</b>{w.resetsAt&&<small>{new Date(w.resetsAt*1000).toLocaleString("zh-CN")} 恢复</small>}</div>:null;})}{!limits&&<p className="set-hint">额度暂时不可用，请稍后点“检查连接”刷新。</p>}</div>
    :<p className="set-hint">连接成功后显示剩余额度。</p>}
   <SetRow label="Codex 套餐额度用尽后使用积分继续（会消耗积分）">
    <Switch label="Codex 套餐额度用尽后使用积分继续（会消耗积分）" on={allowCredits} onChange={v=>useSettings.getState().update('codexAllowCredits',v)}/>
   </SetRow>
   <p className="set-hint">仅生图；需有可用积分且未触及消费上限。不会购买、充值或使用重置券。</p>
  </SetCard>

  <SetCard title="③ 用途">
   {(["chat","image"] as const).map(role=>{
    const on=models.defaults[role]===(role==="chat"?CODEX_CHAT:CODEX_IMAGE);
    const actual=describeModelSelection(role);
    const label=role==="chat"?"默认对话使用 Codex":"默认生图使用 Codex";
    const desc=on?"当前默认：Codex（模型由 Codex 决定）":actual.codex?"没有其他可用模型，未单独指定时仍会使用 Codex":`当前默认：${actual.modelLabel?`${actual.providerName} · ${actual.modelLabel}`:"未设置"}`;
    return <SetRow key={role} label={label} desc={<span className="set-ellipsis" title={desc}>{desc}</span>}>
     <div className="set-actions">
      {on&&!connected&&<span className="set-hint warn">Codex 未连接，调用时会失败</span>}
      <Switch label={label} on={on} onChange={v=>toggle(role,v)}/>
     </div>
    </SetRow>;
   })}
   <SetRow label="创作助手" desc="用 Codex 在助手里对话和创作">
    <button className="btn sm" onClick={()=>{selectCodexCreation();useUi.getState().closeSettings();useUi.getState().setAgentOpen(true);}}>打开助手</button>
   </SetRow>
  </SetCard>

  <SetCard title="文件任务" actions={<button className="btn sm" onClick={()=>setConsoleOpen(true)}>打开文件任务</button>}>
   <CodexOriginalTasks/>
  </SetCard>
  {consoleOpen&&<CodexConsole onClose={()=>setConsoleOpen(false)}/>}
 </>;
}
