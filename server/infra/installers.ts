import { readFile, lstat } from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { z } from 'zod'
import { digest } from '../security.ts'
import { requireValue, Failure } from '../store.ts'
import type { Installer } from '../../shared/infra.ts'
import { recheck, type InfraRegister } from './repository.ts'
const manifest = z
  .array(
    z.strictObject({
      platform: z.enum(['windows-amd64', 'windows-arm64', 'linux-amd64', 'linux-arm64']),
      version: z.string().regex(/^\d+\.\d+\.\d+$/),
      name: z.string().regex(/^nexo-agent-[\d.]+-(?:windows|linux)-(?:amd64|arm64)\.zip$/),
      bytes: z.int().min(1).max(100000000),
      sha256: z.string().regex(/^[a-f0-9]{64}$/),
    }),
  )
  .max(4)
async function releases(dir: string): Promise<Installer[]> {
  try {
    const index = await readFile(join(dir, 'index.json'), 'utf8')
    return manifest
      .parse(JSON.parse(index))
      .filter((v) => v.name === 'nexo-agent-' + v.version + '-' + v.platform + '.zip')
  } catch {
    return []
  }
}
export function installersAPI(route: InfraRegister) {
  route('get', '/installers', 'infra.agents.pair', async (c, _req, res) => {
    const rows = await releases(c.db.options.installers || resolve('output/agents'))
    recheck(c, res)
    return rows
  })
  route(
    'get',
    '/installers/:platform',
    'infra.agents.pair',
    async (c, req, res) => {
      const dir = c.db.options.installers || resolve('output/agents')
      const v = requireValue((await releases(dir)).find((v) => v.platform === req.params.platform))
      const full = join(dir, v.name)
      const entry = await lstat(full).catch(() => null)
      if (!entry?.isFile() || entry.size !== v.bytes)
        throw new Failure('O pacote está indisponível.', 409)
      const data = await readFile(full)
      if (digest(data) !== v.sha256) throw new Failure('Pacote divergente da versão publicada.', 409)
      recheck(c, res)
      c.event = 'Baixou instalador do agente · ' + v.platform + ' · ' + v.version
      res.attachment(v.name).type('application/zip').send(data)
    },
    'audited',
  )
}
