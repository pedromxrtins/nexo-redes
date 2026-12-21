import type { Cycle } from '../../shared/finance.ts'
import {
  monthsAfter,
  daysBetween,
  recurringDue,
  intervals,
  numberFor,
  mrr,
  type Terms,
  type Agreement,
} from '../../shared/contracts.ts'
import type { Store } from '../store.ts'
import { agreements, visible, byId, plannedChange, changes } from './repository.ts'
import { can, type Context, inScope } from '../access/policy.ts'
import { activeClient } from '../clients/service.ts'
import { nextPeriod } from './validation.ts'
export function linked(c: Context, id: number, companyId: number) {
  const r = byId(c.db, id)
  return r && r.kind === 'contract' && r.companyId === companyId && visible(c, r)
    ? { id, name: r.terms.name, companyId, units: r.terms.units }
    : undefined
}
export function serviceAvailable(c: Context, id: number) {
  return !!c.db.one("SELECT 1 FROM catalog WHERE kind='services' AND id=? AND active=1", id)
}
export function optionsForFinance(c: Context) {
  const terms = c.db
    .all<{
      companyId: number
      terms: string | null
      data: string | null
    }>(
      'SELECT s.companyId,s.terms,b.data FROM spot_terms s LEFT JOIN catalog b ON b.id=s.priceId AND b.active=1',
    )
    .filter((t) => inScope(c, t.companyId) && (t.terms || t.data))
  const contracts = agreements(c, 'contract')
    .filter((r) => r.startedOn)
    .map((r) => ({ id: r.id, name: r.terms.name, companyId: r.companyId, units: r.terms.units }))
  return {
    contracts,
    services: c.db.all<{ id: number; name: string }>(
      "SELECT id,name FROM catalog WHERE active=1 AND kind='services' ORDER BY name",
    ),
    spot: can(c, 'contracts.pricing.view')
      ? terms.map((t) => ({ companyId: t.companyId, conditions: JSON.parse(t.terms || t.data!) }))
      : [],
  }
}
type Effect = {
  day: string
  state: string
  terms: Terms
  details: { mode?: string; returnDate?: string }
}
function events(db: Store, id: number): Effect[] {
  return db
    .all<{
      day: string
      state: string
      terms: string
      details: string
    }>('SELECT day,state,terms,details FROM effects WHERE contractId=? ORDER BY day,id', id)
    .map((e) => ({ ...e, terms: JSON.parse(e.terms), details: JSON.parse(e.details) }))
}
export function currentMRR(db: Store, r: Agreement) {
  return r.state === 'Ativo' ||
    (r.state === 'Suspenso' && events(db, r.id).at(-1)?.details.mode === 'Manter')
    ? mrr(r.terms)
    : 0
}
export function schedule(db: Store, r: Agreement, through: string, projection?: Context): Cycle[] {
  const scheduled =
    !!projection && r.state === 'Aguardando início' && !!r.scheduled && !!r.formal.validatedBy
  const startedOn = scheduled ? r.terms.start : r.startedOn
  if (!startedOn || !activeClient(db, r.companyId)) return []
  const history = events(db, r.id)
  if (scheduled) history.push({ day: startedOn, terms: r.terms, state: 'Ativo', details: {} })
  if (!history.length) return []
  const cycles: Cycle[] = []
  // O período fixa a âncora do mês. Uma troca de preço nunca reescreve o que já foi emitido.
  const starts = db.all<{ start: string; terms: string }>(
    'SELECT start,terms FROM periods WHERE contractId=? ORDER BY start',
    r.id,
  )
  const periods = starts.map((p) => ({ start: p.start, terms: JSON.parse(p.terms) as Terms }))
  if (scheduled) periods.push({ start: startedOn, terms: r.terms })
  if (projection) {
    let t = r.terms
    const planned = plannedChange(projection, r)
    const pendingRenewal = changes(projection, r).some(
      (v) =>
        v.kind === 'renewals' &&
        v.baseRevision === r.termRevision &&
        ['Rascunho', 'Em negociação', 'Aguardando aprovação', 'Aprovado', 'Assinado'].includes(v.state),
    )
    let auto = r.formal.autoAuthorized && !pendingRenewal
    if (
      planned &&
      planned.effective <= through &&
      (r.state === 'Ativo' || (planned.kind === 'renewals' && r.state === 'Vencido'))
    ) {
      t = planned.terms
      history.push({ day: planned.effective, terms: t, state: 'Ativo', details: {} })
      if (planned.kind === 'renewals') periods.push({ start: t.start, terms: t })
      auto = t.renewal === 'Automática'
    }
    if (
      auto &&
      t.end &&
      t.renewal === 'Automática' &&
      (scheduled || r.state === 'Ativo' || planned?.kind === 'renewals')
    ) {
      while (t.end < through && periods.length < 3600) {
        t = nextPeriod(t)
        periods.push({ start: t.start, terms: t })
        history.push({ day: t.start, state: 'Ativo', terms: t, details: {} })
      }
    }
    history.sort((a, b) => a.day.localeCompare(b.day))
  }
  for (const [index, p] of periods.entries()) {
    let cursor = p.start
    const stop = periods[index + 1]?.start
    const first = history.find((e) => e.state === 'Ativo')
    let anchor = cursor,
      step = 0,
      previous = 0
    while (cursor <= through && (!stop || cursor < stop)) {
      let e = history.findLast((h) => h.day <= cursor) ?? first
      if (!e) break
      const count = intervals[e.terms.interval] || 1
      if (previous !== count) {
        anchor = cursor
        step = 0
        previous = count
      }
      let next = monthsAfter(anchor, ++step * count)
      if (stop && next > stop) next = stop
      const at = cursor
      cursor = next
      if (next <= startedOn) continue
      let issue = at < startedOn ? startedOn : at
      if (issue > through || issue >= next) continue
      e = history.findLast((h) => h.day <= issue)
      if (!e) continue
      if (e.state === 'Suspenso' && e.details.mode !== 'Manter') {
        const returned = history.find(
          (h) => h.day > issue && h.day < next && h.day <= through && h.state === 'Ativo',
        )
        if (!returned) continue
        issue = returned.day
      }
      const latest = history.findLast((h) => h.day <= issue)
      if (!latest || !['Ativo', 'Suspenso'].includes(latest.state)) continue
      const t = latest.terms
      if (projection && !inScope(projection, r.companyId, t.units)) continue
      if ((t.end && issue > t.end) || t.mode === 'Avulso' || !intervals[t.interval]) continue
      const factor =
        e.state === 'Suspenso' && e.details.mode === 'Proporcional'
          ? daysBetween(issue, next) / daysBetween(at, next)
          : 1
      const original = Math.round(t.amount * factor),
        discount = Math.round(t.discount * factor)
      if (original <= discount) continue
      const due =
        t.firstDue && at === p.start && t.firstDue >= issue ? t.firstDue : recurringDue(t, issue)
      cycles.push({
        units: t.units,
        companyId: r.companyId,
        contractId: r.id,
        description: numberFor(r.id) + ' · ' + t.name,
        competence: at.slice(0, 7),
        issued: issue,
        due,
        original,
        discount,
        method: t.method,
      })
    }
  }
  return cycles
}
export function revenueSource(c: Context, through: string, contractId?: number) {
  const current = agreements(c, 'contract').filter(
    (r) =>
      (!contractId || r.id === contractId) &&
      (['Ativo', 'Suspenso', 'Aguardando início'].includes(r.state) ||
        (r.state === 'Vencido' && plannedChange(c, r)?.kind === 'renewals')),
  )
  return {
    mrr: current.reduce((s, r) => s + currentMRR(c.db, r), 0),
    cycles: current.flatMap((r) => schedule(c.db, r, through, c)),
  }
}
