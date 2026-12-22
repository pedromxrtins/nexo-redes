import { z } from 'zod'
import { lstat, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { Response } from 'express'
import { agentInfo } from '../../shared/infra.ts'
import { digest } from '../security.ts'
import { type Store, Failure } from '../store.ts'
import { type AgentRow, audit, byAgent } from './repository.ts'
import { lease, leaseInput } from './jobs.ts'
const hex = z.string().regex(/^[a-f0-9]{64}$/)
const manifest = z.strictObject({
  version: z.string().regex(/^\d{1,6}\.\d{1,6}\.\d{1,6}$/),
  platform: agentInfo.platform,
  sha256: hex,
  signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/),
})
const request = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('manifest') }),
  z.strictObject({ action: z.literal('download'), permit: leaseInput, sha256: hex }),
])
async function bytes(folder: string, file: string, limit: number) {
  const path = join(folder, file)
  const info = await lstat(path)
  if (!info.isFile() || info.size < 1 || info.size > limit) throw new Error()
  const data = await readFile(path)
  if (data.length !== info.size) throw new Error()
  return data
}
export async function releaseFor(db: Store, a: AgentRow, input: unknown, res: Response) {
  const op = request.parse(input)
  const platform = agentInfo.platform.parse(a.platform)
  const folder = join(db.options.releases ?? resolve('output/releases'), platform.replace('/', '-'))
  let published: z.infer<typeof manifest>
  try {
    const data = await bytes(folder, 'manifest.json', 2048)
    published = manifest.parse(JSON.parse(data.toString()))
    if (published.platform !== platform) throw new Error()
  } catch {
    throw new Failure('Nenhuma atualização disponível.', 404)
  }
  const check = () => {
    const current = byAgent(db, a.id)
    if (current.revokedAt || current.publicKey !== a.publicKey || current.platform !== a.platform)
      throw new Failure('Identidade revogada.', 401)
    if (op.action === 'download') {
      const grant = op.permit
      const j = db.one<{ digest: string }>(
        "SELECT json_extract(intent,'$.packageDigest') digest FROM nd_jobs WHERE id=? AND json_extract(intent,'$.kind')='update'",
        grant.id,
      )
      if (
        !j ||
        j.digest !== published.sha256 ||
        op.sha256 !== published.sha256 ||
        !grant.delivery ||
        grant.uid !== 'self' ||
        !lease(db, current, grant, Date.now()).continue
      )
        throw new Failure('Atualização sem autorização vigente.', 409)
    }
  }
  check()
  if (op.action === 'manifest') {
    res.json(published)
    return
  }
  const data = await bytes(folder, 'nexo-agent.bin', 96 * 1024 * 1024).catch(() => null)
  if (!data || digest(data) !== published.sha256)
    throw new Failure('O pacote diverge do manifesto publicado.', 409)
  check()
  audit(
    db,
    a.unitId,
    a.id,
    null,
    'Agente',
    null,
    'Obteve atualização autorizada',
    'Operação #' + op.permit.id + ' · ' + published.version,
  )
  res.type('application/octet-stream').send(data)
}
