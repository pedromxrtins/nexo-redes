import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, today } from './business.ts'
import { daysAfter, daysBetween, monthsAfter } from '../shared/contracts.ts'
import type { AccessProfile } from '../shared/permissions.ts'
import { runDue } from '../server/contracts/routines.ts'

const change = { description: 'Alteração de atendimento', reason: 'Revisão solicitada', effective: today }
test('SLA próprio por serviço e somente serviços mantidos durante a suspensão', async (t) => {
  const { terms, unitId, admin, tech, read, imported, action } = await setup(t)
  const service = await admin.send('/contracts/catalog/services', { name: 'Atendimento plantão' })
  const main = terms.services[0]
  const id = await imported({ services: [main, { ...main, serviceId: service.id, slaMinutes: 25 }] })
  const ticket = await admin.send('/tickets', {
    unitId,
    title: 'Atendimento do plantão',
    description: 'Registro de horas',
  })
  await action(id, 'tickets.link', { ticketId: ticket.id, serviceId: service.id })
  assert.equal((await read(id, tech)).tickets![0].slaMinutes, 25)
  const s = await action(id, 'lifecycle.suspend.request', {
    change: { ...change, available: [service.id] },
  })
  await action(id, 'lifecycle.suspend.approve', { changeId: s.id })
  await action(id, 'lifecycle.suspend.execute', { changeId: s.id })
  await action(id, 'hours.register', { qty: 15, serviceId: main.serviceId }, 400, tech)
  await action(id, 'visits.register', { qty: 1 }, 400, tech)
  await action(id, 'hours.register', { ticketId: ticket.id, qty: 15 }, 200, tech)
  const r = await read(id, tech)
  assert.equal(r.hours?.balance, 165)
  assert.deepEqual(r.available, [service.id])
  assert.equal(r.hours?.entries[0].serviceId, service.id)
})
test('alteração de escopo revoga a leitura e transfere o trabalho aberto sem encerrar a sessão', async (t) => {
  const { admin, tech, companyId, unitId, imported } = await setup(t)
  const second = await admin.send('/companies/' + companyId + '/units', { name: 'Loja centro' })
  const id = await imported()
  const details = { unitId, assigneeId: 2, title: 'Transferir', description: 'Atendimento local' }
  const ticket = await admin.send('/tickets', details)
  const original = await tech.data()
  assert.ok(original.access.unitIds.includes(unitId))
  assert.equal((await tech.send('/identity')).accessVersion, original.accessVersion)
  await admin.send(
    '/access/users/2',
    { profiles: [5], companies: [companyId], units: [second.id], revision: 0 },
    'PUT',
  )
  const after = await tech.send('/identity')
  assert.notEqual(after.accessVersion, original.accessVersion)
  assert.equal(after.id, 2)
  await tech.send('/contracts/' + id, undefined, 'GET', 404)
  assert.equal((await admin.data()).tickets.find((v) => v.id === ticket.id)?.assigneeId, 1)
  await admin.send('/tickets', details, 'POST', 400)
  await tech.send('/kits', { name: 'Kit fora do escopo', serial: 'indisponível' }, 'POST', 403)
  assert.deepEqual((await tech.send('/init')).me.companies, [companyId])
})
test('controle dos campos de cadastro, do último administrador e do registro de convites', async (t) => {
  const { admin, tech, companyId, unitId } = await setup(t)
  const profiles = (await admin.send('/access')).profiles as AccessProfile[]
  const root = profiles.find((p) => p.code === 'admin')!
  await admin.send(
    '/access/profiles/' + root.id,
    {
      name: root.name,
      permissions: root.permissions.filter((k) => k !== 'contracts.view'),
      revision: root.revision,
    },
    'PUT',
    409,
  )
  const basic = {
    profiles: [],
    allow: ['clients.access', 'clients.view', 'clients.create'],
    companies: null,
    units: null,
    revision: 0,
  }
  await admin.send('/access/users/2', basic, 'PUT')
  await tech.send('/companies', { name: 'Unidade sem permissão', unit: { name: 'Matriz' } }, 'POST', 403)
  await tech.send('/companies', { name: 'Cadastro sem unidade' })
  const invited = await admin.send('/users', {
    name: 'Convidado de teste',
    email: 'convidado@example.test',
    role: 'client',
    unitId,
  })
  await admin.send('/users/' + invited.id, { active: false }, 'PATCH')
  const audit = await admin.send('/access/audit')
  assert.ok(!JSON.stringify(audit).includes(invited.code))
  assert.equal(audit[0].previous.active, 1)
  assert.equal(audit[0].following.active, 0)
  assert.equal(audit[1].following.id, invited.id)
  assert.deepEqual(
    (await tech.data()).units
      .filter((u) => u.companyId === companyId)
      .map((u) => u.id)
      .includes(unitId),
    true,
  )
})
test('publicação exige destinatário habilitado e o sino acompanha devolução e escopo', async (t) => {
  const { admin, companyId, unitId, client, action, draft } = await setup(t)
  const approve = async (id: number) => {
    for (const op of ['negotiate', 'submit', 'approve']) await action(id, 'proposals.' + op)
  }
  const another = await admin.send('/companies/' + companyId + '/units', { name: 'Depósito' })
  const both = await draft({ units: [unitId, another.id] }, true)
  await approve(both)
  await action(both, 'proposals.send', {}, 409)
  const id = await draft({}, true)
  await approve(id)
  const conf = { profiles: [6], companies: null, units: null, revision: 0 }
  await admin.send('/access/users/4', { ...conf, deny: ['contracts.proposals.receive'] }, 'PUT')
  await action(id, 'proposals.send', {}, 409)
  assert.equal((await admin.send('/contracts/notices')).length, 0)
  await admin.send('/access/users/4', { ...conf, revision: 1 }, 'PUT')
  await action(id, 'proposals.send')
  assert.equal((await admin.send('/contracts/notices'))[0].contractId, id)
  assert.equal((await client.send('/proposals'))[0].id, id)
  await client.send('/contracts/notices', undefined, 'GET', 403)
  await action(id, 'proposals.return', { reason: 'Cliente solicitou revisão' })
  assert.equal((await admin.send('/contracts/notices')).length, 0)
  assert.equal((await client.send('/proposals')).length, 0)
})
test('auditoria e histórico respeitam documentos confidenciais, cobranças e campos independentes', async (t) => {
  const { admin, tech, action, draft, read, upload, unitId, companyId } = await setup(t)
  const id = await draft()
  const proof = await upload(id, 'Assinado', '&confidential=1')
  await action(id, 'formalization.import', {
    documentId: proof,
    signedOn: today,
    signers: 'Responsável',
    reason: 'Importação autorizada',
  })
  const other = await upload(id, 'Operacional')
  await action(
    id,
    'lifecycle.terminate.request',
    { change: { ...change, requestedOn: today, documentId: other } },
    400,
  )
  await action(id, 'extra.request', { change: { ...change, documentId: other } }, 403)
  await admin.send(
    '/access/users/2',
    {
      profiles: [3],
      allow: ['contracts.audit.view'],
      companies: [companyId],
      units: [unitId],
      revision: 0,
    },
    'PUT',
  )
  const r = await read(id, tech)
  assert.equal(r.formal?.documentId, undefined)
  assert.equal(r.periods?.[0].documentId, undefined)
  assert.ok(!r.documents?.some((d) => d.id === proof))
  assert.ok(!JSON.stringify(r.history).includes('receivableId'))
  assert.ok(!JSON.stringify(r.audit).includes('documentId'))
  assert.ok(!JSON.stringify(await tech.send('/contracts/' + id + '/audit')).includes('receivableId'))
  await tech.send('/contracts/' + id + '/documents/' + proof + '/view', undefined, 'GET', 404)
  assert.ok(JSON.stringify((await read(id)).audit).includes('receivableId'))
})
test('aditivo com troca de unidades isola os documentos, lançamentos e versões anteriores', async (t) => {
  const { unitId, admin, tech, companyId, action, terms, read, upload, imported } = await setup(t)
  const second = await admin.send('/companies/' + companyId + '/units', { name: 'Outra unidade' })
  const id = await imported()
  const newTerms = { ...terms, units: [second.id], assets: [], amount: 150000 }
  const v = await action(id, 'amendments.create', { change: { ...change, terms: newTerms } })
  const args = { changeId: v.id }
  await action(id, 'amendments.submit', args)
  await action(id, 'amendments.approve', args)
  await action(id, 'commercial.value.approve', args)
  await action(id, 'amendments.sign', {
    ...args,
    documentId: await upload(id, 'Aditivo'),
    signedOn: today,
  })
  await action(id, 'amendments.apply', args)
  await admin.send(
    '/access/users/2',
    { profiles: [2], companies: [companyId], units: [second.id], revision: 0 },
    'PUT',
  )
  const r = await read(id, tech)
  assert.deepEqual(r.terms.units, [second.id])
  assert.equal(r.documents?.length, 0)
  assert.equal(r.invoices?.length, 0)
  assert.equal(r.changes.length, 0)
  assert.equal(r.formal?.documentId, undefined)
  assert.equal(r.versions?.length, 1)
  assert.ok(!JSON.stringify([r.history, r.audit, r.versions]).includes('123456'))
  assert.deepEqual((await admin.send('/contracts/' + id + '/history')).length > 1, true)
  assert.notEqual(unitId, second.id)
})
test('a fila reavalia o contrato no mesmo dia, evita aplicação concorrente e conserva o preço cobrado', async (t) => {
  const { store, action, read, terms, imported, upload } = await setup(t)
  const id = await imported()
  runDue(store, today)
  assert.equal(runDue(store, today).length, 0)
  for (const minutes of [210, 300]) {
    const v = await action(id, 'amendments.create', {
      change: { ...change, terms: { ...terms, minutes } },
    })
    const args = { changeId: v.id }
    await action(id, 'amendments.submit', args)
    await action(id, 'amendments.approve', args)
    await action(id, 'amendments.sign', {
      ...args,
      documentId: await upload(id, 'Aditivo'),
      signedOn: today,
    })
  }
  const result = runDue(store, today)
  assert.equal(result.find((v) => v.job === 'automation.amendments')?.count, 1)
  const r = await read(id)
  assert.equal(r.terms.minutes, 210)
  assert.equal(r.changes[0].state, 'Revisão necessária')
  assert.equal(r.changes[1].state, 'Aplicado')
  assert.equal(r.invoices?.length, 1)
  await action(id, 'amendments.apply', { changeId: r.changes[0].id }, 409)
  assert.equal(runDue(store, today).length, 0)
})
test('previsão distingue início programado, reajuste com aprovação completa e cobrança cancelada', async (t) => {
  const { admin, action, terms, store, imported, read } = await setup(t)
  const next = monthsAfter(today, 1)
  const future = await imported({ start: next })
  const id = await imported()
  const forecast = async () => admin.send('/contracts/' + id + '/forecast')
  assert.equal((await read(future)).forecast?.future[0].projected, terms.amount)
  assert.equal((await read(future)).invoices?.length, 0)
  const v = await action(id, 'adjustments.create', {
    change: { ...change, effective: next, percent: 500 },
  })
  const args = { changeId: v.id }
  await action(id, 'adjustments.submit', args)
  await action(id, 'adjustments.approve', args)
  assert.equal((await forecast()).future[0].projected, terms.amount)
  await action(id, 'commercial.value.approve', args)
  const adjusted = Math.round(1.05 * terms.amount)
  assert.equal((await forecast()).future[0].projected, adjusted)
  runDue(store, next, true)
  const r = await read(id)
  assert.equal(r.invoices![0].original, adjusted)
  assert.equal(r.invoices![1].original, terms.amount)
  await admin.send('/financial/receivables/' + r.invoices![0].id + '/cancel', {
    reason: 'Cobrança dispensada',
  })
  runDue(store, next, true)
  const after = (await forecast()).future[0]
  assert.equal(after.expected, 0)
  assert.equal((await read(id)).invoices?.length, 2)
})
for (const mode of ['Interromper', 'Proporcional', 'Manter'] as const)
  test('retomada no meio do ciclo · ' + mode, async (t) => {
    const { admin, action, terms, store, imported, session, read } = await setup(t)
    const id = await imported()
    const a = await action(id, 'lifecycle.suspend.request', { change: { ...change, mode } })
    await action(id, 'lifecycle.suspend.approve', { changeId: a.id })
    await action(id, 'lifecycle.suspend.execute', { changeId: a.id })
    const mrr = mode === 'Manter' ? terms.amount : 0
    assert.equal((await admin.send('/contracts/dashboard')).monthly, mrr)
    assert.equal((await admin.send('/financial/dashboard')).mrr, mrr)
    const start = monthsAfter(today, 1),
      next = monthsAfter(today, 2),
      back = daysAfter(start, 7)
    runDue(store, start)
    t.mock.timers.enable({ apis: ['Date'], now: Date.parse(back + 'T15:00:00Z') })
    const actor = session(1)
    const b = await action(
      id,
      'lifecycle.reactivate.request',
      { change: { ...change, regularized: true, effective: back } },
      200,
      actor,
    )
    await action(id, 'lifecycle.reactivate.approve', { changeId: b.id }, 200, actor)
    await action(id, 'lifecycle.reactivate.execute', { changeId: b.id }, 200, actor)
    runDue(store, back, true)
    const invoices = (await read(id, actor)).invoices!
    assert.equal(invoices.length, 2)
    assert.equal(invoices[0].issued, mode === 'Manter' ? start : back)
    assert.equal(
      invoices[0].original,
      mode === 'Proporcional'
        ? Math.round((terms.amount * daysBetween(back, next)) / daysBetween(start, next))
        : terms.amount,
    )
    assert.equal(invoices[1].original, terms.amount)
  })
test('decisões do painel seguem alçada, solicitação, aprovação sequencial e revogação', async (t) => {
  const { admin, tech, store, draft, companyId, unitId, action, imported } = await setup(t)
  const adminQueue = async () => (await admin.send('/contracts/dashboard')).decisions
  const secondQueue = async () => (await tech.send('/contracts/dashboard')).decisions
  const conf = { profiles: [2], companies: [companyId], units: [unitId], revision: 0 }
  await admin.send('/access/users/2', conf, 'PUT')
  await admin.send(
    '/contracts/settings/approvals',
    {
      category: 'discount',
      revision: 0,
      policy: { base: {}, bands: [{ minBps: 501, mode: 'Sequencial', count: 2, approvers: [2, 1] }] },
    },
    'PUT',
  )
  const id = await draft({ amount: 1000000, discount: 50001 }, true)
  await action(id, 'proposals.negotiate')
  await action(id, 'proposals.submit')
  assert.deepEqual(
    (await adminQueue()).map((v: { category: string }) => v.category),
    ['proposals'],
  )
  assert.equal((await secondQueue()).length, 2)
  await action(id, 'commercial.discount.approve', {}, 403, admin, true)
  await action(id, 'commercial.discount.approve', {}, 200, tech, true)
  assert.equal((await adminQueue()).length, 2)
  const contract = await imported()
  const extra = await action(contract, 'extra.request', { change })
  assert.ok((await adminQueue()).some((v: { changeId?: number }) => v.changeId === extra.id))
  await admin.send(
    '/access/users/2',
    { ...conf, deny: ['contracts.proposals.view', 'contracts.extra.approve'], revision: 1 },
    'PUT',
  )
  assert.equal((await secondQueue()).length, 0)
  assert.equal(store.one<{ n: number }>("SELECT count(*) n FROM reviews WHERE status='Pendente'")!.n, 3)
})
test('representante de matriz e filial exige concessão explícita sem ampliar chamados ou inventário', async (t) => {
  const x = await setup(t)
  const { admin, companyId, unitId, client, other, read, action } = x
  const second = await admin.send('/companies/' + companyId + '/units', { name: 'Filial comercial' })
  const external = (await other.data()).units[0]
  const router = await admin.send('/assets', {
    unitId: second.id,
    name: 'Roteador da filial',
    kind: 'Roteador',
    shared: true,
    notes: 'Restrito à equipe',
    ip: '192.168.16.6',
  })
  const secret = await admin.send('/assets', {
    unitId: second.id,
    name: 'Equipamento privado',
    kind: 'Roteador',
  })
  const covered = { units: [unitId, second.id], assets: [router.id, secret.id] }
  const proposal = await x.draft(covered, true)
  for (const op of ['negotiate', 'submit', 'approve']) await action(proposal, 'proposals.' + op)
  const id = await x.imported(covered)
  const proof = await x.upload(id, 'Anexo', '&shared=1')
  const path = '/contracts/' + id + '/documents/' + proof + '/download'
  const delegate = { profiles: [6], companies: null, units: null, revision: 0 }
  await action(proposal, 'proposals.send', {}, 409)
  await client.send('/contracts/' + id, undefined, 'GET', 404)
  await admin.send('/access/users/4', { ...delegate, portalUnits: [external.id] }, 'PUT', 403)
  await admin.send('/access/users/4', { ...delegate, portalUnits: [second.id] }, 'PUT')
  await action(proposal, 'proposals.send')
  const contract = await read(id, client)
  assert.equal(contract.terms.unitNames?.[second.id], 'Filial comercial')
  assert.equal(contract.terms.sharedAssets?.[router.id]?.name, 'Roteador da filial')
  assert.ok(!JSON.stringify(contract).includes('Restrito à equipe'))
  assert.ok(!JSON.stringify(contract).includes('192.168.16.6'))
  assert.deepEqual(contract.covered, [router.id])
  assert.equal((await client.raw(path)).status, 200)
  assert.equal((await client.send('/proposals')).length, 1)
  assert.ok(!(await client.data()).assets.some((a) => a.id === router.id))
  assert.deepEqual(
    (await client.data()).units.map((u) => u.id),
    [unitId],
  )
  await client.send(
    '/tickets',
    { unitId: second.id, title: 'Chamado de outra unidade', description: 'Bloqueio esperado' },
    'POST',
    403,
  )
  await other.send('/contracts/' + id, undefined, 'GET', 404)
  await admin.send('/access/users/4', { ...delegate, revision: 1, portalUnits: [] }, 'PUT')
  await client.send(path, undefined, 'GET', 404)
  assert.equal((await client.send('/proposals')).length, 0)
})
test('convite direto do Financeiro isola conversas, arquivos, cofre e ferramentas até concessão explícita', async (t) => {
  const x = await setup(t)
  const { admin, companyId, unitId, assets, session } = x
  const config = {
    name: 'Analista de cobrança',
    email: 'cobrancas@example.test',
    role: 'tech',
    companies: [companyId],
  }
  await admin.send('/users', { ...config, profileId: 1 }, 'POST', 403)
  const invited = await admin.send('/users', { ...config, profileId: 4 })
  const analyst = session(invited.id)
  const initial = await analyst.data()
  assert.deepEqual(initial.access.profiles, ['Financeiro'])
  assert.ok(!initial.canOpen)
  assert.ok(initial.assets.length > 0)
  assert.ok(initial.assets.every((a) => !a.ip && !a.notes && !a.hasVault && !a.serial && !a.os))
  assert.ok(initial.tickets.every((v) => !v.requester && !v.description && !v.impact))
  for (const records of [
    initial.tasks,
    initial.files,
    initial.messages,
    initial.logs,
    initial.reports,
    initial.designs,
  ])
    assert.deepEqual(records, [])
  await analyst.send('/financial/dashboard')
  await analyst.send('/assets/' + assets[0].id + '/vault/view', {}, 'POST', 403)
  await analyst.send('/tickets', { title: 'Exemplo', unitId, description: 'Verificação' }, 'POST', 403)
  await analyst.send('/files/1', undefined, 'GET', 403)
  await admin.send(
    '/access/users/' + invited.id,
    { profiles: [4, 5], companies: [companyId], units: [unitId], revision: 1 },
    'PUT',
  )
  const updated = await analyst.data()
  assert.ok(updated.canOpen)
  assert.ok(updated.access.permissions.includes('operations.technical'))
  assert.ok(updated.assets.some((a) => a.ip))
  assert.ok(updated.messages.length > 0)
  await analyst.send('/tickets', { title: 'Exemplo', unitId, description: 'Verificação' }, 'POST', 201)
})

test('retirar a própria operação técnica transfere chamados e tarefas para outro administrador habilitado', async (t) => {
  const { admin, session, store, unitId, assets } = await setup(t)
  const profiles = (await admin.send('/access')).profiles as AccessProfile[]
  const root = profiles.find((p) => p.code === 'admin')!
  const backup = await admin.send('/access/profiles', {
    name: 'Administração de plantão',
    copyFrom: root.id,
    permissions: [],
  })
  const pending = await admin.send('/users', {
    name: 'Equipe de plantão',
    email: 'plantao@exemplo.invalid',
    role: 'admin',
  })
  await admin.send(
    '/access/users/' + pending.id,
    { profiles: [backup.id], companies: null, units: null, revision: 0 },
    'PUT',
  )
  // A sessão desta base temporária representa uma segunda conta já ativada.
  store.run("UPDATE users SET passwordHash='teste-local' WHERE id=?", pending.id)
  const ticket = await admin.send('/tickets', {
    unitId,
    assigneeId: 1,
    title: 'Acompanhamento de campo',
    description: 'Conferir pendência',
  })
  const task = await admin.send('/tasks', {
    assetId: assets[0].id,
    ticketId: ticket.id,
    title: 'Retorno da equipe',
    due: today,
    assigneeId: 1,
  })
  await admin.send(
    '/access/profiles/' + root.id,
    {
      name: root.name,
      revision: root.revision,
      permissions: root.permissions.filter((p) => p !== 'operations.technical'),
    },
    'PUT',
  )
  const next = await session(pending.id).data()
  assert.equal(next.tickets.find((v) => v.id === ticket.id)?.assigneeId, pending.id)
  assert.equal(next.tasks.find((v) => v.id === task.id)?.assigneeId, pending.id)
  assert.ok(!(await admin.data()).access.permissions.includes('operations.technical'))
})

test('contratos simultâneos mantêm franquias independentes e o plano ilimitado só acumula consumo', async (t) => {
  const { admin, imported, action, tech, read, store } = await setup(t)
  const unlimited = await imported({
    name: 'Suporte sem franquia',
    mode: 'Recorrente',
    minutes: null,
    visits: null,
    indefinite: true,
    end: '',
    renewal: 'Sem renovação',
  })
  const limited = await imported({ name: 'Visita mensal', visits: 1, minutes: 60 })
  const oneTime = await imported({ name: 'Projeto pontual', mode: 'Avulso', interval: 'Única' })
  await action(unlimited, 'hours.register', { qty: 900 }, undefined, tech)
  await action(unlimited, 'visits.register', { qty: 12 }, undefined, tech)
  await action(limited, 'hours.register', { qty: 61 }, 409, tech)
  await action(limited, 'visits.register', { qty: 1 }, undefined, tech)
  const current = await read(unlimited, tech)
  assert.equal(current.hours?.balance, null)
  assert.equal(current.hours?.used, 900)
  assert.equal(current.visits?.balance, null)
  assert.equal(current.visits?.used, 12)
  assert.equal((await read(limited)).hours?.balance, 60)
  assert.equal((await read(limited)).visits?.balance, 0)
  runDue(store, today, true)
  runDue(store, today, true)
  assert.equal((await read(oneTime)).invoices?.length, 0)
  const rows = await admin.send('/financial/receivables')
  assert.deepEqual(rows.map((v: { contractId: number }) => v.contractId).sort(), [unlimited, limited])
})

test('ativação programada revalida o cliente e retoma no mesmo dia após regularização', async (t) => {
  const { imported, store, admin, companyId, read } = await setup(t)
  const day = daysAfter(today, 3)
  const id = await imported({ start: day })
  const company = (await admin.data()).companies.find((v) => v.id === companyId)!
  const status = (status: string) =>
    admin.send('/companies/' + companyId, { name: company.name, status }, 'PUT')
  await status('Suspenso')
  const result = runDue(store, day)
  assert.equal(result.find((v) => v.job === 'automation.activate')?.errors, 1)
  assert.equal((await read(id)).state, 'Aguardando início')
  assert.equal((await admin.send('/financial/receivables')).length, 0)
  await status('Ativo')
  runDue(store, day)
  assert.equal((await read(id)).state, 'Ativo')
  assert.equal((await admin.send('/financial/receivables')).length, 1)
  assert.deepEqual(runDue(store, day), [])
})
