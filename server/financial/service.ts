import type { Response } from 'express'
import type { Receivable } from '../../shared/finance.ts'
import { exportCsv } from '../core/files.ts'
// Superfície de integração com Contratos. Os lançamentos continuam no domínio Financeiro.
export { issue, ledger, stats } from './ledger.ts'
export function csv(res: Response, rows: Receivable[]) {
  exportCsv(res, 'Contas-a-receber.csv', [
    [
      'Conta',
      'Cliente',
      'Contrato',
      'Competência',
      'Emissão',
      'Vencimento',
      'Descrição',
      'Original (centavos)',
      'Desconto (centavos)',
      'Acréscimo (centavos)',
      'Pago (centavos)',
      'Saldo (centavos)',
      'Situação',
    ],
    ...rows.map((r) => [
      r.id,
      r.companyId,
      r.contractId,
      r.competence,
      r.issued,
      r.due,
      r.description,
      r.original,
      r.discount,
      r.addition,
      r.paid,
      r.balance,
      r.status,
    ]),
  ])
}
