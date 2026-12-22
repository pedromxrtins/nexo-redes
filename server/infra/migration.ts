import type { DatabaseSync } from 'node:sqlite'
import { infraPermissions, keys } from '../../shared/permissions.ts'

// A atualização não substitui os vínculos nem as restrições dos perfis personalizados.
export function upgradeMonitoring(db: DatabaseSync) {
  const legacy = keys.filter((k) => !k.startsWith('infra.') && k !== 'support.share')
  const readers = [
    'infra.access',
    'infra.agents.view',
    'infra.devices.view',
    'infra.events.view',
    'infra.events.manage',
    'infra.events.ticket',
    'infra.ipam.view',
    'infra.links.view',
    'infra.diagnostics',
    'infra.actions.view',
  ]
  for (const p of db.prepare('SELECT * FROM access_profiles').all()) {
    const original = JSON.parse(String(p.permissions)) as string[]
    const full = p.code === 'admin' && legacy.every((k) => original.includes(k))
    const extra = full
      ? [...Object.keys(infraPermissions), 'support.share']
      : p.code === 'tech' && p.revision === 1 && original.includes('operations.technical')
        ? readers
        : []
    if (extra.length)
      db.prepare('UPDATE access_profiles SET permissions=?,revision=revision+1 WHERE id=?').run(
        JSON.stringify([...new Set([...original, ...extra])]),
        p.id,
      )
  }
}
