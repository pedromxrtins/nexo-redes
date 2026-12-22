import { startMonitoring } from './infra/api.ts'
import { startRoutines } from './contracts/routines.ts'
import { resolve } from 'node:path'
import { createServer } from 'node:http'
import { Store } from './store.ts'
import { makeApp, portalOrigin } from './app.ts'
import { bootstrap } from './auth.ts'
import { expireCopies } from './tasks.ts'
import { watchPortal } from './control.ts'

const origin = portalOrigin(process.env.NEXO_ORIGIN)
const port = Number(process.env.PORT ?? 4317)
const localAI = !process.argv.includes('--sem-ia')
const model = localAI ? process.env.NEXO_OLLAMA_MODEL?.trim() : undefined
if (model && (!/^[\w.-]+(:[\w.-]+)?$/.test(model) || /cloud/i.test(model)))
  throw new Error('Selecione um modelo local do Ollama.')
if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Porta inválida.')
const directory = resolve(process.env.NEXO_DATA_DIR || '.data', 'private')
const db = new Store({
  directory,
  rentalsEnabled: process.env.NEXO_LOCACOES !== '0',
  model,
  origin,
  localAI,
})
const app = makeApp(db)
let ready = false
const server = createServer((req, res) => {
  if (!ready) {
    res.writeHead(503, { 'Retry-After': '1' })
    res.end('Portal iniciando.')
    return
  }
  app(req, res)
})
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(
    e.code === 'EADDRINUSE'
      ? 'A porta já está em uso. Verifique se o Nexo está aberto ou defina PORT.'
      : e.message,
  )
  db.close()
  process.exitCode = 1
})
server.listen(port, '127.0.0.1', async () => {
  // Reserve a porta antes de criar a conta ou emitir o código de primeiro acesso.
  let code: string | undefined
  try {
    code = await bootstrap(db)
    expireCopies(db)
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'Falha ao iniciar o portal.')
    process.exitCode = 1
    server.close(() => db.close())
    return
  }
  const releaseRoutines = startRoutines(db)
  const releaseMonitoring = startMonitoring(db)
  ready = true
  const cleanup = setInterval(() => expireCopies(db), 3600000)
  cleanup.unref()
  console.log(
    'Nexo · ' +
      (origin ? 'PORTAL VIA HTTPS' : 'PORTAL LOCAL') +
      ' · ' +
      (origin || 'http://127.0.0.1:' + port),
  )
  if (origin) console.log('Aguardando o proxy HTTPS local em 127.0.0.1:' + port + '.')
  if (code) console.log('Código do primeiro administrador (30 min, uso único): ' + code)
  console.log('Ctrl+C encerra este serviço.')
  let stopping = false
  const releasePortal = watchPortal(directory, port, stop)
  function stop() {
    if (stopping) return
    stopping = true
    releasePortal?.()
    releaseRoutines()
    releaseMonitoring()
    clearInterval(cleanup)
    server.close(() => db.close())
  }
  for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, stop)
})
