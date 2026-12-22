import { supportAPI } from './support.ts'
import { installersAPI } from './installers.ts'
import { reportAPI } from './report.ts'
import { diagnosticsAPI } from './diagnostics.ts'
import { networksAPI } from './networks.ts'
import { z } from 'zod'
import { token, digest } from '../security.ts'
import type { Register } from '../access/routes.ts'
import { can, need, assertBusiness, assertVersion } from '../access/policy.ts'
import { id, param } from '../validation.ts'
import {
  type AgentRow,
  type InfraRegister,
  activity,
  agentInfo,
  infraGuard,
  listAgents,
  getUnit,
  getAgent,
  log,
  nodes,
  currentNodes,
  allowed,
  agentSql,
  audit,
  listScope,
  sinceDay,
} from './repository.ts'
import { type Overview, policySchema, safeText } from '../../shared/infra.ts'
import { readIncident, closeIncident, openTicket, events, reconcile, issues } from './events.ts'
import { expireJobs, jobsAPI } from './jobs.ts'
import { credentialsAPI } from './credentials.ts'
import type { Store } from '../store.ts'
import { devicesAPI } from './devices.ts'
const reason = z.strictObject({ reason: safeText(240, 4) })
function agentsAPI(route: InfraRegister) {
  route('get', '/agents', 'infra.agents.view', (c, req) =>
    listAgents(listScope(c, req.query)).map((a) => agentInfo(a)),
  )
  route('post', '/agents', 'infra.agents.pair', (c, req) => {
    need(c, 'infra.agents.view')
    const d = z
      .strictObject({ name: safeText(80, 2), unitId: id, mode: z.enum(['network', 'endpoint']) })
      .parse(req.body)
    getUnit(c, d.unitId)
    const now = Date.now(),
      expiresAt = now + 15 * 60000
    const agentId = c.db.add(
      'INSERT INTO nd_agents(unitId,name,mode,createdAt,createdBy,expiresAt) VALUES(?,?,?,?,?,?)',
      d.unitId,
      d.name,
      d.mode,
      now,
      c.actorId,
      expiresAt,
    )
    const code = agentId + '.' + token()
    c.db.run('UPDATE nd_agents SET codeHash=? WHERE id=?', digest(code), agentId)
    log(c, { id: agentId, unitId: d.unitId }, 'Emitiu código de pareamento', d.name + ' · ' + d.mode)
    return { id: agentId, code, expiresAt }
  })
  route('post', '/agents/:id/revoke', 'infra.agents.revoke', (c, req) => {
    need(c, 'infra.agents.view')
    const a = getAgent(c, req.params.id)
    const d = reason.parse(req.body)
    const now = Date.now()
    assertBusiness(!a.revokedAt, 'A instalação já foi revogada.')
    c.db.run(
      'UPDATE nd_agents SET codeHash=NULL,publicKey=NULL,revokedAt=?,revision=revision+1 WHERE id=?',
      now,
      a.id,
    )
    c.db.run(
      `UPDATE nd_jobs SET finishedAt=?,state=CASE WHEN sentAt IS NULL THEN 'Cancelada' ELSE 'Revisão necessária' END,result='Agente revogado',delivery=NULL WHERE nodeId IN (SELECT id FROM nd_nodes WHERE agentId=?) AND finishedAt IS NULL`,
      now,
      a.id,
    )
    c.db.run(
      'UPDATE nd_secrets SET revokedAt=?,content=NULL WHERE revokedAt IS NULL AND nodeId IN (SELECT id FROM nd_nodes WHERE agentId=?)',
      now,
      a.id,
    )
    c.reason = d.reason
    log(c, a, 'Revogou instalação', d.reason)
    reconcile(c.db, a.unitId)
    return { id: a.id }
  })
  route('put', '/agents/:id/policy', 'infra.agents.policy', (c, req) => {
    need(c, 'infra.agents.view')
    const a = getAgent(c, req.params.id)
    const d = z.strictObject({ policy: policySchema, revision: id }).parse(req.body)
    assertVersion(a.revision, d.revision)
    assertBusiness(!a.revokedAt, 'Instalação revogada.')
    if (d.policy.tickets === 'Automático') need(c, 'infra.events.ticket', 'infra.events.view')
    c.db.run(
      'UPDATE nd_agents SET policy=?,policyBy=?,revision=revision+1 WHERE id=?',
      JSON.stringify(d.policy),
      c.actorId,
      a.id,
    )
    c.previous = agentInfo(a).policy
    c.following = d.policy
    log(
      c,
      a,
      'Alterou regras de monitoramento',
      d.policy.paused ? 'Automações pausadas' : d.policy.tickets + ' · ' + d.policy.retention + ' dias',
    )
    reconcile(c.db, a.unitId)
    return { id: a.id }
  })
}
function alertsAPI(route: InfraRegister) {
  route('get', '/events', 'infra.events.view', (c, req) =>
    events(
      listScope(c, req.query),
      sinceDay(req.query.days),
      z.enum(['Crítico', 'Atenção', 'Informação']).optional().parse(req.query.level),
      req.query.brief === '1',
    ),
  )
  route('get', '/audit', 'infra.audit', (c, req) =>
    activity(listScope(c, req.query), sinceDay(req.query.days)),
  )
  route('post', '/incidents/:id/decision', 'infra.events.manage', (c, req) => {
    need(c, 'infra.events.view')
    const i = readIncident(c, param.parse(req.params.id))
    const d = reason.extend({ action: z.enum(['ack', 'close']) }).parse(req.body)
    assertBusiness(!i.closedAt, 'Incidente encerrado.')
    if (d.action === 'ack') {
      assertBusiness(!i.ackAt, 'Incidente já reconhecido.')
      c.db.run('UPDATE nd_incidents SET ackAt=?,ackBy=? WHERE id=?', Date.now(), c.actorId, i.id)
    } else closeIncident(c.db, i, 'Manual · ' + d.reason)
    c.reason = d.reason
    c.event = (d.action === 'ack' ? 'Reconheceu' : 'Encerrou') + ' incidente #' + i.id
    audit(c.db, i.unitId, i.agentId, i.nodeId, 'Portal', c.actorId, c.event, d.reason)
    return { id: i.id }
  })
  route('post', '/incidents/:id/ticket', 'infra.events.ticket', (c, req) => {
    need(c, 'infra.events.view')
    return { id: openTicket(c, readIncident(c, param.parse(req.params.id))) }
  })
}
export function installInfrastructure(register: Register) {
  const route = infraGuard(register)
  route('get', '/overview', 'infra.access', (context, req) => {
    const c = listScope(context, req.query)
    const now = Date.now()
    const units = new Map<number, Overview['units'][number]>()
    for (const unitId of c.access.unitIds)
      units.set(unitId, {
        unitId,
        total: 0,
        up: 0,
        down: 0,
        stale: 0,
        degraded: 0,
        unknown: 0,
        agents: 0,
        offline: 0,
        waiting: 0,
        alerts: 0,
      })
    const agents = listAgents(c).filter((a) => !a.revokedAt && a.pairedAt)
    const deadlines = new Map<number, number>()
    for (const a of agents) {
      const u = units.get(a.unitId)!
      const { status, policy: p } = agentInfo(a, now)
      u.agents++
      if (status === 'Sem comunicação') u.offline++
      else if (status === 'Aguardando sinal') u.waiting++
      deadlines.set(a.id, now - p.heartbeat * p.misses * 1000)
    }
    for (const row of c.db.all<{
      agentId: number
      unitId: number
      lastAt: number
      state: 'up' | 'down' | 'unknown' | 'degraded'
    }>(
      'SELECT agentId,unitId,n.lastAt,state FROM nd_nodes n JOIN nd_agents a ON a.id=n.agentId WHERE a.revokedAt IS NULL AND a.unitId IN (SELECT value FROM json_each(?))',
      allowed(c),
    )) {
      const u = units.get(row.unitId)!
      u.total++
      u[row.lastAt <= (deadlines.get(row.agentId) ?? now) ? 'stale' : row.state]++
    }
    if (can(c, 'infra.events.view'))
      for (const row of c.db.all<{ unitId: number; count: number }>(
        'SELECT unitId,COUNT(*) count FROM nd_incidents WHERE closedAt IS NULL AND unitId IN (SELECT value FROM json_each(?)) GROUP BY unitId',
        allowed(c),
      ))
        units.get(row.unitId)!.alerts = row.count
    return { now, units: [...units.values()] }
  })
  route('get', '/nodes', 'infra.devices.view', (c, req) => {
    const filtered = listScope(c, req.query)
    const archive = req.query.archive === undefined ? undefined : param.parse(req.query.archive)
    return currentNodes(c, nodes(filtered, undefined, archive), listAgents(filtered), issues)
  })
  agentsAPI(route)
  alertsAPI(route)
  devicesAPI(route)
  networksAPI(route)
  credentialsAPI(route)
  jobsAPI(route)
  diagnosticsAPI(route)
  reportAPI(route)
  installersAPI(route)
  supportAPI(route, register)
}
export function monitor(db: Store, now = Date.now(), cleanup = true) {
  const units = db.all<{ unitId: number }>(
    'SELECT DISTINCT unitId FROM nd_agents WHERE revokedAt IS NULL AND pairedAt IS NOT NULL',
  )
  db.tx(() => {
    expireJobs(db, now)
    db.run('DELETE FROM nd_nonce WHERE ts<?', now - 610000)
    db.run('UPDATE nd_agents SET codeHash=NULL WHERE codeHash IS NOT NULL AND expiresAt<=?', now)
    for (const u of units) reconcile(db, u.unitId, now)
    if (cleanup) {
      const agents = db.all<AgentRow>(agentSql)
      for (const a of agents) {
        const cutoff = now - agentInfo(a, now).policy.retention * 86400000
        db.run(
          'DELETE FROM nd_samples WHERE nodeId IN (SELECT id FROM nd_nodes WHERE agentId=?) AND observedAt<?',
          a.id,
          cutoff,
        )
        db.run('DELETE FROM nd_events WHERE agentId=? AND at<? AND incidentId IS NULL', a.id, cutoff)
      }
    }
  })
}
export function startMonitoring(db: Store) {
  let lastClean = 0
  function tick() {
    try {
      const now = Date.now()
      const cleanup = now - lastClean >= 3600000
      if (!db.one('SELECT 1 FROM nd_agents LIMIT 1')) return
      monitor(db, now, cleanup)
      if (cleanup) lastClean = now
    } catch {
      console.error('Falha na atualização dos estados de monitoramento.')
    }
  }
  tick()
  const timer = setInterval(tick, 15000)
  timer.unref()
  return () => clearInterval(timer)
}
