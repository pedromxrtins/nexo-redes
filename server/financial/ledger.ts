import type { Cycle, Receivable, Receipt, FinancialStats, Movement } from '../../shared/finance.ts'
import { daysAfter, monthsAfter } from '../../shared/contracts.ts'
import { type Context, automated, inScope, can } from '../access/policy.ts'
import { eligible, pending } from '../access/reviews.ts'
import { requireValue, Failure } from '../store.ts'
import { linked, revenueSource } from '../contracts/service.ts'
import { record } from '../access/audit.ts'
export function movement(
  c: Context,
  id: number,
  event: string,
  cents: number,
  detail = '',
  receiptId?: number,
) {
  c.db.run(
    'INSERT INTO movements(receivableId,receiptId,at,userId,event,cents,detail) VALUES(?,?,?,?,?,?,?)',
    id,
    receiptId ?? null,
    Date.now(),
    c.actorId,
    event,
    cents,
    detail,
  )
  c.event = event
}
export function issue(c: Context, cycle: Cycle) {
  automated(c, 'automation.billing')
  const { companyId, contractId, competence, original, issued, due, discount, description, method } =
    cycle
  const source = 'cycle:' + contractId + ':' + competence
  const row = c.db.run(
    `INSERT INTO receivables(companyId,contractId,kind,source,description,competence,issued,due,original,discount,addition,method,notes,createdAt,units)
 VALUES(?,?,'Recorrente',?,?,?,?,?,?,?,0,?,'',?,?) ON CONFLICT DO NOTHING`,
    companyId,
    contractId,
    source,
    description,
    competence,
    issued,
    due,
    original,
    discount,
    method,
    Date.now(),
    JSON.stringify(cycle.units),
  )
  if (row.changes) {
    const id = Number(row.lastInsertRowid)
    movement(c, id, 'Gerou cobrança recorrente', original - discount)
    record(c, {
      companyId,
      contractId,
      units: cycle.units,
      following: { receivableId: id, competence, original, discount, due },
      event: 'Gerou cobrança recorrente',
    })
    return id
  }
}
export function invoiceAccessible(
  c: Context,
  row: { companyId: number; contractId: number | null; ticketId: number | null; units?: string },
) {
  if (!inScope(c, row.companyId, JSON.parse(row.units || '[]'))) return false
  if (row.contractId && !linked(c, row.contractId, row.companyId)) return false
  if (row.ticketId) {
    const u = c.db.one<{ unitId: number }>('SELECT unitId FROM tickets WHERE id=?', row.ticketId)
    if (!u || !inScope(c, row.companyId, [u.unitId])) return false
  }
  return true
}
export function ledger(c: Context, contractId?: number, companyId?: number) {
  const rows = c.db.all<Receivable & { units: string }>(
    `SELECT f.*,(SELECT name FROM catalog WHERE id=f.serviceId) AS serviceName,COALESCE((SELECT sum(cents) FROM receipts r WHERE r.receivableId=f.id AND reversedAt IS NULL),0) paid
 FROM receivables f WHERE (? IS NULL OR f.contractId=?) AND (? IS NULL OR f.companyId=?) ORDER BY due DESC,id DESC`,
    contractId ?? null,
    contractId ?? null,
    companyId ?? null,
    companyId ?? null,
  )
  return rows
    .filter((r) => invoiceAccessible(c, r))
    .map(({ units: _units, ...r }) => {
      r.balance = r.cancelled ? 0 : r.original + r.addition - r.discount - r.paid
      r.status = r.cancelled
        ? 'Cancelada'
        : !r.balance
          ? 'Paga'
          : r.due < c.day
            ? 'Vencida'
            : r.paid
              ? 'Parcial'
              : 'Em aberto'
      const d = c.db.one<{ id: number; reason: string; cents: number }>(
        "SELECT id,reason,cents FROM financial_discounts WHERE receivableId=? AND status='Pendente'",
        r.id,
      )
      if (d)
        r.pendingDiscount = {
          ...d,
          canVote:
            can(c, 'financial.discounts.approve') &&
            pending(c, 'financial:' + d.id).some((v) => eligible(c, v)),
        }
      return r
    })
}
export function receivable(c: Context, id: number) {
  const r = requireValue(ledger(c).find((r) => r.id === id))
  c.companyId = r.companyId
  c.contractId = r.contractId || undefined
  c.units = JSON.parse(c.db.one<{ units: string }>('SELECT units FROM receivables WHERE id=?', id)!.units)
  return r
}
export function receipts(c: Context, rows: Receivable[]) {
  const allowed = new Set(rows.map((r) => r.id))
  return c.db
    .all<Receipt>(
      `SELECT r.*,f.companyId,(SELECT max(id) FROM business_files WHERE domain='receipt' AND ownerId=r.id AND removed=0) proofId
 FROM receipts r JOIN receivables f ON f.id=r.receivableId ORDER BY day DESC,r.id DESC`,
    )
    .filter((r) => allowed.has(r.receivableId))
}
export function history(c: Context, id: number) {
  return c.db.all<Movement>('SELECT * FROM movements WHERE receivableId=? ORDER BY id DESC', id)
}
export function stats(c: Context, month: string, contractId?: number): FinancialStats {
  if (!/^(?:19|20|21)\d\d-(0[1-9]|1[0-2])$/.test(month))
    throw new Failure('Informe uma competência válida.')
  const issued = ledger(c, contractId)
  const all = issued.filter((r) => !r.cancelled)
  const charges = all.filter((r) => r.competence === month)
  const received = receipts(c, all)
    .filter((r) => !r.reversedAt && r.day.startsWith(month))
    .reduce((s, r) => s + r.cents, 0)
  const total = (rows: Receivable[]) => rows.reduce((s, r) => s + r.original + r.addition - r.discount, 0)
  const late = all.filter((r) => r.due < c.day && r.balance)
  const source = revenueSource(c, daysAfter(monthsAfter(month + '-01', 7), -1), contractId)
  const future = Array.from({ length: 6 }, (_, i) => {
    const m = monthsAfter(month + '-01', i + 1).slice(0, 7)
    const posted = total(all.filter((r) => r.competence === m))
    const projected = source.cycles
      .filter(
        (e) =>
          e.competence === m &&
          !issued.some(
            (r) => r.contractId === e.contractId && r.kind === 'Recorrente' && r.competence === m,
          ),
      )
      .reduce((s, r) => s + r.original - r.discount, 0)
    return { month: m, posted, projected, expected: posted + projected }
  })
  return {
    month,
    mrr: source.mrr,
    spot: total(charges.filter((r) => r.kind !== 'Recorrente')),
    expected: total(charges),
    received,
    outstanding: all.reduce((s, r) => s + r.balance, 0),
    overdue: late.reduce((s, r) => s + r.balance, 0),
    lateClients: [...new Set(late.map((r) => r.companyId))],
    future,
  }
}
