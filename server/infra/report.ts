import { z } from 'zod'
import {
  Document,
  Packer,
  Paragraph,
  TextRun,
  HeadingLevel,
  Header,
  Footer,
  PageNumber,
  AlignmentType,
} from 'docx'
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { families, sourceName, statusName, type Link, type NodeView } from '../../shared/infra.ts'
import { can, need, type Context, assertBusiness } from '../access/policy.ts'
import { id } from '../validation.ts'
import { requireValue } from '../store.ts'
import { containsSecret } from '../../shared/sanitize.ts'
import { issues } from './events.ts'
import { linkStats, links, networks } from './networks.ts'
import {
  getUnit,
  getNode,
  getAgent,
  currentNodes,
  nodes,
  listAgents,
  log,
  recheck,
  policyOf,
  type InfraRegister,
} from './repository.ts'
import { version } from './telemetry.ts'

type Part = { title: string; items: { heading: string; body: string }[] }
type Report = {
  title: string
  subject: string
  scope: string
  summary: string
  issued: string
  parts: Part[]
}
const input = z.strictObject({
  unitId: id,
  days: z.int().min(1).max(365),
  format: z.enum(['pdf', 'docx']),
  providerId: id.optional(),
})
const when = (ms: number) =>
  new Date(ms).toLocaleString('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'medium',
  })
const num = (v: number) => v.toLocaleString('pt-BR', { maximumFractionDigits: 3 })
const length = (ms: number) => {
  const sec = Math.round(ms / 1000)
  return [
    sec >= 3600 && Math.floor(sec / 3600) + ' h',
    Math.floor(sec / 60) % 60 > 0 && (Math.floor(sec / 60) % 60) + ' min',
    (sec % 60 !== 0 || !sec) && (sec % 60) + ' s',
  ]
    .filter(Boolean)
    .join(' ')
}
const count = (n: number, one: string, multiple: string) => num(n) + ' ' + (n === 1 ? one : multiple)
const clean = (t: string) =>
  containsSecret(t) ||
  /(?:bearer\s+|(?:token|password|senha|api[_ -]?key|community|secret)\s*[:=]\s*\S|https?:\/\/)/i.test(t)
    ? 'Campo omitido'
    : t.replace(/[\x00-\x1f\x7f]/g, ' ').trim()
const brief = (vals: (string | undefined | false | null)[]) => vals.filter(Boolean).join(' · ')
function reportFor(c: Context, arg: z.infer<typeof input>): Report {
  const unit = getUnit(c, arg.unitId)
  const company = requireValue(
    c.db.one<{ name: string }>('SELECT name FROM companies WHERE id=?', unit.companyId),
  )
  const now = Date.now(),
    from = now - arg.days * 86400000
  const parts: Part[] = []
  function section(title: string) {
    const part: Part = { title, items: [] }
    parts.push(part)
    return (heading: string, body: string) =>
      part.items.push({ heading: clean(heading), body: clean(body) })
  }
  const scope = 'De ' + when(from) + ' até ' + when(now) + ' no horário de Brasília'
  const subject = clean(company.name) + '  /  ' + clean(unit.name)
  const issued = when(now)
  function connection(l: Link) {
    const info = l.data
    const entry = section('Desempenho da conexão')
    entry(
      l.name,
      info
        ? brief([
            info.provider,
            info.role,
            info.connection,
            num(info.download) + ' / ' + num(info.upload) + ' Mb/s',
            'SLA de ' + num(info.sla) + '%',
          ])
        : 'Provedor ainda sem cadastro.',
    )
    const mean = l.averages
    entry(
      'Tempo observado',
      brief([
        count(l.sampleCount, 'medição', 'medições'),
        length(l.knownMs) + ' cobertos',
        length(Math.max(0, arg.days * 86400000 - l.knownMs)) + ' sem dados',
        count(l.switches, 'mudança de rota observada', 'mudanças de rota observadas'),
      ]),
    )
    entry(
      'Disponibilidade medida',
      brief([
        l.availability === null ? 'Sem intervalo válido' : num(l.availability) + '%',
        length(l.downMs) + ' de indisponibilidade observada',
        info && l.availability !== null && l.availability < info.sla
          ? 'Abaixo da referência no período medido'
          : null,
      ]),
    )
    entry(
      'Qualidade média',
      brief([
        mean.latency !== undefined && num(mean.latency) + ' ms de latência',
        mean.jitter !== undefined && num(mean.jitter) + ' ms de jitter',
        mean.loss !== undefined && num(mean.loss) + '% de perda nas provas',
        mean.downMbps !== undefined && num(mean.downMbps) + ' Mb/s de recepção',
        mean.upMbps !== undefined && num(mean.upMbps) + ' Mb/s de envio',
      ]) || 'Sem medições de qualidade.',
    )
    if (!l.outages.length) entry('Falhas', 'Sem intervalos de indisponibilidade observados.')
    const complete = l.outages.filter((v) => v.confirmed)
    if (complete.length)
      entry(
        'Recuperação média',
        length(complete.reduce((s, v) => s + v.end - v.start, 0) / complete.length) +
          ' em ' +
          count(complete.length, 'ocorrência', 'ocorrências') +
          ' com retorno confirmado.',
      )
    for (const [idx, item] of l.outages.entries())
      entry(
        'Interrupção ' + (idx + 1),
        brief([
          when(item.start) + ' até ' + when(item.end),
          length(item.end - item.start),
          item.confirmed ? 'Recuperação observada' : 'Sem confirmação da recuperação no intervalo',
        ]),
      )
  }
  const methodology = () =>
    section('Critério de medição')(
      'Interpretação',
      'A disponibilidade considera somente os intervalos com evidência. Trechos sem comunicação são separados. Uma prova sem resposta também pode refletir problemas na rota ou no destino do teste.',
    )
  if (arg.providerId) {
    need(c, 'infra.links.view')
    const n = getNode(c, arg.providerId)
    assertBusiness(
      n.unitId === unit.id && n.family === 'link',
      'O link precisa pertencer à unidade do relatório.',
      400,
    )
    const p = policyOf(getAgent(c, n.agentId))
    const l = linkStats(c.db, n, p.heartbeat * p.misses * 1000, arg.days, false, now)
    connection(l)
    methodology()
    return {
      title: 'Histórico de disponibilidade do link',
      subject,
      scope,
      issued,
      summary: l.sampleCount
        ? count(l.outages.length, 'intervalo de falha', 'intervalos de falha') +
          ' em ' +
          count(l.sampleCount, 'medição', 'medições') +
          '. ' +
          (l.knownMs
            ? 'O link ficou indisponível por ' + length(l.downMs) + ' durante os períodos observados.'
            : 'Ainda não há tempo de observação suficiente.')
        : 'Não houve medição do link no período solicitado.',
      parts,
    }
  }
  const agents = listAgents(c, unit.id)
  const all = currentNodes(c, nodes(c, unit.id), agents, issues, now)
  const byId = new Map(all.map((v) => [v.id, v]))
  const alerts = all.filter((v) => !v.stale && v.issues.length)
  const unavailable = all.filter((v) => v.stale || v.state === 'unknown')
  const status = (v: NodeView) => (v.stale ? 'Leitura desatualizada' : statusName[v.state])
  if (alerts.length || unavailable.length) {
    const pending = section('Pontos para revisão')
    for (const n of [...alerts, ...unavailable.filter((v) => !alerts.includes(v))])
      pending(
        n.name,
        brief([
          n.issues.length
            ? n.issues.filter((x) => x !== 'Indisponível' || n.issues.length === 1).join(', ')
            : status(n),
          'Última leitura em ' + when(n.lastAt),
        ]),
      )
  }
  const inventory = section('Inventário e cobertura')
  const assets = c.db.all<{
    id: number
    name: string
    kind: string
    model: string
    serial: string
    location: string
  }>('SELECT id,name,kind,model,serial,location FROM assets WHERE unitId=? ORDER BY name', unit.id)
  for (const n of all) {
    const coverage = n.coverage?.filter((v) => v.covered)
    inventory(
      n.name,
      brief([
        families[n.family],
        sourceName[n.source],
        status(n),
        n.ip,
        n.mac,
        n.facts.manufacturer,
        n.facts.model,
        n.facts.os,
        n.facts.firmware,
        n.facts.processor,
        n.metrics.ramGB !== undefined && num(n.metrics.ramGB) + ' GB de RAM',
        n.serial && 'Série ' + n.serial,
        n.assetId ? 'Ativo ' + n.assetId : 'Vínculo pendente',
        coverage
          ? coverage.length
            ? 'Cobertura em ' + coverage.map((v) => v.name).join(', ')
            : 'Sem cobertura explícita identificada'
          : null,
      ]),
    )
  }
  for (const r of assets)
    if (!all.some((v) => v.assetId === r.id))
      inventory(r.name, brief([r.kind, r.model, r.serial, r.location, 'Sem sensor vinculado']))
  if (!all.length && !assets.length)
    inventory('Situação', 'Ainda não há registros de equipamento na unidade.')
  const map = section('Mapa físico e lógico')
  for (const n of all) {
    const parent = n.parentId ? byId.get(n.parentId) : undefined
    map(
      n.name,
      brief([
        parent ? 'Ligação ' + n.edge + ' com ' + parent.name : 'Sem dependência registrada',
        n.port && 'Porta ' + n.port,
        n.location,
        n.facts.vlan && 'VLAN ' + n.facts.vlan,
        n.facts.pon && 'PON ' + n.facts.pon,
      ]),
    )
  }
  if (can(c, 'infra.ipam.view'))
    for (const net of networks(c, unit.id)) {
      map(
        net.name,
        brief([
          net.cidr,
          net.vlan ? 'VLAN ' + net.vlan : null,
          net.used + ' endereços ocupados',
          net.conflicts + ' conflitos',
          net.gateway && 'Gateway ' + net.gateway,
        ]),
      )
    }
  if (can(c, 'infra.links.view')) {
    const list = links(c, unit.id, arg.days)
    for (const l of list) connection(l)
    if (list.length) methodology()
  }
  const services = section('Serviços e rotinas de cópia')
  for (const n of all.filter((v) => v.family === 'service' || v.facts.lastBackup))
    services(
      n.name,
      brief([
        n.facts.service,
        status(n),
        n.facts.lastBackup && 'Último arquivo ' + n.facts.lastBackup,
        n.metrics.backupAge !== undefined && num(n.metrics.backupAge) + ' h desde a cópia',
        n.metrics.certDays !== undefined && 'Certificado por ' + n.metrics.certDays + ' dias',
        n.facts.policy,
      ]),
    )
  const licenses = section('Licenças de software e garantias')
  for (const n of all.filter(
    (v) => v.facts.license || v.facts.warranty || v.software?.length || v.metrics.updates !== undefined,
  )) {
    licenses(
      n.name,
      brief([
        n.facts.license && 'Licença ' + n.facts.license,
        n.facts.warranty && 'Garantia ' + n.facts.warranty,
        n.software?.length ? num(n.software.length) + ' programas inventariados' : null,
        n.metrics.updates !== undefined && num(n.metrics.updates) + ' atualizações pendentes',
      ]),
    )
  }
  if (!parts.at(-1)!.items.length)
    licenses('Sem dados', 'Não há informações de licenças ou garantias nas leituras disponíveis.')
  const maintenance = section('Manutenção e recuperação')
  const tasks = c.db.all<{ name: string; reason: string; doneAt: number | null; due: string }>(
    'SELECT a.name,t.reason,t.doneAt,t.due FROM tasks t JOIN assets a ON a.id=t.assetId WHERE a.unitId=? AND (t.doneAt IS NULL OR t.doneAt>=?) ORDER BY t.due',
    unit.id,
    from,
  )
  for (const item of tasks)
    maintenance(
      item.name,
      brief([
        item.reason === 'backup'
          ? 'Conferência de backup'
          : item.reason === 'vault'
            ? 'Revisão de acessos'
            : 'Tarefa técnica',
        'Prazo ' + item.due.split('-').reverse().join('/'),
        item.doneAt ? 'Concluída em ' + when(item.doneAt) : 'Em aberto',
      ]),
    )
  if (can(c, 'infra.config.view'))
    for (const v of all) {
      const latest = version(c.db, v.id)
      if (latest)
        maintenance(
          v.name,
          brief([
            'Cópia dos campos monitorados v' + latest.version,
            when(latest.at),
            latest.origin,
            'Validar o procedimento de recuperação antes de intervir',
          ]),
        )
    }
  if (can(c, 'infra.actions.view')) {
    const jobs = c.db.all<{ name: string; id: number; state: string; finishedAt: number }>(
      `SELECT n.name,j.id,j.state,j.finishedAt FROM nd_jobs j JOIN nd_nodes n ON n.id=j.nodeId JOIN nd_agents a ON a.id=n.agentId WHERE a.unitId=? AND j.finishedAt>=? ORDER BY j.finishedAt DESC`,
      unit.id,
      from,
    )
    for (const r of jobs)
      maintenance(r.name, 'Operação ' + r.id + ' · ' + r.state + ' · ' + when(r.finishedAt))
  }
  if (!parts.at(-1)!.items.length)
    maintenance('Sem registro', 'Nenhuma manutenção ou cópia técnica disponível no período.')
  if (can(c, 'infra.events.view')) {
    const incidents = section('Incidentes e atendimento')
    const rows = c.db.all<{
      title: string
      openedAt: number
      closedAt: number | null
      ticketId: number | null
    }>(
      'SELECT title,openedAt,closedAt,ticketId FROM nd_incidents WHERE unitId=? AND (closedAt IS NULL OR closedAt>=?) ORDER BY openedAt DESC',
      unit.id,
      from,
    )
    for (const v of rows)
      incidents(
        v.title,
        brief([
          'Desde ' + when(v.openedAt),
          v.closedAt ? 'Encerrado em ' + when(v.closedAt) : 'Em atendimento',
          v.ticketId ? 'Chamado ' + v.ticketId : null,
        ]),
      )
  }
  return {
    title: 'Prontuário técnico da unidade',
    subject,
    scope,
    issued,
    summary:
      num(all.length) +
      ' equipamentos e sensores acompanhados. ' +
      num(alerts.length) +
      ' com alertas e ' +
      num(unavailable.length) +
      ' sem leitura atual confirmada. O inventário reflete a última coleta e os indicadores usam o período indicado.',
    parts: parts.filter((p) => p.items.length),
  }
}
async function word(r: Report) {
  const text = (value: string, size: number, color: string, bold = false) =>
    new TextRun({ text: value, font: 'Arial', size, color, bold })
  const body: Paragraph[] = [
    new Paragraph({
      heading: HeadingLevel.TITLE,
      children: [text(r.title, 41, '000000', true)],
      spacing: { after: 220 },
      keepNext: true,
    }),
    new Paragraph({
      children: [text(r.subject, 25, '115E59', true)],
      spacing: { after: 70 },
      keepNext: true,
    }),
    new Paragraph({ children: [text(r.scope, 19, '465863')], spacing: { after: 200 }, keepNext: true }),
    new Paragraph({ children: [text(r.summary, 23, '192D3B')], spacing: { after: 170 } }),
  ]
  for (const part of r.parts) {
    body.push(
      new Paragraph({
        heading: HeadingLevel.HEADING_1,
        children: [text(part.title, 29, '103D4F', true)],
        keepNext: true,
        spacing: { before: 245, after: 95 },
      }),
    )
    for (const { heading, body: detail } of part.items) {
      body.push(
        new Paragraph({
          children: [text(heading, 22, '182F3D', true), text('    ' + detail, 21, '273D4B')],
          keepLines: true,
          spacing: { before: 70, after: 75, line: 291 },
        }),
      )
    }
  }
  const header = new Header({
    children: [
      new Paragraph({
        children: [text('TechPF    /    NEXO      •      INFRAESTRUTURA', 17, '126762', true)],
      }),
    ],
  })
  const footer = new Footer({
    children: [
      new Paragraph({
        alignment: AlignmentType.RIGHT,
        children: [
          text('TechPF     ' + r.issued + '     /     ', 17, '536675'),
          new TextRun({ children: [PageNumber.CURRENT], size: 17 }),
        ],
      }),
    ],
  })
  return Packer.toBuffer(
    new Document({
      creator: 'TechPF',
      title: r.title,
      sections: [
        {
          headers: { default: header },
          footers: { default: footer },
          properties: {
            page: {
              size: { width: 11906, height: 16838 },
              margin: { top: 1200, bottom: 1250, left: 1220, right: 1220, header: 620, footer: 625 },
            },
          },
          children: body,
        },
      ],
    }),
  )
}
async function pdf(r: Report) {
  const doc = await PDFDocument.create()
  doc.setTitle(r.title)
  doc.setAuthor('TechPF')
  const bold = await doc.embedFont(StandardFonts.HelveticaBold),
    regular = await doc.embedFont(StandardFonts.Helvetica)
  const ink = rgb(0.08, 0.18, 0.25),
    teal = rgb(0.03, 0.39, 0.36),
    muted = rgb(0.27, 0.35, 0.42),
    line = rgb(0.81, 0.86, 0.86)
  const latin = (v: string) =>
    v.normalize('NFC').replace(/[^\x20-\x7E\u00A0-\u00FF\u2013\u2014\u2022]/gu, '?')
  let page = doc.addPage([595, 842]),
    y = 0
  const header = () => {
    page.drawText('TechPF    /    NEXO      •      INFRAESTRUTURA', {
      font: bold,
      x: 52,
      y: 791,
      size: 9,
      color: teal,
    })
    page.drawLine({ start: { x: 52, y: 775 }, end: { x: 543, y: 775 }, thickness: 0.8, color: line })
    y = 739
  }
  function room(h: number) {
    if (y - h < 66) {
      page = doc.addPage([595, 842])
      header()
    }
  }
  function lines(v: string, size: number, strong: boolean, width = 490) {
    const f = strong ? bold : regular
    const fits = (s: string) => f.widthOfTextAtSize(s, size) <= width
    const out: string[] = []
    let s = ''
    for (let next of latin(v).split(/\s+/)) {
      if (s && !fits(s + ' ' + next)) {
        out.push(s)
        s = ''
      }
      while (!fits(next)) {
        let end = Math.min(next.length, 140)
        while (end > 1 && !fits(next.slice(0, end))) end--
        out.push(next.slice(0, end))
        next = next.slice(end)
      }
      s += (s ? ' ' : '') + next
    }
    if (s) out.push(s)
    return out
  }
  function print(v: string, size = 10, strong = false, color = ink, leading = 14) {
    for (const row of lines(v, size, strong)) {
      room(leading)
      page.drawText(row, { x: 52, y, font: strong ? bold : regular, color, size })
      y -= leading
    }
  }
  header()
  print(r.title, 23, true, ink, 32)
  print(r.subject, 13, true, teal, 21)
  print(r.scope, 10, false, muted, 19)
  y -= 5
  print(r.summary, 11, false, ink, 16)
  y -= 11
  for (const part of r.parts) {
    const first = part.items[0]
    const sectionHeight =
      38 +
      part.items.reduce(
        (total, row) =>
          total + 14 * (lines(row.heading, 10.5, true).length + lines(row.body, 10, false).length) + 9,
        0,
      )
    if (sectionHeight <= 340) room(sectionHeight)
    room(46 + lines(first.heading, 10.5, true).length * 14 + lines(first.body, 10, false).length * 14)
    y -= 10
    print(part.title, 14, true, teal, 23)
    for (const item of part.items) {
      room(14 * (lines(item.heading, 10.5, true).length + lines(item.body, 10, false).length) + 9)
      print(item.heading, 10.5, true)
      print(item.body, 10, false, muted)
      y -= 9
    }
  }
  for (const [i, p] of doc.getPages().entries()) {
    p.drawLine({ start: { x: 52, y: 58 }, end: { x: 543, y: 58 }, thickness: 0.7, color: line })
    p.drawText('TechPF     /     ' + r.issued, { font: regular, x: 52, y: 37, size: 9, color: muted })
    const index = 'Página ' + (i + 1) + ' de ' + doc.getPageCount()
    p.drawText(index, {
      font: regular,
      x: 543 - regular.widthOfTextAtSize(index, 9),
      y: 37,
      size: 9,
      color: muted,
    })
  }
  return Buffer.from(await doc.save())
}
export function reportAPI(route: InfraRegister) {
  route(
    'post',
    '/reports',
    'infra.reports',
    async (c, req, res) => {
      need(c, 'infra.devices.view')
      const d = input.parse(req.body)
      const result = reportFor(c, d)
      assertBusiness(
        result.parts.reduce((n, v) => n + v.items.length, 0) <= 8000,
        'Relatório muito extenso. Reduza o intervalo para exportar.',
      )
      const output = await (d.format === 'docx' ? word(result) : pdf(result))
      recheck(c, res)
      log(
        c,
        { id: d.unitId },
        'Exportou ' + result.title.toLowerCase(),
        d.format.toUpperCase() + ' · ' + d.days + ' dias',
      )
      res
        .attachment(
          'nexo-' +
            (d.providerId ? 'link-' + d.providerId : 'unidade-' + d.unitId) +
            '-' +
            d.days +
            'd.' +
            d.format,
        )
        .type(
          d.format === 'docx'
            ? 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
            : 'application/pdf',
        )
        .send(output)
    },
    'audited',
  )
}
