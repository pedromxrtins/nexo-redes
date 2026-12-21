import { z } from 'zod'
import { containsSecret } from './sanitize.ts'
import type { Finding } from './model.ts'

const count = z.int().min(0).max(100000)
export const statsSchema = z
  .object({
    addresses: count,
    routes: count,
    dhcp: count,
    pppoe: count,
    filters: count,
    input: count,
    forward: count,
    recognized: count,
  })
  .strict()
export type Stats = z.infer<typeof statsSchema>
export const evidenceSchema = z
  .object({
    stats: statsSchema.nullable(),
    expected: z.int().min(1).max(8),
    complete: z.boolean(),
    measurements: z
      .array(
        z
          .object({
            place: z.string().trim().min(1).max(70),
            signal: z.number().min(-120).max(-1),
            loss: z.number().min(0).max(100),
          })
          .strict(),
      )
      .max(20),
  })
  .strict()
export type Evidence = z.infer<typeof evidenceSchema>

// Leitura local de um subconjunto de um export. Nenhuma expressão do RouterOS é interpretada.
export function readExport(raw: string): Stats {
  if (raw.length > 1024 * 1024) throw new Error('Use um arquivo de até 1 MB.')
  if (/[\0\ufffd]/.test(raw) || containsSecret(raw))
    throw new Error('Remova segredos, scripts ou dados binários e use uma exportação revisada em UTF-8.')
  const result: Stats = {
    addresses: 0,
    routes: 0,
    dhcp: 0,
    pppoe: 0,
    filters: 0,
    input: 0,
    forward: 0,
    recognized: 0,
  }
  let section = ''
  for (const line of raw.replace(/\\[ \t]*\r?\n[ \t]*/g, ' ').split(/\r?\n/)) {
    const row = line.trim()
    if (!row || row.startsWith('#')) continue
    if (row.length > 8192)
      throw new Error('Divida a exportação em trechos com comandos de até 8.192 caracteres.')
    let command = row
    if (row.startsWith('/')) {
      const match = /^(\/[\w/-]+(?:[ \t]+[\w/-]+)*?)[ \t]+(add|set)[ \t]+(.*)$/.exec(row)
      section = (match?.[1] || row).replace(/\//g, ' ').trim().replace(/\s+/g, ' ')
      if (!match) continue
      command = match[2] + ' ' + match[3]
    }
    if (!/^add\s/.test(command)) continue
    const fields = new Map<string, string>()
    for (const m of command.matchAll(/(?:^|\s)([\w-]+)=(?:"((?:\\.|[^"\\])*)"|(\S+))/g))
      fields.set(m[1], m[2] ?? m[3])
    if (['yes', 'true'].includes(fields.get('disabled') || '')) continue
    switch (section) {
      case 'ip address':
        if (fields.has('address')) result.addresses++
        break
      case 'ip route':
        if (
          (fields.get('dst-address') ?? '0.0.0.0/0') === '0.0.0.0/0' &&
          (fields.get('routing-table') ?? 'main') === 'main' &&
          fields.has('gateway')
        )
          result.routes++
        break
      case 'ip dhcp-client':
        if (fields.get('add-default-route') !== 'no') result.dhcp++
        break
      case 'interface pppoe-client':
        if (fields.get('add-default-route') === 'yes') result.pppoe++
        break
      case 'ip firewall filter':
        result.filters++
        if (fields.get('chain') === 'input') result.input++
        if (fields.get('chain') === 'forward') result.forward++
        break
      default:
        continue
    }
    result.recognized++
  }
  if (!result.recognized)
    throw new Error(
      'Não encontrei entradas IPv4 compatíveis nessa exportação. Confira o arquivo ou use somente as medições de Wi-Fi.',
    )
  return result
}

export function analyze(e: Evidence): Finding[] {
  const { stats: s, expected, measurements } = e,
    rows: Finding[] = []
  const quantity = (n: number, one: string, many: string) => n + ' ' + (n === 1 ? one : many)
  const prefix = e.complete ? 'Na exportação informada' : 'No trecho informado'
  if (s) {
    const uncertain = s.routes < expected || s.dhcp + s.pppoe > 0
    rows.push({
      category: 'Links e rotas',
      level: uncertain ? 'Conferir' : 'Registrado',
      evidence: `${prefix}, a tabela principal contém ${quantity(s.routes, 'rota padrão IPv4 estática', 'rotas padrão IPv4 estáticas')}. Há ${quantity(s.dhcp, 'cliente DHCP', 'clientes DHCP')} e ${quantity(s.pppoe, 'cliente PPPoE', 'clientes PPPoE')} com rota automática. A unidade prevê ${quantity(expected, 'link', 'links')}.`,
      impact: 'Contar rotas não confirma redundância, desempenho ou disponibilidade.',
      action: 'Conferir as rotas ativas, as tabelas adicionais e a prioridade de cada operadora.',
      test:
        expected > 1
          ? 'Em bancada, interromper e restabelecer um link por vez. Registrar o resultado das novas conexões.'
          : 'Conferir o estado do link e validar a navegação em bancada.',
    })
    rows.push({
      category: 'Endereçamento',
      level: s.addresses ? 'Registrado' : 'Pendente',
      evidence: `${quantity(s.addresses, 'endereço IPv4 estático reconhecido', 'endereços IPv4 estáticos reconhecidos')}.`,
      impact: 'Endereços dinâmicos e ajustes de fábrica podem estar ausentes do arquivo.',
      action: 'Comparar as redes e interfaces com a ficha de instalação.',
      test: 'Validar o endereço recebido por um equipamento autorizado na unidade.',
    })
    rows.push({
      category: 'Firewall',
      level: s.input && s.forward ? 'Registrado' : 'Conferir',
      evidence: `${quantity(s.filters, 'regra de filtro IPv4 reconhecida', 'regras de filtro IPv4 reconhecidas')}, com ${s.input} em input e ${s.forward} em forward.`,
      impact: 'A contagem não avalia a ordem, o IPv6 ou a política efetiva.',
      action: 'Revisar a sequência das regras e os serviços previstos com o responsável.',
      test: 'Comparar os fluxos autorizados com a matriz de acesso em laboratório.',
    })
  }
  if (!measurements.length)
    rows.push({
      category: 'Wi-Fi',
      level: 'Pendente',
      evidence: 'Nenhuma medição de campo registrada.',
      impact: 'A configuração sozinha não permite inferir a cobertura física.',
      action: 'Medir um ponto de referência e os ambientes com queixa.',
      test: 'Repetir a medição com o mesmo aparelho e nas mesmas condições.',
    })
  for (const m of measurements)
    rows.push({
      category: 'Wi-Fi',
      level: m.signal < -70 || m.loss > 2 ? 'Conferir' : 'Registrado',
      evidence: `${m.place} · ${m.signal} dBm, ${m.loss}% de perda na amostra.`,
      impact:
        'Amostra pontual. O portal sinaliza valores abaixo de −70 dBm ou acima de 2% de perda para revisão.',
      action: 'Comparar com o ponto de referência. Considerar interferência, distância e horário.',
      test: 'Repetir a leitura na mesma posição e validar o uso relatado pelo cliente.',
    })
  return rows
}
