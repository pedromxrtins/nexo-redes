import { z } from 'zod'
import type { SummaryFacts } from '../shared/summary.ts'

const checks = {
  rotas: 'Conferir as rotas ativas e a saída de cada link previsto.',
  rotas_automaticas: 'Conferir as rotas instaladas pelos clientes DHCP ou PPPoE.',
  enderecamento: 'Comparar os endereços e as interfaces com a ficha de instalação.',
  filtros: 'Revisar a ordem das regras IPv4 e os serviços que a unidade autorizou.',
  wifi_sinal: 'Repetir a leitura de sinal no local de menor intensidade e em um ponto de referência.',
  wifi_perda: 'Repetir a medição de perda no local afetado e comparar com uma referência cabeada.',
}
type Focus = keyof typeof checks
export function availableChecks(facts: SummaryFacts): Focus[] {
  const c = facts.configuracao,
    m = facts.medicoesWifi
  const options: Focus[] = []
  if (c) {
    options.push('rotas', 'enderecamento', 'filtros')
    if (c.clientesDhcpComRota || c.clientesPppoeComRota) options.push('rotas_automaticas')
  }
  if (m.length) {
    options.push('wifi_sinal')
    if (m.some((v) => v.perdaPercentual > 0)) options.push('wifi_perda')
  }
  const flagged: Focus[] = []
  if (c) {
    if (c.rotasPadraoEstaticasNaTabelaPrincipal < c.linksEsperados) {
      flagged.push('rotas')
      if (c.clientesDhcpComRota || c.clientesPppoeComRota) flagged.push('rotas_automaticas')
    }
    if (c.escopo !== 'trecho parcial' && !c.enderecosEstaticos) flagged.push('enderecamento')
    if (!c.regrasDeFiltroIPv4) flagged.push('filtros')
  }
  if (m.some((v) => v.sinalDBm < -70)) flagged.push('wifi_sinal')
  if (m.some((v) => v.perdaPercentual > 2)) flagged.push('wifi_perda')
  return flagged.length ? flagged : options
}
const decision = z.object({ prioridade: z.enum(Object.keys(checks) as Focus[]) }).strict()
const quantity = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many)
function decimal(value: number) {
  return String(value).replace('.', ',')
}

// O modelo escolhe o próximo teste. O programa calcula cada valor, inclusive extremos de amostras diferentes.
export function renderBrief(facts: SummaryFacts, raw: string) {
  const { prioridade } = decision.parse(JSON.parse(raw))
  if (!availableChecks(facts).includes(prioridade))
    throw new Error('A sugestão não corresponde à evidência.')
  const c = facts.configuracao,
    m = facts.medicoesWifi
  const parts: string[] = []
  if (c) {
    const routes = quantity(
      c.rotasPadraoEstaticasNaTabelaPrincipal,
      'rota padrão IPv4 estática',
      'rotas padrão IPv4 estáticas',
    )
    const expected = quantity(c.linksEsperados, 'link previsto', 'links previstos')
    const scope = c.escopo === 'trecho parcial' ? 'No trecho parcial' : 'Na exportação informada'
    parts.push(`${scope}, a tabela principal mostra ${routes} para ${expected}.`)
    if (c.clientesDhcpComRota || c.clientesPppoeComRota) {
      parts.push(
        `A configuração prevê rotas automáticas em ${quantity(c.clientesDhcpComRota, 'cliente DHCP', 'clientes DHCP')} e ${quantity(c.clientesPppoeComRota, 'cliente PPPoE', 'clientes PPPoE')}.`,
      )
    }
    parts.push(
      `A leitura identificou ${quantity(c.enderecosEstaticos, 'endereço estático', 'endereços estáticos')} e ${quantity(c.regrasDeFiltroIPv4, 'regra de filtro IPv4', 'regras de filtro IPv4')}.`,
    )
  }
  if (m.length) {
    const min = Math.min(...m.map((v) => v.sinalDBm)),
      max = Math.max(...m.map((v) => v.perdaPercentual))
    parts.push(
      m.length === 1
        ? `A medição de Wi-Fi registrou ${decimal(min)} dBm e ${decimal(max)}% de perda.`
        : `Nas ${m.length} medições de Wi-Fi, o menor sinal foi ${decimal(min)} dBm e a maior perda foi ${decimal(max)}%.`,
    )
  }
  return parts.join(' ') + '\n\nPrioridade sugerida pela IA · ' + checks[prioridade]
}
