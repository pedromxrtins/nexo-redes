import test from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './business.ts'
import { agentVersion, batch, clientAgent, pair, sample } from './infra.ts'
import { defaultPolicy, type Agent, type NodeView, type Incident } from '../shared/infra.ts'
import { monitor } from '../server/infra/api.ts'
import { digest } from '../server/security.ts'
import { Client } from './fixture.ts'

test('agente com identidade de uso único, assinatura, rejeição de repetição, isolamento e revogação', async (t) => {
  const { base, admin, tech, unitId, store, client } = await setup(t)
  const a = await pair(base, admin, unitId)
  await a.pair(a.code, 401)
  assert.equal((await new Client(base).raw('/infra/agents')).status, 401)
  await client.send('/infra/overview', undefined, 'GET', 403)
  await tech.send('/infra/agents', { unitId, name: 'Compartilhado', mode: 'network' }, 'POST', 403)
  const outsider = clientAgent(base, a.id)
  await outsider.sync([], 401)
  const body = batch([sample('self')])
  const packet = a.prepare('sync', body)
  assert.equal((await packet('{"samples":[]}')).status, 401)
  assert.equal((await packet()).status, 200)
  assert.equal((await packet()).status, 409)
  assert.equal((await a.prepare('sync', body, Date.now() - 600000)()).status, 401)
  const repeated = await a.sync(body.samples)
  assert.equal(repeated.stored, 0)
  const agents = (await admin.send('/infra/agents')) as Agent[]
  assert.equal(agents[0].status, 'Conectado')
  assert.ok(!JSON.stringify(agents).includes(a.publicKey))
  const events = await admin.send('/infra/audit')
  assert.ok(events.length >= 2)
  assert.ok(!JSON.stringify(store.all('SELECT * FROM business_audit')).includes(a.code))
  const d = await admin.send('/infra/agents', { unitId, mode: 'endpoint', name: 'Recepção' })
  const linked = clientAgent(base, d.id)
  store.run('UPDATE nd_agents SET expiresAt=? WHERE id=?', Date.now() - 1, d.id)
  await linked.pair(d.code, 401)
  await admin.send('/infra/agents/' + a.id + '/revoke', { reason: 'Finalização do teste' })
  await a.sync([], 401)
  await a.sync([], 401)
  assert.equal(
    store.all("SELECT id FROM nd_audit WHERE agentId=? AND event='Envio recusado após revogação'", a.id)
      .length,
    1,
  )
  assert.equal((await admin.send('/infra/nodes')).length, 0)
  const past = (await admin.send('/infra/nodes?archive=' + a.id))[0]
  assert.ok(past.revokedAt && past.stale && !past.capabilities)
  await admin.send(
    '/infra/nodes/' + past.id + '/topology',
    { revision: past.revision, parentId: null, port: '', location: 'Antiga' },
    'PUT',
    409,
  )
  assert.equal(store.one<{ n: number }>('SELECT count(*) n FROM nd_samples')?.n, 1)
})
test('a fila preserva o horário original, sincroniza uma vez e separa medições atrasadas de falhas atuais', async (t) => {
  const { base, admin, unitId, store } = await setup(t)
  const a = await pair(base, admin, unitId)
  const now = Date.now()
  const down = sample('self', { observedAt: now - 900000, state: 'down' })
  const up = sample('self', { observedAt: now, state: 'up' })
  await a.sync([up])
  const delivery = await a.sync([down, down, up])
  assert.equal(delivery.stored, 1)
  const rows = (await admin.send('/infra/nodes')) as NodeView[]
  assert.equal(rows[0].state, 'up')
  assert.equal((await admin.send('/infra/events')).incidents.length, 0)
  assert.equal((await admin.send('/infra/nodes/' + rows[0].id + '/history')).series.length, 2)
  await a.sync([{ ...up, companyId: 4 }], 400)
  await a.send('sync', { ...batch([up]), agentId: 3 }, 400)
  await a.sync([sample('self', { facts: { os: 'password=exemplo' } })], 400)
  assert.equal((await a.sync([{ ...down, observedAt: now - 35 * 86400000 }])).expired, 1)
  monitor(store, now + 181000)
  const inc = (await admin.send('/infra/events')).incidents[0] as Incident
  assert.match(inc.title, /Sem comunicação/)
  assert.match(inc.evidence, /Causa não confirmada/)
  await a.sync([up])
  assert.ok((await admin.send('/infra/events')).incidents[0].closedAt)
  const e = await pair(base, admin, unitId, 'Endpoint', 'endpoint')
  await e.sync([sample('switch', { family: 'switch' })], 403)
  await e.sync([sample('cache', { source: 'cache' })], 403)
  await e.sync([sample('snmp', { source: 'snmp', family: 'server' })], 403)
  await e.sync([sample('self', { metrics: { mains: 0 } })], 400)
  await e.send('sync', { ...agentVersion, samples: [], dropped: 0, queued: 4 })
  assert.equal(
    (await admin.send('/infra/overview')).units.find((v: { unitId: number }) => v.unitId === unitId)
      .agents,
    2,
  )
})
test('trinta dependências confirmadas formam um único incidente com abertura controlada de chamado', async (t) => {
  const { base, admin, unitId, store } = await setup(t)
  const a = await pair(base, admin, unitId)
  const now = Date.now()
  const samples = [
    sample('switch', { family: 'switch' }),
    ...Array.from({ length: 30 }, (_, i) => sample('pc' + i, { parent: 'switch' })),
  ]
  await a.sync(samples)
  const nodes = (await admin.send('/infra/nodes')) as NodeView[],
    root = nodes.find((v) => v.uid === 'switch')!
  for (const r of nodes.filter((x) => x.parentId === root.id)) {
    assert.equal(r.edge, 'inferida')
    await admin.send(
      '/infra/nodes/' + r.id + '/topology',
      { revision: r.revision, parentId: root.id, port: 'LAN', location: 'Sede' },
      'PUT',
    )
  }
  await admin.send(
    '/infra/nodes/' + root.id + '/topology',
    {
      revision: root.revision,
      parentId: nodes.find((n) => n.id !== root.id)!.id,
      port: '',
      location: '',
    },
    'PUT',
    400,
  )
  await a.sync(samples.map((v) => ({ ...v, state: 'down', observedAt: Date.now() })))
  const alert = async () => (await admin.send('/infra/events')).incidents as Incident[]
  const incidents = await alert()
  assert.equal(incidents.length, 1)
  assert.equal(incidents[0].affected.length, 30)
  assert.equal(incidents[0].ticketId, null)
  const url = '/infra/incidents/' + incidents[0].id
  await admin.send(url + '/decision', { action: 'ack', reason: 'Atendimento iniciado' })
  const tk = await admin.send(url + '/ticket', {})
  await admin.send(url + '/ticket', {}, 'POST', 409)
  assert.equal((await alert())[0].ticketId, tk.id)
  await admin.send(url + '/decision', { action: 'close', reason: 'Teste concluído' })
  await admin.send(
    '/infra/agents/' + a.id + '/policy',
    { revision: 1, policy: { ...defaultPolicy, tickets: 'Automático' } },
    'PUT',
  )
  monitor(store, now + 70000)
  assert.equal((await alert()).length, 1)
})
test('identidades e IPs repetidos ficam isolados na unidade, inclusive na reserva e no inventário', async (t) => {
  const { base, admin, companyId, unitId, tech, assets } = await setup(t)
  const other = await admin.send('/companies/' + companyId + '/units', { name: 'Escritório novo' })
  const a = await pair(base, admin, unitId),
    b = await pair(base, admin, other.id)
  const host = sample('host', { ip: '10.4.0.20', mac: 'aa:bb:cc:00:01:01' })
  await a.sync([host])
  await b.sync([host])
  const all = (await admin.send('/infra/nodes')) as NodeView[]
  assert.equal(all.length, 2)
  const target = all.find((n) => n.agentId === b.id)!
  const path = '/infra/nodes/' + target.id + '/asset'
  await admin.send(path, { revision: 1, assetId: assets[0].id }, 'PUT', 404)
  const asset = await admin.send(
    path,
    { revision: 1, assetId: null, create: { name: 'Computador novo' } },
    'PUT',
  )
  await b.sync([{ ...host, ip: '10.4.0.21', observedAt: Date.now() }])
  assert.equal(
    ((await admin.send('/infra/nodes?unitId=' + other.id)) as NodeView[])[0].assetId,
    asset.assetId,
  )
  const net = {
    unitId: other.id,
    name: 'Administrativo',
    cidr: '10.4.0.0/24',
    vlan: 11,
    gateway: '10.4.0.1',
    dns: '',
    description: '',
  }
  const created = await admin.send('/infra/networks', net)
  await admin.send('/infra/networks', { ...net, cidr: '10.4.0.128/25', gateway: '' }, 'POST', 409)
  const reserve = await admin.send('/infra/networks/' + created.id + '/reservations', {
    ip: '10.4.0.21',
    mac: 'aa:bb:cc:00:01:02',
    label: 'Mesa 1',
    kind: 'Estático',
  })
  const addresses = await admin.send('/infra/networks')
  assert.equal(addresses[0].capacity, 254)
  assert.equal(addresses[0].conflicts, 1)
  assert.equal(addresses[0].next, '10.4.0.2')
  await admin.send('/infra/reservations/' + reserve.id, undefined, 'DELETE')
  await admin.send(
    '/access/users/2',
    { profiles: [5], companies: [companyId], units: [unitId], revision: 0 },
    'PUT',
  )
  assert.equal((await tech.send('/infra/nodes')).length, 1)
  await tech.send('/infra/nodes/' + target.id + '/history', undefined, 'GET', 404)
  assert.deepEqual(await tech.send('/infra/networks'), [])
})
test('credencial de coleta tem validade e finalidade, uso único pelo agente, rotação, revogação e logs limpos', async (t) => {
  const { base, admin, unitId, tech, store, assets } = await setup(t)
  const a = await pair(base, admin, unitId)
  await a.sync([sample('router', { family: 'router', source: 'routeros' })])
  const n = (await admin.send('/infra/nodes'))[0]
  const root = '/infra/nodes/' + n.id
  await admin.send(root + '/asset', { revision: 1, assetId: assets[0].id }, 'PUT')
  const d = {
    purpose: 'routeros',
    username: 'leitor',
    password: 'segredo-somente-da-base-temporaria',
    reason: 'Testar autorização',
  }
  const secret = await admin.send(root + '/credentials', d, 'PUT')
  const use = { uid: 'router', purpose: 'routeros' }
  assert.equal((await a.send('credential', use)).available, false)
  const path = root + '/credentials/' + secret.id
  await tech.send(path + '/permit', { reason: d.reason }, 'POST', 403)
  await admin.send(path + '/permit', { reason: d.reason })
  assert.equal((await a.send('credential', { ...use, purpose: 'unifi' })).available, false)
  assert.equal((await a.send('credential', use)).password, d.password)
  assert.equal((await a.send('credential', use)).available, false)
  await admin.send(path + '/revoke', { reason: 'Desativação definitiva' })
  await admin.send(path + '/permit', { reason: d.reason }, 'POST', 404)
  const combined = JSON.stringify([
    await admin.send(root + '/history'),
    await admin.send('/infra/audit'),
    store.all('SELECT * FROM business_audit'),
  ])
  assert.ok(!combined.includes(d.password) && !combined.includes(digest(d.password)))
})
test('perda de sinal só é correlacionada com nobreak recente em outra instalação da mesma unidade', async (t) => {
  const { admin, store, base, unitId } = await setup(t)
  const remote = (await admin.data()).units.find((u) => u.id !== unitId)!
  const a = await pair(base, admin, unitId, 'Agente da sala')
  const b = await pair(base, admin, unitId, 'Agente do rack')
  const c = await pair(base, admin, remote.id, 'Unidade remota')
  const now = Date.now() - 1000
  const power = (name: string, mains: number, observedAt = now) =>
    sample('energia', {
      source: 'ups',
      family: 'ups',
      state: mains ? 'up' : 'degraded',
      metrics: { mains },
      name,
      observedAt,
    })
  await a.sync([sample('self'), power('Medição do agente que caiu', 0)])
  await c.sync([power('Outro cliente', 0)])
  const nodes = (await admin.send('/infra/nodes')) as NodeView[]
  const id = nodes.find((n) => n.agentId === a.id && n.uid === 'self')!.id
  store.run('UPDATE nd_agents SET lastAt=? WHERE id=?', now - 190000, a.id)
  const diagnose = () => admin.send('/infra/nodes/' + id + '/diagnostics', {})
  const signal = async () =>
    ((await admin.send('/infra/events')).incidents as Incident[]).find(
      (i) => i.agentId === a.id && !i.nodeId,
    )!
  await b.sync([power('Nobreak do rack', 0, now - 190000)])
  assert.doesNotMatch(JSON.stringify(await diagnose()), /Nobreak do rack|Outro cliente|agente que caiu/)
  assert.doesNotMatch((await signal()).evidence, /Nobreak do rack/)
  await b.sync([power('Nobreak do rack', 0)])
  const d = await diagnose()
  assert.match((await signal()).evidence, /Causa não confirmada.*Nobreak do rack/)
  assert.deepEqual(
    d.findings.map((v: { key: string }) => v.key),
    ['agente', 'energia'],
  )
  assert.equal(d.findings[1].citations.length, 2)
  assert.match(d.evidence[1].label, /Nobreak do rack/)
  assert.doesNotMatch(JSON.stringify(d), /Outro cliente/)
  await b.sync([power('Nobreak do rack', 1, now + 250)])
  assert.doesNotMatch((await signal()).evidence, /Nobreak do rack/)
  assert.match((await diagnose()).findings[1].title, /alimentação em outro ponto/)
})
