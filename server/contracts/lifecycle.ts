import type { Agreement, Kind, Terms, Signature, Category } from '../../shared/contracts.ts'
import { type Permission } from '../../shared/permissions.ts'
import { type MachineKey } from '../../shared/machine.ts'
import { userById } from '../auth.ts'
import {
  type Context,
  need,
  resolveAccess,
  can,
  inScope,
  assertBusiness,
  assertVersion,
  automated,
} from '../access/policy.ts'
import { record } from '../access/audit.ts'
import { requestReview, abandon, pending, vote, reviews } from '../access/reviews.ts'
import { requireValue, denied } from '../store.ts'
import { input, creation, type ActionData, ready, requireEdit, validateLinks } from './validation.ts'
import {
  agreement,
  contractRef,
  create,
  update,
  byId,
  move,
  lockDocument,
  period,
  effect,
  changes,
} from './repository.ts'
import { catalog } from './settings.ts'
import { routine } from '../core/service.ts'
import { schedule } from './billing.ts'
import { issue } from '../financial/service.ts'
export function bill(c: Context, r: Agreement) {
  const b = c.service === 'automation.billing' ? c : routine(c.db, c.day, 'automation.billing')
  b.units = r.terms.units
  const cycles = schedule(c.db, r, c.day)
  let added = 0
  for (const cycle of cycles) if (issue(b, cycle)) added++
  return added
}
function reviewConditions(
  c: Context,
  r: Agreement,
  t: Terms,
  ref: string,
  author: number,
  category: Category,
) {
  requestReview(c, ref, category, author, t.amount, t.discount)
  if (t.discount) requestReview(c, ref, 'discount', author, t.amount, t.discount)
  const original =
    category === 'contracts' || category === 'proposals'
      ? c.db.one<{ amount: number }>(
          "SELECT json_extract(terms,'$.amount') AS amount FROM terms_versions WHERE contractId=? ORDER BY revision LIMIT 1",
          r.id,
        )?.amount
      : r.terms.amount
  if (t.amount !== original) requestReview(c, ref, 'value', author, t.amount, t.discount)
}
export { reviewConditions }
export function newRecord(c: Context, kind: Kind, body: unknown) {
  const { companyId, terms } = creation.parse(body)
  requireEdit(c, terms)
  validateLinks(c, companyId, terms)
  return { id: create(c, kind, companyId, terms).id }
}
export function activate(c: Context, r: Agreement) {
  if (c.service) automated(c, 'automation.activate')
  else need(c, 'contracts.lifecycle.activate')
  const state = move(r, c.service ? 'automation.activate' : 'contracts.lifecycle.activate')
  assertBusiness(r.terms.start <= c.day, 'A vigência ainda não começou. Programe a ativação.')
  ready(c, r, true)
  const startedOn = r.formal.imported ? c.day : r.terms.start
  const next = update(
    c,
    r,
    { state, startedOn, scheduled: 0 },
    c.service ? 'Ativou na data programada' : 'Ativou o contrato',
  )
  effect(c, next, startedOn)
  period(c, next, next.formal.documentId)
  bill(c, next)
  return next
}
export function approvalStep(c: Context, r: Agreement, key: Permission, d: ActionData) {
  const ref = contractRef(r)
  if (d.reject) denied()
  const primary = r.kind === 'contract' ? 'contracts' : 'proposals'
  const category: Category =
    key === 'contracts.commercial.discount.approve'
      ? 'discount'
      : key === 'contracts.commercial.value.approve'
        ? 'value'
        : primary
  assertBusiness(r.state === 'Aguardando aprovação', 'Não há uma aprovação em andamento.')
  need(c, 'contracts.commercial.view')
  if (!vote(c, ref, category)) return r
  if (pending(c, ref).length) return r
  ready(c, r)
  const state = move(
    r,
    r.kind === 'contract' ? 'contracts.lifecycle.approve' : 'contracts.proposals.approve',
  )
  const finalVote = reviews(c, ref)
    .findLast((v) => v.category === primary && v.status === 'Aprovada')
    ?.votes.at(-1)
  assertBusiness(finalVote, 'A decisão principal não foi registrada.')
  const formal = {
    approvedBy: finalVote,
    approvedAt: Date.now(),
    autoAuthorized: r.terms.renewal === 'Automática',
  }
  return update(c, r, { state, formal }, 'Concluiu as aprovações comerciais')
}
export function visibleCommercialDocument(c: Context) {
  need(
    c,
    'contracts.commercial.view',
    'contracts.scope.view',
    'contracts.services.view',
    'contracts.sla.view',
    'contracts.hours.view',
    'contracts.visits.view',
    'contracts.assets.view',
  )
}
function signedEvidence(c: Context, r: Agreement, d: ActionData): Signature {
  const id = requireValue(d.documentId, 'Anexe e selecione o contrato assinado.', 400)
  const signers = requireValue(d.signers, 'Indique os responsáveis pela assinatura.', 400)
  const signedOn = requireValue(d.signedOn, 'Informe a data de assinatura.', 400)
  assertBusiness(signedOn <= c.day, 'A data de assinatura está no futuro.', 400)
  lockDocument(c, r, id, true)
  return { ...r.formal, signers, signedOn, documentId: id, signatureUser: c.actorId! }
}
function revise(c: Context, r: Agreement, next: Terms, key: MachineKey) {
  const state = move(r, key)
  requireEdit(c, next, r.terms)
  validateLinks(c, r.companyId, next, r.terms)
  if (r.kind === 'proposal' && r.published)
    assertBusiness(key === 'contracts.proposals.version', 'Crie uma nova versão antes de editar.')
  const increment = key === 'contracts.proposals.version' ? 1 : 0
  const result = update(
    c,
    r,
    { state, terms: next, formal: {}, published: 0, version: r.version + increment },
    increment
      ? 'Criou versão comercial'
      : r.kind === 'proposal'
        ? 'Editou a proposta'
        : 'Atualizou rascunho',
  )
  return result
}
function hasRecipient(c: Context, r: Agreement) {
  const candidates = c.db.all<{ id: number }>(
    "SELECT id FROM users WHERE role='client' AND active=1 AND unitId IN (SELECT value FROM json_each(?))",
    JSON.stringify(r.terms.units),
  )
  return candidates.some(({ id }) => {
    const person = userById(c.db, id)
    if (!person) return false
    const recipient = { ...c, access: resolveAccess(c.db, person) }
    return (
      inScope(recipient, r.companyId, r.terms.units) &&
      can(recipient, 'contracts.proposals.receive') &&
      can(recipient, 'contracts.proposals.list') &&
      can(recipient, 'contracts.proposals.view')
    )
  })
}
export function lifeAction(c: Context, id: number, kind: Kind, key: Permission, body: unknown) {
  const d = input.parse(body)
  const r = agreement(c, id, kind)
  assertVersion(r.revision, d.revision)
  c.reason = d.reason
  if (
    key === 'contracts.commercial.discount.approve' ||
    key === 'contracts.commercial.value.approve' ||
    key === 'contracts.lifecycle.approve' ||
    key === 'contracts.proposals.approve'
  ) {
    const result = approvalStep(c, r, key, d)
    return { id, state: result.state, revision: result.revision }
  }
  const state = move(r, key as MachineKey)
  const ref = contractRef(r)
  let next: Agreement
  switch (key) {
    case 'contracts.update_draft':
    case 'contracts.proposals.update':
    case 'contracts.proposals.version':
      next = revise(
        c,
        r,
        requireValue(
          d.terms || (key === 'contracts.proposals.version' && r.terms),
          'Informe as condições.',
          400,
        ),
        key,
      )
      break
    case 'contracts.duplicate': {
      need(c, 'contracts.create')
      visibleCommercialDocument(c)
      const copy = { ...r.terms, name: r.terms.name.slice(0, 129) + ' · Cópia' }
      requireEdit(c, copy)
      validateLinks(c, r.companyId, copy)
      next = create(c, 'contract', r.companyId, copy)
      c.event = 'Duplicou contrato como rascunho'
      c.previous = { originId: id }
      break
    }
    case 'contracts.delete_draft':
      assertBusiness(
        !r.sourceId &&
          !Object.keys(r.formal).length &&
          !changes(c, r).length &&
          !c.db.one(
            "SELECT 1 FROM business_files WHERE ownerId=? AND domain='contract' AND removed=0",
            id,
          ) &&
          !c.db.one('SELECT 1 FROM receivables WHERE contractId=?', id),
        'Há vínculos impeditivos para a exclusão do rascunho.',
      )
      next = update(c, r, { discarded: 1 }, 'Excluiu rascunho')
      break
    case 'contracts.lifecycle.negotiate':
    case 'contracts.proposals.negotiate':
      next = update(c, r, { state }, 'Iniciou negociação')
      break
    case 'contracts.lifecycle.submit':
    case 'contracts.proposals.submit':
      need(c, 'contracts.commercial.view')
      ready(c, r)
      reviewConditions(c, r, r.terms, ref, r.createdBy, kind === 'contract' ? 'contracts' : 'proposals')
      next = update(c, r, { state }, 'Encaminhou para aprovação')
      break
    case 'contracts.lifecycle.reject':
    case 'contracts.proposals.reject':
    case 'contracts.lifecycle.return':
    case 'contracts.proposals.return': {
      assertBusiness(d.reason, 'Informe o motivo da devolução.', 400)
      assertBusiness(!r.formal.documentId, 'Rejeite a formalização pendente antes de renegociar.')
      if (key.endsWith('.reject')) {
        const active = pending(c, ref).find(
          (v) => v.category === (r.kind === 'contract' ? 'contracts' : 'proposals'),
        )
        if (active) vote(c, ref, active.category, false)
        else
          assertBusiness(
            false,
            'A decisão principal foi registrada. Use a devolução para negociar novamente.',
          )
      }
      abandon(c, ref)
      next = update(
        c,
        r,
        { state, formal: {}, published: 0 },
        key.endsWith('.reject') ? 'Reprovou e reabriu a negociação' : 'Devolveu para negociação',
      )
      break
    }
    case 'contracts.proposals.send':
      visibleCommercialDocument(c)
      ready(c, r)
      assertBusiness(
        hasRecipient(c, r),
        'É necessário um acesso de cliente autorizado a receber propostas em todas as unidades selecionadas. Confira os acessos ou exporte o PDF.',
      )
      next = update(c, r, { state, published: 1 }, 'Disponibilizou a proposta no portal do cliente')
      c.db.run(
        'INSERT OR IGNORE INTO notices(contractId,topic,message,day,public) VALUES(?,?,?,?,1)',
        r.id,
        'proposal-' + r.version,
        'Uma proposta comercial está disponível.',
        c.day,
      )
      break
    case 'contracts.proposals.convert': {
      need(c, 'contracts.create')
      visibleCommercialDocument(c)
      ready(c, r)
      assertBusiness(
        r.formal.approvedBy && !pending(c, ref).length,
        'A proposta precisa de aprovação completa.',
      )
      update(c, r, { state }, 'Converteu proposta')
      record(c)
      next = create(c, 'contract', r.companyId, r.terms, r)
      break
    }
    case 'contracts.formalization.prepare': {
      visibleCommercialDocument(c)
      assertBusiness(
        !r.formal.documentId && !r.formal.signatureRequested,
        'Esta minuta já foi encaminhada para assinatura.',
      )
      const model = d.modelId
        ? requireValue(catalog(c, 'templates').find((t) => t.id === d.modelId && t.active)).description
        : ''
      const prepared = [model, d.clauses].filter(Boolean).join('\n\n')
      next = update(
        c,
        r,
        {
          formal: {
            approvedBy: r.formal.approvedBy,
            approvedAt: r.formal.approvedAt,
            autoAuthorized: r.formal.autoAuthorized,
            prepared,
            modelId: d.modelId,
          },
        },
        'Preparou a minuta contratual',
      )
      break
    }
    case 'contracts.formalization.submit':
      assertBusiness(
        r.formal.generated && !r.formal.documentId && !r.formal.signatureRequested,
        'Gere a minuta antes de encaminhar para assinatura.',
      )
      next = update(
        c,
        r,
        { formal: { ...r.formal, submitted: Date.now(), signatureRequested: true } },
        'Encaminhou para assinatura externa',
      )
      break
    case 'contracts.formalization.signature.register':
      need(c, 'contracts.documents.view')
      assertBusiness(
        r.formal.signatureRequested && !r.formal.documentId,
        'Encaminhe a minuta para assinatura antes de registrar.',
      )
      next = update(c, r, { formal: signedEvidence(c, r, d) }, 'Registrou assinatura externa')
      break
    case 'contracts.formalization.signature.reject':
      assertBusiness(
        r.formal.documentId && d.reason,
        'Selecione uma formalização pendente e justifique.',
        400,
      )
      lockDocument(c, r, r.formal.documentId, true)
      next = update(
        c,
        r,
        {
          formal: {
            approvedAt: r.formal.approvedAt,
            approvedBy: r.formal.approvedBy,
            autoAuthorized: r.formal.autoAuthorized,
            prepared: r.formal.prepared,
            generated: r.formal.generated,
            modelId: r.formal.modelId,
          },
        },
        'Rejeitou a formalização',
      )
      break
    case 'contracts.formalization.signature.validate': {
      assertBusiness(
        r.formal.approvedBy && r.formal.documentId,
        'Faltam a aprovação ou o documento assinado.',
      )
      lockDocument(c, r, r.formal.documentId, true)
      const formal = { ...r.formal, validatedBy: c.actorId! }
      ready(c, { ...r, formal }, true)
      next = update(
        c,
        r,
        { formal, state, scheduled: Number(r.terms.start > c.day) },
        'Validou a formalização',
      )
      if (next.scheduled) need(c, 'contracts.lifecycle.schedule')
      break
    }
    case 'contracts.formalization.import': {
      need(c, 'contracts.lifecycle.activate', 'contracts.documents.view')
      visibleCommercialDocument(c)
      assertBusiness(d.reason.length >= 4, 'Justifique a implantação do contrato existente.', 400)
      if (r.terms.start > c.day) need(c, 'contracts.lifecycle.schedule')
      if (r.terms.renewal === 'Automática') need(c, 'contracts.renewals.automatic.configure')
      const formal = {
        ...signedEvidence(c, r, d),
        validatedBy: c.actorId!,
        imported: true,
        importReason: d.reason,
        autoAuthorized: r.terms.renewal === 'Automática',
      }
      ready(c, { ...r, formal }, true)
      next = update(
        c,
        r,
        { state, formal, scheduled: Number(r.terms.start > c.day) },
        'Importou contrato já assinado',
      )
      if (!next.scheduled) {
        record(c)
        const a = { ...c, permission: 'contracts.lifecycle.activate' as const }
        next = activate(a, next)
        Object.assign(c, a)
      }
      break
    }
    case 'contracts.lifecycle.schedule':
      ready(c, r, true)
      assertBusiness(r.terms.start > c.day, 'O início já chegou. Use Ativar contrato.')
      next = update(c, r, { scheduled: 1 }, 'Confirmou a ativação programada')
      break
    case 'contracts.lifecycle.activate':
      next = activate(c, r)
      break
    case 'contracts.lifecycle.cancel':
    case 'contracts.proposals.cancel':
      assertBusiness(!r.startedOn && d.reason, 'Informe o motivo do cancelamento antes da execução.', 400)
      abandon(c, ref)
      next = update(
        c,
        r,
        { state, scheduled: 0, published: 0, finishedOn: c.day },
        'Cancelou antes da execução',
      )
      break
    default:
      return denied()
  }
  return { id: next.id, state: next.state, revision: next.revision }
}
export function freshAfterPdf(c: Context, r: Agreement) {
  const current = requireValue(byId(c.db, r.id))
  assertVersion(current.revision, r.revision)
}
