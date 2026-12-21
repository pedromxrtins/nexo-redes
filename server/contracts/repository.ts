import {
  type Agreement,
  type Terms,
  type State,
  type Signature,
  type Change,
  type Kind,
} from '../../shared/contracts.ts'
import { record } from '../access/audit.ts'
import { abandon } from '../access/reviews.ts'
import type { MachineKey } from '../../shared/machine.ts'
import { transition } from '../../shared/machine.ts'
import type { Store } from '../store.ts'
import { requireValue, Failure } from '../store.ts'
import {
  type Context,
  can,
  scope,
  inScope,
  need,
  assertBusiness,
  assertVersion,
} from '../access/policy.ts'

type Row = Omit<Agreement, 'terms' | 'formal'> & { terms: string; formal: string }
function decode(row: Row): Agreement {
  return { ...row, terms: JSON.parse(row.terms), formal: JSON.parse(row.formal) }
}
export function byId(db: Store, id: number) {
  const row = db.one<Row>('SELECT * FROM contracts WHERE id=? AND discarded=0', id)
  return row ? decode(row) : undefined
}
export function visible(c: Context, r: Agreement) {
  if (!inScope(c, r.companyId, r.terms.units)) return false
  if (!c.access.external) return true
  if (!r.terms.units.length) return false
  return r.kind === 'proposal'
    ? !!r.published && can(c, 'contracts.proposals.receive')
    : !!r.formal.validatedBy
}
export function agreements(c: Context, kind: Kind) {
  return c.db
    .all<Row>(
      'SELECT * FROM contracts WHERE kind=? AND discarded=0 ORDER BY updatedAt DESC,id DESC',
      kind,
    )
    .map(decode)
    .filter((r) => visible(c, r))
}
export function agreement(c: Context, id: number, kind: Kind = 'contract', view = true) {
  if (view && !c.service) need(c, kind === 'proposal' ? 'contracts.proposals.view' : 'contracts.view')
  const r = requireValue(byId(c.db, id))
  if (r.kind !== kind || !visible(c, r)) throw new Failure('Registro não encontrado.', 404)
  scope(c, r.companyId, r.terms.units)
  c.contractId = r.id
  return r
}
export function version(c: Context, r: Agreement, reason: string) {
  c.db.run(
    'INSERT INTO terms_versions(contractId,version,revision,terms,state,reason,at,userId) VALUES(?,?,?,?,?,?,?,?)',
    r.id,
    r.version,
    r.revision,
    JSON.stringify(r.terms),
    r.state,
    reason,
    Date.now(),
    c.actorId,
  )
}
export function create(c: Context, kind: Kind, companyId: number, terms: Terms, from?: Agreement) {
  scope(c, companyId, terms.units)
  const state = from ? 'Aguardando assinatura' : 'Rascunho'
  const stamp = Date.now()
  const formal: Signature = from
    ? {
        approvedBy: from.formal.approvedBy,
        approvedAt: from.formal.approvedAt,
        autoAuthorized: from.formal.autoAuthorized,
      }
    : {}
  const id = c.db.add(
    'INSERT INTO contracts(kind,companyId,sourceId,state,terms,formal,createdBy,createdAt,updatedAt) VALUES(?,?,?,?,?,?,?,?,?)',
    kind,
    companyId,
    from?.id ?? null,
    state,
    JSON.stringify(terms),
    JSON.stringify(formal),
    c.actorId!,
    stamp,
    stamp,
  )
  const r = requireValue(byId(c.db, id))
  c.contractId = id
  version(c, r, from ? 'Conversão da proposta' : 'Criação')
  c.following = { id, state, terms }
  c.event = from
    ? 'Criou contrato a partir da proposta'
    : kind === 'contract'
      ? 'Criou contrato'
      : 'Criou proposta'
  return r
}
export function move(r: Agreement, key: MachineKey): State {
  const state = transition(r.kind, r.state, key)
  assertBusiness(state, 'Esta operação não está disponível na situação atual.')
  return state
}
type Patch = Partial<
  Pick<
    Agreement,
    | 'state'
    | 'terms'
    | 'formal'
    | 'scheduled'
    | 'published'
    | 'discarded'
    | 'startedOn'
    | 'finishedOn'
    | 'version'
  >
>
export function update(c: Context, r: Agreement, patch: Patch, label?: string) {
  const next = {
    ...r,
    ...patch,
    revision: r.revision + 1,
    termRevision: r.termRevision + (patch.terms ? 1 : 0),
    updatedAt: Math.max(Date.now(), r.updatedAt + 1),
  }
  const count = c.db.run(
    `UPDATE contracts SET state=?,terms=?,formal=?,revision=?,termRevision=?,updatedAt=?,scheduled=?,published=?,discarded=?,startedOn=?,finishedOn=?,version=? WHERE id=? AND revision=?`,
    next.state,
    JSON.stringify(next.terms),
    JSON.stringify(next.formal),
    next.revision,
    next.termRevision,
    next.updatedAt,
    next.scheduled,
    next.published,
    next.discarded,
    next.startedOn,
    next.finishedOn,
    next.version,
    r.id,
    r.revision,
  )
  assertBusiness(count.changes === 1, 'O contrato mudou. Recarregue antes de continuar.')
  if (patch.terms) c.units = [...new Set([...r.terms.units, ...next.terms.units])]
  if (patch.terms || patch.version) version(c, next, label || 'Versão')
  if (label) c.event = label
  c.previous = {
    state: r.state,
    revision: r.revision,
    ...(patch.terms ? { terms: r.terms } : {}),
    ...(patch.formal ? { formal: r.formal } : {}),
  }
  c.following = { state: next.state, revision: next.revision, ...patch }
  return next
}
export function effect(c: Context, r: Agreement, day: string, details: Record<string, unknown> = {}) {
  c.db.run(
    'INSERT INTO effects(contractId,day,state,terms,details,revision) VALUES(?,?,?,?,?,?)',
    r.id,
    day,
    r.state,
    JSON.stringify(r.terms),
    JSON.stringify(details),
    r.revision,
  )
}
export function period(c: Context, r: Agreement, documentId?: number, auto = false) {
  c.db.run(
    'INSERT INTO periods(contractId,start,end,terms,documentId,automatic) VALUES(?,?,?,?,?,?)',
    r.id,
    r.terms.start,
    r.terms.end,
    JSON.stringify(r.terms),
    documentId ?? null,
    +auto,
  )
}
export function changes(c: Context, r: Agreement) {
  return c.db
    .all<
      Omit<Change, 'terms' | 'previous' | 'detail'> & { terms: string; previous: string; detail: string }
    >('SELECT * FROM contract_changes WHERE contractId=? ORDER BY id DESC', r.id)
    .map((row) => ({
      ...row,
      terms: JSON.parse(row.terms) as Terms,
      previous: JSON.parse(row.previous) as Terms,
      detail: JSON.parse(row.detail) as Change['detail'],
    }))
}
export function changeById(c: Context, r: Agreement, id: number, version?: number) {
  const d = requireValue(changes(c, r).find((x) => x.id === id))
  assertVersion(d.revision, version)
  scope(c, r.companyId, [...new Set([...r.terms.units, ...d.previous.units, ...d.terms.units])])
  return d
}
export const contractRef = (r: Agreement) => 'contract:' + r.id
export const changeRef = (id: number) => 'change:' + id
export function lockDocument(
  c: Context,
  r: Agreement,
  id: number,
  signed: true | 'Aditivo' | 'Renovação' | 'Encerramento',
) {
  need(c, 'contracts.documents.view')
  const evidence = requireValue(
    c.db.one<{ id: number; kind: string; name: string; locked: number }>(
      "SELECT id,kind,name,locked FROM business_files WHERE domain='contract' AND ownerId=? AND id=? AND removed=0 AND NOT EXISTS(SELECT 1 FROM json_each(business_files.units) u WHERE u.value NOT IN (SELECT value FROM json_each(?))) AND (confidential=0 OR ?=1) AND (kind='Operacional' OR ?=1)",
      r.id,
      id,
      JSON.stringify(c.access.unitIds),
      Number(can(c, 'contracts.documents.confidential.view')),
      Number(can(c, 'contracts.commercial.view')),
    ),
    'Anexe um documento deste contrato.',
    400,
  )
  if (signed === true)
    assertBusiness(
      evidence.kind === 'Assinado' && /\.pdf$/i.test(evidence.name),
      'Anexe o PDF assinado.',
      400,
    )
  else
    assertBusiness(
      [signed, 'Anexo', 'Assinado'].includes(evidence.kind),
      'Escolha o comprovante da operação correspondente.',
      400,
    )
  if (!evidence.locked) c.db.run('UPDATE business_files SET locked=1 WHERE id=?', id)
}
export function plannedChange(c: Context, r: Agreement) {
  // Todas as solicitações partem de uma revisão íntegra. Só a primeira pode substituí-la.
  return changes(c, r)
    .filter(
      (v) =>
        v.baseRevision === r.termRevision &&
        ((v.kind === 'adjustments' && v.state === 'Aprovado') ||
          (['amendments', 'renewals'].includes(v.kind) &&
            v.state === 'Assinado' &&
            v.signedOn &&
            v.documentId)),
    )
    .sort((a, b) => a.effective.localeCompare(b.effective) || a.id - b.id)[0]
}
export function supersede(c: Context, r: Agreement) {
  for (const other of changes(c, r)) {
    if (
      other.baseRevision >= r.termRevision ||
      ['Aplicado', 'Cancelado', 'Reprovado', 'Revisão necessária'].includes(other.state)
    )
      continue
    if (other.kind === 'extra' && other.state === 'Aprovado') continue
    abandon(c, changeRef(other.id))
    c.db.run(
      "UPDATE contract_changes SET state='Revisão necessária',updatedAt=?,revision=revision+1 WHERE id=?",
      Date.now(),
      other.id,
    )
    record(c, {
      event: 'Marcou a solicitação #' + other.id + ' para revisão',
      units: [...new Set([...r.terms.units, ...other.terms.units, ...other.previous.units])],
      reason: 'As condições de origem foram alteradas. É necessário emitir uma nova solicitação.',
      previous: { id: other.id, state: other.state },
      following: { id: other.id, state: 'Revisão necessária' },
    })
  }
}
