import { Requests } from './infra/Assistance.tsx'
import { allowed } from './business/ui.tsx'
import { useEffect, useRef, useState } from 'react'
import {
  ArrowUpRight,
  Building2,
  CalendarDays,
  ChartNoAxesCombined,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Clock3,
  Monitor,
  Plus,
  Ticket as TicketIcon,
  type LucideIcon,
} from 'lucide-react'
import { DAY, dateKey, type Ticket, type Priority } from '../shared/model.ts'
import { formatted, usePortal } from './portal.tsx'
import { Button, Empty, Heading, Info, More, Select, Surface, priorityColors } from './ui.tsx'
import { CompanyForm, RegistrationAction } from './Registration.tsx'
import { TicketForm, TicketsTable } from './Tickets.tsx'

function Metric({
  icon: Icon,
  tone,
  title,
  value,
  detail,
  open,
}: {
  icon: LucideIcon
  tone: string
  title: string
  value: number
  detail: string
  open: () => void
}) {
  return (
    <button type="button" className="metric surface" onClick={open}>
      <span className={'metric-icon ' + tone}>
        <Icon size={21} strokeWidth={1.9} />
      </span>
      <span className="metric-label">{title}</span>
      <strong>{value}</strong>
      <span className="metric-help">{detail}</span>
      <ArrowUpRight className="metric-link" size={15} />
    </button>
  )
}
const fmt = (s: string) => s.slice(8) + '/' + s.slice(5, 7)
type Bucket = { start: string; end: string; opened: number; resolved: number }
function buckets(tickets: Ticket[], days: number) {
  const count = days === 90 ? 15 : days === 30 ? 15 : days
  const step = days / count,
    now = Date.now()
  const groups: Bucket[] = Array.from({ length: count }, (_, i) => ({
    start: dateKey(now - DAY * (days - 1 - step * i)),
    end: dateKey(now - DAY * (days - step * (i + 1))),
    opened: 0,
    resolved: 0,
  }))
  for (const t of tickets) {
    const created = dateKey(t.createdAt)
    const g = groups.find((g) => g.start <= created && created <= g.end)
    if (g) g.opened++
    if (t.closedAt) {
      const closed = dateKey(t.closedAt),
        end = groups.find((g) => g.start <= closed && closed <= g.end)
      if (end) end.resolved++
    }
  }
  return groups
}
const chartSeries = [
  ['opened', 'Recebidos', '#6b58ea'],
  ['resolved', 'Resolvidos', '#20b69d'],
] as const
function TicketChart({ days, tickets }: { days: number; tickets: Ticket[] }) {
  const outer = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(570),
    [focus, setFocus] = useState<number | null>(null),
    [disabled, setDisabled] = useState('')
  useEffect(() => {
    const el = outer.current!
    const observer = new ResizeObserver(() => setWidth(Math.max(200, el.clientWidth)))
    observer.observe(el)
    return () => observer.disconnect()
  }, [])
  const points = buckets(tickets, days)
  const max = Math.max(4, ...points.flatMap((p) => [p.opened, p.resolved])),
    step = Math.ceil(max / 4)
  const left = 25,
    right = 17,
    top = 12,
    bottom = 187,
    dx = (width - left - right) / (points.length - 1)
  const x = (i: number) => left + i * dx,
    y = (value: number) => bottom - ((bottom - top) * value) / (step * 4)
  const skip = width < 465 ? 3 : days === 7 ? 1 : 2
  const selected = focus !== null && points[focus]
  const curve = (key: 'opened' | 'resolved') => {
    const ys = points.map((p) => y(p[key]))
    const slope = ys.map((n, i) => {
      if (i === 0) return ys[1] - n
      if (i === ys.length - 1) return n - ys[i - 1]
      const a = n - ys[i - 1],
        b = ys[i + 1] - n
      return a * b <= 0 ? 0 : (2 * a * b) / (a + b)
    })
    return ys
      .map((n, i) =>
        i === 0
          ? `M ${x(i)} ${n}`
          : `C ${x(i - 1) + dx * 0.39} ${ys[i - 1] + slope[i - 1] * 0.39}, ${x(i) - dx * 0.39} ${n - slope[i] * 0.39}, ${x(i)} ${n}`,
      )
      .join(' ')
  }
  return (
    <Surface
      className="trend-card"
      title="Fluxo de chamados"
      tools={
        <div className="chart-legend">
          {chartSeries.map(([key, label, color]) => (
            <button
              key={key}
              type="button"
              onClick={() => setDisabled(disabled === key ? '' : key)}
              aria-pressed={disabled !== key}
            >
              <i style={{ background: color }} />
              {label}
            </button>
          ))}
        </div>
      }
    >
      <div className="trend" ref={outer}>
        {points.some((p) => p.opened + p.resolved) ? (
          <>
            <svg
              className="trend-svg"
              preserveAspectRatio="none"
              viewBox={`0 0 ${width} 218`}
              role="img"
              aria-label={`Chamados nos últimos ${days} dias. ${points.reduce((a, v) => a + v.opened, 0)} recebidos e ${points.reduce((a, v) => a + v.resolved, 0)} resolvidos.`}
              onPointerMove={(e) => {
                const value = (e.clientX - e.currentTarget.getBoundingClientRect().left - left) / dx
                setFocus(Math.max(0, Math.min(points.length - 1, Math.round(value))))
              }}
              onPointerLeave={() => setFocus(null)}
            >
              <defs>
                {chartSeries.map(([key, , color]) => (
                  <linearGradient key={key} id={'fill-' + key} x1="0" x2="0" y1="0" y2="1">
                    <stop offset="0" stopColor={color} stopOpacity={key === 'opened' ? 0.17 : 0.09} />
                    <stop offset="1" stopColor={color} stopOpacity=".008" />
                  </linearGradient>
                ))}
              </defs>
              {[4, 3, 2, 1, 0].map((n) => (
                <g key={n}>
                  <line
                    x1={left}
                    x2={width - right + 4}
                    y1={y(n * step)}
                    y2={y(n * step)}
                    stroke="#e8ebf2"
                    strokeDasharray={n ? '4 4' : undefined}
                  />
                  <text x="2" y={y(n * step) + 4}>
                    {n * step}
                  </text>
                </g>
              ))}
              {points.map(
                (p, i) =>
                  ((i % skip === 0 && i <= points.length - 1 - Math.max(1, skip - 0.5)) ||
                    i === points.length - 1) && (
                    <text key={i} x={x(i)} y="211" textAnchor="middle">
                      {fmt(p.end)}
                    </text>
                  ),
              )}
              {[...chartSeries].reverse().map(
                ([key, , color]) =>
                  disabled !== key && (
                    <g key={key}>
                      <path
                        d={curve(key) + ` L ${x(points.length - 1)} ${bottom} L ${left} ${bottom} Z`}
                        fill={`url(#fill-${key})`}
                      />
                      <path
                        d={curve(key)}
                        stroke={color}
                        strokeLinecap="round"
                        fill="none"
                        strokeWidth="2.6"
                      />
                      {points.map((p, i) => (
                        <circle
                          key={i}
                          cx={x(i)}
                          cy={y(p[key])}
                          r={focus === i ? 5 : 3.2}
                          fill={color}
                          stroke="white"
                          strokeWidth="1.6"
                        />
                      ))}
                    </g>
                  ),
              )}
              {selected && (
                <line
                  x1={x(focus!)}
                  x2={x(focus!)}
                  y1={top}
                  y2={bottom}
                  stroke="#8891aa"
                  strokeDasharray="4 4"
                />
              )}
            </svg>
            {selected && (
              <div
                className="chart-float"
                style={{ left: Math.max(4, Math.min(width - 155, x(focus!) + 10)) }}
              >
                <b>
                  {selected.end === selected.start
                    ? fmt(selected.end)
                    : fmt(selected.start) + ' a ' + fmt(selected.end)}
                </b>
                {chartSeries.map(([key, title]) => (
                  <div key={key}>
                    {title} <strong>{selected[key]}</strong>
                  </div>
                ))}
              </div>
            )}
          </>
        ) : (
          <Empty
            icon={ChartNoAxesCombined}
            title="Sem movimentação"
            detail="Não houve chamados nesse período."
          />
        )}
      </div>
    </Surface>
  )
}
function PriorityChart({ tickets }: { tickets: Ticket[] }) {
  const p = usePortal()
  const [focus, setFocus] = useState<Priority>()
  const count = tickets.length
  let offset = 0
  const rows = (['Urgente', 'Alta', 'Média', 'Baixa'] as Priority[]).map((priority) => {
    const value = tickets.filter((t) => t.priority === priority).length
    const width = count ? (100 * value) / count : 0
    const row = { priority, value, color: priorityColors[priority], width, offset }
    offset += width
    return row
  })
  return (
    <Surface title="Chamados por prioridade" className="priority-card">
      <div className="breakdown">
        <div className="donut">
          <svg viewBox="0 0 164 164" aria-hidden>
            {!count && <circle cx="82" cy="82" r="68" fill="none" stroke="#eef0f5" strokeWidth="19" />}
            {rows.map(
              ({ priority, color, width, offset }) =>
                width > 0 && (
                  <circle
                    key={priority}
                    cx="82"
                    cy="82"
                    r="68"
                    pathLength="100"
                    fill="none"
                    stroke={color}
                    opacity={!focus || focus === priority ? 1 : 0.36}
                    strokeWidth={focus === priority ? 22 : 19}
                    transform="rotate(-90 82 82)"
                    strokeDasharray={`${width === 100 ? width : Math.max(width * 0.7, width - 0.7)} 100`}
                    strokeDashoffset={-offset}
                    onMouseEnter={() => setFocus(priority)}
                    onMouseLeave={() => setFocus(undefined)}
                    onClick={() => p.go('tickets', undefined, 'p:' + priority)}
                  />
                ),
            )}
          </svg>
          <div>
            <strong>{focus ? rows.find((r) => r.priority === focus)?.value : count}</strong>
            <small>{focus ?? 'Ativos'}</small>
          </div>
        </div>
        <div className="breakdown-legend">
          {rows.map(({ priority, color, value }) => (
            <button
              key={priority}
              type="button"
              onClick={() => p.go('tickets', undefined, 'p:' + priority)}
              onMouseEnter={() => setFocus(priority)}
              onMouseLeave={() => setFocus(undefined)}
            >
              <i style={{ background: color }} />
              {priority}
              <b>{value}</b>
            </button>
          ))}
        </div>
      </div>
    </Surface>
  )
}
export default function Dashboard() {
  const p = usePortal()
  const [days, setDays] = useState('14')
  const active = p.tickets.filter((t) => t.status !== 'Resolvido')
  const client = p.me.role === 'client'
  if (!client && !allowed(p.access, 'operations.technical')) {
    const areas = [
      ['companies', 'Clientes', 'clients.view', 'Cadastros, unidades e contatos.'],
      ['contracts', 'Contratos', 'contracts.access', 'Propostas, aprovações e condições de atendimento.'],
      ['financial', 'Financeiro', 'financial.access', 'Cobranças, recebimentos e previsão de receita.'],
      ['permissions', 'Permissões', 'access.view', 'Perfis, exceções e escopo de acesso.'],
    ] as const
    const visible = areas.filter(([, , right]) => allowed(p.access, right))
    return (
      <div className="dashboard">
        <Heading title="Visão geral" subtitle={p.access.profiles.join(' · ') || p.me.name} />
        {visible.length ? (
          <div className="biz-grid">
            {visible.map(([page, title, , description]) => (
              <Surface
                title={title}
                key={page}
                tools={
                  <Button variant="ghost" onClick={() => p.go(page)}>
                    Abrir {title}
                  </Button>
                }
              >
                <p className="biz-pad">{description}</p>
              </Surface>
            ))}
          </div>
        ) : (
          <Empty
            title="Conta sem módulos liberados"
            detail="Solicite ao administrador a configuração dos seus acessos."
          />
        )}
      </div>
    )
  }
  const units = p.units.length
  const routers = p.assets.filter((a) => a.kind === 'Roteador').length
  const tasks = p.tasks.filter((t) => !t.doneAt)
  const late = tasks.filter((t) => t.due < dateKey()).length
  const waiting = active.filter((t) => t.status === 'Aguardando cliente').length
  const date = formatted(Date.now(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
  return (
    <div className="dashboard">
      <Heading
        title={client ? 'Meu portal' : 'Visão geral'}
        subtitle={
          client
            ? p.unit(p.me.unitId!)
              ? `${p.company(p.me.unitId!)?.name} · ${p.unit(p.me.unitId!)?.name}`
              : 'Sem unidade liberada'
            : date[0].toUpperCase() + date.slice(1)
        }
      >
        {!client && (
          <Select
            icon={CalendarDays}
            className="period"
            label="Período do fluxo de chamados"
            value={days}
            onChange={setDays}
            options={['7', '14', '30', '90'].map((d) => [d, 'Últimos ' + d + ' dias'])}
          />
        )}
        <RegistrationAction>
          <Button icon={Plus} onClick={() => p.show(<TicketForm />)}>
            Novo chamado
          </Button>
        </RegistrationAction>
      </Heading>
      {client && allowed(p.access, 'support.share') && <Requests />}
      {!client && !p.companies.length && (
        <Info tone="purple" icon={Building2}>
          {p.access.permissions.includes('clients.access') &&
          p.access.permissions.includes('clients.create') ? (
            <>
              Para começar,{' '}
              <button type="button" className="link" onClick={() => p.show(<CompanyForm />)}>
                cadastre a primeira empresa
              </button>{' '}
              e sua unidade. Depois você pode adicionar equipamentos e convidar o cliente para o portal.
            </>
          ) : (
            'Peça ao administrador acesso às empresas atendidas.'
          )}
        </Info>
      )}
      <div className={'metrics ' + (client ? 'client-metrics' : '')}>
        <Metric
          icon={TicketIcon}
          tone="purple"
          title="Chamados ativos"
          value={active.length}
          detail={waiting + ' aguardando ' + (client ? 'você' : 'cliente')}
          open={() => p.go('tickets', undefined, 'active')}
        />
        {client ? (
          <Metric
            icon={CheckCircle2}
            tone="green"
            title="Resolvidos"
            value={p.tickets.length - active.length}
            detail="Histórico de suporte"
            open={() => p.go('tickets', undefined, 'closed')}
          />
        ) : (
          <Metric
            icon={Building2}
            tone="blue"
            title="Clientes"
            value={p.companies.length}
            detail={units === 1 ? '1 unidade cadastrada' : units + ' unidades cadastradas'}
            open={() => p.go('companies')}
          />
        )}
        <Metric
          icon={Monitor}
          tone="teal"
          title="Equipamentos"
          value={p.assets.length}
          detail={
            client ? 'Visíveis na sua unidade' : routers === 1 ? '1 roteador' : routers + ' roteadores'
          }
          open={() => p.go('inventory')}
        />
        {!client && (
          <Metric
            icon={ClipboardCheck}
            tone="orange"
            title="Pendências"
            value={tasks.length}
            detail={late ? late + ' em atraso' : 'Nenhum atraso'}
            open={() => p.go('tasks')}
          />
        )}
      </div>
      {!client ? (
        <div className="chart-grid">
          <TicketChart key={days} tickets={p.tickets} days={Number(days)} />
          <PriorityChart tickets={active} />
        </div>
      ) : (
        waiting > 0 && (
          <Surface title="Aguardando sua resposta">
            <div>
              {active
                .filter((t) => t.status === 'Aguardando cliente')
                .map((t) => (
                  <button
                    type="button"
                    key={t.id}
                    className="list-btn"
                    onClick={() => p.go('tickets', t.id)}
                  >
                    <Clock3 size={17} />
                    <strong>{t.title}</strong>
                    <ChevronRight size={16} />
                  </button>
                ))}
            </div>
          </Surface>
        )
      )}
      <Surface
        title="Chamados recentes"
        tools={<More onClick={() => p.go('tickets')} />}
        className="recent-tickets"
      >
        <TicketsTable tickets={p.tickets.slice(0, 6)} compact />
      </Surface>
    </div>
  )
}
