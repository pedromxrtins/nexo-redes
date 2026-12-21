import { z } from 'zod'
export const revision = 'IPv4 · 1.0'
export const models = ['hEX (RB750Gr3)', 'hEX (E50UG)', 'hAP ax²', 'RB4011iGS+RM'] as const
export const modes = ['Contingência', 'Balanceamento PCC'] as const
export const gateways = ['Estático', 'DHCP', 'PPPoE'] as const
const port = z.string().regex(/^ether[1-5]$/, 'Use uma das cinco primeiras portas Ethernet.')
const wan = z
  .object({
    port,
    type: z.enum(gateways),
    address: z.ipv4().or(z.literal('')),
    prefix: z.int().min(8).max(30),
    gateway: z.ipv4().or(z.literal('')),
  })
  .strict()
export const configSchema = z
  .object({
    model: z.enum(models),
    os: z
      .string()
      .regex(
        /^7\.(?:1[2-9]|[2-9]\d)(?:\.\d{1,3})?$/,
        'Use uma versão numérica do RouterOS 7 a partir da 7.12.',
      ),
    lan: port,
    address: z.ipv4(),
    prefix: z.int().min(8).max(30),
    mode: z.enum(modes),
    links: z.array(wan).min(2).max(4),
    services: z
      .array(z.enum(['WinBox', 'SSH', 'ICMP']))
      .min(1)
      .max(3),
  })
  .strict()
export type Config = z.infer<typeof configSchema>
export const benchChecks = [
  'Conferi modelo, versão, portas livres e compatibilidade da configuração inicial.',
  'Validei o acesso de gestão pela LAN, o firewall e a política IPv6.',
  'Testei navegação, DNS e a distribuição de novas conexões prevista.',
  'Interrompi e restabeleci cada link separadamente em bancada.',
  'Restaurei o backup no mesmo aparelho e conferi o acesso.',
]

function toIp(n: number) {
  return [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.')
}
function asNumber(value: string) {
  return value.split('.').reduce((total, n) => total * 256 + Number(n), 0)
}
function subnet(address: string, prefix: number) {
  const host = asNumber(address),
    size = 2 ** (32 - prefix),
    lo = host - (host % size),
    hi = lo + size - 1
  const first = host >>> 24
  if (
    !first ||
    first === 127 ||
    first >= 224 ||
    host === lo ||
    host === hi ||
    address.startsWith('169.254.')
  )
    throw new Error('Endereço de interface inválido ou reservado: ' + address)
  return { lo, hi, cidr: toIp(lo) + '/' + prefix }
}
export const emptyLink = (i: number): Config['links'][number] => ({
  port: 'ether' + (i + 1),
  type: 'Estático',
  address: '',
  prefix: 24,
  gateway: '',
})
export const emptyConfig: Config = {
  model: models[0],
  os: '',
  lan: 'ether5',
  address: '',
  prefix: 24,
  mode: modes[0],
  services: ['WinBox', 'ICMP'],
  links: [emptyLink(0), emptyLink(1)],
}
export function buildProposal(input: Config) {
  const d = configSchema.parse(input)
  const { lan, links } = d,
    pcc = d.mode === modes[1]
  if (new Set([lan, ...links.map((w) => w.port)]).size !== links.length + 1)
    throw new Error('Cada link e a LAN precisam de portas diferentes.')
  if (!d.services.some((s) => s === 'WinBox' || s === 'SSH'))
    throw new Error('Selecione um serviço de gestão pela LAN.')
  const local = subnet(d.address, d.prefix)
  if (
    !/^10\.|^172\.(1[6-9]|2\d|3[01])\.|^192\.168\./.test(d.address) ||
    local.lo < asNumber('10.0.0.0') ||
    (d.address.startsWith('192.') && d.prefix < 16) ||
    (d.address.startsWith('172.') && d.prefix < 12)
  )
    throw new Error('Escolha uma rede privada para a LAN.')
  const subnets = [local]
  for (const w of links) {
    if (w.type !== 'Estático')
      throw new Error(
        'Modelo bloqueado para DHCP e PPPoE. Esta revisão cobre apenas links IPv4 estáticos.',
      )
    if (!w.address || !w.gateway) throw new Error('Preencha os endereços de cada link.')
    const net = subnet(w.address, w.prefix),
      gateway = asNumber(w.gateway)
    if (w.address === w.gateway || gateway <= net.lo || gateway >= net.hi)
      throw new Error('O gateway de ' + w.port + ' deve ser outro host da mesma rede.')
    if (subnets.some((s) => s.lo <= net.hi && net.lo <= s.hi))
      throw new Error('Redes sobrepostas. Revise os endereços e prefixos.')
    subnets.push(net)
  }
  const lines = [
    '# Nexo | ' + revision + ' | ' + d.model + ' | RouterOS ' + d.os,
    '# Proposta de bancada para equipamento sem configuração, com portas fora de bridges.',
    '# Gateway ICMP: não detecta uma falha acima do próximo salto. Clientes com IP e DNS manuais.',
    '# Escopo IPv4. Revisar política IPv6, serviços e acesso local antes de qualquer uso.',
    '# Sem aplicação automática. Não importar sobre uma configuração existente.',
    '',
    '/ip/firewall/filter',
    'add chain=input action=accept connection-state=established,related',
    'add chain=input action=drop connection-state=invalid',
  ]
  const ports = [
    ...(d.services.includes('WinBox') ? ['8291'] : []),
    ...(d.services.includes('SSH') ? ['22'] : []),
  ]
  lines.push(
    'add chain=input action=accept in-interface=' +
      lan +
      ' src-address=' +
      local.cidr +
      ' protocol=tcp dst-port=' +
      ports.join(','),
  )
  if (d.services.includes('ICMP'))
    lines.push(
      'add chain=input action=accept in-interface=' +
        lan +
        ' src-address=' +
        local.cidr +
        ' protocol=icmp',
    )
  lines.push(
    'add chain=input action=drop',
    'add chain=forward action=accept connection-state=established,related',
    'add chain=forward action=drop connection-state=invalid',
  )
  for (const w of links)
    lines.push(
      'add chain=forward action=accept in-interface=' +
        lan +
        ' src-address=' +
        local.cidr +
        ' out-interface=' +
        w.port,
    )
  lines.push(
    'add chain=forward action=drop',
    '',
    '/ip/address',
    'add address=' + d.address + '/' + d.prefix + ' interface=' + lan,
  )
  for (const w of links) lines.push('add address=' + w.address + '/' + w.prefix + ' interface=' + w.port)
  lines.push('', '/ip/firewall/nat')
  for (const w of links)
    lines.push(
      'add chain=srcnat action=src-nat src-address=' +
        local.cidr +
        ' out-interface=' +
        w.port +
        ' to-addresses=' +
        w.address,
    )
  if (pcc) {
    lines.push('', '/routing/table')
    links.forEach((_, i) => lines.push(`add name=nexo${i + 1} fib`))
    lines.push('', '/ip/firewall/address-list')
    for (const net of subnets) lines.push('add list=nexoConnected address=' + net.cidr)
    lines.push(
      '',
      '/ip/firewall/mangle',
      'add chain=prerouting action=accept dst-address-list=nexoConnected',
    )
    links.forEach((_, i) =>
      lines.push(
        `add chain=prerouting action=mark-connection in-interface=${lan} connection-state=new connection-mark=no-mark dst-address-type=!local per-connection-classifier=both-addresses:${links.length}/${i} new-connection-mark=wan${i + 1} passthrough=yes`,
      ),
    )
    links.forEach((_, i) =>
      lines.push(
        `add chain=prerouting action=mark-routing in-interface=${lan} connection-mark=wan${i + 1} new-routing-mark=nexo${i + 1} passthrough=no`,
      ),
    )
  }
  lines.push('', '/ip/route')
  links.forEach((w, i) => lines.push(`add gateway=${w.gateway} distance=${i + 1} check-gateway=ping`))
  if (pcc)
    links.forEach((_, i) => {
      for (let j = 0; j < links.length; j++) {
        const link = links[(i + j) % links.length]
        lines.push(
          `add gateway=${link.gateway}@main routing-table=nexo${i + 1} distance=${j + 1} check-gateway=ping`,
        )
      }
    })
  return lines.join('\n') + '\n'
}
