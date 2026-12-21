import type { Express } from 'express'
import { z } from 'zod'
import { analyze, evidenceSchema } from '../shared/diagnostic.ts'
import { summarySchema, type SummaryFacts } from '../shared/summary.ts'
import { buildProposal, configSchema, revision, benchChecks } from '../shared/configurator.ts'
import { staff } from './auth.ts'
import { assetFor } from './scope.ts'
import { Store, Failure, requireValue } from './store.ts'
import { id, param, body } from './validation.ts'
import { chooseModel, withPrivateOllama } from './ollama.ts'
import { availableChecks, renderBrief } from './brief.ts'

async function summarize(facts: SummaryFacts, model: string, origin: string) {
  const options = availableChecks(facts)
  const response = await fetch(origin + '/api/generate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify({
      model,
      stream: false,
      keep_alive: 0,
      options: { temperature: 0, num_predict: 128, num_ctx: 2048 },
      format: {
        type: 'object',
        properties: { prioridade: { type: 'string', enum: options } },
        required: ['prioridade'],
        additionalProperties: false,
      },
      system:
        'Você ajuda o técnico a escolher a verificação prioritária. Considere divergências entre rotas estáticas e links, rotas automáticas, filtros e medições de Wi-Fi com sinal inferior a -70 dBm ou perda maior que 2%. Uma amostra parcial exige confirmação. Indique uma prioridade em JSON no campo prioridade. Opções permitidas: ' +
        options.join(', '),
      prompt: JSON.stringify(facts),
    }),
  })
  if (!response.ok) throw new Error()
  const result = z.object({ response: z.string().trim().min(2).max(3000) }).parse(await response.json())
  return renderBrief(facts, result.response)
}
async function existingOllama(facts: SummaryFacts, preferred: string) {
  const origin = 'http://127.0.0.1:11434'
  const catalog = await fetch(origin + '/api/tags', {
    redirect: 'error',
    signal: AbortSignal.timeout(4000),
  })
  if (!catalog.ok) throw new Error('Ollama indisponível.')
  return summarize(facts, chooseModel(await catalog.json(), preferred), origin)
}
export function installLab(app: Express, db: Store) {
  const input = z.object({ assetId: id, evidence: evidenceSchema, approved: z.literal(true) }).strict()
  let busy = false
  app.post('/api/lab/summary', async (req, res) => {
    const me = staff(res),
      d = z
        .object({ assetId: id, facts: summarySchema, approved: z.literal(true) })
        .strict()
        .parse(req.body)
    const { unit } = assetFor(db, me, d.assetId)
    if (!db.options.localAI && !db.options.model)
      throw new Failure('O resumo local está desativado.', 503)
    if (busy) throw new Failure('Há um resumo em processamento. Tente novamente em instantes.', 429)
    busy = true
    try {
      const summary = db.options.localAI
        ? await withPrivateOllama(db.options.model, (origin, model) => summarize(d.facts, model, origin))
        : await existingOllama(d.facts, db.options.model!)
      db.log(me.id, 'Gerou um rascunho com o modelo local', unit.companyId, d.assetId)
      res.json({ summary })
    } catch {
      throw new Failure(
        'Confira a instalação do Ollama e se há um modelo de texto local disponível. O relatório por regras continua ativo.',
        503,
      )
    } finally {
      busy = false
    }
  })
  app.post('/api/reports', (req, res) => {
    const me = staff(res),
      d = input.extend({ summary: body(3000).default('') }).parse(req.body)
    const { unit } = assetFor(db, me, d.assetId)
    if (!d.evidence.stats && !d.evidence.measurements.length)
      throw new Failure('Adicione uma exportação ou uma medição de campo.')
    const findings = analyze(d.evidence)
    const newId = db.add(
      'INSERT INTO reports(assetId,userId,createdAt,findings,measurements,summary) VALUES(?,?,?,?,?,?)',
      d.assetId,
      me.id,
      Date.now(),
      JSON.stringify(findings),
      JSON.stringify(d.evidence.measurements),
      d.summary,
    )
    db.log(me.id, 'Salvou o diagnóstico #' + newId, unit.companyId, d.assetId)
    res.status(201).json({ id: newId })
  })
  app.post('/api/designs', (req, res) => {
    const me = staff(res),
      d = z.object({ assetId: id, config: configSchema }).parse(req.body)
    const { unit, asset } = assetFor(db, me, d.assetId)
    if (asset.kind !== 'Roteador' || asset.model !== d.config.model || asset.os !== d.config.os)
      throw new Failure('O modelo e a versão devem coincidir com a ficha do roteador.')
    let proposal = ''
    try {
      proposal = buildProposal(d.config)
    } catch (error) {
      throw new Failure((error as Error).message)
    }
    const newId = db.add(
      'INSERT INTO designs(assetId,userId,createdAt,revision,mode,proposal) VALUES(?,?,?,?,?,?)',
      d.assetId,
      me.id,
      Date.now(),
      revision,
      d.config.mode,
      proposal,
    )
    db.log(me.id, 'Preparou a proposta #' + newId, unit.companyId, d.assetId)
    res.status(201).json({ id: newId })
  })
  app.patch('/api/designs/:id', (req, res) => {
    const me = staff(res),
      designId = param.parse(req.params.id)
    const d = z
      .object({ checks: z.array(z.literal(true)).length(benchChecks.length), bench: body(1500, 10) })
      .parse(req.body)
    const design = requireValue(
      db.one<{ assetId: number; proposal: string; checkedAt: number | null }>(
        'SELECT * FROM designs WHERE id=?',
        designId,
      ),
    )
    const { unit, asset } = assetFor(db, me, design.assetId)
    if (
      design.checkedAt ||
      !design.proposal.startsWith(
        '# Nexo | ' + revision + ' | ' + asset.model + ' | RouterOS ' + asset.os + '\n',
      )
    )
      throw new Failure('A proposta já foi revisada ou a ficha foi alterada.', 409)
    db.run(
      'UPDATE designs SET checkedAt=?,checkedBy=?,bench=? WHERE id=?',
      Date.now(),
      me.id,
      d.bench,
      designId,
    )
    db.log(me.id, 'Registrou teste de bancada da proposta #' + designId, unit.companyId, design.assetId)
    res.json({ id: designId })
  })
}
