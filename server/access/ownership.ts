import type { Person } from '../../shared/model.ts'
import type { Store } from '../store.ts'
import { assertBusiness, resolveAccess } from './policy.ts'

// Se a edição retirar também o acesso técnico do autor, escolha uma conta habilitada.
function replacement(db: Store, actorId: number, targetId: number) {
  const candidates = db.all<Person>(
    "SELECT id,role FROM users WHERE role='admin' AND active=1 AND id<>? AND (passwordHash IS NOT NULL OR id=?) ORDER BY id=? DESC,id",
    targetId,
    actorId,
    actorId,
  )
  const owner = candidates.find((person) => {
    const a = resolveAccess(db, { ...person, companies: [] })
    return a.unrestricted && a.permissions.includes('operations.technical')
  })
  assertBusiness(
    owner,
    'É preciso manter um administrador com acesso à operação técnica para receber atendimentos pendentes.',
  )
  return owner.id
}
export function transferOpenWork(
  db: Store,
  actorId: number,
  target: Person,
  before: number[],
  after: Person,
) {
  if (target.role === 'client') return
  const access = resolveAccess(db, after)
  const allowed = new Set(
    after.active && access.permissions.includes('operations.technical') ? access.unitIds : [],
  )
  const lost = before.filter((id) => !allowed.has(id))
  if (!lost.length) return
  const ids = JSON.stringify(lost)
  const now = Date.now()
  const tickets = db.all<{ id: number; companyId: number; updatedAt: number }>(
    "SELECT t.id,u.companyId,t.updatedAt FROM tickets t JOIN units u ON u.id=t.unitId WHERE t.unitId IN (SELECT value FROM json_each(?)) AND t.assigneeId=? AND t.status<>'Resolvido'",
    ids,
    target.id,
  )
  const tasks = db.all<{ id: number; companyId: number; assetId: number; ticketId: number | null }>(
    'SELECT t.id,u.companyId,t.assetId,t.ticketId FROM tasks t JOIN assets a ON a.id=t.assetId JOIN units u ON u.id=a.unitId WHERE u.id IN (SELECT value FROM json_each(?)) AND t.assigneeId=? AND t.doneAt IS NULL',
    ids,
    target.id,
  )
  if (!tickets.length && !tasks.length) return
  const ownerId = replacement(db, actorId, target.id)
  for (const t of tickets) {
    const at = Math.max(now, t.updatedAt + 1)
    db.run('UPDATE tickets SET assigneeId=?,updatedAt=? WHERE id=?', ownerId, at, t.id)
    db.run(
      "INSERT INTO messages(ticketId,userId,kind,body,createdAt) VALUES(?,?,'event','Responsável atualizado',?)",
      t.id,
      actorId,
      at,
    )
    db.log(
      actorId,
      'Transferiu o chamado #' +
        t.id +
        ' para o usuário #' +
        ownerId +
        ' após a alteração de acesso de ' +
        target.name,
      t.companyId,
      null,
      t.id,
      at,
    )
  }
  for (const task of tasks) {
    db.run('UPDATE tasks SET assigneeId=? WHERE id=?', ownerId, task.id)
    db.log(
      actorId,
      'Transferiu a pendência #' +
        task.id +
        ' para o usuário #' +
        ownerId +
        ' após a alteração de acesso de ' +
        target.name,
      task.companyId,
      task.assetId,
      task.ticketId,
      now,
    )
  }
}
