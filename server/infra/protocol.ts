import { releaseFor } from './release.ts'
import { createPublicKey, verify } from 'node:crypto'
import express, { type Express, type Request } from 'express'
import { z } from 'zod'
import { agentInfo as versionInfo, syncSchema } from '../../shared/infra.ts'
import { Failure, type Store } from '../store.ts'
import { digest } from '../security.ts'
import { type AgentRow, agentSql, audit, policyOf } from './repository.ts'
import { telemetry } from './telemetry.ts'
import { offers, answerJobs, lease, leaseInput } from './jobs.ts'
import { useInput, consume } from './credentials.ts'
const registration = z.strictObject({
  code: z.string().regex(/^[1-9]\d{0,10}\.[\w-]{43}$/),
  publicKey: z.string().regex(/^[\w-]{43}$/),
  ...versionInfo,
})
const invalid = (): never => {
  throw new Failure('Identidade inválida ou revogada.', 401)
}
function auth(db: Store, req: Request, path: string, raw: Buffer, now: number) {
  const id = req.get('X-Agent-Id') || '',
    ts = req.get('X-Agent-Time') || '',
    nonce = req.get('X-Agent-Nonce') || '',
    signature = req.get('X-Agent-Signature') || ''
  if (
    !/^[1-9]\d{0,10}$/.test(id) ||
    !/^\d{13}$/.test(ts) ||
    Math.abs(now - Number(ts)) > 300000 ||
    !/^([a-f0-9]{32})$/.test(nonce) ||
    !/^[\w-]{86}$/.test(signature)
  )
    return invalid()
  const a = db.one<AgentRow>(agentSql + ' WHERE a.id=?', Number(id))
  if (a?.revokedAt) {
    // O identificador recebido é uma alegação. A instalação já não tem chave aceita.
    if (
      !db.one(
        "SELECT id FROM nd_audit WHERE unitId=? AND agentId=? AND event='Envio recusado após revogação' AND at>=? LIMIT 1",
        a.unitId,
        a.id,
        now - 60000,
      )
    )
      audit(
        db,
        a.unitId,
        a.id,
        null,
        'Protocolo',
        null,
        'Envio recusado após revogação',
        'Origem não autenticada · no máximo um registro por minuto',
      )
    return invalid()
  }
  if (!a?.publicKey) return invalid()
  const key = createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: a.publicKey! }, format: 'jwk' })
  const signed = Buffer.concat([
    Buffer.from('POST ' + path + '\n' + id + '\n' + ts + '\n' + nonce + '\n'),
    raw,
  ])
  if (!verify(null, signed, key, Buffer.from(signature, 'base64url'))) return invalid()
  if (!db.run('INSERT OR IGNORE INTO nd_nonce VALUES(?,?,?)', a.id, nonce, now).changes)
    throw new Failure('Requisição já recebida.', 409)
  return a
}
export function installProtocol(app: Express, db: Store) {
  let since = 0,
    failures = 0
  const base = '/agent/v1/'
  app.use(
    '/agent',
    (req, res, next) => {
      res.setHeader('Cache-Control', 'no-store')
      if (
        req.method !== 'POST' ||
        req.get('Origin') ||
        req.get('Cookie') ||
        req.get('Sec-Fetch-Site') ||
        req.get('X-Nexo-Agent') !== '1' ||
        !req.is('application/json')
      )
        return next(new Failure('Transporte exclusivo do agente.', 403))
      next()
    },
    express.raw({ type: 'application/json', limit: '2mb', inflate: false }),
  )
  for (const verb of ['pair', 'sync', 'lease', 'credential', 'release'] as const) {
    const path = base + verb
    app.post(path, (req, res) => {
      const now = Date.now()
      const payload = req.body
      if (!Buffer.isBuffer(payload) || !payload.length || req.originalUrl !== path)
        throw new Failure('Envelope inválido.')
      if (verb === 'pair') {
        if (now - since >= 60000) {
          since = now
          failures = 0
        }
        if (failures >= 30) throw new Failure('Aguarde para parear.', 429)
        failures++
        const d = registration.parse(json(payload))
        const a = db.one<AgentRow>(
          agentSql +
            ' WHERE a.id=? AND a.codeHash=? AND a.expiresAt>? AND a.pairedAt IS NULL AND a.revokedAt IS NULL',
          Number(d.code.split('.')[0]),
          digest(d.code),
          now,
        )
        if (!a || Buffer.from(d.publicKey, 'base64url').toString('base64url') !== d.publicKey)
          return invalid()
        db.tx(() => {
          db.run(
            'UPDATE nd_agents SET publicKey=?,codeHash=NULL,pairedAt=?,version=?,platform=? WHERE id=?',
            d.publicKey,
            now,
            d.version,
            d.platform,
            a.id,
          )
          audit(
            db,
            a.unitId,
            a.id,
            null,
            'Agente',
            null,
            'Pareamento concluído',
            d.platform + ' · ' + d.version,
          )
        })
        failures--
        res.status(201).json({ id: a.id, mode: a.mode, heartbeat: policyOf(a).heartbeat })
        return
      }
      const a = auth(db, req, path, payload, now)
      const input = json(payload)
      if (verb === 'release') return releaseFor(db, a, input, res)
      if (verb === 'lease') {
        res.json(db.tx(() => lease(db, a, leaseInput.parse(input), now)))
        return
      }
      if (verb === 'credential') {
        res.json(db.tx(() => consume(db, a, useInput.parse(input), now)))
        return
      }
      const body = syncSchema.parse(input)
      if (body.platform !== a.platform)
        throw new Failure('Mudança de plataforma exige novo pareamento.', 403)
      const response = db.tx(() => {
        answerJobs(db, a, body.results, now)
        const counts = telemetry(db, a, body, now)
        return {
          accepted: body.samples.length,
          ...counts,
          mode: a.mode,
          heartbeat: policyOf(a).heartbeat,
          jobs: offers(db, a, now),
        }
      })
      res.json(response)
    })
  }
  app.use('/agent', () => {
    throw new Failure('Recurso indisponível.', 404)
  })
}
function json(raw: Buffer): unknown {
  try {
    return JSON.parse(raw.toString('utf8'))
  } catch {
    throw new Failure('Envelope inválido.')
  }
}
