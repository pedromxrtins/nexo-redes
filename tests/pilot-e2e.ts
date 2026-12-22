import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { createServer, type RequestListener } from 'node:http'
import { once } from 'node:events'
import { join } from 'node:path'
import { readFileSync, writeFileSync } from 'node:fs'
import { zipSync } from 'fflate'
import { exec } from './go.ts'
import { setup } from './business.ts'
import { makeApp } from '../server/app.ts'
import type { Diagnosis, JobView, NodeHistory, NodeView } from '../shared/infra.ts'
import { token } from '../server/security.ts'

async function local(t: TestContext, host: string, handler: RequestListener) {
  const server = createServer(handler)
  server.listen(0, host)
  await once(server, 'listening')
  t.after(() => {
    server.closeAllConnections()
    server.close()
  })
  const a = server.address()
  assert.ok(a && typeof a === 'object')
  return 'http://' + (host === '::1' ? '[::1]' : host) + ':' + a.port
}
type Row = Record<string, string>
async function simulator(t: TestContext) {
  const password = token()
  let failing = false,
    failOn = '',
    writes = 0
  const activeRoutes: Row[] = ['198.51.100.1', '203.0.113.1'].map((gateway, i) => ({
    '.id': '*D' + i,
    'dst-address': '0.0.0.0/0',
    dynamic: 'true',
    gateway,
    active: String(i === 0),
  }))
  const tables: Record<string, Row[]> = {
    '/system/resource': [
      {
        version: '7.20',
        'board-name': 'LAB-1',
        'cpu-load': '15',
        'total-memory': '10000',
        'free-memory': '5800',
        uptime: '3d2h10m',
      },
    ],
    '/system/routerboard': [{ model: 'LAB-1', 'serial-number': 'TEST-SERIAL-1' }],
    '/interface': [
      { '.id': '*8', name: 'ether1', type: 'ether', running: 'true', mtu: '1500' },
      { '.id': '*9', name: 'ether2', type: 'ether', running: 'true' },
    ],
    '/ip/route': [
      {
        '.id': '*1',
        'dst-address': '0.0.0.0/0',
        gateway: '198.51.100.1',
        distance: '10',
        disabled: 'true',
      },
      {
        '.id': '*2',
        'dst-address': '0.0.0.0/0',
        gateway: '203.0.113.1',
        distance: '20',
        disabled: 'true',
      },
      ...activeRoutes,
    ],
    '/interface/vlan': [
      { '.id': '*3', interface: 'bridge1', disabled: 'true', 'vlan-id': '100' },
      { '.id': '*4', interface: 'bridge1', disabled: 'true', 'vlan-id': '200' },
    ],
    '/interface/wireguard': [{ '.id': '*5', 'listen-port': '52000', disabled: 'true' }],
    '/ip/address': [],
    '/ip/firewall/nat': [],
    '/ip/firewall/filter': [],
    '/interface/bridge/port': [],
  }
  const addr = await local(t, '127.0.0.1', async (req, res) => {
    if (req.headers.authorization !== 'Basic ' + Buffer.from('operador:' + password).toString('base64')) {
      res.writeHead(401)
      res.end()
      return
    }
    const url = new URL(req.url!, 'http://localhost')
    const path = decodeURIComponent(url.pathname.slice('/rest'.length))
    res.setHeader('Content-Type', 'application/json')
    if (req.method === 'GET') {
      const fields = url.searchParams.get('.proplist')?.split(',')
      if (!fields || !tables[path] || fields.some((k) => k === 'private-key' || k === 'password')) {
        res.writeHead(400)
        res.end()
        return
      }
      res.end(
        JSON.stringify(
          tables[path].map((r) =>
            Object.fromEntries(Object.entries(r).filter(([k]) => fields.includes(k))),
          ),
        ),
      )
      return
    }
    const end = path.lastIndexOf('/')
    const item = tables[path.slice(0, end)]?.find((r) => r['.id'] === path.slice(end + 1))
    if (req.method !== 'PATCH' || item?.disabled !== 'true' || item['.id'] === failOn) {
      res.writeHead(409)
      res.end()
      return
    }
    let data = ''
    for await (const b of req) data += b
    const change = JSON.parse(data)
    if (
      Object.keys(change).length !== 1 ||
      !['distance', 'vlan-id', 'listen-port'].includes(Object.keys(change)[0])
    ) {
      res.writeHead(400)
      res.end()
      return
    }
    Object.assign(item, change)
    writes++
    res.end('{}')
  })
  const main = await local(t, '127.0.0.1', (_req, res) => {
    res.writeHead(failing ? 503 : 200)
    res.end(failing ? 'indisponível' : 'OK')
  })
  const standby = await local(t, '::1', (_req, res) => res.end('OK'))
  return {
    addr,
    password,
    main,
    standby,
    tables,
    writeCount: () => writes,
    block: (v: string) => (failOn = v),
    offline: (v: boolean) => {
      failing = v
      activeRoutes[0].active = String(!v)
      activeRoutes[1].active = String(v)
    },
  }
}

test('piloto integrado • dois links, contingência, mudança aprovada, recuperação e deriva do equipamento', async (t) => {
  const x = await setup(t)
  const { base, unitId, admin, tech, companyId } = x
  const bin = join(x.dir, process.platform === 'win32' ? 'nexo-agent.exe' : 'nexo-agent')
  await exec(
    'go',
    ['build', '-trimpath', '-buildvcs=false', '-o', bin, '.'],
    '',
    0,
    join(process.cwd(), 'agent'),
  )
  const d = await admin.send('/infra/agents', { mode: 'network', unitId, name: 'Rede isolada' })
  const dir = join(x.dir, 'network')
  const run = (command: string, args: string[] = [], input = '') =>
    exec(bin, [command, '--data', dir, ...args], input)
  await run('pair', ['--server', base], d.code)
  const lab = await simulator(t)
  const cfg = JSON.parse(readFileSync('agent/examples/bancada.json', 'utf8'))
  const router = cfg.targets[0]
  router.address = lab.addr
  Object.assign(router.tags, { model: 'LAB-1', serial: 'TEST-SERIAL-1', firmware: '7.20' })
  const internet = JSON.parse(readFileSync('agent/examples/rede.json', 'utf8')).targets.slice(1, 3)
  cfg.targets.push(
    { ...internet[0], address: lab.main, sourceIP: '127.0.0.1' },
    { ...internet[1], address: lab.standby, sourceIP: '::1' },
  )
  writeFileSync(join(dir, 'agent.json'), JSON.stringify(cfg))
  await run('set-key', ['--user', 'operador', '--name', router.credential], lab.password)
  assert.equal(
    readFileSync(join(dir, 'vault-' + router.credential + '.bin')).includes(lab.password),
    false,
  )
  const nodes = async () => (await admin.send('/infra/nodes')) as NodeView[]
  const find = async (uid = 'borda') => (await nodes()).find((v) => v.uid === uid)!
  const history = async (id: number) =>
    (await admin.send('/infra/nodes/' + id + '/history')) as NodeHistory
  const cycle = () => run('once')
  const events = async () => (await admin.send('/infra/events')).incidents
  await cycle()
  const node = await find()
  assert.equal(node.facts.manufacturer, 'MikroTik')
  assert.equal(node.metrics.memory, 42)
  assert.equal(node.metrics.ports, 2)
  assert.equal((await find('wan1')).metrics.active, 1)
  assert.equal((await find('wan2')).metrics.active, 0)
  assert.equal((await events()).length, 0)
  lab.offline(true)
  await cycle()
  const first = await find('wan1')
  assert.equal(first.state, 'down')
  assert.equal((await find('wan2')).metrics.active, 1)
  const diag = (await admin.send('/infra/nodes/' + first.id + '/diagnostics', {})) as Diagnosis
  assert.match(diag.findings[0].detail, /reserva.*ativo.*sem perda/)
  assert.equal((await events()).length, 1)
  const inc = (await events())[0].id
  await admin.send('/infra/incidents/' + inc + '/ticket', {})
  await cycle()
  assert.equal((await events()).length, 1)
  lab.offline(false)
  await cycle()
  assert.ok((await events())[0].closedAt)
  assert.ok((await events())[0].ticketId)
  const original = (await history(node.id)).versions![0]
  await admin.send(
    '/infra/nodes/' + node.id + '/asset',
    { assetId: null, revision: node.revision, create: { name: node.name } },
    'PUT',
  )
  await admin.send(
    '/access/users/2',
    {
      profiles: [5],
      allow: ['infra.actions.approve', 'infra.config.view'],
      companies: [companyId],
      units: [unitId],
      revision: 0,
    },
    'PUT',
  )
  const approve = async (n: NodeView, kind: string, restoreId?: number) => {
    const op = n.capabilities!.find((v) => v.kind === kind)!
    assert.ok(op, 'Operação ausente em ' + n.name + ' · ' + kind)
    const reason = 'Validação de bancada autorizada'
    const body = {
      action: op.id,
      hash: op.hash,
      reason,
      startsAt: Date.now() - 2000,
      expiresAt: Date.now() + 600000,
      restoreId,
    }
    const j = await admin.send('/infra/nodes/' + n.id + '/jobs', body)
    const request = { approve: true, hash: op.hash, reason }
    await admin.send('/infra/jobs/' + j.id + '/decision', request, 'POST', 403)
    await tech.send('/infra/jobs/' + j.id + '/decision', request)
    return j.id
  }
  const job = async (id: number) =>
    ((await admin.send('/infra/jobs')) as JobView[]).find((j) => j.id === id)!
  lab.block('*4')
  const fail = await approve(await find(), 'profile')
  await cycle()
  assert.equal((await job(fail)).state, 'Revertida')
  assert.equal(lab.tables['/ip/route'][0].distance, '10')
  assert.equal(lab.tables['/interface/vlan'][0]['vlan-id'], '100')
  lab.block('')
  const change = await approve(await find(), 'profile')
  await cycle()
  assert.equal((await job(change)).state, 'Validada')
  assert.equal(lab.tables['/ip/route'][0].distance, '1')
  assert.equal(lab.tables['/interface/vlan'][0]['vlan-id'], '10')
  assert.equal(lab.tables['/interface/wireguard'][0]['listen-port'], '51820')
  assert.equal((await history(node.id)).versions![0].origin, 'Após operação #' + change)
  const recovery = await approve(await find(), 'restore', original.id)
  await cycle()
  assert.equal((await job(recovery)).state, 'Validada')
  assert.equal((await history(node.id)).versions![0].fingerprint, original.fingerprint)
  const old = await approve(await find(), 'profile')
  const before = lab.writeCount()
  lab.tables['/interface'][0].mtu = '1400'
  await cycle()
  assert.equal((await job(old)).state, 'Cancelada')
  assert.equal(lab.writeCount(), before)
  assert.ok(!JSON.stringify(await nodes()).includes(lab.password))

  const e = await admin.send('/infra/agents', { mode: 'endpoint', unitId, name: 'Servidor da unidade' })
  const data = join(x.dir, 'endpoint')
  await exec(bin, ['pair', '--server', base, '--data', data], e.code)
  const copy = join(data, 'bancada.zip')
  writeFileSync(copy, zipSync({ 'documento.csv': Buffer.from('conteúdo local') }))
  writeFileSync(
    join(data, 'agent.json'),
    JSON.stringify({
      inventory: true,
      endpointReportSeconds: 600,
      targets: [
        {
          uid: 'backup',
          name: 'Backup local',
          family: 'service',
          type: 'backup',
          address: copy,
          parent: 'self',
          tags: { maxHours: '24' },
          profiles: [{ kind: 'verify-zip', id: 'teste-zip', title: 'Validar cópia ZIP' }],
        },
      ],
    }),
  )
  writeFileSync(
    join(data, 'endpoint-status.json'),
    JSON.stringify({ updates: 2, avActive: true, smartOK: true, license: 'Ativa' }),
  )
  const read = () => exec(bin, ['once', '--data', data])
  await read()
  const self = (await nodes()).find((v) => v.agentId === e.id && v.uid === 'self')!
  assert.equal(self.facts.license, 'Ativa')
  assert.ok(self.metrics.cores! > 0)
  const check = await approve(await find('backup'), 'maintenance')
  await read()
  assert.equal((await job(check)).state, 'Validada')
  assert.match((await job(check)).result, /ZIP/)
  assert.doesNotMatch(JSON.stringify(await admin.send('/infra/audit')), /documento\.csv|conteúdo local/)
})

test('HTTPS local • certificado rejeitado sem confiança e coleta assinada via proxy com a origem configurada', async (t) => {
  const x = await setup(t)
  const exe = join(x.dir, process.platform === 'win32' ? 'tls-test.exe' : 'tls-test')
  await exec(
    'go',
    ['test', '-c', '-tags=portaltest', '-o', exe, '.'],
    '',
    0,
    join(process.cwd(), 'agent'),
  )
  const d = await x.admin.send('/infra/agents', {
    name: 'Ensaio HTTPS',
    unitId: x.unitId,
    mode: 'network',
  })
  x.store.options.origin = 'https://portal.exemplo.test'
  const backend = await local(t, '127.0.0.1', makeApp(x.store))
  assert.equal((await fetch(backend + '/agent/v1/pair', { method: 'POST' })).status, 403)
  const cfg = JSON.stringify({ port: Number(new URL(backend).port), id: d.id, code: d.code })
  const result = await exec(exe, ['-test.run=^TestPortalTLS$', '-test.v', '-test.timeout=30s'], cfg)
  assert.match(result, /PASS: TestPortalTLS/)
  const nodes: NodeView[] = await x.admin.send('/infra/nodes')
  assert.equal(nodes.length, 1)
  assert.equal(nodes[0].unitId, x.unitId)
  assert.equal(nodes[0].agentId, d.id)
  assert.equal(nodes[0].uid, 'self')
  assert.equal(nodes[0].state, 'up')
})
