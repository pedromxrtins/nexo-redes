import {
  defaultPolicy,
  type Policy,
  type Agent,
  type Reading,
  type NodeView,
  type Activity,
} from '../../shared/infra.ts'
import type { Response } from 'express'
import { can, need, scope, type Context, accessStamp, resolveAccess } from '../access/policy.ts'
import { Store, requireValue, Failure } from '../store.ts'
import { param } from '../validation.ts'
import type { Permission } from '../../shared/permissions.ts'
import type { Register, Run } from '../access/routes.ts'
import { agreements } from '../contracts/repository.ts'
export type AgentRow = Omit<Agent, 'policy' | 'status'> & {
  policy: string
  publicKey: string | null
  codeHash: string | null
  createdBy: number
  policyBy: number | null
}
export type NodeRow = {
  id: number
  agentId: number
  unitId: number
  companyId: number
  uid: string
  name: string
  assetId: number | null
  parentId: number | null
  firstAt: number
  lastAt: number
  edge: string
  port: string
  location: string
  family: Reading['family']
  source: Reading['source']
  state: Reading['state']
  ip: string
  mac: string
  serial: string
  data: string
  revision: number
}
export const agentSql = 'SELECT a.*,u.companyId FROM nd_agents a JOIN units u ON u.id=a.unitId'
export const nodeSql =
  'SELECT n.*,a.unitId,u.companyId FROM nd_nodes n JOIN nd_agents a ON a.id=n.agentId JOIN units u ON u.id=a.unitId'
export const allowed = (c: Context) => JSON.stringify(c.access.unitIds)
export function listScope(c: Context, query: { companyId?: unknown; unitId?: unknown }): Context {
  if (query.companyId === undefined && query.unitId === undefined) return c
  const company = query.companyId === undefined ? null : param.parse(query.companyId)
  const unit = query.unitId === undefined ? null : param.parse(query.unitId)
  const ids = c.db
    .all<{
      id: number
    }>(
      'SELECT id FROM units WHERE id IN (SELECT value FROM json_each(?)) AND (? IS NULL OR companyId=?) AND (? IS NULL OR id=?)',
      allowed(c),
      company,
      company,
      unit,
      unit,
    )
    .map((v) => v.id)
  return { ...c, access: { ...c.access, unitIds: ids } }
}
export function sinceDay(day: unknown) {
  if (day === undefined) return 0
  const days = param.parse(day)
  if (days > 365) throw new Failure('Use um período de até 365 dias.', 400)
  return Date.now() - days * 86400000
}
export const policyOf = (row: AgentRow): Policy => ({ ...defaultPolicy, ...JSON.parse(row.policy) })
export const dataOf = (row: NodeRow) =>
  JSON.parse(row.data) as Omit<
    Reading,
    | 'uid'
    | 'observedAt'
    | 'name'
    | 'family'
    | 'source'
    | 'state'
    | 'ip'
    | 'mac'
    | 'serial'
    | 'snapshot'
    | 'port'
  > & { configurationVerified?: boolean }
export function agentInfo(r: AgentRow, now = Date.now()): Agent {
  const { publicKey: _pk, codeHash: _code, createdBy: _author, policyBy: _by, ...visible } = r
  const policy = policyOf(r)
  const status = r.revokedAt
    ? 'Revogado'
    : !r.pairedAt
      ? r.expiresAt > now
        ? 'Aguardando instalação'
        : 'Código expirado'
      : now - (r.lastAt || r.pairedAt) >= policy.heartbeat * policy.misses * 1000
        ? 'Sem comunicação'
        : !r.lastAt
          ? 'Aguardando sinal'
          : policy.paused
            ? 'Automações pausadas'
            : policy.maintenanceUntil > now
              ? 'Manutenção'
              : 'Conectado'
  return { ...visible, policy, status }
}
export function byAgent(db: Store, id: number) {
  return requireValue(db.one<AgentRow>(agentSql + ' WHERE a.id=?', id))
}
export function getAgent(c: Context, value: unknown) {
  const row = byAgent(c.db, param.parse(value))
  scope(c, row.companyId, [row.unitId])
  return row
}
export function getUnit(c: Context, value: unknown) {
  const row = requireValue(
    c.db.one<{ id: number; companyId: number; name: string }>(
      'SELECT id,companyId,name FROM units WHERE id=?',
      param.parse(value),
    ),
  )
  scope(c, row.companyId, [row.id])
  return row
}
export function getNode(c: Context, value: unknown) {
  const row = requireValue(c.db.one<NodeRow>(nodeSql + ' WHERE n.id=?', param.parse(value)))
  scope(c, row.companyId, [row.unitId])
  return row
}
export function listAgents(c: Context, unitId?: number) {
  return c.db.all<AgentRow>(
    agentSql +
      ' WHERE a.unitId IN (SELECT value FROM json_each(?)) AND (? IS NULL OR a.unitId=?) ORDER BY a.id DESC',
    allowed(c),
    unitId ?? null,
    unitId ?? null,
  )
}
export function nodes(c: Context, unitId?: number, archive?: number) {
  if (archive) need(c, 'infra.agents.view')
  const filter = archive ? 'a.revokedAt IS NOT NULL AND a.id=?' : 'a.revokedAt IS NULL'
  return c.db.all<NodeRow>(
    nodeSql +
      ' WHERE ' +
      filter +
      ' AND a.unitId IN (SELECT value FROM json_each(?)) AND (? IS NULL OR a.unitId=?) ORDER BY n.name COLLATE NOCASE,n.id',
    ...(archive ? [archive] : []),
    allowed(c),
    unitId ?? null,
    unitId ?? null,
  )
}
export function audit(
  db: Store,
  unitId: number,
  agentId: number | null,
  nodeId: number | null,
  origin: string,
  userId: number | null,
  event: string,
  detail = '',
) {
  db.run(
    'INSERT INTO nd_audit(at,unitId,agentId,nodeId,userId,origin,event,detail) VALUES(?,?,?,?,?,?,?,?)',
    Date.now(),
    unitId,
    agentId,
    nodeId,
    userId,
    origin,
    event,
    detail,
  )
}
export function log(
  c: Context,
  record:
    | { unitId: number; agentId: number; id: number }
    | { unitId: number; id: number }
    | { id: number },
  event: string,
  detail = '',
) {
  c.event = event
  audit(
    c.db,
    'unitId' in record ? record.unitId : record.id,
    'agentId' in record ? record.agentId : 'unitId' in record ? record.id : null,
    'agentId' in record ? record.id : null,
    'Portal',
    c.actorId,
    event,
    detail,
  )
}
export function activity(c: Context, since = 0) {
  return c.db.all<Activity>(
    'SELECT * FROM nd_audit WHERE unitId IN (SELECT value FROM json_each(?)) AND at>=? ORDER BY at DESC,id DESC LIMIT 500',
    allowed(c),
    since,
  )
}
export type InfraRegister = (
  method: Parameters<Register>[0],
  path: string,
  permission: Extract<Permission, `infra.${string}`>,
  run: Run,
  mode?: Parameters<Register>[4],
) => void
export function infraGuard(route: Register): InfraRegister {
  return (method, path, permission, fn, mode) =>
    route(
      method,
      '/infra' + path,
      permission,
      (c, req, res) => {
        need(c, 'operations.technical', 'infra.access')
        return fn(c, req, res)
      },
      mode,
    )
}
export function conflict(message: string): never {
  throw new Failure(message, 409)
}
export function currentNodes(
  c: Context,
  rows: NodeRow[],
  agents: AgentRow[],
  assess: (r: NodeRow, p: Policy) => string[],
  now = Date.now(),
): NodeView[] {
  const map = new Map(agents.map((a) => [a.id, a]))
  const pendingUpdates = can(c, 'infra.actions.view')
    ? new Set(
        c.db
          .all<{
            nodeId: number
          }>(
            "SELECT j.nodeId FROM nd_jobs j JOIN nd_nodes n ON n.id=j.nodeId JOIN nd_agents a ON a.id=n.agentId WHERE j.finishedAt IS NULL AND json_extract(j.intent,'$.kind')='update' AND a.unitId IN (SELECT value FROM json_each(?))",
            allowed(c),
          )
          .map((v) => v.nodeId),
      )
    : new Set<number>()
  const contracts =
    can(c, 'contracts.view') &&
    can(c, 'contracts.list') &&
    can(c, 'contracts.assets.view') &&
    can(c, 'contracts.scope.view')
      ? agreements(c, 'contract').filter(
          (r) => r.state === 'Ativo' && r.terms.start <= c.day && (!r.terms.end || r.terms.end >= c.day),
        )
      : undefined
  const assets = c.db.all<{ id: number; unitId: number; ip: string; serial: string }>(
    'SELECT id,unitId,ip,serial FROM assets WHERE unitId IN (SELECT value FROM json_each(?))',
    allowed(c),
  )
  return rows.map(({ data, ...row }) => {
    const a = map.get(row.agentId)!
    const p = policyOf(a)
    const d = JSON.parse(data)
    delete d.parent
    delete d.configurationVerified
    if (a.revokedAt || !can(c, 'infra.actions.view')) delete d.capabilities
    else if (d.capabilities)
      d.capabilities = d.capabilities.filter((v: { kind: string }) => {
        if (v.kind === 'update') return !pendingUpdates.has(row.id)
        return !['profile', 'restore'].includes(v.kind) || can(c, 'infra.config.view')
      })
    const stale = !!a.revokedAt || now - row.lastAt >= p.heartbeat * p.misses * 1000
    const options = row.assetId
      ? []
      : assets.filter(
          (i) =>
            i.unitId === row.unitId &&
            ((i.serial && i.serial === row.serial) ||
              (i.ip && i.ip === row.ip && (!i.serial || !row.serial || i.serial === row.serial))),
        )
    const coverage = contracts
      ?.filter((r) => r.companyId === row.companyId && r.terms.units.includes(row.unitId))
      .map((r) => ({
        id: r.id,
        name: r.terms.name,
        covered: row.assetId !== null && r.terms.assets.includes(row.assetId),
      }))
    return {
      ...row,
      ...d,
      revokedAt: a.revokedAt,
      stale,
      issues: stale ? ['Medição desatualizada'] : assess({ ...row, data }, p),
      candidate: options.length === 1 ? options[0].id : undefined,
      coverage,
    }
  })
}
export function recheck(c: Context, res: Response) {
  const user = res.locals.current?.()
  if (!user || user.id !== c.actorId) throw new Failure('A sessão foi encerrada.', 401)
  const access = resolveAccess(c.db, user)
  if (accessStamp(access, true) !== accessStamp(c.access, true))
    throw new Failure('Seu acesso foi alterado. Reabra o registro.', 403)
  need({ ...c, access }, c.permission as Permission, 'infra.access', 'operations.technical')
}
