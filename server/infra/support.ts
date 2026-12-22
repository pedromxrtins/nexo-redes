import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { userById } from '../auth.ts'
import { denied, Failure, requireValue, type Store } from '../store.ts'
import { id } from '../validation.ts'
import { safeText, type Invitation, type SupportFrame } from '../../shared/infra.ts'
import { need, scope, assertBusiness, resolveAccess, type Context } from '../access/policy.ts'
import type { Register } from '../access/routes.ts'
import {
  log,
  audit,
  getNode,
  agentInfo,
  nodeSql,
  byAgent,
  type NodeRow,
  type InfraRegister,
} from './repository.ts'

type Session = Invitation & {
  operatorId: number
  recipient: number
  operatorSession: string
  viewerSession?: string
  unitId: number
  nodeId: number
  agentId: number
  assetId: number
  seen: number
  received: number
  frame?: Buffer
  timeout?: NodeJS.Timeout
}
const now = () => Date.now()
function eligible(db: Store, userId: number, unit: number, external: boolean) {
  const u = userById(db, userId)
  if (!u?.active) return false
  const access = resolveAccess(db, u)
  return (
    access.unitIds.includes(unit) &&
    access.external === external &&
    (external
      ? u.unitId === unit && access.permissions.includes('support.share')
      : ['infra.devices.view', 'infra.access', 'infra.support', 'operations.technical'].every((k) =>
          access.permissions.includes(k as 'infra.access'),
        ))
  )
}
function ready(db: Store, node: NodeRow) {
  const agent = agentInfo(byAgent(db, node.agentId))
  return (
    agent.mode === 'endpoint' &&
    node.uid === 'self' &&
    node.source === 'agent' &&
    !!node.assetId &&
    agent.status === 'Conectado' &&
    ['up', 'degraded'].includes(node.state) &&
    now() - node.lastAt < agent.policy.heartbeat * agent.policy.misses * 1000
  )
}
function active(db: Store, hash: string, actor: number) {
  return !!db.one(
    'SELECT 1 FROM sessions WHERE hash=? AND userId=? AND seenAt>? AND createdAt>?',
    hash,
    actor,
    now() - 1800000,
    now() - 43200000,
  )
}
// Uma imagem recente em memória por sessão. A auditoria persiste decisões e horários sem conteúdo da tela.
export function supportAPI(route: InfraRegister, register: Register) {
  const running = new Map<string, Session>()
  function erase(s: Session) {
    s.frame?.fill(0)
    s.frame = undefined
    if (s.timeout) clearTimeout(s.timeout)
    running.delete(s.id)
  }
  function end(db: Store, s: Session, label: string, actor: number | null) {
    erase(s)
    audit(
      db,
      s.unitId,
      s.agentId,
      s.nodeId,
      'Assistência',
      actor,
      label,
      'Operador #' + s.operatorId + ' · Participante #' + s.recipient,
    )
  }
  function arm(db: Store, s: Session) {
    if (s.timeout) clearTimeout(s.timeout)
    const until = Math.min(
      s.expiresAt,
      s.seen + 15000,
      s.startedAt ? (s.received || s.startedAt) + 15000 : s.expiresAt,
    )
    s.timeout = setTimeout(
      () => {
        if (!running.has(s.id)) return
        try {
          end(db, s, 'Sessão expirada ou participante desconectado', null)
        } catch {
          erase(s)
        }
      },
      Math.max(1, until - now()),
    ).unref()
  }
  function current(c: Context, key: unknown, external: boolean, hash: string) {
    const s = requireValue(running.get(String(key)))
    if (
      external
        ? s.recipient !== c.actorId || (!!s.viewerSession && s.viewerSession !== hash)
        : s.operatorId !== c.actorId || s.operatorSession !== hash
    )
      denied()
    const node = c.db.one<NodeRow>(nodeSql + ' WHERE n.id=?', s.nodeId)
    if (
      !node ||
      node.assetId !== s.assetId ||
      node.unitId !== s.unitId ||
      !ready(c.db, node) ||
      !eligible(c.db, s.operatorId, s.unitId, false) ||
      !eligible(c.db, s.recipient, s.unitId, true) ||
      !active(c.db, s.operatorSession, s.operatorId) ||
      (s.viewerSession && !active(c.db, s.viewerSession, s.recipient)) ||
      now() >= s.expiresAt ||
      now() - s.seen >= 15000 ||
      (s.startedAt && now() - (s.received || s.startedAt) >= 15000)
    ) {
      end(c.db, s, 'Sessão encerrada por prazo ou alteração de acesso', null)
      throw new Failure('Sessão encerrada. Solicite outra autorização.', 410)
    }
    scope(c, node.companyId, [node.unitId])
    return s
  }
  route('get', '/nodes/:id/assistance', 'infra.support', (c, req) => {
    need(c, 'infra.devices.view')
    const n = getNode(c, req.params.id)
    if (!ready(c.db, n)) return []
    return c.db
      .all<{
        id: number
        name: string
      }>(
        "SELECT id,name FROM users WHERE unitId=? AND active=1 AND role='client' ORDER BY name",
        n.unitId,
      )
      .filter((u) => eligible(c.db, u.id, n.unitId, true))
  })
  route('post', '/nodes/:id/assistance', 'infra.support', (c, req, res) => {
    need(c, 'infra.devices.view')
    const n = getNode(c, req.params.id),
      d = z.strictObject({ recipient: id, reason: safeText(200, 4) }).parse(req.body)
    assertBusiness(
      ready(c.db, n),
      'Vincule o endpoint ao inventário e aguarde o sinal sem pausa de manutenção.',
    )
    assertBusiness(
      eligible(c.db, d.recipient, n.unitId, true),
      'A conta precisa ter autorização de compartilhamento na unidade.',
      403,
    )
    assertBusiness(
      running.size < 24 &&
        ![...running.values()].some((v) => v.operatorId === c.actorId || v.recipient === d.recipient),
      'Já há um atendimento em andamento. Encerre a sessão anterior.',
    )
    const s: Session = {
      id: randomUUID(),
      recipient: d.recipient,
      operatorId: c.actorId!,
      operatorSession: res.locals.sessionHash,
      agentId: n.agentId,
      nodeId: n.id,
      assetId: n.assetId!,
      unitId: n.unitId,
      reason: d.reason,
      endpoint: n.name,
      operator: res.locals.user.name,
      expiresAt: now() + 180000,
      startedAt: null,
      received: 0,
      seen: now(),
    }
    running.set(s.id, s)
    arm(c.db, s)
    c.reason = d.reason
    log(c, n, 'Solicitou assistência com consentimento', 'Participante #' + d.recipient)
    return { id: s.id, expiresAt: s.expiresAt }
  })
  route('get', '/assistance/:key/view', 'infra.support', (c, req, res): SupportFrame => {
    need(c, 'infra.devices.view')
    const s = current(c, req.params.key, false, res.locals.sessionHash)
    s.seen = now()
    arm(c.db, s)
    const fresh = s.frame && s.received > Number(req.query.after || 0)
    return {
      expiresAt: s.expiresAt,
      state: s.startedAt ? 'live' : 'waiting',
      ...(fresh ? { image: s.frame!.toString('base64'), at: s.received } : {}),
    }
  })
  route('post', '/assistance/:key/stop', 'infra.support', (c, req, res) => {
    const s = current(c, req.params.key, false, res.locals.sessionHash)
    end(c.db, s, 'Técnico encerrou a assistência', c.actorId)
    return { closed: true }
  })
  register('get', '/assistance', 'support.share', (c): Invitation[] => {
    if (!c.access.external) denied()
    return [...running.values()]
      .filter(
        (s) =>
          s.recipient === c.actorId &&
          !s.startedAt &&
          s.expiresAt > now() &&
          c.access.unitIds.includes(s.unitId),
      )
      .map(({ id, expiresAt, endpoint, operator, reason, startedAt }) => ({
        id,
        expiresAt,
        endpoint,
        operator,
        reason,
        startedAt,
      }))
  })
  register('post', '/assistance/:key/decision', 'support.share', (c, req, res) => {
    const s = current(c, req.params.key, true, res.locals.sessionHash)
    const { share } = z.strictObject({ share: z.boolean() }).parse(req.body)
    if (!share) {
      end(
        c.db,
        s,
        s.startedAt ? 'Participante encerrou o compartilhamento' : 'Participante recusou a sessão',
        c.actorId,
      )
      return { closed: true }
    }
    assertBusiness(!s.startedAt, 'A sessão já iniciou.')
    s.viewerSession = res.locals.sessionHash
    s.startedAt = now()
    s.expiresAt = s.startedAt + 900000
    arm(c.db, s)
    audit(
      c.db,
      s.unitId,
      s.agentId,
      s.nodeId,
      'Assistência',
      c.actorId,
      'Autorizou uma janela por até 15 minutos',
      'Operador #' + s.operatorId,
    )
    return { expiresAt: s.expiresAt }
  })
  register(
    'post',
    '/assistance/:key/frame',
    'support.share',
    (c, req, res) => {
      const s = current(c, req.params.key, true, res.locals.sessionHash)
      assertBusiness(
        s.startedAt && s.viewerSession === res.locals.sessionHash,
        'O participante precisa confirmar a sessão.',
        403,
      )
      if (now() - s.received < 700) throw new Failure('Aguarde o próximo quadro.', 429)
      const d = z
        .strictObject({
          jpeg: z
            .string()
            .max(88000)
            .regex(/^\/9j\/[A-Za-z0-9+/]+={0,2}$/),
        })
        .parse(req.body)
      const frame = Buffer.from(d.jpeg, 'base64')
      assertBusiness(
        frame.length >= 64 && frame.at(-2) === 255 && frame.at(-1) === 217,
        'Quadro inválido.',
        400,
      )
      s.frame?.fill(0)
      s.frame = frame
      s.received = now()
      arm(c.db, s)
      return { expiresAt: s.expiresAt }
    },
    'read',
  )
}
