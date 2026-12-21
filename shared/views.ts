import type {
  ServiceLine,
  Terms,
  Change,
  Signature,
  State,
  Kind,
  ChangeKind,
  Review,
  Policy,
  Category,
  CatalogItem,
  Prices,
} from './contracts.ts'
import type { Permission } from './permissions.ts'
import type { DocumentInfo } from './clients.ts'
import type { FinancialStats, Receivable } from './finance.ts'
export type VisibleTerms = Partial<Omit<Terms, 'services'>> &
  Pick<Terms, 'name' | 'start' | 'end' | 'indefinite'> & {
    unitNames?: Record<number, string>
    sharedAssets?: Record<number, { name: string; kind: string; unitId: number }>
    services?: (Partial<ServiceLine> & { serviceId: number; name: string })[]
  }
export interface ContractRow {
  id: number
  kind: Kind
  companyId: number
  state: State
  name: string
  revision: number
  version: number
  start: string
  end: string
  indefinite: boolean
  mode: string
  amount?: number
  discount?: number
  monthly?: number
  nextAdjustment?: string
  updatedAt: number
  sourceId?: number | null
  published?: boolean
}
export type Decision = {
  id: number
  recordId: number
  kind: Kind
  name: string
  changeId?: number
  category: Review['category']
  at: number
}
export type Summary = {
  decisions: Decision[]
  count: number
  states: Record<string, number>
  expiring: number
  adjusting: number
  renewalRate: number
  monthly?: number
  annual?: number
  lost?: number
}
export interface Usage {
  limit: number | null
  used: number
  balance: number | null
  entries: {
    id: number
    day: string
    qty: number
    serviceId?: number | null
    detail: string
    userId: number
    ticketId: number | null
  }[]
}
export interface ActionReview extends Omit<Review, 'rule'> {
  allowed: boolean
  count: number
  justification: boolean
  mode: string
}
export type ViewChange = {
  id: number
  kind: ChangeKind
  state: string
  author: number
  createdAt: number
  revision: number
  signedOn: string
  documentId?: number | null
  effective: string
  previous?: VisibleTerms
  terms?: VisibleTerms
  detail: Partial<Change['detail']>
  reviews: ActionReview[]
  actions: Permission[]
}
export type TicketLink = {
  id: number
  serviceId?: number | null
  title: string
  status: string
  elapsed?: number
  slaMinutes?: number
  met?: boolean | null
}
export type EventView = {
  id: number
  at: number
  userId: number | null
  event: string
  origin: string
  result: string
  previous?: unknown
  following?: unknown
  reason?: string
  requester?: number | null
  approver?: number | null
  profiles?: string[]
  permission?: string
  ip?: string
}
export interface ContractView extends ContractRow {
  terms: VisibleTerms
  formal?: Signature
  scheduled: boolean
  startedOn: string | null
  finishedOn: string | null
  actions: Permission[]
  reviews: ActionReview[]
  changes: ViewChange[]
  documents?: DocumentInfo[]
  hours?: Usage
  visits?: Usage
  tickets?: TicketLink[]
  available?: number[]
  covered?: number[]
  uncovered?: number[]
  periods?: {
    start: string
    end: string
    automatic: boolean
    terms: VisibleTerms
    documentId?: number | null
  }[]
  versions?: { version: number; state: State; at: number; terms: VisibleTerms }[]
  history?: EventView[]
  audit?: EventView[]
  invoices?: Receivable[]
  forecast?: FinancialStats
}
export type Spot = {
  companyId: number
  priceId: number | null
  conditions: Prices | null
  revision: number
}
export type Options = {
  services?: CatalogItem[]
  types?: CatalogItem[]
  templates?: CatalogItem[]
  prices?: CatalogItem[]
  spot?: Spot[]
  notices?: { contractId: number; proposal?: boolean; message: string; day: string }[]
}
export type Settings = {
  base: { value: { organization: string; currency: string; footer: string }; revision: number }
  notices: { value: { days: number[]; enabled: boolean }; revision: number }
  policies?: { category: Category; policy: Policy; revision: number }[]
  profiles?: { id: number; name: string }[]
}
