import {createHash,randomUUID} from 'node:crypto'
import {GatewayError,invalid,denied} from './errors.mjs'
import {collect,endpoint,forward} from './transport.mjs'
import {initImageRecovery} from './imageRecovery.mjs'

export const categories = ['chat','image','video','audio']
export function initAI(db) {
  initImageRecovery(db)
  db.exec(`
    CREATE TABLE IF NOT EXISTS providers(id TEXT PRIMARY KEY,owner TEXT NOT NULL,config TEXT NOT NULL,secret TEXT NOT NULL,proxy TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS providers_owner ON providers(owner);
    CREATE TABLE IF NOT EXISTS models(aliasId TEXT PRIMARY KEY,providerId TEXT NOT NULL REFERENCES providers(id) ON DELETE RESTRICT,config TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS usage_ledger(id TEXT PRIMARY KEY,userId TEXT NOT NULL,teamId TEXT,aliasId TEXT NOT NULL,pool TEXT NOT NULL,units REAL NOT NULL,status TEXT NOT NULL,createdAt INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS ledger_pending ON usage_ledger(status,userId,teamId);
    CREATE TABLE IF NOT EXISTS audit_errors(traceId TEXT PRIMARY KEY,userId TEXT,aliasId TEXT,code TEXT NOT NULL,detail TEXT NOT NULL,createdAt INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS ai_media(id TEXT PRIMARY KEY,userId TEXT NOT NULL,location TEXT NOT NULL,expires INTEGER NOT NULL);
    UPDATE usage_ledger SET status='unknown' WHERE status='pending';
  `)
}
export function required(value,max=200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max || /[\x00-\x1f]/.test(value)) invalid()
  return value.trim()
}
function object(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid()
  return value
}
function protocolId(value) {
  if (typeof value!=='string' || !/^[a-z0-9][a-z0-9:_-]{0,63}$/i.test(value)) invalid()
  return value
}
export function provider(db,id,owner) {
  const row = db.prepare('SELECT * FROM providers WHERE id=? AND owner=?').get(id,owner)
  return row && {...JSON.parse(row.config),id:row.id,secret:row.secret,proxy:row.proxy}
}
function view(ctx,p,owner) {
  const {secret,proxy,...fields}=p
  if (!owner && proxy) {
    const url = new URL(ctx.open(proxy))
    url.username = ''
    url.password = ''
    fields.proxyUrl = url.href
  }
  const key=ctx.open(secret)
  return {...fields,apiKey:'***'+(key.length>8?key.slice(-4):'')}
}
export function listProviders(ctx,owner) {
  return ctx.db.prepare('SELECT id FROM providers WHERE owner=? ORDER BY rowid').all(owner)
    .map(({id})=>view(ctx,provider(ctx.db,id,owner),owner))
}
export async function providers(ctx,owner,id) {
  const {db,req,json}=ctx
  if (req.method==='GET' && !id) return json(200,listProviders(ctx,owner))
  const b=req.method==='DELETE' && id ? {} : object(await ctx.body())
  id ??= b.id
  const old=id && provider(db,required(id),owner)
  if (req.method!=='POST' && !old) denied()
  if (req.method==='DELETE') {
    if (db.prepare('SELECT 1 FROM models WHERE providerId=?').get(id)) invalid()
    db.prepare('DELETE FROM providers WHERE id=? AND owner=?').run(id,owner)
    return json(200,{ok:true})
  }
  if (!['POST','PATCH'].includes(req.method) || (req.method==='POST' && id)) invalid()
  const c={...old,...b}
  const baseUrl=endpoint(required(c.baseUrl,2048)).href
  const config={name:required(c.name),protocol:protocolId(c.protocol===undefined?'openai':c.protocol),baseUrl,enabled:c.enabled??true}
  if (typeof config.enabled!=='boolean') invalid()
  if (c.roleProtocols!==undefined) {
    config.roleProtocols={}
    for (const [role,value] of Object.entries(object(c.roleProtocols))) {
      if (!categories.includes(role)) invalid()
      config.roleProtocols[role]=protocolId(value)
    }
  }
  if (c.note!==undefined) {
    if (typeof c.note!=='string' || [...c.note].length>500) invalid()
    config.note=c.note.trim()
  }
  if (owner) {
    if (b.proxyUrl) invalid()
    const single=b.upstreamModel??b.model??b.modelId
    const entries=b.models??(single===undefined?old?.models:undefined)??[single??old?.upstreamModel??c.name]
    if (!Array.isArray(entries) || !entries.length || entries.length>100) invalid()
    config.models=[...new Set(entries.map(entry=>required(entry)))]
    if (config.models.some(entry=>entry.includes('::'))) invalid()
    config.upstreamModel=required(single??(config.models.includes(old?.upstreamModel)?old.upstreamModel:config.models[0]))
    if (!config.models.includes(config.upstreamModel)) invalid()
    config.category=c.category??'chat'
    config.displayName=required(c.displayName??config.upstreamModel)
    if (!categories.includes(config.category)) invalid()
    if (c.visionModels!==undefined) {
      if (!Array.isArray(c.visionModels) || c.visionModels.length>100) invalid()
      config.visionModels=[...new Set(c.visionModels.filter(v=>typeof v==='string' && v.trim()).map(v=>v.trim()))]
    }
  }
  const secret=b.apiKey===undefined && old ? old.secret : ctx.seal(required(b.apiKey,8192))
  const proxy=b.proxyUrl===undefined ? old?.proxy??'' : b.proxyUrl ? ctx.seal(endpoint(required(b.proxyUrl,2048),true).href) : ''
  if (proxy && !baseUrl.startsWith('https:')) invalid()
  id=old?.id??randomUUID()
  if (!owner && old) {
    const terms=privateTerms(ctx,{...config,id,secret,proxy})
    for (const row of db.prepare('SELECT aliasId,config FROM models WHERE providerId=?').all(id)) {
      if (!publicFieldsSafe(terms,cardFields(row.aliasId,JSON.parse(row.config)))) invalid()
    }
  }
  if (old) db.prepare('UPDATE providers SET config=?,secret=?,proxy=? WHERE id=? AND owner=?').run(JSON.stringify(config),secret,proxy,id,owner)
  else db.prepare('INSERT INTO providers VALUES(?,?,?,?,?)').run(id,owner,JSON.stringify(config),secret,proxy)
  return json(old?200:201,view(ctx,{id,...config,secret,proxy},owner))
}
export function model(db,id) {
  const row=db.prepare('SELECT * FROM models WHERE aliasId=?').get(id)
  return row && {...JSON.parse(row.config),aliasId:row.aliasId,providerId:row.providerId}
}
export function visible(ctx,m) {
  if (!m || m.enabled===false || !provider(ctx.db,m.providerId,'')?.enabled) return false
  if (m.visibleScope==='all') return true
  if (m.visibleScope==='users') return m.visibleIds.includes(ctx.user.id)
  return ctx.db.prepare('SELECT teamId FROM members WHERE userId=?').all(ctx.user.id).some(({teamId})=>m.visibleIds.includes(teamId))
}
// 能力值仅允许公开参数类型；复杂路由模板及密钥等字段不得进入目录。
function capabilities(data) {
  object(data)
  const out={}
  for (const [k,v] of Object.entries(data)) {
    if (!/^[a-zA-Z][\w]{0,48}$/.test(k) || /provider|upstream|route|channel|secret|token(?!s$)|key|proxy|url|proto|constructor/i.test(k)) invalid()
    const simple=x=>typeof x==='boolean' || (typeof x==='number' && Number.isFinite(x)) ||
      (typeof x==='string' && /^[\p{L}\p{N} _:/.-]{1,48}$/u.test(x) && !/https?:|sk-|\.[a-z]{2,}/i.test(x))
    if (!(simple(v) || (Array.isArray(v) && v.length<=64 && v.every(simple)))) invalid()
    out[k]=v
  }
  return out
}
function saveModel(ctx,id,b,method) {
  const {db}=ctx
  const aliasId=required(id??b.aliasId??b.id,80)
  if (!/^[a-zA-Z0-9_-][a-zA-Z0-9_.-]{0,79}$/.test(aliasId)) invalid()
  const old=model(db,aliasId)
  if (method==='DELETE') {
    if (!old) invalid()
    db.prepare('DELETE FROM models WHERE aliasId=?').run(aliasId)
    return {ok:true}
  }
  if (!['PATCH','POST','UPSERT'].includes(method) || (method!=='UPSERT' && ((method==='PATCH')!==Boolean(old)))) invalid()
  const c={enabled:true,capabilities:{},unitCost:1,visibleScope:'all',visibleIds:[],...old,...b}
  const p=provider(db,required(c.providerId),'')
  if (!p) invalid()
  const config={displayName:required(c.displayName),category:c.category,upstreamModel:required(c.upstreamModel),
    enabled:c.enabled,capabilities:capabilities(c.capabilities),unitCost:c.unitCost,visibleScope:c.visibleScope,visibleIds:c.visibleIds}
  if (c.protocol!==undefined) config.protocol=protocolId(c.protocol)
  if (typeof config.enabled!=='boolean' || !categories.includes(config.category) || !Number.isFinite(config.unitCost) || config.unitCost<0 ||
      config.unitCost>1e9 || !['all','users','teams'].includes(config.visibleScope) || !Array.isArray(config.visibleIds) ||
      !config.visibleIds.every(i=>typeof i==='string' && i.length<=100)) invalid()
  // 禁止以别名、展示名或能力参数直接公开内部渠道信息。
  if (!publicFieldsSafe(privateTerms(ctx,p),cardFields(aliasId,config))) invalid()
  if (old) db.prepare('UPDATE models SET providerId=?,config=? WHERE aliasId=?').run(p.id,JSON.stringify(config),aliasId)
  else db.prepare('INSERT INTO models VALUES(?,?,?)').run(aliasId,p.id,JSON.stringify(config))
  return model(db,aliasId)
}
function cardFields(aliasId,config) {
  return [aliasId,config.displayName,...Object.keys(config.capabilities),...Object.values(config.capabilities).flat()]
}
function privateTerms(ctx,p) {
  const terms=[p.name,new URL(p.baseUrl).hostname,ctx.open(p.secret),p.id]
  if (p.proxy) {
    const url=new URL(ctx.open(p.proxy))
    terms.push(url.hostname,decodeURIComponent(url.username),decodeURIComponent(url.password))
  }
  return terms.filter(Boolean).map(s=>s.toLowerCase())
}
function publicFieldsSafe(terms,fields) {
  return fields.every(value=>{
    const text=String(value).toLowerCase()
    return !terms.some(s=>text.includes(s)) && !/https?:\/\/|sk-[a-z\d]{5,}|(?:[a-z\d-]+\.)+[a-z]{2,}\b/i.test(text)
  })
}
export async function models(ctx,id) {
  const method=ctx.req.method
  if (method==='GET' && !id) return ctx.json(200,ctx.db.prepare('SELECT aliasId FROM models').all().map(r=>model(ctx.db,r.aliasId)))
  const b=method==='DELETE' && id ? {} : object(await ctx.body())
  return ctx.json(method==='POST'?201:200,saveModel(ctx,id,b,method))
}
export async function batchModels(ctx) {
  const method=ctx.req.method
  if (!['POST','PATCH','DELETE'].includes(method)) invalid()
  // 老版本允许名为 batch 的卡片，按正文形状保留其单卡编辑和删除入口。
  const hasBody=Number(ctx.req.headers['content-length'])>0 || Boolean(ctx.req.headers['transfer-encoding'])
  const b=method==='DELETE' && !hasBody?{}:object(await ctx.body())
  const singleEdit=method==='PATCH' && !Object.hasOwn(b,'aliasIds') && !Object.hasOwn(b,'patch')
  if ((singleEdit || (method==='DELETE' && !hasBody)) && model(ctx.db,'batch')) {
    return ctx.json(200,saveModel(ctx,'batch',b,method))
  }
  const items=method==='POST'?b.items:b.aliasIds
  if (!Array.isArray(items) || !items.length || items.length>100 || (b.upsert!==undefined && typeof b.upsert!=='boolean')) invalid()
  if (method==='PATCH') {
    const keys=Object.keys(object(b.patch))
    if (!keys.length || keys.some(k=>!['unitCost','category','visibleScope','visibleIds','enabled'].includes(k))) invalid()
  }
  const result={created:0,updated:0,failed:[],models:[]}
  if (method==='DELETE') result.deleted=0
  for (const item of items) {
    const rawAlias=method==='POST'?item?.aliasId:item
    try {
      const aliasId=required(rawAlias,80)
      const old=model(ctx.db,aliasId)
      const saved=saveModel(ctx,aliasId,method==='POST'?object(item):b.patch??{},method==='POST' && b.upsert?'UPSERT':method)
      if (method==='DELETE') result.deleted++
      else {
        if (old) result.updated++
        else result.created++
        result.models.push(saved)
      }
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error
      result.failed.push({aliasId:typeof rawAlias==='string'?rawAlias.slice(0,80):'',message:'模型参数无效、包含渠道信息或与现有记录冲突。'})
    }
  }
  return ctx.json(200,result)
}
function categoryOf(id) {
  if (/video|veo|sora|seedance|kling|wan[-_.]?2|hailuo/i.test(id)) return 'video'
  if (/audio|whisper|speech|tts|music|suno/i.test(id)) return 'audio'
  if (/image|flux|dall-e|imagen|stable-diffusion|banana|seedream|midjourney/i.test(id)) return 'image'
  return 'chat'
}
function modelHeaders(protocol,key) {
  if (protocol==='anthropic') return {'x-api-key':key,'anthropic-version':'2023-06-01'}
  if (protocol==='gemini' || protocol==='google') return {'x-goog-api-key':key}
  return {authorization:'Bearer '+key}
}
function upstreamStatus(response) {
  const status=response.statusCode
  if (status>=200 && status<300) return
  response.destroy()
  throw new GatewayError('MODEL_UNAVAILABLE',status>=400 && status<=599?status:502)
}
async function listUpstream(baseUrl,key,protocol,options) {
  const url=new URL(baseUrl)
  url.pathname=url.pathname.replace(/\/+$/,'')+'/models'
  const response=await forward(url,{...options,method:'GET',headers:modelHeaders(protocol,key)})
  upstreamStatus(response)
  let payload
  try {
    payload=JSON.parse((await collect(response,4*1024*1024)).toString())
  } catch {
    throw new GatewayError('MODEL_UNAVAILABLE',502)
  }
  const entries=payload?.data??payload?.models
  if (!Array.isArray(entries)) throw new GatewayError('MODEL_UNAVAILABLE',502)
  const ids=new Set()
  const secret=key.toLowerCase()
  for (const entry of entries) {
    const name=typeof entry==='string'?entry:entry?.id??entry?.name
    if (typeof name==='string' && name.trim() && name.length<=200 && !/[\x00-\x1f]/.test(name) &&
        !name.toLowerCase().includes(secret)) ids.add(name.trim())
  }
  return [...ids]
}
export async function fetchModels(ctx,id) {
  const p=provider(ctx.db,id,'')
  if (!p) invalid()
  const ids=await listUpstream(p.baseUrl,ctx.open(p.secret),p.protocol,{signal:AbortSignal.timeout(15000),proxy:p.proxy && ctx.open(p.proxy)})
  ctx.assertSession()
  const terms=privateTerms(ctx,p)
  const rows=ctx.db.prepare('SELECT aliasId,providerId,config FROM models').all()
  const used=new Set(rows.map(r=>r.aliasId))
  const added=new Map(rows.filter(r=>r.providerId===id).map(r=>[JSON.parse(r.config).upstreamModel,r.aliasId]))
  const labels={chat:'智能对话',image:'图像创作',video:'视频创作',audio:'音频创作'}
  const models=[]
  for (const upstreamModel of ids) {
    const suggestedCategory=categoryOf(upstreamModel)
    for (let attempt=0;attempt<128;attempt++) {
      const code=createHash('sha256').update(JSON.stringify([id,upstreamModel,attempt])).digest('hex').slice(0,10)
      const alias=attempt?code:suggestedCategory+'-'+code
      const name=attempt?code.toUpperCase():labels[suggestedCategory]+' '+code.slice(0,5)
      if ((used.has(alias) && added.get(upstreamModel)!==alias) || !publicFieldsSafe(terms,[alias,name]) ||
          [alias,name].some(v=>v.toLowerCase()===upstreamModel.toLowerCase())) continue
      used.add(alias)
      models.push({upstreamModel,suggestedAliasId:alias,suggestedDisplayName:name,suggestedCategory,alreadyAdded:added.has(upstreamModel)})
      break
    }
  }
  return ctx.json(200,{models})
}
async function probeUpstream(baseUrl,key,protocol,options,listOnly) {
  let ids
  try {
    ids=await listUpstream(baseUrl,key,protocol,options)
  } catch (error) {
    if (listOnly || ![404,405].includes(error.status)) throw error
    // 专用端点可能没有模型目录。只检测地址，不提交生成或扣费请求。
    let response=await forward(baseUrl,{...options,method:'HEAD',headers:modelHeaders(protocol,key)})
    if (response.statusCode===405 || response.statusCode===501) {
      response.destroy()
      response=await forward(baseUrl,{...options,method:'GET',headers:modelHeaders(protocol,key)})
    }
    upstreamStatus(response)
    response.destroy()
    return {ok:true,message:'渠道地址可达，服务未提供模型列表。'}
  }
  if (listOnly) return {models:ids.sort().slice(0,500)}
  return {ok:true,modelCount:ids.length,message:'连通成功，已发现 '+ids.length+' 个模型'}
}
export async function providerProbe(ctx,owner,pathId,listOnly=false) {
  const hasBody=Number(ctx.req.headers['content-length'])>0 || Boolean(ctx.req.headers['transfer-encoding'])
  const b=hasBody?object(await ctx.body()):{}
  const bodyId=b.id??b.providerId
  if (pathId && bodyId!==undefined && bodyId!==pathId) invalid()
  const id=pathId??bodyId
  const stored=id===undefined?undefined:provider(ctx.db,required(id),owner)
  if (id!==undefined && !stored) denied()
  const start=Date.now()
  const signal=AbortSignal.timeout(listOnly?12000:10000)
  let result,status=200
  try {
    const url=endpoint(required(b.baseUrl??stored?.baseUrl,2048))
    if (owner && (url.protocol!=='https:' || b.proxyUrl)) invalid()
    const key=required(b.apiKey??(stored && ctx.open(stored.secret)),8192)
    if (b.category!==undefined && !categories.includes(b.category)) invalid()
    if (b.model!==undefined) required(b.model)
    const protocol=protocolId(b.protocol??stored?.roleProtocols?.[b.category]??stored?.protocol??'openai')
    let proxy
    if (!owner) {
      if (b.proxyUrl===undefined) proxy=stored?.proxy && ctx.open(stored.proxy)
      else if (b.proxyUrl!=='') proxy=endpoint(required(b.proxyUrl,2048),true).href
      if (proxy && url.protocol!=='https:') invalid()
    }
    // 域名解析也计入同一时限；超时后传输层使用同一取消信号停止连接。
    const deadline=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
    result=await Promise.race([probeUpstream(url,key,protocol,{publicOnly:Boolean(owner),proxy,signal},listOnly),deadline])
  } catch (error) {
    let code='MODEL_UNAVAILABLE',message='未能读取渠道模型列表，请检查渠道地址或稍后重试。'
    if (signal.aborted) {code='MODEL_TIMEOUT';message='连接渠道超时，请稍后重试。'}
    else if (error.code==='INVALID_PROMPT_OR_PARAMS') {
      code=error.code
      message=owner?'渠道参数无效，请使用公网 HTTPS 地址。':'渠道参数无效，请检查地址、协议及密钥。'
    } else if ([401,403].includes(error.status)) {code='AUTH_FAILED';message='渠道拒绝访问，请检查密钥及权限。'}
    else if (error.status===429) {code='RATE_LIMITED';message='渠道请求过于频繁，请稍后重试。'}
    result={ok:false,code,message}
    if (listOnly) status=code==='INVALID_PROMPT_OR_PARAMS'?400:signal.aborted?504:502
  }
  ctx.assertSession()
  if (!listOnly) result.latencyMs=Date.now()-start
  return ctx.json(status,result)
}
export function catalog(ctx) {
  const groups=Object.fromEntries(categories.map(k=>[k,[]]))
  for (const {aliasId} of ctx.db.prepare('SELECT aliasId FROM models').all()) {
    const m=model(ctx.db,aliasId)
    if (visible(ctx,m)) groups[m.category].push({id:'managed::'+aliasId,displayName:m.displayName,category:m.category,capabilities:m.capabilities,unitCost:m.unitCost})
  }
  const user=listProviders(ctx,ctx.user.id).filter(p=>p.enabled).map(p=>({id:'user::'+p.id,category:p.category,displayName:p.displayName,models:p.models??[p.upstreamModel]}))
  return ctx.json(200,{managed:groups,user})
}

