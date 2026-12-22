import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { unzipSync } from 'fflate'
import { digest } from '../server/security.ts'
import { startMonitoring } from '../server/infra/api.ts'
import { defaultPolicy, type Installer } from '../shared/infra.ts'
import { setup } from './business.ts'
import { exec, localRelay } from './go.ts'

const heartbeat = process.env.NEXO_SERVICE_INTERVAL === '60' ? 60 : 15
test('ZIP do portal • supervisor contínuo, três sinais ausentes, recuperação e parada após revogação', async (t) => {
  const x = await setup(t)
  const relay = await localRelay(t, x.base)
  const windows = process.platform === 'win32'
  const platform =
    (windows ? 'windows' : process.platform) + '-' + (process.arch === 'x64' ? 'amd64' : process.arch)
  const installers: Installer[] = await x.admin.send('/infra/installers')
  const dist = installers.find((v) => v.platform === platform)
  assert.ok(dist, 'Gere os instaladores para esta plataforma com npm run agent:package')
  const response = await x.admin.raw('/infra/installers/' + platform)
  assert.equal(response.status, 200)
  const zip = Buffer.from(await response.arrayBuffer())
  assert.equal(zip.length, dist.bytes)
  assert.equal(digest(zip), dist.sha256)
  const files = unzipSync(zip)
  const sums = Buffer.from(files.SHA256SUMS).toString().trim().split(/\r?\n/)
  const binary = windows ? 'nexo-agent.exe' : 'nexo-agent'
  assert.ok(sums.includes(digest(Buffer.from(files[binary])) + '  ' + binary))
  const file = join(x.dir, binary)
  writeFileSync(file, files[binary], { mode: 0o700 })
  const data = join(x.dir, 'state')
  const d = await x.admin.send('/infra/agents', {
    name: 'Supervisão de bancada',
    unitId: x.unitId,
    mode: 'network',
  })
  const uri = '/infra/agents/' + d.id
  await x.admin.send(uri + '/policy', { revision: 1, policy: { ...defaultPolicy, heartbeat } }, 'PUT')
  await exec(file, ['pair', '--data', data, '--server', relay.origin], d.code)
  const stop = startMonitoring(x.store)
  const child = spawn(file, ['supervise', '--data', data], { windowsHide: true, stdio: 'ignore' })
  const finished = once(child, 'exit')
  const batches = () => readdirSync(data).filter((f) => f.endsWith('.batch')).length
  const row = () =>
    x.store.one<{ lastAt: number; queued: number; dropped: number; version: string }>(
      'SELECT lastAt,queued,dropped,version FROM nd_agents WHERE id=?',
      d.id,
    )!
  const incidents = () =>
    x.store.all<{ title: string; evidence: string; openedAt: number; closedAt: number | null }>(
      'SELECT * FROM nd_incidents WHERE agentId=?',
      d.id,
    )
  async function until(check: () => boolean, seconds: number, label: string) {
    const end = Date.now() + 1000 * seconds
    while (!check()) {
      assert.equal(child.exitCode, null, 'Parada inesperada durante ' + label)
      assert.ok(Date.now() < end, 'Tempo excedido durante ' + label)
      await wait(250)
    }
  }
  try {
    await until(() => !!row().lastAt && batches() === 0, 25, 'primeiro envio')
    const first = row()
    assert.equal(first.version, dist.version)
    const node = x.store.one<{ id: number }>(
      "SELECT id FROM nd_nodes WHERE agentId=? AND uid='self'",
      d.id,
    )
    assert.ok(node)
    relay.disconnect()
    const threshold = heartbeat * defaultPolicy.misses
    console.log(
      'ZIP',
      dist.platform,
      dist.version,
      '· intervalo',
      heartbeat,
      's · aguardando três sinais ausentes',
    )
    await until(() => incidents().length > 0, threshold + 25, 'detecção de silêncio')
    const issues = incidents()
    assert.equal(issues.length, 1)
    const incident = issues[0]
    assert.match(incident.title, /Sem comunicação/)
    assert.match(incident.evidence, /Causa não confirmada/)
    assert.equal(incident.closedAt, null)
    const detection = incident.openedAt - first.lastAt
    assert.ok(detection >= threshold * 1000 && detection <= (threshold + 20) * 1000)
    const pending = batches()
    assert.ok(pending > 0)
    console.log('Incidente único após', detection, 'ms · lotes em espera', pending)
    const back = Date.now()
    relay.reconnect()
    await until(
      () => row().lastAt >= back && row().queued === 0 && batches() === 0 && !!incidents()[0].closedAt,
      heartbeat + 25,
      'recuperação',
    )
    const recovery = Date.now() - back
    assert.equal(incidents().length, 1)
    assert.equal(row().dropped, 0)
    const samples = x.store.all<{ observedAt: number }>(
      'SELECT observedAt FROM nd_samples WHERE nodeId=?',
      node.id,
    )
    assert.ok(samples.length >= pending + 2)
    assert.equal(samples.length, new Set(samples.map((s) => s.observedAt)).size)
    console.log('Recuperado em', recovery, 'ms · amostras únicas', samples.length)
    await x.admin.send(uri + '/revoke', { reason: 'Ensaio de revogação em execução contínua' })
    const timeout = AbortSignal.timeout((heartbeat + 25) * 1000)
    const [code] = await once(child, 'exit', { signal: timeout })
    assert.equal(code, 3)
    assert.equal(
      x.store.all('SELECT observedAt FROM nd_samples WHERE nodeId=?', node.id).length,
      samples.length,
    )
    t.diagnostic('Revogação interrompeu o supervisor sem novo envio aceito')
  } finally {
    stop()
    if (child.exitCode === null && child.signalCode === null) child.kill()
    await finished
  }
})
