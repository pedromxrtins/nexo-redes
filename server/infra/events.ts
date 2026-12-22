import type { Store } from '../store.ts'
import { requireValue } from '../store.ts'
import { type Incident, type Policy, type EventRow } from '../../shared/infra.ts'
import { type Context, can, scope, resolveAccess, assertBusiness } from '../access/policy.ts'
import {
  type AgentRow,
  type NodeRow,
  agentInfo,
  audit,
  dataOf,
  allowed,
  policyOf,
  nodeSql,
  agentSql,
} from './repository.ts'
import { userById } from '../auth.ts'
import { agreements } from '../contracts/repository.ts'
import { dateKey } from '../../shared/model.ts'

type EventScope = { unitId: number; agentId: number; nodeId: number | null }
type RawIncident = Omit<Incident, 'affected'> & { affected: string }
export function event(
  db: Store,
  s: EventScope,
  category: string,
  label: string,
  level = 'Informação',
  incidentId: number | null = null,
  at = Date.now(),
) {
  db.run(
    'INSERT INTO nd_events(unitId,agentId,nodeId,at,category,label,level,incidentId) VALUES(?,?,?,?,?,?,?,?)',
    s.unitId,
    s.agentId,
    s.nodeId,
    at,
    category,
    label,
    level,
    incidentId,
  )
}
export function issues(row: NodeRow, p: Policy): string[] {
  const { metrics: m } = dataOf(row)
  const checks: [boolean, string][] = [
    [row.state === 'down', 'Indisponível'],
    [m.mains === 0, 'Sensor informa ausência de rede elétrica ou uso de bateria'],
    [m.los === 1, 'Perda de sinal óptico'],
    [m.dyingGasp === 1, 'Último sinal da ONU (Dying Gasp)'],
    [m.serviceUp === 0, 'Serviço indisponível'],
    [m.backupOK === 0, 'Backup ausente ou fora do prazo'],
    [m.smartOK === 0, 'Disco com alerta SMART'],
    [m.recording === 0, 'Gravação interrompida'],
    [m.avActive === 0, 'Proteção do endpoint inativa'],
    [(m.disk ?? 0) >= p.criticalDisk, 'Pouco espaço em disco'],
    [(m.loss ?? 0) >= p.warningLoss, 'Perda elevada nas provas'],
    [(m.latency ?? 0) > p.limitMs, 'Latência alta'],
    [(m.vpnDown ?? 0) > 0, 'Túnel VPN desconectado'],
    [(m.certDays ?? 100) < 30, 'Certificado vencido ou próximo de vencer'],
    [(m.supply ?? 100) < 10, 'Suprimentos baixos'],
    [(m.updates ?? 0) > 0, 'Atualizações pendentes'],
    [(m.authFailures ?? 0) > 20, 'Falhas de autenticação acima do limite'],
    [(m.battery ?? 100) < 20, 'Bateria com pouca carga'],
    [(m.utilization ?? 0) > 95, 'Capacidade próxima do limite'],
  ]
  const out = checks.filter((v) => v[0]).map((v) => v[1])
  if (!out.length && row.state === 'degraded') out.push('Saúde degradada')
  return out
}
export function activityContext(db: Store, userId: number | null, unitId: number): Context | undefined {
  if (!userId) return
  const person = userById(db, userId)
  if (!person?.active || person.role === 'client') return
  const access = resolveAccess(db, person)
  if (!access.unitIds.includes(unitId)) return
  return { db, actorId: userId, access, permission: 'infra.events.ticket', day: dateKey(), ip: '' }
}
export function openTicket(c: Context, inc: RawIncident, now = Date.now(), automatic = false) {
  const { db } = c
  assertBusiness(
    !inc.closedAt && !inc.ticketId,
    'Esse incidente já está encerrado ou vinculado a um chamado.',
  )
  const companyId = requireValue(
    db.one<{ companyId: number }>('SELECT companyId FROM units WHERE id=?', inc.unitId),
  ).companyId
  scope(c, companyId, [inc.unitId])
  const ticket = db.add(
    `INSERT INTO tickets(unitId,ownerId,requester,assigneeId,title,description,impact,started,priority,status,createdAt,updatedAt)
 VALUES(?,NULL,'Nexo · Monitoramento',NULL,?,?,?, ?,?,'Aberto',?,?)`,
    inc.unitId,
    ('Monitoramento · ' + inc.title).slice(0, 140),
    inc.evidence + '\nIncidente #' + inc.id,
    inc.level === 'Crítico' ? 'Interrupção de serviço' : 'Requer verificação',
    new Date(inc.openedAt).toISOString(),
    inc.level === 'Crítico' ? 'Alta' : 'Média',
    now,
    now,
  )
  db.run('UPDATE nd_incidents SET ticketId=?,lastTicketAt=? WHERE id=?', ticket, now, inc.id)
  const asset = inc.nodeId
    ? db.one<{ id: number }>(
        'SELECT a.id FROM assets a JOIN nd_nodes n ON n.assetId=a.id WHERE n.id=? AND a.unitId=?',
        inc.nodeId,
        inc.unitId,
      )
    : null
  if (asset) {
    db.run('INSERT INTO ticketAssets VALUES(?,?)', ticket, asset.id)
    if (
      [
        'contracts.list',
        'contracts.view',
        'contracts.assets.view',
        'contracts.tickets.link',
        'contracts.tickets.view',
        'contracts.sla.view',
      ].every((k) => can(c, k as 'contracts.view'))
    ) {
      const covered = agreements(c, 'contract').filter(
        (x) =>
          x.state === 'Ativo' &&
          x.companyId === companyId &&
          x.terms.units.includes(inc.unitId) &&
          x.terms.assets.includes(asset.id) &&
          x.terms.start <= c.day &&
          (!x.terms.end || x.terms.end >= c.day),
      )
      if (covered.length === 1) {
        const r = covered[0]
        db.run(
          'INSERT INTO ticket_contracts(ticketId,contractId,slaMinutes,linkedAt,serviceId) VALUES(?,?,?,?,NULL)',
          ticket,
          r.id,
          r.terms.slaMinutes,
          now,
        )
        audit(
          db,
          inc.unitId,
          inc.agentId,
          inc.nodeId,
          automatic ? 'Regra' : 'Portal',
          c.actorId,
          'Aplicou cobertura do contrato #' + r.id,
          'Chamado #' + ticket,
        )
      }
    }
  }
  db.log(
    automatic ? null : c.actorId,
    'Monitoramento abriu chamado #' + ticket,
    companyId,
    asset?.id ?? null,
    ticket,
    now,
  )
  event(db, inc, 'Chamado', 'Chamado #' + ticket + ' aberto', 'Informação', inc.id, now)
  audit(
    db,
    inc.unitId,
    inc.agentId,
    inc.nodeId,
    automatic ? 'Regra' : 'Portal',
    c.actorId,
    'Abriu chamado #' + ticket,
    'Incidente #' + inc.id,
  )
  c.event = 'Gerou chamado por incidente'
  c.following = { ticketId: ticket, incidentId: inc.id }
  return ticket
}
type Problem = EventScope & {
  correlation: string
  level: string
  title: string
  evidence: string
  affected: number[]
}
export function closeIncident(db: Store, inc: RawIncident, reason: string, now = Date.now()) {
  db.run(
    'UPDATE nd_incidents SET closedAt=?,closeReason=? WHERE id=? AND closedAt IS NULL',
    now,
    reason,
    inc.id,
  )
  event(db, inc, 'Encerramento', reason, 'Informação', inc.id, now)
}
function considerTicket(db: Store, agent: AgentRow, inc: RawIncident, now: number) {
  const p = policyOf(agent)
  if (
    p.tickets !== 'Automático' ||
    p.paused ||
    p.maintenanceUntil > now ||
    inc.ticketId ||
    now - inc.openedAt < p.heartbeat * 1000
  )
    return
  const c = activityContext(db, agent.policyBy, agent.unitId)
  if (
    !c ||
    !can(c, 'infra.events.view') ||
    !can(c, 'infra.events.ticket') ||
    !can(c, 'infra.agents.policy')
  )
    return
  if (
    db.one(
      'SELECT id FROM nd_incidents WHERE agentId=? AND correlation=? AND lastTicketAt>?',
      agent.id,
      inc.correlation,
      now - p.cooldown * 60000,
    )
  )
    return
  openTicket(c, inc, now, true)
}
// Uma causa documentada no equipamento pai agrega os sintomas das dependências confirmadas.
export function reconcile(db: Store, unitId: number, now = Date.now()) {
  const agents = db.all<AgentRow>(
    agentSql + ' WHERE a.unitId=? AND a.revokedAt IS NULL AND a.pairedAt IS NOT NULL',
    unitId,
  )
  const byId = new Map(agents.map((a) => [a.id, a]))
  const policies = new Map(agents.map((a) => [a.id, policyOf(a)]))
  const fresh = (v: NodeRow) => {
    const p = policies.get(v.agentId)!
    return !offline.has(v.agentId) && now - v.lastAt < p.heartbeat * p.misses * 1000
  }
  const nodes = db.all<NodeRow>(nodeSql + ' WHERE a.unitId=? AND a.revokedAt IS NULL', unitId)
  const problems = new Map<string, Problem>()
  const unknown = new Set<string>()
  const offline = new Set(
    agents.filter((a) => agentInfo(a, now).status === 'Sem comunicação').map((a) => a.id),
  )
  for (const a of agents)
    if (offline.has(a.id)) {
      const key = 'agent:' + a.id
      const sensor = nodes.find(
        (r) =>
          r.agentId !== a.id &&
          r.family === 'ups' &&
          r.state !== 'unknown' &&
          fresh(r) &&
          dataOf(r).metrics.mains === 0,
      )
      const clue = sensor
        ? ' ' +
          sensor.name +
          ' sinaliza contingência elétrica em outra instalação da unidade. Confirme o circuito afetado.'
        : ''
      problems.set(key, {
        unitId,
        agentId: a.id,
        nodeId: null,
        correlation: key,
        level: 'Crítico',
        title: a.name + ' · Sem comunicação',
        evidence:
          'O agente deixou de enviar sinais. Causa não confirmada. Verifique conectividade, serviço e alimentação.' +
          clue,
        affected: nodes.filter((r) => r.agentId === a.id).map((r) => r.id),
      })
    }
  const broken = new Map<number, NodeRow>()
  for (const r of nodes) {
    const p = policies.get(r.agentId)!
    if (!fresh(r) || r.state === 'unknown') {
      unknown.add('node:' + r.id)
      continue
    }
    if (issues(r, p).length) broken.set(r.id, r)
  }
  for (const r of broken.values()) {
    let root = r
    const seen = new Set<number>()
    while (
      root.edge === 'confirmada' &&
      root.parentId &&
      broken.get(root.parentId)?.state === 'down' &&
      !seen.has(root.parentId)
    ) {
      seen.add(root.id)
      root = broken.get(root.parentId)!
    }
    const key = 'node:' + root.id
    if (!problems.has(key)) {
      const symptoms = issues(root, policies.get(root.agentId)!)
      const standby =
        root.family === 'link' &&
        nodes.some(
          (v) =>
            v.agentId === root.agentId &&
            v.family === 'link' &&
            v.id !== root.id &&
            v.state === 'up' &&
            dataOf(v).metrics.active === 1 &&
            fresh(v),
        )
      const clue = standby
        ? ' Outra conexão foi medida como ativa. Verifique o histórico de contingência.'
        : ''
      problems.set(key, {
        unitId,
        agentId: root.agentId,
        nodeId: root.id,
        correlation: key,
        level: root.state === 'down' && !standby ? 'Crítico' : 'Atenção',
        title: root.name + ' · ' + symptoms[0],
        evidence: symptoms.join(' · ') + '.' + clue,
        affected: [],
      })
    }
    if (root.id !== r.id) problems.get(key)!.affected.push(r.id)
  }
  const current = db.all<RawIncident>(
    'SELECT * FROM nd_incidents WHERE unitId=? AND closedAt IS NULL',
    unitId,
  )
  const open = new Map(current.map((i) => [i.correlation, i]))
  for (const inc of current) {
    if (!byId.has(inc.agentId)) {
      closeIncident(db, inc, 'Instalação revogada', now)
      continue
    }
    if (!problems.has(inc.correlation) && !unknown.has(inc.correlation)) {
      const parent = [...problems.values()].find((p) => inc.nodeId && p.affected.includes(inc.nodeId))
      closeIncident(db, inc, parent ? 'Correlacionado com ' + parent.title : 'Recuperação observada', now)
    }
  }
  for (const [key, p] of problems) {
    const a = byId.get(p.agentId)!
    const policy = policyOf(a)
    const old = open.get(key)
    const affected = JSON.stringify(p.affected.sort((a, b) => a - b))
    if (!old) {
      if (policy.maintenanceUntil > now) continue
      const latest = db.one<{ closedAt: number }>(
        'SELECT closedAt FROM nd_incidents WHERE agentId=? AND correlation=? AND closedAt IS NOT NULL ORDER BY id DESC LIMIT 1',
        a.id,
        key,
      )
      if (
        latest &&
        now - latest.closedAt < policy.cooldown * 60000 &&
        db.one(
          "SELECT 1 FROM nd_incidents WHERE agentId=? AND correlation=? AND closedAt=? AND closeReason LIKE 'Manual · %'",
          a.id,
          key,
          latest.closedAt,
        )
      )
        continue
      const id = db.add(
        'INSERT INTO nd_incidents(unitId,agentId,nodeId,correlation,openedAt,lastAt,title,level,evidence,affected) VALUES(?,?,?,?,?,?,?,?,?,?)',
        unitId,
        a.id,
        p.nodeId,
        key,
        now,
        now,
        p.title,
        p.level,
        p.evidence,
        affected,
      )
      event(db, p, 'Incidente', p.title, p.level, id, now)
    } else {
      if (
        old.title !== p.title ||
        old.affected !== affected ||
        old.evidence !== p.evidence ||
        old.level !== p.level
      ) {
        db.run(
          'UPDATE nd_incidents SET lastAt=?,title=?,level=?,evidence=?,affected=? WHERE id=?',
          now,
          p.title,
          p.level,
          p.evidence,
          affected,
          old.id,
        )
        event(db, p, 'Atualização', p.title, p.level, old.id, now)
      }
      considerTicket(db, a, { ...old, title: p.title, evidence: p.evidence, level: p.level }, now)
    }
  }
}
export function readIncident(c: Context, id: number) {
  const result = requireValue(c.db.one<RawIncident>('SELECT * FROM nd_incidents WHERE id=?', id))
  const company = requireValue(
    c.db.one<{ companyId: number }>('SELECT companyId FROM units WHERE id=?', result.unitId),
  )
  scope(c, company.companyId, [result.unitId])
  return result
}
export function events(c: Context, since = 0, level?: string, brief = false) {
  const filter = ' WHERE unitId IN (SELECT value FROM json_each(?)) AND (? IS NULL OR level=?)'
  const args = [allowed(c), level ?? null, level ?? null]
  const ongoing = c.db.all<RawIncident>(
    'SELECT * FROM nd_incidents' + filter + ' AND closedAt IS NULL ORDER BY lastAt DESC,id DESC',
    ...args,
  )
  const closed = brief
    ? []
    : c.db.all<RawIncident>(
        'SELECT * FROM nd_incidents' +
          filter +
          ' AND closedAt>=? ORDER BY closedAt DESC,id DESC LIMIT 500',
        ...args,
        since,
      )
  return {
    incidents: [...ongoing, ...closed].map((r): Incident => ({ ...r, affected: JSON.parse(r.affected) })),
    events: brief
      ? []
      : c.db.all<EventRow>(
          'SELECT * FROM nd_events' + filter + ' AND at>=? ORDER BY at DESC,id DESC LIMIT 500',
          ...args,
          since,
        ),
  }
}
