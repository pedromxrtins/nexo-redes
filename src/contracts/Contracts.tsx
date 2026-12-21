import { useState } from 'react'
import {
  AlertCircle,
  ArrowDownRight,
  Bell,
  CalendarClock,
  ChartNoAxesCombined,
  ChevronRight,
  CircleCheckBig,
  FileSignature,
  Plus,
  Repeat2,
  Timer,
  WalletCards,
} from 'lucide-react'
import {
  states,
  reviewNames,
  numberFor,
  money,
  daysAfter,
  type CatalogKind,
} from '../../shared/contracts.ts'
import { dateKey } from '../../shared/model.ts'
import type { Options, Summary, ContractRow } from '../../shared/views.ts'
import { Button, Empty, Heading, Paginate, SearchBox, Select, Surface } from '../ui.tsx'
import { brDate, match, usePortal } from '../portal.tsx'
import {
  FileButton,
  Status,
  SummaryCards,
  Tabs,
  Wait,
  useCan,
  useRemote,
  type Tab,
} from '../business/ui.tsx'
import { ContractForm } from './Editor.tsx'
import { ContractTable } from './Links.tsx'
import { Catalog, SpotList } from './Catalog.tsx'
import { Configuration, Routines } from './Settings.tsx'
import { Detail } from './Detail.tsx'
import './contracts.css'

function Dashboard({ options }: { options: Options }) {
  const p = usePortal(),
    can = useCan()
  const result = useRemote<Summary>('/contracts/dashboard')
  const d = result.data
  if (!d) return <Wait {...result} />
  const all = can('contracts.list')
  return (
    <>
      <SummaryCards
        items={[
          [
            'Contratos ativos',
            d.states.Ativo || 0,
            CircleCheckBig,
            d.count + ' contratos no total',
            'green',
          ],
          [
            'Próximos do vencimento',
            d.expiring,
            CalendarClock,
            'Nos próximos 30 dias',
            d.expiring ? 'red' : '',
          ],
          ['Próximos do reajuste', d.adjusting, Timer, 'Nos próximos 30 dias'],
          [
            'Taxa de renovação',
            d.renewalRate.toLocaleString('pt-BR') + '%',
            Repeat2,
            'Períodos concluídos',
            'blue',
          ],
        ]}
      />
      {d.monthly !== undefined && (
        <SummaryCards
          items={[
            ['Receita mensal contratada', money(d.monthly), WalletCards, 'Recorrência ativa', 'green'],
            ['Receita anualizada', money(d.annual!), ChartNoAxesCombined, 'Projeção de 12 meses'],
            ['Receita mensal perdida', money(d.lost!), ArrowDownRight, 'Contratos encerrados'],
          ]}
        />
      )}
      <div className="biz-layout">
        <Surface title="Ciclo contratual" subtitle="Distribuição por situação">
          <div className="contract-count">
            {states.map((state) => {
              const count = d.states[state] || 0
              return (
                <button
                  key={state}
                  type="button"
                  onClick={() => p.go('contracts', undefined, 'state:' + state)}
                  disabled={!all}
                >
                  <Status value={state} />
                  <div aria-hidden="true">
                    <i style={{ width: (d.count ? (count / d.count) * 100 : 0) + '%' }} />
                  </div>
                  <strong>{count}</strong>
                  {all && <ChevronRight size={15} />}
                </button>
              )
            })}
          </div>
        </Surface>
        <div className="stack">
          {d.decisions.length > 0 && (
            <Surface title="Minhas aprovações" subtitle="Decisões disponíveis para a sua conta">
              <Paginate
                items={d.decisions}
                limit={4}
                render={(rows) =>
                  rows.map((item) => (
                    <div className="biz-line" key={item.id}>
                      <FileSignature size={18} />
                      <div>
                        <strong>
                          {reviewNames[item.category]} · {item.name}
                        </strong>
                        <small>
                          {numberFor(item.recordId, item.kind)}
                          {item.changeId ? ' · Solicitação #' + item.changeId : ''} ·{' '}
                          {brDate(dateKey(item.at))}
                        </small>
                      </div>
                      <Button
                        variant="ghost"
                        onClick={() =>
                          p.go(
                            'contracts',
                            item.recordId,
                            item.kind === 'proposal' ? 'proposal' : item.changeId ? 'changes' : undefined,
                          )
                        }
                      >
                        Analisar
                      </Button>
                    </div>
                  ))
                }
              />
            </Surface>
          )}
          {all && (
            <Surface title="Prazos dos próximos 30 dias">
              <div className="biz-line">
                <CalendarClock size={19} />
                <div>
                  <strong>Vigências a terminar</strong>
                  <small>{d.expiring} contratos</small>
                </div>
                <Button variant="ghost" onClick={() => p.go('contracts', undefined, 'ending')}>
                  Conferir prazos
                </Button>
              </div>
              {can('contracts.commercial.view') && (
                <div className="biz-line">
                  <AlertCircle size={19} />
                  <div>
                    <strong>Datas-base de reajuste</strong>
                    <small>{d.adjusting} contratos</small>
                  </div>
                  <Button variant="ghost" onClick={() => p.go('contracts', undefined, 'adjusting')}>
                    Ver reajustes
                  </Button>
                </div>
              )}
            </Surface>
          )}
          {options.notices && (
            <Surface title="Avisos" subtitle="Contratos e propostas no seu escopo">
              {options.notices.length ? (
                <Paginate
                  items={options.notices}
                  limit={5}
                  render={(rows) =>
                    rows.map((n, i) => (
                      <div className="biz-line" key={i}>
                        <Bell size={17} />
                        <div>
                          <strong>{n.message}</strong>
                          <small>{brDate(n.day)}</small>
                        </div>
                        {can(n.proposal ? 'contracts.proposals.view' : 'contracts.view') && (
                          <Button
                            variant="ghost"
                            onClick={() =>
                              p.go('contracts', n.contractId, n.proposal ? 'proposal' : undefined)
                            }
                          >
                            Abrir
                          </Button>
                        )}
                      </div>
                    ))
                  }
                />
              ) : (
                <Empty
                  icon={Bell}
                  title="Sem avisos"
                  detail="Os avisos serão exibidos conforme os prazos configurados."
                />
              )}
            </Surface>
          )}
        </div>
      </div>
    </>
  )
}
function Records({
  proposal,
  company,
  scope,
  value,
}: {
  proposal: boolean
  company: number
  scope: string
  value: string
}) {
  const p = usePortal(),
    can = useCan()
  const [q, search] = useState(''),
    [cid, choose] = useState(company)
  const [state, set] = useState(
    scope === 'state' ? value : scope === 'ending' || scope === 'adjusting' ? scope : '',
  )
  const path = (proposal ? '/proposals' : '/contracts') + (cid ? '?company=' + cid : '')
  const result = useRemote<ContractRow[]>(path)
  const today = dateKey(),
    limit = daysAfter(today, 30)
  const filtered = result.data?.filter((r) => {
    const date = state === 'ending' ? r.end : r.nextAdjustment
    const status =
      state === 'ending' || state === 'adjusting'
        ? ['Ativo', 'Suspenso'].includes(r.state) && date && date >= today && date <= limit
        : !state || r.state === state
    return (
      status &&
      match(
        q,
        numberFor(r.id, r.kind),
        r.name,
        r.mode,
        p.companies.find((c) => c.id === r.companyId)?.name,
      )
    )
  })
  return (
    <Surface
      title={proposal ? 'Propostas comerciais' : 'Lista de contratos'}
      tools={
        !proposal &&
        can('contracts.export') && (
          <FileButton
            path={'/contracts/export' + (cid ? '?company=' + cid : '')}
            name="Contratos.csv"
            label={cid ? 'Exportar cliente' : 'Exportar contratos'}
          />
        )
      }
    >
      <div className="toolbar">
        <SearchBox value={q} set={search} placeholder="Buscar por número, nome ou cliente" />
        <Select
          label="Filtrar cliente"
          value={cid}
          onChange={(v) => choose(+v)}
          options={[[0, 'Todos os clientes'], ...p.companies.map((c) => [c.id, c.name] as const)]}
        />
        <Select
          label="Filtrar situação"
          value={state}
          onChange={set}
          options={[
            ['', 'Todas as situações'],
            ...(proposal
              ? [
                  'Rascunho',
                  'Em negociação',
                  'Aguardando aprovação',
                  'Aprovada',
                  'Enviada',
                  'Convertida',
                  'Cancelado',
                ]
              : [
                  ...states,
                  ['ending', 'Vencem em até 30 dias'] as const,
                  ...(can('contracts.commercial.view')
                    ? [['adjusting', 'Reajuste em até 30 dias'] as const]
                    : []),
                ]),
          ]}
        />
      </div>
      {filtered ? (
        <ContractTable rows={filtered} proposal={proposal} key={[q, cid, state].join('|')} />
      ) : (
        <Wait {...result} />
      )}
    </Surface>
  )
}

export default function Contracts() {
  const p = usePortal(),
    can = useCan()
  const options = useRemote<Options>('/contracts/options')
  const [scope = '', value = ''] = p.route.filter?.split(':') || []
  const proposal = scope.startsWith('proposal')
  const co = p.companies.some((c) => c.id === +value) ? +value : 0
  const config = can('contracts.settings.view')
  const tabs = (
    [
      can('contracts.dashboard.view') && ['dashboard', 'Painel'],
      can('contracts.list') && ['list', 'Contratos'],
      can('contracts.proposals.list') && ['proposals', 'Propostas'],
      can('contracts.types.manage') && ['types', 'Tipos de contrato'],
      can('contracts.catalog.manage') && ['services', 'Catálogo de serviços'],
      can('contracts.pricing.view') && ['prices', 'Tabelas de preços'],
      can('contracts.pricing.view') && ['spot', 'Condições avulsas'],
      can('contracts.templates.manage') && ['templates', 'Modelos'],
      config && ['settings', 'Configurações'],
      !config &&
        p.access.unrestricted &&
        (can('contracts.routines.run') || can('contracts.audit.view')) && ['routines', 'Rotinas'],
    ] as (false | Tab)[]
  ).filter((v): v is Tab => !!v)
  const section = ['state', 'ending', 'adjusting'].includes(scope) ? 'list' : scope
  const active = tabs.find((t) => t[0] === section)?.[0] || tabs[0]?.[0]
  if (p.route.id) {
    if (!can(proposal ? 'contracts.proposals.view' : 'contracts.view'))
      return <Empty title="Registro indisponível" detail="Confira seu acesso ao registro." />
    return <Detail id={p.route.id} proposal={proposal} options={options.data || {}} />
  }
  return (
    <>
      <Heading
        title="Contratos"
        subtitle={
          p.access.external
            ? 'Contratos e propostas disponíveis para sua unidade.'
            : 'Propostas, vigências, serviços e condições comerciais.'
        }
      >
        {can('contracts.proposals.create') && (
          <Button
            icon={FileSignature}
            variant={active === 'proposals' ? 'primary' : 'secondary'}
            onClick={() => p.show(<ContractForm proposal client={co} />)}
          >
            Nova proposta
          </Button>
        )}
        {can('contracts.create') && (
          <Button
            icon={Plus}
            variant={active === 'proposals' ? 'secondary' : 'primary'}
            onClick={() => p.show(<ContractForm client={co} />)}
          >
            Novo contrato
          </Button>
        )}
      </Heading>
      {active ? (
        <Tabs
          items={tabs}
          active={active}
          onPick={(v) => p.go('contracts', undefined, v)}
          label="Seções de Contratos"
        />
      ) : (
        <Empty title="Sem consultas liberadas" detail="Seu acesso não inclui essas consultas." />
      )}
      {active === 'settings' ? (
        <Configuration />
      ) : active === 'routines' ? (
        <Routines />
      ) : active === 'list' || active === 'proposals' ? (
        <Records proposal={active === 'proposals'} company={co} scope={scope} value={value} />
      ) : !options.data ? (
        <Wait {...options} />
      ) : active === 'dashboard' ? (
        <Dashboard options={options.data} />
      ) : active === 'spot' ? (
        <SpotList options={options.data} />
      ) : (
        active && <Catalog kind={active as CatalogKind} options={options.data} />
      )}
    </>
  )
}
