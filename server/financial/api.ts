import { z } from 'zod'
import type { Register } from '../access/routes.ts'
import { need, scope, assertBusiness, assertVersion, type Context, can } from '../access/policy.ts'
import { requestReview, vote } from '../access/reviews.ts'
import { param } from '../validation.ts'
import { requireValue } from '../store.ts'
import type { Receipt, Receivable } from '../../shared/finance.ts'
import { deliverFile, storeFile } from '../core/files.ts'
import { companyFor, branchFor } from '../clients/service.ts'
import { spotTerms, linked, serviceAvailable, optionsForFinance } from '../contracts/service.ts'
import { movement, ledger, receivable, receipts, history, stats } from './ledger.ts'
import { invoiceInput, receiptInput, reasonInput, discountInput, decisionInput } from './validation.ts'
import { csv } from './service.ts'
function open(r: Receivable, revision?: number) {
  assertVersion(r.revision, revision)
  assertBusiness(!r.cancelled && !r.pendingDiscount, 'Cobrança cancelada ou com desconto pendente.')
}
function view(c: Context, id: number) {
  need(c, 'financial.receivables.view')
  return receivable(c, id)
}
function receipt(c: Context, id: number) {
  const row = requireValue(c.db.one<Receipt>('SELECT * FROM receipts WHERE id=?', id))
  const r = view(c, row.receivableId)
  return { row, r }
}
export function installFinance(route: Register) {
  route('get', '/financial', 'financial.access', (c) =>
    can(c, 'financial.receivables.create') || can(c, 'financial.receivables.update')
      ? optionsForFinance(c)
      : { contracts: [], services: [], spot: [] },
  )
  route('get', '/financial/dashboard', 'financial.dashboard.view', (c, req) =>
    stats(c, String(req.query.month || c.day.slice(0, 7))),
  )
  route('get', '/financial/receivables', 'financial.receivables.view', (c, req) => {
    const { contract, company } = z
      .strictObject({ contract: param.optional(), company: param.optional() })
      .parse(req.query)
    if (company) scope(c, company)
    return ledger(c, contract, company)
  })
  route('get', '/financial/receivables/:id', 'financial.receivables.view', (c, req) => {
    const invoice = receivable(c, param.parse(req.params.id))
    return {
      invoice,
      ...(can(c, 'financial.receipts.view')
        ? { receipts: receipts(c, [invoice]), history: history(c, invoice.id) }
        : {}),
    }
  })
  route('get', '/financial/receipts', 'financial.receipts.view', (c) => receipts(c, ledger(c)))
  for (const edit of [false, true])
    route(
      edit ? 'put' : 'post',
      '/financial/receivables' + (edit ? '/:id' : ''),
      edit ? 'financial.receivables.update' : 'financial.receivables.create',
      (c, req) => {
        const v = invoiceInput.parse(req.body),
          old = edit ? view(c, param.parse(req.params.id)) : undefined
        if (old) {
          open(old, v.revision)
          assertBusiness(
            old.kind === 'Avulsa' &&
              !old.paid &&
              !old.discount &&
              old.companyId === v.companyId &&
              !c.db.one('SELECT 1 FROM receipts WHERE receivableId=?', old.id),
            'Apenas cobranças avulsas sem recebimentos ou descontos podem ser editadas.',
          )
        }
        const co = companyFor(c, v.companyId)
        const contract = v.contractId ? requireValue(linked(c, v.contractId, co.id)) : undefined
        if (contract) {
          const current = requireValue(
            optionsForFinance(c).contracts.find((r) => r.id === contract.id),
            'O contrato ainda não entrou em execução.',
            400,
          )
          scope(c, co.id, current.units)
          c.contractId = contract.id
        }
        if (v.serviceId) requireValue(serviceAvailable(c, v.serviceId), 'Serviço indisponível.', 400)
        if (v.ticketId) {
          const t = requireValue(
            c.db.one<{ unitId: number }>('SELECT unitId FROM tickets WHERE id=?', v.ticketId),
          )
          branchFor(c, co.id, t.unitId)
          if (contract)
            assertBusiness(
              contract.units.includes(t.unitId),
              'Chamado de uma unidade sem cobertura.',
              400,
            )
        }
        const conditions = spotTerms(c.db, co.id)?.conditions
        if (!contract && conditions?.priorApproval)
          assertBusiness(v.approved, 'Confirme a aprovação do cliente.', 400)
        const values = [
          co.id,
          v.contractId,
          v.serviceId,
          v.ticketId,
          v.description,
          v.competence,
          v.issued,
          v.due,
          v.original,
          v.addition,
          v.method,
          v.notes,
          JSON.stringify(contract?.units || c.units || []),
        ]
        const id =
          old?.id ??
          c.db.add(
            `INSERT INTO receivables(companyId,contractId,serviceId,ticketId,description,competence,issued,due,original,addition,method,notes,units,discount,createdAt,createdBy,kind)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,0,?,?,'Avulsa')`,
            ...values,
            Date.now(),
            c.actorId,
          )
        if (old)
          c.db.run(
            'UPDATE receivables SET companyId=?,contractId=?,serviceId=?,ticketId=?,description=?,competence=?,issued=?,due=?,original=?,addition=?,method=?,notes=?,units=?,revision=revision+1 WHERE id=?',
            ...values,
            id,
          )
        movement(
          c,
          id,
          old ? 'Atualizou cobrança' : 'Emitiu cobrança manual',
          v.original + v.addition,
          v.approved ? 'Aprovação do cliente confirmada' : '',
        )
        c.previous = old
        c.following = { id, ...v }
        return { id }
      },
    )
  route('post', '/financial/receivables/:id/cancel', 'financial.receivables.cancel', (c, req) => {
    const r = view(c, param.parse(req.params.id)),
      v = reasonInput.parse(req.body)
    open(r, v.revision)
    assertBusiness(!r.paid, 'Estorne os recebimentos antes do cancelamento.')
    c.db.run('UPDATE receivables SET cancelled=1,revision=revision+1 WHERE id=?', r.id)
    movement(c, r.id, 'Cancelou cobrança', -r.balance, v.reason)
    c.previous = r
    c.following = { cancelled: true }
    c.reason = v.reason
  })
  route('post', '/financial/receivables/:id/receipts', 'financial.receipts.register', (c, req) => {
    const r = view(c, param.parse(req.params.id)),
      d = receiptInput.parse(req.body)
    open(r, d.revision)
    assertBusiness(
      d.day <= c.day && d.day >= r.issued,
      'O pagamento deve estar entre a emissão e hoje.',
      400,
    )
    assertBusiness(d.cents <= r.balance, 'O valor supera o saldo pendente.', 400)
    const id = c.db.add(
      'INSERT INTO receipts(receivableId,day,cents,method,notes,userId,at) VALUES(?,?,?,?,?,?,?)',
      r.id,
      d.day,
      d.cents,
      d.method,
      d.notes,
      c.actorId,
      Date.now(),
    )
    c.db.run('UPDATE receivables SET revision=revision+1 WHERE id=?', r.id)
    movement(
      c,
      r.id,
      d.cents === r.balance ? 'Quitou cobrança' : 'Registrou pagamento parcial',
      d.cents,
      d.notes,
      id,
    )
    c.previous = { balance: r.balance }
    c.following = { id, receivableId: r.id, ...d, balance: r.balance - d.cents }
    return { id }
  })
  route('post', '/financial/receipts/:id/reverse', 'financial.receipts.reverse', (c, req) => {
    need(c, 'financial.receipts.view')
    const { row, r } = receipt(c, param.parse(req.params.id)),
      d = reasonInput.parse(req.body)
    open(r, d.revision)
    assertBusiness(!row.reversedAt, 'Este recebimento já foi estornado.')
    c.db.run(
      'UPDATE receipts SET reversedAt=?,reversedBy=?,reason=? WHERE id=?',
      Date.now(),
      c.actorId,
      d.reason,
      row.id,
    )
    c.db.run('UPDATE receivables SET revision=revision+1 WHERE id=?', r.id)
    movement(c, r.id, 'Estornou recebimento', -row.cents, d.reason, row.id)
    c.previous = { balance: r.balance }
    c.following = { receiptId: row.id, balance: r.balance + row.cents }
    c.reason = d.reason
  })
  route('post', '/financial/receipts/:id/proof', 'financial.receipts.proof', (c, req) => {
    need(c, 'financial.receipts.view')
    const { row } = receipt(c, param.parse(req.params.id))
    assertBusiness(
      !row.reversedAt &&
        !c.db.one("SELECT 1 FROM business_files WHERE domain='receipt' AND ownerId=?", row.id),
      'Recebimento estornado ou comprovante já registrado.',
    )
    return storeFile(c, 'receipt', row.id, z.string().parse(req.query.name), req.body, 'Comprovante', {
      locked: true,
    })
  })
  route(
    'get',
    '/financial/receipts/:id/proof',
    'financial.receipts.view',
    (c, req, res) => {
      const { row } = receipt(c, param.parse(req.params.id))
      const file = requireValue(
        c.db.one<{ id: number }>(
          "SELECT id FROM business_files WHERE domain='receipt' AND ownerId=?",
          row.id,
        ),
      )
      deliverFile(c, res, 'receipt', row.id, file.id)
    },
    'audited',
  )
  route('post', '/financial/receivables/:id/discounts', 'financial.discounts.apply', (c, req) => {
    const r = view(c, param.parse(req.params.id)),
      d = discountInput.parse(req.body)
    open(r, d.revision)
    assertBusiness(d.cents <= r.balance, 'Desconto acima do saldo disponível.', 400)
    const id = c.db.add(
      "INSERT INTO financial_discounts(receivableId,cents,status,reason,userId,at) VALUES(?,?,'Pendente',?,?,?)",
      r.id,
      d.cents,
      d.reason,
      c.actorId,
      Date.now(),
    )
    c.db.run('UPDATE receivables SET revision=revision+1 WHERE id=?', r.id)
    c.reason = d.reason
    requestReview(c, 'financial:' + id, 'financial', c.actorId!, r.original, r.discount + d.cents)
    movement(c, r.id, 'Solicitou desconto', d.cents, d.reason)
    c.following = { id, receivableId: r.id, cents: d.cents }
    return { id }
  })
  route(
    'post',
    '/financial/receivables/:id/discounts/decision',
    'financial.discounts.approve',
    (c, req) => {
      const r = view(c, param.parse(req.params.id)),
        d = decisionInput.parse(req.body)
      assertVersion(r.revision, d.revision)
      const item = requireValue(r.pendingDiscount)
      c.reason = d.reason
      const done = vote(c, 'financial:' + item.id, 'financial', !d.reject)
      if (done) {
        c.db.run(
          'UPDATE financial_discounts SET status=? WHERE id=?',
          d.reject ? 'Reprovado' : 'Aplicado',
          item.id,
        )
        c.db.run(
          'UPDATE receivables SET discount=discount+?,revision=revision+1 WHERE id=?',
          d.reject ? 0 : item.cents,
          r.id,
        )
        movement(
          c,
          r.id,
          d.reject ? 'Reprovou desconto' : 'Aplicou desconto',
          d.reject ? 0 : -item.cents,
          d.reason,
        )
      }
      return { id: item.id, done }
    },
  )
  route('get', '/financial/reports', 'financial.reports.view', (c, req) => {
    const month = String(req.query.month || c.day.slice(0, 7))
    return stats(c, month)
  })
  route(
    'get',
    '/financial/export',
    'financial.reports.export',
    (c, req, res) => {
      need(c, 'financial.reports.view', 'financial.receivables.view')
      const { month } = z
        .strictObject({
          month: z
            .string()
            .regex(/^\d{4}-\d{2}$/)
            .optional(),
        })
        .parse(req.query)
      csv(
        res,
        ledger(c).filter((r) => !month || r.competence === month),
      )
    },
    'audited',
  )
}
