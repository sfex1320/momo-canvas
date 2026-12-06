import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './fixture.mjs';
import './ai.test.mjs';
import './storage.test.mjs';

test('健康检查、Cookie 与 Bearer 会话、团队、改密和停用',async t=>{
  const {call,url,admin,user}=await fixture(t);
  assert.equal((await call('GET','/api/health')).status,200);
  assert.equal((await call('GET','/api/admin/users')).status,401);
  const alice=await user('甲');
  assert.equal((await call('GET','/api/admin/users',undefined,alice.token)).status,403);
  const login=await call('POST','/api/auth/login',{username:'甲',password:'test-password-123'});
  const cookie=login.headers.get('set-cookie');
  assert.match(cookie,/HttpOnly/); assert.match(cookie,/SameSite=Lax/);
  const me=await fetch(url+'/api/auth/me',{headers:{cookie:cookie.split(';')[0]}});
  assert.equal((await me.json()).username,'甲');
  const team=await call('POST','/api/admin/teams',{name:'制作组'},admin);
  assert.equal(team.status,201);
  assert.equal((await call('POST','/api/admin/teams/'+team.data.id+'/members',{userId:alice.id},admin)).status,200);
  assert.equal((await call('GET','/api/auth/me',undefined,alice.token)).data.teams[0].name,'制作组');
  assert.equal((await call('POST','/api/auth/change-password',{oldPassword:'test-password-123',newPassword:'replacement-123'},alice.token)).status,200);
  assert.equal((await call('GET','/api/auth/me',undefined,alice.token)).status,401);
  const fresh=await call('POST','/api/auth/login',{username:'甲',password:'replacement-123'});
  assert.equal(fresh.status,200);
  assert.equal((await call('POST','/api/auth/logout',{},fresh.data.token)).status,200);
  assert.equal((await call('GET','/api/auth/me',undefined,fresh.data.token)).status,401);
  assert.equal((await call('PATCH','/api/admin/users',{id:alice.id,disabled:true},admin)).status,200);
  assert.equal((await call('POST','/api/auth/login',{username:'甲',password:'replacement-123'})).status,401);
});
test('静态首页、SPA 深链接与缺失资源',async t=>{
  const {mkdtemp,mkdir,writeFile,rm}=await import('node:fs/promises');
  const {join}=await import('node:path');
  const staticDir=await mkdtemp(join(process.env.TMPDIR,'momo-static-'));
  t.after(()=>rm(staticDir,{recursive:true,force:true}));
  await writeFile(join(staticDir,'index.html'),'<title>画布</title>');
  await mkdir(join(staticDir,'assets'));
  await writeFile(join(staticDir,'assets','main-12345678.js'),'void 0');
  const f=await fixture(t,{staticDir});
  for(const path of ['/','/board/work']){
    const r=await fetch(f.url+path);
    assert.equal(r.status,200);
    assert.equal(r.headers.get('cache-control'),'no-cache');
    assert.match(await r.text(),/画布/);
  }
  assert.equal((await fetch(f.url+'/missing.js')).status,404);
  const asset=await fetch(f.url+'/assets/main-12345678.js');
  assert.equal(await asset.text(),'void 0');
  assert.equal(asset.headers.get('cache-control'),'public, max-age=31536000, immutable');
  assert.equal((await fetch(f.url+'/api/missing')).status,401);
});
test('九种标准业务错误通过 HTTP 返回中文并隐藏原文',async t=>{
  const {createServer}=await import('node:http');
  const {once}=await import('node:events');
  const fixtures=[
    [402,'insufficient balance','QUOTA_EXCEEDED'],
    [400,'content moderation','CONTENT_SAFETY_BLOCKED'],
    [422,'unsupported duration','INVALID_PROMPT_OR_PARAMS'],
    [413,'upload too large','MEDIA_INPUT_INVALID'],
    [429,'busy','RATE_LIMITED'],
    [408,'timeout','MODEL_TIMEOUT'],
    [503,'maintenance','MODEL_UNAVAILABLE'],
    [403,'access denied','ACCOUNT_DISABLED'],
    [500,'other error','GENERATION_FAILED'],
  ];
  let current;
  const mock=createServer((req,res)=>{
    req.resume();
    res.writeHead(current[0],{'content-type':'text/plain','x-secret':'relay.example'});
    res.end(current[1]+' https://relay.example/sk-testsecret-12');
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>new Promise(done=>{mock.close(done);mock.closeAllConnections();}));
  const f=await fixture(t);
  const account=await f.user('错误验证');
  const channel=await f.call('POST','/api/admin/providers',{name:'渠道原名',baseUrl:'http://127.0.0.1:'+mock.address().port,apiKey:'sk-testsecret-12'},f.admin);
  assert.equal(channel.status,201);
  const model=await f.call('POST','/api/admin/models',{aliasId:'demo',displayName:'测试模型',category:'chat',providerId:channel.data.id,upstreamModel:'hidden-model',unitCost:1},f.admin);
  assert.equal(model.status,201);
  for(current of fixtures) {
    const response=await f.call('POST','/api/ai/managed/invoke',{model:'managed::demo',input:{}},account.token);
    assert.equal(response.data.code,current[2]);
    assert.match(response.data.message,/[\u4e00-\u9fff]/);
    assert.doesNotMatch(JSON.stringify([response.data,[...response.headers]]),/relay\.example|testsecret|hidden-model|渠道原名/);
  }
  assert.equal((await f.call('GET','/api/auth/me',undefined,account.token)).data.personalQuotaUsed,0);
});
test('自动初始化只生成一次密码，改密后重启沿用数据库与主密钥',async t=>{
  const {createApp}=await import('../server.mjs');
  const {mkdtemp,readFile,rm}=await import('node:fs/promises');
  const {join}=await import('node:path');
  const {once}=await import('node:events');
  const dataDir=await mkdtemp(join(process.env.TMPDIR,'momo-bootstrap-'));
  t.after(()=>rm(dataDir,{recursive:true,force:true}));
  let initial;
  const logger=t.mock.method(console,'log',(...args)=>{initial=args[1];});
  async function start(){
    const app=createApp({dataDir,adminUser:'初始化',adminPass:'',masterKey:'',secureCookies:false});
    app.server.listen(0,'127.0.0.1');
    await once(app.server,'listening');
    return {url:'http://127.0.0.1:'+app.server.address().port,close:()=>new Promise(done=>{app.server.close(done);app.server.closeAllConnections();})};
  }
  const request=(url,path,b,token)=>fetch(url+path,{method:b?'POST':'GET',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:b?JSON.stringify(b):undefined});
  const first=await start();
  let key;
  try {
    assert.equal(logger.mock.callCount(),1);
    key=await readFile(join(dataDir,'db','.master.key'));
    assert.equal(key.length,32);
    const {token,user}=await (await request(first.url,'/api/auth/login',{username:'初始化',password:initial})).json();
    assert.ok(user.mustChangePassword);
    assert.equal((await request(first.url,'/api/admin/users',null,token)).status,403);
    assert.equal((await request(first.url,'/api/auth/change-password',{oldPassword:initial,newPassword:'new-admin-password'},token)).status,200);
  } finally {await first.close();}
  const second=await start();
  try {
    assert.equal(logger.mock.callCount(),1);
    assert.deepEqual(await readFile(join(dataDir,'db','.master.key')),key);
    const {token}=await (await request(second.url,'/api/auth/login',{username:'初始化',password:'new-admin-password'})).json();
    assert.equal((await request(second.url,'/api/admin/users',null,token)).status,200);
  } finally {await second.close();}
});

test('旧库重复迁移保留成员、团队、额度和会话', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { initAuth } = await import('../auth.mjs');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(`
      CREATE TABLE users(id TEXT PRIMARY KEY,username TEXT UNIQUE,passwordHash TEXT,role TEXT,disabled INTEGER,mustChangePassword INTEGER,personalQuotaLimit REAL,personalQuotaUsed REAL);
      CREATE TABLE teams(id TEXT PRIMARY KEY,name TEXT UNIQUE,sharedQuotaLimit REAL,sharedQuotaUsed REAL,sharedQuotaEnabled INTEGER);
      CREATE TABLE members(teamId TEXT,userId TEXT,PRIMARY KEY(teamId,userId));
      CREATE TABLE sessions(tokenHash TEXT PRIMARY KEY,userId TEXT,expires INTEGER);
      INSERT INTO users VALUES('u','原账号','原哈希','admin',0,0,10,3.5);
      INSERT INTO teams VALUES('t','原团队',20,4,1);
      INSERT INTO members VALUES('t','u');
      INSERT INTO sessions VALUES('原会话','u',123);
    `);
    initAuth(db, {});
    initAuth(db, {});
    assert.deepEqual(Object.values(db.prepare('SELECT passwordHash,personalQuotaUsed,note,createdAt FROM users').get()), ['原哈希',3.5,'',0]);
    assert.deepEqual(Object.values(db.prepare('SELECT sharedQuotaUsed,description FROM teams').get()), [4,'']);
    assert.deepEqual(Object.values(db.prepare('SELECT teamId,userId,teamRole,quotaLimit FROM members').get()), ['t','u','member',null]);
    assert.equal(db.prepare('SELECT tokenHash FROM sessions').get().tokenHash,'原会话');
  } finally { db.close(); }
});

test('独立账号改名、强制改密、撤销会话和删除后保留账本', async t => {
  const {call,admin,user,db} = await fixture(t);
  const account = await user('独立创作者');
  const list = () => call('GET','/api/admin/users',undefined,admin);
  const url = '/api/admin/users/'+account.id;
  assert.deepEqual((await list()).data.find(row => row.id === account.id).teams, []);
  assert.equal((await call('PATCH',url,{username:'已改名',note:'后期',password:'new-password-456',mustChangePassword:true},admin)).status,200);
  assert.equal((await call('GET','/api/auth/me',undefined,account.token)).status,401);
  const fresh = await call('POST','/api/auth/login',{username:'已改名',password:'new-password-456'});
  assert.equal(fresh.status,200);
  assert.ok(fresh.data.user.mustChangePassword);
  db.prepare('INSERT INTO usage_ledger VALUES(?,?,?,?,?,?,?,?)').run('历史记录',account.id,null,'测试','personal',1,'success',Date.now());
  db.prepare('INSERT INTO transfer_grants VALUES(?,?,?,?,?,?,?)').run('待上传','upload',account.id,'user:'+account.id,null,100,Date.now()+60000);
  assert.ok((await call('DELETE',url,undefined,admin)).status < 300);
  assert.equal((await call('GET','/api/auth/me',undefined,fresh.data.token)).status,401);
  assert.equal((await list()).data.some(row => row.id === account.id),false);
  assert.equal(db.prepare('SELECT userId FROM usage_ledger WHERE id=?').get('历史记录').userId,account.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS count FROM transfer_grants WHERE userId=?').get(account.id).count,0);
  const self = (await call('GET','/api/auth/me',undefined,admin)).data.id;
  assert.ok((await call('DELETE','/api/admin/users/'+self,undefined,admin)).status >= 400);
});

test('团长仅能管理本团，账户、团队额度和最后一名团长受保护', async t => {
  const {call,admin,user} = await fixture(t);
  const manage = (method,path,body) => call(method,'/api/admin/'+path,body,admin);
  async function team(name,limit) {
    const result = await manage('POST','teams',{name,description:name+'说明',sharedQuotaLimit:limit,sharedQuotaEnabled:true});
    assert.equal(result.status,201);
    return result.data.id;
  }
  const first = await team('制作组',5), second = await team('其他组',0);
  const lead = await user('团长'), outsider = await user('外部成员');
  const path = '/api/team-admin/teams/'+first+'/members';
  const asLead = (method,url,body) => call(method,url,body,lead.token);
  const bind = (id,member) => manage('POST','teams/'+id+'/members',member);
  await bind(first,{userId:lead.id});
  await bind(first,{userId:lead.id,teamRole:'leader',quotaLimit:4});
  await bind(second,{userId:lead.id});
  await bind(second,{userId:outsider.id});
  const me = (await asLead('GET','/api/auth/me')).data;
  assert.equal(me.isTeamLeader,true);
  assert.equal(me.teams.length,2);
  assert.deepEqual(me.teams.find(t => t.id === first), {
    id:first,name:'制作组',description:'制作组说明',teamRole:'leader',sharedQuotaLimit:5,sharedQuotaUsed:0,sharedQuotaEnabled:1
  });
  const teams = (await asLead('GET','/api/team-admin/teams')).data;
  assert.deepEqual(teams.map(t => t.id),[first]);
  assert.deepEqual(teams[0].members,[lead.id]);
  assert.equal(teams[0].memberDetails[0].quotaLimit,4);
  assert.equal((await call('GET','/api/team-admin/teams',undefined,admin)).data.length,2);
  assert.equal((await call('GET','/api/team-admin/teams',undefined,outsider.token)).status,403);
  assert.equal((await asLead('GET','/api/admin/providers')).status,403);
  const adminId = (await call('GET','/api/auth/me',undefined,admin)).data.id;
  assert.equal((await asLead('POST',path,{userId:adminId})).status,403);
  await bind(first,{userId:adminId});
  assert.equal((await asLead('PATCH',path+'/'+adminId,{password:'replacement-123'})).status,403);
  assert.equal((await asLead('DELETE',path+'/'+adminId)).status,403);
  assert.equal((await asLead('PATCH',path+'/'+outsider.id,{disabled:true})).status,403);
  assert.equal((await asLead('PATCH','/api/team-admin/teams/'+second+'/members/'+outsider.id,{disabled:true})).status,403);
  assert.ok((await asLead('POST',path,{userId:outsider.id})).status < 300);
  assert.equal((await asLead('PATCH',path+'/'+outsider.id,{password:'replacement-123'})).status,403);
  assert.equal((await call('GET','/api/auth/me',undefined,outsider.token)).status,200);
  assert.ok((await asLead('DELETE',path+'/'+lead.id)).status >= 400);
  assert.ok((await asLead('PATCH',path+'/'+lead.id,{teamRole:'member'})).status >= 400);
  const newUser = {username:'新团员',password:'new-member-pass',personalQuotaLimit:6,note:'录音'};
  assert.equal((await asLead('POST',path,newUser)).status,400);
  assert.ok((await asLead('POST',path,{...newUser,personalQuotaLimit:5})).status < 300);
  const login = password => call('POST','/api/auth/login',{username:newUser.username,password});
  const logged = (await login(newUser.password)).data;
  const target = path+'/'+logged.user.id;
  assert.equal((await asLead('PATCH',target,{role:'admin'})).status,403);
  assert.equal((await asLead('PATCH',target,{personalQuotaLimit:6})).status,400);
  assert.equal((await asLead('PATCH',target,{teamRole:'leader',personalQuotaLimit:1,note:'剪辑',disabled:true,password:'changed-password'})).status,200);
  assert.equal((await call('GET','/api/auth/me',undefined,logged.token)).status,401);
  assert.equal((await login('changed-password')).status,401);
  assert.equal((await asLead('PATCH',target,{disabled:false})).status,200);
  const changed = (await login('changed-password')).data;
  assert.equal(changed.user.personalQuotaLimit,1);
  assert.equal(changed.user.note,'剪辑');
  assert.equal((await call('GET','/api/auth/me',undefined,changed.token)).data.isTeamLeader,true);
  assert.ok((await asLead('DELETE',target)).status < 300);
  assert.deepEqual((await call('GET','/api/auth/me',undefined,changed.token)).data.teams,[]);
  assert.ok((await asLead('POST',path,{userId:changed.user.id})).status < 300);
  const member = (await manage('GET','users')).data.find(row => row.id === changed.user.id);
  assert.deepEqual(member.teams,[{teamId:first,teamName:'制作组',teamRole:'member'}]);
  assert.ok((await manage('DELETE','teams/'+first)).status < 300);
  assert.deepEqual((await call('GET','/api/auth/me',undefined,changed.token)).data.teams,[]);
  assert.equal((await manage('PATCH','teams/'+second+'/members/'+lead.id,{teamRole:'leader'})).status,200);
  const nextPath = '/api/team-admin/teams/'+second+'/members';
  assert.equal((await asLead('POST',nextPath,{...newUser,username:'零额度成员',personalQuotaLimit:1})).status,400);
  assert.ok((await asLead('POST',nextPath,{...newUser,username:'零额度成员',personalQuotaLimit:0})).status < 300);
  await manage('PATCH','users/'+lead.id,{mustChangePassword:true});
  const forced = await call('POST','/api/auth/login',{username:'团长',password:'test-password-123'});
  assert.equal((await call('GET','/api/team-admin/teams',undefined,forced.data.token)).status,403);
});

test('自配渠道切换多模型与单模型，目录同步且密钥保持掩码', async t => {
  const {call,user} = await fixture(t);
  const {token} = await user('自配模型作者');
  const route = '/api/user/providers';
  const created = await call('POST',route,{name:'个人渠道',baseUrl:'https://example.org/v1',apiKey:'sk-personal-secret',models:['模型甲','模型乙']},token);
  assert.equal(created.status,201);
  const patch = body => call('PATCH',route+'/'+created.data.id,body,token);
  const models = async () => (await call('GET','/api/models/catalog',undefined,token)).data.user[0].models;
  assert.deepEqual(await models(),['模型甲','模型乙']);
  const single = await patch({model:'模型丙'});
  assert.equal(single.status,200);
  assert.doesNotMatch(JSON.stringify(single.data),/sk-personal-secret/);
  assert.deepEqual(await models(),['模型丙']);
  assert.equal((await patch({models:['模型丁','模型戊']})).status,200);
  assert.deepEqual(await models(),['模型丁','模型戊']);
});

test('渠道探测、批量上架与更新、部分失败、授权、下架和删除', async t => {
  const {createServer} = await import('node:http');
  const {once} = await import('node:events');
  const requests = [];
  const upstream = ['private-chat','private-flux'];
  let response = {data:upstream.map(id => ({id}))};
  let upstreamStatus = 200;
  const mock = createServer((req,res) => {
    requests.push([req.method,req.url,req.headers.authorization]);
    res.writeHead(upstreamStatus,{'Content-Type':'application/json'});
    res.end(JSON.stringify(response));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(() => new Promise(done => {mock.close(done);mock.closeAllConnections();}));
  const {call,admin,user} = await fixture(t);
  const a = await user('模型成员'), b = await user('其他成员');
  const manage = (method,path,body) => call(method,'/api/admin/'+path,body,admin);
  const key = 'sk-private-123456';
  const provider = await manage('POST','providers',{name:'私密中转渠道',baseUrl:'http://127.0.0.1:'+mock.address().port+'/v1/',apiKey:key});
  assert.equal(provider.status,201);
  const path = 'providers/'+provider.data.id+'/fetch-models';
  assert.equal((await call('POST','/api/admin/'+path,{},a.token)).status,403);
  const found = await manage('POST',path,{});
  assert.equal(found.status,200);
  assert.deepEqual(requests,[['GET','/v1/models','Bearer '+key]]);
  assert.deepEqual(found.data.models.map(m => m.upstreamModel).sort(),upstream);
  const items = found.data.models.map(m => {
    assert.equal(m.alreadyAdded,false);
    assert.doesNotMatch(m.suggestedAliasId+' '+m.suggestedDisplayName,/private|私密中转渠道|127\.0\.0\.1/i);
    return {aliasId:m.suggestedAliasId,displayName:m.suggestedDisplayName,category:m.suggestedCategory,
      providerId:provider.data.id,upstreamModel:m.upstreamModel,unitCost:1,visibleScope:'all',visibleIds:[]};
  });
  const aliasIds = items.map(i => i.aliasId);
  assert.equal(new Set(aliasIds).size,2);
  const batch = (method,body) => manage(method,'models/batch',body);
  const created = await batch('POST',{items:[...items,{...items[0],aliasId:'unsafe',displayName:'私密中转渠道'}]});
  assert.ok(created.status < 300);
  assert.equal(created.data.created,2);
  assert.equal(created.data.updated,0);
  assert.deepEqual(created.data.failed.map(row => row.aliasId),['unsafe']);
  assert.equal(created.data.models.length,2);
  response = {models:upstream};
  const again = await manage('POST',path,{});
  assert.equal(again.data.models.length,2);
  assert.ok(again.data.models.every(m => m.alreadyAdded));
  const updated = await batch('POST',{items:items.map(i => ({...i,unitCost:2})),upsert:true});
  assert.equal(updated.data.updated,2);
  assert.equal(updated.data.created,0);
  assert.equal((await batch('POST',{items:Array(101).fill(items[0]),upsert:true})).status,400);
  const patch = changes => batch('PATCH',{aliasIds,patch:changes});
  assert.ok((await patch({unitCost:3,visibleScope:'users',visibleIds:[a.id]})).status < 300);
  const catalog = async token => Object.values((await call('GET','/api/models/catalog',undefined,token)).data.managed).flat();
  const visible = await catalog(a.token);
  assert.equal(visible.length,2);
  assert.ok(visible.every(m => m.unitCost === 3));
  assert.doesNotMatch(JSON.stringify(visible),/private|私密中转渠道|127\.0\.0\.1/i);
  assert.deepEqual(await catalog(b.token),[]);
  assert.ok((await patch({enabled:false})).status < 300);
  assert.deepEqual(await catalog(a.token),[]);
  const callsBefore = requests.length;
  const denied = await call('POST','/api/ai/managed/invoke',{model:'managed::'+aliasIds[0],input:{}},a.token);
  assert.ok(denied.status >= 400);
  assert.equal(requests.length,callsBefore);
  assert.ok((await batch('DELETE',{aliasIds})).status < 300);
  assert.deepEqual((await manage('GET','models')).data,[]);
  const named = await manage('POST','models',{...items[0],aliasId:'studio-chat',category:'chat',upstreamModel:'gpt-4o',displayName:'GPT-4o 对话'});
  assert.equal(named.status,201);
  assert.equal((await catalog(a.token))[0].displayName,'GPT-4o 对话');
  upstreamStatus = 503;
  response = {error:'上游调试详情 私密中转渠道 '+key+' relay.internal'};
  const failure = await manage('POST',path,{});
  assert.ok(failure.status >= 400);
  assert.doesNotMatch(JSON.stringify([failure.data,[...failure.headers]]),/上游调试详情|私密中转渠道|sk-private|relay\.internal/);
  assert.match(JSON.stringify(failure.data),/[\u4e00-\u9fff]/);
});

test('渠道和虚拟模型保存扩展协议，公开目录只显示展示字段', async t => {
  const {call,admin,user}=await fixture(t);
  const {token}=await user('协议测试');
  const path='/api/admin/providers';
  const roleProtocols={chat:'gemini',image:'grsai',video:'kling',audio:'custom:voice'};
  const config={name:'内部渠道',baseUrl:'https://relay.example/v1',apiKey:'渠道密钥123456',protocol:'apimart',roleProtocols,note:'测试备注'};
  const saved=await call('POST',path,config,admin);
  assert.equal(saved.status,201);
  const edit=body=>call('PATCH',path+'/'+saved.data.id,body,admin);
  assert.equal((await edit({protocol:'seedance'})).status,200);
  for (const body of [{protocol:'bad/path'},{roleProtocols:{image:'bad/path'}},{roleProtocols:{other:'gemini'}},{note:'字'.repeat(501)}]) {
    assert.equal((await edit(body)).status,400);
  }
  const [row]=(await call('GET',path,undefined,admin)).data;
  assert.equal(row.protocol,'seedance');
  assert.deepEqual(row.roleProtocols,roleProtocols);
  assert.equal(row.note,'测试备注');
  const model={aliasId:'movie',displayName:'视频创作',upstreamModel:'private-model',providerId:saved.data.id,category:'video',protocol:'custom:private'};
  const result=await call('POST','/api/admin/models',model,admin);
  assert.equal(result.status,201);
  assert.equal(result.data.protocol,model.protocol);
  assert.equal((await call('PATCH','/api/admin/models/movie',{protocol:'不合法'},admin)).status,400);
  const catalog=await call('GET','/api/models/catalog',undefined,token);
  assert.deepEqual(catalog.data.managed.video,[{id:'managed::movie',displayName:'视频创作',category:'video',capabilities:{},unitCost:1}]);
});

test('管理员测试已存、草稿和部分覆盖配置，验证回退与错误脱敏', async t => {
  const {createServer}=await import('node:http');
  const {once}=await import('node:events');
  let status=200;
  const requests=[];
  const mock=createServer((req,res)=>{
    requests.push([req.method,req.url,req.headers.authorization]);
    res.writeHead(req.url==='/v1/models'?status:200);
    res.end(status===200?JSON.stringify({data:[{id:'甲'},{id:'乙'}]}):'sk-test-private relay.internal');
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>new Promise(done=>{mock.close(done);mock.closeAllConnections();}));
  const {call,admin,user}=await fixture(t);
  const {token}=await user('渠道测试');
  const path='/api/admin/providers';
  const draft={name:'测试渠道',baseUrl:'http://127.0.0.1:'+mock.address().port+'/v1',apiKey:'sk-test-private'};
  const {id}=(await call('POST',path,draft,admin)).data;
  for (const [suffix,body,key] of [['/'+id+'/test',{},draft.apiKey],['/test',draft,draft.apiKey],['/test',{id,apiKey:'new-test-key'},'new-test-key']]) {
    const result=await call('POST',path+suffix,body,admin);
    assert.equal(result.status,200);
    assert.equal(result.data.ok,true);
    assert.equal(result.data.modelCount,2);
    assert.ok(Number.isFinite(result.data.latencyMs));
    assert.deepEqual(requests.at(-1),['GET','/v1/models','Bearer '+key]);
    assert.equal((await call('POST',path+suffix,body,token)).status,403);
  }
  status=404;
  assert.equal((await call('POST',path+'/test',{id},admin)).data.ok,true);
  assert.equal(requests.at(-1)[1],'/v1');
  status=401;
  const failed=await call('POST',path+'/test',{id},admin);
  assert.equal(failed.status,200);
  assert.equal(failed.data.ok,false);
  assert.ok(failed.data.code);
  assert.doesNotMatch(JSON.stringify(failed.data),/sk-test|relay\.internal|127\.0\.0\.1/);
});

test('自配渠道拉取与测试校验用户、公网地址和上游模型清单', async t => {
  const https=(await import('node:https')).default;
  const http=(await import('node:http')).default;
  const {once}=await import('node:events');
  const entries=['z','a',{id:'z'}];
  let response={models:entries};
  const requests=[];
  const mock=http.createServer((req,res)=>{
    requests.push([req.url,req.headers['x-goog-api-key']]);
    res.end(JSON.stringify(response));
  });
  mock.listen(0,'127.0.0.1');
  await once(mock,'listening');
  t.after(()=>new Promise(done=>{mock.close(done);mock.closeAllConnections();}));
  // 仅替换通过公网地址校验后的 HTTPS 传输，测试无需访问外网。
  t.mock.method(https,'request',(url,options,callback)=>{
    assert.equal(url.hostname,'1.1.1.1');
    return http.request(new URL(url.pathname,'http://127.0.0.1:'+mock.address().port),options,callback);
  });
  const {call,admin,user}=await fixture(t);
  const a=await user('自配测试'), b=await user('其他测试账号');
  const path='/api/user/providers';
  const draft={name:'自配',protocol:'gemini',baseUrl:'https://1.1.1.1/v1',apiKey:'sk-personal-test',roleProtocols:{video:'seedance'}};
  const saved=await call('POST',path,draft,a.token);
  assert.equal(saved.status,201);
  assert.deepEqual(saved.data.roleProtocols,draft.roleProtocols);
  const {id}=saved.data;
  for (const suffix of ['/fetch-models','/test']) {
    for (const body of [draft,{id}]) {
      const result=await call('POST',path+suffix,body,a.token);
      assert.equal(result.status,200);
      if (suffix==='/test') assert.equal(result.data.ok,true);
      else assert.deepEqual(result.data.models,['a','z']);
      assert.deepEqual(requests.at(-1),['/v1/models',draft.apiKey]);
    }
    const count=requests.length;
    assert.equal((await call('POST',path+suffix,{id},b.token)).status,403);
    assert.equal((await call('POST',path+suffix,draft)).status,401);
    for (const baseUrl of ['https://127.0.0.1','http://1.1.1.1']) {
      const denied=await call('POST',path+suffix,{...draft,baseUrl},a.token);
      if (suffix==='/test') assert.equal(denied.data.ok,false);
      else assert.ok(denied.status>=400);
      assert.doesNotMatch(JSON.stringify(denied.data),/sk-personal|127\.0\.0\.1|1\.1\.1\.1/);
    }
    assert.equal(requests.length,count);
  }
  response={data:Array.from({length:510},(_,i)=>({id:'m'+i}))};
  assert.equal((await call('POST',path+'/fetch-models',{id},a.token)).data.models.length,500);
  await call('PATCH','/api/admin/users/'+a.id,{mustChangePassword:true},admin);
  const fresh=await call('POST','/api/auth/login',{username:'自配测试',password:'test-password-123'});
  for (const suffix of ['/fetch-models','/test']) assert.equal((await call('POST',path+suffix,{id},fresh.data.token)).status,403);
});

test('资产和 Blob 下载支持中文文件名、不可变缓存和安全附件', async t => {
  const {user,url}=await fixture(t);
  const a=await user('下载验证');
  const root=url+'/api/workspace/user:'+a.id;
  const headers={authorization:'Bearer '+a.token,'content-type':'image/svg+xml'};
  const body='<svg></svg>';
  const asset=await fetch(root+'/assets',{method:'POST',headers,body});
  assert.equal(asset.status,201);
  const {assetId}=await asset.json();
  assert.equal((await fetch(root+'/blobs/'+assetId,{method:'PUT',headers,body})).status,200);
  for (const path of ['/assets/','/blobs/']) {
    const source=root+path+assetId;
    const query=new URLSearchParams({download:'1',filename:'高清/片段\\终稿\r\n.svg'});
    const download=await fetch(source+'?'+query,{headers});
    assert.equal(await download.text(),body);
    assert.equal(download.headers.get('cache-control'),'private, max-age=31536000, immutable');
    const match=/^attachment; filename\*=UTF-8''(.+)$/.exec(download.headers.get('content-disposition'));
    assert.ok(match);
    const name=decodeURIComponent(match[1]);
    assert.match(name,/终稿/);
    assert.ok(name.endsWith('.svg'));
    assert.doesNotMatch(name,/[\\/\r\n]/);
    const preview=await fetch(source,{headers});
    assert.match(preview.headers.get('content-disposition'),/^attachment/);
    await preview.arrayBuffer();
  }
});
