import { param } from '../validation.ts'
import { z } from 'zod'
import { type Register } from '../access/routes.ts'
import { assertBusiness, can, need, type Context, unitsForOperation } from '../access/policy.ts'
import { requireValue, denied } from '../store.ts'
import { deliverFile, listFiles, storeFile } from '../core/files.ts'
import { agreement } from './repository.ts'
import type { Agreement } from '../../shared/contracts.ts'
export function documents(c: Context, r: Agreement) {
  const files = listFiles(c.db, 'contract', r.id, unitsForOperation(c)).filter(
    (f) =>
      (!f.confidential || can(c, 'contracts.documents.confidential.view')) &&
      (can(c, 'contracts.commercial.view') || f.kind === 'Operacional') &&
      (!c.access.external || (f.shared && !f.confidential)),
  )
  const ids = new Set(files.map((f) => f.id))
  return files.map((f) => (f.priorId && !ids.has(f.priorId) ? { ...f, priorId: null } : f))
}
export function documentFor(c: Context, r: Agreement, id: number) {
  need(c, 'contracts.documents.view')
  return requireValue(documents(c, r).find((f) => f.id === id))
}
const upload = z.strictObject({
  name: z.string(),
  kind: z
    .enum(['Assinado', 'Anexo', 'Aditivo', 'Renovação', 'Encerramento', 'Operacional'])
    .default('Anexo'),
  confidential: z.enum(['0', '1']).default('0'),
  shared: z.enum(['0', '1']).default('0'),
})
export function installDocuments(route: Register) {
  const base = '/contracts/:id/documents'
  route('get', base, 'contracts.documents.list', (c, req) =>
    documents(c, agreement(c, param.parse(req.params.id))),
  )
  for (const version of [false, true]) {
    route(
      'post',
      base + (version ? '/:fileId/versions' : ''),
      version ? 'contracts.documents.version' : 'contracts.documents.upload',
      (c, req) => {
        const r = agreement(c, param.parse(req.params.id))
        const d = upload.parse(req.query)
        const previous = version ? documentFor(c, r, param.parse(req.params.fileId)) : undefined
        if (previous)
          assertBusiness(
            previous.kind === d.kind,
            'A nova versão precisa ter o mesmo tipo de documento.',
            400,
          )
        if (d.confidential === '1') need(c, 'contracts.documents.confidential.view')
        if (d.kind !== 'Operacional') need(c, 'contracts.commercial.view')
        if (d.kind === 'Assinado')
          assertBusiness(/\.pdf$/i.test(d.name), 'O contrato assinado deve ser um PDF.', 400)
        if (d.shared === '1' && d.confidential === '1') denied()
        return storeFile(c, 'contract', r.id, d.name, req.body, d.kind, {
          priorId: previous?.id,
          shared: d.shared === '1',
          confidential: d.confidential === '1',
          locked:
            !!r.formal.validatedBy || d.kind === 'Assinado' || d.shared === '1' || !!previous?.locked,
        })
      },
    )
  }
  route('delete', base + '/:fileId', 'contracts.documents.delete_draft', (c, req) => {
    const r = agreement(c, param.parse(req.params.id)),
      file = documentFor(c, r, param.parse(req.params.fileId))
    assertBusiness(
      !r.formal.validatedBy &&
        !file.locked &&
        !c.db.one('SELECT id FROM business_files WHERE priorId=?', file.id) &&
        !c.db.one('SELECT id FROM contract_changes WHERE documentId=?', file.id) &&
        file.id !== r.formal.generated,
      'Não se pode excluir um documento formalizado ou vinculado.',
    )
    c.db.run('UPDATE business_files SET removed=1 WHERE id=?', file.id)
    c.previous = { id: file.id, kind: file.kind, version: file.version }
  })
  for (const download of [true, false])
    route(
      'get',
      base + '/:fileId/' + (download ? 'download' : 'view'),
      download ? 'contracts.documents.download' : 'contracts.documents.view',
      (c, req, res) => {
        const r = agreement(c, param.parse(req.params.id)),
          id = param.parse(req.params.fileId)
        if (download) {
          requireValue(documents(c, r).find((f) => f.id === id))
        } else documentFor(c, r, id)
        deliverFile(c, res, 'contract', r.id, id, !download)
      },
      'audited',
    )
}
