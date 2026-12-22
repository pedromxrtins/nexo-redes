import { z } from 'zod'
import { need, can, assertBusiness } from '../access/policy.ts'
import { purposes, safeText, type Credential } from '../../shared/infra.ts'
import type { Store } from '../store.ts'
import { requireValue } from '../store.ts'
import { param } from '../validation.ts'
import { type AgentRow, type InfraRegister, audit, getNode, log, policyOf } from './repository.ts'
import { activityContext } from './events.ts'
export const useInput = z.strictObject({ uid: safeText(95, 1), purpose: z.enum(purposes) })
type Secret = { id: number; nodeId: number; purpose: string; content: Uint8Array; version: number }
export function credentials(db: Store, nodeId: number) {
  return db.all<Credential>(
    `SELECT s.id,s.version,s.purpose,s.createdAt,s.revokedAt,(SELECT MAX(p.expiresAt) FROM nd_permits p WHERE s.id=p.secretId AND p.usedAt IS NULL AND p.expiresAt>?) permittedUntil FROM nd_secrets s WHERE s.nodeId=? ORDER BY s.id DESC`,
    Date.now(),
    nodeId,
  )
}
// Somente o agente pareado pode consumir uma autorização de uso, uma vez na próxima coleta.
export function consume(db: Store, a: AgentRow, d: z.infer<typeof useInput>, now: number) {
  const p = policyOf(a)
  if (a.mode !== 'network' || p.paused || p.maintenanceUntil > now) return { available: false }
  const entry = db.one<Secret & { actor: number; permit: number }>(
    `SELECT s.*,p.actor,p.id permit FROM nd_secrets s JOIN nd_nodes n ON n.id=s.nodeId JOIN nd_permits p ON p.secretId=s.id
 WHERE n.uid=? AND n.agentId=? AND n.source=? AND n.assetId IS NOT NULL AND s.purpose=? AND s.revokedAt IS NULL AND p.usedAt IS NULL AND p.expiresAt>? ORDER BY p.id DESC LIMIT 1`,
    d.uid,
    a.id,
    d.purpose,
    d.purpose,
    now,
  )
  if (!entry) return { available: false }
  const c = activityContext(db, entry.actor, a.unitId)
  if (!c || !can(c, 'infra.secrets.use') || !can(c, 'infra.devices.view')) return { available: false }
  db.run('UPDATE nd_permits SET usedAt=? WHERE id=?', now, entry.permit)
  audit(
    db,
    a.unitId,
    a.id,
    entry.nodeId,
    'Agente',
    entry.actor,
    'Consumiu autorização de leitura',
    entry.purpose + ' · v' + entry.version,
  )
  const raw = db.decrypt(
    'nd-secret:' + entry.nodeId + ':' + entry.purpose + ':' + entry.version,
    entry.content,
  )
  try {
    return { available: true, ...JSON.parse(raw.toString('utf8')) }
  } finally {
    raw.fill(0)
  }
}
export function credentialsAPI(route: InfraRegister) {
  const path = '/nodes/:id/credentials'
  route('put', path, 'infra.secrets.manage', (c, req) => {
    need(c, 'infra.devices.view')
    const n = getNode(c, req.params.id)
    const d = z
      .strictObject({
        purpose: z.enum(purposes),
        username: z
          .string()
          .trim()
          .max(100)
          .regex(/^[^\r\n\0]*$/),
        password: z
          .string()
          .min(1)
          .max(500)
          .regex(/^[^\r\n\0]+$/),
        reason: safeText(240, 4),
      })
      .parse(req.body)
    assertBusiness(
      n.assetId &&
        n.source === d.purpose &&
        c.db.one(
          "SELECT id FROM nd_agents WHERE id=? AND mode='network' AND revokedAt IS NULL",
          n.agentId,
        ),
      'Vincule um equipamento com o conector correspondente.',
    )
    const old = c.db.one<{ version: number }>(
      'SELECT version FROM nd_secrets WHERE nodeId=? AND purpose=? ORDER BY version DESC LIMIT 1',
      n.id,
      d.purpose,
    )
    const v = (old?.version ?? 0) + 1
    const now = Date.now()
    c.db.run(
      'UPDATE nd_secrets SET content=NULL,revokedAt=? WHERE nodeId=? AND purpose=? AND revokedAt IS NULL',
      now,
      n.id,
      d.purpose,
    )
    const cipher = c.db.encrypt(
      'nd-secret:' + n.id + ':' + d.purpose + ':' + v,
      JSON.stringify({ username: d.username, password: d.password }),
    )
    const key = c.db.add(
      'INSERT INTO nd_secrets(nodeId,purpose,version,content,createdAt) VALUES(?,?,?,?,?)',
      n.id,
      d.purpose,
      v,
      cipher,
      now,
    )
    log(c, n, 'Vinculou credencial de leitura', d.purpose + ' · v' + v)
    c.reason = d.reason
    return { id: key, version: v }
  })
  for (const grant of [true, false]) {
    route(
      'post',
      path + '/:secretId/' + (grant ? 'permit' : 'revoke'),
      grant ? 'infra.secrets.use' : 'infra.secrets.manage',
      (c, req) => {
        need(c, 'infra.devices.view')
        const n = getNode(c, req.params.id)
        const s = requireValue(
          c.db.one<Secret>(
            'SELECT id,purpose,version FROM nd_secrets WHERE id=? AND nodeId=? AND revokedAt IS NULL',
            param.parse(req.params.secretId),
            n.id,
          ),
        )
        const d = z.strictObject({ reason: safeText(240, 4) }).parse(req.body)
        const now = Date.now()
        c.db.run(
          'UPDATE nd_permits SET expiresAt=? WHERE secretId=? AND usedAt IS NULL AND expiresAt>?',
          now,
          s.id,
          now,
        )
        if (grant) {
          assertBusiness(
            n.assetId && c.db.one('SELECT id FROM nd_agents WHERE id=? AND revokedAt IS NULL', n.agentId),
            'Instalação inativa.',
          )
          c.db.run(
            'INSERT INTO nd_permits(secretId,actor,createdAt,expiresAt) VALUES(?,?,?,?)',
            s.id,
            c.actorId,
            now,
            now + 900000,
          )
        } else c.db.run('UPDATE nd_secrets SET revokedAt=?,content=NULL WHERE id=?', now, s.id)
        c.reason = d.reason
        log(
          c,
          n,
          grant ? 'Autorizou uma leitura por até 15 minutos' : 'Revogou credencial',
          s.purpose + ' · v' + s.version,
        )
        return { id: s.id }
      },
    )
  }
}
