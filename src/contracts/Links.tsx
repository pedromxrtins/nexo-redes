import { ChevronRight, FileSignature } from 'lucide-react'
import { money, numberFor } from '../../shared/contracts.ts'
import type { ContractRow } from '../../shared/views.ts'
import { usePortal, brDate } from '../portal.tsx'
import { Button, Empty, Paginate, RecordTable, Surface } from '../ui.tsx'
import { Status, Wait, useRemote, useCan } from '../business/ui.tsx'

export function ContractTable({
  rows,
  proposal = false,
  compact = false,
}: {
  rows: ContractRow[]
  proposal?: boolean
  compact?: boolean
}) {
  const p = usePortal(),
    can = useCan()
  const open = can(proposal ? 'contracts.proposals.view' : 'contracts.view')
  const prices = rows.some((r) => r.amount !== undefined)
  if (!rows.length)
    return (
      <Empty
        icon={FileSignature}
        title={proposal ? 'Nenhuma proposta encontrada' : 'Nenhum contrato encontrado'}
        detail="Os registros disponíveis vão aparecer nesta lista."
      />
    )
  return (
    <Paginate
      items={rows}
      render={(part) => (
        <RecordTable
          columns={[
            proposal ? 'Proposta' : 'Contrato',
            ...(!compact ? ['Cliente'] : []),
            'Vigência',
            'Situação',
            ...(prices ? ['Valor líquido'] : []),
            ...(open ? [''] : []),
          ]}
        >
          {part.map((r) => {
            const link = (
              <span className="multiline">
                <strong>{r.name}</strong>
                <small>
                  {numberFor(r.id, r.kind)} · v{r.version} · {r.mode}
                </small>
              </span>
            )
            return (
              <tr
                key={r.id}
                className={open ? 'clickable' : ''}
                onClick={
                  open ? () => p.go('contracts', r.id, proposal ? 'proposal' : undefined) : undefined
                }
              >
                <td>
                  {open ? (
                    <button type="button" className="with-icon">
                      {link}
                    </button>
                  ) : (
                    link
                  )}
                </td>
                {!compact && <td>{p.companies.find((c) => c.id === r.companyId)?.name}</td>}
                <td>
                  <span className="multiline">
                    {r.start ? brDate(r.start) : 'A definir'}
                    <small>
                      {r.indefinite ? 'Indeterminada' : r.end ? 'Até ' + brDate(r.end) : 'Sem data final'}
                    </small>
                  </span>
                </td>
                <td>
                  <Status value={r.state} />
                </td>
                {prices && <td>{r.amount === undefined ? '—' : money(r.amount - (r.discount || 0))}</td>}
                {open && (
                  <td className="arrow-cell">
                    <ChevronRight size={16} />
                  </td>
                )}
              </tr>
            )
          })}
        </RecordTable>
      )}
    />
  )
}
export function LinkedContracts({ companyId }: { companyId: number }) {
  const p = usePortal(),
    r = useRemote<ContractRow[]>('/contracts?company=' + companyId)
  return (
    <Surface
      title="Contratos vinculados"
      tools={
        <Button variant="secondary" onClick={() => p.go('contracts', undefined, 'list:' + companyId)}>
          Abrir Contratos
        </Button>
      }
    >
      {r.data ? <ContractTable rows={r.data} compact /> : <Wait {...r} />}
    </Surface>
  )
}
