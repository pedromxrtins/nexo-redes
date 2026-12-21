import { z } from 'zod'
import { isIP } from 'node:net'
import { kinds, priorities, statuses } from '../shared/model.ts'
export const id = z.int().positive()
export const param = z.coerce.number().int().positive()
export const day = z.iso.date('Informe uma data válida.')
export const line = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min, 'Preencha os campos obrigatórios.')
    .max(max, 'Texto muito longo.')
    .regex(/^[^\x00-\x1f\x7f]*$/, 'Evite caracteres de controle.')
export const body = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .min(min, 'Preencha o texto.')
    .max(max, 'Texto muito longo.')
    .regex(/^[^\0]*$/)
export const companyInput = z.object({
  name: line(100, 2),
  email: z.union([z.literal(''), z.email().max(180)]).default(''),
  phone: line(35).default(''),
  doc: line(35).default(''),
  retention: z.int().min(7).max(3650).default(180),
})
export const unitInput = z.object({ name: line(100, 2), address: line(200).default('') })
export const assetInput = z.object({
  unitId: id,
  name: line(100, 2),
  kind: z.enum(kinds),
  model: line(90).default(''),
  ip: line(45)
    .refine((v) => !v || !!isIP(v), 'IP inválido.')
    .default(''),
  os: line(60).default(''),
  location: line(100).default(''),
  serial: line(100).default(''),
  notes: body(3000).default(''),
  shared: z.boolean().default(false),
  configChanged: z.boolean().default(false),
  updatedAt: id.optional(),
})
export const vaultInput = z.object({
  reference: line(280).refine((v) => {
    if (!v) return true
    if (/^https:\/\//i.test(v)) {
      try {
        const url = new URL(v)
        return !url.username && !url.password && !url.search && !url.hash && url.protocol === 'https:'
      } catch {
        return false
      }
    }
    return /^[\p{L}\p{N} ._/-]{2,180}$/u.test(v)
  }, 'Informe o nome ou ID do item no cofre, ou um link HTTPS sem credenciais ou parâmetros.'),
})
export const ticketInput = z.object({
  unitId: id,
  title: line(140, 3),
  description: body(5000, 3),
  impact: line(240).default(''),
  started: line(90).default(''),
  priority: z.enum(priorities).default('Média'),
  requester: line(100).default(''),
  ownerId: id.nullable().default(null),
  assigneeId: id.nullable().default(null),
  assets: z.array(id).max(30).default([]),
})
export const ticketChange = z
  .object({
    status: z.enum(statuses).optional(),
    priority: z.enum(priorities).optional(),
    assigneeId: id.nullable().optional(),
    assets: z.array(id).max(30).optional(),
    updatedAt: id.optional(),
    reply: body(5000).optional(),
  })
  .strict()
export const messageInput = z.object({ kind: z.enum(['reply', 'note']), body: body(5000, 1) })
export const taskInput = z.object({
  title: line(180, 3),
  assetId: id,
  ticketId: id.nullable().default(null),
  assigneeId: id,
  due: day,
})
export const taskChange = z
  .object({
    title: line(180, 3).optional(),
    assigneeId: id.optional(),
    due: day.optional(),
    done: z.boolean().optional(),
  })
  .strict()
