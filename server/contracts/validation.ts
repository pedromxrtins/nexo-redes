import { assignee } from '../scope.ts'
import { resolveAccess } from '../access/policy.ts'
import { z } from 'zod'
import {
  termsSchema,
  type Terms,
  type Agreement,
  type ServiceLine,
  monthsAfter,
  daysAfter,
  daysBetween,
  intervals,
} from '../../shared/contracts.ts'
import { type Permission } from '../../shared/permissions.ts'
import { type Context, need, scope, assertBusiness } from '../access/policy.ts'
import { activeClient } from '../clients/service.ts'
import { id, body, line } from '../validation.ts'
import { requireValue } from '../store.ts'
import { changeSchema } from '../../shared/contracts.ts'
export const creation = z.strictObject({ companyId: id, terms: termsSchema })
export const input = z.strictObject({
  revision: id.optional(),
  changeId: id.optional(),
  changeRevision: id.optional(),
  reason: body(1500).default(''),
  terms: termsSchema.optional(),
  change: changeSchema.optional(),
  documentId: id.optional(),
  modelId: id.optional(),
  signers: line(500).optional(),
  signedOn: z.iso.date().optional(),
  clauses: body(6000).optional(),
  ticketId: id.optional(),
  serviceId: id.optional(),
  qty: z.int().min(-1000000).max(1000000).optional(),
  date: z.iso.date().optional(),
  checklist: z.array(z.int().min(0).max(9)).max(10).optional(),
  reject: z.boolean().optional(),
})
export type ActionData = z.infer<typeof input>
function changed(t: Terms, p: Terms | undefined, fields: (keyof Terms)[]) {
  return fields.some((k) => JSON.stringify(t[k]) !== JSON.stringify(p?.[k]))
}
export function requireEdit(c: Context, next: Terms, prior?: Terms) {
  const old = prior || termsSchema.parse({ name: next.name })
  const check = (fields: (keyof Terms)[], ...perm: Permission[]) => {
    if (changed(next, old, fields)) need(c, ...perm)
  }
  check(['visits'], 'contracts.visits.view')
  check(['minutes'], 'contracts.hours.view')
  check(['assets'], 'contracts.assets.view')
  check(['services'], 'contracts.services.view')
  check(
    [
      'description',
      'units',
      'typeId',
      'minutes',
      'visits',
      'conditions',
      'excluded',
      'clauses',
      'internal',
      'mode',
      'start',
      'end',
      'indefinite',
      'responsibleId',
      'validThrough',
    ],
    'contracts.scope.view',
    'contracts.scope.update',
  )
  check(
    ['mode', 'amount', 'index', 'indexBps', 'criterion', 'adjustmentDate', 'adjustmentMonths'],
    'contracts.commercial.view',
    'contracts.commercial.update',
  )
  check(['conditions', 'clauses', 'internal'], 'contracts.commercial.view')
  check(['discount'], 'contracts.commercial.view', 'contracts.commercial.discount')
  check(
    ['method', 'interval', 'firstDue', 'dueDay'],
    'contracts.commercial.view',
    'contracts.commercial.payment.update',
  )
  check(
    ['extraHour', 'extraVisit', 'travel', 'emergency'],
    'contracts.commercial.view',
    'contracts.commercial.extra.update',
  )
  check(['penaltyBps', 'interestBps'], 'contracts.commercial.view', 'contracts.commercial.penalty.update')
  check(['slaMinutes'], 'contracts.sla.view', 'contracts.sla.update')
  if (next.renewal === 'Automática' || old.renewal === 'Automática')
    check(['renewal', 'renewalMonths'], 'contracts.renewals.automatic.configure')
  else check(['renewal', 'renewalMonths'], 'contracts.scope.update')
  for (const id of next.assets) if (!old.assets.includes(id)) need(c, 'contracts.assets.add')
  for (const id of old.assets) if (!next.assets.includes(id)) need(c, 'contracts.assets.remove')
  const rows = (list: ServiceLine[], id: number) => list.find((v) => v.serviceId === id)
  for (const service of next.services) {
    const prev = rows(old.services, service.serviceId)
    if (!prev) need(c, 'contracts.services.add')
    if (prev && (['quantity', 'unit', 'limits', 'interval'] as const).some((k) => service[k] !== prev[k]))
      need(c, 'contracts.scope.update')
    if (service.slaMinutes !== (prev?.slaMinutes || 0))
      need(c, 'contracts.sla.view', 'contracts.sla.update')
    if (service.additional !== (prev?.additional || 0))
      need(c, 'contracts.commercial.view', 'contracts.commercial.extra.update')
  }
  for (const service of old.services)
    if (!rows(next.services, service.serviceId)) {
      need(c, 'contracts.services.remove')
      if (service.additional) need(c, 'contracts.commercial.view', 'contracts.commercial.extra.update')
    }
}
export function validateLinks(c: Context, companyId: number, t: Terms, old?: Terms) {
  scope(c, companyId, t.units)
  const { db } = c
  requireValue(db.one('SELECT 1 FROM companies WHERE id=?', companyId))
  if (t.responsibleId) {
    const who = assignee(db, t.responsibleId, companyId)
    const access = resolveAccess(db, who)
    assertBusiness(
      t.units.every((id) => access.unitIds.includes(id)),
      'O responsável precisa de acesso às unidades.',
      400,
    )
  }
  for (const uid of t.units)
    requireValue(
      db.one('SELECT 1 FROM units WHERE id=? AND companyId=?', uid, companyId),
      'Unidade inválida para o cliente.',
      400,
    )
  for (const aid of t.assets)
    assertBusiness(
      t.units.includes(
        db.one<{ unitId: number }>('SELECT unitId FROM assets WHERE id=?', aid)?.unitId || 0,
      ),
      'Selecione equipamentos das unidades atendidas.',
      400,
    )
  if (t.typeId)
    requireValue(
      db.one(
        "SELECT 1 FROM catalog WHERE kind='types' AND id=? AND (active=1 OR id=?)",
        t.typeId,
        old?.typeId || 0,
      ),
      'Tipo contratual inválido.',
      400,
    )
  for (const row of t.services)
    requireValue(
      db.one(
        "SELECT 1 FROM catalog WHERE kind='services' AND id=? AND (active=1 OR ?)",
        row.serviceId,
        Number(!!old?.services.some((v) => v.serviceId === row.serviceId)),
      ),
      'Serviço inválido.',
      400,
    )
  assertBusiness(!t.indefinite || !t.end, 'Retire a data de término da vigência indeterminada.', 400)
  assertBusiness(!t.end || !t.start || t.end >= t.start, 'A vigência termina antes do início.', 400)
  assertBusiness(
    !t.amount ? !t.discount : t.amount > t.discount,
    'O valor líquido deve ser positivo.',
    400,
  )
  assertBusiness(
    !t.firstDue || !t.start || t.firstDue >= t.start,
    'O primeiro vencimento antecede o início.',
    400,
  )
  assertBusiness(
    !t.start || !t.firstDue || daysBetween(t.start, t.firstDue) <= 366,
    'O primeiro vencimento deve ocorrer no primeiro ano.',
    400,
  )
  assertBusiness(
    t.mode === 'Avulso' || intervals[t.interval] !== 0,
    'Cobrança única é exclusiva do atendimento avulso.',
    400,
  )
}
export function ready(c: Context, r: Agreement, formal = false, day = c.day) {
  const t = r.terms
  validateLinks(c, r.companyId, t, t)
  assertBusiness(activeClient(c.db, r.companyId), 'O cliente precisa estar ativo.')
  assertBusiness(t.units.length && t.services.length, 'Inclua pelo menos uma unidade e um serviço.')
  assertBusiness(
    t.start && (t.indefinite || t.end),
    'Defina o início e o término ou a vigência indeterminada.',
  )
  assertBusiness(
    t.amount > t.discount && t.method && t.dueDay > 0,
    'Informe valor, vencimento e forma de pagamento.',
  )
  if (t.indefinite)
    assertBusiness(
      t.renewal === 'Sem renovação',
      'Contratos sem data final não têm renovação de período.',
    )
  if (t.renewal === 'Automática' && formal)
    assertBusiness(r.formal.autoAuthorized, 'Falta autorização para a renovação automática.')
  if (t.end) assertBusiness(t.end >= day, 'A vigência já terminou.')
  if (r.kind === 'proposal')
    assertBusiness(
      t.validThrough && t.validThrough >= day,
      'Preencha ou atualize a validade da proposta.',
    )
  if (formal) {
    assertBusiness(
      r.formal.validatedBy && r.formal.signedOn && r.formal.signers && r.formal.documentId,
      'Formalização incompleta.',
    )
    assertBusiness(
      c.db.one(
        "SELECT id FROM business_files WHERE id=? AND ownerId=? AND domain='contract' AND locked=1 AND removed=0",
        r.formal.documentId,
        r.id,
      ),
      'Não foi possível confirmar o documento formalizado.',
    )
  }
}
export function nextPeriod(t: Terms) {
  const start = daysAfter(t.end, 1)
  return { ...t, start, end: daysAfter(monthsAfter(start, t.renewalMonths), -1), firstDue: '' }
}
