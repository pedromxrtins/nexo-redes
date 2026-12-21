import { useState } from 'react'
import {
  ArrowDownToLine,
  BadgeCheck,
  CalendarClock,
  ChartNoAxesCombined,
  CircleDollarSign,
  Clock3,
  FileCheck,
  Pencil,
  Plus,
  ReceiptText,
  Users,
  WalletCards,
} from 'lucide-react'
import { dateKey, protocol } from '../../shared/model.ts'
import { money, numberFor } from '../../shared/contracts.ts'
import type { Receivable, Receipt, FinancialStats, Movement } from '../../shared/finance.ts'
import { Button, Empty, Heading, Info, Paginate, SearchBox, Select, Surface } from '../ui.tsx'
import { usePortal, match, brDate, personName, stamp } from '../portal.tsx'
import {
  SummaryCards,
  InfoList,
  FileButton,
  Status,
  Tabs,
  Wait,
  useRemote,
  useCan,
  type Tab,
} from '../business/ui.tsx'
import { Correction, InvoiceForm, PaymentForm, ProofForm } from './Forms.tsx'
import { InvoiceTable, invoiceCode } from './Links.tsx'
import { Forecast } from './Forecast.tsx'
import './financial.css'

function Export({ month }: { month?: string }) {
  const can = useCan()
  return can('financial.reports.view', 'financial.reports.export', 'financial.receivables.view') ? (
    <FileButton
      name="Contas-a-receber.csv"
      path={'/financial/export' + (month ? '?month=' + month : '')}
      label={month ? 'Exportar mês' : 'Exportar todas'}
    />
  ) : null
}
function Overview({ month, report }: { month: string; report: boolean }) {
  const p = usePortal(),
    can = useCan()
  const result = useRemote<FinancialStats>(
    '/financial/' + (report ? 'reports' : 'dashboard') + '?month=' + month,
  )
  const data = result.data
  const rows = useRemote<Receivable[]>(
    report && can('financial.receivables.view') ? '/financial/receivables' : undefined,
  )
  if (!data) return <Wait {...result} />
  return (
    <>
      <SummaryCards
        items={[
          ['Receita recorrente', money(data.mrr), ChartNoAxesCombined, 'Mensal contratada', 'green'],
          ['Serviços avulsos', money(data.spot), ReceiptText, 'Competência ' + brDate(month)],
          ['Total previsto', money(data.expected), CalendarClock, 'Contas de ' + brDate(month)],
          [
            'Total recebido',
            money(data.received),
            ArrowDownToLine,
            'Pagamentos em ' + brDate(month),
            'green',
          ],
        ]}
      />
      <SummaryCards
        items={[
          ['A receber', money(data.outstanding), WalletCards, 'Saldo de todas as competências', 'blue'],
          [
            'Total vencido',
            money(data.overdue),
            Clock3,
            'Até ontem, em aberto',
            data.overdue ? 'red' : '',
          ],
          ['Clientes inadimplentes', data.lateClients.length, Users, 'Com saldo vencido'],
        ]}
      />
      <div className="biz-layout">
        <Forecast summary={data} />
        <Surface title="Clientes com atraso" subtitle="Todas as competências">
          {data.lateClients.length ? (
            data.lateClients.map((id) => (
              <div className="biz-line" key={id}>
                <div>
                  <strong>{p.companies.find((c) => c.id === id)?.name}</strong>
                </div>
                {can('financial.receivables.view') && (
                  <Button variant="ghost" onClick={() => p.go('financial', undefined, 'late:' + id)}>
                    Ver vencidas
                  </Button>
                )}
              </div>
            ))
          ) : (
            <Empty
              icon={BadgeCheck}
              title="Sem clientes em atraso"
              detail="Não há saldos vencidos entre os clientes disponíveis."
            />
          )}
        </Surface>
      </div>
      {report && can('financial.receivables.view') && (
        <Surface title={'Contas de ' + brDate(month)} tools={<Export month={month} />}>
          {rows.data ? (
            <InvoiceTable rows={rows.data.filter((r) => r.competence === month)} />
          ) : (
            <Wait {...rows} />
          )}
        </Surface>
      )}
    </>
  )
}
function Payments({ list, invoice }: { list: Receipt[]; invoice?: Receivable }) {
  const p = usePortal(),
    can = useCan()
  if (!list.length)
    return (
      <Empty
        title="Nenhum recebimento"
        icon={WalletCards}
        detail="Os pagamentos totais e parciais serão exibidos aqui."
      />
    )
  return (
    <Paginate
      items={list}
      render={(rows) =>
        rows.map((r) => (
          <div className="biz-line" key={r.id}>
            <FileCheck size={19} />
            <div>
              <strong>
                {money(r.cents)} · {r.method}
              </strong>
              {!invoice && (
                <small>
                  {p.companies.find((c) => c.id === r.companyId)?.name} · {invoiceCode(r.receivableId)}
                </small>
              )}
              <small>
                {brDate(r.day)} · {personName(p.person(r.userId))}
                {r.notes ? ' · ' + r.notes : ''}
              </small>
              {r.reversedAt && (
                <small>
                  Estorno em {stamp(r.reversedAt)} por {personName(p.person(r.reversedBy))} · {r.reason}
                </small>
              )}
            </div>
            <Status value={r.reversedAt ? 'Estornado' : 'Pago'} />
            <div className="actions">
              {!invoice && can('financial.receivables.view') && (
                <Button variant="ghost" onClick={() => p.go('financial', r.receivableId)}>
                  Abrir cobrança
                </Button>
              )}
              {can('financial.receivables.view') &&
                (r.proofId ? (
                  <FileButton
                    label="Comprovante"
                    name=""
                    path={'/financial/receipts/' + r.id + '/proof'}
                  />
                ) : (
                  !r.reversedAt &&
                  can('financial.receipts.proof') && (
                    <Button variant="secondary" onClick={() => p.show(<ProofForm receipt={r} />)}>
                      Anexar comprovante
                    </Button>
                  )
                ))}
              {invoice &&
                !invoice.pendingDiscount &&
                !invoice.cancelled &&
                !r.reversedAt &&
                can('financial.receipts.reverse') && (
                  <Button
                    variant="quiet"
                    onClick={() => p.show(<Correction invoice={invoice} receipt={r} action="reverse" />)}
                  >
                    Estornar
                  </Button>
                )}
            </div>
          </div>
        ))
      }
    />
  )
}
function Invoice({ id }: { id: number }) {
  const p = usePortal(),
    can = useCan()
  const result = useRemote<{ invoice: Receivable; receipts?: Receipt[]; history?: Movement[] }>(
    '/financial/receivables/' + id,
  )
  if (!result.data) return <Wait {...result} />
  const { invoice: r, receipts, history } = result.data,
    discount = r.pendingDiscount
  const open = !r.cancelled && !discount
  const client = p.companies.find((c) => c.id === r.companyId)
  const linked = r.contractId && numberFor(r.contractId)
  return (
    <>
      <Heading
        title={r.description}
        subtitle={invoiceCode(r.id) + ' · ' + client?.name + ' · ' + r.kind}
        back={() => p.go('financial', undefined, 'list')}
      >
        {open &&
          r.kind === 'Avulsa' &&
          !r.discount &&
          !r.paid &&
          !receipts?.length &&
          can('financial.receivables.update') && (
            <Button icon={Pencil} variant="secondary" onClick={() => p.show(<InvoiceForm initial={r} />)}>
              Editar cobrança
            </Button>
          )}
        {open && r.balance > 0 && r.issued <= dateKey() && can('financial.receipts.register') && (
          <Button icon={CircleDollarSign} onClick={() => p.show(<PaymentForm invoice={r} />)}>
            Registrar recebimento
          </Button>
        )}
      </Heading>
      <SummaryCards
        items={[
          ['Valor original', money(r.original), ReceiptText],
          ['Total líquido', money(r.original + r.addition - r.discount), WalletCards],
          ['Recebido', money(r.paid), ArrowDownToLine, undefined, 'green'],
          [
            'Saldo pendente',
            money(r.balance),
            Clock3,
            'Vencimento em ' + brDate(r.due),
            r.status === 'Vencida' ? 'red' : 'blue',
          ],
        ]}
      />
      <Surface title="Dados da cobrança" tools={<Status value={r.status} />}>
        <InfoList
          items={[
            ['Cliente', client?.name],
            [
              'Contrato',
              r.contractId && can('contracts.view') ? (
                <button className="biz-link" onClick={() => p.go('contracts', r.contractId!)}>
                  {linked}
                </button>
              ) : (
                linked || 'Avulso'
              ),
            ],
            [
              'Chamado',
              r.ticketId && !can('operations.technical') ? (
                protocol(r.ticketId)
              ) : r.ticketId ? (
                <button className="biz-link" onClick={() => p.go('tickets', r.ticketId!)}>
                  {protocol(r.ticketId)}
                </button>
              ) : (
                ''
              ),
            ],
            ['Serviço', r.serviceId ? r.serviceName || '#' + r.serviceId : ''],
            ['Competência', brDate(r.competence)],
            ['Emissão', brDate(r.issued)],
            ['Vencimento', brDate(r.due)],
            ['Forma de pagamento', r.method],
            ['Descontos', money(r.discount)],
            ['Acréscimos', money(r.addition)],
          ]}
        />
        {r.notes && <p className="finance-note">{r.notes}</p>}
        {discount && (
          <div className="finance-discount">
            <Info tone="orange">
              Desconto de {money(discount.cents)} em análise. {discount.reason}
            </Info>
            {discount.canVote && can('financial.discounts.approve') && (
              <div className="biz-actions">
                <Button onClick={() => p.show(<Correction invoice={r} action="approve" />)}>
                  Aprovar desconto
                </Button>
                <Button
                  variant="secondary"
                  onClick={() => p.show(<Correction invoice={r} action="reject" />)}
                >
                  Reprovar desconto
                </Button>
              </div>
            )}
          </div>
        )}
        {open && (
          <div className="biz-actions biz-pad">
            {r.balance > 0 && can('financial.discounts.apply') && (
              <Button
                variant="secondary"
                onClick={() => p.show(<Correction invoice={r} action="request" />)}
              >
                Solicitar desconto
              </Button>
            )}
            {!r.paid && can('financial.receivables.cancel') && (
              <Button variant="quiet" onClick={() => p.show(<Correction invoice={r} action="cancel" />)}>
                Cancelar cobrança
              </Button>
            )}
          </div>
        )}
      </Surface>
      {receipts && (
        <Surface title="Recebimentos">
          <Payments list={receipts} invoice={r} />
        </Surface>
      )}
      {history && (
        <Surface title="Movimentações">
          {history.map((m) => (
            <div className="biz-line" key={m.id}>
              <div>
                <strong>{m.event}</strong>
                <small>
                  {stamp(m.at)} · {m.userId ? personName(p.person(m.userId)) : 'Serviço de rotinas'}
                  {m.detail ? ' · ' + m.detail : ''}
                </small>
              </div>
              <strong>{money(m.cents)}</strong>
            </div>
          ))}
        </Surface>
      )}
    </>
  )
}

function List({ payments, company, late }: { payments: boolean; company: number; late: boolean }) {
  const p = usePortal()
  const [q, search] = useState(''),
    [co, choose] = useState(company),
    [filter, set] = useState(late ? 'Vencida' : ''),
    [month, select] = useState('')
  const accounts = useRemote<Receivable[]>(!payments ? '/financial/receivables' : undefined)
  const receipts = useRemote<Receipt[]>(payments ? '/financial/receipts' : undefined)
  const name = (id: number) => p.companies.find((c) => c.id === id)?.name
  const inv = accounts.data?.filter(
    (r) =>
      (!co || r.companyId === co) &&
      (!filter || r.status === filter || (filter === 'Desconto pendente' && r.pendingDiscount)) &&
      (!month || r.competence === month) &&
      match(
        q,
        r.description,
        name(r.companyId),
        invoiceCode(r.id),
        r.contractId ? numberFor(r.contractId) : '',
        r.notes,
      ),
  )
  const received = receipts.data?.filter(
    (r) =>
      (!co || r.companyId === co) &&
      (!filter || (r.reversedAt ? 'Estornado' : 'Pago') === filter) &&
      (!month || r.day.startsWith(month)) &&
      match(q, r.notes, r.method, name(r.companyId), invoiceCode(r.receivableId)),
  )
  const key = [co, q, filter, month].join('|')
  return (
    <Surface
      title={payments ? 'Recebimentos' : 'Contas a receber'}
      tools={!payments && <Export month={month} />}
    >
      <div className="toolbar">
        <SearchBox
          value={q}
          set={search}
          placeholder={
            payments ? 'Buscar conta, cliente ou forma' : 'Buscar descrição, número ou cliente'
          }
        />
        <Select
          label="Filtrar cliente"
          value={co}
          onChange={(v) => choose(+v)}
          options={[[0, 'Todos os clientes'], ...p.companies.map((c) => [c.id, c.name] as const)]}
        />
        <Select
          label="Situação"
          value={filter}
          onChange={set}
          options={[
            ['', 'Todas as situações'],
            ...(payments
              ? ['Pago', 'Estornado']
              : ['Em aberto', 'Vencida', 'Parcial', 'Paga', 'Cancelada', 'Desconto pendente']),
          ]}
        />
        <div className="finance-period">
          <input
            type="month"
            aria-label={payments ? 'Mês do recebimento' : 'Competência'}
            value={month}
            onChange={(e) => select(e.target.value)}
          />
          {month && (
            <Button variant="ghost" onClick={() => select('')}>
              Limpar mês
            </Button>
          )}
        </div>
      </div>
      {payments ? (
        received ? (
          <Payments list={received} key={key} />
        ) : (
          <Wait {...receipts} />
        )
      ) : inv ? (
        <InvoiceTable rows={inv} key={key} />
      ) : (
        <Wait {...accounts} />
      )}
    </Surface>
  )
}
export default function Financial() {
  const p = usePortal(),
    can = useCan()
  const [month, set] = useState(dateKey().slice(0, 7))
  const [section, ref] = p.route.filter?.split(':') || []
  const tabs = (
    [
      can('financial.dashboard.view') && ['dashboard', 'Painel financeiro'],
      can('financial.receivables.view') && ['list', 'Contas a receber'],
      can('financial.receipts.view') && ['receipts', 'Recebimentos'],
      can('financial.reports.view') && ['reports', 'Relatórios'],
    ] as (Tab | false)[]
  ).filter((v): v is Tab => !!v)
  const active = tabs.find((t) => t[0] === (section === 'late' ? 'list' : section))?.[0] || tabs[0]?.[0]
  if (p.route.id && can('financial.receivables.view')) return <Invoice id={p.route.id} />
  const co = p.companies.some((c) => c.id === +ref) ? +ref : 0
  const panel = active === 'dashboard' || active === 'reports'
  return (
    <>
      <Heading title="Financeiro" subtitle="Cobranças, recebimentos e previsão de receita.">
        {panel && (
          <label className="finance-period">
            <input
              type="month"
              aria-label="Mês de referência"
              value={month}
              onChange={(e) => set(e.target.value || dateKey().slice(0, 7))}
            />
          </label>
        )}
        {can('financial.receivables.create') && (
          <Button icon={Plus} onClick={() => p.show(<InvoiceForm client={co} />)}>
            Nova cobrança
          </Button>
        )}
      </Heading>
      {active ? (
        <>
          <Tabs items={tabs} active={active} onPick={(v) => p.go('financial', undefined, v)} />
          {panel ? (
            <Overview month={month} report={active === 'reports'} />
          ) : (
            <List
              key={p.route.filter}
              payments={active === 'receipts'}
              company={co}
              late={section === 'late'}
            />
          )}
        </>
      ) : (
        <Empty title="Sem consultas liberadas" detail="Seu acesso não inclui consultas financeiras." />
      )}
    </>
  )
}
