import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:net'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
import { join } from 'node:path'
import { temporary, Client } from './fixture.ts'
import { requestPortalStop } from '../server/control.ts'

test(
  'portal local encerra e reabre na mesma pasta preservando os dados',
  { timeout: 20000 },
  async (t) => {
    const root = temporary()
    t.after(root.remove)
    const socket = createServer()
    socket.listen(0, '127.0.0.1')
    await once(socket, 'listening')
    const host = socket.address()
    assert.ok(host && typeof host !== 'string')
    const port = host.port
    const closed = once(socket, 'close')
    socket.close()
    await closed
    const env = {
      ...process.env,
      PORT: String(port),
      NEXO_DATA_DIR: root.dir,
      NEXO_OLLAMA_MODEL: 'modelo-local',
      NEXO_LOCACOES: '1',
      NEXO_ORIGIN: '',
    }
    const run = (file: string) =>
      spawn(process.execPath, [file, '--sem-ia'], {
        windowsHide: true,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
    const personal = 'Uma senha escolhida na segunda sessão'
    async function cycle(phase: 1 | 2 | 3) {
      const fresh = phase === 1
      const app = run('server/index.ts')
      let errors = ''
      app.stderr.on('data', (d) => {
        errors += d
      })
      const exited = once(app, 'exit')
      const ready = once(app.stdout, 'data')
      try {
        await Promise.race([
          ready,
          exited.then(() => {
            throw new Error('O Nexo não iniciou. ' + errors)
          }),
        ])
        const client = new Client('http://127.0.0.1:' + port)
        if (phase === 3)
          await client.send('/login', { username: 'admin', password: 'admin' }, 'POST', 401)
        await client.send('/login', { username: 'admin', password: phase === 3 ? personal : 'admin' })
        const workspace = await client.data()
        assert.equal(workspace.people.length, 1)
        assert.equal(workspace.ai, false)
        assert.equal(workspace.security.initialPassword, phase !== 3)
        if (phase === 2)
          await client.send('/account/security', { currentPassword: 'admin', newPassword: personal })
        assert.equal(workspace.rentalsEnabled, true)
        assert.equal(workspace.companies.length, fresh ? 0 : 1)
        for (const rows of [
          workspace.assets,
          workspace.tickets,
          workspace.tasks,
          workspace.files,
          workspace.kits,
          workspace.rentals,
          workspace.reports,
          workspace.designs,
        ])
          assert.equal(rows.length, 0)
        const name = 'Persistência de teste'
        assert.equal(
          (await client.data()).companies.some((c) => c.name === name),
          !fresh,
        )
        if (fresh) await client.send('/companies', { name, unit: { name: 'Matriz' } })
        assert.equal(
          requestPortalStop(join(root.dir, 'private'), port === 65535 ? port - 1 : port + 1),
          false,
        )
        const stop = run('scripts/stop.ts')
        assert.equal((await once(stop, 'exit'))[0], 0)
        assert.equal((await exited)[0], 0, errors)
      } finally {
        if (app.exitCode === null && app.signalCode === null) {
          app.kill()
          await exited
        }
      }
    }
    await cycle(1)
    await cycle(2)
    await cycle(3)
  },
)
