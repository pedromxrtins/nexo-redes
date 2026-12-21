import { spawn } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir, homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { once } from 'node:events'
import { z } from 'zod'

async function availablePort() {
  const listener = createServer()
  listener.listen(0, '127.0.0.1')
  await once(listener, 'listening')
  const address = listener.address()
  listener.close()
  await once(listener, 'close')
  if (!address || typeof address === 'string') throw new Error('Porta local indisponível.')
  return address.port
}
const modelList = z.object({
  models: z.array(
    z.object({
      name: z.string(),
      size: z.number(),
      remote_model: z.string().optional(),
      remote_host: z.string().optional(),
    }),
  ),
})
export function chooseModel(data: unknown, preferred?: string) {
  const list = modelList
    .parse(data)
    .models.filter((m) => m.size > 0 && !m.remote_host && !m.remote_model && !/cloud|embed/i.test(m.name))
  const wanted = preferred
    ? list.find((m) => m.name === preferred || m.name === preferred + ':latest')
    : list.sort((a, b) => a.size - b.size)[0]
  if (!wanted) throw new Error('Modelo local não encontrado.')
  return wanted.name
}

// Fluxo opt-in. Um processo de curta duração em porta livre não interfere na instância pessoal.
export async function withPrivateOllama<T>(
  preferred: string | undefined,
  work: (origin: string, model: string) => Promise<T>,
): Promise<T> {
  const port = await availablePort()
  const host = '127.0.0.1:' + port,
    origin = 'http://' + host
  const temp = mkdtempSync(join(tmpdir(), 'nexo-ollama-'))
  const models = process.env.OLLAMA_MODELS || join(homedir(), '.ollama', 'models')
  const env = {
    ...process.env,
    HOME: temp,
    USERPROFILE: temp,
    OLLAMA_HOST: host,
    OLLAMA_MODELS: models,
    OLLAMA_NOPRUNE: '1',
    OLLAMA_NO_CLOUD: '1',
    OLLAMA_CONTEXT_LENGTH: '2048',
    OLLAMA_NUM_PARALLEL: '1',
    OLLAMA_KEEP_ALIVE: '0',
    OLLAMA_ORIGINS: '',
  }
  delete (env as NodeJS.ProcessEnv).NEXO_ARCHIVE_PASSWORD
  const proc = spawn(process.platform === 'win32' ? 'ollama.exe' : 'ollama', ['serve'], {
    windowsHide: true,
    stdio: 'ignore',
    env,
  })
  let stopped = false
  const ended = new Promise<void>((resolve) => {
    const stop = () => {
      stopped = true
      resolve()
    }
    proc.once('close', stop)
    proc.once('error', stop)
  })
  const finish = () => {
    if (!stopped) proc.kill()
  }
  process.once('exit', finish)
  try {
    for (let i = 0; i < 65 && !stopped; i++) {
      const res = await fetch(origin + '/api/tags', {
        signal: AbortSignal.timeout(800),
        redirect: 'error',
      }).catch(() => null)
      if (res?.ok && !stopped) {
        const selected = chooseModel(await res.json(), preferred)
        if (stopped) break
        return await work(origin, selected)
      }
      await delay(220)
    }
    throw new Error('Ollama indisponível.')
  } finally {
    finish()
    await ended
    process.off('exit', finish)
    if (dirname(temp) === tmpdir()) rmSync(temp, { recursive: true, force: true, maxRetries: 3 })
  }
}
