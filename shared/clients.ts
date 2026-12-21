export interface ClientData {
  kind: 'PF' | 'PJ'
  alias: string
  stateRegistration: string
  municipalRegistration: string
  whatsapp: string
  website: string
  sector: string
  since: string
  status: 'Ativo' | 'Suspenso' | 'Inativo'
  notes?: string
  revision: number
  logoId?: number
}
export type Location = {
  cep: string
  street: string
  number: string
  district: string
  city: string
  state: string
  complement: string
}
export interface UnitData {
  headOffice: boolean
  contact: string
  location: Location
  billing: Location | null
  service: Location | null
  revision: number
}
export type Contact = {
  id: number
  companyId: number
  unitId: number | null
  userId: number | null
  name: string
  position: string
  department: string
  phone: string
  whatsapp: string
  email: string
  financial: boolean
  technical: boolean
  approver: boolean
  canOpen: boolean
  revision: number
}
export type DocumentInfo = {
  id: number
  name: string
  bytes: number
  createdAt: number
  kind: string
  version: number
  priorId: number | null
  locked: number
  shared: number
  confidential: number
}
export const blankLocation = (): Location => ({
  cep: '',
  street: '',
  number: '',
  district: '',
  city: '',
  state: '',
  complement: '',
})
export const formatAddress = (a: Location) =>
  [a.street, a.number, a.complement, a.district, a.city, a.state, a.cep].filter(Boolean).join(', ')
