import { z } from 'zod'
import {
  type Network,
  type Reservation,
  subnetInput,
  reserveInput,
  linkInput,
  type LinkData,
  type Link,
  type Point,
  type Metric,
} from '../../shared/infra.ts'
import { type Context, assertBusiness, assertVersion, need, can } from '../access/policy.ts'
import {
  type InfraRegister,
  type NodeRow,
  allowed,
  nodes,
  getNode,
  getUnit,
  getAgent,
  dataOf,
  policyOf,
  listAgents,
  log,
  listScope,
} from './repository.ts'
import { requireValue } from '../store.ts'
import { id, param } from '../validation.ts'
import type { Store } from '../store.ts'

type Subnet = z.infer<typeof subnetInput> & { id: number }
const value = (ip: string) => ip.split('.').reduce((s, p) => s * 256 + Number(p), 0)
const address = (n: number) => [24, 16, 8, 0].map((place) => (n >>> place) & 255).join('.')
function boundaries(cidr: string) {
  const [ip, mask] = cidr.split('/')
  const prefix = z.coerce.number().int().min(0).max(32).parse(mask)
  const start = value(z.ipv4().parse(ip))
  const total = 2 ** (32 - prefix)
  const end = start + total - 1
  assertBusiness(
    start % total === 0,
    'Use o endereço inicial da sub-rede, por exemplo ' +
      address(start - (start % total)) +
      '/' +
      prefix +
      '.',
    400,
  )
  return { start, end, low: prefix >= 31 ? start : start + 1, high: prefix >= 31 ? end : end - 1 }
}
export function networks(c: Context, unitId?: number): Network[] {
  const all = c.db.all<Subnet>(
    'SELECT * FROM nd_networks WHERE unitId IN (SELECT value FROM json_each(?)) AND (? IS NULL OR unitId=?) ORDER BY name',
    allowed(c),
    unitId ?? null,
    unitId ?? null,
  )
  const sources = nodes(c, unitId).filter(
    (n) => !['service', 'flow', 'link'].includes(n.family) && n.ip && z.ipv4().safeParse(n.ip).success,
  )
  return all.map((net) => {
    const { low, high } = boundaries(net.cidr)
    const map = new Map<string, Network['entries'][number]>()
    function entry(ip: string) {
      if (!map.has(ip)) map.set(ip, { ip, gateway: ip === net.gateway, conflict: false, nodes: [] })
      return map.get(ip)!
    }
    if (net.gateway) entry(net.gateway)
    const reservations = c.db.all<Reservation>('SELECT * FROM nd_reservations WHERE networkId=?', net.id)
    for (const r of reservations) entry(r.ip).reservation = r
    for (const n of sources) {
      if (n.unitId === net.unitId && value(n.ip) >= low && value(n.ip) <= high)
        entry(n.ip).nodes.push({ id: n.id, name: n.name, mac: n.mac })
    }
    const entries = [...map.values()].sort((a, b) => value(a.ip) - value(b.ip))
    for (const e of entries)
      e.conflict = new Set([...e.nodes.map((v) => v.mac), e.reservation?.mac].filter(Boolean)).size > 1
    let next = low
    while (next <= high && map.has(address(next))) next++
    const capacity = high - low + 1
    return {
      ...net,
      entries,
      capacity,
      used: entries.length,
      available: capacity - entries.length,
      next: next <= high ? address(next) : '',
      conflicts: entries.filter((v) => v.conflict).length,
    }
  })
}
type RawLink = { nodeId: number; data: string; cost: number | null; revision: number }
export function linkStats(
  db: Store,
  n: NodeRow,
  interval: number,
  days: number,
  includeCost: boolean,
  now = Date.now(),
): Link {
  const l = db.one<RawLink>('SELECT * FROM nd_links WHERE nodeId=?', n.id)
  const since = now - days * 86400000
  const samples = db.all<{ observedAt: number; state: Point['state']; metrics: string }>(
    'SELECT observedAt,state,metrics FROM nd_samples WHERE nodeId=? AND observedAt>=? AND observedAt<=? ORDER BY observedAt',
    n.id,
    since,
    now,
  )
  const totals = new Map<Metric, { count: number; sum: number }>()
  // O mesmo eixo temporal para todos os provedores. Uma janela sem dados fica vazia.
  const width = (days === 1 ? 15 : days <= 7 ? 120 : days <= 30 ? 480 : days <= 90 ? 1440 : 7200) * 60000
  const windows = Array.from({ length: Math.ceil((now - since) / width) }, () => ({
    count: 0,
    latency: [0, 0],
    loss: [0, 0],
    jitter: [0, 0],
  }))
  const avg = ([sum, n]: number[]) => (n ? +(sum / n).toFixed(2) : undefined)
  let knownMs = 0,
    downMs = 0,
    switches = 0,
    active: number | undefined
  const outages: Link['outages'] = []
  let gap: Link['outages'][number] | undefined
  for (const [i, s] of samples.entries()) {
    const metrics = JSON.parse(s.metrics) as Point['metrics']
    const end = Math.min(samples[i + 1]?.observedAt ?? now, s.observedAt + interval)
    const span = end - s.observedAt
    if (s.state !== 'unknown') knownMs += span
    if (s.state === 'down') {
      downMs += span
      if (!gap || gap.end !== s.observedAt) {
        gap = { start: s.observedAt, end, confirmed: false }
        outages.push(gap)
      } else gap.end = end
    } else if (gap) {
      gap.confirmed = s.state !== 'unknown' && gap.end === s.observedAt
      gap = undefined
    }
    if (metrics.active !== undefined) {
      if (active !== undefined && active !== metrics.active) switches++
      active = metrics.active
    }
    const bin = windows[Math.min(windows.length - 1, Math.floor((s.observedAt - since) / width))]
    if (s.state !== 'unknown') bin.count++
    for (const key of ['latency', 'jitter', 'loss', 'downMbps', 'upMbps'] as const) {
      const item = metrics[key]
      if (item === undefined || s.state === 'unknown') continue
      if (key === 'loss' || key === 'latency' || key === 'jitter') {
        bin[key][0] += item
        bin[key][1]++
      }
      const t = totals.get(key) || { count: 0, sum: 0 }
      t.count++
      t.sum += item
      totals.set(key, t)
    }
  }
  const current = now - n.lastAt >= interval ? 'unknown' : n.state
  const state = dataOf(n).metrics.active
  return {
    nodeId: n.id,
    name: n.name,
    unitId: n.unitId,
    days,
    revision: l?.revision ?? 0,
    ...(l ? { data: JSON.parse(l.data) as LinkData, ...(includeCost ? { cost: l.cost } : {}) } : {}),
    current,
    active: current === 'unknown' || state === undefined ? undefined : !!state,
    series: {
      start: since,
      width,
      bins: windows.map((v) =>
        v.count
          ? { count: v.count, latency: avg(v.latency), jitter: avg(v.jitter), loss: avg(v.loss) }
          : null,
      ),
    },
    sampleCount: samples.length,
    knownMs,
    downMs,
    switches,
    outages,
    availability: knownMs ? +((100 * (knownMs - downMs)) / knownMs).toFixed(3) : null,
    averages: Object.fromEntries([...totals].map(([k, v]) => [k, +(v.sum / v.count).toFixed(2)])),
  }
}
export function links(c: Context, unitId?: number, days = 1) {
  const now = Date.now()
  const agents = new Map(listAgents(c, unitId).map((a) => [a.id, policyOf(a)]))
  return nodes(c, unitId)
    .filter((n) => n.family === 'link')
    .map((n) => {
      const p = agents.get(n.agentId)!
      return linkStats(
        c.db,
        n,
        p.heartbeat * p.misses * 1000,
        days,
        can(c, 'infra.links.cost') && can(c, 'financial.access'),
        now,
      )
    })
}
export function networksAPI(route: InfraRegister) {
  route('get', '/networks', 'infra.ipam.view', (c, req) => {
    need(c, 'infra.devices.view')
    return networks(listScope(c, req.query))
  })
  route('post', '/networks', 'infra.ipam.manage', (c, req) => {
    need(c, 'infra.ipam.view', 'infra.devices.view')
    const d = subnetInput.parse(req.body)
    const unit = getUnit(c, d.unitId)
    const { low, high, start, end } = boundaries(d.cidr)
    assertBusiness(
      !d.gateway || (value(d.gateway) >= low && value(d.gateway) <= high),
      'O gateway precisa pertencer à faixa utilizável.',
      400,
    )
    for (const v of c.db.all<Subnet>('SELECT * FROM nd_networks WHERE unitId=?', unit.id)) {
      const other = boundaries(v.cidr)
      assertBusiness(
        start > other.end || end < other.start,
        'Já existe uma faixa sobreposta nesta unidade.',
      )
    }
    const netId = c.db.add(
      'INSERT INTO nd_networks(unitId,name,cidr,vlan,gateway,dns,description) VALUES(?,?,?,?,?,?,?)',
      d.unitId,
      d.name,
      d.cidr,
      d.vlan,
      d.gateway,
      d.dns,
      d.description,
    )
    log(c, unit, 'Cadastrou sub-rede', d.cidr)
    return { id: netId }
  })
  route('post', '/networks/:id/reservations', 'infra.ipam.manage', (c, req) => {
    need(c, 'infra.ipam.view', 'infra.devices.view')
    const n = requireValue(
      c.db.one<Subnet>('SELECT * FROM nd_networks WHERE id=?', param.parse(req.params.id)),
    )
    const unit = getUnit(c, n.unitId)
    const d = reserveInput.parse(req.body)
    const { low, high } = boundaries(n.cidr)
    assertBusiness(
      value(d.ip) >= low && value(d.ip) <= high && n.gateway !== d.ip,
      'IP fora da faixa disponível.',
      400,
    )
    const key = c.db.add(
      'INSERT INTO nd_reservations(networkId,ip,mac,label,kind) VALUES(?,?,?,?,?)',
      n.id,
      d.ip,
      d.mac,
      d.label,
      d.kind,
    )
    log(c, unit, 'Reservou endereço', d.ip)
    return { id: key }
  })
  route('delete', '/reservations/:id', 'infra.ipam.manage', (c, req) => {
    need(c, 'infra.ipam.view', 'infra.devices.view')
    const r = requireValue(
      c.db.one<{ id: number; unitId: number; ip: string }>(
        'SELECT r.id,n.unitId,r.ip FROM nd_reservations r JOIN nd_networks n ON n.id=r.networkId WHERE r.id=?',
        param.parse(req.params.id),
      ),
    )
    const u = getUnit(c, r.unitId)
    c.db.run('DELETE FROM nd_reservations WHERE id=?', r.id)
    log(c, u, 'Liberou endereço', r.ip)
    return { id: r.id }
  })
  route('get', '/links', 'infra.links.view', (c, req) => {
    need(c, 'infra.devices.view')
    return links(
      listScope(c, req.query),
      undefined,
      z.coerce.number().int().min(1).max(90).default(1).parse(req.query.days),
    )
  })
  route('put', '/links/:id', 'infra.links.manage', (c, req) => {
    need(c, 'infra.devices.view', 'infra.links.view')
    const n = getNode(c, req.params.id)
    assertBusiness(
      n.family === 'link' && !getAgent(c, n.agentId).revokedAt,
      'Selecione uma medição por link.',
      400,
    )
    const d = z
      .strictObject({
        data: linkInput,
        cost: z.int().nonnegative().max(9999999999).nullable().optional(),
        revision: z.union([id, z.literal(0)]),
      })
      .parse(req.body)
    if (d.cost !== undefined) need(c, 'infra.links.cost', 'financial.access')
    const old = c.db.one<RawLink>('SELECT * FROM nd_links WHERE nodeId=?', n.id)
    assertVersion(old?.revision ?? 0, d.revision)
    c.db.run(
      `INSERT INTO nd_links(nodeId,data,cost) VALUES(?,?,?) ON CONFLICT(nodeId) DO UPDATE SET data=excluded.data,cost=excluded.cost,revision=revision+1`,
      n.id,
      JSON.stringify(d.data),
      d.cost === undefined ? (old?.cost ?? null) : d.cost,
    )
    log(c, n, 'Atualizou identificação do link', d.data.provider)
    c.previous = old
      ? { data: JSON.parse(old.data), ...(d.cost !== undefined ? { cost: old.cost } : {}) }
      : null
    c.following = d
    return { id: n.id }
  })
}
