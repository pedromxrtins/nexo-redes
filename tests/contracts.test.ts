import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, checkPdf, today } from './business.ts'
import { daysAfter, monthsAfter, closure } from '../shared/contracts.ts'
import { runDue } from '../server/contracts/routines.ts'
import { nextPeriod } from '../server/contracts/validation.ts'
test('proposta versionada, negociação, aprovação, publicação, conversão, formalização e ativação', async (t) => {
  const { admin, client, other, action, read, draft, terms, signed, store } = await setup(t)
  const p = await draft({}, true)
  await action(p, 'proposals.convert', {}, 409)
  await action(p, 'proposals.negotiate')
  await action(p, 'proposals.update', { terms: { ...terms, conditions: 'Primeira negociação' } })
  assert.equal((await read(p, admin, true)).version, 1)
  await action(p, 'proposals.version', {
    terms: { ...terms, conditions: 'Segunda negociação', discount: 4500 },
  })
  await action(p, 'proposals.submit')
  await action(p, 'proposals.reject', { reason: 'Revisar o escopo' })
  await action(p, 'proposals.submit')
  await action(p, 'proposals.return', { reason: 'Incluir os anexos' })
  await action(p, 'proposals.submit')
  await action(p, 'proposals.approve')
  assert.equal((await read(p, admin, true)).state, 'Aguardando aprovação')
  await action(p, 'commercial.discount.approve', {}, undefined, admin, true)
  const offer = await read(p, admin, true)
  assert.equal(offer.state, 'Aprovada')
  assert.equal(offer.version, 2)
  assert.ok(offer.versions?.some((v) => v.terms.conditions === 'Primeira negociação'))
  await checkPdf(admin, '/proposals/' + p + '/actions/proposals.export', 'proposta')
  await client.send('/proposals/' + p, undefined, 'GET', 404)
  await action(p, 'proposals.send')
  assert.equal((await read(p, client, true)).terms.internal, undefined)
  assert.equal((await client.send('/proposals')).length, 1)
  await other.send('/proposals/' + p, undefined, 'GET', 404)
  const { id } = await action(p, 'proposals.convert')
  assert.equal((await read(id)).terms.discount, 4500)
  await action(p, 'proposals.convert', {}, 409)
  await action(id, 'lifecycle.activate', {}, 409)
  await action(id, 'formalization.submit', {}, 409)
  const template = await admin.send('/contracts/catalog/templates', {
    name: 'Suporte contínuo',
    description: 'Condições específicas do modelo de suporte.',
  })
  await action(id, 'formalization.prepare', {
    modelId: template.id,
    clauses: 'Cláusula complementar de homologação.',
  })
  await checkPdf(admin, '/contracts/' + id + '/actions/formalization.generate', 'contrato')
  await action(id, 'formalization.submit')
  await action(id, 'formalization.prepare', {}, 409)
  await action(id, 'formalization.generate', {}, 409)
  await action(id, 'formalization.submit', {}, 409)
  await action(id, 'formalization.signature.register', await signed(id))
  await action(id, 'formalization.signature.reject', { reason: 'Conferir a assinatura' })
  await checkPdf(admin, '/contracts/' + id + '/actions/formalization.generate', 'contrato-revisado')
  const files = (await read(id)).documents!.filter((f) => f.kind === 'Minuta')
  assert.equal(files[0].priorId, files[1].id)
  assert.equal(files[0].version, 2)
  await action(id, 'formalization.submit')
  await action(id, 'formalization.signature.register', await signed(id))
  await action(id, 'formalization.signature.validate')
  await action(id, 'lifecycle.activate')
  await action(id, 'lifecycle.activate', {}, 409)
  await action(id, 'delete_draft', {}, 409)
  await action(id, 'update_draft', { terms }, 409)
  assert.equal((await read(id)).state, 'Ativo')
  assert.equal((await read(id)).invoices?.[0].discount, 4500)
  assert.equal((await read(id)).terms.conditions, 'Segunda negociação')
  assert.equal((await read(id)).audit?.[0].result, 'Recusada')
  assert.equal((await read(id, client)).terms.internal, undefined)
  runDue(store, today, true)
  assert.equal((await read(id)).invoices?.length, 1)
})
test('contratação manual, rejeição, revisão, importação, cópia e cancelamento antes do início', async (t) => {
  const { admin, action, read, draft, terms, signed, companyId } = await setup(t)
  const id = await draft()
  await action(id, 'lifecycle.negotiate')
  await action(id, 'lifecycle.submit')
  await action(id, 'lifecycle.reject', { reason: 'Valor incorreto' })
  await action(id, 'update_draft', { terms: { ...terms, amount: 98000 } })
  await action(id, 'lifecycle.submit')
  await action(id, 'lifecycle.approve')
  await action(id, 'lifecycle.return', { reason: 'Revisão solicitada' })
  await action(id, 'lifecycle.cancel', { reason: 'Negociação encerrada' })
  assert.equal((await read(id)).state, 'Cancelado')
  const copy = await action(id, 'duplicate')
  assert.equal(copy.state, 'Rascunho')
  await action(copy.id, 'delete_draft')
  await admin.send('/contracts/' + copy.id, undefined, 'GET', 404)
  const empty = await admin.send('/contracts', { companyId, terms: { name: 'Sem serviços' } })
  await action(empty.id, 'lifecycle.negotiate')
  await action(empty.id, 'lifecycle.submit', {}, 409)
  const p = await draft({}, true)
  await action(p, 'proposals.cancel', { reason: 'Cliente desistiu' })
  const another = await draft()
  await action(another, 'formalization.import', {}, 400)
  const proof = await signed(another)
  await action(another, 'formalization.import', proof, 400)
  const co = (await admin.data()).companies.find((v) => v.id === companyId)!
  await admin.send('/companies/' + companyId, { name: co.name, status: 'Suspenso' }, 'PUT')
  await action(another, 'formalization.import', { ...proof, reason: 'Migração documentada' }, 409)
})
test('ativação programada, renovação automática, limites da vigência e idempotência das rotinas', async (t) => {
  const { imported, admin, read, action, store } = await setup(t)
  const start = daysAfter(today, 4),
    end = daysAfter(start, 30)
  const id = await imported({ start, end, renewal: 'Automática', renewalMonths: 1 })
  await action(id, 'lifecycle.schedule')
  assert.equal((await read(id)).state, 'Aguardando início')
  assert.equal((await admin.send('/financial/receivables')).length, 0)
  runDue(store, start)
  assert.equal((await read(id)).state, 'Ativo')
  assert.equal((await admin.send('/contracts/options')).notices.length, 1)
  assert.equal((await admin.send('/contracts/notices'))[0].contractId, id)
  assert.equal(runDue(store, start).length, 0)
  runDue(store, daysAfter(end, 1), true)
  runDue(store, daysAfter(end, 1), true)
  const active = await read(id)
  assert.equal(active.periods?.length, 2)
  assert.equal(active.periods?.[0].automatic, true)
  assert.equal(active.state, 'Ativo')
  assert.equal(new Set(active.invoices!.map((row) => row.competence)).size, active.invoices!.length)
  const other = await imported({ end: today, renewal: 'Sem renovação' })
  runDue(store, daysAfter(today, 1), true)
  assert.equal((await read(other)).state, 'Vencido')
  assert.ok((await read(other)).audit?.some((e) => e.origin === 'Automática'))
})
test('operação, SLA, limites, extras, aditivo, reajuste, suspensão, reativação e encerramento', async (t) => {
  const { admin, tech, action, read, imported, terms, unitId, upload, store } = await setup(t)
  const id = await imported()
  const ticket = await admin.send('/tickets', {
    title: 'Atendimento solicitado',
    description: 'Visita técnica',
    unitId,
  })
  const run = (k: string, d: object = {}, status?: number) => action(id, k, d, status)
  await run('tickets.link', { ticketId: ticket.id })
  await action(id, 'hours.register', { qty: 120, ticketId: ticket.id }, undefined, tech)
  await run('hours.register', { qty: 70 }, 409)
  await run('hours.adjust', { qty: -30, reason: 'Conferência do apontamento' })
  await run('visits.register', { qty: 2 })
  await run('visits.adjust', { qty: -1, reason: 'Uma visita cancelada' })
  const first = await read(id)
  assert.equal(first.hours?.balance, 90)
  assert.equal(first.visits?.balance, 1)
  assert.equal(first.tickets?.[0].met, true)
  const detail = { description: 'Necessidade adicional', effective: today, reason: 'A pedido do cliente' }
  const extra = await action(id, 'extra.request', { change: detail }, undefined, tech)
  await run('extra.approve', { changeId: extra.id })
  const newTerms = {
    ...terms,
    minutes: null,
    visits: null,
    slaMinutes: 240,
    assets: terms.assets.slice(1),
    amount: 145000,
  }
  const change = { ...detail, terms: newTerms }
  const { id: changeId } = await run('amendments.create', { change })
  await run('amendments.update', { changeId, change })
  await run('amendments.submit', { changeId })
  await run('amendments.approve', { changeId })
  await run('amendments.sign', { changeId, documentId: await upload(id), signedOn: today }, 400)
  await run('commercial.value.approve', { changeId })
  await run('amendments.sign', { changeId, documentId: await upload(id, 'Aditivo'), signedOn: today })
  await checkPdf(admin, '/contracts/' + id + '/actions/amendments.export', 'aditivo', { changeId })
  await run('amendments.apply', { changeId })
  await run('hours.register', { qty: 12000 })
  assert.equal((await read(id)).hours?.balance, null)
  assert.equal((await read(id)).tickets?.[0].slaMinutes, 120)
  const adjustment = { ...detail, index: 'IPCA', percent: 500 }
  const simulation = await run('adjustments.simulate', { change: adjustment })
  assert.equal(simulation.next, 152250)
  const adj = await run('adjustments.create', { change: adjustment })
  const args = { changeId: adj.id }
  await run('adjustments.update', { ...args, change: adjustment })
  await run('adjustments.submit', args)
  await run('adjustments.approve', args)
  await run('commercial.value.approve', args)
  await run('adjustments.apply', args)
  assert.equal((await read(id)).terms.amount, 152250)
  assert.equal((await read(id)).invoices![0].original, terms.amount)
  const suspended = await run('lifecycle.suspend.request', {
    change: { ...detail, mode: 'Interromper', returnDate: daysAfter(today, 1) },
  })
  await run('lifecycle.suspend.execute', { changeId: suspended.id }, 409)
  await run('lifecycle.suspend.approve', { changeId: suspended.id })
  await run('lifecycle.suspend.execute', { changeId: suspended.id })
  await run('hours.register', { qty: 1 }, 409)
  await run('lifecycle.reactivate.request', { change: detail }, 400)
  const back = await run('lifecycle.reactivate.request', { change: { ...detail, regularized: true } })
  await run('lifecycle.reactivate.approve', { changeId: back.id })
  await run('lifecycle.reactivate.execute', { changeId: back.id })
  const termination = await run('lifecycle.terminate.request', {
    change: {
      ...detail,
      requestedOn: today,
      documentId: await upload(id, 'Encerramento'),
      penalty: 15000,
      waive: true,
    },
  })
  const end = { changeId: termination.id }
  await run('lifecycle.terminate.approve', end)
  await run('commercial.penalty.waive', end)
  await run('lifecycle.terminate.execute', end, 409)
  await run('lifecycle.checklist', { ...end, checklist: closure.map((_, i) => i) })
  await run('lifecycle.terminate.execute', end)
  runDue(store, monthsAfter(today, 2), true)
  const closed = await read(id)
  assert.equal(closed.state, 'Encerrado')
  assert.equal(closed.invoices?.length, 1)
  assert.equal(closed.tickets?.length, 1)
  assert.ok(closed.documents?.length)
  assert.ok(closed.history!.length >= 20)
})
test('renovação negociada e assinada mantém os dois períodos do contrato', async (t) => {
  const { imported, action, read, upload, terms, store } = await setup(t)
  const initial = { ...terms, end: daysAfter(today, 2), renewal: 'Nova negociação' as const }
  const id = await imported(initial)
  const next = nextPeriod(initial)
  const detail = {
    description: 'Novo período',
    reason: 'Revisão anual',
    effective: next.start,
    terms: next,
  }
  const a = await action(id, 'renewals.create', { change: detail })
  const args = { changeId: a.id }
  await action(id, 'renewals.submit', args, 409)
  await action(id, 'renewals.negotiate', args)
  await action(id, 'renewals.update', { ...args, change: detail })
  await action(id, 'renewals.submit', args)
  await action(id, 'renewals.approve', args)
  await action(id, 'renewals.sign', {
    ...args,
    documentId: await upload(id, 'Renovação'),
    signedOn: today,
  })
  await action(id, 'renewals.execute', args, 409)
  runDue(store, next.start, true)
  const r = await read(id)
  assert.equal(r.state, 'Ativo')
  assert.equal(r.periods?.length, 2)
  assert.equal(r.terms.start, next.start)
})
test('mudança de valor em negociação exige decisão separada e preserva o aprovador principal', async (t) => {
  const { draft, terms, action, read, admin, tech, unitId, companyId } = await setup(t)
  await admin.send(
    '/access/users/2',
    { profiles: [2], companies: [companyId], units: [unitId], revision: 0 },
    'PUT',
  )
  for (const proposal of [true, false]) {
    const id = await draft({}, proposal)
    const run = (op: string, d: object = {}, account = admin) =>
      action(id, op, d, undefined, account, proposal)
    const prefix = proposal ? 'proposals.' : 'lifecycle.'
    await run(prefix + 'negotiate')
    await run(proposal ? 'proposals.update' : 'update_draft', { terms: { ...terms, amount: 135000 } })
    await run(prefix + 'submit')
    await run(prefix + 'approve', {}, tech)
    const current = await read(id, admin, proposal)
    assert.equal(current.state, 'Aguardando aprovação')
    assert.equal(current.reviews[0].category, 'value')
    await run('commercial.value.approve')
    const approved = await read(id, admin, proposal)
    assert.equal(approved.state, proposal ? 'Aprovada' : 'Aguardando assinatura')
    assert.equal(approved.formal?.approvedBy, 2)
  }
})

test('o valor negociado preserva os centavos, mostra o impacto e não fixa um índice para o ano seguinte', async (t) => {
  const { imported, action, read } = await setup(t)
  const id = await imported({ amount: 1000, discount: 0 })
  const change = {
    description: 'Ampliação da equipe',
    effective: today,
    reason: 'Valor aprovado na negociação',
    index: 'Valor negociado',
    negotiated: 37051,
  }
  const simulation = await action(id, 'adjustments.simulate', { change })
  assert.equal(simulation.next, 37051)
  assert.equal(simulation.percent, 360510)
  assert.equal(simulation.monthlyDifference, 36051)
  const adjustment = await action(id, 'adjustments.create', { change })
  const data = { changeId: adjustment.id }
  await action(id, 'adjustments.submit', data)
  await action(id, 'adjustments.approve', data)
  await action(id, 'adjustments.apply', data, 409)
  assert.equal((await read(id)).terms.amount, 1000)
  await action(id, 'commercial.value.approve', data)
  await action(id, 'adjustments.apply', data)
  const current = await read(id)
  assert.equal(current.terms.amount, 37051)
  assert.equal(current.terms.indexBps, 0)
  assert.equal(current.invoices?.[0].original, 1000)
})
