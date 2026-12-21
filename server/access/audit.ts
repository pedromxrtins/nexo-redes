import { containsSecret } from '../../shared/sanitize.ts'
import { type Context, type AuditData, can, inScope } from './policy.ts'
import { jobs, permissions } from '../../shared/permissions.ts'

function clean(value: string) {
  return containsSecret(value) ||
    /(?:senha|token|password|segredo|chave privada|api[_ -]?key)\s*[:=]\s*\S|bearer\s+\S+/i.test(value)
    ? '[conteúdo protegido]'
    : value
}
function snapshot(v: unknown) {
  if (v == null) return null
  return JSON.stringify(v, (key, value) => {
    if (
      /pass(word)?|senha|secret|token|otp|vault|content|^qr$|^cookie$|^challenge$|authorization|seal|chave|credential/i.test(
        key,
      )
    )
      return undefined
    return typeof value === 'string' ? clean(value) : value
  })
}
export function record(c: Context, extra: AuditData = {}, result = 'Concluída') {
  const o = { ...c, ...extra }
  const label = jobs.includes(c.permission as (typeof jobs)[number])
    ? c.permission
    : permissions[c.permission as keyof typeof permissions][1]
  c.db.run(
    `INSERT INTO business_audit(at,userId,profiles,permission,companyId,contractId,units,event,ip,previous,following,reason,requester,approver,result,origin)
 VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    Date.now(),
    c.actorId,
    JSON.stringify(c.access.profiles),
    c.permission,
    o.companyId ?? null,
    o.contractId ?? null,
    JSON.stringify(o.units || []),
    clean(o.event || label),
    c.ip,
    snapshot(o.previous),
    snapshot(o.following),
    clean(o.reason || ''),
    o.requester ?? null,
    o.approver ?? null,
    result,
    c.service ? 'Automática' : 'Manual',
  )
}
export type Trail = {
  id: number
  at: number
  userId: number | null
  profiles: string
  permission: string
  companyId: number | null
  contractId: number | null
  units: string
  event: string
  ip: string
  previous: string | null
  following: string | null
  reason: string
  requester: number | null
  approver: number | null
  result: string
  origin: string
}
export function trail(
  c: Context,
  kind: 'contract' | 'client' | 'access',
  id?: number,
  detailed = false,
  files = new Set<number>(),
) {
  const finance = can(c, 'contracts.financial.view') && can(c, 'financial.receivables.view')
  const tickets = can(c, 'contracts.tickets.view')
  function permittedValues(raw: string | null, permission: string) {
    if (!raw) return null
    if (kind !== 'contract') return JSON.parse(raw)
    if (permission === 'automation.billing' && !finance) return undefined
    if (permission.startsWith('contracts.documents.')) {
      const data = JSON.parse(raw)
      if (!files.has(data.documentId ?? data.id)) return undefined
    }
    const restricted = (JSON.parse(raw) as { formal?: { documentId?: number } })?.formal?.documentId
    return JSON.parse(raw, (k, v) => {
      if (
        restricted &&
        !files.has(restricted) &&
        ['signers', 'signedOn', 'signatureUser', 'importReason'].includes(k)
      )
        return undefined
      if (['documentId', 'generated', 'priorId'].includes(k) && !files.has(v)) return undefined
      if (['ticketId'].includes(k) && !tickets) return undefined
      if (['pending', 'receivableId'].includes(k) && !finance) return undefined
      return v
    })
  }
  const filter =
    kind === 'contract'
      ? "contractId=? AND (permission LIKE 'contracts.%' OR permission LIKE 'automation.%')"
      : kind === 'client'
        ? "companyId=? AND permission LIKE 'clients.%'"
        : "permission LIKE 'access.%'"
  const rows = c.db.all<Trail>(
    'SELECT * FROM business_audit WHERE ' + filter + ' ORDER BY id DESC',
    ...(id ? [id] : []),
  )
  return rows
    .filter(
      (r) =>
        (!r.companyId || inScope(c, r.companyId, JSON.parse(r.units))) &&
        (detailed || r.result === 'Concluída'),
    )
    .map((r) => {
      const changeVisible =
        (!/\.(?:amendments)(?:\.|$)/.test(r.permission) || can(c, 'contracts.amendments.view')) &&
        (!/\.adjustments(?:\.|$)/.test(r.permission) || can(c, 'contracts.adjustments.view')) &&
        (!/\.renewals(?:\.|$)/.test(r.permission) || can(c, 'contracts.renewals.view')) &&
        (!r.permission.startsWith('contracts.extra.') || can(c, 'contracts.extra.view'))
      const visible =
        changeVisible &&
        (kind === 'access' ||
          (kind === 'contract'
            ? can(c, 'contracts.commercial.view') &&
              can(c, 'contracts.scope.view') &&
              can(c, 'contracts.sla.view') &&
              can(c, 'contracts.services.view') &&
              can(c, 'contracts.assets.view') &&
              can(c, 'contracts.hours.view') &&
              can(c, 'contracts.visits.view')
            : can(c, 'clients.notes.view') && can(c, 'clients.contacts.view')))
      const base = {
        id: r.id,
        at: r.at,
        userId: r.userId,
        event: r.event,
        origin: r.origin,
        result: r.result,
      }
      const values =
        visible &&
        !(
          kind === 'contract' &&
          r.permission === 'contracts.formalization.import' &&
          r.following &&
          JSON.parse(r.following)?.formal?.documentId &&
          !files.has(JSON.parse(r.following).formal.documentId)
        )
          ? {
              previous: permittedValues(r.previous, r.permission),
              following: permittedValues(r.following, r.permission),
              reason: r.reason,
            }
          : {}
      return detailed
        ? {
            ...base,
            ...values,
            ip: r.ip,
            profiles: JSON.parse(r.profiles),
            permission: r.permission,
            requester: r.requester,
            approver: r.approver,
            companyId: r.companyId,
            contractId: r.contractId,
          }
        : { ...base, ...values }
    })
}
