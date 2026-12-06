import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {matchesMedia} from './media.mjs'
import {GatewayError,classify,invalid} from './errors.mjs'

const MAX_EVENT=1024*1024
function scrubber(p,m,key,proxy) {
  const secrets=[p.name,m.upstreamModel,key,p.id,new URL(p.baseUrl).hostname]
  if (proxy) {
    const u=new URL(proxy)
    secrets.push(u.hostname,decodeURIComponent(u.username),decodeURIComponent(u.password))
  }
  const escaped=secrets.filter(Boolean).sort((a,b)=>b.length-a.length).map(s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&'))
  return new RegExp(['https?://[^\\s<>"）]+','sk-[a-zA-Z0-9_-]+','(?:[a-zA-Z0-9-]+\\.)+[a-zA-Z]{2,}(?:/[^\\s<>"]*)?',...escaped].join('|'),'gi')
}
function safeText(value,redact) {
  return typeof value==='string'?value.replace(redact,'〔已隐藏〕'):''
}
function upstreamError(obj) {
  return obj.error || obj.errors || obj.success===false || ['error','failed','failure','blocked','rejected'].includes(obj.status) ||
    (obj.code!==undefined && ![0,200,'ok','success'].includes(obj.code)) ||
    obj.choices?.some?.(c=>c.finish_reason==='content_filter')
}
function mediaItem(ctx,item) {
  if (typeof item.b64_json==='string' && /^[A-Za-z0-9+/]+=*$/.test(item.b64_json)) {
    const prefix=Buffer.from(item.b64_json.slice(0,128),'base64')
    const types=['image/png','image/jpeg','image/webp','image/gif','audio/mpeg','audio/wav','audio/ogg','audio/mp4','audio/flac','audio/aac','video/webm','video/mp4']
    if (!types.some(type=>matchesMedia(type,prefix))) throw classify(500,prefix.toString())
    return {b64_json:item.b64_json}
  }
  if (typeof item.url==='string') {
    let url
    try {url=new URL(item.url)} catch {invalid()}
    if (url.protocol!=='https:' || url.username || url.password) invalid()
    const id=randomUUID()
    ctx.db.prepare('DELETE FROM ai_media WHERE expires<?').run(Date.now())
    ctx.db.prepare('INSERT INTO ai_media VALUES(?,?,?,?)').run(id,ctx.user.id,ctx.seal(url.href),Date.now()+3600000)
    return {url:'/api/ai/media/'+id}
  }
  throw new GatewayError('GENERATION_FAILED',502)
}
function finish(reason) {
  return ['stop','length','tool_calls','content_filter'].includes(reason)?reason:null
}
export function formatters(ctx,p,m,key,proxy) {
  const redact=scrubber(p,m,key,proxy)
  function normalize(obj) {
    if (!obj || typeof obj!=='object' || upstreamError(obj)) throw classify(502,JSON.stringify(obj))
    if (Array.isArray(obj.choices) && obj.choices.length) {
      return {model:m.publicId,choices:obj.choices.map((c,index)=>({
        index,message:{role:'assistant',content:safeText(c.message?.content??c.text,redact)},finish_reason:finish(c.finish_reason)
      }))}
    }
    if (Array.isArray(obj.data) && obj.data.length) return {model:m.publicId,data:obj.data.map(i=>mediaItem(ctx,i))}
    if (obj.url || obj.b64_json) return {model:m.publicId,data:[mediaItem(ctx,obj)]}
    throw new GatewayError('GENERATION_FAILED',502,JSON.stringify(obj))
  }
  async function sse(stream,signal) {
    const {res}=ctx
    const pending=new Map()
    // 流中只重建内容增量。保留相邻帧的文本，防止域名或渠道凭证跨帧泄露。
    const guard=Math.max(128,p.name.length,m.upstreamModel.length,key.length,proxy?.length??0)
    const decoder=new TextDecoder()
    let buffer='',done=false,finished=false
    async function write(data) {
      if (res.destroyed) throw new GatewayError('GENERATION_FAILED',502)
      if (!res.write('data: '+data+'\n\n')) await once(res,'drain',{signal})
    }
    async function delta(c) {
      const index=Number.isSafeInteger(c.index)?c.index:0
      const text=(pending.get(index)??'')+(typeof c.delta?.content==='string'?c.delta.content:'')
      if (text.length>MAX_EVENT) throw new GatewayError('GENERATION_FAILED',502)
      const reason=finish(c.finish_reason)
      let cut=reason?text.length:Math.max(0,text.length-guard)
      // 不在域名、URL、密钥或已知敏感值中间断开；长无空格正文仍可推进。
      if (!reason && cut) {
        while (cut>0 && /[a-z\d:/?&_%=.#@+~-]/i.test(text[cut-1])) cut--
        for (const match of text.matchAll(redact)) {
          if (match.index<cut && match.index+match[0].length>cut) cut=match.index
        }
      }
      pending.set(index,text.slice(cut))
      if (cut || reason) await write(JSON.stringify({model:m.publicId,choices:[{index,delta:{content:safeText(text.slice(0,cut),redact)},finish_reason:reason}]}))
      if (reason) finished=true
    }
    async function frame(lines) {
      const data=lines.split(/\r?\n/).filter(l=>l.startsWith('data:')).map(l=>l.slice(5).trimStart()).join('\n')
      if (!data) return
      if (data.trim()==='[DONE]') {done=true;return}
      let obj
      try {obj=JSON.parse(data)} catch {throw classify(502,data)}
      if (/^event:\s*error\s*$/m.test(lines) || upstreamError(obj)) throw classify(502,data)
      if (!Array.isArray(obj.choices)) throw new GatewayError('GENERATION_FAILED',502,data)
      for (const c of obj.choices) await delta(c)
    }
    for await (const chunk of stream) {
      buffer+=decoder.decode(chunk,{stream:true})
      let separator
      while ((separator=/\r?\n\r?\n/.exec(buffer))) {
        if (separator.index>MAX_EVENT) throw new GatewayError('GENERATION_FAILED',502)
        await frame(buffer.slice(0,separator.index))
        buffer=buffer.slice(separator.index+separator[0].length)
        if (done) break
      }
      if (done) break
      if (buffer.length>MAX_EVENT) throw new GatewayError('GENERATION_FAILED',502)
    }
    if (!done && !finished) throw Object.assign(new GatewayError('GENERATION_FAILED',502,'上游流意外中断'),{outcome:'unknown'})
    for (const [index,text] of pending) if (text) await delta({index,finish_reason:'stop'})
    await write('[DONE]')
  }
  return {normalize,sse}
}


