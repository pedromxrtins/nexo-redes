import { ChevronRight, ReceiptText } from 'lucide-react'
import { money, numberFor } from '../../shared/contracts.ts'
import type { Receivable } from '../../shared/finance.ts'
import { brDate, usePortal } from '../portal.tsx'
import { Button, Empty, Paginate, RecordTable, Surface } from '../ui.tsx'
import { Status, Wait, useRemote } from '../business/ui.tsx'
export function invoiceCode(id: number) {
  return 'CR-' + String(id).padStart(5, '0')
}
export function InvoiceTable({ rows, compact = false }: { rows: Receivable[]; compact?: boolean }) {
  const p = usePortal()
  if (!rows.length)
    return (
      <Empty
        icon={ReceiptText}
        title="Nenhuma cobrança encontrada"
        detail="As contas a receber disponíveis vão aparecer aqui."
      />
    )
  return (
    <Paginate
      items={rows}
      render={(part) => (
        <RecordTable
          columns={[
            'Cobrança',
            ...(!compact ? ['Cliente'] : []),
            'Vencimento',
            'Total',
            'Saldo',
            'Situação',
            '',
          ]}
        >
          {part.map((r) => (
            <tr key={r.id} className="clickable" onClick={() => p.go('financial', r.id)}>
              <td>
                <button type="button" className="with-icon">
                  <span className="multiline">
                    <strong>{r.description}</strong>
                    <small>
                      {invoiceCode(r.id)} · {r.contractId ? numberFor(r.contractId) : r.kind}
                    </small>
                  </span>
                </button>
              </td>
              {!compact && <td>{p.companies.find((c) => c.id === r.companyId)?.name}</td>}
              <td>{brDate(r.due)}</td>
              <td>{money(r.original - r.discount + r.addition)}</td>
              <td>
                <strong>{money(r.balance)}</strong>
              </td>
              <td>
                <span className="multiline">
                  <Status value={r.status} />
                  {r.pendingDiscount && <small>Desconto pendente</small>}
                </span>
              </td>
              <td className="arrow-cell">
                <ChevronRight size={16} />
              </td>
            </tr>
          ))}
        </RecordTable>
      )}
    />
  )
}
export function LinkedInvoices({ companyId }: { companyId: number }) {
  const p = usePortal(),
    r = useRemote<Receivable[]>('/financial/receivables?company=' + companyId)
  return (
    <Surface
      title="Contas a receber"
      tools={
        <Button variant="secondary" onClick={() => p.go('financial', undefined, 'list:' + companyId)}>
          Abrir Financeiro
        </Button>
      }
    >
      {r.data ? <InvoiceTable rows={r.data} compact /> : <Wait {...r} />}
    </Surface>
  )
}
