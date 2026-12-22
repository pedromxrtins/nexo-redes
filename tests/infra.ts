import { generateKeyPairSync, randomBytes, sign } from 'node:crypto'
import assert from 'node:assert/strict'
import type { Client } from './fixture.ts'
import type { Reading } from '../shared/infra.ts'

export const agentVersion = { version: '3.0.0', platform: 'windows/amd64' }
export const batch = (samples: unknown[], results: unknown[] = []) => ({
  ...agentVersion,
  queued: 0,
  dropped: 0,
  samples,
  results,
})
export function sample(uid: string, fields: Partial<Reading> = {}) {
  return {
    uid,
    name: uid,
    family: 'host',
    state: 'up',
    source: 'agent',
    observedAt: Date.now(),
    metrics: { cpu: 8, disk: 41 },
    ...fields,
  }
}
export function clientAgent(base: string, id: number) {
  const k = generateKeyPairSync('ed25519')
  const publicKey = k.publicKey.export({ format: 'jwk' }).x!
  function prepare(method: string, data: unknown, ts = Date.now()) {
    const body = JSON.stringify(data),
      path = '/agent/v1/' + method,
      nonce = randomBytes(16).toString('hex')
    const signature = sign(
      null,
      Buffer.from('POST ' + path + '\n' + id + '\n' + ts + '\n' + nonce + '\n' + body),
      k.privateKey,
    ).toString('base64url')
    const headers = {
      'X-Nexo-Agent': '1',
      'X-Agent-Id': String(id),
      'X-Agent-Time': String(ts),
      'X-Agent-Nonce': nonce,
      'X-Agent-Signature': signature,
      'content-type': 'application/json',
    }
    return (raw = body) => fetch(base + path, { method: 'POST', headers, body: raw })
  }
  async function send(method: string, data: unknown, status = 200) {
    const response = await prepare(method, data)()
    const result = (await response.json()) as any
    assert.equal(response.status, status, method + ' ' + response.status + ' ' + (result.error || ''))
    return result
  }
  return {
    id,
    publicKey,
    prepare,
    send,
    pair: (code: string, status = 201) => send('pair', { ...agentVersion, code, publicKey }, status),
    sync: (samples: unknown[], status = 200) => send('sync', batch(samples), status),
  }
}
export async function pair(
  base: string,
  admin: Client,
  unitId: number,
  name = 'Central local',
  mode = 'network',
) {
  const d = await admin.send('/infra/agents', { unitId, name, mode })
  const agent = clientAgent(base, d.id)
  const registration = await agent.pair(d.code)
  assert.equal(registration.mode, mode)
  return { ...agent, code: d.code as string }
}
export async function attended(x: Awaited<ReturnType<typeof import('./business.ts').setup>>) {
  const a = await pair(x.base, x.admin, x.unitId, 'Endpoint autorizado', 'endpoint')
  await a.sync([sample('self', { name: 'Posto do participante' })])
  const n = (await x.admin.send('/infra/nodes'))[0]
  await x.admin.send('/infra/nodes/' + n.id + '/asset', { revision: 1, assetId: x.assets[0].id }, 'PUT')
  const profile = x.store.one<{ id: number }>("SELECT id FROM access_profiles WHERE code='client'")!.id
  const grant = {
    profiles: [profile],
    allow: ['support.share'],
    units: [x.unitId],
    companies: [x.companyId],
    revision: 0,
  }
  await x.admin.send('/access/users/4', grant, 'PUT')
  return { grant, n, a, path: '/infra/nodes/' + n.id + '/assistance' }
}
