import type { Access } from './permissions.ts'
import type { ClientData, UnitData } from './clients.ts'
export const roles = { admin: 'Administrador', tech: 'Técnico', client: 'Cliente' } as const
export type Role = keyof typeof roles
export const statuses = ['Aberto', 'Em atendimento', 'Aguardando cliente', 'Resolvido'] as const
export const priorities = ['Baixa', 'Média', 'Alta', 'Urgente'] as const
export const kinds = [
  'Roteador',
  'Ponto de acesso',
  'Switch',
  'Impressora',
  'Computador',
  'Servidor',
  'Outro',
] as const
export const rentalStates = ['Reservado', 'Retirado', 'Devolvido', 'Cancelado'] as const
export type Status = (typeof statuses)[number]
export type Priority = (typeof priorities)[number]
export type Kind = (typeof kinds)[number]
export interface Company {
  details?: ClientData
  id: number
  name: string
  email: string
  phone: string
  doc: string
  retention: number
  createdAt: number
}
export interface Unit {
  details?: UnitData
  id: number
  companyId: number
  name: string
  address: string
}
export interface Person {
  id: number
  name: string
  email: string
  role: Role
  unitId: number | null
  active: number
  enrolled: number
  username: string | null
  companies: number[]
  technical?: boolean
  profileNames?: string[]
}
export interface Asset {
  id: number
  unitId: number
  name: string
  kind: Kind
  model: string
  ip: string
  os: string
  location: string
  serial: string
  notes: string
  hasVault: number
  shared: number
  configAt: number
  updatedAt: number
  createdAt: number
}
export interface Ticket {
  id: number
  unitId: number
  ownerId: number | null
  requester: string
  assigneeId: number | null
  assets: number[]
  title: string
  description: string
  impact: string
  started: string
  priority: Priority
  status: Status
  createdAt: number
  updatedAt: number
  closedAt: number | null
}
export interface Message {
  id: number
  ticketId: number
  userId: number
  kind: 'reply' | 'note' | 'event'
  body: string
  createdAt: number
}
export interface CopyFile {
  id: number
  assetId: number | null
  ticketId: number | null
  messageId: number | null
  kind: 'backup' | 'export' | 'attachment'
  filename: string
  size: number
  os: string
  stage: 'Antes' | 'Depois' | 'Rotina' | ''
  createdAt: number
  createdBy: number
  expiresAt: number | null
  deletedAt: number | null
}
export interface Pending {
  id: number
  assetId: number
  ticketId: number | null
  reason: 'vault' | 'backup' | 'manual'
  title: string
  assigneeId: number
  due: string
  createdAt: number
  doneAt: number | null
}
export interface Log {
  id: number
  userId: number | null
  companyId: number | null
  assetId: number | null
  ticketId: number | null
  action: string
  createdAt: number
}
export interface Kit {
  id: number
  name: string
  serial: string
  notes: string
  active: number
}
export interface Rental {
  id: number
  kitId: number
  customer: string
  phone: string
  start: string
  end: string
  cents: number
  paid: number
  status: (typeof rentalStates)[number]
  inspection: string
  checkout: string
  createdAt: number
}
export interface Finding {
  category: string
  level: 'Conferir' | 'Registrado' | 'Pendente'
  evidence: string
  impact: string
  action: string
  test: string
}
export interface Measurement {
  place: string
  signal: number
  loss: number
}
export interface Report {
  id: number
  assetId: number
  userId: number
  createdAt: number
  findings: Finding[]
  measurements: Measurement[]
  summary: string
}
export interface Design {
  id: number
  assetId: number
  userId: number
  createdAt: number
  revision: string
  mode: string
  proposal: string
  checkedAt: number | null
  checkedBy: number | null
  bench: string
}
export interface Workspace {
  access: Access
  accessVersion: string
  canOpen: boolean
  me: Person
  security: { initialPassword: boolean; twoFactor: boolean }
  ai: boolean
  rentalsEnabled: boolean
  companies: Company[]
  units: Unit[]
  people: Person[]
  assets: Asset[]
  tickets: Ticket[]
  messages: Message[]
  files: CopyFile[]
  tasks: Pending[]
  logs: Log[]
  kits: Kit[]
  rentals: Rental[]
  reports: Report[]
  designs: Design[]
}
export interface Initial {
  me: Person | null
  first: boolean
}
export type IdResponse = { id: number }
export const DAY = 86400000
const localDay = new Intl.DateTimeFormat('sv-SE', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  timeZone: 'America/Sao_Paulo',
})
export function dateKey(ms = Date.now()) {
  return localDay.format(ms)
}
export function protocol(id: number) {
  return '#' + String(id).padStart(4, '0')
}
export function fileLimit(kind: CopyFile['kind']) {
  return (kind === 'backup' ? 16 : kind === 'attachment' ? 5 : 1) * 1024 * 1024
}
