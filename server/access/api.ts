import { z } from 'zod'
import { keys, externalCeiling, type Permission } from '../../shared/permissions.ts'
import { denied, requireValue } from '../store.ts'
import { userById } from '../auth.ts'
import { id, line, param } from '../validation.ts'
import { type Register } from './routes.ts'
import { transferOpenWork } from './ownership.ts'
import {
  preserveAdministration,
  assignment,
  profiles,
  assertVersion,
  assertBusiness,
  type Context,
  need,
  resolveAccess,
} from './policy.ts'
import { trail } from './audit.ts'

const perms = z
  .array(z.enum(keys))
  .max(keys.length)
  .refine((p) => new Set(p).size === p.length, 'Permissão repetida.')
const list = z
  .array(id)
  .max(2500)
  .refine((p) => new Set(p).size === p.length, 'Vínculo repetido.')
const profile = z.strictObject({
  name: line(80, 2),
  permissions: perms,
  revision: id.optional(),
  copyFrom: id.optional(),
})
const binding = z.strictObject({
  profiles: list,
  allow: perms.default([]),
  deny: perms.default([]),
  companies: list.nullable(),
  units: list.nullable(),
  portalUnits: list.default([]),
  revision: z.int().nonnegative(),
})
function within(c: Context, rights: Permission[]) {
  if (!c.access.unrestricted || rights.some((p) => !c.access.permissions.includes(p))) denied()
}
export function installAccess(route: Register) {
  route('get', '/access', 'access.view', (c) => {
    const pool = profiles(c.db)
    const users = c.db.all<{ id: number; role: 'admin' | 'client' | 'tech' }>('SELECT id,role FROM users')
    return { profiles: pool, assignments: users.map((u) => assignment(c.db, u, pool)) }
  })
  route('get', '/access/audit', 'access.audit', (c) => trail(c, 'access', undefined, true))
  route('post', '/access/profiles', 'access.profiles.manage', (c, req) => {
    need(c, 'access.view')
    const d = profile.parse(req.body)
    const grants = d.copyFrom
      ? requireValue(profiles(c.db).find((p) => p.id === d.copyFrom)).permissions
      : d.permissions
    within(c, grants)
    const id = c.db.add(
      'INSERT INTO access_profiles(name,permissions,revision) VALUES(?,?,1)',
      d.name,
      JSON.stringify(grants),
    )
    c.following = { id, name: d.name, permissions: grants }
    c.event = d.copyFrom ? 'Duplicou perfil de acesso' : 'Criou perfil de acesso'
    return { id }
  })
  route('put', '/access/profiles/:id', 'access.profiles.manage', (c, req) => {
    need(c, 'access.view', 'access.assign')
    const d = profile.parse(req.body)
    const old = requireValue(profiles(c.db).find((p) => p.id === param.parse(req.params.id)))
    assertVersion(old.revision, d.revision ?? 0)
    within(c, [...old.permissions, ...d.permissions])
    if (old.code === 'client')
      assertBusiness(
        d.permissions.every((k) => externalCeiling.includes(k)),
        'O perfil externo não pode incluir operações internas.',
        403,
      )
    if (old.code === 'admin') {
      assertBusiness(
        keys.filter((k) => k.startsWith('access.')).every((k) => d.permissions.includes(k)),
        'Preserve a administração de acessos no perfil principal.',
      )
    }
    if (c.access.profiles.includes(old.name)) {
      assertBusiness(
        !d.permissions.some((k) => !old.permissions.includes(k)),
        'Atribua a alteração do seu próprio perfil a outro administrador.',
        403,
      )
    }
    const technical =
      old.permissions.includes('operations.technical') && !d.permissions.includes('operations.technical')
        ? c.db
            .all<{ id: number }>("SELECT id FROM users WHERE active=1 AND role<>'client'")
            .flatMap(({ id }) => {
              const person = requireValue(userById(c.db, id))
              const before = resolveAccess(c.db, person)
              return before.permissions.includes('operations.technical') &&
                assignment(c.db, person).profiles.includes(old.id)
                ? [{ person, units: before.unitIds }]
                : []
            })
        : []
    c.db.run(
      'UPDATE access_profiles SET name=?,permissions=?,revision=revision+1 WHERE id=?',
      d.name,
      JSON.stringify(d.permissions),
      old.id,
    )
    preserveAdministration(c)
    for (const { person, units } of technical) transferOpenWork(c.db, c.actorId!, person, units, person)
    c.previous = old
    c.following = { ...d, id: old.id }
    c.event = 'Alterou permissões de perfil'
    return { id: old.id }
  })
  route('put', '/access/users/:id', 'access.assign', (c, req) => {
    need(c, 'access.view')
    const target = requireValue(userById(c.db, param.parse(req.params.id)))
    if (target.id === c.actorId) denied()
    const before = resolveAccess(c.db, target)
    const d = binding.parse(req.body),
      pool = profiles(c.db),
      old = assignment(c.db, target, pool)
    assertVersion(old.revision, d.revision)
    const selected = d.profiles.map((i) => requireValue(pool.find((p) => p.id === i)))
    const grants = [...selected.flatMap((p) => p.permissions), ...d.allow]
    within(c, [
      ...grants,
      ...before.permissions,
      ...old.allow,
      ...old.profiles.flatMap((v) => pool.find((p) => p.id === v)?.permissions || []),
    ])
    if (target.role === 'client' && grants.some((k) => !externalCeiling.includes(k))) denied()
    if (target.role !== 'admin' && grants.some((k) => k.startsWith('access.'))) denied()
    if (d.allow.some((k) => d.deny.includes(k))) denied()
    const companies = d.companies ?? target.companies
    if (companies.some((co) => !c.access.companyIds.includes(co) || !target.companies.includes(co)))
      denied()
    for (const unit of d.units || []) {
      const row = c.db.one<{ companyId: number }>('SELECT companyId FROM units WHERE id=?', unit)
      if (
        !row ||
        !companies.includes(row.companyId) ||
        !c.access.unitIds.includes(unit) ||
        (target.role === 'client' && target.unitId !== unit)
      )
        denied()
    }
    for (const unit of d.portalUnits) {
      const row = c.db.one<{ companyId: number }>('SELECT companyId FROM units WHERE id=?', unit)
      if (
        target.role !== 'client' ||
        !target.unitId ||
        unit === target.unitId ||
        !row ||
        !companies.includes(row.companyId) ||
        !c.access.unitIds.includes(unit) ||
        (d.units && !d.units.includes(target.unitId))
      )
        denied()
    }
    c.db.run('DELETE FROM portal_contract_units WHERE userId=?', target.id)
    for (const unit of d.portalUnits)
      c.db.run('INSERT INTO portal_contract_units(userId,unitId) VALUES(?,?)', target.id, unit)
    c.db.run(
      `INSERT INTO access_assignments(userId,profiles,allow,deny,companies,units,revision) VALUES(?,?,?,?,?,?,?)
    ON CONFLICT(userId) DO UPDATE SET profiles=excluded.profiles,allow=excluded.allow,deny=excluded.deny,companies=excluded.companies,units=excluded.units,revision=excluded.revision`,
      target.id,
      JSON.stringify(d.profiles),
      JSON.stringify(d.allow),
      JSON.stringify(d.deny),
      d.companies && JSON.stringify(d.companies),
      d.units && JSON.stringify(d.units),
      old.revision + 1,
    )
    if (target.role === 'admin') preserveAdministration(c)
    transferOpenWork(c.db, c.actorId!, target, before.unitIds, target)
    c.previous = old
    c.following = { userId: target.id, ...d }
    c.event = 'Alterou atribuições e escopo'
    return { id: target.id }
  })
}
