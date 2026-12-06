import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { createApp } from '../server.mjs';

export async function fixture(t, options={}) {
  const dataDir=await mkdtemp(join(process.env.TMPDIR || process.env.TEMP || '/tmp','momo-nas-'));

  const password='test-password-123';
  const {db,server}=createApp({dataDir,adminUser:'admin',adminPass:password,secureCookies:false,...options});
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  t.after(async()=>{ await new Promise((resolve,reject)=>{
    server.close(err=>err?reject(err):resolve());
    server.closeAllConnections();
  }); await rm(dataDir,{recursive:true,force:true}); });
  const url='http://127.0.0.1:'+server.address().port;
  async function call(method,path,body,token) {
    const headers={};
    if(token) headers.authorization='Bearer '+token;
    if(body!==undefined) headers['content-type']='application/json';
    const res=await fetch(url+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const raw=await res.text();
    return {status:res.status,headers:res.headers,data:raw && res.headers.get('content-type')?.includes('json')?JSON.parse(raw):raw};
  }
  const login=await call('POST','/api/auth/login',{username:'admin',password});
  assert.equal(login.status,200);
  const admin=login.data.token;
  async function user(name,quota=10) {
    const created=await call('POST','/api/admin/users',{username:name,password,personalQuotaLimit:quota},admin);
    assert.equal(created.status,201);
    const session=await call('POST','/api/auth/login',{username:name,password});
    assert.equal(session.status,200);
    return {id:created.data.id,token:session.data.token};
  }
  return {url,db,dataDir,admin,call,user};
}

