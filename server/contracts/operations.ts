import type { Agreement } from '../../shared/contracts.ts'
import {
  type Context,
  assertBusiness,
  scope,
  assertVersion,
  need,
  can,
  inScope,
} from '../access/policy.ts'
import { requireValue } from '../store.ts'
import { agreement, changes } from './repository.ts'
import { input } from './validation.ts'
import type { Permission } from '../../shared/permissions.ts'
export function ticketForContract(c: Context, r: Agreement, ticketId: number) {
  const row = requireValue(
    c.db.one<{
      id: number
      unitId: number
      title: string
      createdAt: number
      closedAt: number | null
      status: string
    }>('SELECT id,unitId,title,createdAt,closedAt,status FROM tickets WHERE id=?', ticketId),
  )
  scope(c, r.companyId, [...new Set([...r.terms.units, row.unitId])])
  assertBusiness(
    r.terms.units.includes(row.unitId),
    'O chamado precisa pertencer a uma unidade atendida.',
    400,
  )
  return row
}
export function usage(c: Context, r: Agreement, kind: 'hours' | 'visits') {
  const current = c.db.one<{ start: string }>(
    'SELECT start FROM periods WHERE contractId=? ORDER BY start DESC LIMIT 1',
    r.id,
  )
  const rows = c.db.all<{
    id: number
    day: string
    qty: number
    detail: string
    userId: number
    ticketId: number | null
    serviceId: number | null
    units: string
  }>(
    'SELECT id,day,qty,detail,userId,ticketId,serviceId,units FROM usage_entries WHERE contractId=? AND kind=? ORDER BY day DESC,id DESC',
    r.id,
    kind,
  )
  const limit = kind === 'hours' ? r.terms.minutes : r.terms.visits
  const used = rows.filter((e) => !current || e.day >= current.start).reduce((sum, e) => sum + e.qty, 0)
  const entries = rows
    .filter((v) => inScope(c, r.companyId, JSON.parse(v.units)))
    .map(({ units: _units, serviceId, ticketId, ...v }) => ({
      ...v,
      ticketId: can(c, 'contracts.tickets.view') ? ticketId : null,
      ...(can(c, 'contracts.services.view') ? { serviceId } : {}),
    }))
  return { limit, used, balance: limit === null ? null : limit - used, entries }
}
export function relatedTickets(c: Context, r: Agreement) {
  return c.db
    .all<{
      id: number
      unitId: number
      title: string
      status: string
      createdAt: number
      closedAt: number | null
      slaMinutes: number
      serviceId: number | null
    }>(
      `SELECT t.id,t.unitId,t.title,t.status,t.createdAt,t.closedAt,l.slaMinutes,l.serviceId FROM ticket_contracts l JOIN tickets t ON t.id=l.ticketId WHERE l.contractId=?`,
      r.id,
    )
    .filter((row) => c.access.unitIds.includes(row.unitId))
    .map(({ serviceId, ...row }) => ({
      ...row,
      ...(can(c, 'contracts.services.view') ? { serviceId } : {}),
      elapsed: Math.max(0, Math.ceil(((row.closedAt ?? Date.now()) - row.createdAt) / 60000)),
      met: !row.slaMinutes
        ? null
        : (row.closedAt ?? Date.now()) - row.createdAt <= row.slaMinutes * 60000,
    }))
}
export function registerUsage(c: Context, id: number, key: Permission, body: unknown) {
  const r = agreement(c, id)
  need(
    c,
    key.includes('hours')
      ? 'contracts.hours.view'
      : key.includes('visits')
        ? 'contracts.visits.view'
        : 'contracts.tickets.view',
  )
  const d = input.parse(body)
  if (d.ticketId) need(c, 'contracts.tickets.view')
  if (d.serviceId) need(c, 'contracts.services.view')
  assertVersion(r.revision, d.revision)
  const allowed =
    r.state === 'Suspenso'
      ? changes(c, r).find((v) => v.kind === 'suspend' && v.state === 'Aplicado')?.detail.available || []
      : r.terms.services.map((s) => s.serviceId)
  assertBusiness(
    r.state === 'Ativo' || (r.state === 'Suspenso' && allowed.length),
    'Não há atendimento operacional habilitado.',
  )
  assertBusiness(
    r.terms.start <= c.day && (!r.terms.end || r.terms.end >= c.day),
    'O contrato não está vigente.',
  )
  const ticket = d.ticketId ? ticketForContract(c, r, d.ticketId) : null
  const linked =
    ticket && key !== 'contracts.tickets.link'
      ? requireValue(
          c.db.one<{ serviceId: number | null }>(
            'SELECT serviceId FROM ticket_contracts WHERE ticketId=? AND contractId=?',
            ticket.id,
            r.id,
          ),
          'Vincule primeiro o chamado ao contrato.',
          400,
        )
      : undefined
  const serviceId = d.serviceId || linked?.serviceId || null
  if (serviceId || r.state === 'Suspenso')
    assertBusiness(
      serviceId && allowed.includes(serviceId),
      'Selecione um serviço disponível para este atendimento.',
      400,
    )
  if (linked?.serviceId)
    assertBusiness(linked.serviceId === serviceId, 'Use o serviço do chamado vinculado.', 400)
  if (key === 'contracts.tickets.link') {
    assertBusiness(ticket, 'Selecione o chamado.', 400)
    const sla = r.terms.services.find((s) => s.serviceId === serviceId)?.slaMinutes || r.terms.slaMinutes
    c.db.run(
      'INSERT INTO ticket_contracts(ticketId,contractId,slaMinutes,linkedAt,serviceId) VALUES(?,?,?,?,?)',
      ticket.id,
      r.id,
      sla,
      Date.now(),
      serviceId,
    )
    c.following = { ticketId: ticket.id, serviceId, slaMinutes: sla }
    return { id: ticket.id }
  }
  const kind = key.startsWith('contracts.hours') ? 'hours' : 'visits'
  const adjust = key.endsWith('.adjust')
  const qty = requireValue(d.qty, 'Informe a quantidade utilizada.', 400)
  const day = d.date || c.day
  assertBusiness(
    qty && (adjust || qty > 0) && (!adjust || d.reason),
    'Informe uma quantidade válida e justifique os ajustes.',
    400,
  )
  assertBusiness(
    day >= r.terms.start && day <= c.day && day >= (r.startedOn || r.terms.start),
    'Data fora do período de atendimento.',
    400,
  )
  const current = usage(c, r, kind)
  assertBusiness(
    current.used + qty >= 0 && (current.balance === null || qty <= current.balance),
    'Quantidade fora do saldo contratado. Verifique os serviços adicionais.',
  )
  const item = c.db.add(
    'INSERT INTO usage_entries(contractId,kind,qty,day,ticketId,detail,userId,createdAt,serviceId,units) VALUES(?,?,?,?,?,?,?,?,?,?)',
    r.id,
    kind,
    qty,
    day,
    d.ticketId ?? null,
    d.reason,
    c.actorId,
    Date.now(),
    serviceId,
    JSON.stringify(c.units),
  )
  c.reason = d.reason
  c.previous = { used: current.used }
  c.following = { entry: item, qty, used: current.used + qty, ticketId: d.ticketId, serviceId }
  return { id: item }
}
