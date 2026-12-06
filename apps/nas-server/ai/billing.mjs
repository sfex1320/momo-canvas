import {randomUUID} from 'node:crypto'
import {GatewayError, denied, invalid} from './errors.mjs'

export function reserve(ctx, m, b) {
  const {db,user}=ctx
  let teamId=b.teamId??null
  if (b.spaceId??b.workspace) {
    const space=b.spaceId??b.workspace
    if (space.startsWith('team:')) {
      if (teamId && teamId!==space.slice(5)) denied()
      teamId=space.slice(5)
    } else if (space!=='user:'+user.id) denied()
  }
  const shared=b.useTeamQuota===true || b.quotaPool==='team'
  const pool=shared?'team':'personal'
  db.exec('BEGIN IMMEDIATE')
  try {
    const team=teamId && db.prepare('SELECT t.* FROM teams t JOIN members m ON m.teamId=t.id WHERE t.id=? AND m.userId=?').get(teamId,user.id)
    if ((teamId && !team) || (shared && !team?.sharedQuotaEnabled)) denied()
    const account=db.prepare('SELECT personalQuotaUsed,personalQuotaLimit FROM users WHERE id=?').get(user.id)
    const reserved=shared ?
      db.prepare("SELECT COALESCE(SUM(units),0) n FROM usage_ledger WHERE teamId=? AND pool='team' AND status IN ('pending','unknown')").get(teamId).n :
      db.prepare("SELECT COALESCE(SUM(units),0) n FROM usage_ledger WHERE userId=? AND pool='personal' AND status IN ('pending','unknown')").get(user.id).n
    const used=shared?team.sharedQuotaUsed:account.personalQuotaUsed
    const limit=shared?team.sharedQuotaLimit:account.personalQuotaLimit
    if (limit!==null && used+reserved+m.unitCost>limit+1e-9) throw new GatewayError('QUOTA_EXCEEDED',402)
    const id=randomUUID()
    db.prepare('INSERT INTO usage_ledger VALUES(?,?,?,?,?,?,?,?)').run(id,user.id,teamId,m.aliasId,pool,m.unitCost,'pending',Date.now())
    db.exec('COMMIT')
    return id
  } catch (e) {db.exec('ROLLBACK');throw e}
}
export function settle(db,id,status) {
  if (!id) return
  db.exec('BEGIN IMMEDIATE')
  try {
    const r=db.prepare("SELECT * FROM usage_ledger WHERE id=? AND status='pending'").get(id)
    if (r && status==='success') {
      if (r.pool==='team') db.prepare('UPDATE teams SET sharedQuotaUsed=ROUND(sharedQuotaUsed+?,9) WHERE id=?').run(r.units,r.teamId)
      else db.prepare('UPDATE users SET personalQuotaUsed=ROUND(personalQuotaUsed+?,9) WHERE id=?').run(r.units,r.userId)
    }
    if (r) db.prepare('UPDATE usage_ledger SET status=? WHERE id=?').run(status,id)
    db.exec('COMMIT')
  } catch(e) {db.exec('ROLLBACK');throw e}
}
export function usage(ctx) {
  const {db}=ctx
  const params=new URL(ctx.req.url,'http://localhost').searchParams
  const conditions=[], values=[]
  for (const column of ['userId','teamId','aliasId']) {
    if (params.has(column)) { conditions.push(column+'=?'); values.push(params.get(column)) }
  }
  const where=conditions.length?' WHERE '+conditions.join(' AND '):''
  const ledger=db.prepare('SELECT * FROM usage_ledger'+where+' ORDER BY createdAt DESC LIMIT 500').all(...values)
  const totals=db.prepare("SELECT userId,teamId,aliasId,pool,COUNT(*) calls,SUM(CASE WHEN status='success' THEN units ELSE 0 END) units FROM usage_ledger"+where+" GROUP BY userId,teamId,aliasId,pool").all(...values)
  const audit=db.prepare('SELECT * FROM audit_errors ORDER BY createdAt DESC LIMIT 200').all().map(row=>({...row,detail:ctx.open(row.detail)}))
  return ctx.json(200,{ledger,totals,audit})
}
