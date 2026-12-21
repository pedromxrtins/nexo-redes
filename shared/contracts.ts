import { z } from 'zod'
import type { Permission } from './permissions.ts'
export const states = [
  'Rascunho',
  'Em negociação',
  'Aguardando aprovação',
  'Aguardando assinatura',
  'Aguardando início',
  'Ativo',
  'Suspenso',
  'Vencido',
  'Encerrado',
  'Cancelado',
] as const
export type ContractState = (typeof states)[number]
export type State = ContractState | 'Aprovada' | 'Convertida' | 'Enviada'
export const adjustments = ['IPCA', 'IGP-M', 'Percentual fixo', 'Valor negociado', 'Outro'] as const
export const renewals = ['Automática', 'Mediante aprovação', 'Nova negociação', 'Sem renovação'] as const
export const billingModes = ['Recorrente', 'Avulso', 'Misto'] as const
export const intervals = {
  Mensal: 1,
  Bimestral: 2,
  Trimestral: 3,
  Semestral: 6,
  Anual: 12,
  Única: 0,
} as const
export const suggestedServices = [
  'Suporte remoto',
  'Suporte presencial',
  'Manutenção preventiva',
  'Manutenção corretiva',
  'Monitoramento de redes',
  'Monitoramento de servidores',
  'Gerenciamento MikroTik',
  'Gerenciamento de backups',
  'Suporte a computadores',
  'Suporte a impressoras',
  'Suporte a câmeras',
]
export const closure = [
  'Verificar chamados pendentes',
  'Conferir serviços realizados e não cobrados',
  'Verificar valores em aberto',
  'Conferir equipamentos cedidos ou emprestados',
  'Entregar documentação técnica',
  'Entregar os backups previstos',
  'Revogar acessos técnicos com autorização',
  'Finalizar monitoramentos contratados',
  'Encerrar cobranças futuras indevidas',
  'Registrar conclusão do encerramento',
]
export const reasons = {
  suspend: [
    'Inadimplência',
    'Solicitação do cliente',
    'Descumprimento contratual',
    'Motivos operacionais',
    'Outro motivo',
  ],
  terminate: [
    'Término da vigência',
    'Solicitação do cliente',
    'Rescisão antecipada',
    'Acordo entre as partes',
    'Descumprimento contratual',
    'Outro motivo',
  ],
}
export const kindsOfChange = [
  'amendments',
  'adjustments',
  'renewals',
  'suspend',
  'reactivate',
  'terminate',
  'extra',
] as const
export type ChangeKind = (typeof kindsOfChange)[number]
export const changeLabel: Record<ChangeKind, string> = {
  amendments: 'Aditivo',
  adjustments: 'Reajuste',
  renewals: 'Renovação',
  suspend: 'Suspensão',
  reactivate: 'Reativação',
  terminate: 'Encerramento',
  extra: 'Serviço adicional',
}
const short = (max = 150) => z.string().trim().max(max).default('')
const identifier = z.int().positive()
const ids = z
  .array(identifier)
  .max(1000)
  .refine((v) => v.length === new Set(v).size, 'Remova os itens repetidos.')
  .default([])
export const cents = z.int().min(0).max(999999999999)
const price = cents.default(0),
  quantity = z.int().min(0).max(10000000)
const date = z
  .union([z.iso.date().refine((v) => v >= '1900-01-01' && v <= '2199-12-31'), z.literal('')])
  .default('')
const bps = z.int().min(0).max(10000).default(0)
export const priceSchema = z.strictObject({
  remote: price,
  onsite: price,
  minimum: price,
  visit: price,
  kilometer: price,
  emergency: price,
  days: z.int().min(0).max(365).default(0),
  method: short(100),
  priorApproval: z.boolean().default(false),
  standard: z.boolean().default(false),
})
export const priceLabels = {
  remote: 'Hora técnica remota',
  onsite: 'Hora técnica presencial',
  minimum: 'Atendimento mínimo',
  visit: 'Visita',
  kilometer: 'Quilômetro',
  emergency: 'Emergência',
} as const
export type Prices = z.infer<typeof priceSchema>
export const serviceSchema = z.strictObject({
  serviceId: identifier,
  quantity: z.number().positive().max(1000000).default(1),
  unit: short(70),
  limits: short(250),
  interval: short(80),
  slaMinutes: quantity.default(0),
  additional: price,
})
export const termsSchema = z.strictObject({
  name: z.string().trim().min(2).max(140),
  units: ids,
  typeId: identifier.nullable().default(null),
  mode: z.enum(billingModes).default('Recorrente'),
  description: short(2000),
  start: date,
  end: date,
  indefinite: z.boolean().default(false),
  renewal: z.enum(renewals).default('Sem renovação'),
  renewalMonths: z.int().min(1).max(120).default(12),
  responsibleId: identifier.nullable().default(null),
  amount: price,
  interval: z
    .enum(['Mensal', 'Bimestral', 'Trimestral', 'Semestral', 'Anual', 'Única'])
    .default('Mensal'),
  dueDay: z.int().min(0).max(31).default(0),
  method: short(100),
  firstDue: date,
  adjustmentDate: date,
  adjustmentMonths: z.int().min(1).max(120).default(12),
  index: z.enum(adjustments).default('Percentual fixo'),
  indexBps: z.int().min(-9999).max(100000).default(0),
  criterion: short(250),
  discount: price,
  penaltyBps: bps,
  interestBps: bps,
  extraHour: price,
  extraVisit: price,
  travel: price,
  emergency: price,
  minutes: quantity.nullable().default(null),
  visits: quantity.nullable().default(null),
  slaMinutes: quantity.default(0),
  services: z
    .array(serviceSchema)
    .max(150)
    .refine(
      (v) => v.length === new Set(v.map((s) => s.serviceId)).size,
      'Selecione cada serviço uma vez.',
    )
    .default([]),
  assets: ids,
  validThrough: date,
  conditions: short(4000),
  excluded: short(2000),
  clauses: short(6000),
  internal: short(2000),
})
export type Terms = z.infer<typeof termsSchema>
export type ServiceLine = Terms['services'][number]
export type Kind = 'contract' | 'proposal'
export type Signature = {
  documentId?: number
  signedOn?: string
  signers?: string
  validatedBy?: number
  approvedBy?: number
  approvedAt?: number
  prepared?: string
  modelId?: number
  generated?: number
  submitted?: number
  imported?: boolean
  importReason?: string
  signatureUser?: number
  signatureRequested?: boolean
  autoAuthorized?: boolean
}
export type Agreement = {
  id: number
  companyId: number
  sourceId: number | null
  kind: Kind
  terms: Terms
  state: State
  formal: Signature
  revision: number
  termRevision: number
  version: number
  createdBy: number
  createdAt: number
  updatedAt: number
  published: number
  scheduled: number
  startedOn: string | null
  finishedOn: string | null
  discarded: number
}
export type CatalogKind = 'types' | 'services' | 'prices' | 'templates'
export type CatalogItem = {
  id: number
  name: string
  description: string
  active: number
  kind: CatalogKind
  companyId: number | null
  data: Prices | Record<string, never>
  revision: number
}
export const changeSchema = z.strictObject({
  description: short(1500),
  reason: short(1500),
  effective: date,
  returnDate: date,
  requestedOn: date,
  mode: z.enum(['Manter', 'Interromper', 'Proporcional']).default('Interromper'),
  available: ids,
  regularized: z.boolean().default(false),
  noticeDays: z.int().min(0).max(3650).default(0),
  penalty: price,
  pending: price,
  documentId: identifier.nullable().default(null),
  checklist: z.array(z.int().min(0).max(9)).max(10).default([]),
  waive: z.boolean().default(false),
  index: z.enum(adjustments).default('Percentual fixo'),
  percent: z.int().min(-9999).max(100000).default(0),
  negotiated: price,
  observations: short(2000),
  terms: termsSchema.optional(),
  ticketId: identifier.nullable().default(null),
  amount: price,
})
export type ChangeInput = z.infer<typeof changeSchema>
export type Change = {
  id: number
  kind: ChangeKind
  contractId: number
  state: string
  baseRevision: number
  previous: Terms
  terms: Terms
  detail: Omit<ChangeInput, 'terms'>
  effective: string
  author: number
  createdAt: number
  updatedAt: number
  revision: number
  signedOn: string
  documentId: number | null
}
export type RateImpact = {
  current: number
  percent: number
  next: number
  monthlyDifference: number
  annualDifference: number
  effective: string
}
export type RunStatus = { id: number; name: string; result: string }
export const reviewNames = {
  contracts: 'Contratação',
  proposals: 'Proposta',
  discount: 'Desconto comercial',
  value: 'Alteração de valor',
  amendments: 'Aditivo',
  adjustments: 'Reajuste',
  suspend: 'Suspensão',
  reactivate: 'Reativação',
  renewals: 'Renovação',
  terminate: 'Encerramento',
  waiver: 'Isenção de multa',
  extra: 'Serviço adicional',
  financial: 'Desconto financeiro',
} as const
export type Category = keyof typeof reviewNames
export const reviewSchema = z.strictObject({
  mode: z.enum(['Simples', 'Múltipla', 'Sequencial']).default('Simples'),
  count: z.int().min(1).max(20).default(1),
  approvers: ids,
  profiles: ids,
  noSelf: z.boolean().default(false),
  justification: z.boolean().default(false),
})
export const policySchema = z.strictObject({
  base: reviewSchema,
  bands: z
    .array(
      reviewSchema.extend({
        min: cents.default(0),
        max: cents.nullable().default(null),
        minBps: bps,
        maxBps: z.int().min(0).max(10000).default(10000),
      }),
    )
    .max(30)
    .default([]),
})
export type Rule = z.infer<typeof reviewSchema>
export type Policy = z.infer<typeof policySchema>
export type Review = {
  id: number
  ref: string
  category: Category
  requester: number
  author: number
  approverPermission: Permission
  rule: Rule
  votes: number[]
  status: string
  at: number
}
export function money(value: number) {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(value / 100)
}
export function numberFor(id: number, kind: Kind = 'contract') {
  return (kind === 'contract' ? 'CT-' : 'PR-') + String(id).padStart(5, '0')
}
export function mrr(t: Terms) {
  return intervals[t.interval] && t.mode !== 'Avulso'
    ? Math.round((t.amount - t.discount) / intervals[t.interval])
    : 0
}
// A variação equivalente de um preço negociado serve para comparação. Ela não é um índice futuro.
export function negotiatedRate(current: number, next: number) {
  if (current <= 0) return 0
  return Number((BigInt(next) * 10000n + BigInt(Math.floor(current / 2))) / BigInt(current) - 10000n)
}
export function monthsAfter(day: string, months: number) {
  const [year, month, date] = day.split('-').map(Number)
  const last = new Date(Date.UTC(year, month + months, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, last))).toISOString().slice(0, 10)
}
export function daysAfter(day: string, count: number) {
  return new Date(Date.parse(day) + count * 86400000).toISOString().slice(0, 10)
}
export function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(b) - Date.parse(a)) / 86400000)
}
export function recurringDue(t: Terms, cycle: string) {
  const date = cycle.slice(0, 7) + '-01'
  const last = Number(daysAfter(monthsAfter(date, 1), -1).slice(-2))
  const due = date.slice(0, 8) + String(Math.min(last, t.dueDay)).padStart(2, '0')
  if (due >= cycle) return due
  const next = monthsAfter(date, 1)
  return daysAfter(next, Math.min(t.dueDay, Number(daysAfter(monthsAfter(next, 1), -1).slice(-2))) - 1)
}
