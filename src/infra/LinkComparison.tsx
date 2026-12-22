import { useState } from 'react'
import type { Link, LinkMetric } from '../../shared/infra.ts'
import { usePortal } from '../portal.tsx'
import { Select, Surface } from '../ui.tsx'
import { fmt, titleOf, duration } from './common.tsx'

const palette = ['#5a48da', '#007970', '#b54312', '#375aa8']
const metrics = { latency: 'Latência', loss: 'Perda', jitter: 'Jitter' }
const time = (at: number, days: number) =>
  new Date(at).toLocaleString(
    'pt-BR',
    days === 1
      ? { hour: '2-digit', minute: '2-digit' }
      : days === 7
        ? { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }
        : { day: '2-digit', month: '2-digit' },
  )
export function LinkComparison({ links }: { links: Link[] }) {
  const p = usePortal()
  const [unit, setUnit] = useState(0)
  const [metric, pick] = useState<LinkMetric>('latency')
  const groups = new Map<number, Link[]>()
  for (const link of links) {
    const list = groups.get(link.unitId) || []
    list.push(link)
    groups.set(link.unitId, list)
  }
  const choices = [...groups.keys()].filter((id) => groups.get(id)!.length > 1)
  if (!choices.length) return null
  const active = choices.includes(unit) ? unit : choices[0]
  const rows = groups.get(active)!
  return (
    <Surface
      title="Comparar links"
      subtitle={titleOf(p, active) + ' · Médias a cada ' + duration(rows[0].series.width)}
      tools={
        <div className="nd-row">
          {choices.length > 1 && (
            <Select
              label="Unidade para comparar"
              options={choices.map((id) => [id, titleOf(p, id)])}
              value={active}
              onChange={(v) => setUnit(+v)}
            />
          )}
          <Select
            label="Indicador comparado"
            options={Object.entries(metrics)}
            value={metric}
            onChange={(v) => pick(v as LinkMetric)}
          />
        </div>
      }
    >
      <ComparisonPlot
        key={rows.map((x) => x.nodeId).join('.') + '-' + rows[0].days}
        rows={rows}
        metric={metric}
      />
    </Surface>
  )
}

function ComparisonPlot({ rows, metric }: { rows: Link[]; metric: LinkMetric }) {
  const [ids, select] = useState(() => rows.slice(0, 4).map((l) => l.nodeId))
  const {
    days,
    series: { bins, width, start },
  } = rows[0]
  const [focus, setFocus] = useState(bins.length - 1)
  const last = bins.length - 1,
    from = start + width * focus
  const label =
    new Date(from).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }) +
    ' até ' +
    time(from + width, days > 1 ? 7 : 1)
  const x = (i: number) => (1000 * (i + 0.5)) / bins.length
  const selected = ids.map((id) => rows.find((r) => r.nodeId === id)!)
  const values = selected.flatMap((l) =>
    l.series.bins.flatMap((b) => (b?.[metric] === undefined ? [] : [b[metric]!])),
  )
  const hasTrend = selected.some((l) => l.series.bins.filter((v) => v?.[metric] !== undefined).length > 1)
  const range = metric === 'loss' ? 100 : Math.max(4, 4 * Math.ceil((Math.max(0, ...values) * 1.08) / 4))
  const suffix = metric === 'loss' ? '%' : ' ms'
  const y = (n: number) => 166 - (154 * n) / range
  const title = metrics[metric] + ' por link'
  const measured = (l: Link) => {
    const v = l.series.bins[focus]?.[metric]
    return v === undefined ? 'Sem leitura' : fmt(v) + suffix
  }
  return (
    <div className="nd-pad nd-stack nd-comparison">
      <div className="nd-row nd-between">
        <strong>{title}</strong>
        <small>{label}</small>
      </div>
      <div className="nd-legend">
        {rows.map((l) => {
          const n = ids.indexOf(l.nodeId)
          return (
            <button
              key={l.nodeId}
              aria-pressed={n >= 0}
              disabled={n >= 0 ? ids.length === 1 : ids.length >= 4}
              type="button"
              onClick={() => select(n >= 0 ? ids.filter((id) => id !== l.nodeId) : [...ids, l.nodeId])}
            >
              <span style={{ background: palette[n] || '#a1aabd' }} />
              {l.name}
              {n >= 0 && <strong>{measured(l)}</strong>}
            </button>
          )
        })}
      </div>
      {!values.length ? (
        <p>Sem leituras de {metrics[metric].toLowerCase()} para os links escolhidos neste período.</p>
      ) : !hasTrend ? (
        <p className="nd-muted">
          Aguardando a próxima média para traçar o gráfico. Reduza o período para ver intervalos menores.
        </p>
      ) : (
        <>
          <div className="nd-comparison-chart">
            <div aria-hidden className="nd-scale">
              {[1, 0.75, 0.5, 0.25, 0].map((p) => (
                <span key={p}>{fmt(range * p)}</span>
              ))}
            </div>
            <div className="nd-lines">
              <svg
                viewBox="0 0 1000 178"
                preserveAspectRatio="none"
                role="img"
                aria-label={
                  title +
                  ' em ' +
                  (metric === 'loss' ? 'porcentagem' : 'milissegundos') +
                  '. Use a barra abaixo para consultar cada intervalo.'
                }
                onPointerMove={(e) => {
                  const box = e.currentTarget.getBoundingClientRect()
                  setFocus(
                    Math.max(
                      0,
                      Math.min(last, Math.floor(((e.clientX - box.left) * bins.length) / box.width)),
                    ),
                  )
                }}
              >
                {[0, 1, 2, 3, 4].map((t) => (
                  <line
                    key={t}
                    x1="0"
                    x2="1000"
                    y1={y((t * range) / 4)}
                    y2={y((t * range) / 4)}
                    stroke="#dce2f1"
                    strokeDasharray="4 4"
                  />
                ))}
                <line x1={x(focus)} x2={x(focus)} y1="4" y2="174" stroke="#9ba5bc" />
                {selected.map((l, i) => {
                  const segments: string[][] = []
                  let next = true
                  l.series.bins.forEach((b, n) => {
                    const v = b?.[metric]
                    if (v === undefined) {
                      next = true
                      return
                    }
                    if (next) segments.push([])
                    segments.at(-1)!.push(x(n).toFixed(1) + ',' + y(v).toFixed(1))
                    next = false
                  })
                  const hit = l.series.bins[focus]?.[metric]
                  return (
                    <g key={l.nodeId} stroke={palette[i]}>
                      {segments.map((parts, j) =>
                        parts.length > 1 ? (
                          <polyline
                            key={j}
                            points={parts.join(' ')}
                            strokeLinejoin="round"
                            strokeLinecap="round"
                            strokeWidth="2.5"
                            vectorEffect="non-scaling-stroke"
                            fill="none"
                          />
                        ) : (
                          <circle
                            key={j}
                            cx={parts[0].split(',')[0]}
                            cy={parts[0].split(',')[1]}
                            r="3"
                            fill={palette[i]}
                          />
                        ),
                      )}
                      {hit !== undefined && (
                        <circle
                          cx={x(focus)}
                          cy={y(hit)}
                          r="5.5"
                          fill="white"
                          strokeWidth="2.5"
                          vectorEffect="non-scaling-stroke"
                        />
                      )}
                    </g>
                  )
                })}
              </svg>
              <div className="nd-compare-time">
                {[0, 0.25, 0.5, 0.75, 1].map((f) => (
                  <span key={f}>{time(start + width * bins.length * f, days)}</span>
                ))}
              </div>
              <input
                type="range"
                min={0}
                max={last}
                value={focus}
                onChange={(e) => setFocus(+e.target.value)}
                aria-label="Intervalo da comparação"
                aria-valuetext={
                  label + ' · ' + selected.map((l) => l.name + ' ' + measured(l)).join(' · ')
                }
              />
            </div>
          </div>
        </>
      )}
      <small className="nd-muted">
        Selecione até quatro links da mesma unidade. As lacunas indicam intervalos sem leitura do
        indicador.
      </small>
    </div>
  )
}
