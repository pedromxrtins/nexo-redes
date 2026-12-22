import { pair, sample } from '../tests/infra.ts'
import assert from 'node:assert/strict'
import type { Diagnosis } from '../shared/infra.ts'
import { summaryFacts } from '../shared/summary.ts'
import { instance } from '../tests/fixture.ts'
import { readExport } from '../shared/diagnostic.ts'
import { sampleExport } from '../tests/samples.ts'
const trial = await instance(true, process.env.NEXO_OLLAMA_MODEL)
try {
  trial.store.options.localAI = true
  const admin = trial.client(1)
  const info = await admin.send('/lab/summary', {
    assetId: 1,
    approved: true,
    facts: summaryFacts({
      expected: 2,
      complete: false,
      stats: readExport(sampleExport),
      measurements: [
        { place: 'Referência fictícia', signal: -60, loss: 0 },
        { place: 'Ponto fictício', signal: -78, loss: 4 },
      ],
    }),
  })
  for (const term of [
    '1 rota padrão IPv4 estática',
    '2 links previstos',
    '1 endereço estático',
    '4 regras de filtro IPv4',
    'menor sinal foi -78 dBm',
    'maior perda foi 4%',
    'Prioridade sugerida pela IA',
  ]) {
    if (!info.summary?.includes(term)) throw new Error('Parecer sem a evidência esperada · ' + term)
  }
  console.log('Amostra fictícia, sujeita a revisão: ' + info.summary)
  const unitId = (await admin.data()).units[0].id
  const agent = await pair(trial.base, admin, unitId)
  const prior = Date.now() - 40000
  await agent.sync([
    sample('sensor', {
      observedAt: prior,
      family: 'service',
      source: 'http',
      metrics: { serviceUp: 1, certDays: 15 },
    }),
    sample('sensor', {
      state: 'down',
      family: 'service',
      source: 'http',
      metrics: { serviceUp: 0, certDays: 15 },
    }),
  ])
  const node = (await admin.send('/infra/nodes'))[0]
  const result = (await admin.send('/infra/nodes/' + node.id + '/diagnostics', {
    days: 1,
    assist: true,
  })) as Diagnosis
  assert.ok(result.assisted, result.notice)
  const selected = result.findings.find((v) => v.key === result.assisted!.key)
  assert.ok(selected)
  assert.ok(
    selected.citations.length > 0 &&
      selected.citations.every((id) => result.evidence.some((e) => e.id === id)),
  )
  assert.deepEqual(await admin.send('/infra/jobs'), [])
  console.log(
    'Infraestrutura · prioridade validada com IA local · ' +
      selected.title +
      ' · evidências ' +
      selected.citations.join(', '),
  )
} finally {
  await trial.close()
}
