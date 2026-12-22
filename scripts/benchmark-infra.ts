import { mkdirSync, writeFileSync } from 'node:fs'
import { performance, monitorEventLoopDelay } from 'node:perf_hooks'
import assert from 'node:assert/strict'
import { setup } from '../tests/business.ts'
import { pair, sample } from '../tests/infra.ts'
import { monitor } from '../server/infra/api.ts'
import type { Reading } from '../shared/infra.ts'

const round = (v: number) => Number(v.toFixed(2))
const stats = (times: number[]) => {
  const values = [...times].sort((a, b) => a - b)
  const q = (p: number) => round(values[Math.max(0, Math.ceil(values.length * p) - 1)])
  return { n: values.length, medianMs: q(0.5), p95Ms: q(0.95), maxMs: q(1) }
}
const cycles = Number(process.env.NEXO_BENCH_CYCLES || 720)
if (!Number.isInteger(cycles) || cycles < 30 || cycles > 1440)
  throw new Error('Intervalo de 30 a 1440 ciclos.')
const sensors = 32,
  stations = 2
const reading = (timestamp: number, i: number, k: number) => {
  const metrics = {
    cpu: 15 + ((k + i) % 24),
    memory: 34 + (k % 15),
    disk: 30 + (i % 21),
    freeGB: 640 - (k % 20),
    uptime: 5000 + k * 60,
  }
  let fields: Partial<Reading> = { family: 'host', metrics, ip: '10.18.0.' + (i + 1), parent: 'switch' }
  if (i === 0)
    fields = {
      family: 'router',
      source: 'routeros',
      metrics,
      ip: '10.18.0.1',
      snapshot: [{ section: 'device', key: '1', values: { model: 'LAB' } }],
    }
  if (i === 1)
    fields = {
      family: 'switch',
      source: 'snmp',
      metrics: { ports: 24, bytesIn: k * 128573, bytesOut: k * 784568 },
      ip: '10.18.0.2',
      parent: 'router',
    }
  if (i === 2 || i === 3) {
    const fail = k % 180 > 160 && k % 180 < 165
    const down = fail && i === 2
    fields = {
      family: 'link',
      source: 'http',
      metrics: {
        active: (i === 3) === fail ? 1 : 0,
        loss: down ? 100 : 0,
        ...(down ? {} : { latency: 20 + ((i * k) % 30), jitter: k % 5 }),
      },
      state: down ? 'down' : 'up',
      parent: 'router',
    }
  }
  if (i === 4)
    fields = {
      family: 'ups',
      source: 'ups',
      metrics: { mains: 1, battery: 99, remaining: 114, temperature: 29 },
    }
  if (i === 5)
    fields = {
      family: 'service',
      source: 'prometheus',
      metrics: { serviceUp: 1, connections: 5 + (k % 3) },
      parent: 'pc6',
    }
  return sample(i === 0 ? 'router' : i === 1 ? 'switch' : 'pc' + i, { ...fields, observedAt: timestamp })
}
const x = await setup()
try {
  const { admin, store, unitId, base } = x
  const t0 = Date.now()
  const other = (await admin.data()).units.find((u) => u.companyId !== x.companyId)!
  const agents = await Promise.all([pair(base, admin, unitId), pair(base, admin, other.id)])
  const incoming: number[] = [],
    dashboard: number[] = []
  const sqlNumber = (sql: string) => Number(Object.values(store.one<Record<string, number>>(sql)!)[0])
  const pages = () => sqlNumber('PRAGMA page_count') * sqlNumber('PRAGMA page_size')
  const baseline = pages()
  const money = sqlNumber('SELECT count(*) FROM receivables')
  const loop = monitorEventLoopDelay({ resolution: 10 })
  loop.enable()
  const started = performance.now()
  let peak = process.memoryUsage.rss()
  for (let k = 0; k < cycles; k++) {
    const rows = Array.from({ length: sensors }, (_, i) => reading(t0 - 60000 * (cycles - 1 - k), i, k))
    await Promise.all(
      agents.map(async (agent) => {
        const time = performance.now()
        const result = await agent.sync(rows)
        incoming.push(performance.now() - time)
        assert.equal(result.stored, sensors)
      }),
    )
    if (k % 15 === 0) {
      const time = performance.now()
      const [overview, list] = await Promise.all([
        admin.send('/infra/overview'),
        admin.send('/infra/nodes'),
        admin.send('/infra/events?brief=1'),
      ])
      assert.equal(
        overview.units.reduce((s: number, u: { total: number }) => s + u.total, 0),
        sensors * stations,
      )
      assert.equal(list.length, sensors * stations)
      dashboard.push(performance.now() - time)
      peak = Math.max(peak, process.memoryUsage.rss())
    }
  }
  const elapsed = performance.now() - started
  loop.disable()
  const samples = cycles * stations * sensors
  const growth = pages() - baseline
  assert.equal(sqlNumber('SELECT count(*) FROM nd_samples'), samples)
  assert.equal(sqlNumber('SELECT count(*) FROM receivables'), money)
  assert.equal(sqlNumber('SELECT count(*) FROM nd_versions'), stations)
  assert.deepEqual(store.all('PRAGMA foreign_key_check'), [])
  const replay = Array.from({ length: sensors }, (_, i) => reading(t0, i, cycles - 1))
  assert.equal((await agents[0].sync(replay)).stored, 0)
  // O comparativo de provedores usa a série completa do dia, sem repetir o custo no tempo de ingestão.
  const linkPage: number[] = []
  for (let i = 0; i < 20; i++) {
    const start = performance.now()
    const links = await admin.send('/infra/links?days=1')
    linkPage.push(performance.now() - start)
    assert.equal(links.length, stations * 2)
    for (const link of links) {
      assert.equal(link.sampleCount, cycles)
      assert.equal(link.series.bins.length, 96)
    }
  }
  const cleanup = performance.now()
  monitor(store, t0 + 31 * 86400000)
  const cleanupMs = performance.now() - cleanup
  assert.equal(sqlNumber('SELECT count(*) FROM nd_samples'), 0)
  const result = {
    utc: new Date(t0).toISOString(),
    runtime: process.version,
    arch: process.arch,
    platform: process.platform,
    cycles,
    units: stations,
    sensorsPerUnit: sensors,
    intervalSeconds: 60,
    samples,
    elapsedMs: round(elapsed),
    samplesPerSecond: Math.round((samples * 1000) / elapsed),
    signedPosts: stats(incoming),
    dashboard: stats(dashboard),
    providers: stats(linkPage),
    growthBytes: growth,
    bytesPerSample: round(growth / samples),
    projectedMiBPerDay: round((growth * 1440) / cycles / 2 ** 20),
    peakMiB: round(peak / 2 ** 20),
    eventLoopP95Ms: round(loop.percentile(95) / 1e6),
    retentionSweepMs: round(cleanupMs),
  }
  mkdirSync('tmp', { recursive: true })
  writeFileSync('tmp/infra-benchmark.json', JSON.stringify(result, null, 2) + '\n')
  console.log(result)
} finally {
  await x.close()
}
