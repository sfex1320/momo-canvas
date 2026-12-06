import { useEffect, useRef, useState, type ReactNode } from "react";
import { cloudApiBaseUrl } from "../../platform/env";
import { PROTOCOLS } from "../../core/types";
import { PROTO_PRESETS, presetProtoId } from "../../core/protoPresets";
import { IcPlus } from "../../ui/icons";
import { ROLE_ICON } from "../settings/shared";

const categories = { chat: "语言模型", image: "图像模型", video: "视频模型", audio: "音频模型" };
type Category = keyof typeof categories;
type RoleProtocols = Partial<Record<Category, string>>;
const roles = Object.keys(categories) as Category[];
function guessVision(id: string) {
  return /gpt-4o|gpt-4\.1|gpt-4\.5|gpt-5|o1|o3|o4|gemini|claude-3|claude-4|claude-sonnet|claude-opus|qwen.*vl|qvq|kimi-vl|glm-4v|glm-4\.5v|doubao.*vision|pixtral|llava|vision|vl\b/i.test(id);
}
function protocolOptions(category: Category) {
  return [...PROTOCOLS[category], ...PROTO_PRESETS.filter(p => p.proto.role === category).map(p => ({
    value: "custom:" + presetProtoId(p.key), label: p.label,
  }))];
}
type Scope = { visibleScope: "all" | "users" | "teams"; visibleIds: string[] };
type Provider = { id: string; name: string; protocol: string; roleProtocols?: RoleProtocols; baseUrl: string; apiKey: string; enabled: boolean; proxyUrl?: string };
type Model = Scope & { aliasId: string; displayName: string; upstreamModel: string; providerId: string; category: Category; protocol?: string; unitCost: number; enabled?: boolean; capabilities?: { vision?: boolean; [k: string]: unknown } };
type Records = { providers: Provider[]; models: Model[]; teams: {id:string;name:string}[]; users: {id:string;username:string}[] };
type Draft = Pick<Model, "aliasId" | "displayName" | "upstreamModel" | "category" | "protocol"> & { price: string; selected: boolean; alreadyAdded?: boolean; vision: boolean };
const all: Scope = {visibleScope:"all", visibleIds:[]};
const labelScope = (s:Scope) => s.visibleScope === "all" ? "全员" : s.visibleIds.length + (s.visibleScope === "teams" ? " 个团队" : " 位成员");
const key = encodeURIComponent;
async function request<T>(path:string, method="GET", body?:unknown):Promise<T> {
  const res = await fetch(cloudApiBaseUrl()+"/api/admin/"+path, {
    method, credentials:"include", cache:"no-store", redirect:"error",
    ...(body !== undefined && {headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}),
  });
  if (!res.ok) {
    const err = await res.json().catch(()=>({}));
    throw Error(typeof err.message === "string" && /[\u3400-\u9fff]/.test(err.message) ? err.message : "请求失败（"+res.status+"），请检查后重试。");
  }
  return res.status === 204 ? undefined as T : res.json();
}
const errorText = (err:unknown) => err instanceof Error && /[\u3400-\u9fff]/.test(err.message) ? err.message : "连接失败，请重试。";
function Modal({title,close,children,size}:{title:string;close:()=>void;children:ReactNode;size?:"wide"|"xl"}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const el=ref.current!; el.showModal(); return ()=>el.close();},[]);
  const cls = size === "xl" ? "cloud-dialog cloud-dialog--xl" : size === "wide" ? "cloud-dialog cloud-dialog--wide" : "cloud-dialog";
  return <dialog className={cls} ref={ref} aria-label={title} onCancel={e=>{e.preventDefault(); close();}}>
    <header><h2>{title}</h2><button type="button" onClick={close}>关闭</button></header>{children}</dialog>;
}
function CategoryOptions() {
  return <>{Object.entries(categories).map(([v,l])=><option key={v} value={v}>{l}</option>)}</>;
}
function ScopePicker({data,scope,change}:{data:Records;scope:Scope;change:(v:Scope)=>void}) {
  const choices=scope.visibleScope==="teams"?data.teams:data.users.map(u=>({id:u.id,name:u.username}));
  return <><label>授权范围<select value={scope.visibleScope} onChange={e=>change({visibleScope:e.target.value as Scope["visibleScope"],visibleIds:[]})}>
    <option value="all">全员</option><option value="teams">指定团队</option><option value="users">指定成员</option></select></label>
    {scope.visibleScope!=="all" && <label>授权对象（可多选）<select multiple required value={scope.visibleIds} onChange={e=>change({...scope,visibleIds:Array.from(e.target.selectedOptions,o=>o.value)})}>
    {choices.map(o=><option key={o.id} value={o.id}>{o.name}</option>)}</select></label>}</>;
}
type Save = (path:string,method:string,body?:unknown)=>Promise<void>;

function ProtocolSelect({category,value,onChange,inherited}:{
  category: Category; value: string; onChange: (value:string)=>void; inherited?: string;
}) {
  const options = protocolOptions(category);
  const label = options.find(o => o.value === inherited)?.label ?? inherited;
  return <select aria-label={categories[category] + "协议"} value={value} onChange={e => onChange(e.target.value)}>
    <option value="">跟随渠道{label ? " · " + label : "基础协议"}</option>
    {value && !options.some(o => o.value === value) && <option value={value}>{value}</option>}
    {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
  </select>;
}

function TestConnection({path,body,disabled}: {path:string; body?:object; disabled?:boolean}) {
  const [result,setResult] = useState<{ok:boolean; text:string}>();
  const [busy,setBusy] = useState(false);
  const lock = useRef(false);
  async function test() {
    if (lock.current) return;
    lock.current = true; setBusy(true); setResult(undefined);
    const start = performance.now();
    try {
      const res = await request<{ok?:boolean; latencyMs?:number; modelCount?:number; models?:unknown[]; message?:string}>(path,"POST",body ?? {});
      if (res.ok === false) throw Error(res.message || "渠道连接失败，请检查地址和密钥。");
      const latency = Math.round(res.latencyMs ?? performance.now()-start);
      const modelCount = res.modelCount ?? res.models?.length;
      const count = modelCount === undefined ? "" : " · 发现 " + modelCount + " 个模型";
      setResult({ok:true,text:"已连接 · " + latency + " ms" + count});
    } catch (err) { setResult({ok:false,text:errorText(err)}); }
    finally { lock.current = false; setBusy(false); }
  }
  return <div className="cloud-actions"><button type="button" disabled={disabled || busy} onClick={() => void test()}>
    {busy ? "正在测试…" : "测试连接"}</button>
    {result && <small role={result.ok ? "status" : "alert"} style={{color:result.ok?"#68ba8c":"#ec9191"}}>{result.text}</small>}
  </div>;
}

function ProviderForm({provider:p,save}:{provider?:Provider;save:Save}) {
  const [name,setName]=useState(p?.name ?? ""), [url,setUrl]=useState(p?.baseUrl ?? "");
  const [protocol,setProtocol]=useState(p?.protocol ?? "openai"), [roleProtocols,setRoleProtocols]=useState<RoleProtocols>(p?.roleProtocols ?? {});
  const [apiKey,setApiKey]=useState(""), [showKey,setShowKey]=useState(false);
  const [proxy,setProxy]=useState(""), [clear,setClear]=useState(false);
  const [revision,setRevision]=useState(0);
  const config = {name,baseUrl:url,protocol,roleProtocols,
    ...(apiKey && {apiKey}), ...(clear ? {proxyUrl:""} : proxy ? {proxyUrl:proxy} : {})};
  const useStored = p && !apiKey && !proxy && !clear && p.baseUrl === url && p.protocol === protocol
    && roles.every(r => (p.roleProtocols?.[r] ?? "") === (roleProtocols[r] ?? ""));
  return <form autoComplete="off" className="cloud-form" onChange={()=>setRevision(v=>v+1)} onSubmit={e=>{
    e.preventDefault();
    void save("providers"+(p?"/"+key(p.id):""),p?"PATCH":"POST",config);
  }}>
    <div className="cloud-field-grid">
      <label>渠道名称<input autoComplete="off" placeholder="如：主用生图渠道 / OpenAI" required value={name} onChange={e=>setName(e.target.value)}/></label>
      <label>基础协议<select value={protocol} onChange={e=>setProtocol(e.target.value)}>
        {Array.from(new Set(["openai","openai-compatible","json",...PROTOCOLS.chat.map(v=>v.value),protocol])).map(v=>
          <option value={v} key={v}>{PROTOCOLS.chat.find(o=>o.value===v)?.label ?? v}</option>)}</select></label>
    </div>
    <label>服务地址（Base URL）<input autoComplete="off" type="url" placeholder="https://api.example.com/v1" required value={url} onChange={e=>{setUrl(e.target.value);setApiKey("");}}/></label>
    <label>{p && p.baseUrl === url?"替换密钥（留空保留现有密钥）":"渠道密钥（API Key）"}
      <div className="cloud-input-row">
        <input type={showKey ? "text" : "password"} autoComplete="new-password" name="providerApiKey" placeholder={p && p.baseUrl === url ? "留空则不修改" : "sk-..."} required={!p || p.baseUrl !== url}
          value={apiKey} onChange={e=>setApiKey(e.target.value)}/>
        <button type="button" onClick={()=>setShowKey(v=>!v)}>{showKey ? "隐藏" : "显示"}</button>
      </div>
    </label>
    <div className="cloud-sec-box">
      <div className="cloud-sec-head"><span>各用途协议适配（按需指定对话 / 绘图 / 视频 / 音频协议）</span></div>
      <div className="cloud-field-grid">{roles.map(role=><label key={role}>{categories[role]}协议
        <ProtocolSelect category={role} value={roleProtocols[role] ?? ""} inherited={protocol}
          onChange={value=>setRoleProtocols(prev=>{const next={...prev};if(value)next[role]=value;else delete next[role];return next;})}/>
      </label>)}</div>
    </div>
    <label>代理地址（可选，仅 HTTPS 渠道支持）<input autoComplete="off" type="url" placeholder="http://127.0.0.1:7890" value={proxy} disabled={clear} onChange={e=>setProxy(e.target.value)}/></label>
    {p?.proxyUrl && <label><input type="checkbox" checked={clear} onChange={e=>setClear(e.target.checked)}/>清除当前已配置的代理地址</label>}
    {p && !useStored && !apiKey && <small>测试更改后的渠道配置时，请先输入渠道密钥。</small>}
    <div className="cloud-dialog-foot">
      <TestConnection key={revision} path={useStored?"providers/"+key(p.id)+"/test":"providers/test"}
        body={useStored?undefined:config} disabled={!url.trim() || (!useStored && !apiKey.trim())}/>
      <button className="cloud-submit" type="submit">保存渠道</button>
    </div>
  </form>;
}
function guessCategory(id:string):Category {
  if (/video|sora|seedance|veo|kling|wan2/i.test(id)) return "video";
  if (/image|dall-e|flux|imagen|stable-diffusion/i.test(id)) return "image";
  if (/audio|speech|voice|tts|whisper|music/i.test(id)) return "audio";
  return "chat";
}
function ImportModels({provider,data,save}:{provider:Provider;data:Records;save:Save}) {
  const [manual,setManual]=useState(false),[raw,setRaw]=useState(""),[rows,setRows]=useState<Draft[]>([]);
  const [search,setSearch]=useState(""),[filter,setFilter]=useState(""),[price,setPrice]=useState("1"),[scope,setScope]=useState<Scope>(all);
  const [loading,setLoading]=useState(true),[error,setError]=useState("");
  type FetchedItem = string | { id?: string; upstreamModel?: string; suggestedAliasId?: string; suggestedDisplayName?: string; category?:Category; suggestedCategory?: Category; protocol?:string; suggestedProtocol?:string; alreadyAdded?: boolean };
  type Fetched = FetchedItem[] | { models: FetchedItem[] };
  function append(entries: FetchedItem[]) {
    setRows(prev=>{
      const known=new Set(prev.map(r=>r.upstreamModel));
      const next=[...prev];
      for(const item of entries) {
        const rawId = typeof item === "string" ? item : (item.upstreamModel ?? item.id ?? "");
        const id = rawId.trim();
        if(!id || known.has(id)) continue;
        known.add(id);
        const obj = typeof item === "string" ? undefined : item;
        const suggested = obj?.suggestedCategory ?? obj?.category;
        const category = suggested && roles.includes(suggested) ? suggested : guessCategory(id);
        const aliasId = obj?.suggestedAliasId || ("model-"+Array.from(crypto.getRandomValues(new Uint8Array(10)), n=>n.toString(16).padStart(2,"0")).join(""));
        const displayName = obj?.suggestedDisplayName || (categories[category]+" "+(next.length+1));
        next.push({aliasId,upstreamModel:id,displayName,category,protocol:obj?.suggestedProtocol ?? obj?.protocol,price:"",selected:false,alreadyAdded:Boolean(obj?.alreadyAdded),vision:category==="chat" && guessVision(id)});
      }
      return next;
    });
  }
  const pending=useRef<Promise<Fetched>|null>(null);
  useEffect(()=>{
    let active=true;
    pending.current ??= request<Fetched>("providers/"+key(provider.id)+"/fetch-models","POST",{});
    pending.current.then(result=>{
      if(!active)return;
      const list=Array.isArray(result)?result:result.models;
      append(list ?? []);
    }).catch(err=>{if(active){setError(errorText(err));setManual(true);}}).finally(()=>{if(active)setLoading(false);});
    return ()=>{active=false;};
  },[provider.id]);
  const visible=rows.filter(r=>(!filter||r.category===filter)&&(r.upstreamModel+" "+r.displayName).toLowerCase().includes(search.toLowerCase()));
  const selected=rows.filter(r=>r.selected);
  function edit(id:string,patch:Partial<Draft>) {setRows(rs=>rs.map(r=>r.aliasId===id?{...r,...patch}:r));}
  return <form autoComplete="off" className="cloud-form" onSubmit={e=>{e.preventDefault();void save("models/batch","POST",{upsert:true,items:selected.map(r=>({
    providerId:provider.id,aliasId:r.aliasId,displayName:r.displayName,category:r.category,protocol:r.protocol || provider.roleProtocols?.[r.category] || provider.protocol,upstreamModel:r.upstreamModel,unitCost:Number(r.price||price),enabled:true,
    capabilities: r.category === "chat" ? { vision: r.vision, streaming: true } : {},
    ...scope,
  }))});}}>
    <div className="cloud-sec-box">
      <div className="cloud-field-grid">
        <label>统一默认单价（额度/次）<input type="number" min="0" max="1000000000" step="any" required value={price} onChange={e=>setPrice(e.target.value)}/></label>
        <div style={{display:"grid",alignContent:"end"}}>
          <div className="cloud-actions">
            <button type="button" aria-pressed={!manual} onClick={()=>setManual(false)}>渠道在线拉取</button>
            <button type="button" aria-pressed={manual} onClick={()=>setManual(true)}>手工多行粘贴</button>
          </div>
        </div>
      </div>
      <ScopePicker data={data} scope={scope} change={setScope}/>
    </div>
    {loading && <p role="status">正在读取渠道模型…</p>}{error && <p role="alert">{error} 可手工导入模型标识。</p>}
    {manual && <label>上游模型标识（每行一个）<textarea autoComplete="off" rows={4} value={raw} onChange={e=>setRaw(e.target.value)}/>
      <button type="button" disabled={!raw.trim()} onClick={()=>{append(raw.split(/\r?\n/));setRaw("");}}>加入候选列表</button></label>}
    <div className="cloud-actions"><input autoComplete="off" aria-label="搜索上游模型" placeholder="搜索上游模型或公开名称" value={search} onChange={e=>setSearch(e.target.value)}/>
      {Object.entries({"":"全部 ("+rows.length+")",...Object.fromEntries(roles.map(r=>[r,`${categories[r]} (${rows.filter(x=>x.category===r).length})`]))}).map(([v,l])=>
        <button key={v} type="button" aria-pressed={filter===v} onClick={()=>setFilter(v)}>{l}</button>)}
      {["全选当前结果","反选当前结果"].map((label,index)=><button key={label} type="button" onClick={()=>{const ids=new Set(visible.map(r=>r.aliasId));setRows(rs=>rs.map(r=>ids.has(r.aliasId)?{...r,selected:index===0 || !r.selected}:r));}}>{label}</button>)}</div>
    <div style={{display:"grid",gap:8,maxHeight:320,overflowY:"auto",paddingRight:2}}>
      {visible.map(r=><div className="cloud-card" key={r.aliasId}>
        <div className="cloud-actions" style={{justifyContent:"space-between",marginBlock:0}}>
          <label className="cloud-check-inline"><input type="checkbox" checked={r.selected} onChange={e=>edit(r.aliasId,{selected:e.target.checked})}/><strong>{r.upstreamModel}</strong>{r.alreadyAdded && <small className="cloud-badge">已上架</small>}</label>
          {r.category==="chat" && <label className="cloud-check-inline"><input type="checkbox" checked={r.vision} onChange={e=>edit(r.aliasId,{vision:e.target.checked})}/><small className="cloud-badge">{r.vision ? "👁 支持识图/视觉" : "纯文本"}</small></label>}
        </div>
        <div className="cloud-field-grid">
          <input autoComplete="off" aria-label="公开名称" placeholder="公开名称" value={r.displayName} onChange={e=>edit(r.aliasId,{displayName:e.target.value})}/>
          <div className="cloud-actions" style={{flexWrap:"nowrap"}}>
            <select aria-label="模型分类" value={r.category} onChange={e=>{const nextCat=e.target.value as Category;edit(r.aliasId,{category:nextCat,protocol:undefined,vision:nextCat==="chat"?guessVision(r.upstreamModel):false});}}><CategoryOptions/></select>
            <ProtocolSelect category={r.category} value={r.protocol ?? ""} inherited={provider.roleProtocols?.[r.category] ?? provider.protocol} onChange={protocol=>edit(r.aliasId,{protocol})}/>
            <input style={{maxWidth:96}} aria-label="单价" type="number" min="0" max="1000000000" step="any" value={r.price} placeholder={price} onChange={e=>edit(r.aliasId,{price:e.target.value})}/>
          </div>
        </div>
      </div>)}
    </div>
    <div className="cloud-dialog-foot"><span className="cloud-muted">已勾选 {selected.length} / {rows.length} 个模型</span><button className="cloud-submit" disabled={!selected.length||selected.some(r=>!r.displayName.trim())}>批量上架已选 {selected.length} 个模型</button></div>
  </form>;
}
type Editor = {type:"provider";provider?:Provider}|{type:"import";provider:Provider}|{type:"edit";model:Model}|{type:"price"|"scope";ids:string[]}|{type:"delete";ids:string[];provider?:Provider};
function ModelForm({model,data,save}:{model:Model;data:Records;save:Save}) {
  const [scope,setScope]=useState<Scope>({visibleScope:model.visibleScope,visibleIds:model.visibleIds});
  const [category,setCategory]=useState(model.category),[protocol,setProtocol]=useState(model.protocol ?? "");
  const [providerId,setProviderId]=useState(model.providerId);
  const [vision,setVision]=useState(Boolean(model.capabilities?.vision));
  const provider=data.providers.find(p=>p.id===providerId);
  const inherited=provider?.roleProtocols?.[category] ?? provider?.protocol;
  return <form autoComplete="off" className="cloud-form" onSubmit={e=>{
    e.preventDefault();const d=new FormData(e.currentTarget);
    void save("models/"+key(model.aliasId),"PATCH",{displayName:d.get("name"),upstreamModel:d.get("upstream"),providerId:d.get("provider"),
      category,protocol:protocol || inherited,unitCost:Number(d.get("price")),
      capabilities: { ...(model.capabilities ?? {}), ...(category === "chat" ? { vision } : { vision: false }) },
      ...scope});
  }}>
    <div className="cloud-field-grid">
      <label>公开名称<input autoComplete="off" name="name" required defaultValue={model.displayName}/></label>
      <label>上游模型标识<input autoComplete="off" name="upstream" required defaultValue={model.upstreamModel}/></label>
      <label>关联渠道<select name="provider" value={providerId} onChange={e=>setProviderId(e.target.value)}>{data.providers.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}</select></label>
      <label>模型分类<select value={category} onChange={e=>{setCategory(e.target.value as Category);setProtocol("");}}><CategoryOptions/></select></label>
      <label>匹配协议<ProtocolSelect category={category} value={protocol} inherited={inherited} onChange={setProtocol}/></label>
      <label>每次调用额度<input name="price" type="number" min="0" max="1000000000" step="any" required defaultValue={model.unitCost}/></label>
    </div>
    {category === "chat" && <label className="cloud-check-inline"><input type="checkbox" checked={vision} onChange={e=>setVision(e.target.checked)}/>支持识图 / 视觉理解能力（可用于图片反推、看图生文与视觉分析）</label>}
    <div className="cloud-sec-box">
      <ScopePicker data={data} scope={scope} change={setScope}/>
    </div>
    <div className="cloud-dialog-foot"><span className="cloud-muted">模型标识：<code>{model.aliasId}</code></span><button className="cloud-submit">保存模型</button></div>
  </form>;
}
function BatchForm({editor,data,save}:{editor:Extract<Editor,{type:"price"|"scope"}>;data:Records;save:Save}) {
  const [scope,setScope]=useState<Scope>(all);
  return <form autoComplete="off" className="cloud-form" onSubmit={e=>{
    e.preventDefault();const d=new FormData(e.currentTarget);
    void save("models/batch","PATCH",{aliasIds:editor.ids,patch:editor.type==="price"?{unitCost:Number(d.get("price"))}:scope});
  }}>{editor.type==="price"?<label>每次调用额度<input name="price" required type="number" min="0" max="1000000000" step="any"/></label>:<ScopePicker data={data} scope={scope} change={setScope}/>}
    <div className="cloud-dialog-foot"><span className="cloud-muted">批量修改 {editor.ids.length} 项</span><button className="cloud-submit">应用到 {editor.ids.length} 个模型</button></div></form>;
}
const titles = {provider:"渠道设置",import:"从渠道拉取并批量上架模型",edit:"编辑虚拟模型",price:"批量调整单价",scope:"批量调整授权",delete:"确认删除"};
function maskedHost(url:string) {
  try {const h=new URL(url).hostname.split("."); return h.length>1?h[0].slice(0,2)+"•••."+h[h.length-1]:"•••";}
  catch{return "未设置";}
}
export default function CloudModelsManager() {
  const [data,setData]=useState<Records|null>(null),[editor,setEditor]=useState<Editor|null>(null),[error,setError]=useState(""),[notice,setNotice]=useState("");
  const [category,setCategory]=useState(""),[search,setSearch]=useState(""),[selected,setSelected]=useState<string[]>([]),[busy,setBusy]=useState(false);
  const seq=useRef(0),lock=useRef(false);
  async function load() {
    const ticket=++seq.current;
    try {
      const [providers,models,teams,users]=await Promise.all([request<Provider[]>("providers"),request<Model[]>("models"),request<Records["teams"]>("teams"),request<Records["users"]>("users")]);
      if(ticket===seq.current){setData({providers,models,teams,users});setError("");setSelected(ids=>ids.filter(id=>models.some(m=>m.aliasId===id)));}
    } catch(err){if(ticket===seq.current)setError(errorText(err));}
  }
  useEffect(()=>{void load();return ()=>{++seq.current;};},[]);
  function open(v:Editor|null){if(!lock.current){setEditor(v);setError("");setNotice("");}}
  const save:Save=async(path,method,body)=>{
    if(lock.current)return;
    lock.current=true;setBusy(true);setError("");setNotice("");
    try{
      const res=await request<{failed?:{aliasId:string;message:string}[];created?:number;updated?:number}|undefined>(path,method,body);
      await load();
      window.dispatchEvent(new Event("momo:cloud-models-changed"));
      if(res?.failed?.length){
        const okCount=(res.created??0)+(res.updated??0);
        setError(`${okCount ? `已成功 ${okCount} 项，` : ""}有 ${res.failed.length} 项未通过校验（如 ${res.failed[0].aliasId}：${res.failed[0].message}）。`);
      }else{
        setEditor(null);setNotice("更改已保存");setSelected([]);
      }
    }catch(err){setError(errorText(err));}
    finally{lock.current=false;setBusy(false);}
  };
  const toggle=(ids:string[],enabled:boolean)=>void save("models/batch","PATCH",{aliasIds:ids,patch:{enabled}});
  const shown=data?.models.filter(m=>(!category||m.category===category)&&(m.displayName+" "+m.aliasId).toLowerCase().includes(search.toLowerCase()))??[];
  return <div className="cloud-models-manager">
    {error&&!editor && <p role="alert">{error} <button onClick={()=>void load()}>重新读取</button></p>}{notice && <p role="status">{notice}</p>}
    {!data ? !error && <p>正在读取渠道与模型…</p>:<>
      <header className="cloud-actions" style={{justifyContent:"space-between"}}>
        <div><h3 style={{margin:0}}>隐藏渠道（点击卡片配置与拉取模型）</h3><small className="cloud-muted">上游地址与密钥全程加密隔离，成员侧只见对外虚拟模型。</small></div>
        <button className="cloud-submit" onClick={()=>open({type:"provider"})}>＋ 新建渠道</button>
      </header>
      <div className="prov-grid" style={{marginBlock:"10px 18px"}}>
        <button type="button" className="pcard add" onClick={()=>open({type:"provider"})}>
          <IcPlus size={22}/><span>新建隐藏渠道</span>
        </button>
        {data.providers.map(p=>{
          const linked=data.models.filter(m=>m.providerId===p.id);
          return <div key={p.id} className="pcard cloud-pcard-rich">
            <div className="cloud-pcard-top">
              <b title={p.name}>{p.name}</b>
              <button type="button" role="switch" aria-checked={p.enabled} disabled={busy}
                onClick={()=>void save("providers/"+key(p.id),"PATCH",{enabled:!p.enabled})}>{p.enabled?"已启用":"已停用"}</button>
            </div>
            <span className="pc-host">{maskedHost(p.baseUrl)} · 密钥 {p.apiKey?.startsWith("***")?p.apiKey:"••••"}</span>
            <span className="pc-roles">
              {roles.map(role=>{
                const cnt=linked.filter(m=>m.category===role).length;
                return <span key={role} className={`pc-dot ${cnt?"on":""}`} title={`${categories[role]}：${cnt} 个已上架模型`}>
                  {ROLE_ICON[role]}
                </span>;
              })}
            </span>
            <div className="cloud-actions" style={{marginTop:6}}>
              <button type="button" onClick={()=>open({type:"import",provider:p})}>拉取并上架</button>
              <button type="button" onClick={()=>open({type:"provider",provider:p})}>编辑</button>
              <button type="button" className="cloud-danger" onClick={()=>open({type:"delete",provider:p,ids:[]})}>删除</button>
            </div>
            <TestConnection path={"providers/"+key(p.id)+"/test"} disabled={busy}/>
          </div>;
        })}
      </div>
      <h3>对外虚拟模型</h3><div className="cloud-actions"><input aria-label="搜索虚拟模型" placeholder="搜索模型名称或标识" value={search} onChange={e=>setSearch(e.target.value)}/>
      {Object.entries({"":"全部",...categories}).map(([v,l])=><button key={v} aria-pressed={category===v} onClick={()=>setCategory(v)}>{l}</button>)}</div>
      <div className="cloud-card-grid">{shown.map(m=><article className="cloud-card" key={m.aliasId}><div className="cloud-actions">
        <label><input type="checkbox" checked={selected.includes(m.aliasId)} onChange={e=>setSelected(ids=>e.target.checked?[...ids,m.aliasId]:ids.filter(i=>i!==m.aliasId))}/>{m.displayName}</label>
        <small data-category={m.category}>{categories[m.category]}{m.category==="chat" && m.capabilities?.vision ? " · 👁 识图" : ""}</small></div><code>{m.aliasId}</code>
        <p>{data.providers.find(p=>p.id===m.providerId)?.name} · {m.unitCost} 额度/次</p><p>{labelScope(m)}</p>
        <div className="cloud-actions"><button disabled={busy} role="switch" aria-checked={m.enabled!==false} onClick={()=>toggle([m.aliasId],m.enabled===false)}>{m.enabled===false?"已下架":"已上架"}</button>
        <button onClick={()=>open({type:"edit",model:m})}>编辑</button><button onClick={()=>open({type:"delete",ids:[m.aliasId]})}>删除</button></div></article>)}</div>
      {!shown.length && <p>没有符合条件的模型。</p>}
      {!!selected.length && <div className="cloud-batch-bar"><strong>已选 {selected.length} 项</strong>
        <button onClick={()=>open({type:"price",ids:selected})}>改单价</button><button onClick={()=>open({type:"scope",ids:selected})}>改授权</button>
        <button disabled={busy} onClick={()=>toggle(selected,true)}>上架</button><button disabled={busy} onClick={()=>toggle(selected,false)}>下架</button>
        <button onClick={()=>open({type:"delete",ids:selected})}>删除</button><button onClick={()=>setSelected([])}>取消选择</button></div>}
      {editor && <Modal title={titles[editor.type]} size={editor.type === "import" ? "xl" : editor.type === "provider" || editor.type === "edit" ? "wide" : undefined} close={()=>open(null)}><fieldset disabled={busy} style={{border:0,margin:0,padding:0,minWidth:0}}>
        {editor.type==="provider" && <ProviderForm provider={editor.provider} save={save}/>}
        {editor.type==="import" && <ImportModels provider={editor.provider} data={data} save={save}/>}
        {editor.type==="edit" && <ModelForm model={editor.model} data={data} save={save}/>}
        {(editor.type==="price"||editor.type==="scope") && <BatchForm editor={editor} data={data} save={save}/>}
        {editor.type==="delete" && <div className="cloud-form"><p>{editor.provider?"将删除渠道「"+editor.provider.name+"」，请先移除关联模型。":"将删除选中的 "+editor.ids.length+" 个虚拟模型。"}删除后无法恢复。</p>
          <div className="cloud-dialog-foot"><button type="button" onClick={()=>open(null)}>取消</button><button className="cloud-danger" onClick={()=>editor.provider?void save("providers/"+key(editor.provider.id),"DELETE"):void save("models/batch","DELETE",{aliasIds:editor.ids})}>确认删除</button></div></div>}
      </fieldset>{error && <p role="alert">{error}</p>}{busy && <p role="status">正在保存…</p>}</Modal>}
    </>}
  </div>;
}
