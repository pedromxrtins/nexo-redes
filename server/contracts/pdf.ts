import { PDFDocument, StandardFonts, rgb } from 'pdf-lib'
import { type Response } from 'express'
import { type Agreement, type Terms, type Change, money, numberFor } from '../../shared/contracts.ts'
import { type Context, can, need, assertBusiness, resolveAccess } from '../access/policy.ts'
import type { Register } from '../access/routes.ts'
import { record } from '../access/audit.ts'
import { download, storeFile, listFiles } from '../core/files.ts'
import { companyFor } from '../clients/service.ts'
import { type Person, dateKey } from '../../shared/model.ts'
import { param } from '../validation.ts'
import { denied, requireValue } from '../store.ts'
import { agreement, update, move, changeById } from './repository.ts'
import { visibleCommercialDocument, freshAfterPdf } from './lifecycle.ts'
import { input } from './validation.ts'
import { setting, baseSettings } from './settings.ts'
import { assertVersion } from '../access/policy.ts'
const shortDate = (s?: string) => (s ? s.split('-').reverse().join('/') : 'A definir')
const decimal = (v: number) => new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 }).format(v)
function sections(c: Context, r: Agreement, terms: Terms, change?: Change) {
  const db = c.db,
    co = companyFor(c, r.companyId)
  const rows: [string, string[]][] = []
  const names = (table: 'units' | 'assets', ids: number[]) =>
    ids
      .flatMap((id) => {
        if (
          table === 'assets' &&
          c.access.external &&
          !db.one('SELECT 1 FROM assets WHERE id=? AND shared=1', id)
        )
          return []
        const name = db.one<{ name: string }>('SELECT name FROM ' + table + ' WHERE id=?', id)?.name
        return name ? [name] : []
      })
      .join(', ')
  const prefix = change ? 'Condições após o aditivo' : 'Escopo do atendimento'
  if (change)
    rows.push([
      'Aditivo ' + change.id,
      [
        'Vigência a partir de ' + shortDate(change.effective),
        change.detail.description,
        change.detail.reason,
        'Valor anterior de ' +
          money(change.previous.amount - change.previous.discount) +
          ' e novo valor de ' +
          money(terms.amount - terms.discount) +
          '.',
      ],
    ])
  rows.push([
    'Contratante',
    [
      co.name + (co.doc && can(c, 'clients.view') ? '  /  ' + co.doc : ''),
      'Unidades atendidas  /  ' + (names('units', terms.units) || 'A definir'),
      'Vigência  /  ' +
        shortDate(terms.start) +
        ' até ' +
        (terms.indefinite ? 'prazo indeterminado' : shortDate(terms.end)) +
        '   |   Renovação  /  ' +
        terms.renewal,
      ...(r.kind === 'proposal' ? ['Proposta válida até ' + shortDate(terms.validThrough)] : []),
    ],
  ])
  rows.push([
    prefix,
    [
      terms.description,
      ...terms.services.map((v) => {
        const name =
          db.one<{ name: string }>('SELECT name FROM catalog WHERE id=?', v.serviceId)?.name || 'Serviço'
        return [
          name,
          decimal(v.quantity) + ' ' + (v.unit || 'un.'),
          v.interval,
          v.limits,
          v.slaMinutes ? 'SLA de ' + v.slaMinutes + ' min' : '',
          v.additional ? 'Adicional de ' + money(v.additional) : '',
        ]
          .filter(Boolean)
          .join('  /  ')
      }),
      'Equipamentos  /  ' + (names('assets', terms.assets) || 'Sem equipamentos indicados'),
      'Horas técnicas  /  ' +
        (terms.minutes === null ? 'Ilimitadas' : decimal(terms.minutes / 60)) +
        '   |   Visitas  /  ' +
        (terms.visits ?? 'Ilimitadas') +
        (terms.slaMinutes ? '   |   SLA de ' + terms.slaMinutes + ' min' : ''),
      terms.excluded ? 'Fora do escopo  /  ' + terms.excluded : '',
    ],
  ])
  rows.push([
    'Condições comerciais',
    [
      terms.mode +
        '  /  ' +
        terms.interval +
        '   |   Valor de ' +
        money(terms.amount) +
        '   |   Desconto de ' +
        money(terms.discount),
      'Total líquido de ' +
        money(terms.amount - terms.discount) +
        '   |   ' +
        terms.method +
        '   |   Vencimento no dia ' +
        (terms.dueDay || '-'),
      terms.firstDue ? 'Primeiro vencimento em ' + shortDate(terms.firstDue) : '',
      'Hora adicional de ' +
        money(terms.extraHour) +
        '   |   Visita adicional de ' +
        money(terms.extraVisit),
      'Deslocamento de ' + money(terms.travel) + '   |   Emergência de ' + money(terms.emergency),
      'Multa de ' +
        decimal(terms.penaltyBps / 100) +
        '%   |   Juros de ' +
        decimal(terms.interestBps / 100) +
        '%',
      ...(terms.adjustmentDate
        ? [
            'Reajuste por ' +
              terms.index +
              ' a cada ' +
              terms.adjustmentMonths +
              ' meses a partir de ' +
              shortDate(terms.adjustmentDate) +
              (terms.indexBps ? '  /  ' + decimal(terms.indexBps / 100) + '%' : '') +
              ' ' +
              terms.criterion,
          ]
        : []),
    ],
  ])
  const extra = [terms.conditions, terms.clauses, change ? '' : r.formal.prepared || ''].filter(Boolean)
  if (extra.length) rows.push(['Condições gerais e cláusulas', extra])
  return rows
}
export async function generatePdf(c: Context, r: Agreement, change?: Change) {
  const cfg = setting(c.db, 'base', baseSettings).value
  const t = change?.terms || r.terms
  const content = sections(c, r, t, change)
  const doc = await PDFDocument.create(),
    regular = await doc.embedFont(StandardFonts.Helvetica),
    bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const mark = numberFor(r.id, r.kind) + (change ? '-AD' + change.id : '') + '   /   Versão ' + r.version
  const title = change
    ? 'Aditivo contratual'
    : r.kind === 'proposal'
      ? 'Proposta comercial'
      : 'Contrato de prestação de serviços'
  doc.setTitle(title + ' · ' + t.name)
  doc.setAuthor(cfg.organization)
  const navy = rgb(0.08, 0.12, 0.23),
    gray = rgb(0.28, 0.34, 0.45),
    accent = rgb(0.32, 0.24, 0.78),
    soft = rgb(0.91, 0.9, 0.97)
  const valid = new Set(regular.getCharacterSet())
  const clean = (v: string) =>
    Array.from(v.normalize('NFC'))
      .map((ch) => (valid.has(ch.codePointAt(0)!) ? ch : ' '))
      .join('')
  let y = 0
  function addPage() {
    const p = doc.addPage([595, 842])
    p.drawRectangle({ x: 0, y: 832, width: 595, height: 10, color: accent })
    p.drawText(clean(cfg.organization.slice(0, 35)), { x: 46, y: 787, size: 14, font: bold, color: navy })
    const code = clean(mark)
    p.drawText(code, {
      x: 549 - regular.widthOfTextAtSize(code, 10),
      y: 788,
      size: 10,
      font: regular,
      color: gray,
    })
    p.drawLine({ start: { x: 46, y: 769 }, end: { x: 549, y: 769 }, color: soft, thickness: 1 })
    y = 739
    return p
  }
  let page = addPage()
  function write(value: string, size = 10, strong = false, color = navy, spacing = 5) {
    const font = strong ? bold : regular
    const emit = (line: string) => {
      if (y < 77) page = addPage()
      page.drawText(line, { x: 46, y, size, font, color })
      y -= size + 5
    }
    for (const paragraph of value.split(/\r?\n/)) {
      let line = ''
      for (let word of clean(paragraph).trim().split(/\s+/)) {
        if (line && font.widthOfTextAtSize(line + ' ' + word, size) > 501) {
          emit(line)
          line = ''
        }
        while (font.widthOfTextAtSize(word, size) > 501) {
          let n = 1
          while (n < word.length && font.widthOfTextAtSize(word.slice(0, n + 1), size) <= 501) n++
          emit(word.slice(0, n))
          word = word.slice(n)
        }
        line += (line ? ' ' : '') + word
      }
      if (line) emit(line)
    }
    y -= spacing
  }
  write(title, 21, true, navy, 4)
  write(t.name, 14, true, accent)
  write('Emissão em ' + shortDate(c.day) + '   /   ' + r.state, 10, false, gray, 11)
  for (const [heading, items] of content) {
    if (y < 139) page = addPage()
    write(heading, 13, true, accent)
    for (const value of items) if (value) write(value)
    y -= 8
  }
  if (cfg.footer) write(cfg.footer, 9, false, gray)
  if (r.kind === 'contract') {
    if (y < 159) page = addPage()
    y -= 40
    for (const x of [46, 313]) {
      page.drawLine({ start: { x, y }, end: { x: x + 235, y }, color: gray, thickness: 0.6 })
      page.drawText(x === 46 ? 'Contratante' : 'Prestadora', {
        x,
        y: y - 16,
        size: 10,
        font: regular,
        color: gray,
      })
    }
  }
  for (const [i, p] of doc.getPages().entries()) {
    p.drawLine({ start: { x: 46, y: 54 }, end: { x: 549, y: 54 }, color: soft, thickness: 1 })
    p.drawText('Nexo   /   ' + title, { x: 46, y: 32, size: 9, font: regular, color: gray })
    p.drawText(String(i + 1) + ' / ' + doc.getPageCount(), {
      x: 510,
      y: 32,
      size: 9,
      font: bold,
      color: accent,
    })
  }
  return Buffer.from(await doc.save())
}
function revalidate(c: Context, res: Response, r: Agreement) {
  const user = res.locals.current() as Person | null
  if (!user || user.id !== c.actorId) return denied()
  c.access = resolveAccess(c.db, user)
  need(c, c.permission as import('../../shared/permissions.ts').Permission)
  agreement(c, r.id, r.kind)
  visibleCommercialDocument(c)
  freshAfterPdf(c, r)
}
export function installPdf(route: Register) {
  for (const [part, right] of [
    ['contracts', 'contracts.formalization.generate'],
    ['proposals', 'contracts.proposals.export'],
    ['contracts', 'contracts.amendments.export'],
  ] as const) {
    route(
      'post',
      '/' + part + '/:id/actions/' + right.slice(10),
      right,
      async (c, req, res) => {
        visibleCommercialDocument(c)
        const r = agreement(
            c,
            param.parse(req.params.id),
            part === 'contracts' ? 'contract' : 'proposal',
          ),
          d = input.parse(req.body)
        assertVersion(r.revision, d.revision)
        const generate = right === 'contracts.formalization.generate'
        if (generate) {
          move(r, right)
          assertBusiness(
            r.formal.prepared !== undefined && !r.formal.documentId && !r.formal.signatureRequested,
            'Prepare o documento antes de gerar a minuta.',
          )
        }
        const amendment =
          right === 'contracts.amendments.export' ? changeById(c, r, requireValue(d.changeId)) : undefined
        if (amendment) {
          need(c, 'contracts.amendments.view')
          assertBusiness(amendment.kind === 'amendments', 'O registro precisa ser um aditivo.')
        }
        const name =
          numberFor(r.id, r.kind) + (amendment ? '-AD' + amendment.id : '') + '-v' + r.version + '.pdf'
        const identification = can(c, 'clients.view')
        const bytes = await generatePdf(c, r, amendment)
        c.db.tx(() => {
          revalidate(c, res, r)
          if (identification) need(c, 'clients.view')
          if (amendment) {
            need(c, 'contracts.amendments.view')
            changeById(c, r, amendment.id, amendment.revision)
          }
          if (generate) {
            const priorId = listFiles(c.db, 'contract', r.id, c.access.unitIds).find(
              (f) => f.kind === 'Minuta',
            )?.id
            const { id } = storeFile(c, 'contract', r.id, name, bytes, 'Minuta', {
              priorId,
              locked: true,
            })
            update(
              c,
              r,
              { formal: { ...r.formal, generated: id, submitted: undefined, signatureRequested: false } },
              'Gerou PDF do contrato',
            )
          } else c.following = { name, day: dateKey() }
          record(c)
        })
        download(res, name, bytes, 'application/pdf')
      },
      'read',
    )
  }
}
