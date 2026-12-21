import {
  useEffect,
  useId,
  useRef,
  useState,
  type ButtonHTMLAttributes,
  type FormEvent,
  type ReactNode,
} from 'react'
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Inbox,
  LoaderCircle,
  Search,
  X,
  type LucideIcon,
} from 'lucide-react'
import { priorities, type CopyFile, type Priority, type Status } from '../shared/model.ts'
import { downloadAttachment, errText, initials, usePortal } from './portal.tsx'
import type { CSSProperties } from 'react'

export function RecordTable({ columns, children }: { columns: string[]; children: ReactNode }) {
  const vars = Object.fromEntries(
    columns.map((label, i) => ['--label-' + (i + 1), JSON.stringify(label)]),
  ) as CSSProperties
  return (
    <div className="table-scroll">
      <table className="data-table record-table" style={vars}>
        <thead>
          <tr>
            {columns.map((col, i) => (
              <th key={i} scope="col">
                {col}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
type Tone = 'purple' | 'blue' | 'red' | 'green' | 'orange' | 'gray' | 'pink' | 'teal'
export function Brand() {
  return (
    <span className="brand">
      <img src="/nexo.svg" alt="" />
      Nexo
    </span>
  )
}
export function Button({
  variant = 'primary',
  icon: Icon,
  children,
  className = '',
  busy,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet'
  icon?: LucideIcon
  busy?: boolean
}) {
  return (
    <button type="button" className={`btn ${variant} ${className}`} disabled={busy || disabled} {...rest}>
      {busy ? <LoaderCircle size={16} className="spin" /> : Icon && <Icon size={17} strokeWidth={2} />}{' '}
      {children}
    </button>
  )
}
export function IconButton({
  icon: Icon,
  label,
  onClick,
  disabled = false,
  className = '',
  size = 18,
}: {
  icon: LucideIcon
  label: string
  onClick: () => void
  disabled?: boolean
  className?: string
  size?: number
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className={'icon-btn ' + className}
    >
      <Icon size={size} />
    </button>
  )
}
export function Heading({
  title,
  subtitle,
  children,
  back,
}: {
  title: ReactNode
  subtitle?: ReactNode
  children?: ReactNode
  back?: () => void
}) {
  return (
    <div className="page-heading">
      <div className="title-group">
        {back && <IconButton icon={ArrowLeft} label="Voltar" onClick={back} className="outlined" />}
        <div>
          <h1>{title}</h1>
          {subtitle && <div className="subtitle">{subtitle}</div>}
        </div>
      </div>
      <div className="actions">{children}</div>
    </div>
  )
}
export function Surface({
  title,
  tools,
  children,
  className = '',
  subtitle,
}: {
  title?: ReactNode
  tools?: ReactNode
  children: ReactNode
  className?: string
  subtitle?: string
}) {
  return (
    <section className={'surface ' + className}>
      {(title || tools) && (
        <div className="surface-title">
          <div>
            <h2>{title}</h2>
            {subtitle && <p className="muted small">{subtitle}</p>}
          </div>
          {tools}
        </div>
      )}
      {children}
    </section>
  )
}
export function Empty({
  icon: Icon = Inbox,
  title = 'Nenhum resultado',
  detail = 'Experimente alterar a busca ou os filtros.',
  children,
}: {
  icon?: LucideIcon
  title?: string
  detail?: string
  children?: ReactNode
}) {
  return (
    <div className="empty">
      <span className="tile purple">
        <Icon size={23} />
      </span>
      <strong>{title}</strong>
      <p>{detail}</p>
      {children}
    </div>
  )
}
export function Avatar({
  name,
  id = 0,
  round = false,
  large = false,
}: {
  name: string
  id?: number
  round?: boolean
  large?: boolean
}) {
  const tone = ['purple', 'teal', 'blue', 'orange', 'pink', 'purple', 'blue', 'green'][id % 8]
  return (
    <span aria-hidden className={`avatar ${tone} ${round ? 'round' : ''} ${large ? 'large' : ''}`}>
      {initials(name)}
    </span>
  )
}
export function Badge({
  tone = 'gray',
  children,
  dot = true,
}: {
  tone?: Tone
  children: ReactNode
  dot?: boolean
}) {
  return (
    <span className={'badge ' + tone}>
      {dot && <i />}
      {children}
    </span>
  )
}
export function StatusTag({ status }: { status: Status }) {
  const colors = {
    Aberto: 'blue',
    'Em atendimento': 'purple',
    'Aguardando cliente': 'orange',
    Resolvido: 'green',
  } as const
  return <Badge tone={colors[status]}>{status}</Badge>
}
export const priorityColors: Record<Priority, string> = {
  Urgente: '#f35f74',
  Alta: '#f6a348',
  Média: '#7565ec',
  Baixa: '#27bc9c',
}
export function PriorityTag({ priority: p }: { priority: Priority }) {
  return (
    <span className="priority">
      <span style={{ color: priorityColors[p] }} aria-hidden>
        {[0, 1, 2, 3].map((i) => (
          <i key={i} className={i <= priorities.indexOf(p) ? 'on' : ''} />
        ))}
      </span>
      {p}
    </span>
  )
}
export function SearchBox({
  value,
  set,
  placeholder = 'Buscar...',
}: {
  value: string
  set: (s: string) => void
  placeholder?: string
}) {
  return (
    <div className="searchbox">
      <Search size={17} />
      <input
        value={value}
        aria-label={placeholder}
        onChange={(e) => set(e.target.value)}
        placeholder={placeholder}
      />
      {value && <IconButton label="Limpar busca" icon={X} onClick={() => set('')} size={15} />}
    </div>
  )
}
export function Select({
  label,
  value,
  onChange,
  options,
  icon: Icon,
  className = '',
}: {
  label: string
  value: string | number
  onChange: (v: string) => void
  options: (string | readonly [string | number, string])[]
  icon?: LucideIcon
  className?: string
}) {
  return (
    <label className={'select ' + className}>
      {Icon && <Icon size={16} />}
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => {
          const [v, t] = typeof o === 'string' ? [o, o] : o
          return (
            <option key={v} value={v}>
              {t}
            </option>
          )
        })}
      </select>
      <ChevronDown size={15} className="select-arrow" />
    </label>
  )
}
export function Field({
  label,
  children,
  hint,
  full = false,
}: {
  label: ReactNode
  children: ReactNode
  hint?: ReactNode
  full?: boolean
}) {
  return (
    <label className={'field ' + (full ? 'wide' : '')}>
      <span>{label}</span>
      {children}
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function Info({
  children,
  tone = 'blue',
  icon: Icon = AlertCircle,
}: {
  children: ReactNode
  tone?: Tone
  icon?: LucideIcon
}) {
  return (
    <div className={'info ' + tone}>
      <Icon size={17} />
      <div>{children}</div>
    </div>
  )
}
export function ErrorLine({ error }: { error: string }) {
  return error ? (
    <div role="alert" className="error-line">
      <AlertCircle size={16} />
      {error}
    </div>
  ) : null
}
export function Modal({
  title,
  description,
  children,
  wide = false,
  closable = true,
}: {
  title: string
  description?: string
  children: ReactNode
  wide?: boolean
  closable?: boolean
}) {
  const p = usePortal(),
    ref = useRef<HTMLDialogElement>(null),
    id = useId()
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    const old = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      el.close()
      document.body.style.overflow = old
    }
  }, [])
  return (
    <dialog
      ref={ref}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault()
        if (closable) p.close()
      }}
      className={wide ? 'wide-modal' : ''}
    >
      <div className="modal-title">
        <div>
          <h2 id={id}>{title}</h2>
          {description && <p>{description}</p>}
        </div>
        <IconButton icon={X} label="Fechar" onClick={p.close} disabled={!closable} />
      </div>
      {children}
    </dialog>
  )
}
export function FormModal({
  title,
  description,
  children,
  onSave,
  submit = 'Salvar',
  wide = false,
  danger = false,
  disabled = false,
}: {
  title: string
  description?: string
  children: ReactNode
  onSave: (fd: FormData) => Promise<unknown>
  submit?: string
  wide?: boolean
  danger?: boolean
  disabled?: boolean
}) {
  const p = usePortal()
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    const fd = new FormData(e.currentTarget)
    setError('')
    setBusy(true)
    try {
      const done = await onSave(fd)
      if (done !== false) p.close()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal {...{ title, description, wide }} closable={!busy}>
      <form
        onSubmit={send}
        onInvalidCapture={(event) => {
          const el = event.target as HTMLElement
          const sections = el.closest('details')
          if (sections) sections.open = true
        }}
      >
        <div className="modal-body fields">{children}</div>
        <div className="modal-foot">
          <ErrorLine error={error} />
          <div className="actions">
            <Button variant="secondary" disabled={busy} onClick={p.close}>
              Cancelar
            </Button>
            <Button busy={busy} type="submit" disabled={disabled} variant={danger ? 'danger' : 'primary'}>
              {submit}
            </Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
export function Confirm({
  title,
  description,
  submit,
  onSave,
  danger = false,
}: {
  title: string
  description: string
  submit: string
  onSave: () => Promise<unknown>
  danger?: boolean
}) {
  return (
    <FormModal title={title} submit={submit} danger={danger} onSave={onSave}>
      <p className="wide">{description}</p>
    </FormModal>
  )
}
export function Segments({
  options,
  value,
  onChange,
}: {
  options: readonly string[]
  value: string
  onChange: (s: string) => void
}) {
  return (
    <div className="segments">
      {options.map((v) => (
        <button key={v} type="button" aria-pressed={v === value} onClick={() => onChange(v)}>
          {v}
        </button>
      ))}
    </div>
  )
}
export function More({ onClick, children = 'Ver todos' }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button type="button" className="link more" onClick={onClick}>
      {children} <ArrowRight size={15} />
    </button>
  )
}
export function Details({ rows }: { rows: [string, ReactNode][] }) {
  return (
    <dl className="details">
      {rows.map(([k, v]) => (
        <div key={k}>
          <dt>{k}</dt>
          <dd>{v || '—'}</dd>
        </div>
      ))}
    </dl>
  )
}
export function Paginate<T>({
  items,
  render,
  limit = 12,
}: {
  items: T[]
  render: (part: T[]) => ReactNode
  limit?: number
}) {
  const [index, setIndex] = useState(0)
  const p = Math.max(0, Math.min(index, Math.ceil(items.length / limit) - 1))
  const at = p * limit
  return (
    <>
      {render(items.slice(at, at + limit))}
      {items.length > limit && (
        <div className="pagination">
          <span>
            {at + 1}–{Math.min(at + limit, items.length)} de {items.length}
          </span>
          <IconButton
            label="Página anterior"
            disabled={p === 0}
            icon={ChevronLeft}
            onClick={() => setIndex(p - 1)}
          />
          <span>
            {p + 1} / {Math.ceil(items.length / limit)}
          </span>
          <IconButton
            label="Próxima página"
            disabled={at + limit >= items.length}
            icon={ChevronRight}
            onClick={() => setIndex(p + 1)}
          />
        </div>
      )}
    </>
  )
}
export function DownloadButton({ file, label = false }: { file: CopyFile; label?: boolean }) {
  const p = usePortal()
  const [busy, setBusy] = useState(false)
  const download = async () => {
    try {
      setBusy(true)
      await downloadAttachment(file)
      await p.reload()
    } catch (e) {
      p.toast(errText(e), true)
    } finally {
      setBusy(false)
    }
  }
  return label ? (
    <Button variant="secondary" icon={Download} busy={busy} onClick={download}>
      {file.filename}
    </Button>
  ) : (
    <IconButton label={'Baixar ' + file.filename} icon={Download} disabled={busy} onClick={download} />
  )
}
export function UnitFields({
  unitId,
  setUnit,
  lock = false,
}: {
  unitId: number
  setUnit: (id: number) => void
  lock?: boolean
}) {
  const p = usePortal()
  const companyId = p.unit(unitId)?.companyId ?? 0
  return (
    <>
      <Field label="Cliente">
        <select
          aria-label="Cliente"
          value={companyId || ''}
          disabled={lock || p.me.role === 'client'}
          required
          onChange={(e) => setUnit(p.units.find((u) => u.companyId === +e.target.value)?.id || 0)}
        >
          <option value="" disabled>
            Selecione
          </option>
          {p.companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Unidade">
        <select
          value={unitId || ''}
          name="unitId"
          disabled={lock || p.me.role === 'client'}
          required
          onChange={(e) => setUnit(+e.target.value)}
        >
          <option value="" disabled>
            Selecione
          </option>
          {p.units
            .filter((u) => u.companyId === companyId)
            .map((u) => (
              <option key={u.id} value={u.id}>
                {u.name}
              </option>
            ))}
        </select>
      </Field>
    </>
  )
}
export function AssignedSelect({
  value,
  unitId,
  required = false,
}: {
  value?: number | null
  unitId: number
  required?: boolean
}) {
  const p = usePortal(),
    companyId = p.company(unitId)?.id
  return (
    <Field label="Responsável">
      <select name="assigneeId" key={unitId} defaultValue={value ?? ''} required={required}>
        <option value="">{required ? 'Selecione' : 'Sem responsável'}</option>
        {p.people
          .filter(
            (u) =>
              u.active &&
              u.role !== 'client' &&
              u.technical !== false &&
              u.companies.includes(companyId ?? 0),
          )
          .map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
              {u.id === p.me.id ? ' (você)' : ''}
            </option>
          ))}
      </select>
    </Field>
  )
}
export function CopyText({ value }: { value: string }) {
  const [ok, setOk] = useState(false)
  const p = usePortal()
  return (
    <Button
      variant="secondary"
      icon={ok ? Check : undefined}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          setOk(true)
        } catch {
          p.toast('Copie o texto manualmente neste navegador.', true)
        }
      }}
    >
      {ok ? 'Copiado' : 'Copiar'}
    </Button>
  )
}
