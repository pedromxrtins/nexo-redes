import { canChange } from '../../shared/machine.ts'
import {
  type Agreement,
  type Change,
  type ChangeKind,
  type ChangeInput,
  type Terms,
  type Category,
  changeLabel,
  changeSchema,
  closure,
  monthsAfter,
  daysAfter,
  mrr,
  negotiatedRate,
  intervals,
} from '../../shared/contracts.ts'
import type { Permission } from '../../shared/permissions.ts'
import { assertBusiness, assertVersion, automated, need, scope, type Context } from '../access/policy.ts'
import { requireValue, denied } from '../store.ts'
import { abandon, requestReview, pending, vote } from '../access/reviews.ts'
import { type ActionData, ready, requireEdit, validateLinks, input } from './validation.ts'
import {
  plannedChange,
  supersede,
  changes,
  changeById,
  changeRef,
  update,
  period,
  effect,
  lockDocument,
  move,
  agreement,
} from './repository.ts'
import { bill, reviewConditions } from './lifecycle.ts'
import { ledger } from '../financial/service.ts'
import { ticketForContract } from './operations.ts'
const mutable = ['Rascunho', 'Em negociação']
export function impact(t: Terms, v: ChangeInput) {
  const next =
    v.index === 'Valor negociado'
      ? v.negotiated
      : Number((BigInt(t.amount) * BigInt(10000 + v.percent) + 5000n) / 10000n)
  assertBusiness(
    next > t.discount && next <= 999999999999 && t.amount > 0,
    'O novo valor líquido precisa ser positivo e respeitar o limite de cadastro.',
    400,
  )
  const percent = v.index === 'Valor negociado' ? negotiatedRate(t.amount, next) : v.percent
  const monthlyDifference = mrr({ ...t, amount: next }) - mrr(t)
  return {
    current: t.amount,
    percent,
    next,
    monthlyDifference,
    annualDifference: monthlyDifference * 12,
    effective: v.effective,
  }
}
function requireState(r: Agreement, kind: ChangeKind) {
  assertBusiness(canChange(r.state, kind), 'Operação incompatível com a situação deste contrato.')
}
function editable(c: Context, kind: ChangeKind) {
  if (kind === 'adjustments') need(c, 'contracts.commercial.view', 'contracts.adjustments.view')
  if (kind === 'amendments') need(c, 'contracts.commercial.view', 'contracts.amendments.view')
  if (kind === 'renewals') need(c, 'contracts.commercial.view', 'contracts.renewals.view')
  if (kind === 'terminate')
    need(c, 'contracts.commercial.view', 'contracts.financial.view', 'financial.receivables.view')
}
function build(c: Context, r: Agreement, kind: ChangeKind, d: ActionData, old?: Change) {
  requireState(r, kind)
  editable(c, kind)
  const v = requireValue(d.change, 'Preencha os dados da solicitação.', 400)
  const { terms, ...detail } = v
  const initial = r.terms
  const previous = old?.terms || initial
  let result = initial
  assertBusiness(detail.reason && detail.description, 'Informe a descrição e a justificativa.', 400)
  assertBusiness(detail.effective, 'Informe a data de vigência.', 400)
  assertBusiness(detail.effective >= c.day, 'A vigência não pode ser retroativa.', 400)
  if (!['renewals', 'terminate'].includes(kind) && initial.end)
    assertBusiness(detail.effective <= initial.end, 'Data fora da vigência.', 400)
  if (!['amendments', 'renewals'].includes(kind) && terms) denied()
  if (
    kind !== 'terminate' &&
    (detail.documentId ||
      detail.noticeDays ||
      detail.requestedOn ||
      detail.penalty ||
      detail.pending ||
      detail.waive ||
      detail.checklist.length)
  )
    denied()
  if (kind !== 'adjustments' && (detail.negotiated || detail.percent)) denied()
  if (kind !== 'extra' && (detail.ticketId || detail.amount)) denied()
  if (kind !== 'suspend' && (detail.available.length || detail.returnDate)) denied()
  if (kind !== 'reactivate' && detail.regularized) denied()
  if (detail.available.length) need(c, 'contracts.services.view')
  if (detail.ticketId) need(c, 'contracts.tickets.view')
  if (kind === 'amendments' || kind === 'renewals') {
    result = requireValue(terms, 'Defina as novas condições.', 400)
    requireEdit(c, result, previous)
    validateLinks(c, r.companyId, result, initial)
    scope(c, r.companyId, [...new Set([...result.units, ...initial.units])])
    if (kind === 'amendments') {
      assertBusiness(initial.start === result.start, 'Preserve a data inicial do período em andamento.')
      assertBusiness(!result.end || result.end >= detail.effective, 'Vigência do aditivo inválida.')
      assertBusiness(
        JSON.stringify(initial) !== JSON.stringify(result),
        'Nenhuma alteração foi informada.',
      )
    } else {
      assertBusiness(
        initial.end && initial.renewal !== 'Sem renovação',
        'Este contrato não prevê renovação.',
      )
      assertBusiness(
        result.start > initial.end && detail.effective === result.start,
        'Inicie o novo período após o término da vigência anterior.',
      )
      if (r.state === 'Ativo')
        assertBusiness(
          result.start === daysAfter(initial.end, 1),
          'O novo período deve começar no dia seguinte ao período atual.',
        )
    }
    ready(c, { ...r, terms: result }, false, detail.effective)
  } else if (kind === 'adjustments') {
    assertBusiness(
      intervals[initial.interval] && initial.mode !== 'Avulso',
      'Reajuste exige contrato recorrente.',
    )
    if (initial.adjustmentDate)
      assertBusiness(
        detail.effective >= initial.adjustmentDate,
        'A data está antes da data-base de reajuste.',
      )
    if (detail.index === 'Outro')
      assertBusiness(detail.observations, 'Descreva o critério de reajuste.', 400)
    const simulation = impact(initial, v)
    assertBusiness(initial.amount !== simulation.next, 'O valor não foi alterado.')
    result = {
      ...initial,
      amount: simulation.next,
      index: detail.index,
      indexBps: detail.index === 'Valor negociado' ? 0 : simulation.percent,
      adjustmentDate: monthsAfter(detail.effective, initial.adjustmentMonths),
    }
  } else if (kind === 'suspend') {
    assertBusiness(
      !detail.returnDate || detail.returnDate > detail.effective,
      'O retorno deve ser posterior à suspensão.',
      400,
    )
    assertBusiness(
      detail.available.every((id) => initial.services.some((s) => s.serviceId === id)),
      'Há um serviço fora do escopo.',
      400,
    )
    if (detail.mode !== 'Manter') need(c, 'contracts.commercial.view')
  } else if (kind === 'reactivate') {
    assertBusiness(detail.regularized, 'Confirme a regularização da suspensão.', 400)
    const suspension = changes(c, r).find((row) => row.kind === 'suspend' && row.state === 'Aplicado')
    assertBusiness(
      suspension && suspension.effective <= detail.effective,
      'A reativação deve ocorrer após a suspensão.',
    )
    ready(c, r, true, detail.effective)
  } else if (kind === 'terminate') {
    assertBusiness(
      detail.requestedOn &&
        detail.requestedOn <= c.day &&
        daysAfter(detail.requestedOn, detail.noticeDays) <= detail.effective,
      'Confira a solicitação e o prazo de aviso prévio.',
      400,
    )
    if (detail.waive) {
      need(c, 'contracts.commercial.penalty.request')
      assertBusiness(detail.penalty > 0, 'Informe a multa antes de solicitar isenção.')
    }
    detail.pending = ledger(c, r.id).reduce((total, row) => total + row.balance, 0)
    assertBusiness(detail.documentId, 'Anexe o documento de encerramento.', 400)
    need(c, 'contracts.documents.view')
    lockDocument(c, r, detail.documentId, 'Encerramento')
    detail.checklist = []
  } else if (kind === 'extra') {
    if (detail.amount) need(c, 'contracts.commercial.view', 'contracts.commercial.extra.update')
    if (detail.ticketId) ticketForContract(c, r, detail.ticketId)
  }
  scope(c, r.companyId, [...new Set([...initial.units, ...result.units, ...(old?.terms.units || [])])])
  return { detail, result }
}
function storeChange(c: Context, r: Agreement, kind: ChangeKind, d: ActionData, old?: Change) {
  const { detail, result } = build(c, r, kind, d, old)
  c.reason = detail.reason
  if (!old && !['extra', 'amendments'].includes(kind))
    assertBusiness(
      !changes(c, r).some(
        (v) =>
          v.kind === kind &&
          !['Aplicado', 'Reprovado', 'Cancelado', 'Revisão necessária'].includes(v.state),
      ),
      'Já existe uma solicitação em andamento.',
    )
  const stamp = Date.now()
  const immediate = ['suspend', 'reactivate', 'terminate', 'extra'].includes(kind)
  const state = immediate ? 'Aguardando aprovação' : 'Rascunho'
  const id =
    old?.id ??
    c.db.add(
      `INSERT INTO contract_changes(contractId,kind,state,baseRevision,previous,terms,detail,effective,author,createdAt,updatedAt,documentId)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`,
      r.id,
      kind,
      state,
      r.termRevision,
      JSON.stringify(r.terms),
      JSON.stringify(result),
      JSON.stringify(detail),
      detail.effective,
      c.actorId,
      stamp,
      stamp,
      detail.documentId,
    )
  if (old) {
    assertBusiness(mutable.includes(old.state), 'Somente rascunhos podem receber alterações.')
    c.db.run(
      'UPDATE contract_changes SET terms=?,detail=?,effective=?,updatedAt=?,revision=revision+1,author=? WHERE id=?',
      JSON.stringify(result),
      JSON.stringify(detail),
      detail.effective,
      stamp,
      c.actorId,
      id,
    )
  }
  const ref = changeRef(id)
  if (immediate) {
    requestReview(c, ref, kind, c.actorId!, detail.penalty || detail.amount || r.terms.amount)
    if (detail.waive) requestReview(c, ref, 'waiver', c.actorId!, detail.penalty)
  }
  c.event = (old ? 'Atualizou ' : 'Criou ') + changeLabel[kind].toLowerCase()
  c.previous = old?.terms || r.terms
  c.following = { id, kind, detail, terms: result, state }
  return { id, state }
}
export function changeState(
  c: Context,
  v: Change,
  state: string,
  patch: Partial<Pick<Change, 'signedOn' | 'documentId' | 'detail'>> = {},
) {
  const next = { ...v, ...patch, state }
  c.db.run(
    'UPDATE contract_changes SET state=?,signedOn=?,documentId=?,detail=?,updatedAt=?,revision=revision+1 WHERE id=?',
    state,
    next.signedOn,
    next.documentId,
    JSON.stringify(next.detail),
    Date.now(),
    v.id,
  )
  c.previous = { id: v.id, state: v.state, terms: v.previous, detail: v.detail }
  c.following = { id: v.id, state, terms: v.terms, detail: next.detail, documentId: next.documentId }
  return { id: v.id, state }
}
function finalReview(
  c: Context,
  r: Agreement,
  v: Change,
  category: Category,
  d: ActionData,
  reject: boolean,
) {
  assertBusiness(v.state === 'Aguardando aprovação', 'A solicitação não aguarda aprovação.')
  const ref = changeRef(v.id)
  const isMain = category === v.kind
  if (reject && isMain)
    assertBusiness(
      pending(c, ref).some((x) => x.category === category),
      'Não há decisão de aprovação pendente.',
    )
  if (!vote(c, ref, category, !reject)) return { id: v.id, state: v.state }
  if (reject) {
    abandon(c, ref)
    return changeState(c, v, 'Reprovado')
  }
  if (pending(c, ref).length) return { id: v.id, state: v.state }
  if (v.kind === 'renewals' || v.kind === 'amendments' || v.kind === 'adjustments')
    validateLinks(c, r.companyId, v.terms, r.terms)
  scope(c, r.companyId, [...new Set([...v.previous.units, ...v.terms.units])])
  c.reason = d.reason
  return changeState(c, v, 'Aprovado')
}
export function applyChange(c: Context, r: Agreement, v: Change) {
  requireState(r, v.kind)
  const kind = v.kind
  if (c.service) {
    if (kind === 'adjustments') automated(c, 'automation.adjustments')
    else if (kind === 'amendments') automated(c, 'automation.amendments')
    else if (kind === 'renewals') automated(c, 'automation.renewals')
    else denied()
  }
  assertVersion(r.termRevision, v.baseRevision)
  assertBusiness(!pending(c, changeRef(v.id)).length, 'Existem aprovações pendentes.')
  assertBusiness(v.effective <= c.day, 'A vigência ainda não começou.')
  const signed = kind === 'amendments' || kind === 'renewals'
  assertBusiness(
    signed ? v.state === 'Assinado' && v.documentId && v.signedOn : v.state === 'Aprovado',
    'Falta aprovação ou formalização desta operação.',
  )
  if (!['suspend', 'reactivate', 'terminate', 'renewals', 'amendments', 'adjustments'].includes(kind))
    return denied()
  const effective = v.effective
  let next: Agreement
  if (kind === 'amendments' || kind === 'renewals' || kind === 'adjustments') {
    assertBusiness(
      plannedChange(c, r)?.id === v.id,
      'Há outra alteração aprovada com vigência anterior. Confira as solicitações antes de aplicar.',
    )
    if (signed)
      assertBusiness(
        c.db.one(
          "SELECT 1 FROM business_files WHERE domain='contract' AND ownerId=? AND id=? AND locked=1 AND removed=0",
          r.id,
          v.documentId,
        ),
        'Não foi possível validar o comprovante da formalização.',
      )
    const renewal = kind === 'renewals'
    const formal = {
      ...r.formal,
      autoAuthorized: v.terms.renewal === 'Automática',
      ...(renewal ? { documentId: v.documentId!, signedOn: v.signedOn } : {}),
    }
    ready(c, { ...r, terms: v.terms, formal }, true)
    const state = renewal ? move(r, 'contracts.renewals.execute') : r.state
    next = update(
      c,
      r,
      { terms: v.terms, state, formal, version: r.version + 1 },
      'Aplicou ' + changeLabel[kind].toLowerCase(),
    )
    if (renewal) period(c, next, v.documentId!)
  } else if (kind === 'suspend') {
    next = update(c, r, { state: move(r, 'contracts.lifecycle.suspend.execute') }, 'Efetivou a suspensão')
  } else if (kind === 'reactivate') {
    assertBusiness(v.detail.regularized, 'Regularização ausente.')
    ready(c, r, true)
    next = update(
      c,
      r,
      { state: move(r, 'contracts.lifecycle.reactivate.execute') },
      'Reativou o contrato',
    )
  } else {
    assertBusiness(
      v.documentId && closure.every((_, i) => v.detail.checklist.includes(i)),
      'Conclua todas as verificações do encerramento.',
    )
    next = update(
      c,
      r,
      { state: move(r, 'contracts.lifecycle.terminate.execute'), finishedOn: effective },
      'Encerrou o contrato',
    )
    for (const other of changes(c, r))
      if (
        other.id !== v.id &&
        !['Aplicado', 'Reprovado', 'Cancelado', 'Revisão necessária'].includes(other.state)
      ) {
        abandon(c, changeRef(other.id))
        c.db.run("UPDATE contract_changes SET state='Cancelado',revision=revision+1 WHERE id=?", other.id)
      }
  }
  effect(c, next, effective, { ...v.detail, changeId: v.id })
  const result = changeState(c, v, 'Aplicado')
  c.previous = { contractState: r.state, change: c.previous }
  c.following = { contractState: next.state, change: c.following }
  if (next.termRevision !== r.termRevision) supersede(c, next)
  if (next.state === 'Ativo') bill(c, next)
  c.reason = c.reason || v.detail.reason
  return result
}
export function changeAction(c: Context, id: number, key: Permission, body: unknown) {
  const d = input.parse(body)
  const r = agreement(c, id)
  assertVersion(r.revision, d.revision)
  c.reason = d.reason
  const parts = key.split('.')
  const kind = (parts[1] === 'lifecycle' ? parts[2] : parts[1]) as ChangeKind
  const action = parts.at(-1)!
  if (action === 'simulate') {
    editable(c, kind)
    requireState(r, 'adjustments')
    assertBusiness(
      intervals[r.terms.interval] && r.terms.mode !== 'Avulso',
      'Reajuste exige contrato recorrente.',
    )
    return impact(r.terms, changeSchema.parse(d.change))
  }
  if (action === 'create' || action === 'request') return storeChange(c, r, kind, d)
  const v = changeById(c, r, requireValue(d.changeId, 'Escolha uma solicitação.', 400), d.changeRevision)
  const category =
    key === 'contracts.commercial.discount.approve'
      ? 'discount'
      : key === 'contracts.commercial.penalty.waive'
        ? 'waiver'
        : key === 'contracts.commercial.value.approve'
          ? 'value'
          : undefined
  if (
    v.kind === 'terminate' ||
    v.kind === 'amendments' ||
    v.kind === 'renewals' ||
    v.kind === 'adjustments'
  )
    editable(c, v.kind)
  if ((v.kind === 'extra' && v.detail.amount) || (v.kind === 'suspend' && v.detail.mode !== 'Manter'))
    need(c, 'contracts.commercial.view')
  if (category) {
    requireState(r, v.kind)
    assertVersion(r.termRevision, v.baseRevision)
    need(c, 'contracts.commercial.view')
    return finalReview(c, r, v, category, d, !!d.reject)
  }
  if (key === 'contracts.lifecycle.checklist') {
    assertVersion(r.termRevision, v.baseRevision)
    assertBusiness(
      v.kind === 'terminate' && ['Aguardando aprovação', 'Aprovado'].includes(v.state),
      'Encerramento indisponível.',
    )
    const checklist = [...new Set(requireValue(d.checklist, 'Informe as verificações.', 400))]
    return changeState(c, v, v.state, { detail: { ...v.detail, checklist } })
  }
  assertBusiness(kind === v.kind, 'A solicitação pertence a outro fluxo.')
  if (action === 'cancel') {
    assertBusiness(
      !['Aplicado', 'Cancelado', 'Reprovado'].includes(v.state) && d.reason,
      'Não é possível cancelar esta solicitação sem justificativa.',
    )
    abandon(c, changeRef(v.id))
    return changeState(c, v, 'Cancelado')
  }
  requireState(r, kind)
  assertVersion(r.termRevision, v.baseRevision)
  if (action === 'negotiate') {
    assertBusiness(v.state === 'Rascunho', 'Renovação indisponível.')
    return changeState(c, v, 'Em negociação')
  }
  if (action === 'update') return storeChange(c, r, kind, d, v)
  if (action === 'submit') {
    editable(c, kind)
    assertBusiness(mutable.includes(v.state), 'A solicitação já foi encaminhada.')
    if (kind === 'renewals' && r.terms.renewal === 'Nova negociação')
      assertBusiness(v.state === 'Em negociação', 'Registre a negociação da renovação.')
    reviewConditions(c, r, v.terms, changeRef(v.id), v.author, kind)
    return changeState(c, v, 'Aguardando aprovação')
  }
  if (action === 'reject' || action === 'approve') {
    if (['amendments', 'renewals', 'adjustments', 'terminate'].includes(kind))
      need(c, 'contracts.commercial.view')
    if (d.reject && ['amendments', 'renewals', 'adjustments'].includes(kind))
      need(c, ('contracts.' + kind + '.reject') as Permission)
    return finalReview(c, r, v, kind, d, action === 'reject' || !!d.reject)
  }
  if (action === 'sign') {
    need(c, 'contracts.documents.view')
    assertBusiness(
      v.state === 'Aprovado' && d.signedOn && d.signedOn <= c.day && d.documentId,
      'Informe data e documento após a aprovação.',
      400,
    )
    lockDocument(c, r, d.documentId, kind === 'amendments' ? 'Aditivo' : 'Renovação')
    return changeState(c, v, 'Assinado', { documentId: d.documentId, signedOn: d.signedOn })
  }
  if (action === 'execute' || action === 'apply') return applyChange(c, r, v)
  return denied()
}
