import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, today } from './business.ts'
import { daysAfter, monthsAfter, recurringDue, termsSchema } from '../shared/contracts.ts'
import { runDue } from '../server/contracts/routines.ts'
import type { Receivable } from '../shared/finance.ts'

test('conta manual, desconto condicionado, pagamento parcial, comprovante, quitação, estorno e cancelamento', async (t) => {
  const { admin, tech, companyId, unitId, terms, bytes } = await setup(t)
  const ticket = await admin.send('/tickets', {
    unitId,
    title: 'Serviço realizado',
    description: 'Visita solicitada',
  })
  const root = '/financial/receivables'
  const input = {
    companyId,
    description: 'Suporte avulso',
    ticketId: ticket.id,
    serviceId: terms.services[0].serviceId,
    original: 13000,
    addition: 500,
    competence: today.slice(0, 7),
    issued: daysAfter(today, -7),
    due: daysAfter(today, -2),
    method: 'PIX',
  }
  await admin.send(root, { ...input, discount: 1500 }, 'POST', 400)
  await admin.send(root, { ...input, companyId: 2 }, 'POST', 404)
  const { id } = await admin.send(root, input)
  const path = root + '/' + id
  await admin.send(path, { ...input, description: 'Atendimento avulso' }, 'PUT')
  const current = async () => (await admin.send(path)).invoice as Receivable
  assert.equal((await current()).status, 'Vencida')
  const stats = await admin.send('/financial/dashboard')
  assert.equal(stats.overdue, 13500)
  assert.deepEqual(stats.lateClients, [companyId])
  await admin.send(path + '/discounts', { cents: 1500, reason: 'Autorização comercial' })
  await admin.send(path + '/receipts', { day: today, cents: 3000, method: 'PIX' }, 'POST', 409)
  await admin.send(path + '/discounts/decision', { reason: 'Conferido' })
  assert.equal((await current()).balance, 12000)
  const first = await admin.send(path + '/receipts', { day: today, cents: 3000, method: 'PIX' })
  const proof = '/financial/receipts/' + first.id + '/proof'
  await admin.send(proof + '?name=pagamento.pdf', bytes)
  assert.ok(bytes.equals(Buffer.from(await (await admin.raw(proof)).arrayBuffer())))
  await tech.send(proof, undefined, 'GET', 403)
  await admin.send(path + '/receipts', { day: today, cents: 9001, method: 'PIX' }, 'POST', 400)
  const second = await admin.send(path + '/receipts', {
    day: today,
    cents: 9000,
    method: 'Transferência',
  })
  assert.equal((await current()).status, 'Paga')
  const report = await admin.send('/financial/reports')
  assert.equal(report.received, 12000)
  assert.equal(report.spot, 12000)
  assert.equal(report.outstanding, 0)
  await admin.send(path + '/cancel', { reason: 'Cancelamento' }, 'POST', 409)
  for (const r of [second, first])
    await admin.send('/financial/receipts/' + r.id + '/reverse', { reason: 'Estorno documentado' })
  await admin.send('/financial/receipts/' + first.id + '/reverse', { reason: 'Repetido' }, 'POST', 409)
  await admin.send(path + '/cancel', { reason: 'Cancelamento confirmado' })
  assert.equal((await current()).status, 'Cancelada')
  assert.equal((await current()).balance, 0)
  assert.equal((await admin.send('/financial/receipts')).length, 2)
  assert.ok((await admin.send(path)).history.length >= 9)
  assert.match(await (await admin.raw('/financial/export')).text(), /Atendimento avulso/)
})
test('vigência, cobrança em centavos, periodicidade, vencimento, projeção e preservação de pagamentos', async (t) => {
  const { admin, imported, read, store, terms } = await setup(t)
  const start = today
  const id = await imported({
    start,
    interval: 'Trimestral',
    discount: 3456,
    firstDue: daysAfter(start, 7),
  })
  const path = '/contracts/' + id + '/financial'
  const rows = await admin.send(path)
  assert.equal(rows.length, 1)
  assert.equal(rows[0].due, daysAfter(start, 7))
  assert.equal((await admin.send('/financial/dashboard')).mrr, 40000)
  const forecast = await admin.send('/contracts/' + id + '/forecast')
  assert.equal(forecast.future[2].projected, 120000)
  await admin.send('/financial/receivables/' + rows[0].id + '/receipts', {
    day: today,
    cents: 120000,
    method: 'PIX',
  })
  runDue(store, monthsAfter(start, 6), true)
  runDue(store, monthsAfter(start, 6), true)
  const after = (await read(id)).invoices!
  assert.equal(after.length, 3)
  assert.equal(after.find((r) => r.id === rows[0].id)?.paid, 120000)
  assert.equal(after[0].original, terms.amount)
  assert.match(await (await admin.raw(path + '/export')).text(), /Plano de suporte/)
  assert.equal(recurringDue(termsSchema.parse({ name: 'Teste', dueDay: 31 }), '2028-02-01'), '2028-02-29')
  assert.equal(recurringDue(termsSchema.parse({ name: 'Teste', dueDay: 5 }), '2027-01-31'), '2027-02-05')
})
for (const mode of ['Manter', 'Interromper', 'Proporcional'] as const)
  test('suspensão com cobrança ' + mode.toLowerCase() + ', sem apagar o histórico', async (t) => {
    const { imported, action, read, terms, store } = await setup(t)
    const id = await imported()
    const v = {
      description: 'Pausa solicitada',
      reason: 'Solicitação do cliente',
      effective: today,
      mode,
    }
    const s = await action(id, 'lifecycle.suspend.request', { change: v })
    await action(id, 'lifecycle.suspend.approve', { changeId: s.id })
    await action(id, 'lifecycle.suspend.execute', { changeId: s.id })
    const next = monthsAfter(today, 1)
    runDue(store, next, true)
    assert.equal((await read(id)).invoices?.length, mode === 'Manter' ? 2 : 1)
    assert.equal((await read(id)).invoices?.at(-1)?.original, terms.amount)
  })
