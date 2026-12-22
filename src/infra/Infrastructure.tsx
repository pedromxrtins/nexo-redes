import { useState } from 'react'
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Building2,
  CheckCircle2,
  ChevronRight,
  CloudOff,
  Download,
  MapPin,
  Monitor,
  Network,
  PlugZap,
  RadioTower,
  RefreshCw,
  Siren,
} from 'lucide-react'
import {
  type Activity as Audit,
  type Agent,
  type EventRow,
  type Incident,
  type JobView,
  type Link,
  type Network as IPNetwork,
  type NodeView,
  type Overview,
} from '../../shared/infra.ts'
import { Button, Empty, Heading, More, Paginate, RecordTable, Select, Surface } from '../ui.tsx'
import { usePortal } from '../portal.tsx'
import { Tabs, SummaryCards, useCan, useRemote, Wait, type Tab } from '../business/ui.tsx'
import { Agents, PairModal } from './Agents.tsx'
import { AuditLog, Events, IncidentList, Jobs } from './Operations.tsx'
import { Addresses, Providers, Topology } from './Network.tsx'
import { Detail, Devices } from './Devices.tsx'
import {
  Entity,
  ExportModal,
  Health,
  Period,
  RefreshOnUpdate,
  fmt,
  type Panel,
  type Scope,
} from './common.tsx'
import './monitor.css'

const noun = (n: number, s: string, pl: string) => fmt(n) + ' ' + (n === 1 ? s : pl)
function Onboarding({ scope, move }: Panel) {
  const p = usePortal(),
    can = useCan()
  const pair = can('infra.agents.view', 'infra.agents.pair')
  const ready = p.units.length > 0
  return (
    <div className="nd-onboard">
      <div className="nd-art" aria-hidden="true">
        <span>
          <RadioTower size={30} />
        </span>
        <span>
          <Network size={22} />
        </span>
        <span>
          <Monitor size={21} />
        </span>
      </div>
      <div>
        <h2>{ready ? 'Conecte a primeira instalação' : 'Comece pelo cadastro da unidade'}</h2>
        <p>
          {ready
            ? 'Cada agente pertence a uma unidade. O primeiro sinal confirma a conexão e inicia o histórico do equipamento.'
            : 'Cadastre o cliente e a unidade para gerar um código de instalação e acompanhar as primeiras leituras.'}
        </p>
        <div className="nd-row">
          {ready && pair && (
            <Button icon={PlugZap} onClick={() => p.show(<PairModal unitId={scope.unit} />)}>
              Parear agente
            </Button>
          )}
          {!ready && can('clients.view') && (
            <Button icon={ArrowRight} onClick={() => p.go('companies')}>
              Abrir clientes
            </Button>
          )}
          {can('infra.agents.view') && (
            <Button variant="secondary" onClick={() => move({ tab: 'agentes' })}>
              Ver agentes
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}
function Central(panel: Panel) {
  const { feed, move, open } = panel,
    p = usePortal(),
    can = useCan()
  const units = feed.overview.units
  const { severity: level, setSeverity: choose } = panel
  const count = (field: Exclude<keyof Overview['units'][number], 'unitId'>) =>
    units.reduce((n, v) => n + v[field], 0)
  const affected = units
    .filter((v) => v.total || v.agents || v.alerts)
    .sort((a, b) => b.alerts - a.alerts || b.down - a.down || b.offline - a.offline || b.total - a.total)
  const incidents = feed.incidents.filter((v) => !v.closedAt && (!level || v.level === level))
  const activeUnits = affected.filter((v) => v.agents > 0)
  const total = count('total'),
    measured = count('up') + count('down') + count('degraded'),
    alerts = level ? incidents.length : count('alerts')
  const links = feed.nodes.filter((n) => n.family === 'link')
  const visible = can('infra.events.view')
  if (!affected.length) return <Onboarding {...panel} />
  return (
    <div className="nd-stack">
      <SummaryCards
        items={[
          [
            'Unidades conectadas',
            activeUnits.filter((v) => v.offline + v.waiting < v.agents).length +
              ' / ' +
              activeUnits.length,
            RadioTower,
            noun(count('agents'), 'agente pareado', 'agentes pareados'),
          ],
          ['Equipamentos e sensores', fmt(total), Monitor, fmt(measured) + ' com estado conhecido'],
          [
            'Disponíveis',
            fmt(count('up')),
            CheckCircle2,
            fmt(count('stale') + count('unknown')) + ' sem leitura atual',
            'green',
          ],
          visible
            ? [
                level ? 'Abertos · ' + level : 'Incidentes abertos',
                fmt(alerts),
                Siren,
                noun(count('offline'), 'agente sem sinal', 'agentes sem sinal'),
                alerts ? 'red' : 'green',
              ]
            : [
                'Sem comunicação',
                fmt(count('offline')),
                CloudOff,
                'Agentes sem sinal recente',
                count('offline') ? 'red' : 'green',
              ],
        ]}
      />
      <div className={visible ? 'nd-split' : 'nd-stack'}>
        <Surface title="Saúde das unidades" subtitle="Situação da última leitura de cada sensor.">
          <Paginate
            items={affected}
            limit={7}
            render={(rows) => (
              <div className="nd-units">
                {rows.map((v) => {
                  const missing = v.stale + v.unknown
                  const name = p.company(v.unitId)?.name || 'Cliente'
                  const issues = v.down + v.degraded + v.offline
                  return (
                    <button
                      key={v.unitId}
                      onClick={() =>
                        move({
                          unit: v.unitId,
                          company: p.unit(v.unitId)?.companyId || 0,
                          tab: can('infra.devices.view')
                            ? 'equipamentos'
                            : can('infra.agents.view')
                              ? 'agentes'
                              : 'central',
                        })
                      }
                    >
                      <div className="nd-row nd-between">
                        <span>
                          <strong>{name}</strong> · {p.unit(v.unitId)?.name}
                        </span>
                        <span className="nd-row">
                          <small>{noun(v.total, 'sensor', 'sensores')}</small>
                          <ChevronRight size={16} />
                        </span>
                      </div>
                      <div aria-hidden className="nd-track">
                        {[v.up, v.degraded, v.down, missing].map((n, i) => (
                          <span key={i} style={{ width: v.total ? (n * 100) / v.total + '%' : 0 }} />
                        ))}
                      </div>
                      <div className="nd-row nd-between">
                        <small className="nd-unit-count">
                          {noun(v.up, 'disponível', 'disponíveis')} · {v.degraded} em atenção ·{' '}
                          {noun(v.down, 'indisponível', 'indisponíveis')} · {missing} sem dados
                        </small>
                        {issues > 0 && <AlertTriangle size={15} color="#a2471c" />}
                      </div>
                    </button>
                  )
                })}
              </div>
            )}
          />
        </Surface>
        {visible && (
          <Surface
            title="Incidentes em aberto"
            tools={
              <Select
                label="Gravidade"
                value={level}
                onChange={choose}
                options={[['', 'Todas'], 'Crítico', 'Atenção']}
              />
            }
          >
            <IncidentList rows={incidents} nodes={feed.nodes} compact />
            <div className="nd-foot">
              <More onClick={() => move({ tab: 'eventos' })}>Ver eventos</More>
            </div>
          </Surface>
        )}
      </div>
      {!!links.length && can('infra.links.view') && (
        <Surface
          title="Links e contingência"
          tools={<More onClick={() => move({ tab: 'links' })}>Provedores</More>}
        >
          <Paginate
            items={links}
            limit={6}
            render={(part) => (
              <RecordTable
                columns={['Link', 'Disponibilidade', 'Rota atual', 'Latência', 'Perda', 'Jitter']}
              >
                {part.map((n) => {
                  const m = n.metrics,
                    active = n.stale || n.state === 'unknown' ? undefined : m.active
                  return (
                    <tr key={n.id}>
                      <td>
                        <Entity
                          title={n.name}
                          detail={p.company(n.unitId)?.name + ' · ' + p.unit(n.unitId)?.name}
                          onClick={() => open(n.id)}
                        />
                      </td>
                      <td>
                        <Health node={n} />
                      </td>
                      <td>{active === undefined ? 'Sem confirmação' : active ? 'Ativa' : 'Inativa'}</td>
                      {(['latency', 'loss', 'jitter'] as const).map((k) => (
                        <td key={k}>
                          {n.stale || m[k] === undefined
                            ? '—'
                            : fmt(m[k]!) + (k === 'loss' ? '%' : ' ms')}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </RecordTable>
            )}
          />
        </Surface>
      )}
    </div>
  )
}
function filters(v?: string): Scope {
  const [tab, company, unit, days, asset, archive] = (v || '').split('|')
  return {
    tab: tab || 'central',
    company: Number(company) || 0,
    unit: Number(unit) || 0,
    days: [1, 7, 30, 90].includes(+days) ? +days : 7,
    asset: +asset || 0,
    archive: tab === 'equipamentos' && Number.isSafeInteger(+archive) && +archive > 0 ? +archive : 0,
  }
}
export default function Infrastructure() {
  const p = usePortal(),
    can = useCan()
  const scope = filters(p.route.filter)
  const tabList: (Tab | false)[] = [
    ['central', 'Central'],
    can('infra.agents.view') && ['agentes', 'Agentes'],
    can('infra.devices.view') && ['equipamentos', 'Equipamentos'],
    can('infra.devices.view') && ['topologia', 'Topologia'],
    can('infra.ipam.view', 'infra.devices.view') && ['enderecos', 'Endereços'],
    can('infra.links.view', 'infra.devices.view') && ['links', 'Links'],
    can('infra.events.view') && ['eventos', 'Eventos'],
    can('infra.actions.view') && ['operacoes', 'Operações'],
    can('infra.audit') && ['auditoria', 'Auditoria'],
  ]
  if (!tabList.some((row) => row && row[0] === scope.tab)) scope.tab = 'central'
  const { tab, days, company, unit } = scope
  const [level, choose] = useState({ tab, value: '' })
  const severity = level.tab === tab ? level.value : ''
  const [eventState, changeEventState] = useState({ tab: 'open', query: '' })
  const move: Panel['move'] = (patch, id) => {
    const next = { ...scope, ...patch }
    p.go(
      'monitor',
      id,
      [next.tab, next.company, next.unit, next.days, next.asset, next.archive || 0].join('|'),
    )
  }
  const open = (id: number) => move({}, id)
  const single = !!p.route.id
  function path(section: string, includeDays = false) {
    const query = new URLSearchParams()
    if (company) query.set('companyId', String(company))
    if (unit) query.set('unitId', String(unit))
    if (section === 'nodes' && scope.archive) query.set('archive', String(scope.archive))
    if (section === 'events') {
      if (tab === 'central' && !single) query.set('brief', '1')
      if (severity && !single) query.set('level', severity)
    }
    if (includeDays) query.set('days', String(days))
    return '/infra/' + section + (query.size ? '?' + query : '')
  }
  const overview = useRemote<Overview>(path('overview'))
  const viewAgents = can('infra.agents.view') && (tab === 'agentes' || single)
  const agents = useRemote<Agent[]>(viewAgents ? path('agents') : undefined)
  const devices = can('infra.devices.view')
  const nodes = useRemote<NodeView[]>(
    devices && (single || ['central', 'equipamentos', 'topologia', 'eventos', 'agentes'].includes(tab))
      ? path('nodes')
      : undefined,
  )
  const events = useRemote<{ events: EventRow[]; incidents: Incident[] }>(
    can('infra.events.view') && (single || tab === 'central' || tab === 'eventos')
      ? path('events', true)
      : undefined,
  )
  const links = useRemote<Link[]>(tab === 'links' ? path('links', true) : undefined)
  const nets = useRemote<IPNetwork[]>(
    ['enderecos', 'topologia'].includes(tab) && can('infra.ipam.view') ? path('networks') : undefined,
  )
  const jobs = useRemote<JobView[]>(tab === 'operacoes' ? path('jobs', true) : undefined)
  const audit = useRemote<Audit[]>(tab === 'auditoria' ? path('audit', true) : undefined)
  const loads = [overview, agents, nodes, events, links, nets, jobs, audit]
  const refresh = () => loads.forEach((v) => v.retry())
  const failure = loads.find((v) => v.error)?.error
  const pulse = <RefreshOnUpdate refresh={refresh} />
  if (!overview.data || loads.some((v) => v.loading) || failure)
    return (
      <>
        {pulse}
        <Wait retry={refresh} error={failure} />
      </>
    )
  const available = p.units.filter((u) => !company || u.companyId === company)
  const ids = new Set(available.filter((v) => !unit || v.id === unit).map((v) => v.id))
  function filtered<T extends { unitId: number }>(v?: T[]) {
    return v?.filter((r) => ids.has(r.unitId)) || []
  }
  const feed = {
    overview: { ...overview.data, units: filtered(overview.data.units) },
    agents: filtered(agents.data),
    nodes: filtered(nodes.data),
    links: filtered(links.data),
    networks: filtered(nets.data),
    jobs: filtered(jobs.data),
    incidents: filtered(events.data?.incidents),
    events: filtered(events.data?.events),
    audit: filtered(audit.data),
  }
  const panel: Panel = {
    eventState,
    changeEventState,
    scope,
    move,
    open,
    feed,
    severity,
    setSeverity: (value) => choose({ tab, value }),
  }
  const selected = feed.nodes.find((n) => n.id === p.route.id)
  if (single)
    return (
      <div className="nd nd-stack">
        {pulse}
        {selected ? (
          <Detail key={selected.id} panel={panel} node={selected} />
        ) : (
          <Surface>
            <Empty
              icon={Network}
              title="Equipamento indisponível"
              detail="Confira o filtro e as permissões desta unidade."
            >
              <Button onClick={() => p.go('monitor')}>Voltar à central</Button>
            </Empty>
          </Surface>
        )}
      </div>
    )
  const Pane =
    (
      {
        central: Central,
        agentes: Agents,
        equipamentos: Devices,
        topologia: Topology,
        links: Providers,
        enderecos: Addresses,
        eventos: Events,
        operacoes: Jobs,
        auditoria: AuditLog,
      } as Record<string, typeof Central>
    )[tab] || Central
  const hasTime = ['eventos', 'links', 'operacoes', 'auditoria'].includes(tab)
  const reportUnit = scope.unit || (available.length === 1 ? available[0].id : 0)
  return (
    <div className="nd nd-stack">
      {pulse}
      <Heading title="Monitoramento" subtitle="Agentes, equipamentos e incidentes por unidade.">
        {can('infra.reports', 'infra.devices.view') && (
          <Button
            icon={Download}
            variant="secondary"
            disabled={!p.units.length}
            onClick={() => p.show(<ExportModal unitId={reportUnit} days={days} />)}
          >
            Prontuário
          </Button>
        )}
        <Button
          icon={RefreshCw}
          variant="secondary"
          onClick={() => window.dispatchEvent(new Event('nexo-monitor'))}
        >
          Atualizar
        </Button>
      </Heading>
      <Tabs
        label="Monitoramento"
        active={tab}
        items={tabList}
        onPick={(v) => move({ tab: v, asset: 0, archive: 0 })}
      />
      <div className="nd-row nd-between nd-filters">
        <div className="nd-row nd-controls">
          <Select
            label="Filtrar cliente"
            icon={Building2}
            value={company}
            onChange={(v) => move({ company: +v, unit: 0, asset: 0, archive: 0 })}
            options={[[0, 'Todos os clientes'], ...p.companies.map((c) => [c.id, c.name] as const)]}
          />
          <Select
            label="Filtrar unidade"
            icon={MapPin}
            value={unit}
            onChange={(v) => move({ unit: +v, asset: 0, archive: 0 })}
            options={[
              [0, 'Todas as unidades'],
              ...available.map(
                (u) => [u.id, (company ? '' : p.company(u.id)?.name + ' · ') + u.name] as const,
              ),
            ]}
          />
          {hasTime && <Period days={days} pick={(days) => move({ days })} />}
          {(unit !== 0 || company !== 0) && (
            <Button variant="ghost" onClick={() => move({ unit: 0, company: 0, asset: 0, archive: 0 })}>
              Limpar filtros
            </Button>
          )}
        </div>
        <small className="nd-live">
          <Activity size={15} />
          Atualizado às {new Date(feed.overview.now).toLocaleTimeString('pt-BR')}
        </small>
      </div>
      <Pane {...panel} />
    </div>
  )
}
