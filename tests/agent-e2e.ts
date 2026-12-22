import { test } from 'node:test'
import assert from 'node:assert/strict'
import { exec, localRelay } from './go.ts'
import { setTimeout as wait } from 'node:timers/promises'
import { readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { generateKeyPairSync } from 'node:crypto'
import { publishAgent } from '../scripts/sign-agent.ts'
import { setup } from './business.ts'
import type { NodeView } from '../shared/infra.ts'
import { reconcile } from '../server/infra/events.ts'

const outage = Math.min(60, Math.max(0, Number(process.env.NEXO_OUTAGE_MINUTES) || 0))
test('Agente compilado • pareamento, falha de comunicação, reinícios, fila, atualização e revogação', async (t) => {
  const x = await setup(t)
  const file = join(x.dir, process.platform === 'win32' ? 'nexo-agent.exe' : 'nexo-agent')
  const build = (path: string, version = '3.0.0') =>
    exec(
      'go',
      [
        'build',
        '-buildvcs=false',
        '-trimpath',
        '-ldflags',
        '-X main.version=' + version,
        '-o',
        path,
        '.',
      ],
      '',
      0,
      join(process.cwd(), 'agent'),
    )
  await build(file)
  const data = join(x.dir, 'state')
  const run = (cmd: string, other: string[] = [], input = '', status = 0) =>
    exec(file, [cmd, '--data', data, ...other], input, status)
  assert.match(await run('self-test'), /3\.0\.0 .* ok/)
  const relay = await localRelay(t, x.base)
  const { origin } = relay
  const d = await x.admin.send('/infra/agents', {
    name: 'Unidade de bancada',
    mode: 'network',
    unitId: x.unitId,
  })
  assert.match(await run('pair', ['--server', origin], d.code), /sucesso/)
  assert.ok(!readFileSync(join(data, 'identity.bin')).includes(d.code))
  const cfg = {
    targets: [
      {
        uid: 'portal',
        name: 'Saúde de bancada',
        family: 'service',
        type: 'http',
        address: origin + '/health',
        parent: 'self',
        tags: { contains: 'OK' },
      },
    ],
  }
  writeFileSync(join(data, 'agent.json'), JSON.stringify(cfg))
  await run('supervise-once')
  const rows = (await x.admin.send('/infra/nodes')) as NodeView[]
  assert.equal(rows.length, 2)
  const machine = rows.find((v) => v.uid === 'self')!
  assert.ok(machine.metrics.ramGB)
  const child = rows.find((v) => v.uid === 'portal')!
  assert.equal(child.parentId, machine.id)
  assert.equal(child.metrics.serviceUp, 1)
  const original = machine.lastAt
  const before = Date.now()
  relay.disconnect()
  const count = Math.max(2, outage)
  console.log('Início da interrupção', new Date(before).toISOString(), count, 'reinícios')
  for (let n = 0; n < count; n++) {
    await run('once', [], '', 1)
    if (outage) await wait(Math.max(1, before + (n + 1) * 60000 - Date.now()))
    if (n === 2) {
      reconcile(x.store, x.unitId)
      assert.ok(
        x.store.one(
          'SELECT id FROM nd_incidents WHERE agentId=? AND nodeId IS NULL AND closedAt IS NULL',
          d.id,
        ),
      )
    }
  }
  const current = Date.now()
  const batches = readdirSync(data).filter((v) => v.endsWith('.batch'))
  assert.equal(batches.length, count)
  for (const b of batches) assert.ok(!readFileSync(join(data, b)).includes('Saúde de bancada'))
  assert.match(await run('status'), new RegExp(count + ' lotes'))
  relay.reconnect()
  await run('once')
  assert.match(await run('status'), /0 lotes/)
  const history = x.store.all<{ observedAt: number; receivedAt: number }>(
    'SELECT * FROM nd_samples WHERE nodeId=? ORDER BY observedAt',
    machine.id,
  )
  assert.equal(history.length, count + 2)
  assert.equal(history[0].observedAt, original)
  assert.equal(new Set(history.map((v) => v.observedAt)).size, history.length)
  assert.ok(
    history
      .slice(1, -1)
      .every((v) => v.observedAt >= before && v.observedAt <= current && v.receivedAt >= current),
  )
  assert.ok(
    !x.store.one(
      'SELECT id FROM nd_incidents WHERE agentId=? AND nodeId IS NULL AND closedAt IS NULL',
      d.id,
    ),
  )
  t.diagnostic(
    'Interrupção de ' + (current - before) + ' ms • ' + count + ' lotes recuperados, sem repetição',
  )
  const releases = join(x.dir, 'releases')
  x.store.options.releases = releases
  const folder = process.env.NEXO_AGENT_UPDATE_LOCAL === '1'
  if (outage >= 30) assert.equal((await x.admin.raw('/infra/nodes')).status, 401)
  const operator = x.session(1)
  const key = generateKeyPairSync('ed25519')

  const version = '3.0.1'
  const executable = join(x.dir, 'agent-new.bin')
  await build(executable, version)
  const platform =
    (process.platform === 'win32' ? 'windows' : 'linux') +
    '/' +
    (process.arch === 'x64' ? 'amd64' : process.arch)
  const pkg = join(releases, platform.replace('/', '-'))
  const release = {
    directory: folder ? pkg : 'portal',
    publicKey: key.publicKey.export({ format: 'jwk' }).x,
  }
  const manifest = publishAgent(key.privateKey, version, platform, executable, pkg)
  writeFileSync(join(data, 'agent.json'), JSON.stringify({ ...cfg, release }))
  writeFileSync(join(data, 'candidate.json'), JSON.stringify(manifest))
  writeFileSync(join(data, 'candidate.bin'), Buffer.from('pacote inválido'))
  await run('supervise-once')
  assert.equal(
    x.store.one<{ version: string }>('SELECT version FROM nd_agents WHERE id=?', d.id)?.version,
    '3.0.0',
  )
  const view = async () =>
    ((await operator.send('/infra/nodes')) as NodeView[]).find((v) => v.uid === 'self')!
  const update = (await view()).capabilities?.find((v) => v.kind === 'update')
  assert.ok(update)
  const action = {
    action: update.id,
    hash: update.hash,
    reason: 'Liberação do grupo piloto',
    startsAt: Date.now() - 5000,
    expiresAt: Date.now() + 600000,
  }
  const requested = await operator.send('/infra/nodes/' + machine.id + '/jobs', action)
  await operator.send(
    '/access/users/2',
    {
      profiles: [5],
      allow: ['infra.actions.approve'],
      companies: [x.companyId],
      units: [x.unitId],
      revision: 0,
    },
    'PUT',
  )
  await x.session(2).send('/infra/jobs/' + requested.id + '/decision', {
    hash: update.hash,
    approve: true,
    reason: 'Atualização de bancada',
  })
  await run('supervise-once')
  assert.equal((await operator.send('/infra/jobs'))[0].state, 'Em execução')
  assert.equal(
    !!x.store.one(
      "SELECT id FROM nd_audit WHERE agentId=? AND event='Obteve atualização autorizada'",
      d.id,
    ),
    !folder,
  )
  // Cancelar depois do download precisa impedir a execução do novo binário.
  await operator.send('/infra/jobs/' + requested.id + '/stop', {
    reason: 'Suspender antes da troca de versão',
  })
  await run('supervise-once')
  assert.equal((await operator.send('/infra/jobs'))[0].state, 'Cancelada')
  assert.equal(
    x.store.one<{ version: string }>('SELECT version FROM nd_agents WHERE id=?', d.id)?.version,
    '3.0.0',
  )
  assert.match((await view()).facts.status!, /sem autorização vigente/)
  const second = await operator.send('/infra/nodes/' + machine.id + '/jobs', action)
  await x.session(2).send('/infra/jobs/' + second.id + '/decision', {
    hash: update.hash,
    approve: true,
    reason: 'Retomar a instalação na janela validada',
  })
  await run('supervise-once')
  assert.equal((await operator.send('/infra/jobs'))[0].state, 'Em execução')
  await run('supervise-once')
  await run('supervise-once')
  assert.equal((await operator.send('/infra/jobs'))[0].state, 'Validada')
  assert.equal(
    x.store.one<{ version: string }>('SELECT version FROM nd_agents WHERE id=?', d.id)?.version,
    version,
  )
  assert.match((await view()).facts.status!, /ativada/)
  await operator.send('/infra/agents/' + d.id + '/revoke', { reason: 'Ensaio concluído' })
  assert.match(await run('once', [], '', 3), /revogada/)
  assert.ok(
    x.store.one(
      "SELECT id FROM nd_audit WHERE agentId=? AND event='Envio recusado após revogação'",
      d.id,
    ),
  )
})
