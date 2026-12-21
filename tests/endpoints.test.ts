import test from 'node:test'
import assert from 'node:assert/strict'
import { setup, today } from './business.ts'
import { daysAfter, priceSchema, type CatalogItem } from '../shared/contracts.ts'
import { nextPeriod } from '../server/contracts/validation.ts'

test('API cadastral, configurações, CEP e ciclo de atualização dos quatro catálogos', async (t) => {
  const { admin, companyId, unitId } = await setup(t)
  const original = globalThis.fetch
  let hits = 0
  t.mock.method(globalThis, 'fetch', async (url: Parameters<typeof fetch>[0], init?: RequestInit) => {
    if (typeof url === 'string' && url.startsWith('https://viacep.com.br/')) {
      hits++
      assert.equal(url, 'https://viacep.com.br/ws/01001000/json/')
      return Response.json({ logradouro: 'Praça da Sé', bairro: 'Sé', localidade: 'São Paulo', uf: 'SP' })
    }
    return original(url, init)
  })
  assert.equal((await admin.send('/cep/01001000')).city, 'São Paulo')
  await admin.send('/cep/123', undefined, 'GET', 400)
  assert.equal(hits, 1)
  const old = await admin.send('/companies/' + companyId)
  await admin.send('/companies/' + companyId, { sector: 'Saúde' }, 'PUT')
  const current = await admin.send('/companies/' + companyId)
  for (const k of ['name', 'email', 'phone', 'doc', 'retention']) assert.equal(old[k], current[k])
  const u = current.units.find((v: { id: number }) => v.id === unitId)
  await admin.send('/units/' + u.id, { contact: 'Recepção' }, 'PUT')
  const after = await admin.send('/companies/' + companyId)
  assert.equal(after.units.find((v: { id: number }) => v.id === unitId).address, u.address)
  for (const kind of ['services', 'types', 'templates', 'prices']) {
    const path = '/contracts/catalog/' + kind
    const data = {
      name: 'Registro ' + kind,
      description: 'Texto para uso na contratação',
      ...(kind === 'prices' ? { data: priceSchema.parse({ remote: 31000, method: 'PIX' }) } : {}),
    }
    const { id } = await admin.send(path, data)
    const record = async () => ((await admin.send(path)) as CatalogItem[]).find((i) => i.id === id)!
    assert.equal((await record()).active, 1)
    await admin.send(path + '/' + id, { ...data, active: false, revision: 1 }, 'PUT')
    assert.equal((await record()).active, 0)
    await admin.send(path + '/' + id, { ...data, revision: 1 }, 'PUT', 409)
  }
  const path = '/contracts/settings'
  const settings = await admin.send(path)
  await admin.send(
    path + '/base',
    {
      value: { organization: 'Consultoria de homologação', footer: 'Uso interno' },
      revision: settings.base.revision,
    },
    'PUT',
  )
  await admin.send(
    path + '/notices',
    { value: { days: [24, 12, 3, 0], enabled: true }, revision: settings.notices.revision },
    'PUT',
  )
  const saved = await admin.send(path)
  assert.equal(saved.base.value.footer, 'Uso interno')
  assert.deepEqual(saved.notices.value.days, [24, 12, 3, 0])
  await admin.send(
    path + '/notices',
    { value: { days: [12, 12], enabled: true }, revision: saved.notices.revision },
    'PUT',
    400,
  )
  assert.ok((await admin.send('/financial')).services.length)
})

test('anexos, novas versões, histórico e permissões de consulta dos recursos vinculados', async (t) => {
  const { admin, tech, bytes, terms, draft, upload, imported, action } = await setup(t)
  const id = await draft(),
    p = await draft({}, true)
  const path = '/contracts/' + id + '/documents'
  const doc = await upload(id, 'Anexo')
  const data = await admin.send(path + '/' + doc + '/versions?name=copia.pdf&kind=Anexo', bytes)
  const list = await admin.send(path)
  assert.equal(list.length, 2)
  assert.equal(list[0].version, 2)
  assert.equal(list[0].priorId, doc)
  assert.deepEqual(
    Buffer.from(await (await admin.raw(path + '/' + doc + '/download')).arrayBuffer()),
    bytes,
  )
  await admin.send(path + '/' + doc, undefined, 'DELETE', 409)
  await admin.send(path + '/' + data.id, undefined, 'DELETE')
  assert.equal((await admin.send(path)).length, 1)
  await tech.send(path + '/' + doc + '/view', undefined, 'GET', 404)
  const n = await imported()
  const base = '/contracts/' + n
  const { id: changeId } = await action(n, 'amendments.create', {
    change: {
      reason: 'Escopo',
      description: 'Aumentar visitas',
      terms: { ...terms, visits: 4 },
      effective: today,
    },
  })
  const listPaths = [
    '/history',
    '/audit',
    '/adjustments',
    '/amendments',
    '/renewals',
    '/extra',
    '/tickets',
    '/documents',
  ]
  for (const k of listPaths) assert.ok(Array.isArray(await admin.send(base + k)), k)
  assert.equal((await admin.send(base + '/amendments/' + changeId)).kind, 'amendments')
  assert.equal((await admin.send(base + '/hours')).limit, terms.minutes)
  assert.equal((await admin.send(base + '/visits')).limit, terms.visits)
  assert.equal((await admin.send(base + '/commercial')).amount, terms.amount)
  assert.equal((await admin.send('/contracts/dashboard/financial')).monthly, terms.amount)
  for (const k of ['/history', '/audit']) assert.ok((await admin.send('/proposals/' + p + k)).length)
})
test('reprovação, cancelamento e efetivação manual após virada do período', async (t) => {
  const x = await setup(t)
  const terms = { ...x.terms, end: today }
  const next = nextPeriod(terms)
  const id = await x.imported(terms)
  const data = { reason: 'Conferência da diretoria', description: 'Mudança solicitada', effective: today }
  for (const [kind, change] of [
    ['amendments', { ...data, terms: { ...terms, slaMinutes: 45 } }],
    ['renewals', { ...data, terms: next, effective: next.start }],
    ['adjustments', { ...data, index: 'IGP-M', percent: 400 }],
  ] as const) {
    for (const action of ['reject', 'cancel']) {
      const item = await x.action(id, kind + '.create', { change })
      const args = { changeId: item.id, reason: 'Revisão da proposta comercial' }
      if (action === 'reject') await x.action(id, kind + '.submit', args)
      await x.action(id, kind + '.' + action, args)
      const view = await x.read(id)
      assert.equal(
        view.changes.find((v) => v.id === item.id)?.state,
        action === 'reject' ? 'Reprovado' : 'Cancelado',
      )
      assert.equal(view.terms.amount, terms.amount)
    }
  }
  const item = await x.action(id, 'renewals.create', {
    change: { ...data, effective: next.start, terms: next },
  })
  const args = { changeId: item.id }
  await x.action(id, 'renewals.submit', args)
  await x.action(id, 'renewals.approve', args)
  await x.action(id, 'renewals.sign', {
    ...args,
    documentId: await x.upload(id, 'Renovação'),
    signedOn: today,
  })
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse(daysAfter(today, 1) + 'T15:00:00Z') })
  const operator = x.session(1)
  await x.action(id, 'renewals.execute', args, 200, operator)
  const current = await x.read(id, operator)
  assert.ok(current.periods?.length === 2)
  assert.equal(current.terms.start, next.start)
  await x.action(id, 'renewals.execute', args, 409, operator)
})
