import test from 'node:test'
import assert from 'node:assert/strict'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {fixture} from './fixture.mjs'

async function upstream(t) {
  const calls=[]
  let imageAccepted, releaseImage
  const originalImage = new Promise(resolve => { imageAccepted = resolve })
  const imageReady = new Promise(resolve => { releaseImage = resolve })
  const server=createServer(async(req,res)=>{
    const parts=[]
    for await (const part of req) parts.push(part)
    const raw=Buffer.concat(parts).toString()
    calls.push({raw,headers:req.headers,url:req.url})
    if (raw.includes('测试原任务恢复')) {
      imageAccepted()
      await imageReady
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({ data: [{ b64_json: fixtureImage }], provider: 'private-relay.invalid' }))
    }
    if (raw.includes('上游断开')) {
      req.socket.destroy()
      return
    }
    if (raw.includes('伪装音频')) {
      res.writeHead(200,{'content-type':'audio/mpeg'})
      return res.end('violent policy at private-relay.invalid sk-SecretToken-123')
    }
    if (raw.includes('模拟审核')) {
      res.writeHead(400,{'x-channel':'private-relay.invalid'})
      return res.end('violent policy / private-relay.invalid / sk-SecretToken-123 / 渠道红 / 内部型号')
    }
    if (raw.includes('模拟流')) {
      res.writeHead(200,{'content-type':'text/event-stream','x-provider':'private-relay.invalid'})
      for (const content of ['内容 ','sk-Se','cretToken-123 ','private-relay','.invalid ','内部型号']) {
        res.write('data: '+JSON.stringify({model:'内部型号',choices:[{index:0,delta:{content}}]})+'\n\n')
      }
      if (raw.includes('错误')) return res.end('event: error\ndata: {"error":"violent policy sk-SecretToken-123"}\n\n')
      return res.end('data: [DONE]\n\n')
    }
    await new Promise(r=>setTimeout(r,30))
    res.writeHead(200,{'content-type':'application/json','x-channel':'private-relay.invalid'})
    res.end(JSON.stringify({provider:'渠道红',model:'内部型号',choices:[{message:{content:'你好'}}]}))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>new Promise(r=>{releaseImage();server.close(r);server.closeAllConnections()}))
  return {url:'http://127.0.0.1:'+server.address().port+'/v1',calls,originalImage,releaseImage}
}
const fixtureImage = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jv1sAAAAASUVORK5CYII='

test('生图断连保留原成品，原编号不重复提交，用户及工作空间隔离', { timeout: 15_000 }, async t => {
  const mock = await upstream(t), f = await fixture(t)
  const a = await f.user('recovery-owner', 3), b = await f.user('recovery-other', 3)
  const provider = await f.call('POST', '/api/admin/providers', { name: '恢复夹具', baseUrl: mock.url, apiKey: 'sk-fixture-recovery', protocol: 'openai' }, f.admin)
  assert.equal(provider.status, 201)
  const model = await f.call('POST', '/api/admin/models', { aliasId: 'recovery', displayName: '恢复测试', providerId: provider.data.id,
    upstreamModel: 'fixture-image', category: 'image', unitCost: 1, visibleScope: 'all' }, f.admin)
  assert.equal(model.status, 201)
  const id = crypto.randomUUID(), space = 'user:' + a.id
  const controller = new AbortController()
  const headers = { authorization: 'Bearer ' + a.token, 'x-momo-recovery-id': id, 'x-momo-recovery-space': space, 'content-type': 'application/json' }
  const submit = signal => fetch(f.url + '/api/ai/managed/image', { method: 'POST', headers, signal,
    body: JSON.stringify({ model: 'managed::recovery', input: { prompt: '测试原任务恢复', n: 1 } }) })
  const query = (token = a.token, querySpace = space) => fetch(f.url + '/api/ai/image-recovery/' + id, { headers: {
    authorization: 'Bearer ' + token, 'x-momo-recovery-space': querySpace,
  } })
  const pendingPost = assert.rejects(submit(controller.signal), { name: 'AbortError' })
  await mock.originalImage
  controller.abort()
  await pendingPost
  assert.deepEqual(await (await query()).json(), { state: 'running' })
  assert.equal((await query(b.token, 'user:' + b.id)).status, 404)
  assert.equal((await query(a.token, 'team:missing')).status, 404)
  assert.equal((await submit()).status, 409)
  mock.releaseImage()
  let receipt
  for (let i = 0; i < 35; i++) {
    receipt = await (await query()).json()
    if (receipt.state !== 'running') break
    await new Promise(resolve => setTimeout(resolve, 30))
  }
  assert.equal(receipt.state, 'ready')
  assert.equal(receipt.result.data[0].b64_json, fixtureImage)
  assert.doesNotMatch(JSON.stringify(receipt), /private-relay|fixture-image|sk-fixture/)
  assert.doesNotMatch(JSON.stringify(f.db.prepare('SELECT result FROM image_recovery WHERE id=?').get(id)), /iVBORw|fixture-image/)
  assert.equal((await submit()).status, 409)
  assert.equal(mock.calls.length, 1)
  const usage = await f.call('GET', '/api/admin/usage', undefined, f.admin)
  assert.equal(usage.data.ledger.filter(row => row.status === 'success').length, 1)
})
test('托管模型的授权、个人与团队额度、并发预留、审核清洗和流式响应',async t=>{
  const mock=await upstream(t), f=await fixture(t)
  const a=await f.user('model-user-a',2), b=await f.user('model-user-b',2)
  const admin=(method,path,body)=>f.call(method,'/api/admin/'+path,body,f.admin)
  const team=(await admin('POST','teams',{name:'创作组',sharedQuotaLimit:2,sharedQuotaEnabled:true})).data
  assert.equal((await admin('POST','teams/'+team.id+'/members',{userId:a.id})).status,200)
  const p=await admin('POST','providers',{name:'渠道红',baseUrl:mock.url,apiKey:'sk-SecretToken-123',protocol:'openai'})
  assert.equal(p.status,201)
  assert.ok(!JSON.stringify(f.db.prepare('SELECT * FROM providers').all()).includes('SecretToken'))
  const m=await admin('POST','models',{aliasId:'studio',displayName:'创作模型',providerId:p.data.id,upstreamModel:'内部型号',
    category:'chat',unitCost:2,capabilities:{stream:true},visibleScope:'teams',visibleIds:[team.id]})
  assert.equal(m.status,201)
  const cat=await f.call('GET','/api/models/catalog',undefined,a.token)
  assert.deepEqual(cat.data.managed.chat,[{id:'managed::studio',displayName:'创作模型',category:'chat',unitCost:2,capabilities:{stream:true}}])
  assert.deepEqual((await f.call('GET','/api/models/catalog',undefined,b.token)).data.managed.chat,[])
  assert.equal((await f.call('GET','/api/admin/usage',undefined,a.token)).status,403)
  const invoke=(token,input={},control={})=>f.call('POST','/api/ai/managed/chat',{model:'managed::studio',input,...control},token)
  assert.equal((await invoke(b.token)).status,403)
  const err=await invoke(a.token,{prompt:'模拟审核'})
  assert.equal(err.data.code,'CONTENT_SAFETY_BLOCKED')
  assert.match(err.data.message,/暴力.*违规/)
  const privateTerms=/private-relay|sk-Secret|内部型号|渠道红|violent|providerId|baseUrl|upstreamModel|proxyUrl|apiKey/
  assert.doesNotMatch(JSON.stringify([err.data,cat.data,...err.headers]),privateTerms)
  const results=await Promise.all([invoke(a.token,{}, {spaceId:'team:'+team.id}),invoke(a.token,{}, {spaceId:'team:'+team.id})])
  assert.deepEqual(results.map(r=>r.status).sort(),[200,402])
  assert.equal(results.find(r=>r.status===402).data.code,'QUOTA_EXCEEDED')
  assert.equal(mock.calls.length,2)
  assert.equal(mock.calls[1].headers.authorization,'Bearer sk-SecretToken-123')
  assert.equal(JSON.parse(mock.calls[1].raw).model,'内部型号')
  assert.equal(mock.calls[1].url,'/v1/chat/completions')
  const pooled={teamId:team.id,useTeamQuota:true}
  const streamError=await invoke(a.token,{stream:true,prompt:'模拟流错误'},pooled)
  assert.match(streamError.data,/CONTENT_SAFETY_BLOCKED/)
  assert.doesNotMatch(streamError.data,privateTerms)
  const stream=await invoke(a.token,{stream:true,prompt:'模拟流'},pooled)
  assert.match(stream.data,/内容/)
  assert.match(stream.data,/\[DONE\]/)
  assert.doesNotMatch(stream.data,privateTerms)
  assert.equal((await invoke(a.token,{},pooled)).data.code,'QUOTA_EXCEEDED')
  const report=await admin('GET','usage')
  assert.equal(report.data.ledger.filter(x=>x.status==='success').length,2)
  assert.match(JSON.stringify(report.data.audit),/private-relay/)
  assert.ok(report.data.audit.every(x=>x.traceId))
  assert.ok(!JSON.stringify(f.db.prepare('SELECT detail FROM audit_errors').all()).includes('sk-Secret'))
  const audit=report.data.audit.find(x=>x.code==='CONTENT_SAFETY_BLOCKED')
  assert.ok(audit)
  await admin('PATCH','models/studio',{unitCost:0})
  const form=new FormData()
  form.set('model','managed::studio')
  form.set('image',new Blob(['media-bytes'],{type:'image/png'}),'input.png')
  const multipart=await fetch(f.url+'/api/ai/managed/invoke',{method:'POST',headers:{authorization:'Bearer '+a.token},body:form})
  assert.equal(multipart.status,200)
  assert.match(mock.calls.at(-1).raw,/media-bytes/)
  assert.match(mock.calls.at(-1).raw,/内部型号/)
  assert.doesNotMatch(mock.calls.at(-1).raw,/managed::studio/)
  assert.equal((await admin('PATCH','models/studio',{category:'audio'})).status,200)
  const mislabeled=await f.call('POST','/api/ai/managed/audio',{model:'managed::studio',input:{input:'伪装音频'}},a.token)
  assert.equal(mislabeled.data.code,'CONTENT_SAFETY_BLOCKED')
  assert.match(mislabeled.headers.get('content-type'),/json/)
  assert.doesNotMatch(JSON.stringify(mislabeled.data),privateTerms)
  await admin('PATCH','models/studio',{unitCost:2,category:'chat'})
  await admin('PATCH','users/'+a.id,{personalQuotaLimit:4})
  const dropped=await invoke(a.token,{prompt:'上游断开'})
  assert.equal(dropped.data.code,'GENERATION_FAILED')
  assert.equal((await invoke(a.token)).data.code,'QUOTA_EXCEEDED')
  assert.equal((await admin('GET','usage')).data.ledger.filter(x=>x.status==='unknown').length,1)
  assert.equal((await admin('DELETE','models/studio')).status,200)
  assert.equal((await admin('DELETE','providers/'+p.data.id)).status,200)
})
test('用户自配渠道的密文存储、掩码回显、跨账号隔离和公网限制',async t=>{
  const f=await fixture(t),a=await f.user('byok-a'),b=await f.user('byok-b')
  const mock=await upstream(t)
  const path='/api/user/providers'
  const created=await f.call('POST',path,{name:'个人对话',baseUrl:mock.url,apiKey:'sk-user-secret-1357',model:'chat'},a.token)
  assert.equal(created.status,201)
  assert.match(created.data.apiKey,/\*+1357$/)
  const id=created.data.id
  const hidden=await f.call('GET',path,undefined,b.token)
  assert.deepEqual(hidden.data,[])
  for (const method of ['PATCH','DELETE']) assert.equal((await f.call(method,path+'/'+id,{name:'其他'},b.token)).status,403)
  assert.equal((await f.call('POST','/api/ai/user/invoke',{providerId:id},b.token)).status,403)
  assert.equal((await f.call('POST','/api/ai/user/invoke',{providerId:id},a.token)).status,400)
  assert.equal(mock.calls.length,0)
  const updated=await f.call('PATCH',path+'/'+id,{displayName:'新名字',apiKey:'sk-replaced-6789'},a.token)
  assert.equal(updated.status,200)
  assert.equal(updated.data.displayName,'新名字')
  assert.match(updated.data.apiKey,/6789$/)
  const cat=await f.call('GET','/api/models/catalog',undefined,a.token)
  assert.equal(cat.data.user[0].id,'user::'+id)
  assert.doesNotMatch(JSON.stringify(cat.data),/sk-|127\.0\.0\.1/)
  assert.doesNotMatch(JSON.stringify(f.db.prepare('SELECT * FROM providers').all()),/sk-user-secret|sk-replaced/)
  assert.equal((await f.call('DELETE',path+'/'+id,undefined,a.token)).status,200)
  assert.deepEqual((await f.call('GET',path,undefined,a.token)).data,[])
})



