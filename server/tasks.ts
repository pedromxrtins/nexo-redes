import { DAY, dateKey, type CopyFile, type Pending } from '../shared/model.ts'
import { Store } from './store.ts'
import { userById } from './auth.ts'

export function refreshTasks(
  db: Store,
  assetId: number,
  actorId: number | null,
  ticketId: number | null = null,
  at = Date.now(),
) {
  const row = db.one<{
    kind: string
    companyId: number
    hasVault: number
    hasBackup: number
    name: string
  }>(
    `SELECT a.name,a.kind,u.companyId,a.vaultSeal IS NOT NULL AS hasVault,
 EXISTS(SELECT 1 FROM files f WHERE f.assetId=a.id AND f.kind='backup' AND f.deletedAt IS NULL AND f.createdAt>=a.configAt AND f.os=a.os AND f.stage<>'Antes' AND f.expiresAt>?) AS hasBackup
 FROM assets a JOIN units u ON u.id=a.unitId WHERE a.id=?`,
    at,
    assetId,
  )
  if (!row) return
  for (const reason of ['vault', 'backup'] as const) {
    const needs = row.kind === 'Roteador' && !(reason === 'vault' ? row.hasVault : row.hasBackup)
    const current = db.one<Pending>(
      'SELECT * FROM tasks WHERE assetId=? AND reason=? AND doneAt IS NULL',
      assetId,
      reason,
    )
    if (!needs && current) {
      db.run('UPDATE tasks SET doneAt=? WHERE id=?', at, current.id)
      db.log(actorId, 'Concluiu pendência · ' + current.title, row.companyId, assetId, ticketId, at)
    } else if (needs && !current) {
      const user = actorId && userById(db, actorId)
      const assignee =
        user && user.active && user.role !== 'client' && user.companies.includes(row.companyId)
          ? user.id
          : db.one<{ id: number }>(
              "SELECT id FROM users WHERE role='admin' AND active=1 ORDER BY id LIMIT 1",
            )?.id
      if (!assignee) continue
      const title = reason === 'vault' ? 'Vincular a referência do cofre' : 'Guardar backup atualizado'
      db.run(
        'INSERT INTO tasks(assetId,ticketId,reason,title,assigneeId,due,createdAt) VALUES(?,?,?,?,?,?,?)',
        assetId,
        ticketId,
        reason,
        title,
        assignee,
        dateKey(at + 2 * DAY),
        at,
      )
      db.log(actorId, 'Criou pendência · ' + title, row.companyId, assetId, ticketId, at)
    } else if (needs && current && ticketId && !current.ticketId)
      db.run('UPDATE tasks SET ticketId=? WHERE id=?', ticketId, current.id)
  }
}
export function removeCopy(db: Store, f: CopyFile, userId: number | null) {
  if (!f.assetId || f.deletedAt) return
  const company = db.one<{ id: number }>(
    'SELECT u.companyId AS id FROM units u JOIN assets a ON a.unitId=u.id WHERE a.id=?',
    f.assetId,
  )!
  db.run('DELETE FROM content WHERE id=?', f.id)
  db.run('UPDATE files SET deletedAt=? WHERE id=?', Date.now(), f.id)
  db.log(
    userId,
    (userId ? 'Excluiu arquivo #' : 'Expirou arquivo #') + f.id,
    company.id,
    f.assetId,
    f.ticketId,
  )
  refreshTasks(db, f.assetId, userId, f.ticketId)
}
export function expireCopies(db: Store) {
  db.tx(() => {
    for (const f of db.all<CopyFile>(
      'SELECT * FROM files WHERE deletedAt IS NULL AND expiresAt<=?',
      Date.now(),
    ))
      removeCopy(db, f, null)
  })
}
