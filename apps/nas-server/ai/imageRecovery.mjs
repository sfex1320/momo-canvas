import { GatewayError, denied, invalid } from "./errors.mjs"

const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const RESULT_TTL = 60 * 60_000
const RECEIPT_TTL = 7 * 24 * 60 * 60_000

export function initImageRecovery(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS image_recovery (
      id TEXT PRIMARY KEY, userId TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      space TEXT NOT NULL, state TEXT NOT NULL, result TEXT,
      createdAt INTEGER NOT NULL, finishedAt INTEGER
    );
    CREATE INDEX IF NOT EXISTS image_recovery_owner ON image_recovery(userId, createdAt);
    UPDATE image_recovery SET state='unknown',finishedAt=createdAt WHERE state='running';
  `)
}

function assertSpace(ctx, space) {
  if (space === "user:" + ctx.user.id) return
  if (typeof space === "string" && space.startsWith("team:") && ctx.db
    .prepare("SELECT 1 FROM members WHERE teamId=? AND userId=?").get(space.slice(5), ctx.user.id)) return
  denied()
}

export function beginImageRecovery(ctx, category, streaming) {
  const id = ctx.req.headers["x-momo-recovery-id"]
  if (id === undefined) return
  if (typeof id !== "string" || !idPattern.test(id) || category !== "image" || streaming) invalid()
  const space = ctx.req.headers["x-momo-recovery-space"]
  assertSpace(ctx, space)
  const now = Date.now()
  ctx.db.prepare("DELETE FROM image_recovery WHERE state<>'running' AND createdAt<?").run(now - RECEIPT_TTL)
  ctx.db.prepare("UPDATE image_recovery SET result=NULL,state='expired' WHERE state='ready' AND finishedAt<?").run(now - RESULT_TTL)
  if (ctx.db.prepare("SELECT 1 FROM image_recovery WHERE id=?").get(id)) return false
  const running = ctx.db.prepare("SELECT COUNT(*) AS total FROM image_recovery WHERE userId=? AND state='running'").get(ctx.user.id)
  if (running.total >= 4) throw new GatewayError("MODEL_UNAVAILABLE", 503)
  ctx.db.prepare("INSERT INTO image_recovery VALUES(?,?,?,'running',NULL,?,NULL)").run(id, ctx.user.id, space, now)
  return id
}

export function finishImageRecovery(ctx, id, state, result) {
  if (!id) return
  const body = result && JSON.stringify(result)
  const kept = state === "ready" && Array.isArray(result?.data) && body && Buffer.byteLength(body) <= 16 * 1024 * 1024
  const next = state === "ready" && !kept ? "unknown" : state
  ctx.db.prepare("UPDATE image_recovery SET state=?,result=?,finishedAt=? WHERE id=? AND state='running'")
    .run(next, kept ? ctx.seal(body) : null, Date.now(), id)
  ctx.db.prepare(`UPDATE image_recovery SET result=NULL,state='expired' WHERE userId=? AND state='ready'
    AND id NOT IN (SELECT id FROM image_recovery WHERE userId=? AND state='ready' ORDER BY finishedAt DESC,id LIMIT 8)`)
    .run(ctx.user.id, ctx.user.id)
}

export function readImageRecovery(ctx, id) {
  if (!idPattern.test(id ?? "")) invalid()
  const row = ctx.db.prepare("SELECT space,state,result,finishedAt FROM image_recovery WHERE id=? AND userId=?").get(id, ctx.user.id)
  if (!row || row.space !== ctx.req.headers["x-momo-recovery-space"]) return ctx.json(404, { state: "unknown" })
  assertSpace(ctx, row.space)
  if (row.state !== "ready") return ctx.json(200, { state: row.state })
  if (!row.result || row.finishedAt < Date.now() - RESULT_TTL) return ctx.json(200, { state: "expired" })
  ctx.json(200, { state: "ready", result: JSON.parse(ctx.open(row.result)) })
}
