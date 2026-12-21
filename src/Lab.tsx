import { useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Printer } from 'lucide-react'
import './report.css'
import {
  Activity,
  ArrowRight,
  Check,
  ChevronRight,
  Download,
  FileText,
  FlaskConical,
  Plus,
  Router,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wifi,
} from 'lucide-react'
import { analyze, evidenceSchema, readExport, type Evidence } from '../shared/diagnostic.ts'
import { summaryFacts } from '../shared/summary.ts'
import {
  models,
  modes,
  buildProposal,
  benchChecks,
  configSchema,
  emptyConfig,
  gateways,
  revision,
  emptyLink,
  type Config,
} from '../shared/configurator.ts'
import type { Asset, Design, Finding, Measurement, Report } from '../shared/model.ts'
import { api, errText, fetchFile, personName, saveFile, stamp, text, usePortal } from './portal.tsx'
import {
  Badge,
  Button,
  Empty,
  ErrorLine,
  Field,
  FormModal,
  Heading,
  IconButton,
  Info,
  Modal,
  Paginate,
  Segments,
  Surface,
} from './ui.tsx'

function DevicePicker({
  selected,
  choose,
  routerOnly = false,
}: {
  selected: number
  choose: (n: number) => void
  routerOnly?: boolean
}) {
  const p = usePortal()
  const available = p.assets.some((a) => !routerOnly || a.kind === 'Roteador')
  if (!available)
    return (
      <Info icon={Router}>
        Para salvar {routerOnly ? 'a proposta' : 'o diagnóstico'},{' '}
        {p.units.length ? (
          <>
            cadastre {routerOnly ? 'um roteador' : 'um equipamento'} no{' '}
            <button className="link" type="button" onClick={() => p.go('inventory')}>
              Inventário
            </button>
            .
          </>
        ) : p.me.role === 'admin' ? (
          <>
            comece pelo cadastro em{' '}
            <button className="link" type="button" onClick={() => p.go('companies')}>
              Clientes
            </button>
            .
          </>
        ) : (
          'peça acesso a uma unidade.'
        )}
      </Info>
    )
  return (
    <Field label="Equipamento" full>
      <select value={selected} onChange={(e) => choose(+e.target.value)}>
        <option value={0}>Selecione uma ficha</option>
        {p.companies.map((c) => {
          const assets = p.assets.filter(
            (a) => p.company(a.unitId)?.id === c.id && (!routerOnly || a.kind === 'Roteador'),
          )
          return (
            assets.length > 0 && (
              <optgroup key={c.id} label={c.name}>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {c.name} · {a.name} · {p.unit(a.unitId)?.name}
                  </option>
                ))}
              </optgroup>
            )
          )
        })}
      </select>
    </Field>
  )
}
function Findings({ findings }: { findings: Finding[] }) {
  return (
    <div className="findings">
      {findings.map((r, i) => (
        <details key={i} open={i === 0 || r.level === 'Conferir'}>
          <summary>
            <span>{r.category}</span>
            <Badge tone={r.level === 'Pendente' ? 'gray' : r.level === 'Conferir' ? 'orange' : 'teal'}>
              {r.level}
            </Badge>
            <ChevronRight size={16} />
          </summary>
          <p>{r.evidence}</p>
          <p>
            <b>Impacto</b> · {r.impact}
          </p>
          <p>
            <b>Ação</b> · {r.action}
          </p>
          <p>
            <b>Validação</b> · {r.test}
          </p>
        </details>
      ))}
    </div>
  )
}
function PrintReport({ r }: { r: Report }) {
  const p = usePortal(),
    a = p.asset(r.assetId)!
  return createPortal(
    <article className="print-report">
      <header>
        <div>
          <strong>
            <img src="/nexo.svg" alt="" /> Nexo
          </strong>
          <h1>Diagnóstico de rede</h1>
        </div>
        <div>
          <b>Relatório #{r.id}</b>
          <p>{stamp(r.createdAt)}</p>
        </div>
      </header>
      <dl>
        <div>
          <dt>Cliente e unidade</dt>
          <dd>
            {p.company(a.unitId)?.name} · {p.unit(a.unitId)?.name}
          </dd>
        </div>
        <div>
          <dt>Equipamento</dt>
          <dd>{a.name}</dd>
        </div>
        <div>
          <dt>Responsável</dt>
          <dd>{personName(p.person(r.userId))}</dd>
        </div>
      </dl>
      {r.summary && (
        <section>
          <h2>Parecer do técnico</h2>
          <p style={{ whiteSpace: 'pre-line' }}>{r.summary}</p>
        </section>
      )}
      <h2>Evidências da visita</h2>
      {r.findings.map((f, i) => (
        <section className="result" key={i}>
          <h3>
            {f.category}
            <span>{f.level}</span>
          </h3>
          <p>{f.evidence}</p>
          <p>{f.impact}</p>
          <div>
            <p>
              <b>Ação sugerida</b> {f.action}
            </p>
            <p>
              <b>Como validar</b> {f.test}
            </p>
          </div>
        </section>
      ))}
      <footer>
        O parecer considera apenas os dados fornecidos na visita. As conclusões dependem dos testes
        indicados.
      </footer>
    </article>,
    document.body,
  )
}
function ReportView({ r }: { r: Report }) {
  const p = usePortal(),
    a = p.asset(r.assetId)!
  const title = p.company(a.unitId)?.name + ' · ' + a.name
  const report = [
    'Nexo · Relatório técnico #' + r.id,
    title + ' · ' + p.unit(a.unitId)?.name,
    stamp(r.createdAt) + ' · ' + personName(p.person(r.userId)),
    r.summary,
    ...r.findings.map((f) =>
      [
        f.category + ' · ' + f.level,
        f.evidence,
        f.impact,
        'Ação sugerida · ' + f.action,
        'Como validar · ' + f.test,
      ].join('\n'),
    ),
  ]
    .filter(Boolean)
    .join('\n\n')
  return (
    <Modal title={'Diagnóstico #' + r.id} description={title + ' · ' + stamp(r.createdAt)} wide>
      <div className="modal-body stack">
        {r.summary && <p className="preline">{r.summary}</p>}
        <Findings findings={r.findings} />
      </div>
      <PrintReport r={r} />
      <div className="modal-foot">
        <div className="actions">
          <Button variant="ghost" onClick={() => p.go('inventory', a.id)}>
            Abrir ficha
          </Button>
          <Button
            variant="secondary"
            icon={Download}
            onClick={() => saveFile('diagnostico-' + r.id + '.txt', report)}
          >
            Baixar relatório
          </Button>
          <Button icon={Printer} onClick={() => window.print()}>
            Imprimir ou salvar PDF
          </Button>
        </div>
      </div>
    </Modal>
  )
}
function LabHistory({ items }: { items: (Report | Design)[] }) {
  const p = usePortal()
  if (!items.length) return <p className="hint-pad">Nenhum registro salvo.</p>
  return (
    <Paginate
      items={items}
      limit={5}
      render={(part) =>
        part.map((r) => {
          const a = p.asset(r.assetId)!,
            report = 'findings' in r
          return (
            <button
              key={r.id}
              className="list-btn"
              onClick={() => p.show(report ? <ReportView r={r} /> : <DesignView id={r.id} />)}
            >
              <FileText size={18} />
              <span>
                <strong>
                  #{r.id} · {p.company(a.unitId)?.name} · {a.name}
                </strong>
                <small>
                  {report ? 'Diagnóstico' : r.mode} · {stamp(r.createdAt)} ·{' '}
                  {personName(p.person(r.userId))}
                </small>
              </span>
              {!report && (
                <Badge tone={r.checkedAt ? 'green' : 'orange'}>
                  {r.checkedAt ? 'Teste registrado' : 'Em revisão'}
                </Badge>
              )}
              <ChevronRight size={17} />
            </button>
          )
        })
      }
    />
  )
}
function SummaryConfirm({ evidence, confirm }: { evidence: Evidence; confirm: () => void }) {
  return (
    <FormModal
      title="Revisar dados para a IA"
      submit="Gerar resumo local"
      onSave={async () => {
        confirm()
      }}
    >
      <div className="wide stack">
        <Info icon={Sparkles}>
          O portal calcula os valores do parecer. O Ollama local usa os dados abaixo para sugerir qual
          teste priorizar. Nomes, arquivos e endereços ficam de fora.
        </Info>
        <pre className="code-block">{JSON.stringify(summaryFacts(evidence), null, 2)}</pre>
        <label className="check-inline">
          <input type="checkbox" required /> Revisei os dados e autorizo o resumo.
        </label>
      </div>
    </FormModal>
  )
}
export function Diagnostic() {
  const p = usePortal()
  const target = useRef<HTMLDivElement>(null)
  const [aid, select] = useState(p.asset(p.route.id || 0)?.id || 0),
    [source, setSource] = useState(''),
    [expected, setExpected] = useState(2)
  const [measures, setMeasures] = useState<Measurement[]>([]),
    [complete, setComplete] = useState(false),
    [ack, setAck] = useState(false)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [generating, setGenerating] = useState(false),
    [summary, setSummary] = useState(''),
    [evidence, show] = useState<Evidence>()
  const asset = p.asset(aid)
  const files = p.files.filter((f) => f.kind === 'export' && f.assetId === aid && !f.deletedAt)
  const reports = p.reports.filter((r) => !aid || r.assetId === aid)
  const reset = () => {
    show(undefined)
    setSummary('')
    setError('')
    setAck(false)
  }
  const pick = (id: number) => {
    select(id)
    if (!aid) return
    reset()
    setMeasures([])
    setSource('')
    setExpected(2)
    setComplete(false)
  }
  const load = async (blob: Blob) => {
    reset()
    try {
      if (blob.size > 1024 * 1024) throw new Error('Use um arquivo de até 1 MB.')
      const data = await blob.text()
      readExport(data)
      setSource(data)
    } catch (e) {
      setSource('')
      setError(errText(e))
    }
  }
  const inspect = () => {
    try {
      const stats = source.trim() ? readExport(source) : null
      if (!stats && !measures.length)
        throw new Error('Informe uma exportação ou registre uma medição de Wi-Fi.')
      const d = evidenceSchema.safeParse({ stats, expected, complete, measurements: measures })
      if (!d.success) throw new Error('Confira os locais, o sinal (−120 a −1 dBm) e a perda (0 a 100%).')
      if (!ack) throw new Error('Confirme a autorização e a revisão dos dados.')
      setError('')
      show(d.data)
      setSummary('')
      requestAnimationFrame(() => target.current?.scrollIntoView({ block: 'start' }))
    } catch (e) {
      setError(errText(e))
    }
  }
  const summarize = async () => {
    if (!evidence) return
    setBusy(true)
    setGenerating(true)
    setError('')
    try {
      const r = await api<{ summary: string }>('/lab/summary', {
        assetId: aid,
        facts: summaryFacts(evidence),
        approved: true,
      })
      const next = summary.includes(r.summary)
        ? summary
        : [summary.trim(), r.summary].filter(Boolean).join('\n\n')
      if (next.length > 3000)
        throw new Error('O parecer ficaria acima de 3.000 caracteres. O texto original foi mantido.')
      setSummary(next)
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
      setGenerating(false)
    }
  }
  const save = async () => {
    setBusy(true)
    try {
      const { id } = await p.mutate(
        '/reports',
        { assetId: aid, evidence, summary, approved: true },
        'POST',
        'Diagnóstico registrado na ficha.',
      )
      reset()
      setSource('')
      setMeasures([])
      setComplete(false)
      p.toast('Diagnóstico #' + id + ' salvo.')
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  const changeMeasure = (i: number, patch: Partial<Measurement>) => {
    reset()
    setMeasures((rows) => rows.map((r, n) => (n === i ? { ...r, ...patch } : r)))
  }
  return (
    <>
      <Heading
        title="Diagnóstico de rede"
        subtitle="Revise uma exportação do RouterOS ou registre medições de Wi-Fi."
      />
      <div className="lab-grid">
        <Surface title="Dados da visita" className="lab-form">
          <fieldset className="pad stack" disabled={busy}>
            <DevicePicker selected={aid} choose={pick} />
            <div className="fields">
              <Field label="Links previstos">
                <input
                  type="number"
                  min={1}
                  max={8}
                  value={expected || ''}
                  onChange={(e) => {
                    reset()
                    setExpected(+e.target.value)
                  }}
                />
              </Field>
              <Field label="Escopo do arquivo">
                <select
                  value={complete ? 'full' : 'partial'}
                  onChange={(e) => {
                    reset()
                    setComplete(e.target.value === 'full')
                  }}
                >
                  <option value="partial">Trecho parcial</option>
                  <option value="full">Exportação completa</option>
                </select>
              </Field>
            </div>
            {files.length > 0 && (
              <Field label="Reutilizar exportação da ficha">
                <select
                  value=""
                  onChange={async (e) => {
                    try {
                      const blob = await fetchFile(+e.target.value)
                      await load(blob)
                      await p.reload()
                    } catch (e) {
                      setError(errText(e))
                    }
                  }}
                >
                  <option value="" disabled>
                    Escolher versão
                  </option>
                  {files.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.filename} · {stamp(f.createdAt)}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field
              label="Exportação revisada"
              hint="Análise no navegador. O conteúdo bruto não é salvo no relatório."
            >
              <input
                type="file"
                accept=".rsc,.txt"
                onChange={(e) => {
                  const file = e.target.files?.[0]
                  e.target.value = ''
                  if (file) void load(file)
                }}
              />
            </Field>
            <textarea
              rows={6}
              className="code-input"
              aria-label="Conteúdo da exportação"
              maxLength={1048576}
              spellCheck={false}
              placeholder="Ou cole a configuração revisada, sem senhas e sem scripts…"
              value={source}
              onChange={(e) => {
                reset()
                setSource(e.target.value)
              }}
            />
            <div className="row between">
              <h3>Wi-Fi no local</h3>
              <Button
                variant="ghost"
                icon={Plus}
                disabled={measures.length >= 20}
                onClick={() => {
                  reset()
                  setMeasures([...measures, { place: '', signal: NaN, loss: NaN }])
                }}
              >
                Medição
              </Button>
            </div>
            {measures.map((m, i) => (
              <div className="measure" key={i}>
                <Field label="Ambiente">
                  <input
                    value={m.place}
                    placeholder="Recepção"
                    maxLength={70}
                    onChange={(e) => changeMeasure(i, { place: e.target.value })}
                  />
                </Field>
                <Field label="dBm">
                  <input
                    type="number"
                    min={-120}
                    max={-1}
                    value={Number.isNaN(m.signal) ? '' : m.signal}
                    placeholder="−68"
                    onChange={(e) => changeMeasure(i, { signal: e.target.valueAsNumber })}
                  />
                </Field>
                <Field label="Perda %">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step=".1"
                    value={Number.isNaN(m.loss) ? '' : m.loss}
                    placeholder="0"
                    onChange={(e) => changeMeasure(i, { loss: e.target.valueAsNumber })}
                  />
                </Field>
                <IconButton
                  label="Remover medição"
                  icon={Trash2}
                  onClick={() => {
                    reset()
                    setMeasures(measures.filter((_, n) => n !== i))
                  }}
                />
              </div>
            ))}
            <label className="check-inline">
              <input
                type="checkbox"
                checked={ack}
                onChange={(e) => {
                  if (!e.target.checked) reset()
                  setAck(e.target.checked)
                }}
              />{' '}
              Tenho autorização e revisei os dados para remover segredos.
            </label>
            {!evidence && <ErrorLine error={error} />}
            <Button icon={Activity} onClick={inspect}>
              Analisar dados
            </Button>
          </fieldset>
        </Surface>
        <div ref={target} className="lab-target">
          <Surface
            title="Relatório técnico"
            tools={
              <Badge tone="purple" dot={false}>
                Análise local
              </Badge>
            }
          >
            {!evidence ? (
              <>
                <Empty
                  icon={Wifi}
                  title="Aguardando dados da visita"
                  detail="Os resultados vão indicar evidências, impacto e testes de confirmação."
                />
                <div className="pad">
                  <Info>
                    Sem medições locais, a cobertura de Wi-Fi fica pendente. O portal não se conecta ao
                    equipamento.
                  </Info>
                </div>
              </>
            ) : (
              <div className="pad stack">
                <Findings findings={analyze(evidence)} />
                <ErrorLine error={error} />
                <Field label="Parecer do técnico" hint="Revise o conteúdo antes de registrar na ficha.">
                  <textarea
                    rows={5}
                    value={summary}
                    disabled={busy}
                    onChange={(e) => setSummary(e.target.value)}
                    placeholder="Registre a conclusão e os próximos testes."
                    maxLength={3000}
                  />
                </Field>
                {p.ai ? (
                  <Button
                    disabled={busy || !asset}
                    busy={generating}
                    icon={Sparkles}
                    variant="secondary"
                    onClick={() =>
                      p.show(<SummaryConfirm evidence={evidence} confirm={() => void summarize()} />)
                    }
                  >
                    {generating ? 'Preparando resumo local…' : 'Resumir com IA local'}
                  </Button>
                ) : (
                  <p className="muted small">
                    IA opcional desativada. As conclusões acima usam regras locais.
                  </p>
                )}
                {!asset && (
                  <Info>Selecione um equipamento nos dados da visita para salvar o relatório.</Info>
                )}
                <Button icon={Save} busy={busy && !generating} disabled={busy || !asset} onClick={save}>
                  Salvar diagnóstico
                </Button>
              </div>
            )}
          </Surface>
        </div>
      </div>
      <Surface title="Diagnósticos salvos">
        <LabHistory items={reports} />
      </Surface>
    </>
  )
}

function DesignView({ id }: { id: number }) {
  const p = usePortal(),
    d = p.designs.find((r) => r.id === id)!
  const a = p.asset(d.assetId)!
  const matching = d.proposal.startsWith(
    '# Nexo | ' + revision + ' | ' + a.model + ' | RouterOS ' + a.os + '\n',
  )
  return (
    <Modal
      title={'Proposta #' + id}
      description={p.company(a.unitId)?.name + ' · ' + a.name + ' · ' + d.mode}
      wide
    >
      <div className="modal-body stack">
        {d.checkedAt ? (
          <Info tone="green" icon={ShieldCheck}>
            Teste registrado por {personName(p.person(d.checkedBy))} em {stamp(d.checkedAt)}. {d.bench}
          </Info>
        ) : (
          <Info tone="orange">
            Pendente de teste em bancada. O download desta proposta é um documento de revisão.
          </Info>
        )}
        {!matching && (
          <Info tone="red">Modelo ou versão atual diferente da proposta. Gere outra prévia.</Info>
        )}
        <pre className="code-block">{d.proposal}</pre>
      </div>
      <div className="modal-foot">
        <div className="actions">
          <Button
            variant="secondary"
            icon={Download}
            onClick={() =>
              saveFile(
                'proposta-' + d.id + '.txt',
                'REVISÃO TÉCNICA · NÃO IMPORTAR DIRETAMENTE\n\n' + d.proposal,
              )
            }
          >
            Baixar prévia
          </Button>
          {d.checkedAt ? (
            <Button
              disabled={!matching}
              icon={Download}
              onClick={() => saveFile('bancada-' + d.id + '.rsc', d.proposal)}
            >
              Baixar .rsc de bancada
            </Button>
          ) : (
            <Button
              disabled={!matching}
              icon={FlaskConical}
              onClick={() => p.show(<BenchForm design={d} />)}
            >
              Registrar teste
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
function BenchForm({ design: d }: { design: Design }) {
  const p = usePortal()
  return (
    <FormModal
      title="Registrar teste de bancada"
      description="Marque somente os testes que executou no equipamento. O portal não valida o hardware nem aplica alterações."
      submit="Registrar resultado"
      onSave={async (fd) => {
        await p.mutate(
          '/designs/' + d.id,
          { checks: benchChecks.map((_, i) => fd.has('check' + i)), bench: text(fd, 'bench') },
          'PATCH',
          'Registro salvo.',
        )
        p.show(<DesignView id={d.id} />)
        return false
      }}
    >
      {benchChecks.map((label, i) => (
        <label key={label} className="wide check-inline">
          <input type="checkbox" name={'check' + i} required />
          {label}
        </label>
      ))}
      <Field label="Resultado, evidências e plano de retorno" full>
        <textarea name="bench" required minLength={10} rows={4} maxLength={1500} />
      </Field>
    </FormModal>
  )
}
function configFor(asset?: Asset): Config {
  const model = models.find((m) => m === asset?.model) ?? models[0]
  return { ...emptyConfig, model, os: asset?.os || emptyConfig.os }
}
const ports = ['ether1', 'ether2', 'ether3', 'ether4', 'ether5']
function Topology({ config: d }: { config: Config }) {
  const h = d.links.length * 48 + 24,
    mid = h / 2
  const duplicate = new Set([d.lan, ...d.links.map((w) => w.port)]).size !== d.links.length + 1
  return (
    <div className="topology">
      <svg
        viewBox={'0 0 412 ' + h}
        role="img"
        aria-label={'Diagrama de ' + d.links.length + ' links na LAN ' + d.lan}
      >
        {d.links.map((w, i) => {
          const y = 36 + i * 48,
            to = mid + (i - (d.links.length - 1) / 2) * 15,
            standby = d.mode === modes[0] && i > 0
          return (
            <g key={i}>
              <path
                d={'M 109 ' + y + ' C 154 ' + y + ' 137 ' + to + ' 175 ' + to}
                stroke={standby ? '#97a3be' : '#8978ed'}
                strokeWidth="1.8"
                fill="none"
                strokeDasharray={standby ? '5 3' : undefined}
              />
              <rect x="5" y={y - 17} width="106" height="34" rx="8" fill="white" stroke="#dcdff0" />
              <circle cx="19" cy={y} r="4" fill={standby ? '#91a0bd' : '#6e59e9'} />
              <text x="29" y={y + 4}>
                Link {i + 1}
              </text>
              <text x="68" y={y + 4} className="port">
                {w.port}
              </text>
            </g>
          )
        })}
        <path d={'M 264 ' + mid + ' H 321'} stroke="#24b099" strokeWidth="1.9" />
        <rect x="170" y={mid - 37} width="100" height="74" rx="11" fill="#272e4d" />
        <Router x={207} y={mid - 26} size={26} color="#bdadff" />
        <text x="220" y={mid + 19} fill="white" textAnchor="middle" className="router-text">
          MikroTik
        </text>
        <rect x="317" y={mid - 26} width="88" height="52" rx="8" stroke="#a8ded7" fill="#e5f9f4" />
        <text x="361" y={mid - 4} textAnchor="middle">
          LAN
        </text>
        <text x="361" y={mid + 13} textAnchor="middle" className="port">
          {d.lan}
        </text>
      </svg>
      <p>
        {duplicate
          ? 'Existem portas repetidas.'
          : d.mode + ' · ' + (d.address ? d.address + '/' + d.prefix : d.links.length + ' links')}
      </p>
    </div>
  )
}
export function Configurator() {
  const p = usePortal()
  const target = useRef<HTMLDivElement>(null)
  const first = p.asset(p.route.id || 0)
  const [aid, choose] = useState(first?.id || 0),
    [d, set] = useState<Config>(() => configFor(first)),
    [error, setError] = useState(''),
    [preview, show] = useState('')
  const asset = p.asset(aid)
  const matchModel = asset && asset.model === d.model && asset.os === d.os && asset.kind === 'Roteador'
  function update(patch: Partial<Config>) {
    set({ ...d, ...patch })
    show('')
    setError('')
  }
  const link = (i: number, patch: Partial<Config['links'][number]>) =>
    update({ links: d.links.map((w, n) => (n === i ? { ...w, ...patch } : w)) })
  const select = (v: number) => {
    const next = configFor(p.asset(v))
    choose(v)
    update(!aid ? { os: next.os, model: next.model } : next)
  }
  const render = () => {
    const parsed = configSchema.safeParse(d)
    if (!parsed.success) {
      setError(
        'Confira o modelo, a versão numérica do RouterOS 7 (7.12 ou posterior), serviços e endereços IPv4.',
      )
      return
    }
    try {
      show(buildProposal(parsed.data))
      setError('')
      if (window.innerWidth <= 800)
        requestAnimationFrame(() => target.current?.scrollIntoView({ block: 'start' }))
    } catch (e) {
      setError(errText(e))
    }
  }
  const save = async () => {
    try {
      const { id } = await p.mutate('/designs', { assetId: aid, config: d })
      p.show(<DesignView id={id} />)
    } catch (e) {
      setError(errText(e))
    }
  }
  return (
    <>
      <Heading
        title="Configurador MikroTik"
        subtitle="Prepare um roteador novo com dois a quatro links estáticos."
      >
        <Badge tone="purple" dot={false}>
          Modelo {revision}
        </Badge>
      </Heading>
      <Info tone="orange" icon={FlaskConical}>
        Proposta para bancada com portas livres, sem configuração prévia. Revise o endereçamento, o acesso
        local e a política IPv6. Não há conexão com o roteador.
      </Info>
      <div className="lab-grid config-grid">
        <Surface title="Parâmetros">
          <div className="pad stack">
            <DevicePicker selected={aid} choose={select} routerOnly />
            <div className="fields">
              <Field label="Modelo">
                <select
                  value={d.model}
                  onChange={(e) => update({ model: e.target.value as Config['model'] })}
                >
                  {models.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
              <Field label="RouterOS">
                <input value={d.os} maxLength={15} onChange={(e) => update({ os: e.target.value })} />
              </Field>
            </div>
            <Segments
              value={d.mode}
              options={modes}
              onChange={(v) => update({ mode: v as Config['mode'] })}
            />
            <p className="muted small">
              {d.mode === modes[0]
                ? 'O primeiro link disponível tem preferência. A verificação por ping se limita ao gateway.'
                : 'O PCC distribui pares de endereços entre os links. A troca de operadora pode interromper conexões existentes.'}
            </p>
            {d.links.map((w, i) => (
              <div className="wan-box" key={i}>
                <div className="row between">
                  <h3>
                    Link {i + 1} {d.mode === modes[0] && (i ? '· Reserva' : '· Principal')}
                  </h3>
                  {d.links.length > 2 && (
                    <IconButton
                      icon={Trash2}
                      label="Remover link"
                      onClick={() => update({ links: d.links.filter((_, n) => i !== n) })}
                    />
                  )}
                </div>
                <div className="fields">
                  <Field label="Porta">
                    <select value={w.port} onChange={(e) => link(i, { port: e.target.value })}>
                      {ports.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Conexão">
                    <select
                      value={w.type}
                      onChange={(e) => link(i, { type: e.target.value as typeof w.type })}
                    >
                      {gateways.map((v) => (
                        <option key={v}>{v}</option>
                      ))}
                    </select>
                  </Field>
                  {w.type === 'Estático' ? (
                    <>
                      <Field label="IPv4 e prefixo">
                        <span className="cidr">
                          <input
                            value={w.address}
                            onChange={(e) => link(i, { address: e.target.value })}
                          />
                          <input
                            aria-label={'Prefixo do link ' + (i + 1)}
                            type="number"
                            min="8"
                            max="30"
                            value={w.prefix || ''}
                            onChange={(e) => link(i, { prefix: +e.target.value })}
                          />
                        </span>
                      </Field>
                      <Field label="Gateway">
                        <input value={w.gateway} onChange={(e) => link(i, { gateway: e.target.value })} />
                      </Field>
                    </>
                  ) : (
                    <div className="wide">
                      <Info tone="orange">Esta combinação não é suportada pelo modelo de bancada.</Info>
                    </div>
                  )}
                </div>
              </div>
            ))}
            {d.links.length < 4 && (
              <Button
                icon={Plus}
                variant="secondary"
                onClick={() => update({ links: [...d.links, emptyLink(d.links.length)] })}
              >
                Adicionar link
              </Button>
            )}
            <h3>Rede local</h3>
            <div className="fields">
              <Field label="Porta LAN">
                <select value={d.lan} onChange={(e) => update({ lan: e.target.value })}>
                  {ports.map((v) => (
                    <option key={v}>{v}</option>
                  ))}
                </select>
              </Field>
              <Field label="IPv4 e prefixo">
                <span className="cidr">
                  <input value={d.address} onChange={(e) => update({ address: e.target.value })} />
                  <input
                    aria-label="Prefixo LAN"
                    type="number"
                    min={8}
                    max={30}
                    value={d.prefix || ''}
                    onChange={(e) => update({ prefix: +e.target.value })}
                  />
                </span>
              </Field>
            </div>
            <fieldset className="check-inline wrap">
              <legend>Serviços permitidos pela LAN</legend>
              {(['WinBox', 'SSH', 'ICMP'] as const).map((s) => (
                <label key={s} className="check-inline">
                  <input
                    type="checkbox"
                    checked={d.services.includes(s)}
                    onChange={(e) =>
                      update({
                        services: e.target.checked
                          ? [...d.services, s]
                          : d.services.filter((v) => v !== s),
                      })
                    }
                  />
                  {s}
                </label>
              ))}
            </fieldset>
            <ErrorLine error={error} />
            <Button icon={ArrowRight} onClick={render}>
              Gerar prévia
            </Button>
          </div>
        </Surface>
        <div className="preview-pane lab-target" ref={target}>
          <Surface title="Prévia da proposta">
            {preview ? (
              <div className="pad stack">
                <Info icon={Check}>
                  Prévia gerada. Confirme as portas, o NAT, as rotas e o firewall antes do teste.
                </Info>
                <pre className="code-block">{preview}</pre>
                {!matchModel && (
                  <Info tone="orange">
                    {asset
                      ? 'O modelo e a versão precisam coincidir com a ficha selecionada.'
                      : 'Selecione uma ficha compatível antes de gerar para poder salvar a proposta.'}
                  </Info>
                )}
                <Button icon={Save} disabled={!matchModel} onClick={() => void save()}>
                  Salvar para revisão
                </Button>
              </div>
            ) : (
              <div className="pad stack">
                <Topology config={d} />
                <div className="stack tight">
                  <h3>Mapa das portas</h3>
                  <p className="muted small">
                    O desenho acompanha os parâmetros do formulário. Gere a prévia para revisar endereços,
                    NAT, firewall IPv4 e rotas.
                  </p>
                </div>
              </div>
            )}
          </Surface>
        </div>
      </div>
      <Surface title="Propostas salvas">
        <LabHistory items={p.designs.filter((r) => !aid || r.assetId === aid)} />
      </Surface>
    </>
  )
}
