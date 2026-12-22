import { digest } from '../security.ts'
import type { Person } from '../../shared/model.ts'
import {
  externalCeiling,
  keys,
  type Access,
  type AccessProfile,
  type Assignment,
  type Permission,
  type Job,
  type Right,
} from '../../shared/permissions.ts'
import { Store, denied, Failure } from '../store.ts'
type Row<T> = { [K in keyof T]: T[K] extends unknown[] | null ? string : T[K] }
export function profiles(db: Store) {
  return db
    .all<Row<AccessProfile>>('SELECT * FROM access_profiles ORDER BY id')
    .map((p) => ({ ...p, permissions: JSON.parse(p.permissions) as Permission[] }))
}
export function assignment(db: Store, u: Pick<Person, 'id' | 'role'>, pool = profiles(db)): Assignment {
  const row = db.one<Row<Assignment>>('SELECT * FROM access_assignments WHERE userId=?', u.id)
  const defaults = pool.filter((p) => p.code === u.role).map((p) => p.id)
  if (!row)
    return {
      userId: u.id,
      profiles: defaults,
      allow: [],
      deny: [],
      companies: null,
      units: null,
      revision: 0,
    }
  return {
    userId: row.userId,
    profiles: JSON.parse(row.profiles),
    allow: JSON.parse(row.allow),
    deny: JSON.parse(row.deny),
    companies: JSON.parse(row.companies || 'null'),
    units: JSON.parse(row.units || 'null'),
    ...(u.role === 'client'
      ? {
          portalUnits: db
            .all<{
              unitId: number
            }>('SELECT unitId FROM portal_contract_units WHERE userId=? ORDER BY unitId', u.id)
            .map((r) => r.unitId),
        }
      : {}),
    revision: row.revision,
  }
}
export function resolveAccess(db: Store, person: Person): Access {
  const pool = profiles(db)
  const config = assignment(db, person, pool)
  const enabled = pool.filter((p) => config.profiles.includes(p.id))
  const permissions = new Set([...enabled.flatMap((p) => p.permissions), ...config.allow])
  const external = person.role === 'client'
  const unrestricted = person.role === 'admin' && config.companies === null && config.units === null
  const companyIds = person.companies.filter((id) => !config.companies || config.companies.includes(id))
  const units = db
    .all<{
      id: number
      companyId: number
    }>(
      'SELECT id,companyId FROM units WHERE companyId IN (SELECT value FROM json_each(?))',
      JSON.stringify(companyIds),
    )
    .filter(
      (u) => (!external || u.id === person.unitId) && (!config.units || config.units.includes(u.id)),
    )
  const additional =
    external && units.length && config.portalUnits?.length
      ? db
          .all<{
            id: number
          }>(
            'SELECT id FROM units WHERE companyId=? AND id IN (SELECT value FROM json_each(?))',
            units[0].companyId,
            JSON.stringify(config.portalUnits),
          )
          .map((v) => v.id)
      : []
  return {
    ...(additional.length ? { contractUnitIds: [...units.map((v) => v.id), ...additional] } : {}),
    permissions: keys.filter(
      (k) =>
        permissions.has(k) &&
        !config.deny.includes(k) &&
        (!external || externalCeiling.includes(k)) &&
        (!k.startsWith('access.') || unrestricted),
    ),
    companyIds: config.units
      ? companyIds.filter((co) => units.some((u) => u.companyId === co))
      : companyIds,
    unitIds: units.map((u) => u.id),
    profiles: enabled.map((p) => p.name),
    external,
    unrestricted,
  }
}
export interface AuditData {
  companyId?: number
  contractId?: number
  units?: number[]
  previous?: unknown
  following?: unknown
  reason?: string
  requester?: number
  approver?: number
  event?: string
}
export interface Context extends AuditData {
  db: Store
  actorId: number | null
  access: Access
  permission: Right
  ip: string
  day: string
  service?: Job
}
export function can(c: Context, k: Permission) {
  if (c.service) return false
  const permissions = c.access.permissions
  return (
    permissions.includes(k) &&
    (!k.startsWith('infra.') ||
      (!c.access.external &&
        permissions.includes('operations.technical') &&
        permissions.includes('infra.access'))) &&
    (!k.startsWith('contracts.') || permissions.includes('contracts.access')) &&
    (!k.startsWith('clients.') || permissions.includes('clients.access')) &&
    (!k.startsWith('financial.') || permissions.includes('financial.access'))
  )
}
export function need(c: Context, ...operations: Permission[]) {
  for (const k of operations)
    if (!can(c, k)) {
      c.permission = k
      return denied()
    }
}
export function automated(c: Context, k: Job) {
  if (c.service !== k || c.actorId !== null || c.permission !== k) return denied()
  const service = c.db.one<{ permissions: string }>(
    "SELECT permissions FROM service_identities WHERE name='rotinas'",
  )
  if (!service || !JSON.parse(service.permissions).includes(k)) return denied()
}
export function unitsForOperation(c: Context) {
  return c.access.external && c.permission.startsWith('contracts.') && c.access.contractUnitIds
    ? c.access.contractUnitIds
    : c.access.unitIds
}
export function inScope(c: Context, companyId: number, units: number[] = []) {
  return (
    c.service !== undefined ||
    (c.access.companyIds.includes(companyId) && units.every((id) => unitsForOperation(c).includes(id)))
  )
}
export function scope(c: Context, companyId: number, units: number[] = []) {
  if (!inScope(c, companyId, units)) throw new Failure('Registro não encontrado.', 404)
  c.companyId = companyId
  c.units = units
}
export function assertVersion(actual: number, version?: number) {
  if (version !== undefined && actual !== version)
    throw new Failure('Este registro mudou. Recarregue a página antes de continuar.', 409)
}
export function assertBusiness(condition: unknown, message: string, status = 409): asserts condition {
  if (!condition) throw new Failure(message, status)
}
export const accessStamp = (access: Access, canOpen: boolean) => digest(JSON.stringify([access, canOpen]))
export function assignedRights(db: Store, person: Person) {
  const pool = profiles(db)
  const a = assignment(db, person, pool)
  return [...a.allow, ...pool.filter((p) => a.profiles.includes(p.id)).flatMap((p) => p.permissions)]
}
export function preserveAdministration(c: Context) {
  const users = c.db.all<Person>(
    "SELECT id,role FROM users WHERE role='admin' AND active=1 AND (passwordHash IS NOT NULL OR id=?)",
    c.actorId,
  )
  const capable = users.some((u) => {
    const access = resolveAccess(c.db, { ...u, companies: [] })
    return access.unrestricted && keys.every((k) => access.permissions.includes(k))
  })
  assertBusiness(
    capable,
    'Mantenha ao menos uma conta administrativa ativa com todas as permissões. Para restringir o próprio perfil, configure outra conta de administração primeiro.',
  )
}
