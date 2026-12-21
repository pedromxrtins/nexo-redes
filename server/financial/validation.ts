import { z } from 'zod'
import { cents } from '../../shared/contracts.ts'
import { line, body, id, day } from '../validation.ts'
export const invoiceInput = z
  .strictObject({
    companyId: id,
    contractId: id.nullable().default(null),
    serviceId: id.nullable().default(null),
    ticketId: id.nullable().default(null),
    description: line(250, 2),
    competence: z.string().regex(/^(?:19|20|21)\d\d-(0[1-9]|1[0-2])$/),
    issued: day,
    due: day,
    original: cents.positive(),
    addition: cents.default(0),
    method: line(80, 2),
    notes: body(2000).default(''),
    revision: id.optional(),
    approved: z.boolean().default(false),
  })
  .refine((v) => v.due >= v.issued, 'O vencimento deve ser igual ou posterior à emissão.')
export const receiptInput = z.strictObject({
  day,
  cents: cents.positive(),
  method: line(80, 2),
  notes: body(1000).default(''),
  revision: id.optional(),
})
export const reasonInput = z.strictObject({ reason: body(1000, 3), revision: id.optional() })
export const discountInput = z.strictObject({
  cents: cents.positive(),
  reason: body(1000, 3),
  revision: id.optional(),
})
export const decisionInput = z.strictObject({
  reason: body(1000).default(''),
  reject: z.boolean().default(false),
  revision: id.optional(),
})
