// Protocolo de telemetria 1. Números usam a unidade indicada pelo nome da métrica.
import { z } from 'zod'
import { containsSecret } from './sanitize.ts'
export const families = {
  host: 'Computador',
  server: 'Servidor',
  router: 'Roteador',
  switch: 'Switch',
  ap: 'Ponto de acesso',
  printer: 'Impressora',
  camera: 'Câmera',
  recorder: 'Gravador',
  phone: 'Telefonia',
  ups: 'Nobreak',
  onu: 'ONU / ONT',
  olt: 'OLT',
  link: 'Link',
  service: 'Serviço',
  flow: 'Tráfego',
  unknown: 'Não identificado',
} as const
export type Family = keyof typeof families
export const origins = [
  'agent',
  'cache',
  'snmp',
  'routeros',
  'unifi',
  'uisp',
  'omada',
  'redfish',
  'http',
  'dns',
  'docker',
  'backup',
  'tcp',
  'import',
  'prometheus',
  'flows',
  'system',
  'ups',
] as const
export const metricNames = {
  cores: 'Processadores lógicos',
  smartOK: 'SMART sem alerta',
  cpu: 'CPU (%)',
  memory: 'Memória (%)',
  disk: 'Disco (%)',
  freeGB: 'Livre (GB)',
  ramGB: 'RAM (GB)',
  uptime: 'Tempo ligado (s)',
  temperature: 'Temperatura (°C)',
  latency: 'Latência (ms)',
  jitter: 'Jitter (ms)',
  loss: 'Perda (%)',
  active: 'Link ativo',
  downMbps: 'Download (Mb/s)',
  upMbps: 'Upload (Mb/s)',
  bytesIn: 'Bytes recebidos',
  bytesOut: 'Bytes enviados',
  errors: 'Erros',
  drops: 'Descartes',
  ports: 'Portas',
  poeW: 'PoE (W)',
  clients: 'Clientes conectados',
  signal: 'Sinal (dBm)',
  rxDbm: 'RX (dBm)',
  txDbm: 'TX (dBm)',
  attenuation: 'Atenuação (dB)',
  distance: 'Distância (m)',
  los: 'Perda de sinal',
  dyingGasp: 'Dying Gasp',
  mains: 'Rede elétrica',
  battery: 'Bateria (%)',
  remaining: 'Autonomia (min)',
  connections: 'Conexões',
  containers: 'Contêineres',
  serviceUp: 'Serviço ativo',
  backupAge: 'Idade do backup (h)',
  backupOK: 'Backup válido',
  certDays: 'Validade do certificado (dias)',
  supply: 'Suprimentos (%)',
  recording: 'Gravação',
  leases: 'Concessões DHCP',
  utilization: 'Utilização (%)',
  vpnUp: 'Túneis ativos',
  vpnDown: 'Túneis inativos',
  updates: 'Atualizações pendentes',
  avActive: 'Antivírus ativo',
  authFailures: 'Falhas de autenticação',
  flows: 'Fluxos',
} as const
export type Metric = keyof typeof metricNames
export const safeText = (max = 100, min = 0) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine(
      (s) =>
        !/[\x00-\x1f\x7f]/.test(s) &&
        !containsSecret(s) &&
        !/(?:bearer\s+|(?:token|password|senha|api[_ -]?key|community|secret)\s*[:=]\s*\S|https?:\/\/)/i.test(
          s,
        ),
      'Use uma identificação sem segredos, URLs ou caracteres de controle.',
    )
const tag = z.string().regex(/^[a-zA-Z0-9][\w.:@-]{0,94}$/)
const stamp = z.int().positive()
export const addr = z.union([z.ipv4(), z.ipv6(), z.literal('')])
export const macAddress = z.union([
  z
    .string()
    .regex(/^(?:[a-fA-F0-9]{2}:){5}[a-fA-F0-9]{2}$/)
    .toLowerCase(),
  z.literal(''),
])
const nonEmpty = safeText(100, 1)
const percentage = z.number().min(0).max(100)
const boolean = z.union([z.literal(1), z.literal(0)])
const metrics = z
  .partialRecord(
    z.enum(Object.keys(metricNames) as [Metric, ...Metric[]]),
    z.number().min(-1e17).max(1e17),
  )
  .refine(
    (m) =>
      Object.entries(m).every(([key, n]) => {
        if (['cpu', 'memory', 'disk', 'loss', 'battery', 'supply', 'utilization'].includes(key))
          return percentage.safeParse(n).success
        if (
          [
            'active',
            'los',
            'dyingGasp',
            'mains',
            'serviceUp',
            'backupOK',
            'recording',
            'avActive',
            'smartOK',
          ].includes(key)
        )
          return boolean.safeParse(n).success
        return (
          ['rxDbm', 'txDbm', 'temperature', 'certDays', 'signal', 'attenuation'].includes(key) || n >= 0
        )
      }),
    'Valor de telemetria inválido.',
  )
export const attributes = [
  'processor',
  'reportAt',
  'manufacturer',
  'model',
  'os',
  'firmware',
  'hostname',
  'domain',
  'location',
  'registered',
  'pon',
  'vlan',
  'ifName',
  'license',
  'warranty',
  'role',
  'network',
  'lastBackup',
  'status',
  'controller',
  'gateway',
  'dns',
  'policy',
  'duplex',
  'build',
  'service',
  'lastUpdate',
  'serialRef',
] as const
const facts = z
  .partialRecord(z.enum(attributes), safeText(120))
  .refine(
    (data) =>
      !data.license ||
      ['Ativa', 'Inativa', 'Expirada', 'Não verificada', 'Avaliação', 'Isenta'].includes(data.license),
    'Informe apenas a situação da licença.',
  )
export const changeKinds = ['refresh', 'profile', 'restore', 'update', 'maintenance'] as const
export const intentSchema = z.strictObject({
  packageDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  resultDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  restoreDigest: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  id: tag,
  kind: z.enum(changeKinds),
  title: nonEmpty,
  hash: z.string().regex(/^[a-f0-9]{64}$/),
  steps: z.array(safeText(160, 2)).min(1).max(32),
  checks: z.array(safeText(160, 2)).min(1).max(12),
  recovery: safeText(200, 2),
  risk: z.enum(['Baixo', 'Moderado', 'Alto']),
})
export const snapshotFields = [
  'name',
  'type',
  'model',
  'firmware',
  'disabled',
  'vlan',
  'interface',
  'mtu',
  'speed',
  'address',
  'gateway',
  'destination',
  'distance',
  'poe',
  'mode',
  'role',
  'chain',
  'action',
  'src',
  'dst',
  'protocol',
  'port',
  'state',
  'network',
  'dns',
  'description',
  'id',
  'target',
  'allowed',
  'enabled',
  'site',
  'bridge',
  'prefix',
  'timeout',
  'priority',
  'ssid',
  'nativeVlan',
] as const
export const snapshotSchema = z
  .array(
    z.strictObject({
      section: tag,
      key: safeText(96, 1),
      values: z.partialRecord(z.enum(snapshotFields), safeText(180)),
    }),
  )
  .min(1)
  .max(800)
export const flowRow = z.strictObject({
  ip: z.union([z.ipv4(), z.ipv6()]),
  protocol: tag,
  vlan: z.int().min(0).max(4094),
  bytes: z.int().nonnegative(),
})
export const interfaceRow = z.strictObject({
  name: nonEmpty,
  up: z.boolean(),
  rx: z.number().nonnegative().optional(),
  tx: z.number().nonnegative().optional(),
  errors: z.number().nonnegative().optional(),
  vlan: safeText(64).optional(),
  poe: safeText(42).optional(),
})
export const reading = z.strictObject({
  uid: tag,
  observedAt: stamp,
  name: nonEmpty,
  family: z.enum(Object.keys(families) as [Family, ...Family[]]),
  source: z.enum(origins),
  state: z.enum(['up', 'down', 'degraded', 'unknown']),
  ip: addr.default(''),
  mac: macAddress.default(''),
  serial: safeText(95).default(''),
  parent: tag.optional(),
  port: safeText(65).optional(),
  metrics: metrics.default({}),
  facts: facts.default({}),
  interfaces: z.array(interfaceRow).max(128).optional(),
  software: z.array(safeText(150, 1)).max(500).optional(),
  flows: z.array(flowRow).max(100).optional(),
  capabilities: z
    .array(intentSchema)
    .max(24)
    .refine((a) => new Set(a.map((x) => x.id)).size === a.length)
    .optional(),
  snapshot: snapshotSchema.optional(),
  missing: z.array(safeText(100, 1)).max(20).optional(),
})
export const agentInfo = {
  version: z
    .string()
    .regex(/^\d+\.\d+\.\d+(?:-[\w.]+)?$/)
    .max(48),
  platform: z.enum(['windows/amd64', 'windows/arm64', 'linux/amd64', 'linux/arm64']),
}
const answer = z.strictObject({
  id: stamp,
  delivery: z.string().regex(/^[a-f0-9]{32}$/),
  state: z.enum(['Validada', 'Revertida', 'Falhou', 'Recusada', 'Cancelada']),
  detail: safeText(240, 1),
})
export const syncSchema = z.strictObject({
  ...agentInfo,
  queued: z.int().nonnegative(),
  dropped: z.int().nonnegative(),
  samples: z.array(reading).max(128),
  results: z.array(answer).max(24).default([]),
})
export const defaultPolicy = {
  maintenanceUntil: 0,
  tickets: 'Prévia' as const,
  cooldown: 30,
  retention: 30,
  heartbeat: 60,
  misses: 3,
  criticalDisk: 90,
  warningLoss: 5,
  limitMs: 250,
  notifyUnknown: true,
  paused: false,
}
export const policySchema = z.strictObject({
  maintenanceUntil: z.int().nonnegative(),
  tickets: z.enum(['Prévia', 'Automático', 'Desligado']),
  cooldown: z.int().min(5).max(1440),
  retention: z.int().min(1).max(365),
  heartbeat: z.int().min(15).max(900),
  misses: z.int().min(2).max(20),
  criticalDisk: z.int().min(30).max(100),
  warningLoss: z.number().positive().max(100),
  limitMs: z.int().positive().max(60000),
  notifyUnknown: z.boolean(),
  paused: z.boolean(),
})
export type Policy = z.infer<typeof policySchema>
export type Reading = z.infer<typeof reading>
export type Snapshot = z.infer<typeof snapshotSchema>
export type Intent = z.infer<typeof intentSchema>
export type Sync = z.infer<typeof syncSchema>
export type Point = {
  gap?: boolean
  observedAt: number
  receivedAt: number
  state: Reading['state']
  metrics: Reading['metrics']
}
export type Agent = {
  id: number
  unitId: number
  companyId: number
  name: string
  mode: 'network' | 'endpoint'
  expiresAt: number
  createdAt: number
  pairedAt: number | null
  revokedAt: number | null
  lastAt: number | null
  version: string
  platform: string
  queued: number
  dropped: number
  revision: number
  policy: Policy
  status: string
}
export type NodeView = Omit<Reading, 'snapshot' | 'observedAt' | 'parent' | 'port'> & {
  id: number
  unitId: number
  companyId: number
  agentId: number
  assetId: number | null
  firstAt: number
  lastAt: number
  parentId: number | null
  port: string
  edge: string
  location: string
  revision: number
  stale: boolean
  revokedAt?: number | null
  issues: string[]
  candidate?: number
  coverage?: { id: number; name: string; covered: boolean }[]
}
export type Incident = {
  id: number
  unitId: number
  agentId: number
  nodeId: number | null
  correlation: string
  openedAt: number
  lastAt: number
  title: string
  level: string
  evidence: string
  ackAt: number | null
  ackBy: number | null
  closedAt: number | null
  closeReason: string
  ticketId: number | null
  affected: number[]
}
export type EventRow = {
  id: number
  unitId: number
  agentId: number
  nodeId: number | null
  at: number
  category: string
  label: string
  level: string
  incidentId: number | null
}
export type Activity = {
  id: number
  at: number
  unitId: number
  agentId: number | null
  nodeId: number | null
  userId: number | null
  origin: string
  event: string
  detail: string
}
export type Overview = {
  units: {
    unitId: number
    total: number
    up: number
    down: number
    stale: number
    degraded: number
    unknown: number
    agents: number
    offline: number
    waiting: number
    alerts: number
  }[]
  now: number
}
export const statusName = {
  up: 'Disponível',
  down: 'Indisponível',
  unknown: 'Sem leitura',
  degraded: 'Atenção',
} as const
export const sourceName: Record<Reading['source'], string> = {
  agent: 'Agente',
  cache: 'Vizinhança',
  snmp: 'SNMP',
  routeros: 'RouterOS',
  unifi: 'UniFi',
  uisp: 'UISP',
  omada: 'Omada',
  redfish: 'Redfish',
  http: 'HTTP',
  dns: 'DNS',
  docker: 'Docker',
  backup: 'Backup',
  tcp: 'Serviço',
  import: 'Integração local',
  prometheus: 'Prometheus',
  flows: 'Fluxos',
  system: 'Sistema',
  ups: 'Nobreak',
}
export type JobView = {
  id: number
  nodeId: number
  agentId: number
  unitId: number
  name: string
  createdBy: number
  createdAt: number
  action: string
  intent: Intent
  hash: string
  snapshotId: number | null
  reason: string
  state: string
  startsAt: number
  expiresAt: number
  approvedBy: number | null
  approvedAt: number | null
  decision: string
  sentAt: number | null
  finishedAt: number | null
  attempts: number
  result: string
  restoreId: number | null
}
export type Configuration = {
  id: number
  nodeId: number
  at: number
  fingerprint: string
  version: number
  origin: string
}
export type Credential = {
  id: number
  version: number
  purpose: string
  createdAt: number
  revokedAt: number | null
  permittedUntil: number | null
}
export const purposes = [
  'routeros',
  'snmp',
  'unifi',
  'uisp',
  'omada',
  'redfish',
  'prometheus',
  'ups',
] as const
export const rightOf = {
  refresh: 'infra.actions.plan',
  profile: 'infra.actions.plan',
  restore: 'infra.actions.restore',
  update: 'infra.actions.update',
  maintenance: 'infra.actions.plan',
} as const
export type NodeHistory = {
  count: number
  series: Point[]
  addresses: { id: number; at: number; ip: string; mac: string; serial: string }[]
  versions?: Configuration[]
  credentials?: Credential[]
}
export const subnetInput = z.strictObject({
  unitId: z.int().positive(),
  name: safeText(90, 2),
  cidr: z.string().regex(/^([0-9.]+)\/(\d{1,2})$/),
  vlan: z.int().min(1).max(4094).nullable(),
  gateway: z.union([z.literal(''), z.ipv4()]),
  dns: z.union([z.literal(''), z.ipv4(), z.ipv6()]),
  description: safeText(180),
})
export const reserveInput = z.strictObject({
  ip: z.ipv4(),
  mac: macAddress,
  label: safeText(100, 2),
  kind: z.enum(['Reserva', 'Estático', 'DHCP']),
})
export type Reservation = z.infer<typeof reserveInput> & { id: number; networkId: number }
export type Network = z.infer<typeof subnetInput> & {
  id: number
  capacity: number
  available: number
  next: string
  used: number
  conflicts: number
  entries: {
    ip: string
    reservation?: Reservation
    nodes: { id: number; name: string; mac: string }[]
    gateway: boolean
    conflict: boolean
  }[]
}
export const linkInput = z.strictObject({
  provider: safeText(90, 2),
  contact: safeText(120),
  contract: safeText(80),
  download: z.number().min(0).max(1e6),
  upload: z.number().min(0).max(1e6),
  connection: z.enum(['IP fixo', 'PPPoE', 'DHCP', 'Outro']),
  publicIP: addr,
  gateway: addr,
  cgnat: z.enum(['Sim', 'Não', 'Desconhecido']),
  sla: z.number().min(0).max(100),
  role: z.enum(['Principal', 'Reserva', 'Balanceado']),
})
export type LinkData = z.infer<typeof linkInput>
export type LinkMetric = 'latency' | 'loss' | 'jitter'
export type LinkBin = { count: number; latency?: number; jitter?: number; loss?: number }
export type Link = {
  series: { start: number; width: number; bins: (LinkBin | null)[] }
  nodeId: number
  name: string
  unitId: number
  revision: number
  data?: LinkData
  cost?: number | null
  current: Reading['state']
  active?: boolean
  days: number
  sampleCount: number
  knownMs: number
  downMs: number
  availability: number | null
  switches: number
  outages: { start: number; end: number; confirmed: boolean }[]
  averages: Partial<Record<Metric, number>>
}
export type Clue = {
  id: number
  at: number
  nodeId: number
  label: string
  state: Reading['state']
  metrics: Reading['metrics']
}
export type Finding = { key: string; title: string; detail: string; checks: string; citations: number[] }
export type Diagnosis = {
  at: number
  nodeId: number
  days: number
  findings: Finding[]
  evidence: Clue[]
  gaps: string[]
  assisted?: { key: string; citations: number[] }
  notice?: string
  review?: {
    change: string
    why: string
    impact: string
    risk: string
    checks: string[]
    recovery: string
    steps: string[]
  }[]
}
export type FlowSummary = {
  start: number
  end: number
  ip: string
  vlan: number
  protocol: string
  bytes: number
  observations: number
}
export type VersionView = {
  version: Configuration
  previous?: Configuration
  snapshot: Snapshot
  changes: {
    key: string
    before: Snapshot[number]['values'] | null
    after: Snapshot[number]['values'] | null
  }[]
}
export type Installer = { platform: string; name: string; bytes: number; sha256: string; version: string }
export type Invitation = {
  id: string
  endpoint: string
  operator: string
  reason: string
  expiresAt: number
  startedAt: number | null
}
export type SupportFrame = {
  expiresAt: number
  state: 'waiting' | 'live' | 'closed'
  at?: number
  image?: string
}
