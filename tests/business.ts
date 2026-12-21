import { type TestContext } from 'node:test'
import { writeFileSync, mkdirSync } from 'node:fs'
import { PDFDocument } from 'pdf-lib'
import { instance, type Client } from './fixture.ts'
import { termsSchema, daysAfter, monthsAfter, type Terms } from '../shared/contracts.ts'
import { dateKey } from '../shared/model.ts'
import type { Permission } from '../shared/permissions.ts'
import type { ContractView } from '../shared/views.ts'
import { command } from '../shared/commands.ts'
import assert from 'node:assert/strict'
export const today = dateKey()
export async function setup(t?: TestContext) {
  const x = await instance()
  t?.after(x.close)
  const admin = x.client(1),
    tech = x.client(2),
    client = x.client(4),
    other = x.client(5)
  const w = await admin.data()
  const unitId = w.people.find((p) => p.id === 4)!.unitId!,
    companyId = w.units.find((u) => u.id === unitId)!.companyId
  const assets = w.assets.filter((a) => a.unitId === unitId)
  const service = await admin.send('/contracts/catalog/services', { name: 'Atendimento de redes' })
  const type = await admin.send('/contracts/catalog/types', { name: 'Suporte mensal' })
  const terms = termsSchema.parse({
    name: 'Plano de suporte',
    start: today,
    end: daysAfter(monthsAfter(today, 12), -1),
    typeId: type.id,
    units: [unitId],
    responsibleId: 1,
    mode: 'Misto',
    renewal: 'Mediante aprovação',
    amount: 123456,
    interval: 'Mensal',
    dueDay: 28,
    method: 'PIX',
    minutes: 180,
    visits: 2,
    slaMinutes: 120,
    penaltyBps: 200,
    assets: assets.slice(0, 2).map((a) => a.id),
    services: [{ serviceId: service.id, unit: 'mês', slaMinutes: 120, additional: 554433 }],
    conditions: 'Condições do atendimento.',
    internal: 'Texto interno inacessível',
    validThrough: daysAfter(today, 30),
    extraHour: 22500,
  })
  const pdf = await PDFDocument.create()
  pdf.addPage().drawText('Documento de teste para homologacao')
  const bytes = Buffer.from(await pdf.save())
  const draft = async (patch: Partial<Terms> = {}, proposal = false) =>
    (
      await admin.send(proposal ? '/proposals' : '/contracts', {
        companyId,
        terms: { ...terms, ...patch },
      })
    ).id as number
  const action = (
    id: number,
    op: string,
    data: object = {},
    status?: number,
    as: Client = admin,
    proposal = op.startsWith('proposals.'),
  ) => as.send(command(id, ('contracts.' + op) as Permission, proposal), data, 'POST', status)
  const read = (id: number, as: Client = admin, proposal = false): Promise<ContractView> =>
    as.send((proposal ? '/proposals/' : '/contracts/') + id)
  const upload = async (id: number, kind = 'Assinado', flags = '') =>
    (
      await admin.send(
        '/contracts/' + id + '/documents?name=assinatura.pdf&kind=' + encodeURIComponent(kind) + flags,
        bytes,
      )
    ).id as number
  const signed = async (id: number) => ({
    documentId: await upload(id),
    signedOn: today,
    signers: 'Representantes da empresa e da consultoria',
  })
  const imported = async (patch: Partial<Terms> = {}) => {
    const id = await draft(patch)
    await action(id, 'formalization.import', {
      ...(await signed(id)),
      reason: 'Contrato existente na implantação',
    })
    return id
  }
  return {
    ...x,
    session: x.client,
    admin,
    client,
    tech,
    other,
    assets,
    unitId,
    companyId,
    terms,
    draft,
    action,
    read,
    upload,
    signed,
    imported,
    bytes,
  }
}
export async function checkPdf(client: Client, path: string, filename: string, data: object = {}) {
  const response = await client.raw(path, data)
  assert.equal(response.status, 200, response.ok ? '' : await response.text())
  const bytes = Buffer.from(await response.arrayBuffer())
  assert.equal(bytes.subarray(0, 5).toString(), '%PDF-')
  assert.ok((await PDFDocument.load(bytes)).getPageCount() > 0)
  if (process.env.NEXO_EVIDENCE === '1') {
    mkdirSync('tmp/pdfs', { recursive: true })
    writeFileSync('tmp/pdfs/' + filename + '.pdf', bytes)
  }
  return bytes
}
