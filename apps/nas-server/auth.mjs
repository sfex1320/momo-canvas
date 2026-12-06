import { randomBytes, randomUUID, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export function reject(status, message) {
  throw Object.assign(new Error(message), { status, publicMessage: message });
}
const string = (x, max = 100) => {
  if (typeof x !== 'string' || !x.trim() || x.length > max) reject(400, '请输入有效文字。');
  return x.trim();
};
const password = p => {
  if (typeof p !== 'string' || p.length < 8 || p.length > 256) reject(400, '密码长度须为 8 至 256 个字符。');
  return p;
};
const quota = q => {
  if (!Number.isFinite(q) || q < 0 || q > Number.MAX_SAFE_INTEGER) reject(400, '额度须为有效的非负数。');
  return q;
};
function hash(p) {
  const salt = randomBytes(16).toString('hex');
  return salt + '.' + scryptSync(password(p), salt, 64).toString('hex');
}
function matches(p, h) {
  const [salt, digest] = h.split('.');
  return typeof p === 'string' && p.length <= 256 && timingSafeEqual(scryptSync(p, salt, 64), Buffer.from(digest, 'hex'));
}
const digest = t => createHash('sha256').update(t).digest('hex');
const userFields = 'id,username,role,disabled,mustChangePassword,personalQuotaLimit,personalQuotaUsed,allowByok,allowManaged,note,createdAt';
function transaction(db, operation) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result=operation();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
export function initAuth(db, opts) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, username TEXT NOT NULL UNIQUE, passwordHash TEXT NOT NULL, role TEXT NOT NULL, disabled INTEGER NOT NULL DEFAULT 0, mustChangePassword INTEGER NOT NULL DEFAULT 0,personalQuotaLimit REAL NOT NULL DEFAULT 0,personalQuotaUsed REAL NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS teams(id TEXT PRIMARY KEY,name TEXT NOT NULL UNIQUE,sharedQuotaLimit REAL NOT NULL DEFAULT 0,sharedQuotaUsed REAL NOT NULL DEFAULT 0,sharedQuotaEnabled INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS members(teamId TEXT REFERENCES teams(id),userId TEXT REFERENCES users(id),PRIMARY KEY(teamId,userId));
    CREATE TABLE IF NOT EXISTS sessions(tokenHash TEXT PRIMARY KEY,userId TEXT REFERENCES users(id),expires INTEGER NOT NULL);
  `);
  transaction(db, () => {
    const additions = {
      users: { note: "TEXT NOT NULL DEFAULT ''", createdAt: 'INTEGER NOT NULL DEFAULT 0', allowByok: 'INTEGER NOT NULL DEFAULT 1', allowManaged: 'INTEGER NOT NULL DEFAULT 1' },
      teams: { description: "TEXT NOT NULL DEFAULT ''" },
      members: { teamRole: "TEXT NOT NULL DEFAULT 'member'", quotaLimit: 'REAL', manageAccount: 'INTEGER NOT NULL DEFAULT 1' },
    };
    for (const [table, columns] of Object.entries(additions)) {
      const present=new Set(db.prepare('PRAGMA table_info('+table+')').all().map(column=>column.name));
      for (const [name, definition] of Object.entries(columns)) {
        if (!present.has(name)) db.exec('ALTER TABLE '+table+' ADD COLUMN '+name+' '+definition);
      }
    }
  });
  if (!db.prepare("SELECT 1 FROM users WHERE role='admin'").get()) {
    const supplied = opts.adminPass ?? process.env.MOMO_ADMIN_PASS;
    const pass = supplied || randomBytes(18).toString('base64url');
    db.prepare("INSERT INTO users(id,username,passwordHash,role,mustChangePassword,createdAt) VALUES(?,?,?,'admin',?,?)").run(randomUUID(),string(opts.adminUser ?? process.env.MOMO_ADMIN_USER ?? 'admin'),hash(pass),Number(!supplied),Date.now());
    if (!supplied) console.log('管理员一次性初始密码：', pass);
  }
}
export function session(req, db) {
  const token = req.headers.authorization?.match(/^Bearer ([\w-]+)$/i)?.[1] ?? req.headers.cookie?.match(/(?:^|;\s*)momo=([\w-]+)/)?.[1];
  if (!token) return {};
  const tokenHash = digest(token);
  const user = db.prepare('SELECT u.* FROM users u JOIN sessions s ON s.userId=u.id WHERE s.tokenHash=? AND s.expires>? AND u.disabled=0').get(tokenHash,Date.now());
  return { user, tokenHash };
}
function safeUser(db,id) {
  return db.prepare('SELECT '+userFields+' FROM users WHERE id=?').get(id);
}
function revokeAccess(db,userId) {
  db.prepare('DELETE FROM sessions WHERE userId=?').run(userId);
  db.prepare('DELETE FROM transfer_grants WHERE userId=?').run(userId);
}
export async function authRoute(c) {
  const {req,res,db,user,parts:p,json,body,options}=c;
  const path = p.join('/');
  const method=req.method;
  const cookie=(v,age)=>res.setHeader('Set-Cookie',`momo=${v}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${options.secureCookies ? '; Secure':''}`);
  if (path==='api/auth/login' && method==='POST') {
    const b=await body();
    const username=string(b.username);
    const attempts=c.loginFailures, now=Date.now();
    for (const [k,v] of attempts) if (v.until<=now) attempts.delete(k);
    const key=req.socket.remoteAddress+'|'+username;
    if ((attempts.get(key)?.count??0)>=10) reject(429,'登录尝试过多，请稍后再试。');
    const record=db.prepare('SELECT * FROM users WHERE username=?').get(username);
    if (!record || !matches(b.password,record.passwordHash) || record.disabled) {
      if (attempts.size>=1000) attempts.delete(attempts.keys().next().value);
      const entry=attempts.get(key)??{count:0,until:now+300000};
      entry.count++; attempts.set(key,entry);
      reject(401,'账号或密码无效，或账号已停用。');
    }
    attempts.delete(key);
    const token=randomBytes(32).toString('base64url');
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now());
    db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),record.id,Date.now()+86400000);
    cookie(token,86400);
    json(200,{token,user:safeUser(db,record.id)});
    return true;
  }
  if (!user) return false;
  if (path==='api/auth/me' && method==='GET') {
    const teams=db.prepare('SELECT t.*,m.teamRole FROM teams t JOIN members m ON m.teamId=t.id WHERE m.userId=?').all(user.id);
    json(200,{...safeUser(db,user.id),teams,isTeamLeader:teams.some(t=>t.teamRole==='leader')});
    return true;
  }
  if (path==='api/auth/logout' && method==='POST') {
    db.prepare('DELETE FROM sessions WHERE tokenHash=?').run(c.tokenHash);
    cookie('',0); json(200,{ok:true}); return true;
  }
  if(path==='api/auth/change-password' && method==='POST') {
    const b=await body();
    if(!matches(b.oldPassword,user.passwordHash)) reject(403,'原密码有误。');
    transaction(db,()=>{
      db.prepare('UPDATE users SET passwordHash=?,mustChangePassword=0 WHERE id=?').run(hash(b.newPassword),user.id);
      revokeAccess(db,user.id);
    });
    cookie('',0); json(200,{ok:true}); return true;
  }
  if(path==='api/admin/self/credentials' && method==='POST') {
    if(user.role!=='admin') reject(403,'此操作需要管理员权限。');
    const b=await body();
    if(!matches(b.currentPassword,user.passwordHash)) reject(403,'当前密码有误。');
    const nextUsername=b.username===undefined || !String(b.username).trim() ? user.username : string(b.username);
    const nextPass=b.newPassword===undefined || !String(b.newPassword) ? null : hash(b.newPassword);
    if(nextUsername===user.username && !nextPass) reject(400,'请填写新的管理员账号或新密码。');
    const token=randomBytes(32).toString('base64url');
    transaction(db,()=>{
      db.prepare('UPDATE users SET username=?,passwordHash=COALESCE(?,passwordHash),mustChangePassword=0 WHERE id=?')
        .run(nextUsername,nextPass,user.id);
      revokeAccess(db,user.id);
      db.prepare('INSERT INTO sessions VALUES(?,?,?)').run(digest(token),user.id,Date.now()+86400000);
    });
    cookie(token,86400);
    json(200,{ok:true,user:safeUser(db,user.id)});
    return true;
  }
  return false;
}
function flag(v) {
  if (typeof v !== 'boolean') reject(400,'开关值须为布尔值。');
  return Number(v);
}
function description(value) {
  if (typeof value !== 'string' || value.length>4000) reject(400,'说明文字须在 4000 字以内。');
  return value.trim();
}
function team(db,id) {
  const t=db.prepare('SELECT * FROM teams WHERE id=?').get(id);
  if (!t) reject(404,'团队不存在。');
  return t;
}
function account(db,id) {
  const u=safeUser(db,string(id));
  if (!u) reject(404,'用户不存在。');
  return u;
}
function details(db,t) {
  const memberDetails=db.prepare(`SELECT m.userId,u.username,m.teamRole,u.disabled,u.personalQuotaLimit,
    u.personalQuotaUsed,m.quotaLimit FROM members m JOIN users u ON m.userId=u.id WHERE teamId=?`).all(t.id);
  return {...t,memberDetails,members:memberDetails.map(m=>m.userId)};
}
function membership(db,teamId,userId) {
  return db.prepare('SELECT * FROM members WHERE teamId=? AND userId=?').get(teamId,userId);
}
function bind(db,t,u,b,manageAccount) {
  const old=membership(db,t.id,u.id);
  const role=b.teamRole===undefined?(old?.teamRole??'member'):b.teamRole;
  if (!['leader','member'].includes(role)) reject(400,'团队角色无效。');
  const limit=b.quotaLimit===undefined?(old?.quotaLimit??null):b.quotaLimit===null?null:quota(b.quotaLimit);
  db.prepare(`INSERT INTO members(teamId,userId,teamRole,quotaLimit,manageAccount) VALUES(?,?,?,?,?)
    ON CONFLICT(teamId,userId) DO UPDATE SET teamRole=excluded.teamRole,quotaLimit=excluded.quotaLimit,
    manageAccount=MAX(members.manageAccount,excluded.manageAccount)`).run(t.id,u.id,role,limit,Number(manageAccount));
}
function saveAccount(db,id,old,b) {
  const username=string(b.username??old?.username), role=b.role??old?.role??'user';
  if(!['admin','user'].includes(role)) reject(400,'角色无效。');
  const disabled=b.disabled===undefined?(old?.disabled??0):flag(b.disabled);
  const limit=quota(b.personalQuotaLimit===undefined?(old?.personalQuotaLimit??0):b.personalQuotaLimit);
  const mustChange=b.mustChangePassword===undefined?(old?.mustChangePassword??0):flag(b.mustChangePassword);
  const note=b.note===undefined?(old?.note??''):description(b.note);
  const allowByok=b.allowByok===undefined?(old?.allowByok??1):flag(b.allowByok);
  const allowManaged=b.allowManaged===undefined?(old?.allowManaged??1):flag(b.allowManaged);
  if(!old) {
    db.prepare(`INSERT INTO users(id,username,role,passwordHash,disabled,personalQuotaLimit,allowByok,allowManaged,note,mustChangePassword,createdAt)
      VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(id,username,role,hash(b.password),disabled,limit,allowByok,allowManaged,note,mustChange,Date.now());
  } else {
    const reset=b.resetUsage===true || b.personalQuotaUsed===0;
    const newHash=b.password===undefined?null:hash(b.password);
    db.prepare(`UPDATE users SET username=?,role=?,disabled=?,personalQuotaLimit=?,personalQuotaUsed=CASE WHEN ? THEN 0 ELSE personalQuotaUsed END,
      allowByok=?,allowManaged=?,passwordHash=COALESCE(?,passwordHash),note=?,mustChangePassword=? WHERE id=?`).run(username,role,disabled,limit,Number(reset),allowByok,allowManaged,newHash,note,mustChange,id);
    if(disabled || newHash || old.role!==role || mustChange!==old.mustChangePassword) revokeAccess(db,id);
  }
  return safeUser(db,id);
}
function deleteAccount(db,id) {
  for(const table of ['sessions','members','transfer_grants','ai_media']) {
    db.prepare('DELETE FROM '+table+' WHERE userId=?').run(id);
  }
  db.prepare('DELETE FROM providers WHERE owner=?').run(id);
  db.prepare('DELETE FROM users WHERE id=?').run(id);
}
export async function adminAccounts(c) {
  const {db,parts:p,json,req,body,user}=c;
  if(p[1]!=='admin' || !['users','teams'].includes(p[2])) return false;
  if(user?.role!=='admin') reject(403,'此操作需要管理员权限。');
  const users=p[2]==='users', method=req.method, create=method==='POST';
  if(p.length===3 && method==='GET') {
    const groups=db.prepare('SELECT m.teamId,t.name AS teamName,m.teamRole FROM members m JOIN teams t ON m.teamId=t.id WHERE userId=?');
    json(200,users?db.prepare('SELECT '+userFields+' FROM users').all().map(u=>({...u,teams:groups.all(u.id)})):
      db.prepare('SELECT * FROM teams').all().map(t=>details(db,t)));
    return true;
  }
  if(!users && p[4]==='members' && ((p.length===5 && ['POST','DELETE'].includes(method)) || (p.length===6 && ['PATCH','DELETE'].includes(method)))) {
    const b=method==='DELETE' && p.length===6?{}:await body();
    transaction(db,()=>{
      const t=team(db,p[3]),u=account(db,p[5]??b.userId);
      if(method==='PATCH' && !membership(db,t.id,u.id)) reject(404,'该用户不在本团队。');
      if(method==='DELETE') db.prepare('DELETE FROM members WHERE teamId=? AND userId=?').run(t.id,u.id);
      else bind(db,t,u,b,true);
    });
    json(200,{ok:true}); return true;
  }
  if(p.length===4 && method==='DELETE') {
    transaction(db,()=>{
      if(users) {
        if(p[3]===user.id) reject(400,'不可删除当前管理员账号。');
        deleteAccount(db,account(db,p[3]).id);
      } else {
        const t=team(db,p[3]);
        db.prepare('DELETE FROM transfer_grants WHERE space=?').run('team:'+t.id);
        db.prepare('DELETE FROM members WHERE teamId=?').run(t.id);
        db.prepare('DELETE FROM teams WHERE id=?').run(t.id);
      }
    });
    json(200,{ok:true}); return true;
  }
  if (!(p.length===3 && create || [3,4].includes(p.length) && method==='PATCH')) return false;
  const b=await body(), id=create?randomUUID():string(p[3]??b.id);
  const result=transaction(db,()=>{
    if(users) {
      if(id===user.id && (b.disabled===true || b.role!==undefined && b.role!=='admin')) reject(400,'当前管理员须保留管理权限。');
      const u=saveAccount(db,id,create?null:account(db,id),b);
      if(create && b.teamId!=null) bind(db,team(db,string(b.teamId)),u,b,true);
      return u;
    }
    const old=create?{}:team(db,id);
    const name=string(b.name??old.name), limit=quota(b.sharedQuotaLimit===undefined?(old.sharedQuotaLimit??0):b.sharedQuotaLimit);
    const enabled=b.sharedQuotaEnabled===undefined?(old.sharedQuotaEnabled??0):flag(b.sharedQuotaEnabled);
    const desc=b.description===undefined?(old.description??''):description(b.description);
    if(create) db.prepare('INSERT INTO teams(id,name,sharedQuotaLimit,sharedQuotaEnabled,description) VALUES(?,?,?,?,?)').run(id,name,limit,enabled,desc);
    else db.prepare('UPDATE teams SET name=?,sharedQuotaLimit=?,sharedQuotaEnabled=?,description=? WHERE id=?').run(name,limit,enabled,desc,id);
    return team(db,id);
  });
  json(create?201:200,result); return true;
}
function allowFields(b,names) {
  if(Object.keys(b).some(k=>!names.includes(k))) reject(403,'无权设置该字段。');
}
function checkLimit(t,value,old) {
  if(value===undefined) return;
  const limit=quota(value);
  if(limit>t.sharedQuotaLimit && !(t.sharedQuotaLimit===0 && limit===old)) reject(400,'个人额度不能超过本团队的共享额度上限。');
}
function keepLeader(db,t,u,old,b,remove) {
  if(old?.teamRole!=='leader' || u.disabled || !(remove || b.teamRole==='member' || b.disabled===true)) return;
  const other=db.prepare(`SELECT 1 FROM members m JOIN users u ON u.id=m.userId
    WHERE m.teamId=? AND m.userId<>? AND m.teamRole='leader' AND u.disabled=0`).get(t.id,u.id);
  if(!other) reject(400,'请先任命另一位启用中的团长。');
}
export async function teamAdminRoute(c) {
  const {db,parts:p,json,body,req,user}=c;
  if(p[1]!=='team-admin') return false;
  if(!user || user.mustChangePassword) reject(403,'请先登录并完成密码修改。');
  const admin=user.role==='admin',method=req.method;
  if(p[2]!=='teams') return false;
  if(p.length===3 && method==='GET') {
    const teams=admin?db.prepare('SELECT * FROM teams').all():db.prepare(`SELECT t.* FROM teams t JOIN members m
      ON m.teamId=t.id WHERE m.userId=? AND m.teamRole='leader'`).all(user.id);
    if(!admin && !teams.length) reject(403,'此操作需要团长权限。');
    json(200,teams.map(t=>details(db,t))); return true;
  }
  const adding=method==='POST',remove=method==='DELETE';
  if(p[4]!=='members' || !(adding && p.length===5 || (remove || method==='PATCH') && p.length===6)) return false;
  const b=remove?{}:await body();
  const result=transaction(db,()=>{
    if(!admin && membership(db,p[3],user.id)?.teamRole!=='leader') reject(403,'您没有该团队的管理权限。');
    const t=team(db,p[3]);
    if(adding && b.userId===undefined) {
      allowFields(b,['username','password','personalQuotaLimit','teamRole','note']);
      if(!admin) checkLimit(t,b.personalQuotaLimit);
      const u=saveAccount(db,randomUUID(),null,b);
      bind(db,t,u,b,true); return u;
    }
    const u=account(db,adding?b.userId:p[5]),old=membership(db,t.id,u.id);
    if(u.role==='admin' || (!adding && !old)) reject(403,'无权管理该成员。');
    if(adding) allowFields(b,['userId','teamRole']);
    else allowFields(b,['teamRole','disabled','personalQuotaLimit','password','note']);
    keepLeader(db,t,u,old,b,remove);
    if(remove) {
      db.prepare('DELETE FROM members WHERE teamId=? AND userId=?').run(t.id,u.id);
    } else {
      const updateAccount=!adding && Object.keys(b).some(k=>k!=='teamRole');
      if(updateAccount) {
        // 密码、额度和停用状态属于全局账号。团长主动拉入已有账号不能自行取得其凭据控制权。
        if(!admin && (!old.manageAccount || db.prepare(`SELECT 1 FROM members WHERE userId=? AND teamId<>?
          AND (manageAccount=1 OR teamRole='leader')`).get(u.id,t.id))) reject(403,'此账号的全局资料需由总管理员管理。');
        if(!admin) checkLimit(t,b.personalQuotaLimit,u.personalQuotaLimit);
        saveAccount(db,u.id,u,b);
      }
      bind(db,t,u,b,admin);
    }
    return {ok:true};
  });
  json(adding && b.userId===undefined?201:200,result); return true;
}

