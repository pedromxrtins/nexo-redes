import { digest } from '../server/security.ts'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, writeFileSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { setup } from './business.ts'
import { sample, pair, batch } from './infra.ts'
import { monitor } from '../server/infra/api.ts'
import { assistantInput } from '../server/infra/diagnostics.ts'
import { resourceDigest } from '../server/infra/telemetry.ts'
import {
  type Link,
  type Diagnosis,
  type NodeView,
  type JobView,
  type Intent,
  type Snapshot,
  type NodeHistory,
  defaultPolicy,
} from '../shared/infra.ts'

const note = { reason: 'Janela planejada em bancada' }
const proposal: Intent = {
  id: 'duas-wan',
  title: 'Ajustar perfis em bancada',
  kind: 'profile',
  risk: 'Moderado',
  steps: ['Preparar duas VLANs desativadas'],
  checks: ['Confirmar a configuração anterior'],
  recovery: 'Retornar à versão anterior',
  hash: '1'.repeat(64),
}
const copy = (v: string): Snapshot => [
  { section: 'vlan', key: '*2', values: { name: 'Operação', vlan: v, disabled: 'true' } },
]
const change = (op = proposal) => ({
  ...note,
  action: op.id,
  hash: op.hash,
  startsAt: Date.now() - 1000,
  expiresAt: Date.now() + 600000,
})
const router = (v: string, at: number, cap: Intent = proposal) =>
  sample('router', {
    name: 'Matriz RB',
    family: 'router',
    source: 'routeros',
    serial: 'LAB-487',
    mac: '02:00:00:45:11:99',
    ip: '192.168.7.1',
    observedAt: at,
    capabilities: [cap],
    snapshot: copy(v),
  })
test('intervenção exige versão e aprovação independente, restringe o executor, registra interrupção, reversão e vencimento', async (t) => {
  const { admin, tech, unitId, companyId, assets, base, store } = await setup(t)
  const a = await pair(base, admin, unitId)
  const other = await pair(base, admin, unitId, 'Instalação 2')
  const time = Date.now() - 5500
  await a.sync([router('5', time)])
  const n = (await admin.send('/infra/nodes'))[0]
  const path = '/infra/nodes/' + n.id
  const propose = (data = change(), status = 201) => admin.send(path + '/jobs', data, 'POST', status)
  const decide = (id: number, body: object = {}, me = tech, status = 201) =>
    me.send(
      '/infra/jobs/' + id + '/decision',
      { ...note, hash: proposal.hash, approve: true, ...body },
      'POST',
      status,
    )
  const list = async () => (await admin.send('/infra/jobs')) as JobView[]
  await propose(change(), 409)
  await admin.send(path + '/asset', { revision: 1, assetId: assets[0].id }, 'PUT')
  assert.ok(!(await tech.send(path + '/history')).versions)
  await tech.send(path + '/versions/1', undefined, 'GET', 403)
  const first = await propose()
  assert.deepEqual(await tech.send('/infra/jobs'), [])
  await decide(first.id, {}, admin, 403)
  await decide(first.id, {}, tech, 403)
  const permission = {
    profiles: [5],
    companies: [companyId],
    units: [unitId],
    allow: ['infra.config.view', 'infra.actions.approve'],
    revision: 0,
  }
  await admin.send('/access/users/2', permission, 'PUT')
  await decide(first.id, { hash: '2'.repeat(64) }, tech, 409)
  await decide(first.id)
  assert.equal((await other.sync([])).jobs.length, 0)
  const offered = (await a.sync([])).jobs[0]
  assert.equal(offered.hash, proposal.hash)
  const claim = { id: first.id, hash: offered.hash, uid: 'router' }
  await other.send('lease', claim, 404)
  const key = await a.send('lease', claim)
  assert.equal((await a.send('lease', { ...claim, delivery: key.delivery })).continue, true)
  await a.send('lease', claim, 409)
  await admin.send('/infra/jobs/' + first.id + '/stop', note)
  assert.equal((await a.send('lease', { ...claim, delivery: key.delivery })).continue, false)
  const answer = {
    id: first.id,
    delivery: key.delivery,
    state: 'Revertida',
    detail: 'Bancada restaurada',
  }
  await a.send('sync', batch([], [answer]))
  await a.send('sync', batch([], [{ ...answer, state: 'Validada' }]))
  assert.equal((await list())[0].state, 'Revertida')
  const second = await propose()
  await decide(second.id)
  await a.sync([router('6', time + 1000)])
  assert.equal((await list())[0].state, 'Cancelada')
  await a.send('lease', { ...claim, id: second.id }, 409)
  const history = (await admin.send(path + '/history')) as NodeHistory
  const [latest, past] = history.versions!
  assert.equal(latest.origin, 'Autoria não confirmada')
  const diff = await admin.send(path + '/versions/' + latest.id + '?compare=' + past.id)
  assert.equal(diff.changes[0].before.vlan, '5')
  assert.equal(diff.changes[0].after.vlan, '6')
  const out = await admin.raw(path + '/versions/' + past.id + '/export')
  assert.ok(out.headers.get('content-disposition')?.includes('attachment'))
  assert.equal(((await out.json()) as { snapshot: Snapshot }).snapshot[0].values.vlan, '5')
  const encrypted = store.one<{ content: Uint8Array }>(
    'SELECT content FROM nd_versions WHERE id=?',
    past.id,
  )!
  assert.equal(Buffer.from(encrypted.content).includes('Operação'), false)
  const bad = { ...proposal, id: 'restore', kind: 'restore' as const, restoreDigest: 'f'.repeat(64) }
  await a.sync([router('6', time + 2000, bad)])
  await admin.send(path + '/jobs', { ...change(bad), restoreId: past.id }, 'POST', 409)
  const restore = { ...bad, restoreDigest: resourceDigest(copy('5')) }
  await a.sync([router('6', time + 3000, restore)])
  const accepted = await admin.send(path + '/jobs', { ...change(restore), restoreId: past.id })
  await decide(accepted.id)
  await admin.send('/access/users/2', { ...permission, revision: 1, allow: [] }, 'PUT')
  assert.equal((await a.sync([])).jobs.length, 0)
  monitor(store, Date.now() + 700000)
  assert.equal((await list())[0].state, 'Expirada')
  const exposed = (await tech.send('/infra/nodes')) as NodeView[]
  assert.deepEqual(exposed[0].capabilities, [])
})
test('a autorização de uma atualização não concede ação em outra instalação nem sobrevive à pausa', async (t) => {
  const { admin, base, tech, unitId, companyId } = await setup(t)
  const a = await pair(base, admin, unitId, 'Recepção', 'endpoint')
  const update: Intent = {
    ...proposal,
    id: 'update',
    kind: 'update',
    title: 'Atualizar pacote verificado',
  }
  await a.sync([sample('self', { capabilities: [update] })])
  const n = (await admin.send('/infra/nodes'))[0]
  await admin.send(
    '/access/users/2',
    {
      profiles: [5],
      allow: ['infra.actions.plan'],
      companies: [companyId],
      units: [unitId],
      revision: 0,
    },
    'PUT',
  )
  await tech.send('/infra/nodes/' + n.id + '/jobs', change(update), 'POST', 403)
  const d = await admin.send('/infra/nodes/' + n.id + '/jobs', change(update))
  await admin.send(
    '/access/users/2',
    {
      profiles: [5],
      allow: ['infra.actions.approve'],
      companies: [companyId],
      units: [unitId],
      revision: 1,
    },
    'PUT',
  )
  await tech.send('/infra/jobs/' + d.id + '/decision', { hash: update.hash, ...note, approve: true })
  assert.equal((await a.sync([])).jobs.length, 1)
  await admin.send(
    '/infra/agents/' + a.id + '/policy',
    { revision: 1, policy: { ...defaultPolicy, paused: true } },
    'PUT',
  )
  assert.equal((await a.sync([])).jobs.length, 0)
  await a.send('lease', { id: d.id, uid: 'self', hash: update.hash }, 409)
})
test('links, contingência comprovada, lacunas de SLA, prioridade local e relatórios segregados', async (t) => {
  const { admin, unitId, companyId, tech, client, base, store } = await setup(t)
  const a = await pair(base, admin, unitId)
  const second = await admin.send('/companies/' + companyId + '/units', { name: 'Unidade restrita' })
  const b = await pair(base, admin, second.id)
  const started = Date.now() - 1200000
  const wan = (uid: string, ms: number, failed = false, active = true) =>
    sample(uid, {
      name: uid,
      family: 'link',
      source: 'http',
      observedAt: started + ms,
      state: failed ? 'down' : 'up',
      metrics: {
        loss: failed ? 100 : 0,
        active: active ? 1 : 0,
        ...(failed ? {} : { latency: 17, jitter: 2 }),
      },
    })
  await a.sync([
    wan('Fibra', 0),
    wan('Reserva', 0, false, false),
    wan('Fibra', 60000, true, false),
    wan('Fibra', 120000),
    wan('Fibra', 1140000, true, false),
    wan('Reserva', 1140000),
  ])
  await b.sync([wan('UNIDADE-PROIBIDA', 1140000)])
  const rows = (await admin.send('/infra/nodes?unitId=' + unitId)) as NodeView[]
  const node = rows.find((n) => n.uid === 'Fibra')!
  const route = '/infra/nodes/' + node.id
  const data = {
    provider: 'Operadora de bancada',
    contact: 'Atendimento privado',
    contract: 'BANCADA123',
    download: 100,
    upload: 50,
    connection: 'DHCP',
    publicIP: '',
    gateway: '10.0.0.1',
    cgnat: 'Não',
    sla: 99.5,
    role: 'Principal',
  }
  await admin.send('/infra/links/' + node.id, { data, revision: 0, cost: 4988712 }, 'PUT')
  await tech.send('/infra/links/' + node.id, { data, revision: 1, cost: 93 }, 'PUT', 403)
  const link = ((await admin.send('/infra/links?unitId=' + unitId)) as Link[]).find(
    (v) => v.nodeId === node.id,
  )!
  assert.equal(link.cost, 4988712)
  assert.equal(link.switches, 3)
  assert.equal(link.series.bins.length, 96)
  assert.equal(link.series.bins[0], null)
  assert.equal(link.series.bins.at(-2)?.latency, 17)
  assert.equal(link.series.bins.at(-2)?.count, 3)
  assert.equal(link.series.bins.at(-1)?.loss, 100)
  assert.equal(link.series.bins.at(-1)?.latency, undefined)
  assert.equal(link.series.bins.filter((v) => v !== null).length, 2)
  assert.equal(link.outages.length, 2)
  assert.equal(link.outages[0].confirmed, true)
  assert.equal(link.outages[0].end - link.outages[0].start, 60000)
  assert.ok(link.knownMs < 460000)
  assert.ok(!('cost' in (await tech.send('/infra/links'))[0]))
  const d = (await admin.send(route + '/diagnostics', { days: 1, assist: true })) as Diagnosis
  assert.equal(d.findings[0].key, 'link')
  assert.ok(d.gaps.some((v) => v.includes('intervalos')))
  assert.ok(d.findings[0].detail.includes('Reserva'))
  assert.ok(d.findings[0].citations.every((x) => d.evidence.some((v) => v.id === x)))
  assert.doesNotMatch(JSON.stringify(assistantInput(d)), /Fibra|Reserva|Operadora|UNIDADE-PROIBIDA/)
  await admin.send(
    '/access/users/2',
    { profiles: [5], companies: [companyId], units: [unitId], allow: ['infra.reports'], revision: 0 },
    'PUT',
  )
  const other = (await admin.send('/infra/nodes?unitId=' + second.id))[0].id
  await tech.send('/infra/nodes/' + other + '/diagnostics', {}, 'POST', 404)
  await tech.send('/infra/reports', { days: 30, unitId: second.id, format: 'pdf' }, 'POST', 404)
  await tech.send('/infra/reports', { days: 30, unitId, providerId: other, format: 'pdf' }, 'POST', 404)
  await client.send('/infra/reports', { days: 30, unitId, format: 'pdf' }, 'POST', 403)
  await a.sync([
    sample('servidor', {
      family: 'server',
      facts: { license: 'Ativa', warranty: 'Até dezembro de 2028' },
      metrics: { disk: 95 },
    }),
    sample('app', {
      name: 'Firebird',
      parent: 'servidor',
      family: 'service',
      source: 'system',
      state: 'down',
      metrics: { serviceUp: 0 },
    }),
  ])
  const doc = (format: string, providerId?: number) =>
    admin.raw('/infra/reports', { unitId, format, days: 7, providerId })
  for (const format of ['pdf', 'docx'])
    for (const provider of [true, false]) {
      const r = await doc(format, provider ? node.id : undefined)
      assert.equal(r.status, 200)
      const bytes = Buffer.from(await r.arrayBuffer())
      if (format === 'pdf') assert.ok((await PDFDocument.load(bytes)).getPageCount() > 0)
      else assert.equal(bytes.subarray(0, 2).toString(), 'PK')
      if (process.env.NEXO_EVIDENCE === '1') {
        mkdirSync('tmp/infra-docs', { recursive: true })
        writeFileSync('tmp/infra-docs/' + (provider ? 'provedor' : 'prontuario') + '.' + format, bytes)
      }
    }
  assert.equal(
    store.one<{ total: number }>("SELECT COUNT(*) AS total FROM nd_audit WHERE event LIKE 'Exportou %'")
      ?.total,
    4,
  )
})
test('metadados de tráfego separam VLAN e endereço, respeitam o tempo de retenção e a revogação de acesso', async (t) => {
  const { base, admin, store, unitId, tech, companyId } = await setup(t)
  const a = await pair(base, admin, unitId)
  const time = Date.now() - 8000
  const rows = [1, 2].map((v, i) =>
    sample('fluxos', {
      family: 'flow',
      source: 'flows',
      observedAt: time + i * 100,
      flows: [
        { ip: '10.0.0.1', protocol: 'TCP', vlan: 20, bytes: 100 * v },
        { ip: '10.0.0.1', protocol: 'UDP', vlan: 33, bytes: 12 },
      ],
    }),
  )
  await a.sync(rows)
  await a.sync(rows)
  const n = (await admin.send('/infra/nodes'))[0]
  const path = '/infra/nodes/' + n.id + '/flows'
  const summary = await tech.send(path)
  assert.equal(summary.length, 2)
  assert.equal(summary[0].bytes, 300)
  await admin.send(
    '/access/users/2',
    { profiles: [5], companies: [companyId], units: [unitId], revision: 0, deny: ['infra.access'] },
    'PUT',
  )
  await tech.send(path, undefined, 'GET', 403)
  monitor(store, Date.now() + 32 * 86400000)
  assert.deepEqual(await admin.send(path), [])
})
test('o portal só entrega o pacote publicado e íntegro ao instalador autorizado', async (t) => {
  const { admin, store, dir, tech } = await setup(t)
  const bytes = Buffer.from('PK teste de transporte')
  const row = {
    platform: 'windows-amd64',
    version: '3.0.0',
    name: 'nexo-agent-3.0.0-windows-amd64.zip',
    bytes: bytes.length,
    sha256: digest(bytes),
  }
  store.options.installers = dir
  const file = dir + '/' + row.name
  writeFileSync(file, bytes)
  writeFileSync(dir + '/index.json', JSON.stringify([row]))
  const path = '/infra/installers/' + row.platform
  assert.deepEqual(await admin.send('/infra/installers'), [row])
  await tech.send(path, undefined, 'GET', 403)
  const response = await admin.raw(path)
  assert.equal(response.status, 200)
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes)
  writeFileSync(file, Buffer.alloc(bytes.length))
  await admin.send(path, undefined, 'GET', 409)
})
test('revisão de rotas, prioridades, VLANs e mudanças só aparece para o perfil autorizado e na leitura completa', async (t) => {
  const { admin, tech, unitId, base } = await setup(t)
  const a = await pair(base, admin, unitId)
  const snapshot: Snapshot = [
    {
      section: 'route',
      key: '*1',
      values: { disabled: 'false', gateway: '192.0.2.1', distance: '1', destination: '0.0.0.0/0' },
    },
    {
      section: 'route',
      key: '*2',
      values: { disabled: 'false', gateway: '192.0.2.2', distance: '1', destination: '0.0.0.0/0' },
    },
    { section: 'vlan', key: '*3', values: { disabled: 'false', vlan: '28', interface: 'bridge1' } },
    { section: 'vlan', key: '*4', values: { disabled: 'false', vlan: '28', interface: 'bridge1' } },
  ]
  const prev = Date.now() - 3000
  await a.sync([
    { ...router('2', prev), capabilities: [] },
    { ...router('2', prev + 1000), snapshot, capabilities: [] },
  ])
  const n = (await admin.send('/infra/nodes'))[0]
  const path = '/infra/nodes/' + n.id + '/diagnostics'
  const d = (await admin.send(path, {})) as Diagnosis
  assert.ok(d.review?.some((v) => v.change.includes('prioridade')))
  assert.ok(d.review?.some((v) => v.change.includes('VLANs')))
  assert.ok(d.review?.some((v) => v.change.includes('histórico')))
  assert.ok(
    d.review?.every(
      (v) => v.impact && v.why && v.risk && v.checks.length && v.steps.length && v.recovery,
    ),
  )
  assert.ok(!(await tech.send(path, {})).review)
  assert.doesNotMatch(JSON.stringify(assistantInput(d)), /bridge1|192\.0\.2|VLAN/)
  await a.sync([{ ...router('2', prev + 2000), snapshot: undefined, capabilities: [] }])
  const incomplete = (await admin.send(path, {})) as Diagnosis
  assert.ok(!incomplete.review)
  assert.match(JSON.stringify(incomplete.gaps), /não confirmou/)
})
test('grupo piloto atomiza propostas por instalação, recusa mistura de empresas e requer aprovação individual', async (t) => {
  const x = await setup(t)
  const other = (await x.admin.data()).units.find((u) => u.companyId !== x.companyId)!
  const agents = await Promise.all([
    pair(x.base, x.admin, x.unitId, 'piloto-1'),
    pair(x.base, x.admin, x.unitId, 'piloto-2'),
    pair(x.base, x.admin, other.id, 'fora'),
  ])
  const update: Intent = {
    ...proposal,
    packageDigest: 'a'.repeat(64),
    id: 'update',
    kind: 'update',
    title: 'Preparar versão 3.0.1',
  }
  for (const a of agents) await a.sync([sample('self', { capabilities: [update] })])
  const nodes = (await x.admin.send('/infra/nodes')) as NodeView[]
  const items = agents.map((a) => ({
    nodeId: nodes.find((n) => n.agentId === a.id)!.id,
    hash: update.hash,
  }))
  const req = {
    items,
    companyId: x.companyId,
    startsAt: Date.now() - 100,
    expiresAt: Date.now() + 50000,
    ...note,
  }
  await x.tech.send('/infra/updates', req, 'POST', 403)
  await x.admin.send('/infra/updates', req, 'POST', 409)
  await x.admin.send('/infra/updates', { ...req, items: [items[0], items[0]] }, 'POST', 400)
  assert.deepEqual(await x.admin.send('/infra/jobs'), [])
  const result = await x.admin.send('/infra/updates', { ...req, items: items.slice(0, 2) })
  assert.equal(result.jobs.length, 2)
  assert.equal((await agents[0].sync([])).jobs.length, 0)
  await x.admin.send(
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
  await x.tech.send('/infra/jobs/' + result.jobs[0] + '/decision', {
    hash: update.hash,
    ...note,
    approve: true,
  })
  assert.equal((await agents[0].sync([])).jobs.length, 1)
  assert.equal((await agents[1].sync([])).jobs.length, 0)
  assert.equal((await agents[2].sync([])).jobs.length, 0)
})
test('pacote de atualização exige plataforma original, entrega efetiva, agente e versão autorizados', async (t) => {
  const x = await setup(t)
  const a = await pair(x.base, x.admin, x.unitId, 'Piloto A')
  const b = await pair(x.base, x.admin, x.unitId, 'Piloto B')
  await a.send('sync', { ...batch([]), platform: 'linux/amd64' }, 403)
  x.store.options.releases = x.dir
  const folder = x.dir + '/windows-amd64'
  mkdirSync(folder)
  await a.send('release', { action: 'manifest' }, 404)
  const data = Buffer.from('conteúdo reservado à instalação A')
  const sha256 = digest(data)
  const manifest = { version: '3.0.1', platform: 'windows/amd64', sha256, signature: 'a'.repeat(86) }
  writeFileSync(folder + '/manifest.json', JSON.stringify(manifest))
  writeFileSync(folder + '/nexo-agent.bin', data)
  assert.deepEqual(await a.send('release', { action: 'manifest' }), manifest)
  const action: Intent = {
    ...proposal,
    id: 'update',
    kind: 'update',
    title: 'Atualizar o agente',
    packageDigest: sha256,
  }
  await a.sync([sample('self', { capabilities: [action] })])
  const node = (await x.admin.send('/infra/nodes'))[0] as NodeView
  const { id } = await x.admin.send('/infra/nodes/' + node.id + '/jobs', change(action))
  const decision = { hash: action.hash, approve: true, ...note },
    path = '/infra/jobs/' + id
  const claim = { id, hash: action.hash, uid: 'self' }
  const download = { action: 'download', sha256, permit: { ...claim, delivery: '0'.repeat(32) } }
  await a.send('release', download, 409)
  await x.admin.send(path + '/decision', decision, 'POST', 403)
  await x.tech.send(path + '/decision', decision, 'POST', 403)
  await x.admin.send(
    '/access/users/2',
    {
      profiles: [5],
      allow: ['infra.actions.approve'],
      units: [x.unitId],
      companies: [x.companyId],
      revision: 0,
    },
    'PUT',
  )
  await x.tech.send(path + '/decision', decision)
  await a.send('release', download, 409)
  const key = await a.send('lease', claim)
  download.permit.delivery = key.delivery
  await b.send('release', download, 404)
  await a.send('release', { ...download, sha256: '0'.repeat(64) }, 409)
  writeFileSync(folder + '/nexo-agent.bin', Buffer.from('versão incorreta'))
  await a.send('release', download, 409)
  writeFileSync(folder + '/nexo-agent.bin', data)
  const res = await a.prepare('release', download)()
  assert.equal(res.status, 200)
  assert.deepEqual(Buffer.from(await res.arrayBuffer()), data)
  await x.admin.send(path + '/stop', note)
  await a.send('release', download, 409)
})
