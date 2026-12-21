import { z } from 'zod'
import { statsSchema, type Evidence } from './diagnostic.ts'

// Lista fechada para o formulário de revisão, o servidor e o modelo usarem os mesmos dados.
const count = statsSchema.shape.routes
export const summarySchema = z
  .object({
    configuracao: z
      .object({
        escopo: z.enum(['exportação declarada completa', 'trecho parcial']),
        linksEsperados: z.int().min(1).max(8),
        rotasPadraoEstaticasNaTabelaPrincipal: count,
        clientesDhcpComRota: count,
        clientesPppoeComRota: count,
        enderecosEstaticos: count,
        regrasDeFiltroIPv4: count,
      })
      .strict()
      .nullable(),
    medicoesWifi: z
      .array(
        z
          .object({ sinalDBm: z.number().min(-120).max(-1), perdaPercentual: z.number().min(0).max(100) })
          .strict(),
      )
      .max(20),
  })
  .strict()
  .refine((d) => d.configuracao || d.medicoesWifi.length > 0, 'Informe uma exportação ou uma medição.')
export type SummaryFacts = z.infer<typeof summarySchema>
export function summaryFacts(e: Evidence): SummaryFacts {
  return {
    configuracao: e.stats
      ? {
          escopo: e.complete ? 'exportação declarada completa' : 'trecho parcial',
          linksEsperados: e.expected,
          rotasPadraoEstaticasNaTabelaPrincipal: e.stats.routes,
          clientesDhcpComRota: e.stats.dhcp,
          clientesPppoeComRota: e.stats.pppoe,
          enderecosEstaticos: e.stats.addresses,
          regrasDeFiltroIPv4: e.stats.filters,
        }
      : null,
    medicoesWifi: e.measurements.map((m) => ({ sinalDBm: m.signal, perdaPercentual: m.loss })),
  }
}
