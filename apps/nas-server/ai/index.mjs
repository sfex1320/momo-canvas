import {randomUUID} from 'node:crypto'
import {matchesMedia,streamMedia} from './media.mjs'
import {downloadDisposition} from '../storage/files.mjs'
import {GatewayError,classify,invalid,denied,messages} from './errors.mjs'
import {initAI,providers,providerProbe,models,batchModels,fetchModels,model,provider,catalog,visible,categories} from './catalog.mjs'
import {reserve,settle,usage} from './billing.mjs'
import {forward,collect} from './transport.mjs'
import {formatters} from './output.mjs'
import {beginImageRecovery,finishImageRecovery,readImageRecovery} from './imageRecovery.mjs'
export {initAI}

const routes={chat:'chat/completions',image:'images/generations',video:'videos',audio:'audio/speech'}
const control=new Set(['model','modelId','aliasId','providerId','teamId','quotaPool','useTeamQuota','spaceId','workspace'])
async function readInput(ctx) {
  const type=ctx.req.headers['content-type']??''
  if (!type.startsWith('multipart/form-data')) {
    const b=await ctx.body()
    if (!b || typeof b!=='object' || Array.isArray(b)) invalid()
    const payload=b.input??b.payload??Object.fromEntries(Object.entries(b).filter(([k])=>!control.has(k)))
    if (!payload || typeof payload!=='object' || Array.isArray(payload)) invalid()
    return {b,payload}
  }
  const bytes=await collect(ctx.req,32*1024*1024)
  const form=await new Response(bytes,{headers:{'content-type':type}}).formData()
  const b={},payload=new FormData()
  for (const [key,val] of form) {
    if (control.has(key)) {
      if (typeof val!=='string' || Object.hasOwn(b,key)) invalid()
      b[key]=key==='useTeamQuota'?val==='true':val
    } else payload.append(key,val)
  }
  return {b,payload}
}
async function encode(payload,upstreamModel) {
  if (payload instanceof FormData) {
    payload.set('model',upstreamModel)
    const r=new Response(payload)
    return {body:Buffer.from(await r.arrayBuffer()),type:r.headers.get('content-type')}
  }
  return {body:Buffer.from(JSON.stringify({...payload,model:upstreamModel})),type:'application/json'}
}
function audit(ctx,id,aliasId,e) {
  ctx.db.prepare('INSERT INTO audit_errors VALUES(?,?,?,?,?,?)').run(id,ctx.user?.id??null,aliasId??null,e.code,ctx.seal(String(e.detail??'').slice(0,65536)),Date.now())
}
function fail(ctx,error,aliasId) {
  const traceId=randomUUID()
  const e=error instanceof GatewayError ? error : error.publicMessage ? classify(error.status,error.publicMessage) : new GatewayError('GENERATION_FAILED',502,String(error?.message??''))
  audit(ctx,traceId,aliasId,e)
  const message=e.code==='GENERATION_FAILED'?messages[e.code].replace('）。','，错误编号：'+traceId+'）。'):messages[e.code]
  const body={code:e.code,message}
  if (ctx.res.headersSent) {
    if (!ctx.res.destroyed) ctx.res.end('event: error\ndata: '+JSON.stringify(body)+'\n\n')
  } else ctx.json(e.status,body)
}
async function invoke(ctx,managed,expected) {
  let ledger,aliasId,heartbeat,recoveryId,dispatched=false
  const stop=new AbortController()
  const timeout=AbortSignal.timeout(3600000)
  const signal=AbortSignal.any([stop.signal,timeout])
  const onClose=()=>{ if (!recoveryId) stop.abort() }
  ctx.res.once('close',onClose)
  try {
    const {b,payload}=await readInput(ctx)
    const selected=b.aliasId??b.providerId??b.modelId??b.model
    if (typeof selected!=='string') invalid()
    const stripped=selected.replace(managed?/^managed::/:/^user::/,'')
    aliasId=managed?stripped:stripped.split('::')[0]
    const record=managed?model(ctx.db,aliasId):provider(ctx.db,aliasId,ctx.user.id)
    if (!record || (managed?!visible(ctx,record):!record.enabled)) denied()
    const m={...record}
    if (!managed && stripped.includes('::')) {
      const choice=stripped.slice(aliasId.length+2)
      if (!(record.models??[record.upstreamModel]).includes(choice)) denied()
      m.upstreamModel=choice
    }
    if (expected!=='invoke' && m.category!==expected) invalid()
    const p=managed?provider(ctx.db,m.providerId,''):record
    const snapshot=JSON.stringify([record,p])
    m.publicId=(managed?'managed::':'user::')+stripped
    const url=new URL(p.baseUrl)
    const protocol=(managed && m.protocol) || p.roleProtocols?.[m.category] || p.protocol
    if (protocol!=='json') url.pathname=url.pathname.replace(/\/$/,'')+'/'+routes[m.category]
    const key=ctx.open(p.secret),proxy=p.proxy && ctx.open(p.proxy)
    const {normalize,sse}=formatters(ctx,p,m,key,proxy)
    const {body,type}=await encode(payload,m.upstreamModel)
    const streamRequested=payload instanceof FormData ? payload.get('stream')==='true' : payload.stream===true
    let freshUser
    try {freshUser=ctx.assertSession()} catch {denied()}
    if (freshUser.mustChangePassword) denied()
    if (managed && freshUser.allowManaged === 0 && freshUser.role !== 'admin') denied()
    if (!managed && freshUser.allowByok === 0 && freshUser.role !== 'admin') denied()
    const freshModel=managed?model(ctx.db,aliasId):provider(ctx.db,aliasId,ctx.user.id)
    if (!freshModel || (managed?!visible(ctx,freshModel):!freshModel.enabled)) denied()
    const freshProvider=managed?provider(ctx.db,freshModel.providerId,''):freshModel
    if (snapshot!==JSON.stringify([freshModel,freshProvider])) throw new GatewayError('MODEL_UNAVAILABLE',503)
    const recovery = beginImageRecovery(ctx,m.category,streamRequested)
    if (recovery === false) return ctx.json(409, {code:'RECOVERY_EXISTS',message:'原任务已登记，请查询原任务状态。'})
    recoveryId = recovery
    if (managed) ledger=reserve(ctx,m,b)
    const beginStream=()=>{
      if (!ctx.res.headersSent) ctx.res.writeHead(200,{'content-type':'text/event-stream; charset=utf-8','cache-control':'no-store','x-accel-buffering':'no'})
    }
    if (streamRequested) heartbeat=setInterval(()=>{beginStream();ctx.res.write(': 保持连接\n\n')},15000)
    dispatched=true
    const response=await forward(url,{headers:{'content-type':type,'content-length':body.length,authorization:'Bearer '+key},body,signal,publicOnly:!managed,proxy})
    if (response.statusCode<200 || response.statusCode>=300) throw classify(response.statusCode,(await collect(response,65536,true)).toString())
    const resultType=(response.headers['content-type']??'').split(';')[0]
    if (resultType==='text/event-stream') {
      beginStream()
      heartbeat??=setInterval(()=>ctx.res.write(': 保持连接\n\n'),15000)
      await sse(response,signal)
      settle(ctx.db,ledger,'success')
      finishImageRecovery(ctx,recoveryId,'unknown')
      ctx.res.end()
    } else if (/^audio\/(mpeg|wav|ogg|mp4|flac|aac)$/.test(resultType) && m.category==='audio' && !ctx.res.headersSent) {
      const audio=await collect(response,64*1024*1024)
      if (!matchesMedia(resultType,audio)) throw classify(500,audio.subarray(0,65536).toString())
      settle(ctx.db,ledger,'success')
      ctx.res.writeHead(200,{'content-type':resultType})
      ctx.res.end(audio)
    } else {
      const raw=(await collect(response,64*1024*1024)).toString()
      let obj
      try { obj=JSON.parse(raw) } catch { throw classify(500,raw.slice(0,65536)) }
      const result=normalize(obj)
      settle(ctx.db,ledger,'success')
      finishImageRecovery(ctx,recoveryId,'ready',result)
      if (!ctx.res.destroyed) {
        if (ctx.res.headersSent) ctx.res.end('data: '+JSON.stringify(result)+'\n\ndata: [DONE]\n\n')
        else ctx.json(200,result)
      }
    }
  } catch(error) {
    // 连接关闭或无法确认上游结果时保留预留；只有明确拒绝才释放，避免断流逃费。
    const ambiguous=dispatched && (signal.aborted || !(error instanceof GatewayError) || error.outcome==='unknown')
    settle(ctx.db,ledger,ambiguous?'unknown':'failed')
    finishImageRecovery(ctx,recoveryId,ambiguous?'unknown':'failed')
    if (!ctx.res.destroyed) fail(ctx,timeout.aborted?new GatewayError('MODEL_TIMEOUT',504,'请求超时'):error,aliasId)
  } finally {
    clearInterval(heartbeat)
    stop.abort()
    ctx.res.removeListener('close',onClose)
  }
}
async function media(ctx,id) {
  const row=ctx.db.prepare('SELECT location FROM ai_media WHERE id=? AND userId=? AND expires>?').get(id,ctx.user.id,Date.now())
  if (!row) denied()
  const r=await forward(new URL(ctx.open(row.location)),{headers:{},method:'GET',publicOnly:true,signal:AbortSignal.timeout(120000)})
  const type=(r.headers['content-type']??'').split(';')[0]
  if (r.statusCode!==200 || !/^(image\/(jpeg|png|webp|gif)|video\/(mp4|webm)|audio\/(mpeg|wav|ogg|mp4))$/.test(type)) {r.destroy();throw new GatewayError('MEDIA_INPUT_INVALID',422)}
  const disposition=downloadDisposition(ctx.req,id+'.'+type.split('/')[1])
  if (disposition) ctx.res.setHeader('Content-Disposition',disposition)
  await streamMedia(r,ctx.res,type)
}
export async function handleAI(ctx) {
  const [api,area,resource,id,extra]=ctx.parts
  const providerPost=resource==='providers' && ctx.req.method==='POST'
  const savedAction=providerPost && area==='admin' && ctx.parts.length===5 && ['test','fetch-models'].includes(extra)
  if (api!=='api' || (extra!==undefined && !savedAction)) return false
  const supported=area==='admin' && ['providers','models','usage'].includes(resource) ||
    area==='user' && resource==='providers' || area==='models' && resource==='catalog' ||
    area==='ai' && ['managed','user','media','image-recovery'].includes(resource)
  if (!supported) return false
  try {
    if (!ctx.user || (area==='admin' && ctx.user.role!=='admin')) denied()
    if (area==='user' && resource==='providers' && ctx.req.method!=='GET' && ctx.user.allowByok===0 && ctx.user.role!=='admin') denied()
    if (savedAction && extra==='fetch-models') await fetchModels(ctx,id)
    else if (savedAction) await providerProbe(ctx,'',id)
    else if (providerPost && id==='test') await providerProbe(ctx,area==='user'?ctx.user.id:'')
    else if (providerPost && area==='user' && id==='fetch-models') await providerProbe(ctx,ctx.user.id,undefined,true)
    else if (area==='admin' && resource==='usage' && !id && ctx.req.method==='GET') usage(ctx)
    else if (area==='admin' && resource==='models' && id==='batch') await batchModels(ctx)
    else if (area==='admin' && resource==='models') await models(ctx,id)
    else if (resource==='providers') await providers(ctx,area==='user'?ctx.user.id:'',id)
    else if (resource==='catalog' && !id && ctx.req.method==='GET') catalog(ctx)
    else if (area==='ai' && resource==='media' && id && ctx.req.method==='GET') await media(ctx,id)
    else if (area==='ai' && resource==='image-recovery' && id && ctx.req.method==='GET') readImageRecovery(ctx,id)
    else if (area==='ai' && ['managed','user'].includes(resource) && [ ...categories,'invoke'].includes(id) && ctx.req.method==='POST') await invoke(ctx,resource==='managed',id)
    else invalid()
  } catch (e) { fail(ctx,e) }
  return true
}


