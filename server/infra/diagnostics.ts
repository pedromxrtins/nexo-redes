import { z } from 'zod'
import {
  type Diagnosis,
  type Finding,
  type Clue,
  type Reading,
  type FlowSummary,
  statusName,
} from '../../shared/infra.ts'
import { can, need, type Context } from '../access/policy.ts'
import { withPrivateOllama, chooseModel } from '../ollama.ts'
import {
  getNode,
  getAgent,
  policyOf,
  dataOf,
  agentInfo,
  log,
  recheck,
  type InfraRegister,
  type NodeRow,
  nodes,
} from './repository.ts'
import { issues } from './events.ts'
import { version, snapshotOf } from './telemetry.ts'
import { reviewRouter } from './review.ts'

type Measure = { state: Reading['state']; observedAt: number; metrics: string }
function inspect(c: Context, n: NodeRow, days: number): Diagnosis {
  const now = Date.now(),
    a = getAgent(c, n.agentId),
    p = policyOf(a)
  const stale = (v: NodeRow) => now - v.lastAt >= p.heartbeat * p.misses * 1000
  const evidence: Clue[] = [],
    findings: Finding[] = [],
    gaps: string[] = []
  const related = nodes(c, n.unitId)
  const context = dataOf(n)
  const symptoms = issues(n, p)
  const history = c.db.all<Measure>(
    'SELECT observedAt,state,metrics FROM nd_samples WHERE nodeId=? AND observedAt>=? ORDER BY observedAt DESC LIMIT 4000',
    n.id,
    now - days * 86400000,
  )
  const add = (v: NodeRow, why: string, point?: Measure) => {
    const state = point?.state ?? v.state
    const record = {
      id: evidence.length + 1,
      nodeId: v.id,
      at: point?.observedAt ?? v.lastAt,
      label: v.name + ' · ' + why + ' · ' + statusName[state],
      state,
      metrics: point ? JSON.parse(point.metrics) : dataOf(v).metrics,
    }
    evidence.push(record)
    return record.id
  }
  const current = add(n, 'Última leitura')
  const transitions = history
    .filter((m, i) => i && m.state !== history[i - 1].state)
    .slice(0, 5)
    .map((m) => add(n, 'Estado anterior', m))
  const finding = (key: string, title: string, detail: string, checks: string, citations = [current]) => {
    findings.push({ key, title, detail, checks, citations })
  }
  if (!history.length)
    gaps.push('Não houve leitura no intervalo escolhido. A última leitura está fora do período.')
  if (history.length < 2) gaps.push('Faltam amostras para demonstrar uma tendência.')
  if (
    history.some((m, i) => i && history[i - 1].observedAt - m.observedAt > p.heartbeat * p.misses * 1000)
  )
    gaps.push('Há intervalos sem leitura. A duração das falhas pode ser maior que o tempo comprovado.')
  for (const msg of context.missing || []) gaps.push(msg)
  const agentOffline = a.revokedAt || agentInfo(a, now).status === 'Sem comunicação'
  if (agentOffline || stale(n) || n.state === 'unknown') {
    if (agentOffline)
      finding(
        'agente',
        a.revokedAt ? 'Instalação revogada' : 'Agente sem comunicação',
        'Não há sinal recente para determinar o estado atual deste equipamento.',
        'Confirmar o serviço do agente, a comunicação com o portal e a alimentação local por outra fonte.',
      )
    else
      finding(
        'coleta',
        'Estado atual sem confirmação',
        'O agente não apresentou uma leitura conclusiva deste alvo.',
        'Conferir o sensor cadastrado, a validade da fonte e a autorização de leitura.',
      )
    gaps.push('A ausência de dados não comprova queda de Internet ou energia.')
    if (agentOffline && !a.revokedAt) {
      const readings = related
        .filter(
          (v) =>
            v.agentId !== a.id &&
            v.family === 'ups' &&
            v.state !== 'unknown' &&
            dataOf(v).metrics.mains !== undefined,
        )
        .filter((v) => {
          const observer = agentInfo(getAgent(c, v.agentId), now)
          return (
            observer.status !== 'Sem comunicação' &&
            now - v.lastAt < observer.policy.heartbeat * observer.policy.misses * 1000
          )
        })
      const outage = readings.find((v) => dataOf(v).metrics.mains === 0)
      const online = readings.find((v) => dataOf(v).metrics.mains === 1)
      if (outage) {
        finding(
          'energia',
          'Outro agente registrou contingência elétrica',
          outage.name +
            ' sinalizou operação em bateria ou falta na entrada.' +
            (online ? ' Outro sensor registra alimentação normal.' : '') +
            ' A causa da perda de comunicação segue sem confirmação.',
          'Conferir os circuitos atendidos pelo nobreak e a alimentação do agente antes de atribuir a falha à energia.',
          [
            current,
            add(outage, 'Sensor de outra instalação'),
            ...(online ? [add(online, 'Alimentação normal em outro sensor')] : []),
          ],
        )
      } else if (online)
        finding(
          'energia',
          'Há alimentação em outro ponto da unidade',
          online.name + ' registra entrada normal. O circuito deste equipamento pode ser diferente.',
          'Conferir o ponto de alimentação deste agente e o serviço local.',
          [current, add(online, 'Sensor de outra instalação')],
        )
      else gaps.push('Nenhum sensor elétrico recente de outra instalação desta unidade.')
    }
  } else {
    const parent = related.find((v) => v.id === n.parentId)
    if (parent && parent.state === 'down' && n.edge === 'confirmada') {
      const pp = policyOf(getAgent(c, parent.agentId))
      if (now - parent.lastAt < pp.heartbeat * pp.misses * 1000)
        finding(
          'origem',
          'Possível falha na dependência confirmada',
          parent.name + ' está indisponível e atende este equipamento.',
          'Validar energia e conexão no equipamento de origem antes de intervir no dependente.',
          [current, add(parent, 'Dependência confirmada')],
        )
      else gaps.push('A leitura do equipamento de origem está desatualizada.')
    } else if (parent && n.edge !== 'confirmada')
      gaps.push('A dependência foi inferida. Confirme a conexão física.')
    if (n.family === 'link' && symptoms.length) {
      const reserve = related.find(
        (v) =>
          v.id !== n.id &&
          v.agentId === a.id &&
          v.family === 'link' &&
          !stale(v) &&
          v.state === 'up' &&
          dataOf(v).metrics.active === 1,
      )
      const tested =
        reserve && dataOf(reserve).metrics.loss === 0 && dataOf(reserve).metrics.latency !== undefined
      finding(
        'link',
        n.state === 'down' ? 'Falha na prova do link' : 'Qualidade do link abaixo da política',
        symptoms.join(' · ') +
          '. ' +
          (reserve
            ? reserve.name +
              ' foi medido como ativo' +
              (tested ? ' e respondeu sem perda ao teste.' : ' sem teste completo de navegação.')
            : 'Não há confirmação de outra rota ativa e saudável.'),
        'Repetir a medição por origem, verificar a rota padrão e comparar com outro destino antes de atribuir a falha ao provedor.',
        [current, ...(reserve ? [add(reserve, 'Rota alternativa')] : []), ...transitions],
      )
      if (!tested) gaps.push('Continuidade da navegação sem confirmação independente.')
    }
    if (context.metrics.los === 1 || context.metrics.dyingGasp === 1)
      finding(
        'fibra',
        'Alarme óptico ou de alimentação da ONU',
        context.metrics.los === 1
          ? 'O equipamento informou perda de sinal óptico.'
          : 'A OLT registrou o sinal de desligamento da ONU.',
        'Cruzar a porta PON, o horário do último sinal e a disponibilidade das demais ONUs.',
      )
    if (context.metrics.mains === 0)
      finding(
        'energia',
        'Sensor elétrico em contingência',
        'A fonte independente indica operação em bateria ou perda de alimentação. Uma queda geral ainda requer confirmação.',
        'Verificar autonomia, entrada do nobreak e outros sensores da unidade.',
      )
    if (context.metrics.smartOK === 0)
      finding(
        'disco',
        'Disco com alerta SMART',
        'A fonte de gestão do endpoint informou uma condição anormal.',
        'Conferir os indicadores no equipamento e a data da última cópia utilizável antes da manutenção.',
      )
    if (context.metrics.backupOK === 0)
      finding(
        'copia',
        'Cópia fora da política',
        'O monitor de backup não confirmou um arquivo válido e recente.',
        'Conferir a última execução e testar a restauração em ambiente isolado.',
      )
    if (context.metrics.serviceUp === 0 || (n.family === 'service' && n.state === 'down')) {
      const host =
        parent?.state === 'up' && n.edge === 'confirmada' && parent.agentId === a.id && !stale(parent)
          ? parent
          : undefined
      finding(
        'aplicacao',
        'Verificar o serviço',
        host
          ? 'A aplicação não respondeu, mas o host confirmado segue disponível.'
          : 'A verificação funcional não respondeu. O estado do servidor de origem ainda precisa ser confirmado.',
        'Verificar o serviço e repetir a operação de saúde no servidor.',
        [current, ...(host ? [add(host, 'Servidor de origem')] : [])],
      )
    }
    if (context.metrics.certDays !== undefined && context.metrics.certDays < 30)
      finding(
        'certificado',
        'Revisar certificado',
        'O último teste informou validade de ' + context.metrics.certDays + ' dias.',
        'Conferir a data de validade e a renovação na origem autorizada.',
      )
    if ((context.metrics.disk ?? 0) >= p.criticalDisk)
      finding(
        'espaco',
        'Pouco espaço disponível',
        'O uso do disco alcançou o limite de ' + p.criticalDisk + '%.',
        'Validar o volume monitorado e as rotinas de retenção com o responsável.',
      )
    if (!findings.length && symptoms.length)
      finding(
        'saude',
        'Verificar o estado do equipamento',
        symptoms.join(' · '),
        'Conferir as leituras no equipamento e repetir o teste em horário comparável.',
        [current, ...transitions],
      )
    if (!findings.length && transitions.length)
      finding(
        'intermitencia',
        'Serviço recuperado com mudanças recentes',
        'A leitura atual está normal e há transições de estado no histórico.',
        'Comparar os horários com manutenção, energia e alterações recentes.',
        [current, ...transitions],
      )
    if (!findings.length)
      finding(
        'normal',
        'Nenhuma falha medida na última coleta',
        'Os indicadores recebidos estão dentro da política aplicada.',
        'Confirmar a operação percebida pelo usuário e ampliar o intervalo se o problema for intermitente.',
      )
  }
  const result: Diagnosis = { at: now, nodeId: n.id, days, findings, evidence, gaps }
  if (n.source === 'routeros' && can(c, 'infra.config.view')) {
    const latest = version(c.db, n.id)
    if (!latest) gaps.push('Sem cópia verificada da configuração. Alterações estão bloqueadas.')
    else if (latest.origin === 'Autoria não confirmada')
      gaps.push('A origem da alteração da configuração v' + latest.version + ' precisa de confirmação.')
    if (latest && context.configurationVerified && !agentOffline && !stale(n) && n.state === 'up') {
      const initial =
        latest.origin === 'Autoria não confirmada'
          ? c.db.one<{ id: number }>(
              'SELECT id FROM nd_versions WHERE nodeId=? AND version=?',
              n.id,
              latest.version - 1,
            )
          : undefined
      const baseline = initial ? snapshotOf(c.db, initial.id, n.id) : undefined
      const current = snapshotOf(c.db, latest.id, n.id)
      if (current)
        result.review = reviewRouter(
          current,
          latest.version,
          related.filter((v) => v.family === 'link' && v.parentId === n.id).length,
          baseline,
        )
    } else if (latest)
      gaps.push(
        'A coleta atual não confirmou todos os campos da configuração. Confira a última versão disponível.',
      )
    if (
      can(c, 'infra.actions.view') &&
      context.configurationVerified &&
      !agentOffline &&
      !stale(n) &&
      n.state === 'up'
    ) {
      const prepared = (context.capabilities || [])
        .filter((v) => v.kind === 'profile' || v.kind === 'restore')
        .map((v) => ({
          change: v.title,
          why:
            v.kind === 'profile'
              ? 'Alinhar as entradas desativadas ao modelo local aprovado para este equipamento.'
              : 'Recuperar os campos gerenciados da versão imediatamente anterior.',
          risk: v.risk,
          impact:
            'Altera os campos indicados. Exige conferência em bancada antes da ativação de tráfego.',
          checks: v.checks,
          recovery: v.recovery,
          steps: v.steps,
        }))
      result.review = [...(result.review ?? []), ...prepared]
      if (!prepared.length)
        gaps.push('Nenhum modelo de alteração habilitado localmente para este equipamento e versão.')
    }
  }
  return result
}
export function assistantInput(result: Diagnosis) {
  const allowed = [
    'latency',
    'jitter',
    'loss',
    'active',
    'mains',
    'cpu',
    'memory',
    'disk',
    'backupOK',
    'serviceUp',
    'los',
    'dyingGasp',
    'certDays',
    'smartOK',
    'avActive',
    'updates',
  ]
  return {
    checks: result.findings.map((v) => ({ key: v.key, refs: v.citations })),
    gaps: result.gaps.length,
    evidence: result.evidence.map((v) => ({
      id: v.id,
      at: v.at,
      state: v.state,
      metrics: Object.fromEntries(Object.entries(v.metrics).filter(([k]) => allowed.includes(k))),
    })),
  }
}
async function prioritize(origin: string, model: string, result: Diagnosis) {
  const data = assistantInput(result)
  const response = await fetch(origin + '/api/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(90000),
    body: JSON.stringify({
      model,
      stream: false,
      keep_alive: 0,
      options: { temperature: 0, num_ctx: 2048, num_predict: 120 },
      format: {
        type: 'object',
        required: ['key'],
        properties: { key: { type: 'string', enum: data.checks.map((v) => v.key) } },
        additionalProperties: false,
      },
      system:
        'Selecione uma verificação prioritária em JSON com a chave key. Use apenas uma das opções de checks. Considere a ordem temporal das medições e priorize dependências confirmadas, alimentação e perda de conectividade antes de sintomas secundários.',
      prompt: JSON.stringify(data),
    }),
  })
  if (!response.ok) throw new Error()
  const raw = z.object({ response: z.string().max(1024) }).parse(await response.json())
  const choice = z.strictObject({ key: z.string() }).parse(JSON.parse(raw.response))
  const finding = result.findings.find((v) => v.key === choice.key)
  if (!finding) throw new Error()
  return { key: finding.key, citations: finding.citations }
}
export function diagnosticsAPI(route: InfraRegister) {
  let busy = false
  route(
    'post',
    '/nodes/:id/diagnostics',
    'infra.diagnostics',
    async (c, req, res) => {
      need(c, 'infra.devices.view')
      const n = getNode(c, req.params.id)
      const d = z
        .strictObject({ days: z.int().min(1).max(365).default(7), assist: z.boolean().default(false) })
        .parse(req.body)
      const result = inspect(c, n, d.days)
      if (d.assist) {
        if (!c.db.options.localAI && !c.db.options.model)
          result.notice = 'IA local desativada. Parecer calculado pelas medições.'
        else if (busy) result.notice = 'IA em uso. O diagnóstico por regras está disponível.'
        else if (!result.evidence.length || result.findings[0].key === 'coleta')
          result.notice = 'Faltam evidências suficientes para solicitar a priorização local.'
        else {
          busy = true
          try {
            if (c.db.options.localAI)
              result.assisted = await withPrivateOllama(c.db.options.model, (origin, model) =>
                prioritize(origin, model, result),
              )
            else {
              const origin = 'http://127.0.0.1:11434'
              const response = await fetch(origin + '/api/tags', {
                redirect: 'error',
                signal: AbortSignal.timeout(4000),
              })
              if (!response.ok) throw new Error()
              result.assisted = await prioritize(
                origin,
                chooseModel(await response.json(), c.db.options.model!),
                result,
              )
            }
          } catch {
            result.notice =
              'A IA local não concluiu uma recomendação válida. Parecer baseado nas regras de monitoramento.'
          } finally {
            busy = false
          }
        }
      }
      recheck(c, res)
      log(
        c,
        n,
        result.assisted ? 'Priorizou verificações com IA local' : 'Analisou evidências',
        d.days + ' dias',
      )
      return result
    },
    'audited',
  )
  route('get', '/nodes/:id/flows', 'infra.devices.view', (c, req) => {
    const n = getNode(c, req.params.id)
    const days = z.coerce.number().int().min(1).max(30).default(1).parse(req.query.days)
    const start = Date.now() - days * 86400000
    return c.db.all<FlowSummary>(
      `SELECT MIN(f.observedAt) start,MAX(f.observedAt) end,json_extract(v.value,'$.ip') ip,json_extract(v.value,'$.vlan') vlan,json_extract(v.value,'$.protocol') protocol,ROUND(SUM(CAST(json_extract(v.value,'$.bytes') AS REAL))) bytes,COUNT(*) observations
   FROM nd_flows f,json_each(f.items) v WHERE f.nodeId=? AND f.observedAt>=?
   GROUP BY ip,vlan,protocol,CAST(f.observedAt/3600000 AS INTEGER) ORDER BY bytes DESC LIMIT 500`,
      n.id,
      start,
    )
  })
}
