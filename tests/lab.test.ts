import { test } from 'node:test'
import assert from 'node:assert/strict'
import { analyze, readExport, type Evidence } from '../shared/diagnostic.ts'
import { summaryFacts } from '../shared/summary.ts'
import { renderBrief } from '../server/brief.ts'
import { containsSecret } from '../shared/sanitize.ts'
import { buildProposal, benchChecks } from '../shared/configurator.ts'
import { exampleConfig, sampleExport, sampleLink } from './samples.ts'
import { instance } from './fixture.ts'
import { chooseModel } from '../server/ollama.ts'

test('o modo local exclui modelos remotos e escolhe um modelo de texto instalado', () => {
  const catalog = {
    models: [
      { name: 'embed:local', size: 20 },
      { name: 'text-cloud', size: 10 },
      { name: 'externo', size: 5, remote_host: 'remoto' },
      { name: 'modelo:latest', size: 1000 },
      { name: 'menor:1b', size: 600 },
    ],
  }
  assert.equal(chooseModel(catalog), 'menor:1b')
  assert.equal(chooseModel(catalog, 'modelo'), 'modelo:latest')
  assert.throws(() => chooseModel(catalog, 'externo'))
  assert.throws(() => chooseModel({ models: [] }))
})

test('exportação parcial, entradas desativadas, rotas automáticas e medição de campo', () => {
  const raw = `/ip/address
add address=192.0.2.1/24 interface=ether5 comment="site com gateway=exemplo"
/ip/route
add dst-address=0.0.0.0/0 \\
 gateway=192.0.2.2
add disabled=yes gateway=192.0.2.3
add routing-table=other gateway=192.0.2.4
/ip dhcp-client add interface=ether1
/interface pppoe-client add add-default-route=yes
/ip/firewall/filter add action=drop chain=input
/ip firewall filter
add chain=forward disabled=yes action=accept
add chain=forward action=drop`
  const result = readExport(raw)
  assert.deepEqual(result, {
    addresses: 1,
    routes: 1,
    dhcp: 1,
    pppoe: 1,
    filters: 2,
    input: 1,
    forward: 1,
    recognized: 7,
  })
  const e = { stats: result, expected: 2, complete: false, measurements: [] }
  const findings = analyze(e)
  assert.equal(findings[0].level, 'Conferir')
  assert.equal(findings.at(-1)?.level, 'Pendente')
  const wifi = analyze({ ...e, stats: null, measurements: [{ place: 'Sala', signal: -77, loss: 4 }] })
  assert.equal(wifi.length, 1)
  assert.equal(wifi[0].level, 'Conferir')
  for (const bad of [
    'password=123',
    'private-key="example"',
    'preshared-key=TEST',
    'source=example',
    'on-event=schedule',
    '/system script add name=teste',
    'show-sensitive',
    'password=\\\n   teste',
  ]) {
    assert.ok(containsSecret(bad))
    assert.throws(() => readExport(sampleExport + '\n' + bad))
  }
  assert.throws(() => readExport('Arquivo sem dados'))
})

test('configuração de bancada, limites de suporte e mudanças de modo', () => {
  const first = buildProposal(exampleConfig)
  assert.ok(first.includes('/ip/firewall/filter'))
  assert.match(first, /distance=2 check-gateway=ping/)
  assert.ok(!first.includes('classifier'))
  for (let n = 2; n <= 4; n++) {
    const d = {
      ...exampleConfig,
      links: Array.from({ length: n }, (_, i) => sampleLink(i)),
      mode: 'Balanceamento PCC' as const,
    }
    const output = buildProposal(d)
    assert.equal(output.match(/per-connection-classifier/g)?.length, n)
    assert.equal(output.match(/check-gateway=ping/g)?.length, n + n * n)
    assert.equal(output.match(/action=src-nat/g)?.length, n)
    assert.equal(output.match(/chain=forward action=accept in-interface/g)?.length, n)
    assert.equal(buildProposal(d), output)
  }
  for (const patch of [
    { lan: 'ether1' },
    { lan: 'ether6' },
    { os: '6.49' },
    { model: 'Equipamento desconhecido' },
    { address: '8.8.8.8' },
    { address: '192.168.1.0' },
    { services: ['ICMP'] },
    { address: '10.20.0.6' },
  ]) {
    assert.throws(() => buildProposal({ ...exampleConfig, ...patch } as typeof exampleConfig))
  }
  for (const patch of [
    { gateway: '10.23.0.1' },
    { gateway: '10.20.0.2' },
    { type: 'DHCP' },
    { type: 'PPPoE' },
    { address: '10.20.0.2/24' },
  ]) {
    assert.throws(() =>
      buildProposal({
        ...exampleConfig,
        links: [{ ...sampleLink(0), ...patch }, sampleLink(1)],
      } as typeof exampleConfig),
    )
  }
})
test('histórico de propostas e parecer, permissões e bloqueio da IA por padrão', async (t) => {
  const s = await instance()
  t.after(s.close)
  const a = s.client(1),
    c = s.client(4)
  const evidence: Evidence = {
    stats: readExport(sampleExport),
    expected: 2,
    complete: false,
    measurements: [],
  }
  const data = { assetId: 1, evidence, approved: true }
  await a.send('/lab/summary', { assetId: 1, approved: true, facts: summaryFacts(evidence) }, 'POST', 503)
  await a.send('/reports', { ...data, approved: false }, 'POST', 400)
  await a.send('/reports', { ...data, evidence: { ...evidence, secret: 'fake' } }, 'POST', 400)
  await c.send('/reports', data, 'POST', 403)
  await a.send('/reports', data)
  const d = await a.send('/designs', { assetId: 1, config: exampleConfig })
  await a.send('/designs', { assetId: 1, config: { ...exampleConfig, os: '7.19' } }, 'POST', 400)
  const path = '/designs/' + d.id,
    bench = 'Teste fictício da interface. Nenhum teste físico.'
  await a.send(path, { checks: [true], bench }, 'PATCH', 400)
  await a.send(path, { checks: benchChecks.map(() => true), bench }, 'PATCH')
  await a.send(path, { checks: benchChecks.map(() => true), bench }, 'PATCH', 409)
  const state = await a.data()
  assert.equal(state.reports.length, 1)
  assert.ok(!JSON.stringify(state.reports).includes('192.0.2.1'))
  assert.equal(state.designs[0].checkedBy, 1)
  assert.equal((await c.data()).designs.length, 0)
})

test('integração de IA transmite somente medições e contadores para o Ollama local', async (t) => {
  const s = await instance(true, 'modelo-local')
  t.after(s.close)
  const client = s.client(1)
  const original = globalThis.fetch
  let payload = ''
  t.mock.method(globalThis, 'fetch', async (input: Parameters<typeof fetch>[0], opts?: RequestInit) => {
    if (String(input).startsWith(s.base)) return original(input, opts)
    if (String(input) === 'http://127.0.0.1:11434/api/tags')
      return Response.json({ models: [{ name: 'modelo-local:latest', size: 8000 }] })
    assert.equal(String(input), 'http://127.0.0.1:11434/api/generate')
    assert.equal(opts?.redirect, 'error')
    payload = String(opts?.body)
    return Response.json({ response: JSON.stringify({ prioridade: 'rotas' }) })
  })
  const evidence = {
    stats: readExport(sampleExport),
    expected: 2,
    complete: false,
    measurements: [{ place: 'Sala secreta', signal: -74, loss: 4 }],
  }
  const facts = summaryFacts(evidence)
  await client.send('/lab/summary', { assetId: 1, evidence, approved: true }, 'POST', 400)
  await client.send(
    '/lab/summary',
    { assetId: 1, facts: { ...facts, label: 'Campo pessoal' }, approved: true },
    'POST',
    400,
  )
  const { summary } = await client.send('/lab/summary', { assetId: 1, facts, approved: true })
  assert.deepEqual(JSON.parse(JSON.parse(payload).prompt), facts)
  assert.match(summary, /Conferir as rotas ativas/)
  assert.match(summary, /1 rota padrão IPv4 estática para 2 links previstos/)
  assert.match(summary, /-74 dBm e 4% de perda/)
  assert.match(payload, /-74/)
  assert.doesNotMatch(payload, /Sala secreta|192\.0\.2\.1|Clínica Horizonte|Rafael|assetId/)
})
test('o parecer mantém as medições corretas e recusa respostas livres ou incompatíveis', () => {
  const facts = {
    configuracao: null,
    medicoesWifi: [
      { sinalDBm: -60, perdaPercentual: 6.5 },
      { sinalDBm: -78, perdaPercentual: 0 },
    ],
  }
  const brief = renderBrief(facts, JSON.stringify({ prioridade: 'wifi_sinal' }))
  assert.match(brief, /menor sinal foi -78 dBm e a maior perda foi 6,5%/)
  assert.doesNotMatch(brief, /IPv4|rota padrão/)
  for (const raw of [
    'mínimo de -60 dBm',
    JSON.stringify({ prioridade: 'rotas' }),
    JSON.stringify({ prioridade: 'wifi_sinal', observacao: '-60 dBm' }),
  ])
    assert.throws(() => renderBrief(facts, raw))
})
test('locações são opcionais e exclusivas do administrador, com agenda e vistoria', async (t) => {
  const s = await instance()
  t.after(s.close)
  const c = s.client(1),
    tech = s.client(2)
  const input = {
    kitId: 2,
    customer: 'Campo de teste',
    start: '2027-02-01',
    end: '2027-02-07',
    cents: 10000,
  }
  const { id } = await c.send('/rentals', input)
  await tech.send('/rentals', input, 'POST', 403)
  await c.send('/rentals', { ...input, start: input.end, end: '2027-02-08' }, 'POST', 409)
  const next = await c.send('/rentals', { ...input, start: '2027-02-08', end: '2027-02-10' })
  await c.send('/rentals/' + id, { status: 'Devolvido', notes: 'inválido' }, 'PATCH', 409)
  await c.send('/rentals/' + id, { status: 'Retirado', paid: true, notes: 'Completo' }, 'PATCH')
  await c.send('/rentals/' + next.id, { status: 'Retirado', notes: 'Kit indisponível' }, 'PATCH', 409)
  await c.send('/rentals/' + id, { status: 'Devolvido' }, 'PATCH', 400)
  await c.send('/rentals/' + id, { status: 'Devolvido', notes: 'Cabo devolvido' }, 'PATCH')
  const r = (await c.data()).rentals.find((r) => r.id === id)!
  assert.equal(r.inspection, 'Cabo devolvido')
  assert.equal(r.checkout, 'Completo')
  assert.equal(r.paid, 1)
})
