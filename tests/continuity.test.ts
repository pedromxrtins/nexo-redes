import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { setup } from './business.ts'
import { pair, sample } from './infra.ts'
import { type Incident, type NodeView, defaultPolicy, type Intent } from '../shared/infra.ts'
import { event, reconcile } from '../server/infra/events.ts'
import { audit } from '../server/infra/repository.ts'
import { snapshotOf } from '../server/infra/telemetry.ts'
import { createArchive, restoreArchive } from '../scripts/archive.ts'
import { Store } from '../server/store.ts'
import { token } from '../server/security.ts'

test('cliente, unidade, prazo e gravidade restringem as consultas antes da paginação', async (t) => {
  const { base, admin, unitId, companyId, store, tech } = await setup(t)
  const opposite = (await admin.data()).units.find((u) => u.companyId !== companyId)!
  const a = await pair(base, admin, unitId),
    b = await pair(base, admin, opposite.id)
  await a.sync([sample('principal', { state: 'down' })])
  const other = { unitId: opposite.id, agentId: b.id, nodeId: null }
  const current = { unitId, agentId: a.id, nodeId: null }
  store.tx(() => {
    for (let i = 0; i < 510; i++) {
      event(store, other, 'Teste', 'Além do filtro', 'Crítico')
      audit(store, opposite.id, b.id, null, 'Teste', null, 'Além do filtro')
      event(store, current, 'Teste', 'Outra gravidade', 'Informação')
    }
    event(store, current, 'Teste', 'Fora do período', 'Crítico', null, Date.now() - 48 * 3600000)
  })
  const args = '?companyId=' + companyId + '&days=1'
  const result = await admin.send('/infra/events' + args + '&level=Crítico')
  assert.equal(result.events.length, 1)
  assert.ok(result.events[0].label.includes('principal'))
  assert.equal(result.incidents.length, 1)
  assert.ok((await admin.send('/infra/audit' + args)).length >= 2)
  assert.ok(
    (await admin.send('/infra/overview' + args)).units.every(
      (u: { unitId: number }) => u.unitId !== opposite.id,
    ),
  )
  assert.equal((await admin.send('/infra/events' + args + '&brief=1')).events.length, 0)
  assert.deepEqual(await admin.send('/infra/nodes' + args + '&unitId=' + opposite.id), [])
  await admin.send(
    '/access/users/2',
    { profiles: [5], companies: [companyId], units: [unitId], revision: 0 },
    'PUT',
  )
  assert.deepEqual(await tech.send('/infra/events?companyId=' + opposite.companyId), {
    events: [],
    incidents: [],
  })
  await admin.send('/infra/events?days=0', undefined, 'GET', 400)
  await admin.send('/infra/events?level=Outro', undefined, 'GET', 400)
})

test('chamado automático acompanha o contrato e o SLA sem gerar efeitos financeiros', async (t) => {
  const x = await setup(t)
  const { base, admin, unitId, store, assets } = x
  const agreement = await x.imported()
  const invoices = await admin.send('/financial/receivables')
  const count = () => store.one<{ n: number }>('SELECT count(*) n FROM tickets')!.n
  const before = count()
  const a = await pair(base, admin, unitId)
  const time = Date.now()
  await a.sync([
    sample('coberto', { observedAt: time - 3000 }),
    sample('avulso', { observedAt: time - 3000 }),
  ])
  const list = async () => (await admin.send('/infra/nodes')) as NodeView[]
  for (const node of await list()) {
    await admin.send(
      '/infra/nodes/' + node.id + '/asset',
      { revision: node.revision, assetId: node.uid === 'coberto' ? assets[0].id : assets[2].id },
      'PUT',
    )
  }
  const [extra, covered] = await list()
  assert.ok(covered.coverage?.find((v) => v.id === agreement)?.covered)
  assert.equal(extra.coverage?.find((v) => v.id === agreement)?.covered, false)
  const policy = { ...defaultPolicy, tickets: 'Automático' }
  await admin.send('/infra/agents/' + a.id + '/policy', { revision: 1, policy }, 'PUT')
  await a.sync([sample('coberto', { observedAt: time - 1000, state: 'down' })])
  assert.equal(count(), before)
  reconcile(store, unitId, time + 62000)
  reconcile(store, unitId, time + 90000)
  assert.equal(count(), before + 1)
  const inc = (await admin.send('/infra/events')).incidents[0] as Incident
  assert.ok(inc.ticketId)
  const row = store.one<{ contractId: number; slaMinutes: number }>(
    'SELECT * FROM ticket_contracts WHERE ticketId=?',
    inc.ticketId,
  )
  assert.equal(row?.contractId, agreement)
  assert.equal(row?.slaMinutes, x.terms.slaMinutes)
  assert.ok(
    store.one('SELECT 1 FROM ticketAssets WHERE ticketId=? AND assetId=?', inc.ticketId, assets[0].id),
  )
  await a.sync([sample('coberto', { state: 'up' })])
  assert.ok((await admin.send('/infra/events')).incidents[0].closedAt)
  await admin.send(
    '/infra/agents/' + a.id + '/policy',
    { revision: 2, policy: { ...policy, maintenanceUntil: time + 120000 } },
    'PUT',
  )
  await a.sync([sample('avulso', { state: 'down' })])
  reconcile(store, unitId, time + 92000)
  assert.equal(count(), before + 1)
  assert.equal((await admin.send('/infra/events')).incidents.length, 1)
  assert.deepEqual(await admin.send('/financial/receivables'), invoices)
  assert.deepEqual((await x.read(agreement)).terms.assets, x.terms.assets)
})

test('cópia e restauração conservam medições e versões e invalidam vínculos de execução antigos', async (t) => {
  const x = await setup(t)
  const { base, admin, unitId, store } = x
  const a = await pair(base, admin, unitId)
  const op: Intent = {
    id: 'perfil',
    kind: 'profile',
    title: 'Preparar revisão',
    risk: 'Moderado',
    hash: 'd'.repeat(64),
    steps: ['Preparar alteração'],
    checks: ['Confirmar cópia'],
    recovery: 'Conferir original',
  }
  const snapshot = [{ section: 'route' as const, key: '*2', values: { distance: '1', disabled: 'true' } }]
  await a.sync([sample('borda', { source: 'routeros', family: 'router', snapshot, capabilities: [op] })])
  const n = (await admin.send('/infra/nodes'))[0]
  const path = '/infra/nodes/' + n.id
  await admin.send(path + '/asset', { revision: n.revision, assetId: x.assets[0].id }, 'PUT')
  const reason = 'Continuidade do piloto'
  const secret = await admin.send(
    path + '/credentials',
    { username: 'local', password: token(), purpose: 'routeros', reason },
    'PUT',
  )
  await admin.send(path + '/credentials/' + secret.id + '/permit', { reason })
  await admin.send(path + '/jobs', {
    action: op.id,
    hash: op.hash,
    reason,
    startsAt: Date.now() - 1000,
    expiresAt: Date.now() + 600000,
  })
  await admin.send('/infra/agents', { unitId, name: 'Aguardando código', mode: 'endpoint' })
  const file = join(x.dir, 'infra.nexo'),
    pass = token(),
    dest = join(x.dir, 'restaurada')
  await createArchive(store.options.directory, file, pass)
  await restoreArchive(file, dest, pass)
  const r = new Store({ directory: join(dest, 'private'), rentalsEnabled: false })
  try {
    for (const table of ['nd_samples', 'nd_nodes', 'nd_versions', 'nd_audit', 'nd_secrets']) {
      const sql = 'SELECT COUNT(*) n FROM ' + table
      assert.deepEqual(r.one(sql), store.one(sql))
    }
    assert.deepEqual(snapshotOf(r, 1, n.id), snapshot)
    assert.deepEqual(r.all('PRAGMA foreign_key_check'), [])
    assert.deepEqual(
      r.all(
        'SELECT * FROM nd_agents WHERE revokedAt IS NULL OR publicKey IS NOT NULL OR codeHash IS NOT NULL',
      ),
      [],
    )
    assert.equal(
      r.all("SELECT * FROM nd_jobs WHERE state='Revisão necessária' AND delivery IS NULL").length,
      1,
    )
    for (const table of ['nd_permits', 'nd_nonce', 'sessions'])
      assert.deepEqual(r.all('SELECT * FROM ' + table), [])
    assert.throws(() => r.run('DELETE FROM nd_versions'))
    assert.throws(() => r.run('DELETE FROM nd_audit'))
  } finally {
    r.close()
  }
  assert.ok(store.one('SELECT id FROM nd_agents WHERE id=? AND revokedAt IS NULL', a.id))
  assert.ok((await a.send('credential', { uid: 'borda', purpose: 'routeros' })).available)
})
