export type Receivable = {
  id: number
  companyId: number
  contractId: number | null
  serviceId: number | null
  serviceName?: string
  ticketId: number | null
  description: string
  kind: string
  competence: string
  issued: string
  due: string
  original: number
  discount: number
  addition: number
  paid: number
  balance: number
  status: string
  method: string
  notes: string
  revision: number
  cancelled: number
  source: string | null
  pendingDiscount?: { id: number; reason: string; cents: number; canVote: boolean }
}
export type Receipt = {
  id: number
  receivableId: number
  companyId: number
  day: string
  cents: number
  method: string
  notes: string
  userId: number
  at: number
  reversedAt: number | null
  reversedBy: number | null
  reason: string
  proofId?: number
}
export type Movement = {
  id: number
  at: number
  event: string
  cents: number
  receiptId: number | null
  userId: number | null
  detail: string
}
export type Forecast = { month: string; expected: number; posted: number; projected: number }
export type FinancialStats = {
  month: string
  mrr: number
  spot: number
  expected: number
  received: number
  outstanding: number
  overdue: number
  lateClients: number[]
  future: Forecast[]
}
export type Cycle = {
  units: number[]
  contractId: number
  companyId: number
  description: string
  competence: string
  issued: string
  due: string
  original: number
  discount: number
  method: string
}
export const modes = ['PIX', 'Boleto', 'Transferência', 'Cartão', 'Dinheiro', 'Outro']
export type Connected = { id: number; name: string; companyId: number; units: number[] }
