import { useEffect, useId, useState, useRef, useLayoutEffect, type ReactNode } from 'react'
import { ChevronDown, Download, FileText, LoaderCircle, ShieldCheck, type LucideIcon } from 'lucide-react'
import type { Access, Permission } from '../../shared/permissions.ts'
import type { DocumentInfo } from '../../shared/clients.ts'
import type { EventView } from '../../shared/views.ts'
import { Button, ErrorLine, Field, Badge, Empty } from '../ui.tsx'
import {
  api,
  request,
  saveFile,
  errText,
  match,
  stamp,
  personName,
  size,
  text,
  usePortal,
} from '../portal.tsx'
import './business.css'
export function allowed(a: Access, key: Permission) {
  const set = a.permissions
  return (
    set.includes(key) &&
    (!key.startsWith('infra.') ||
      (!a.external && set.includes('operations.technical') && set.includes('infra.access'))) &&
    (!key.startsWith('financial.') || set.includes('financial.access')) &&
    (!key.startsWith('contracts.') || set.includes('contracts.access')) &&
    (!key.startsWith('clients.') || set.includes('clients.access'))
  )
}
export function useCan() {
  const p = usePortal()
  return (...keys: Permission[]) => keys.every((k) => allowed(p.access, k))
}
export function useRemote<T>(path: string | undefined) {
  const p = usePortal()
  const key = path + '|' + JSON.stringify(p.access)
  const [result, set] = useState<{ key: string; value?: T; error?: string }>()
  const [epoch, invalidate] = useState(0)
  useEffect(() => {
    if (!path) return
    let alive = true
    api<T>(path)
      .then((value) => {
        if (alive) set({ key, value })
      })
      .catch((e) => {
        if (alive) set({ key, error: errText(e) })
      })
    return () => {
      alive = false
    }
  }, [key, path, p.access, epoch])
  return {
    data: result?.key === key ? result.value : undefined,
    error: result?.key === key ? result.error : undefined,
    retry: () => invalidate((n) => n + 1),
    loading: !!path && result?.key !== key,
  }
}
export function Wait({ error, retry }: { error?: string; retry?: () => void }) {
  return error ? (
    <div className="stack">
      <ErrorLine error={error} />
      {retry && (
        <Button variant="secondary" onClick={retry}>
          Tentar novamente
        </Button>
      )}
    </div>
  ) : (
    <div className="biz-wait" role="status">
      <LoaderCircle size={19} className="spin" /> Carregando…
    </div>
  )
}
export type Tab = [string, string, number?]
export function Tabs({
  items,
  active,
  onPick,
  label = 'Seções',
}: {
  items: (Tab | false | undefined | null)[]
  active: string
  onPick: (v: string) => void
  label?: string
}) {
  const nav = useRef<HTMLElement>(null)
  useLayoutEffect(() => {
    const el = nav.current
    const item = el?.querySelector('[aria-current]')
    if (!el || !item || el.scrollWidth <= el.clientWidth) return
    const box = el.getBoundingClientRect(),
      tab = item.getBoundingClientRect()
    if (tab.left < box.left || tab.right > box.right)
      el.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2
  }, [active])
  return (
    <nav ref={nav} className="biz-tabs" aria-label={label}>
      {items.map(
        (t) =>
          t && (
            <button
              type="button"
              key={t[0]}
              aria-current={active === t[0] ? 'page' : undefined}
              onClick={() => onPick(t[0])}
            >
              {t[1]}
              {t[2] !== undefined && <span>{t[2]}</span>}
            </button>
          ),
      )}
    </nav>
  )
}
export function SummaryCards({ items }: { items: [string, ReactNode, LucideIcon, string?, string?][] }) {
  return (
    <div className="biz-metrics">
      {items.map(([title, value, Icon, hint, tone]) => (
        <div key={title} className={'biz-metric ' + (tone || '')}>
          <div>
            <span>{title}</span>
            <Icon size={17} />
          </div>
          <strong>{value}</strong>
          {hint && <small>{hint}</small>}
        </div>
      ))}
    </div>
  )
}
export function Status({ value }: { value: string }) {
  const tone = [
    'Ativo',
    'Pago',
    'Paga',
    'Aprovada',
    'Aprovado',
    'Assinado',
    'Aplicado',
    'Quitada',
    'Concluída',
  ].includes(value)
    ? 'green'
    : ['Vencido', 'Vencida', 'Cancelado', 'Cancelada', 'Negada', 'Reprovado', 'Estornado'].includes(value)
      ? 'red'
      : ['Em negociação', 'Em aberto', 'Aguardando início', 'Enviada'].includes(value)
        ? 'blue'
        : ['Parcial', 'Suspenso', 'Pendente', 'Aguardando aprovação', 'Aguardando assinatura'].includes(
              value,
            )
          ? 'orange'
          : 'gray'
  return <Badge tone={tone}>{value}</Badge>
}
export function InfoList({ items }: { items: (false | undefined | null | [string, ReactNode])[] }) {
  return (
    <dl className="biz-details">
      {items.map(
        (r) =>
          r && (
            <div key={r[0]}>
              <dt>{r[0]}</dt>
              <dd>{r[1] === '' || r[1] === null || r[1] === undefined ? '—' : r[1]}</dd>
            </div>
          ),
      )}
    </dl>
  )
}
export function Title({ children }: { children: ReactNode }) {
  return <h3 className="wide biz-subtitle">{children}</h3>
}
export function Check({
  label,
  name,
  checked,
  onChange,
  value,
  initial,
  disabled = false,
}: {
  label: ReactNode
  name?: string
  checked?: boolean
  value?: string | number
  initial?: boolean
  onChange?: (v: boolean) => void
  disabled?: boolean
}) {
  return (
    <label className="check-inline">
      <input
        type="checkbox"
        name={name}
        value={value}
        disabled={disabled}
        defaultChecked={initial}
        checked={checked}
        onChange={onChange ? (e) => onChange(e.target.checked) : undefined}
      />
      {label}
    </label>
  )
}
export function ChooseCompany({
  value,
  set,
  optional = false,
  disabled = false,
}: {
  value: number
  set: (id: number) => void
  optional?: boolean
  disabled?: boolean
}) {
  const p = usePortal(),
    id = useId()
  const [query, search] = useState(''),
    [open, toggle] = useState(false),
    [index, pick] = useState(0)
  const rows = p.companies.filter((c) => match(query, c.name, c.doc, c.details?.alias))
  const selected = p.companies.find((c) => c.id === value)
  function select(v: number) {
    set(v)
    search('')
    toggle(false)
    pick(0)
  }
  return (
    <div
      className="field biz-picker wide"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) {
          toggle(false)
          search('')
        }
      }}
    >
      <label htmlFor={id}>Cliente</label>
      <div>
        <input
          id={id}
          autoComplete="off"
          placeholder={optional ? 'Todos os clientes' : 'Pesquisar cliente por nome ou documento'}
          role="combobox"
          aria-expanded={open}
          aria-controls={id + '-list'}
          aria-autocomplete="list"
          aria-activedescendant={open && rows[index] ? id + '-' + rows[index].id : undefined}
          disabled={disabled}
          value={open ? query : selected?.name || ''}
          onFocus={() => toggle(true)}
          onClick={() => toggle(true)}
          onChange={(e) => {
            search(e.target.value)
            pick(0)
            toggle(true)
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && open) {
              e.preventDefault()
              toggle(false)
              search('')
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              toggle(true)
              const n = Math.min(
                Math.max(0, index + (e.key === 'ArrowDown' ? 1 : -1)),
                Math.max(rows.length - 1, 0),
              )
              pick(n)
              document.getElementById(id + '-' + rows[n]?.id)?.scrollIntoView({ block: 'nearest' })
            }
            if (e.key === 'Enter' && open) {
              e.preventDefault()
              if (rows[index]) select(rows[index].id)
            }
          }}
        />
        <ChevronDown size={16} />
      </div>
      {open && (
        <div role="listbox" id={id + '-list'} aria-label="Clientes disponíveis">
          {optional && (
            <button type="button" role="option" aria-selected={!value} onClick={() => select(0)}>
              Todos os clientes
            </button>
          )}
          {rows.map((r, i) => (
            <button
              type="button"
              key={r.id}
              id={id + '-' + r.id}
              role="option"
              aria-selected={value === r.id}
              className={i === index ? 'highlight' : ''}
              onClick={() => select(r.id)}
            >
              {r.name}
              {r.doc && <small>{r.doc}</small>}
            </button>
          ))}
          {!rows.length && <p>Nenhum cliente encontrado.</p>}
        </div>
      )}
    </div>
  )
}
export const unitsFrom = (v: string) => Math.round(Number(v.replace(',', '.')) * 100)
export const currencyField = (fd: FormData, key: string) => unitsFrom(text(fd, key))
export function Amount({
  label,
  name,
  value = 0,
  required = false,
  disabled = false,
  max = 9999999999.99,
  min = 0,
  percent = false,
  onChange,
}: {
  label: string
  name: string
  value?: number
  required?: boolean
  disabled?: boolean
  max?: number
  min?: number
  percent?: boolean
  onChange?: (n: number) => void
}) {
  return (
    <Field label={label + ' (' + (percent ? '%' : 'R$') + ')'}>
      <input
        name={name}
        type="number"
        step="0.01"
        min={min}
        max={max}
        disabled={disabled}
        required={required}
        defaultValue={value ? value / 100 : ''}
        placeholder="0,00"
        onChange={onChange ? (e) => onChange(unitsFrom(e.target.value)) : undefined}
      />
    </Field>
  )
}
export function Upload({
  label = 'Arquivo',
  name = 'file',
  required = true,
  accept = '.pdf,.jpg,.jpeg,.png',
  hint = 'PDF, JPG ou PNG de até 5 MB.',
}: {
  label?: string
  name?: string
  required?: boolean
  accept?: string
  hint?: string
}) {
  return (
    <Field label={label} hint={hint} full>
      <input type="file" name={name} required={required} accept={accept} />
    </Field>
  )
}
export function getFile(fd: FormData, name = 'file', limit = 5 * 1024 * 1024) {
  const f = fd.get(name)
  if (!(f instanceof File) || !f.size) return null
  if (f.size > limit) throw new Error('Arquivo maior que o limite permitido.')
  return f
}
export async function sendFile(base: string, file: File, extra = '') {
  return api<{ id: number }>(base + '?name=' + encodeURIComponent(file.name) + extra, file, 'POST')
}
export async function fileAction(path: string, name: string, body?: unknown, preview = false) {
  const response = await request(path, body)
  const data = await response.blob()
  if (preview) {
    const url = URL.createObjectURL(data)
    window.open(url, '_blank', 'noopener,noreferrer')
    setTimeout(() => URL.revokeObjectURL(url), 120000)
  } else {
    const encoded = response.headers.get('Content-Disposition')?.split("filename*=UTF-8''")[1]
    saveFile(name || (encoded ? decodeURIComponent(encoded) : 'documento'), data)
  }
}
export function FileButton({
  path,
  name,
  label = 'Baixar',
  body,
  preview = false,
  after,
}: {
  path: string
  name: string
  label?: string
  body?: unknown
  preview?: boolean
  after?: () => Promise<void>
}) {
  const [busy, set] = useState(false)
  const p = usePortal()
  return (
    <Button
      busy={busy}
      icon={preview ? FileText : Download}
      variant="secondary"
      onClick={async () => {
        set(true)
        try {
          await fileAction(path, name, body, preview)
          await after?.()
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
export function DocumentRow({ item, children }: { item: DocumentInfo; children: ReactNode }) {
  return (
    <div className="biz-line">
      <FileText size={20} />
      <div>
        <strong>{item.name}</strong>
        <small>
          {item.kind} · v{item.version} · {size(item.bytes)} · {stamp(item.createdAt)}
          {item.locked ? ' · Protegido' : ''}
          {item.confidential ? ' · Confidencial' : ''}
          {item.shared ? ' · Compartilhado' : ''}
        </small>
      </div>
      <div className="actions">{children}</div>
    </div>
  )
}
export function Timeline({ events, audit = false }: { events: EventView[]; audit?: boolean }) {
  const p = usePortal()
  if (!events.length)
    return <Empty title="Nenhuma atividade" detail="Os eventos registrados serão exibidos aqui." />
  const user = (id?: number | null) => (id ? personName(p.person(id)) : 'Serviço de rotinas')
  return (
    <ol className="biz-timeline">
      {events.map((e) => (
        <li key={e.id}>
          <div className="biz-event">
            <strong>{e.event}</strong>
            {audit && <Status value={e.result} />}
          </div>
          <small>
            {stamp(e.at)} · {user(e.userId)} · {e.origin}
          </small>
          {e.reason && <p>{e.reason}</p>}
          {audit && (
            <div className="biz-audit">
              <ShieldCheck size={15} />
              {e.profiles?.join(', ')} · {e.permission} · {e.ip || 'Local'}
              {e.requester && <span>Solicitação de {user(e.requester)}</span>}
              {e.approver && <span>Decisão de {user(e.approver)}</span>}
            </div>
          )}
          {!!(e.previous || e.following) && (
            <details>
              <summary>Conferir alterações</summary>
              <div className="biz-diff">
                {[e.previous, e.following].map((obj, i) => (
                  <div key={i}>
                    <b>{i ? 'Depois' : 'Antes'}</b>
                    <pre>{obj ? JSON.stringify(obj, null, 2) : '—'}</pre>
                  </div>
                ))}
              </div>
            </details>
          )}
        </li>
      ))}
    </ol>
  )
}
