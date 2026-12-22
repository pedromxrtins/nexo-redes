import { createContext, useContext, type ReactNode } from 'react'
import type { Workspace, Person, Unit, Asset, Ticket, Company, CopyFile } from '../shared/model.ts'
export type Page =
  | 'overview'
  | 'tickets'
  | 'companies'
  | 'contracts'
  | 'financial'
  | 'permissions'
  | 'inventory'
  | 'monitor'
  | 'tasks'
  | 'backups'
  | 'diagnostic'
  | 'config'
  | 'rentals'
  | 'team'
  | 'audit'
export type Route = { page: Page; id?: number; filter?: string }
export type Handler = (url: string, body?: unknown, method?: string, success?: string) => Promise<any>
export interface Portal extends Workspace {
  route: Route
  go: (page: Page, id?: number, filter?: string) => void
  show: (node: ReactNode) => void
  close: () => void
  toast: (msg: string, err?: boolean) => void
  mutate: Handler
  reload: () => Promise<void>
  logout: () => Promise<void>
  person: (id: number | null) => Person | undefined
  unit: (id: number) => Unit | undefined
  company: (unitId: number) => Company | undefined
  asset: (id: number) => Asset | undefined
  ticket: (id: number) => Ticket | undefined
}
export const PortalContext = createContext<Portal | null>(null)
export function usePortal() {
  return useContext(PortalContext)!
}
export class ApiError extends Error {
  status: number
  requiresOtp: boolean
  constructor(message: string, status: number, requiresOtp = false) {
    super(message)
    this.status = status
    this.requiresOtp = requiresOtp
  }
}
let viewer: number | undefined
export function setViewer(id?: number) {
  viewer = id
}
export async function request(path: string, body?: unknown, verb?: string) {
  const binary = body instanceof Blob
  const response = await fetch('/api' + path, {
    method: verb ?? (body === undefined ? 'GET' : 'POST'),
    credentials: 'same-origin',
    cache: 'no-store',
    headers: {
      'X-Nexo': 'portal',
      ...(viewer && path !== '/workspace' ? { 'X-Nexo-Actor': String(viewer) } : {}),
      ...(body === undefined
        ? {}
        : { 'Content-Type': binary ? 'application/octet-stream' : 'application/json' }),
    },
    body: body === undefined ? undefined : binary ? body : JSON.stringify(body),
  }).catch(() => {
    throw new ApiError('O serviço local não respondeu. Verifique a conexão e tente novamente.', 0)
  })
  if (!response.ok) {
    const json = await response.json().catch(() => null)
    if (response.status === 401 && !['/login', '/activate', '/invite'].includes(path))
      window.dispatchEvent(new Event('session-expired'))
    throw new ApiError(
      json?.error || 'Não foi possível concluir esta ação.',
      response.status,
      json?.requiresOtp === true,
    )
  }
  return response
}
export async function api<T = unknown>(path: string, body?: unknown, verb?: string): Promise<T> {
  const r = await request(path, body, verb)
  return r.json()
}
export async function fetchFile(id: number) {
  return (await request('/files/' + id)).blob()
}
export function saveFile(name: string, data: Blob | string) {
  const url = URL.createObjectURL(
    typeof data === 'string' ? new Blob([data], { type: 'text/plain;charset=utf-8' }) : data,
  )
  const a = document.createElement('a')
  a.href = url
  a.download = name
  document.body.appendChild(a)
  a.click()
  a.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30000)
}
export async function downloadAttachment(f: CopyFile) {
  const b = await fetchFile(f.id)
  saveFile(f.filename, b)
}
export const size = (n: number) =>
  n < 1024
    ? n + ' B'
    : n < 1024 * 1024
      ? (n / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' KB'
      : (n / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' MB'
export const formatted = (ms: number, opts: Intl.DateTimeFormatOptions) =>
  new Date(ms).toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo', ...opts })
export const stamp = (ms: number) =>
  formatted(ms, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
export const simpleDate = (ms: number) =>
  formatted(ms, { day: '2-digit', month: '2-digit', year: 'numeric' })
export function relative(ms: number) {
  const minutes = Math.floor((Date.now() - ms) / 60000)
  if (minutes < 1) return 'Agora'
  if (minutes < 60) return 'Há ' + minutes + ' min'
  if (minutes < 1440) return 'Há ' + Math.floor(minutes / 60) + ' h'
  if (minutes < 2880) return 'Ontem'
  if (minutes < 10080) return 'Há ' + Math.floor(minutes / 1440) + ' dias'
  return simpleDate(ms)
}
export function brDate(s: string) {
  return s.split('-').reverse().join('/')
}
export function initials(s: string) {
  const words = s.trim().split(' ').filter(Boolean)
  return ((words[0]?.[0] || '?') + (words.length > 1 ? words.at(-1)![0] : '')).toUpperCase()
}
export function text(fd: FormData, key: string) {
  return String(fd.get(key) ?? '').trim()
}
export const normalize = (s: string) =>
  s
    .toLocaleLowerCase('pt-BR')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
export function match(q: string, ...terms: (string | number | undefined | null)[]) {
  const source = normalize(terms.join(' '))
  return normalize(q)
    .trim()
    .split(/\s+/)
    .every((word) => source.includes(word))
}
export function personName(u: Person | undefined) {
  return u?.name ?? 'Equipe técnica'
}
export function errText(e: unknown) {
  return e instanceof Error ? e.message : 'A ação falhou.'
}
export function groupById<T extends { id: number }>(rows: T[]) {
  return new Map(rows.map((row) => [row.id, row]))
}
