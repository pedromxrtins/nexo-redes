import { useId, useState } from 'react'
import {
  Activity,
  BrainCircuit,
  ClipboardList,
  Database,
  LockKeyhole,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { useCan, useRemote, Wait } from '../business/ui.tsx'
import { api, errText, stamp, usePortal } from '../portal.tsx'
import {
  Badge,
  Button,
  Empty,
  Field,
  FormModal,
  Info,
  Paginate,
  RecordTable,
  Select,
  Surface,
} from '../ui.tsx'
import {
  metricNames,
  statusName,
  type Diagnosis,
  type FlowSummary,
  type Metric,
  type NodeHistory,
  type NodeView,
  type VersionView,
} from '../../shared/infra.ts'
import { Entity, FileButton, fmt, seconds } from './common.tsx'

const flags: Metric[] = [
  'smartOK',
  'active',
  'serviceUp',
  'backupOK',
  'avActive',
  'recording',
  'los',
  'dyingGasp',
  'mains',
]
export function value(k: Metric, v: number | undefined) {
  if (v === undefined) return '—'
  if (k === 'uptime')
    return (
      Math.floor(v / 86400) +
      'd ' +
      (Math.floor(v / 3600) % 24) +
      'h ' +
      (Math.floor(v / 60) % 60) +
      'min'
    )
  if (flags.includes(k)) return v ? 'Sim' : 'Não'
  return fmt(v)
}
export function Measurements({ n }: { n: NodeView }) {
  return (
    <div className="nd-values">
      {(Object.keys(n.metrics) as Metric[]).map((k) => (
        <div key={k}>
          <small>{metricNames[k]}</small>
          <strong>{value(k, n.metrics[k])}</strong>
        </div>
      ))}
    </div>
  )
}
export function HistoryChart({ history: h }: { history: NodeHistory }) {
  const [field, pick] = useState(''),
    [focus, set] = useState<number>()
  const id = 'line-' + useId().replaceAll(':', '')
  const series = h.series
  const keys = [...new Set(series.flatMap((v) => Object.keys(v.metrics)))] as Metric[]
  const key = keys.includes(field as Metric)
    ? (field as Metric)
    : keys.includes('latency')
      ? 'latency'
      : keys[0]
  if (!series.length)
    return (
      <Surface>
        <Empty
          icon={Activity}
          title="Sem leituras no período"
          detail="Amplie o intervalo ou confira a última coleta recebida."
        />
      </Surface>
    )
  const values = series.flatMap((v) => (v.metrics[key] === undefined ? [] : [v.metrics[key]!]))
  const last = series.at(-1)!
  const chosen = series[focus ?? -1] || last
  const low = values.length ? Math.min(...values) : 0,
    high = values.length ? Math.max(...values) : 0
  const pad = Math.max(0.5, (high - low) * 0.12),
    bottom = low - pad,
    top = high + pad
  const x = (date: number) =>
    series.length === 1
      ? 315
      : 14 + (600 * (date - series[0].observedAt)) / (last.observedAt - series[0].observedAt)
  const y = (v: number) => 159 - (144 * (v - bottom)) / (top - bottom)
  const segments: string[][] = []
  let newSegment = true
  for (const v of series) {
    if (v.metrics[key] === undefined) {
      newSegment = true
      continue
    }
    if (newSegment || v.gap) segments.push([])
    segments.at(-1)!.push(x(v.observedAt).toFixed(2) + ',' + y(v.metrics[key]!).toFixed(2))
    newSegment = false
  }
  const at = chosen.metrics[key]
  return (
    <div className="nd-stack">
      <Surface
        title="Histórico de medições"
        subtitle={
          fmt(h.count) +
          ' leituras' +
          (series.length < h.count ? ' · Exibição resumida em ' + fmt(series.length) + ' pontos' : '')
        }
        tools={
          keys.length ? (
            <Select
              label="Indicador"
              options={keys.map((k) => [k, metricNames[k]])}
              value={key}
              onChange={pick}
            />
          ) : undefined
        }
      >
        <div className="nd-pad nd-stack">
          {key && (
            <>
              <div className="nd-row nd-between">
                <div className="nd-big">
                  <strong>{value(key, at)}</strong>
                  <span>
                    {metricNames[key]}
                    {at === undefined ? ' · Sem valor nesta leitura' : ''}
                  </span>
                </div>
                <small>{seconds(chosen.observedAt)}</small>
              </div>
              <div className="nd-plot">
                <svg
                  viewBox="0 0 628 177"
                  role="img"
                  aria-label={
                    metricNames[key] + ', mínimo ' + value(key, low) + ', máximo ' + value(key, high)
                  }
                  preserveAspectRatio="none"
                >
                  <defs>
                    <linearGradient id={id} x1="0" x2="0" y1="0" y2="1">
                      <stop offset="0%" stopColor="#6954e8" stopOpacity=".23" />
                      <stop offset="100%" stopColor="#6954e8" stopOpacity=".01" />
                    </linearGradient>
                  </defs>
                  {[16, 52, 88, 124, 160].map((y) => (
                    <line key={y} x1="0" x2="628" y1={y} y2={y} stroke="#e1e5f2" strokeDasharray="4 5" />
                  ))}
                  {segments.map((path, i) =>
                    path.length > 1 ? (
                      <g key={i}>
                        <polygon
                          points={[
                            path[0].split(',')[0] + ',169',
                            ...path,
                            path.at(-1)!.split(',')[0] + ',169',
                          ].join(' ')}
                          fill={'url(#' + id + ')'}
                        />
                        <polyline
                          points={path.join(' ')}
                          fill="none"
                          stroke="#6550df"
                          strokeWidth="2.4"
                          strokeLinejoin="round"
                          vectorEffect="non-scaling-stroke"
                        />
                      </g>
                    ) : (
                      <circle
                        key={i}
                        r="3.5"
                        cx={path[0].split(',')[0]}
                        cy={path[0].split(',')[1]}
                        fill="#624adb"
                      />
                    ),
                  )}
                  {at !== undefined && (
                    <>
                      <line
                        x1={x(chosen.observedAt)}
                        x2={x(chosen.observedAt)}
                        y1="6"
                        y2="171"
                        stroke="#9183dc"
                        strokeDasharray="5 4"
                      />
                      <circle
                        r="5"
                        cx={x(chosen.observedAt)}
                        cy={y(at)}
                        fill="#624adb"
                        stroke="white"
                        strokeWidth="2"
                      />
                    </>
                  )}
                </svg>
              </div>
              {series.length > 1 && (
                <input
                  type="range"
                  aria-label="Escolher medição"
                  min="0"
                  max={series.length - 1}
                  value={focus === undefined ? series.length - 1 : Math.min(focus, series.length - 1)}
                  onChange={(e) => set(Number(e.target.value))}
                />
              )}
              <div className="nd-row nd-between">
                <small>{stamp(series[0].observedAt)}</small>
                <small>
                  Mín. {value(key, low)} · Máx. {value(key, high)}
                </small>
                <small>{stamp(last.observedAt)}</small>
              </div>
            </>
          )}
          {!!series.some((v) => v.gap) && (
            <Info tone="orange">
              Há lacunas de comunicação no intervalo. O gráfico interrompe a linha nesses pontos.
            </Info>
          )}
          <details>
            <summary>Conferir horário de coleta e recebimento</summary>
            <Paginate
              items={series.slice().reverse()}
              limit={8}
              render={(items) => (
                <RecordTable columns={['Coleta', 'Recebimento', 'Situação', 'Valor']}>
                  {items.map((v) => (
                    <tr key={v.observedAt}>
                      <td>
                        {seconds(v.observedAt)}
                        {v.gap && <small className="nd-sub">Após lacuna</small>}
                      </td>
                      <td>{seconds(v.receivedAt)}</td>
                      <td>{statusName[v.state]}</td>
                      <td>{value(key, v.metrics[key])}</td>
                    </tr>
                  ))}
                </RecordTable>
              )}
            />
          </details>
        </div>
      </Surface>
      <Surface title="Endereçamento e identidade">
        {!h.addresses.length ? (
          <Empty
            title="Nenhum endereço registrado"
            detail="Este sensor ainda não forneceu IP, MAC ou série."
          />
        ) : (
          <Paginate
            items={h.addresses}
            render={(items) => (
              <RecordTable columns={['Data', 'IP', 'MAC', 'Série']}>
                {items.map((v) => (
                  <tr key={v.id}>
                    <td>{seconds(v.at)}</td>
                    <td>{v.ip || '—'}</td>
                    <td>{v.mac || '—'}</td>
                    <td>{v.serial || '—'}</td>
                  </tr>
                ))}
              </RecordTable>
            )}
          />
        )}
      </Surface>
    </div>
  )
}
export function Flows({ n, days }: { n: NodeView; days: number }) {
  const window = Math.min(30, days),
    r = useRemote<FlowSummary[]>('/infra/nodes/' + n.id + '/flows?days=' + window)
  return (
    <Surface
      title="Tráfego por endereço"
      subtitle={
        'Até 500 maiores volumes por hora nos últimos ' +
        window +
        ' dias. O relatório agrega apenas os endereços de origem autorizados.'
      }
    >
      {!r.data ? (
        <Wait {...r} />
      ) : r.data.length ? (
        <Paginate
          items={r.data}
          render={(rows) => (
            <RecordTable columns={['Período', 'Origem', 'Protocolo', 'VLAN', 'Volume']}>
              {rows.map((v, i) => (
                <tr key={i}>
                  <td>
                    <Entity title={stamp(v.start)} detail={'até ' + stamp(v.end)} />
                  </td>
                  <td>{v.ip}</td>
                  <td>{v.protocol}</td>
                  <td>{v.vlan || '—'}</td>
                  <td>{fmt(v.bytes)} B</td>
                </tr>
              ))}
            </RecordTable>
          )}
        />
      ) : (
        <Empty />
      )}
    </Surface>
  )
}
export function Versions({ n, history }: { n: NodeView; history: NodeHistory }) {
  const can = useCan()
  const [picked, set] = useState(''),
    [previous, compare] = useState('')
  const list = history.versions || []
  const selected = list.find((v) => v.id === +picked) || list[0]
  const path = selected ? '/nodes/' + n.id + '/versions/' + selected.id : ''
  const r = useRemote<VersionView>(
    path ? '/infra' + path + (previous ? '?compare=' + previous : '') : undefined,
  )
  if (!selected)
    return (
      <Surface>
        <Empty
          icon={Database}
          title="Sem configuração compatível"
          detail="As versões são criadas quando o coletor recebe uma configuração completa nos campos monitorados."
        />
      </Surface>
    )
  const d = r.data
  const desc = (v: typeof selected) => 'v' + v.version + ' · ' + stamp(v.at)
  return (
    <div className="nd-stack">
      <Surface
        title="Versões de configuração"
        subtitle="Cópias dos campos autorizados pelo conector. A exportação não substitui o backup nativo do fabricante."
        tools={
          can('infra.config.export') && (
            <FileButton
              path={path + '/export'}
              name={'nexo-' + n.id + '-v' + selected.version + '.json'}
              label="Exportar JSON"
            />
          )
        }
      >
        <div className="nd-pad nd-stack">
          <div className="nd-cards">
            <Field label="Versão">
              <select
                value={selected.id}
                onChange={(e) => {
                  set(e.target.value)
                  compare('')
                }}
              >
                {list.map((v) => (
                  <option key={v.id} value={v.id}>
                    {desc(v)}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Comparar com">
              <select value={previous} onChange={(e) => compare(e.target.value)}>
                <option value="">Versão anterior</option>
                {list
                  .filter((v) => v.id !== selected.id)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {desc(v)}
                    </option>
                  ))}
              </select>
            </Field>
          </div>
          <Info
            tone={selected.origin === 'Autoria não confirmada' ? 'orange' : 'blue'}
            icon={LockKeyhole}
          >
            {selected.origin} · Cópia protegida em {seconds(selected.at)}.
          </Info>
          <details>
            <summary>Conferir impressão SHA-256</summary>
            <code>{selected.fingerprint}</code>
          </details>
          {!d ? (
            <Wait {...r} />
          ) : (
            <>
              <h3>{d.changes.length} registros diferentes</h3>
              <Paginate
                items={d.changes}
                limit={6}
                render={(part) =>
                  part.map((change) => (
                    <div className="nd-diff" key={change.key}>
                      <strong>{change.key}</strong>
                      {Array.from(
                        new Set([
                          ...Object.keys(change.before || {}),
                          ...Object.keys(change.after || {}),
                        ]),
                      ).map((k) => {
                        const key = k as keyof NonNullable<typeof change.before>
                        if (change.before?.[key] === change.after?.[key]) return null
                        return (
                          <div key={k}>
                            <span>{k}</span>
                            <del>{change.before?.[key] || '—'}</del>
                            <ins>{change.after?.[key] || '—'}</ins>
                          </div>
                        )
                      })}
                    </div>
                  ))
                }
              />
              <details>
                <summary>Todos os campos desta versão</summary>
                <Paginate
                  items={d.snapshot}
                  limit={8}
                  render={(part) =>
                    part.map((v) => (
                      <Entity
                        key={v.section + v.key}
                        title={v.section + ' · ' + v.key}
                        detail={Object.entries(v.values)
                          .map(([k, x]) => k + ' = ' + x)
                          .join(' · ')}
                      />
                    ))
                  }
                />
              </details>
            </>
          )}
        </div>
      </Surface>
    </div>
  )
}
export function DiagnosticPanel({ n, days }: { n: NodeView; days: number }) {
  const p = usePortal()
  const [reply, set] = useState<Diagnosis>(),
    [busy, wait] = useState(false),
    [error, show] = useState('')
  const d = reply?.days === days && reply.nodeId === n.id ? reply : undefined
  const request = async (assist: boolean) => {
    if (busy) return
    wait(true)
    show('')
    try {
      set(await api<Diagnosis>('/infra/nodes/' + n.id + '/diagnostics', { days, assist }))
    } catch (e) {
      show(errText(e))
    } finally {
      wait(false)
    }
  }
  return (
    <div className="nd-stack">
      <Surface
        title="Diagnóstico de infraestrutura"
        subtitle="Cruza o histórico do equipamento com as dependências conhecidas da unidade."
      >
        <div className="nd-pad nd-stack">
          <div className="nd-row">
            <Button icon={d ? RefreshCw : ClipboardList} busy={busy} onClick={() => request(false)}>
              {d ? 'Reavaliar' : 'Analisar evidências'}
            </Button>
            <Button
              icon={BrainCircuit}
              variant="secondary"
              disabled={busy}
              onClick={() =>
                p.show(
                  <FormModal
                    title="Priorizar com IA local"
                    submit="Consultar modelo"
                    onSave={async () => {
                      p.close()
                      await request(true)
                    }}
                  >
                    <div className="wide">
                      <Info>
                        O modelo local receberá indicadores numéricos, estados e horários desta unidade
                        para selecionar uma verificação. Nenhum plano será executado.
                      </Info>
                    </div>
                  </FormModal>,
                )
              }
            >
              Priorizar com IA local
            </Button>
          </div>
          {error && <Info tone="red">{error}</Info>}
          {d && (
            <>
              {n.lastAt > d.at && (
                <Info tone="orange">Há medições mais recentes. Reavalie antes de decidir.</Info>
              )}
              <small>
                Calculado em {seconds(d.at)} ·{' '}
                {d.days === 1 ? 'Últimas 24 horas' : 'Últimos ' + d.days + ' dias'}
              </small>
              {d.notice && <Info>{d.notice}</Info>}
              {d.findings.map((v) => (
                <div className="nd-finding" key={v.key}>
                  <div className="nd-row nd-between">
                    <h3>{v.title}</h3>
                    {d.assisted?.key === v.key && <Badge tone="purple">Prioridade da IA local</Badge>}
                  </div>
                  <p>{v.detail}</p>
                  <p>
                    <strong>Próximo teste</strong> · {v.checks}
                  </p>
                  <small>Evidências {v.citations.map((id) => '#' + id).join(', ')}</small>
                </div>
              ))}
              {!!d.gaps.length && (
                <Info tone="orange">
                  <strong>O que falta confirmar</strong>
                  <ul className="nd-list">
                    {d.gaps.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                </Info>
              )}
              <h3>Medições citadas</h3>
              {d.evidence.map((v) => (
                <Entity
                  key={v.id}
                  title={'#' + v.id + ' · ' + v.label}
                  detail={
                    seconds(v.at) +
                    ' · ' +
                    (Object.keys(v.metrics) as Metric[])
                      .map((k) => metricNames[k] + ' ' + value(k, v.metrics[k]))
                      .join(' · ')
                  }
                />
              ))}
              {!!d.review?.length && (
                <>
                  <h3>Revisão de configuração</h3>
                  {d.review.map((v, i) => (
                    <div className="nd-finding" key={i}>
                      <strong>
                        {v.change} · Risco {v.risk}
                      </strong>
                      <p>{v.why}</p>
                      <ol className="nd-list">
                        {v.steps.map((s, j) => (
                          <li key={j}>{s}</li>
                        ))}
                      </ol>
                      <p>{v.impact}</p>
                      <p>
                        <strong>Conferência</strong> · {v.checks.join('. ')}
                      </p>
                      <p>
                        <strong>Reversão</strong> · {v.recovery}
                      </p>
                    </div>
                  ))}
                </>
              )}
              <Info icon={ShieldCheck}>
                O parecer é consultivo. As decisões de intervenção são registradas separadamente em
                Operações.
              </Info>
            </>
          )}
        </div>
      </Surface>
    </div>
  )
}
