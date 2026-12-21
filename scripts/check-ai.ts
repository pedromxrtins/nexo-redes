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
} finally {
  await trial.close()
}
