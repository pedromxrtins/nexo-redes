import {
  type Agreement,
  type Terms,
  type Kind,
  type State,
  type Change,
  type ChangeKind,
  mrr,
  daysAfter,
} from '../../shared/contracts.ts'
import {
  type VisibleTerms,
  type ContractRow,
  type Summary,
  type ViewChange,
  type ContractView,
  type ActionReview,
} from '../../shared/views.ts'
import { type Permission } from '../../shared/permissions.ts'
import { machineActions, canChange } from '../../shared/machine.ts'
import { operationKeys, keyFor } from '../../shared/commands.ts'
import { can, type Context, inScope, need } from '../access/policy.ts'
import { pending, eligible } from '../access/reviews.ts'
import { trail } from '../access/audit.ts'
import { agreements, contractRef, changeRef, changes } from './repository.ts'
import { documents } from './documents.ts'
import { currentMRR } from './billing.ts'
import { usage, relatedTickets } from './operations.ts'
import { ledger, stats } from '../financial/service.ts'
import { requireValue } from '../store.ts'

export const allowedToReadAmounts = (c: Context) => can(c, 'contracts.commercial.view')
export function serialized(c: Context, t: Terms): VisibleTerms {
  const s: VisibleTerms = { name: t.name, start: t.start, end: t.end, indefinite: t.indefinite }
  const commercial = allowedToReadAmounts(c)
  const internal = !c.access.external
  if (can(c, 'contracts.scope.view')) {
    Object.assign(s, {
      units: t.units,
      typeId: t.typeId,
      mode: t.mode,
      description: t.description,
      excluded: t.excluded,
      validThrough: t.validThrough,
    })
    if (internal) s.responsibleId = t.responsibleId
    else if (c.access.contractUnitIds)
      s.unitNames = Object.fromEntries(
        t.units.map((id) => [
          id,
          c.db.one<{ name: string }>('SELECT name FROM units WHERE id=?', id)?.name || '',
        ]),
      )
    if (commercial) {
      Object.assign(s, {
        conditions: t.conditions,
        clauses: t.clauses,
        renewal: t.renewal,
        renewalMonths: t.renewalMonths,
      })
      if (internal) s.internal = t.internal
    }
  }
  if (commercial) {
    const {
      amount,
      interval,
      dueDay,
      firstDue,
      method,
      adjustmentDate,
      adjustmentMonths,
      index,
      indexBps,
      criterion,
      discount,
      penaltyBps,
      interestBps,
      extraHour,
      extraVisit,
      travel,
      emergency,
    } = t
    Object.assign(s, {
      amount,
      interval,
      dueDay,
      firstDue,
      method,
      adjustmentDate,
      adjustmentMonths,
      index,
      indexBps,
      criterion,
      discount,
      penaltyBps,
      interestBps,
      extraHour,
      extraVisit,
      travel,
      emergency,
    })
  }
  const sla = can(c, 'contracts.sla.view')
  if (sla) s.slaMinutes = t.slaMinutes
  if (can(c, 'contracts.hours.view')) s.minutes = t.minutes
  if (can(c, 'contracts.visits.view')) s.visits = t.visits
  if (can(c, 'contracts.assets.view'))
    s.assets = t.assets.filter(
      (id) => !c.access.external || c.db.one('SELECT 1 FROM assets WHERE id=? AND shared=1', id),
    )
  if (!internal && c.access.contractUnitIds && s.assets) {
    const rows = c.db.all<{ id: number; name: string; kind: string; unitId: number }>(
      'SELECT id,name,kind,unitId FROM assets WHERE shared=1 AND id IN (SELECT value FROM json_each(?))',
      JSON.stringify(s.assets),
    )
    s.sharedAssets = Object.fromEntries(rows.map((v) => [v.id, v]))
  }
  if (can(c, 'contracts.services.view'))
    s.services = t.services.map(
      ({ serviceId, quantity, unit, limits, interval, slaMinutes, additional }) => ({
        serviceId,
        quantity,
        unit,
        limits,
        interval,
        name:
          c.db.one<{ name: string }>('SELECT name FROM catalog WHERE id=?', serviceId)?.name || 'Serviço',
        ...(sla ? { slaMinutes } : {}),
        ...(commercial ? { additional } : {}),
      }),
    )
  return s
}
export function row(c: Context, r: Agreement): ContractRow {
  const { id, companyId, kind, state, revision, version, updatedAt } = r
  const { name, start, end, indefinite, mode } = r.terms
  return {
    id,
    companyId,
    kind,
    state,
    name,
    revision,
    version,
    start,
    end,
    indefinite,
    mode,
    updatedAt,
    ...(!c.access.external ? { sourceId: r.sourceId, published: !!r.published } : {}),
    ...(allowedToReadAmounts(c)
      ? {
          amount: r.terms.amount,
          discount: r.terms.discount,
          monthly: mrr(r.terms),
          nextAdjustment: r.terms.adjustmentDate,
        }
      : {}),
  }
}
export function list(c: Context, kind: Kind, filter?: number) {
  const records = agreements(c, kind)
  return records.filter((r) => !filter || filter === r.companyId).map((r) => row(c, r))
}
function approvalsFor(c: Context, contracts: Agreement[]) {
  const items: Summary['decisions'] = []
  if (c.access.external) return items
  const refs = new Set(
    c.db
      .all<{
        ref: string
      }>("SELECT DISTINCT ref FROM reviews WHERE status='Pendente' AND ref NOT LIKE 'financial:%'")
      .map((r) => r.ref),
  )
  if (!refs.size) return items
  function add(r: Agreement, decisions: ActionReview[], changeId?: number) {
    for (const { id, allowed, category, at } of decisions)
      if (allowed)
        items.push({ id, recordId: r.id, kind: r.kind, name: r.terms.name, changeId, category, at })
  }
  if (can(c, 'contracts.view'))
    for (const r of contracts) {
      if (r.state === 'Aguardando aprovação' && allowedToReadAmounts(c) && refs.has(contractRef(r)))
        add(r, reviewView(c, contractRef(r)))
      if (
        c.db.one(
          "SELECT 1 FROM contract_changes WHERE contractId=? AND state='Aguardando aprovação'",
          r.id,
        )
      ) {
        for (const v of contractChanges(c, r)) if (refs.has(changeRef(v.id))) add(r, v.reviews, v.id)
      }
    }
  if (can(c, 'contracts.proposals.view') && allowedToReadAmounts(c)) {
    for (const r of agreements(c, 'proposal'))
      if (r.state === 'Aguardando aprovação' && refs.has(contractRef(r)))
        add(r, reviewView(c, contractRef(r)))
  }
  return items.sort((a, b) => a.at - b.at || a.id - b.id)
}
export function summary(c: Context): Summary {
  const rows = agreements(c, 'contract')
  const states: Record<string, number> = {}
  const near = (v: string) => !!v && v >= c.day && v <= daysAfter(c.day, 30)
  let expiring = 0,
    adjusting = 0,
    monthly = 0,
    lost = 0,
    renewed = 0,
    elapsed = 0
  for (const r of rows) {
    states[r.state] = (states[r.state] || 0) + 1
    if (['Ativo', 'Suspenso'].includes(r.state)) {
      if (near(r.terms.end)) expiring++
      if (near(r.terms.adjustmentDate)) adjusting++
    }
    monthly += currentMRR(c.db, r)
    if (r.state === 'Encerrado') lost += mrr(r.terms)
    const count = c.db.one<{ n: number }>('SELECT count(*) AS n FROM periods WHERE contractId=?', r.id)!.n
    renewed += Math.max(count - 1, 0)
    elapsed += Math.max(count - 1, 0) + Number(['Vencido', 'Encerrado'].includes(r.state))
  }
  return {
    decisions: approvalsFor(c, rows),
    count: rows.length,
    states,
    expiring,
    adjusting,
    renewalRate: elapsed ? Math.round((renewed * 1000) / elapsed) / 10 : 0,
    ...(can(c, 'contracts.dashboard.financial') && allowedToReadAmounts(c)
      ? { monthly, annual: monthly * 12, lost }
      : {}),
  }
}
export function reviewView(c: Context, ref: string): ActionReview[] {
  if (c.access.external) return []
  return pending(c, ref).map(({ rule, ...v }) => ({
    ...v,
    allowed: can(c, v.approverPermission) && eligible(c, { rule, ...v }),
    count: rule.count,
    mode: rule.mode,
    justification: rule.justification,
  }))
}
export function changeAccess(c: Context, kind: ChangeKind) {
  if (c.access.external) return false
  switch (kind) {
    case 'amendments':
      return can(c, 'contracts.amendments.list')
    case 'adjustments':
      return can(c, 'contracts.adjustments.view') && allowedToReadAmounts(c)
    case 'renewals':
      return can(c, 'contracts.renewals.view')
    case 'extra':
      return can(c, 'contracts.extra.view')
    case 'terminate':
      return (
        can(c, 'contracts.commercial.view') &&
        can(c, 'financial.receivables.view') &&
        can(c, 'contracts.financial.view')
      )
    default:
      return can(c, 'contracts.scope.view')
  }
}
function documentIds(c: Context, r: Agreement) {
  return new Set(
    can(c, 'contracts.documents.view') && can(c, 'contracts.documents.list')
      ? documents(c, r).map((f) => f.id)
      : [],
  )
}
export function contractTrail(c: Context, r: Agreement, detailed = false) {
  return trail(c, 'contract', r.id, detailed, documentIds(c, r))
}
export function changeView(c: Context, r: Agreement, v: Change, files: Set<number>): ViewChange {
  const { kind, state, author, createdAt, revision, signedOn, id, effective } = v
  const full = kind !== 'amendments' || can(c, 'contracts.amendments.view')
  const money = allowedToReadAmounts(c)
  const decision =
    canChange(r.state, kind) &&
    (money ||
      !(
        (kind === 'extra' && v.detail.amount) ||
        (kind === 'suspend' && v.detail.mode !== 'Manter') ||
        ['amendments', 'renewals', 'adjustments', 'terminate'].includes(kind)
      ))
  const reviews = full
    ? reviewView(c, changeRef(id)).map((rv) => ({ ...rv, allowed: rv.allowed && decision }))
    : []
  const allowed: Permission[] = []
  const add = (action: string) => allowed.push(keyFor(kind, action))
  if (full) {
    if (['Rascunho', 'Em negociação'].includes(state)) {
      add('update')
      add('submit')
      if (kind === 'renewals' && state === 'Rascunho') add('negotiate')
    }
    if (state === 'Aguardando aprovação') {
      for (const rv of reviews) if (rv.allowed) allowed.push(rv.approverPermission)
      if (
        ['amendments', 'adjustments', 'renewals'].includes(kind) &&
        reviews.some((rv) => rv.category === kind)
      )
        add('reject')
    }
    if (state === 'Aprovado' && ['amendments', 'renewals'].includes(kind)) add('sign')
    if (
      ['Assinado', 'Aprovado'].includes(state) &&
      ((['amendments', 'renewals'].includes(kind) && state === 'Assinado') ||
        (state === 'Aprovado' && !['extra', 'amendments', 'renewals'].includes(kind)))
    )
      add(['amendments', 'adjustments'].includes(kind) ? 'apply' : 'execute')
    if (
      ['amendments', 'adjustments', 'renewals'].includes(kind) &&
      !['Aplicado', 'Cancelado', 'Reprovado'].includes(state)
    )
      add('cancel')
    if (kind === 'terminate' && ['Aprovado', 'Aguardando aprovação'].includes(state))
      allowed.push('contracts.lifecycle.checklist')
    if (kind === 'amendments' && money && state !== 'Revisão necessária')
      allowed.push('contracts.amendments.export')
  }
  const ok = full && inScope(c, r.companyId, [...v.previous.units, ...v.terms.units])
  const financial = can(c, 'contracts.financial.view') && can(c, 'financial.receivables.view')
  const safe: Partial<Change['detail']> = {
    description: v.detail.description,
    effective: v.effective,
    returnDate: v.detail.returnDate,
    ...(can(c, 'contracts.services.view') ? { available: v.detail.available } : {}),
  }
  const detail = ok
    ? money
      ? {
          ...v.detail,
          ...(!financial ? { pending: undefined } : {}),
          documentId:
            v.detail.documentId && files.has(v.detail.documentId) ? v.detail.documentId : undefined,
          ticketId: can(c, 'contracts.tickets.view') ? v.detail.ticketId : undefined,
          available: can(c, 'contracts.services.view') ? v.detail.available : undefined,
        }
      : safe
    : {}
  return {
    id,
    kind,
    state,
    author,
    createdAt,
    revision,
    signedOn,
    effective,
    detail,
    reviews,
    ...(ok ? { previous: serialized(c, v.previous), terms: serialized(c, v.terms) } : {}),
    ...(ok && v.documentId && files.has(v.documentId) ? { documentId: v.documentId } : {}),
    actions: ok
      ? allowed.filter((k) => {
          if (!can(c, k) || (!decision && !k.endsWith('.cancel') && !k.endsWith('.export'))) return false
          if (
            k.endsWith('.export') &&
            (!can(c, 'contracts.scope.view') ||
              !can(c, 'contracts.sla.view') ||
              !can(c, 'contracts.services.view') ||
              !can(c, 'contracts.hours.view') ||
              !can(c, 'contracts.visits.view') ||
              !can(c, 'contracts.assets.view'))
          )
            return false
          if (
            k.endsWith('.sign') &&
            (!can(c, 'contracts.documents.view') || !can(c, 'contracts.documents.list'))
          )
            return false
          if (
            k.endsWith('.reject') &&
            !pending(c, changeRef(v.id)).some((rv) => rv.category === kind && eligible(c, rv))
          )
            return false
          if (
            k.endsWith('.submit') &&
            kind === 'renewals' &&
            r.terms.renewal === 'Nova negociação' &&
            state === 'Rascunho'
          )
            return false
          if (k.endsWith('.execute') && kind === 'terminate' && v.detail.checklist.length !== 10)
            return false
          if (['amendments', 'renewals', 'adjustments', 'terminate'].includes(kind) && !money)
            return false
          return true
        })
      : [],
  }
}
export function versionViews(c: Context, r: Agreement) {
  const rows = c.db.all<{ terms: string; state: State; at: number; version: number }>(
    'SELECT terms,state,at,version FROM terms_versions WHERE contractId=? ORDER BY revision DESC',
    r.id,
  )
  return rows.flatMap((v) => {
    const t = JSON.parse(v.terms) as Terms
    return inScope(c, r.companyId, t.units) ? [{ ...v, terms: serialized(c, t) }] : []
  })
}
export function contractChanges(c: Context, r: Agreement, kind?: ChangeKind) {
  const files = documentIds(c, r)
  return changes(c, r)
    .filter(
      (v) =>
        (!kind || v.kind === kind) &&
        changeAccess(c, v.kind) &&
        inScope(c, r.companyId, [...v.terms.units, ...v.previous.units]),
    )
    .map((v) => changeView(c, r, v, files))
}
export function readContract(c: Context, r: Agreement): ContractView {
  const external = c.access.external
  const money = allowedToReadAmounts(c)
  const reviews = reviewView(c, contractRef(r)).map((rv) => ({ ...rv, allowed: rv.allowed && money }))
  const full =
    money &&
    (
      [
        'contracts.scope.view',
        'contracts.services.view',
        'contracts.sla.view',
        'contracts.hours.view',
        'contracts.visits.view',
        'contracts.assets.view',
      ] as Permission[]
    ).every((k) => can(c, k))
  const files = documentIds(c, r)
  const evidence = can(c, 'contracts.documents.view') && can(c, 'contracts.documents.list')
  const actions = machineActions(r.kind, r.state).filter((k) => {
    if (k.endsWith('.execute')) return false
    if (k === 'contracts.duplicate' && !can(c, 'contracts.create')) return false
    if (k === 'contracts.proposals.convert' && !can(c, 'contracts.create')) return false
    if (k === 'contracts.formalization.import' && (!can(c, 'contracts.lifecycle.activate') || !evidence))
      return false
    if (k === 'contracts.lifecycle.return' && r.formal.documentId) return false
    if (
      (k === 'contracts.lifecycle.reject' || k === 'contracts.proposals.reject') &&
      !pending(c, contractRef(r)).some(
        (rv) => (rv.category === 'contracts' || rv.category === 'proposals') && eligible(c, rv),
      )
    )
      return false
    if (
      k === 'contracts.delete_draft' &&
      (r.sourceId ||
        Object.keys(r.formal).length ||
        c.db.one(
          "SELECT 1 FROM business_files WHERE ownerId=? AND domain='contract' AND removed=0",
          r.id,
        ))
    )
      return false
    if (
      (k === 'contracts.formalization.signature.validate' || k === 'contracts.formalization.import') &&
      r.terms.start > c.day &&
      !can(c, 'contracts.lifecycle.schedule')
    )
      return false
    if (k === 'contracts.formalization.signature.register' && !evidence) return false
    if (
      [
        'contracts.duplicate',
        'contracts.proposals.send',
        'contracts.proposals.convert',
        'contracts.formalization.prepare',
        'contracts.formalization.generate',
        'contracts.formalization.import',
      ].includes(k) &&
      !full
    )
      return false
    if (k.endsWith('.approve')) return reviews.some((rv) => rv.allowed && rv.approverPermission === k)
    if (k.endsWith('.reject') && k.includes('signature'))
      return !!r.formal.documentId && files.has(r.formal.documentId)
    if (k === 'contracts.formalization.generate')
      return r.formal.prepared !== undefined && !r.formal.documentId && !r.formal.signatureRequested
    if (k === 'contracts.formalization.submit')
      return !!r.formal.generated && !r.formal.signatureRequested
    if (k === 'contracts.formalization.prepare')
      return !r.formal.documentId && !r.formal.signatureRequested
    if (k === 'contracts.formalization.signature.register')
      return !!r.formal.signatureRequested && !r.formal.documentId
    if (k === 'contracts.formalization.signature.validate')
      return !!r.formal.documentId && files.has(r.formal.documentId)
    if (k === 'contracts.lifecycle.activate') return r.terms.start <= c.day
    if (k === 'contracts.lifecycle.schedule') return r.terms.start > c.day
    return true
  })
  for (const v of reviews)
    if (v.allowed && !actions.includes(v.approverPermission)) actions.push(v.approverPermission)
  const model: ContractView = {
    ...row(c, r),
    terms: serialized(c, r.terms),
    scheduled: !!r.scheduled,
    startedOn: r.startedOn,
    finishedOn: r.finishedOn,
    actions: [],
    reviews,
    changes: [],
  }
  if (!external && money)
    model.formal = {
      ...r.formal,
      ...(r.formal.documentId && !files.has(r.formal.documentId)
        ? { signers: undefined, signedOn: undefined, signatureUser: undefined, importReason: undefined }
        : {}),
      documentId: r.formal.documentId && files.has(r.formal.documentId) ? r.formal.documentId : undefined,
      generated: r.formal.generated && files.has(r.formal.generated) ? r.formal.generated : undefined,
    }
  if (!external && can(c, 'contracts.history.view')) {
    model.history = trail(c, 'contract', r.id, false, files)
    model.versions = versionViews(c, r)
    model.periods = c.db
      .all<{
        start: string
        end: string
        automatic: number
        terms: string
        documentId: number | null
      }>(
        'SELECT start,end,automatic,terms,documentId FROM periods WHERE contractId=? ORDER BY start DESC',
        r.id,
      )
      .flatMap((p) => {
        const t = JSON.parse(p.terms)
        return inScope(c, r.companyId, t.units)
          ? [
              {
                ...p,
                automatic: !!p.automatic,
                terms: serialized(c, t),
                documentId: p.documentId && files.has(p.documentId) ? p.documentId : undefined,
              },
            ]
          : []
      })
  }
  if (can(c, 'contracts.audit.view') && !external) model.audit = trail(c, 'contract', r.id, true, files)
  if (r.kind === 'proposal') {
    if (full) actions.push('contracts.proposals.export')
  } else {
    if (can(c, 'contracts.documents.list')) model.documents = documents(c, r)
    if (can(c, 'contracts.assets.view')) {
      model.covered = model.terms.assets || []
      if (!external)
        model.uncovered = c.db
          .all<{ id: number }>(
            'SELECT id FROM assets WHERE unitId IN (SELECT value FROM json_each(?))',
            JSON.stringify(r.terms.units),
          )
          .map((a) => a.id)
          .filter((id) => !model.covered!.includes(id))
    }
    if (!external) {
      if (can(c, 'contracts.hours.view')) model.hours = usage(c, r, 'hours')
      if (can(c, 'contracts.visits.view')) model.visits = usage(c, r, 'visits')
      if (can(c, 'contracts.tickets.view'))
        model.tickets = relatedTickets(c, r).map((t) =>
          can(c, 'contracts.sla.view') ? t : { id: t.id, title: t.title, status: t.status },
        )
      if (money && can(c, 'contracts.financial.view') && can(c, 'financial.receivables.view')) {
        model.invoices = ledger(c, r.id)
        if (can(c, 'contracts.financial.forecast') && can(c, 'financial.reports.view'))
          model.forecast = stats(c, c.day.slice(0, 7), r.id)
      }
      model.changes = contractChanges(c, r)
      if (r.state === 'Suspenso' && can(c, 'contracts.services.view'))
        model.available =
          changes(c, r).find((v) => v.kind === 'suspend' && v.state === 'Aplicado')?.detail.available ||
          []
      if (r.state === 'Ativo' || model.available?.length)
        actions.push(
          ...operationKeys.filter((k) =>
            can(
              c,
              k.includes('hours')
                ? 'contracts.hours.view'
                : k.includes('visits')
                  ? 'contracts.visits.view'
                  : 'contracts.tickets.view',
            ),
          ),
        )
      if (r.state === 'Ativo') {
        if (money && can(c, 'contracts.amendments.view') && can(c, 'contracts.amendments.list'))
          actions.push('contracts.amendments.create')
        if (money && r.terms.mode !== 'Avulso' && can(c, 'contracts.adjustments.view'))
          actions.push('contracts.adjustments.simulate', 'contracts.adjustments.create')
        if (can(c, 'contracts.scope.view')) actions.push('contracts.lifecycle.suspend.request')
        actions.push('contracts.extra.request')
      }
      if (r.state === 'Suspenso' && can(c, 'contracts.scope.view'))
        actions.push('contracts.lifecycle.reactivate.request')
      if (
        ['Ativo', 'Vencido'].includes(r.state) &&
        money &&
        r.terms.end &&
        r.terms.renewal !== 'Sem renovação'
      )
        actions.push('contracts.renewals.create')
      if (['Ativo', 'Suspenso', 'Vencido'].includes(r.state) && model.invoices && evidence)
        actions.push('contracts.lifecycle.terminate.request')
    }
  }
  model.actions = actions.filter(
    (k) =>
      can(c, k) && (!k.match(/formali|proposal|\.submit|\.approve|\.duplicate|\.update_draft/) || money),
  )
  return model
}
export function getSingleChange(c: Context, r: Agreement, id: number) {
  need(c, 'contracts.amendments.view')
  return requireValue(contractChanges(c, r, 'amendments').find((v) => v.id === id))
}
