import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import { rightOf, safeText, type JobView, type Sync, type Intent } from '../../shared/infra.ts'
import { Failure, requireValue, type Store } from '../store.ts'
import {
  getNode,
  allowed,
  conflict,
  type AgentRow,
  type NodeRow,
  policyOf,
  getAgent,
  nodeSql,
  log,
  audit,
  listScope,
  sinceDay,
  type InfraRegister,
  dataOf,
} from './repository.ts'
import { assertBusiness, can, need, scope, type Context } from '../access/policy.ts'
import { version, snapshotOf, resourceDigest } from './telemetry.ts'
import { activityContext, event } from './events.ts'
import { id, param } from '../validation.ts'
type JobRow = Omit<JobView, 'intent'> & { intent: string; delivery: string | null }
const query =
  'SELECT j.*,n.agentId,a.unitId,n.name FROM nd_jobs j JOIN nd_nodes n ON j.nodeId=n.id JOIN nd_agents a ON a.id=n.agentId'
const unwrap = ({ intent, delivery: _delivery, ...j }: JobRow): JobView => ({
  ...j,
  intent: JSON.parse(intent),
})
export function listJobs(c: Context, since = 0) {
  const permitted = can(c, 'infra.config.view')
    ? ''
    : " AND json_extract(j.intent,'$.kind') NOT IN ('profile','restore')"
  const sql = query + ' WHERE a.unitId IN (SELECT value FROM json_each(?))' + permitted
  return [
    ...c.db.all<JobRow>(sql + ' AND j.finishedAt IS NULL ORDER BY j.id DESC', allowed(c)),
    ...c.db.all<JobRow>(
      sql + ' AND j.finishedAt>=? ORDER BY j.finishedAt DESC,j.id DESC LIMIT 500',
      allowed(c),
      since,
    ),
  ]
    .map(unwrap)
    .sort((a, b) => b.id - a.id)
}
function jobFor(c: Context, key: string) {
  const job = requireValue(c.db.one<JobRow>(query + ' WHERE j.id=?', param.parse(key)))
  const node = getNode(c, job.nodeId)
  scope(c, node.companyId, [node.unitId])
  return { job, node }
}
function matches(db: Store, n: NodeRow, j: JobRow) {
  const current = dataOf(n).capabilities?.find((cap) => cap.id === j.action)
  return (
    current &&
    (!['profile', 'restore'].includes(current.kind) ||
      (!!n.assetId && !!dataOf(n).configurationVerified)) &&
    JSON.stringify(current) === j.intent &&
    (version(db, n.id)?.id ?? null) === j.snapshotId
  )
}
function available(db: Store, j: JobRow, a: AgentRow, now: number) {
  const p = policyOf(a)
  if (a.revokedAt || p.paused || p.maintenanceUntil > now || j.startsAt > now || j.expiresAt <= now)
    return false
  const node = db.one<NodeRow>(nodeSql + ' WHERE n.id=? AND a.id=?', j.nodeId, a.id)
  if (!node || !matches(db, node, j) || now - node.lastAt >= p.heartbeat * p.misses * 1000) return false
  const requester = activityContext(db, j.createdBy, a.unitId)
  const approver = activityContext(db, j.approvedBy, a.unitId)
  const op = (JSON.parse(j.intent) as Intent).kind
  return (
    !!requester &&
    !!approver &&
    can(requester, 'infra.actions.view') &&
    can(requester, 'infra.devices.view') &&
    (!['profile', 'restore'].includes(op) ||
      (can(requester, 'infra.config.view') && can(approver, 'infra.config.view'))) &&
    can(requester, 'infra.actions.plan') &&
    can(requester, rightOf[op]) &&
    can(approver, 'infra.actions.approve') &&
    can(approver, 'infra.actions.view')
  )
}
export function expireJobs(db: Store, now: number, agentId?: number) {
  const before = db.all<JobRow>(
    query +
      ` WHERE j.state IN ('Proposta','Autorizada','Em execução','Interrupção solicitada') AND j.expiresAt<=? AND (? IS NULL OR a.id=?)`,
    now,
    agentId ?? null,
    agentId ?? null,
  )
  for (const j of before) {
    const state = j.sentAt ? 'Revisão necessária' : 'Expirada'
    db.run(
      'UPDATE nd_jobs SET state=?,finishedAt=?,result=? WHERE id=?',
      state,
      now,
      j.sentAt
        ? 'Prazo encerrado sem confirmação. Confira o equipamento antes de repetir.'
        : 'Janela encerrada sem início.',
      j.id,
    )
    audit(db, j.unitId, j.agentId, j.nodeId, 'Rotina', null, 'Operação #' + j.id + ' · ' + state)
  }
}
export function offers(db: Store, a: AgentRow, now: number) {
  expireJobs(db, now, a.id)
  const jobs = db.all<JobRow>(
    query + " WHERE a.id=? AND j.state='Autorizada' AND j.startsAt<=? ORDER BY j.id LIMIT 12",
    a.id,
    now,
  )
  return jobs.flatMap((j) => {
    if (!available(db, j, a, now)) return []
    const n = db.one<{ uid: string }>('SELECT uid FROM nd_nodes WHERE id=?', j.nodeId)!
    return [{ id: j.id, uid: n.uid, action: j.action, hash: j.hash, expiresAt: j.expiresAt }]
  })
}
export const leaseInput = z.strictObject({
  id,
  uid: safeText(95, 1),
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  delivery: z
    .string()
    .regex(/^[a-f0-9]{32}$/)
    .optional(),
})
export function lease(db: Store, a: AgentRow, input: z.infer<typeof leaseInput>, now: number) {
  const j = requireValue(
    db.one<JobRow>(query + ' WHERE j.id=? AND n.uid=? AND a.id=?', input.id, input.uid, a.id),
  )
  const ok = j.hash === input.hash && available(db, j, a, now)
  if (input.delivery)
    return { continue: ok && j.delivery === input.delivery && j.state === 'Em execução' }
  assertBusiness(ok && j.state === 'Autorizada' && !j.sentAt, 'Autorização indisponível.')
  const delivery = randomBytes(16).toString('hex')
  db.run(
    "UPDATE nd_jobs SET state='Em execução',sentAt=?,attempts=attempts+1,delivery=? WHERE id=?",
    now,
    delivery,
    j.id,
  )
  audit(db, j.unitId, j.agentId, j.nodeId, 'Agente', null, 'Iniciou operação #' + j.id)
  return { delivery, expiresAt: j.expiresAt }
}
export function answerJobs(db: Store, a: AgentRow, results: Sync['results'], now: number) {
  for (const r of results) {
    const j = db.one<JobRow>(query + ' WHERE j.id=? AND a.id=? AND j.delivery=?', r.id, a.id, r.delivery)
    if (!j) continue
    if (j.finishedAt && j.state !== 'Revisão necessária') continue
    if (!['Interrupção solicitada', 'Em execução', 'Revisão necessária'].includes(j.state)) continue
    const status =
      j.state === 'Interrupção solicitada' && r.state === 'Validada' ? 'Revisão necessária' : r.state
    db.run(
      'UPDATE nd_jobs SET state=?,finishedAt=?,result=?,delivery=NULL WHERE id=?',
      status,
      now,
      r.detail,
      j.id,
    )
    event(
      db,
      j,
      'Operação',
      'Operação #' + j.id + ' · ' + status,
      status === 'Validada' ? 'Informação' : 'Atenção',
    )
    audit(db, a.unitId, a.id, j.nodeId, 'Agente', null, 'Operação #' + j.id + ' · ' + status, r.detail)
  }
}
const proposal = z.strictObject({
  action: safeText(95, 1),
  hash: z.string().length(64),
  reason: safeText(240, 4),
  startsAt: id,
  expiresAt: id,
  restoreId: id.optional(),
})
function propose(c: Context, n: NodeRow, d: z.infer<typeof proposal>) {
  need(c, 'infra.devices.view', 'infra.actions.view', 'infra.actions.plan')
  const a = getAgent(c, n.agentId)
  const intent = requireValue(
    dataOf(n).capabilities?.find((v) => v.id === d.action && v.hash === d.hash),
    'Plano ausente ou desatualizado.',
    409,
  )
  need(c, rightOf[intent.kind])
  if (intent.kind === 'update') {
    assertBusiness(n.uid === 'self', 'A atualização pertence somente ao agente local.')
    assertBusiness(
      !c.db.one(
        'SELECT id FROM nd_jobs WHERE nodeId=? AND action=? AND finishedAt IS NULL',
        n.id,
        intent.id,
      ),
      'Já existe uma proposta de atualização em aberto para esta instalação.',
    )
  }
  const now = Date.now()
  const prior = version(c.db, n.id)
  assertBusiness(
    !a.revokedAt && a.pairedAt && n.lastAt > now - policyOf(a).misses * policyOf(a).heartbeat * 1000,
    'Exige uma instalação ativa com leitura recente.',
  )
  assertBusiness(
    d.startsAt >= now - 300000 &&
      d.startsAt <= now + 7 * 86400000 &&
      d.expiresAt > Math.max(now, d.startsAt) &&
      d.expiresAt - d.startsAt <= 3600000,
    'Defina uma janela futura de até uma hora nos próximos sete dias.',
    400,
  )
  if (['profile', 'restore'].includes(intent.kind)) {
    need(c, 'infra.config.view')
    assertBusiness(
      n.assetId && prior && dataOf(n).configurationVerified,
      'Vincule o equipamento e confirme uma cópia de configuração antes da alteração.',
    )
  }
  if (intent.kind === 'restore') {
    assertBusiness(
      d.restoreId &&
        c.db.one(
          'SELECT id FROM nd_versions WHERE id=? AND nodeId=? AND version=?',
          d.restoreId,
          n.id,
          prior!.version - 1,
        ),
      'Selecione a versão anterior compatível.',
    )
    const before = snapshotOf(c.db, d.restoreId!, n.id)
    assertBusiness(
      before && intent.restoreDigest && intent.restoreDigest === resourceDigest(before),
      'A cópia do agente não corresponde à versão anterior do portal.',
    )
  } else if (d.restoreId) throw new Failure('Restauração incompatível.')
  const job = c.db.add(
    `INSERT INTO nd_jobs(nodeId,createdBy,createdAt,action,intent,hash,snapshotId,reason,state,startsAt,expiresAt,restoreId) VALUES(?,?,?,?,?,?,?,?,'Proposta',?,?,?)`,
    n.id,
    c.actorId,
    now,
    intent.id,
    JSON.stringify(intent),
    intent.hash,
    prior?.id ?? null,
    d.reason,
    d.startsAt,
    d.expiresAt,
    d.restoreId ?? null,
  )
  c.reason = d.reason
  log(c, n, 'Propôs operação #' + job, intent.title)
  return { id: job }
}
export function jobsAPI(route: InfraRegister) {
  route('get', '/jobs', 'infra.actions.view', (c, req) =>
    listJobs(listScope(c, req.query), sinceDay(req.query.days)),
  )
  route('post', '/nodes/:id/jobs', 'infra.actions.plan', (c, req) => {
    return propose(c, getNode(c, req.params.id), proposal.parse(req.body))
  })
  route('post', '/updates', 'infra.actions.update', (c, req) => {
    need(c, 'infra.devices.view', 'infra.agents.view', 'infra.actions.view', 'infra.actions.plan')
    const d = z
      .strictObject({
        companyId: id,
        items: z
          .array(z.strictObject({ nodeId: id, hash: z.string().regex(/^[a-f0-9]{64}$/) }))
          .min(1)
          .max(25),
        startsAt: id,
        expiresAt: id,
        reason: safeText(240, 4),
      })
      .parse(req.body)
    assertBusiness(
      new Set(d.items.map((i) => i.nodeId)).size === d.items.length,
      'Selecione cada instalação apenas uma vez.',
      400,
    )
    const jobs = d.items.map((item) => {
      const n = getNode(c, item.nodeId)
      const offered = dataOf(n).capabilities?.find(
        (v) => v.id === 'update' && v.kind === 'update' && v.hash === item.hash && v.packageDigest,
      )
      assertBusiness(
        n.uid === 'self' && n.companyId === d.companyId && offered,
        'Confirme o cliente e as versões disponíveis para este grupo.',
      )
      return propose(c, n, {
        action: 'update',
        reason: d.reason,
        startsAt: d.startsAt,
        expiresAt: d.expiresAt,
        hash: item.hash,
      }).id
    })
    c.event = 'Propôs atualização de ' + jobs.length + ' instalações'
    c.companyId = d.companyId
    c.following = { jobs }
    return { jobs }
  })
  route('post', '/jobs/:id/decision', 'infra.actions.approve', (c, req) => {
    need(c, 'infra.actions.view')
    const { job: j, node } = jobFor(c, String(req.params.id))
    const a = getAgent(c, j.agentId)
    const d = z
      .strictObject({ hash: z.string().length(64), approve: z.boolean(), reason: safeText(240, 4) })
      .parse(req.body)
    const now = Date.now()
    if (a.revokedAt || j.state !== 'Proposta' || now >= j.expiresAt || j.hash !== d.hash)
      conflict('Proposta indisponível. Confira a janela e o conteúdo.')
    const intent = JSON.parse(j.intent) as Intent
    if (intent.kind === 'profile' || intent.kind === 'restore') need(c, 'infra.config.view')
    if (d.approve) {
      if (intent.kind !== 'refresh')
        assertBusiness(j.createdBy !== c.actorId, 'Uma mudança exige outro aprovador.', 403)
      if (!matches(c.db, node, j)) conflict('As condições mudaram. Prepare outro plano.')
      if (
        c.db.one(
          "SELECT id FROM nd_jobs WHERE nodeId=? AND state IN ('Autorizada','Em execução','Interrupção solicitada')",
          node.id,
        )
      )
        conflict('Há outra operação pendente para este equipamento.')
    }
    const state = d.approve ? 'Autorizada' : 'Recusada'
    c.db.run(
      'UPDATE nd_jobs SET state=?,approvedAt=?,approvedBy=?,decision=?,finishedAt=? WHERE id=?',
      state,
      now,
      c.actorId,
      d.reason,
      d.approve ? null : now,
      j.id,
    )
    c.requester = j.createdBy
    c.approver = c.actorId!
    c.reason = d.reason
    log(c, node, 'Operação #' + j.id + ' · ' + state, d.reason)
    return { id: j.id, state }
  })
  route('post', '/jobs/:id/stop', 'infra.actions.stop', (c, req) => {
    need(c, 'infra.actions.view')
    const { job: j, node } = jobFor(c, String(req.params.id))
    const d = z.strictObject({ reason: safeText(240, 4) }).parse(req.body)
    if (!['Proposta', 'Autorizada', 'Em execução'].includes(j.state))
      conflict('Não há operação para cancelar.')
    const state = j.sentAt ? 'Interrupção solicitada' : 'Cancelada'
    c.db.run(
      'UPDATE nd_jobs SET state=?,result=?,finishedAt=? WHERE id=?',
      state,
      d.reason,
      j.sentAt ? null : Date.now(),
      j.id,
    )
    log(c, node, 'Operação #' + j.id + ' · ' + state, d.reason)
    return { id: j.id, state }
  })
}
