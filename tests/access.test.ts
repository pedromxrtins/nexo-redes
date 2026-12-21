import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, today } from './business.ts'
import { Client } from './fixture.ts'
import {
  keys,
  jobs,
  type Permission,
  type Assignment,
  type AccessProfile,
} from '../shared/permissions.ts'
import { protectedRoutes } from '../server/access/routes.ts'
import { can, need, resolveAccess, automated, type Context } from '../server/access/policy.ts'
import { userById } from '../server/auth.ts'
import { Failure } from '../server/store.ts'
import { runDue } from '../server/contracts/routines.ts'
import { routine } from '../server/core/service.ts'
import { daysAfter, reviewSchema } from '../shared/contracts.ts'
import { fieldGuards } from '../server/access/fields.ts'

test('matriz completa de permissões e negação direta em todas as rotas comerciais', async (t) => {
  const { admin, store, base } = await setup(t)
  const user = userById(store, 1)!
  const ctx: Context = {
    actorId: 1,
    access: resolveAccess(store, user),
    permission: 'contracts.view',
    db: store,
    day: today,
    ip: '',
  }
  const none = new Client(base)
  const registry = new Set([...protectedRoutes.values(), ...Object.keys(fieldGuards)])
  assert.deepEqual(
    keys.filter((k) => !registry.has(k)),
    [],
  )
  for (const k of keys) {
    assert.ok(can(ctx, k), k)
    const revoked = {
      ...ctx,
      access: { ...ctx.access, permissions: ctx.access.permissions.filter((v) => v !== k) },
    }
    assert.equal(can(revoked, k), false, k)
    assert.throws(
      () => need(revoked, k),
      (err: unknown) => err instanceof Failure && err.status === 403,
      k,
    )
  }
  for (const j of jobs) {
    const identity = routine(store, today, j)
    automated(identity, j)
    for (const k of keys) assert.equal(can(identity, k), false, k)
    assert.throws(() => automated(ctx, j))
  }
  store.run("INSERT INTO access_assignments VALUES(1,'[1]','[]','[]',NULL,NULL,1)")
  for (const [description, k] of protectedRoutes) {
    const [method, uri] = description.split(' ')
    const path = uri.replace('/api', '').replace(/:[a-z]+/gi, '1')
    const body = method === 'GET' ? undefined : {}
    assert.equal((await none.raw(path, body, method)).status, 401, description)
    store.run('UPDATE access_assignments SET deny=? WHERE userId=1', JSON.stringify([k]))
    const response = await admin.raw(path, body, method)
    assert.equal(response.status, 403, k + ' ' + description + ' ' + (await response.text()))
  }
  store.run("UPDATE access_assignments SET deny='[]' WHERE userId=1")
  assert.ok((await admin.data()).access.permissions.includes('contracts.access'))
  t.diagnostic(
    keys.length +
      ' permissões, ' +
      jobs.length +
      ' permissões de serviço e ' +
      protectedRoutes.size +
      ' rotas verificadas com e sem sessão',
  )
})
test('filtro de campos, exportações, documentos e portal externo sem vazamento de preço ou cadastro', async (t) => {
  const { admin, tech, client, other, imported, read, upload, store } = await setup(t)
  const id = await imported(),
    base = '/contracts/' + id
  const shared = await upload(id, 'Anexo', '&shared=1'),
    secret = await upload(id, 'Anexo', '&confidential=1')
  const result = await read(id, tech)
  for (const key of [
    'amount',
    'discount',
    'method',
    'penaltyBps',
    'interestBps',
    'extraHour',
    'additional',
    'indexBps',
    'conditions',
    'internal',
    'monthly',
    'invoices',
    'forecast',
    'extraVisit',
    'travel',
    'emergency',
    'audit',
    'formal',
    'history',
  ]) {
    assert.ok(!JSON.stringify(result).includes('"' + key + '":'), key)
  }
  for (const endpoint of [
    '/contracts',
    base,
    '/contracts/options',
    '/contracts/dashboard',
    base + '/scope',
    base + '/services',
    base + '/assets',
    base + '/sla',
    '/workspace',
  ]) {
    const body = await tech.send(endpoint)
    for (const val of ['123456', '554433', 'Texto interno inacessível'])
      assert.ok(!JSON.stringify(body).includes(val), endpoint)
  }
  assert.ok(result.covered?.length)
  await tech.send('/contracts/dashboard/financial', undefined, 'GET', 403)
  await tech.send(base + '/financial/export', undefined, 'GET', 403)
  await tech.send(base + '/documents/' + secret + '/download', undefined, 'GET', 404)
  const publicView = await read(id, client)
  assert.deepEqual(
    publicView.documents?.map((f) => f.id),
    [shared],
  )
  assert.equal(publicView.audit, undefined)
  assert.equal(publicView.terms.internal, undefined)
  assert.equal(publicView.terms.amount, 123456)
  assert.ok(!JSON.stringify(publicView).includes('Texto interno'))
  assert.equal((await client.raw(base + '/documents/' + shared + '/view')).status, 200)
  await client.send(base + '/documents/' + secret + '/view', undefined, 'GET', 404)
  await other.send(base + '/documents/' + shared + '/download', undefined, 'GET', 404)
  await other.send(base, undefined, 'GET', 404)
  assert.equal((await other.send('/contracts')).length, 0)
  await admin.send(base + '/documents/' + shared, undefined, 'DELETE', 409)
  assert.throws(() => store.run('DELETE FROM contracts WHERE id=?', id))
  assert.throws(() => store.run('DELETE FROM business_files WHERE id=?', shared))
  assert.throws(() => store.run('DELETE FROM business_audit'))
  assert.throws(() => store.run("UPDATE business_audit SET result='x'"))
})
test('perfil personalizado, conta sem novo login, escopo de filial, revogação e prevenção de escalada', async (t) => {
  const { admin, tech, companyId, unitId, terms, draft, action, read } = await setup(t)
  const id = await draft()
  const { profiles, assignments } = (await admin.send('/access')) as {
    profiles: AccessProfile[]
    assignments: Assignment[]
  }
  assert.equal(profiles.length, 6)
  const limited: Permission[] = [
    'contracts.access',
    'contracts.list',
    'contracts.view',
    'contracts.scope.view',
    'contracts.export',
    'clients.access',
    'clients.view',
  ]
  const made = await admin.send('/access/profiles', { name: 'Consulta sem preço', permissions: limited })
  const copy = await admin.send('/access/profiles', {
    name: 'Cópia do perfil',
    copyFrom: made.id,
    permissions: [],
  })
  await admin.send(
    '/access/profiles/' + copy.id,
    { name: 'Consulta de cobertura', revision: 1, permissions: [...limited, 'contracts.assets.view'] },
    'PUT',
  )
  const second = await admin.send('/companies/' + companyId + '/units', { name: 'Unidade nova' })
  const otherId = await draft({ units: [second.id], assets: [] })
  const config = { profiles: [copy.id], companies: [companyId], units: [unitId], revision: 0 }
  await admin.send('/access/users/2', config, 'PUT')
  const w = await tech.data()
  assert.deepEqual(
    w.units.map((u) => u.id),
    [unitId],
  )
  assert.equal((await read(id, tech)).terms.amount, undefined)
  await tech.send('/contracts/' + otherId, undefined, 'GET', 404)
  assert.equal((await tech.send('/contracts')).length, 1)
  const csv = await (await tech.raw('/contracts/export')).text()
  assert.ok(!csv.includes('123456'))
  assert.ok(!csv.includes('Valor líquido'))
  await tech.send('/access/users/2', { ...config, allow: ['access.assign'] }, 'PUT', 403)
  await admin.send('/access/users/2', { ...config, revision: 1, allow: ['access.assign'] }, 'PUT', 403)
  await admin.send('/access/users/4', config, 'PUT', 403)
  await admin.send('/access/users/1', config, 'PUT', 403)
  await admin.send(
    '/access/users/2',
    { ...config, revision: 1, allow: ['contracts.lifecycle.approve', 'contracts.commercial.view'] },
    'PUT',
  )
  assert.equal((await read(id, tech)).terms.amount, terms.amount)
  await action(id, 'lifecycle.negotiate')
  await action(id, 'lifecycle.submit')
  await action(id, 'lifecycle.approve', {}, undefined, tech)
  await tech.send(
    '/financial/receivables/1/receipts',
    { cents: 1, day: today, method: 'PIX' },
    'POST',
    403,
  )
  await tech.send('/financial/receipts/1/reverse', {}, 'POST', 403)
  await admin.send('/access/users/2', { ...config, revision: 2, deny: ['contracts.view'] }, 'PUT')
  await tech.send('/contracts/' + id, undefined, 'GET', 403)
  assert.equal((await tech.data()).me.id, 2)
  assert.ok((await admin.send('/access/audit')).length >= 5)
  assert.equal(assignments.find((u) => u.userId === 2)?.revision, 0)
})
test('aprovações por faixa, justificativa obrigatória, segregação, voto único e ordem dos responsáveis', async (t) => {
  const { admin, tech, action, read, companyId, unitId, draft } = await setup(t)
  const { profiles } = (await admin.send('/access')) as { profiles: AccessProfile[] }
  const director = profiles.find((p) => p.code === 'board')!
  await admin.send(
    '/access/users/2',
    { profiles: [director.id], companies: [companyId], units: [unitId], revision: 0 },
    'PUT',
  )
  const simple = reviewSchema.parse({})
  const route = '/contracts/settings/approvals'
  await admin.send(
    route,
    {
      category: 'contracts',
      revision: 0,
      policy: {
        base: simple,
        bands: [
          {
            ...simple,
            min: 100000,
            minBps: 500,
            mode: 'Sequencial',
            count: 2,
            approvers: [2, 1],
            justification: true,
          },
        ],
      },
    },
    'PUT',
  )
  await admin.send(
    route,
    {
      category: 'discount',
      revision: 0,
      policy: { base: { ...simple, noSelf: true, profiles: [director.id] } },
    },
    'PUT',
  )
  const id = await draft({ discount: 7000 })
  await action(id, 'lifecycle.negotiate')
  await action(id, 'lifecycle.submit', {}, 400)
  const reason = { reason: 'Avaliação das condições' }
  await action(id, 'lifecycle.submit', reason)
  await action(id, 'lifecycle.approve', reason, 403)
  await action(id, 'commercial.discount.approve', reason, 403)
  await action(id, 'commercial.discount.approve', reason, undefined, tech)
  await action(id, 'lifecycle.approve', {}, 400, tech)
  await action(id, 'lifecycle.approve', reason, undefined, tech)
  await action(id, 'lifecycle.approve', reason, 403, tech)
  assert.equal((await read(id)).state, 'Aguardando aprovação')
  await action(id, 'lifecycle.approve', reason)
  assert.equal((await read(id)).state, 'Aguardando assinatura')
  assert.ok((await read(id)).audit?.some((e) => e.approver === 2 && e.requester === 1))
})
test('permissões de campos sensíveis são exigidas ao criar ou editar por API', async (t) => {
  const { draft, action, store, terms, assets, admin, unitId, companyId } = await setup(t)
  const id = await draft()
  store.run("INSERT INTO access_assignments VALUES(1,'[1]','[]','[]',NULL,NULL,1)")
  const second = await admin.send('/contracts/catalog/services', { name: 'Manutenção' })
  const fields: Partial<Record<Permission, object>> = {
    'contracts.commercial.update': { amount: 6000 },
    'contracts.commercial.discount': { discount: 500 },
    'contracts.commercial.payment.update': { method: 'Cartão' },
    'contracts.commercial.penalty.update': { penaltyBps: 100 },
    'contracts.commercial.extra.update': { extraVisit: 5000 },
    'contracts.scope.update': { description: 'Nova definição' },
    'contracts.sla.update': { slaMinutes: 300 },
    'contracts.services.add': { services: [...terms.services, { serviceId: second.id }] },
    'contracts.services.remove': { services: [] },
    'contracts.assets.add': { assets: [...terms.assets, assets[2].id] },
    'contracts.assets.remove': { assets: [] },
    'contracts.renewals.automatic.configure': { renewal: 'Automática' },
  }
  for (const [permission, patch] of Object.entries(fields)) {
    store.run('UPDATE access_assignments SET deny=? WHERE userId=1', JSON.stringify([permission]))
    await action(id, 'update_draft', { terms: { ...terms, ...patch } }, 403)
  }
  store.run("UPDATE access_assignments SET deny='[]' WHERE userId=1")
  const unit = await admin.send('/companies/' + companyId + '/units', { name: 'Segunda unidade' })
  assert.notEqual(unit.id, unitId)
  await action(id, 'update_draft', { terms: { ...terms, units: [unit.id] } }, 400)
  await action(id, 'update_draft', { terms: { ...terms, clauses: 'senha=SEGREDO-NAO-REGISTRAR' } })
  assert.ok(
    !JSON.stringify(await admin.send('/contracts/' + id + '/audit')).includes('SEGREDO-NAO-REGISTRAR'),
  )
})
test('execução automática não aprova pendências nem opera sem a permissão de serviço', async (t) => {
  const { store, imported, read, action, admin, terms } = await setup(t)
  const id = await imported()
  const start = daysAfter(today, 1)
  const future = await imported({ start })
  const request = await action(id, 'adjustments.create', {
    change: { effective: start, description: 'Novo índice', reason: 'Aniversário', percent: 1000 },
  })
  await action(id, 'adjustments.submit', { changeId: request.id })
  store.run(
    "UPDATE service_identities SET permissions=? WHERE name='rotinas'",
    JSON.stringify(jobs.filter((k) => k !== 'automation.activate')),
  )
  runDue(store, start, true)
  assert.equal((await read(future)).state, 'Aguardando início')
  const unchanged = await read(id)
  assert.equal(unchanged.terms.amount, terms.amount)
  assert.equal(unchanged.changes[0].state, 'Aguardando aprovação')
  await admin.send('/contracts/run', {})
  assert.ok((await admin.send('/contracts/routines')).length)
})
