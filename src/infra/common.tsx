import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  Activity,
  Box,
  Camera,
  Cloud,
  Database,
  FileDown,
  HardDrive,
  Monitor,
  Network,
  Phone,
  Printer,
  RadioTower,
  Router,
  Server,
  Unplug,
  Wifi,
  type LucideIcon,
} from 'lucide-react'
import { api, errText, request, saveFile, text, usePortal, type Portal } from '../portal.tsx'
import { Badge, Button, Field, FormModal, Info, Select, UnitFields } from '../ui.tsx'
import {
  statusName,
  type NodeView,
  type Family,
  type Incident,
  type Agent,
  type Link,
  type JobView,
  type Network as IPNetwork,
  type Activity as Audit,
  type EventRow,
  type Overview,
} from '../../shared/infra.ts'
export type Feed = {
  overview: Overview
  nodes: NodeView[]
  agents: Agent[]
  links: Link[]
  networks: IPNetwork[]
  jobs: JobView[]
  incidents: Incident[]
  events: EventRow[]
  audit: Audit[]
}
export type Scope = {
  tab: string
  company: number
  unit: number
  days: number
  asset: number
  archive: number
}
export type Panel = {
  eventState: { tab: string; query: string }
  changeEventState: (v: { tab: string; query: string }) => void
  severity: string
  setSeverity: (level: string) => void
  scope: Scope
  feed: Feed
  move: (next: Partial<Scope>, id?: number) => void
  open: (n: number) => void
}
export const titleOf = (p: Portal, unit: number) =>
  [p.company(unit)?.name, p.unit(unit)?.name].filter(Boolean).join(' · ')
export const fmt = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 2 })
export const seconds = (ms: number) =>
  new Date(ms).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'medium',
  })
export const duration = (ms: number) => {
  const n = Math.max(0, Math.floor(ms / 1000))
  return [
    n >= 3600 && Math.floor(n / 3600) + ' h',
    Math.floor(n / 60) % 60 > 0 && (Math.floor(n / 60) % 60) + ' min',
    n < 3600 && (n === 0 || n % 60 > 0) && (n % 60) + ' s',
  ]
    .filter(Boolean)
    .join(' ')
}
export function localDate(ms: number) {
  const d = new Date(ms)
  return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}
export const timestamp = (fd: FormData, k: string) => (text(fd, k) ? new Date(text(fd, k)).getTime() : 0)
export const tones = (v: string) =>
  [
    'Crítico',
    'Revogado',
    'Código expirado',
    'Falhou',
    'Sem comunicação',
    'Recusada',
    'Revisão necessária',
  ].includes(v)
    ? 'red'
    : ['Conectado', 'Validada', 'Encerrado', 'Normal', 'Disponível', 'Ativo'].includes(v)
      ? 'green'
      : [
            'Atenção',
            'Proposta',
            'Manutenção',
            'Interrupção solicitada',
            'Revertida',
            'Aguardando instalação',
            'Automações pausadas',
          ].includes(v)
        ? 'orange'
        : ['Cancelada', 'Expirada'].includes(v)
          ? 'gray'
          : 'blue'
export function Label({ value }: { value: string }) {
  return <Badge tone={tones(value)}>{value}</Badge>
}
export function Health({ node }: { node: Pick<NodeView, 'stale' | 'state'> }) {
  const v = node.stale ? 'unknown' : node.state
  return (
    <Badge tone={v === 'down' ? 'red' : v === 'up' ? 'green' : v === 'degraded' ? 'orange' : 'gray'}>
      {node.stale ? 'Desatualizado' : statusName[v]}
    </Badge>
  )
}
const glyph: Record<Family, LucideIcon> = {
  host: Monitor,
  server: Server,
  router: Router,
  ap: Wifi,
  switch: Network,
  printer: Printer,
  camera: Camera,
  recorder: HardDrive,
  phone: Phone,
  ups: Unplug,
  onu: RadioTower,
  olt: RadioTower,
  link: Cloud,
  service: Database,
  flow: Activity,
  unknown: Box,
}
export function DeviceIcon({ n }: { n: NodeView }) {
  const Icon = glyph[n.family]
  return (
    <span aria-hidden className={'nd-icon ' + (n.stale ? 'unknown' : n.state)}>
      <Icon size={18} />
    </span>
  )
}
export function Entity({
  title,
  detail,
  onClick,
  icon,
}: {
  title: ReactNode
  detail?: ReactNode
  onClick?: () => void
  icon?: ReactNode
}) {
  return (
    <div className="nd-entity">
      {icon}
      <div>
        {onClick ? (
          <button type="button" className="nd-name" onClick={onClick}>
            {title}
          </button>
        ) : (
          <strong>{title}</strong>
        )}
        {detail && <small>{detail}</small>}
      </div>
    </div>
  )
}
export function Reason() {
  return (
    <Field label="Justificativa" full>
      <textarea
        name="reason"
        required
        minLength={4}
        maxLength={240}
        rows={3}
        placeholder="Registre o motivo sem incluir credenciais."
      />
    </Field>
  )
}
export function RefreshOnUpdate({ refresh }: { refresh: () => void }) {
  const action = useRef(refresh)
  action.current = refresh
  useEffect(() => {
    const run = () => {
      if (!document.hidden) action.current()
    }
    const timer = window.setInterval(run, 30000)
    window.addEventListener('nexo-monitor', run)
    document.addEventListener('visibilitychange', run)
    return () => {
      clearInterval(timer)
      window.removeEventListener('nexo-monitor', run)
      document.removeEventListener('visibilitychange', run)
    }
  }, [])
  return null
}
export function useOperation() {
  const p = usePortal()
  return async (
    path: string,
    body: unknown,
    verb = 'POST',
    message = 'Alteração registrada',
    workspace = false,
  ) => {
    const r = await api<any>('/infra' + path, body, verb)
    window.dispatchEvent(new Event('nexo-monitor'))
    if (message) p.toast(message)
    if (workspace) await p.reload()
    return r
  }
}
export function ReasonModal({
  title,
  subtitle,
  submit,
  path,
  body,
  danger = false,
  workspace = false,
}: {
  title: string
  subtitle: string
  submit: string
  path: string
  body?: object
  danger?: boolean
  workspace?: boolean
}) {
  const act = useOperation()
  return (
    <FormModal
      title={title}
      description={subtitle}
      danger={danger}
      submit={submit}
      onSave={(fd) =>
        act(path, { ...body, reason: text(fd, 'reason') }, 'POST', 'Decisão registrada', workspace)
      }
    >
      <Reason />
    </FormModal>
  )
}
export function Period({ days, pick }: { days: number; pick: (v: number) => void }) {
  return (
    <Select
      label="Período"
      value={days}
      onChange={(v) => pick(+v)}
      options={[
        [1, 'Últimas 24 horas'],
        [7, 'Últimos 7 dias'],
        [30, 'Últimos 30 dias'],
        [90, 'Últimos 90 dias'],
      ]}
    />
  )
}
export function ExportModal({ unitId, days, link }: { unitId: number; days: number; link?: Link }) {
  const [unit, setUnit] = useState(link?.unitId || unitId)
  return (
    <FormModal
      title={link ? 'Histórico para o provedor' : 'Prontuário técnico'}
      description={link?.name || 'Exporte os registros autorizados de uma unidade.'}
      submit="Baixar relatório"
      onSave={async (fd) => {
        const format = text(fd, 'format')
        const out = await request('/infra/reports', {
          unitId: unit,
          days: Number(text(fd, 'days')),
          format,
          providerId: link?.nodeId,
        })
        saveFile(
          'nexo-' +
            (link ? 'link-' + link.nodeId : 'unidade-' + unit) +
            '-' +
            text(fd, 'days') +
            'd.' +
            format,
          await out.blob(),
        )
      }}
    >
      <UnitFields unitId={unit} setUnit={setUnit} lock={!!link} />
      <Field label="Intervalo">
        <select name="days" defaultValue={days}>
          {[1, 7, 30, 90, 365].map((n) => (
            <option key={n} value={n}>
              {n === 1 ? 'Últimas 24 horas' : 'Últimos ' + n + ' dias'}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Formato">
        <select name="format">
          <option value="pdf">PDF</option>
          <option value="docx">Word (.docx)</option>
        </select>
      </Field>
      <div className="wide">
        <Info icon={FileDown}>
          {link
            ? 'Inclui o desempenho do link escolhido, interrupções e períodos sem medição.'
            : 'Inclui inventário, mapa, serviços, cobertura, licenças e manutenção, conforme o seu acesso.'}{' '}
          Custos, credenciais e notas privadas ficam de fora.
        </Info>
      </div>
    </FormModal>
  )
}
export function FileButton({
  path,
  name,
  label = 'Baixar',
}: {
  path: string
  name: string
  label?: string
}) {
  const p = usePortal(),
    [busy, set] = useState(false)
  return (
    <Button
      variant="secondary"
      icon={FileDown}
      busy={busy}
      onClick={async () => {
        set(true)
        try {
          saveFile(name, await (await request('/infra' + path)).blob())
        } catch (e) {
          p.toast(errText(e), true)
        } finally {
          set(false)
        }
      }}
    >
      {label}
    </Button>
  )
}
