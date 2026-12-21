import { z } from 'zod'
import { body, id, line } from '../validation.ts'
const optionalEmail = z.union([z.literal(''), z.email().max(180)]).default('')
const location = z.strictObject({
  cep: z
    .string()
    .trim()
    .regex(/^(?:\d{5}-?\d{3})?$/, 'Confira o CEP.')
    .default(''),
  street: line(150).default(''),
  number: line(20).default(''),
  complement: line(120).default(''),
  district: line(100).default(''),
  city: line(100).default(''),
  state: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^(?:[A-Z]{2})?$/)
    .default(''),
})
export const branch = z.strictObject({
  name: line(100, 2),
  address: line(500).default(''),
  headOffice: z.boolean().optional(),
  contact: line(120).default(''),
  location: location.default({
    cep: '',
    street: '',
    number: '',
    district: '',
    city: '',
    state: '',
    complement: '',
  }),
  billing: location.nullable().default(null),
  service: location.nullable().default(null),
  revision: z.int().nonnegative().optional(),
})
export const company = z.strictObject({
  name: line(100, 2),
  email: optionalEmail,
  phone: line(35).default(''),
  doc: line(35).default(''),
  retention: z.int().min(7).max(3650).default(180),
  kind: z.enum(['PF', 'PJ']).default('PJ'),
  alias: line(120).default(''),
  stateRegistration: line(35).default(''),
  municipalRegistration: line(35).default(''),
  whatsapp: line(35).default(''),
  website: z.union([z.literal(''), z.url({ protocol: /^https?$/ }).max(240)]).default(''),
  sector: line(110).default(''),
  since: z.union([z.iso.date(), z.literal('')]).default(''),
  status: z.enum(['Ativo', 'Inativo', 'Suspenso']).default('Ativo'),
  notes: body(4000).optional(),
  revision: z.int().nonnegative().optional(),
})
export const contact = z.strictObject({
  unitId: id.nullable().default(null),
  userId: id.nullable().default(null),
  name: line(120, 2),
  position: line(100).default(''),
  department: line(100).default(''),
  phone: line(35).default(''),
  whatsapp: line(35).default(''),
  email: optionalEmail,
  financial: z.boolean().default(false),
  technical: z.boolean().default(false),
  approver: z.boolean().default(false),
  canOpen: z.boolean().default(false),
  revision: id.optional(),
})
export type Branch = z.infer<typeof branch>
export type ClientInput = z.infer<typeof company>
