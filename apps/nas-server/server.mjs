import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, chmodSync } from 'node:fs';
import { open, realpath } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';
import { resolve, join, relative, isAbsolute, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { initAuth, authRoute, adminAccounts, teamAdminRoute, session, reject } from './auth.mjs';
import { handleAssistantSources } from './assistant-sources.mjs';
import { initAI, handleAI } from './ai/index.mjs';
import { initStorage, handleStorage } from './storage/index.mjs';

function encryptionKey(dir, configured) {
  if (configured) {
    const key=Buffer.from(configured,/^[0-9a-f]{64}$/i.test(configured)?'hex':'base64');
    if(key.length!==32) throw new Error('主密钥必须是 32 字节的十六进制或 Base64 编码。');
    return key;
  }
  const file=join(dir,'.master.key');
  try { writeFileSync(file,randomBytes(32),{flag:'wx',mode:0o600}); }
  catch(e) { if(e.code!=='EEXIST') throw e; }
  chmodSync(file,0o600);
  const key=readFileSync(file);
  if(key.length!==32) throw new Error('主密钥文件损坏。');
  return key;
}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.json':'application/json','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon','.webp':'image/webp','.mp4':'video/mp4','.woff2':'font/woff2','.wasm':'application/wasm'};
async function staticFile(req,res,p,dir) {
  if(!dir || !['GET','HEAD'].includes(req.method)) reject(404,'资源不存在。');
  const root=await realpath(dir);
  async function get(parts) {
    const path=await realpath(join(root,...parts));
    const rel=relative(root,path);
    if(rel.startsWith('..') || isAbsolute(rel)) reject(404,'资源不存在。');
    return open(path,'r');
  }
  let file, name=p.at(-1)??'';
  try { if(p.length) file=await get(p); }
  catch(e) { if(e.code!=='ENOENT') throw e; }
  if(!file) {
    if(extname(name)) reject(404,'资源不存在。');
    name='index.html'; file=await get([name]);
  }
  try {
    const s=await file.stat();
    if(!s.isFile()) reject(404,'资源不存在。');
    if(name==='index.html') res.setHeader('Cache-Control','no-cache');
    else if(p[0]==='assets') res.setHeader('Cache-Control','public, max-age=31536000, immutable');
    res.writeHead(200,{'Content-Length':s.size,'Content-Type':mime[extname(name)]??'application/octet-stream'});
    if(req.method==='HEAD' || !s.size) res.end();
    else await pipeline(file.createReadStream(),res);
  } finally { await file.close(); }
}
export function createApp(config={}) {
  const options={dataDir:process.env.MOMO_DATA_DIR??'/data',staticDir:process.env.MOMO_STATIC_DIR,secureCookies:process.env.MOMO_SECURE_COOKIES!=='0',...config};
  const dir=join(options.dataDir,'db');
  mkdirSync(dir,{recursive:true});
  const masterKey=encryptionKey(dir,options.masterKey??process.env.MOMO_MASTER_KEY);
  const seal=value=>{
    const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',masterKey,iv);
    const bytes=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);
    return [iv,cipher.getAuthTag(),bytes].map(b=>b.toString('base64')).join('.');
  };
  const unseal=value=>{
    const [iv,tag,data]=value.split('.').map(v=>Buffer.from(v,'base64'));
    const d=createDecipheriv('aes-256-gcm',masterKey,iv);
    d.setAuthTag(tag);
    return Buffer.concat([d.update(data),d.final()]).toString('utf8');
  };
  const db=new DatabaseSync(join(dir,'momo.sqlite'));
  db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
  initAuth(db,options); initAI(db); initStorage(db);
  const loginFailures=new Map();
  const server=createServer(async(req,res)=>{
    const json=(status,obj)=>{
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      res.end(JSON.stringify(obj));
    };
    try {
      res.setHeader('X-Content-Type-Options','nosniff');
      const raw=req.url.split('?')[0];
      if(!raw.startsWith('/') || raw.includes('//')) reject(400,'路径无效。');
      let parts;
      try {parts=raw.slice(1).split('/').filter(Boolean).map(decodeURIComponent);}
      catch {reject(400,'路径编码无效。');}
      if(parts.some(p=>p==='.' || p==='..' || /[\/\\:\x00-\x1f]/.test(p.replace(/^(user|team):/,'$1')))) reject(400,'路径无效。');
      if(parts[0]!=='api') return await staticFile(req,res,parts,options.staticDir);
      if(parts.join('/')==='api/health' && req.method==='GET') return json(200,{ok:true});
      // 浏览器跨源写入在解析正文之前拒绝；本机桥接可使用 Bearer 或限域签名。
      if(!['HEAD','GET'].includes(req.method) && req.headers.origin && new URL(req.headers.origin).host!==req.headers.host) reject(403,'请求来源不受信任。');
      const credentials=session(req,db);
      const assertSession=()=>{
        const fresh=session(req,db).user;
        if(!fresh || fresh.id!==credentials.user?.id || fresh.role!==credentials.user.role || fresh.mustChangePassword!==credentials.user.mustChangePassword) reject(401,'会话已失效，请重新登录。');
        return fresh;
      };
      const body=async()=>{
        const chunks=[]; let size=0;
        for await(const chunk of req.iterator({destroyOnReturn:false})) {
          size+=chunk.length;
          if(size>2*1024*1024) reject(413,'请求数据过大。');
          chunks.push(chunk);
        }
        if(credentials.user) assertSession();
        try {
          const value=JSON.parse(Buffer.concat(chunks).toString());
          if(!value || typeof value!=='object' || Array.isArray(value)) throw new Error();
          return value;
        } catch {reject(400,'请输入有效的 JSON 对象。');}
      };
      const c={req,res,parts,db,json,body,masterKey,seal,open:unseal,options,loginFailures,assertSession,...credentials};
      if(await authRoute(c)) return;
      const isSignedBridgeDownload = parts[1] === 'mirrors' && parts[2] === 'dl-bridge' && parts.length === 4 && ['GET', 'HEAD'].includes(req.method);
      if(parts[1]!=='transfer' && !isSignedBridgeDownload){
        if(!c.user || c.user.mustChangePassword) return json(c.user?403:401,{code:'ACCOUNT_DISABLED',message:c.user?'请先修改初始密码。':'您的账号暂无权限或登录已过期，请重新登录。'});
        if(parts[1]==='admin' && c.user.role!=='admin') reject(403,'此操作需要管理员权限。');
      }
      if(await adminAccounts(c) || await teamAdminRoute(c) || await handleAssistantSources(c) || await handleAI(c) || await handleStorage(c)) return;
      reject(404,'接口不存在。');
    } catch(e) {
      if(res.headersSent) {res.destroy(); return;}
      const conflict=e.errcode===2067 || e.errcode===1555;
      const status=conflict?409:(Number.isInteger(e.status)&&e.status>=400&&e.status<=599?e.status:500);
      json(status,{message:e.publicMessage??(conflict?'记录已存在。':'请求未能完成。')});
    }
  });
  // 给大文件上传保留与 DSM 反向代理相同的一小时接收窗口。
  server.requestTimeout=3600000;
  server.on('close',()=>db.close());
  return {server,db,options};
}
if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href) {
  const {server}=createApp();
  server.listen(Number(process.env.PORT??5096),'0.0.0.0');
  process.once('SIGTERM',()=>server.close());
}



