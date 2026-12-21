import type { Express } from 'express'
import { z } from 'zod'
import { DAY, fileLimit, type CopyFile, type Message } from '../shared/model.ts'
import { containsSecret } from '../shared/sanitize.ts'
import { actor, admin, staff } from './auth.ts'
import { assetFor, ticketFor } from './scope.ts'
import { Failure, Store, denied, requireValue } from './store.ts'
import { param } from './validation.ts'
import { refreshTasks, removeCopy, expireCopies } from './tasks.ts'

type FileData = Omit<CopyFile, 'id' | 'size' | 'deletedAt'>
export function addFile(db: Store, f: FileData, bytes: Buffer) {
  const id = db.add(
    'INSERT INTO files(assetId,ticketId,messageId,kind,filename,size,os,stage,createdAt,createdBy,expiresAt) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
    f.assetId,
    f.ticketId,
    f.messageId,
    f.kind,
    f.filename,
    bytes.length,
    f.os,
    f.stage,
    f.createdAt,
    f.createdBy,
    f.expiresAt,
  )
  db.run('INSERT INTO content(id,sealed) VALUES(?,?)', id, db.encrypt('file:' + id, bytes))
  return id
}
export function validateFile(kind: CopyFile['kind'], filename: string, bytes: Buffer) {
  if (!Buffer.isBuffer(bytes) || !bytes.length || bytes.length > fileLimit(kind))
    throw new Failure('Arquivo vazio ou maior que o limite aceito.', 413)
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _().+-]{1,139}$/u.test(filename) || filename.includes('..'))
    throw new Failure(
      'Renomeie o arquivo usando apenas letras, números, espaços, pontos, parênteses e traços.',
    )
  if (kind === 'attachment') {
    const valid =
      (/\.pdf$/i.test(filename) && bytes.subarray(0, 5).toString() === '%PDF-') ||
      (/\.png$/i.test(filename) && bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a') ||
      (/\.jpe?g$/i.test(filename) && bytes.subarray(0, 3).toString('hex') === 'ffd8ff')
    if (!valid) throw new Failure('Use um PDF, PNG ou JPEG válido.')
  } else if (kind === 'backup') {
    if (!/\.backup$/i.test(filename))
      throw new Failure('Escolha o arquivo binário .backup gerado com senha pelo RouterOS.')
  } else {
    if (!/\.(rsc|txt)$/i.test(filename)) throw new Failure('Escolha uma exportação .rsc ou .txt.')
    const s = bytes.toString('utf8')
    if (/[\0\ufffd]/.test(s) || containsSecret(s))
      throw new Failure(
        'Revise a exportação em UTF-8. Remova senhas, segredos e scripts antes de enviar.',
      )
  }
}
const readOptions = z.object({
  name: z.string(),
  kind: z.enum(['backup', 'export']),
  stage: z.enum(['Antes', 'Depois', 'Rotina']),
  ticketId: param.optional(),
  reviewed: z.literal('1', 'Confirme a revisão antes de enviar.'),
})
export function installFiles(app: Express, db: Store) {
  app.post('/api/assets/:id/files', (req, res) => {
    const me = staff(res),
      assetId = param.parse(req.params.id),
      { asset, unit } = assetFor(db, me, assetId)
    const d = readOptions.parse(req.query)
    if (!asset.os) throw new Failure('Preencha a versão do sistema na ficha do equipamento.')
    if (d.ticketId && ticketFor(db, me, d.ticketId).ticket.unitId !== asset.unitId)
      throw new Failure('Chamado de outra unidade.')
    validateFile(d.kind, d.name, req.body)
    const { retention } = requireValue(
      db.one<{ retention: number }>('SELECT retention FROM companies WHERE id=?', unit.companyId),
    )
    const at = Math.max(Date.now(), asset.configAt)
    const id = db.tx(() => {
      const id = addFile(
        db,
        {
          assetId,
          kind: d.kind,
          ticketId: d.ticketId ?? null,
          messageId: null,
          filename: d.name,
          os: asset.os,
          stage: d.stage,
          createdAt: at,
          createdBy: me.id,
          expiresAt: at + retention * DAY,
        },
        req.body,
      )
      if (d.stage === 'Depois' && d.kind === 'backup')
        db.run('UPDATE assets SET configAt=?,updatedAt=? WHERE id=?', at, at, assetId)
      db.log(
        me.id,
        'Guardou ' + (d.kind === 'backup' ? 'backup' : 'exportação') + ' #' + id + ' · ' + d.stage,
        unit.companyId,
        assetId,
        d.ticketId ?? null,
      )
      refreshTasks(db, assetId, me.id, d.ticketId ?? null, at)
      return id
    })
    res.status(201).json({ id })
  })
  app.post('/api/messages/:id/attachment', (req, res) => {
    const me = actor(res),
      messageId = param.parse(req.params.id)
    const m = requireValue(db.one<Message>('SELECT * FROM messages WHERE id=?', messageId))
    if (m.userId !== me.id || m.kind === 'event' || (m.kind === 'note' && me.role === 'client'))
      return denied()
    const { ticket, unit } = ticketFor(db, me, m.ticketId)
    if (ticket.status === 'Resolvido') throw new Failure('Reabra o chamado para anexar um arquivo.')
    if (db.one('SELECT 1 FROM files WHERE messageId=?', messageId))
      throw new Failure('Já existe um anexo nesta mensagem.')
    const filename = z.string().parse(req.query.name)
    validateFile('attachment', filename, req.body)
    const id = db.tx(() => {
      const id = addFile(
        db,
        {
          assetId: null,
          ticketId: m.ticketId,
          messageId,
          kind: 'attachment',
          filename,
          os: '',
          stage: '',
          createdAt: Date.now(),
          createdBy: me.id,
          expiresAt: null,
        },
        req.body,
      )
      db.log(me.id, 'Anexou um arquivo ao chamado #' + ticket.id, unit.companyId, null, ticket.id)
      return id
    })
    res.status(201).json({ id })
  })
  app.get('/api/files/:id', (req, res) => {
    const me = actor(res),
      id = param.parse(req.params.id)
    expireCopies(db)
    const f = requireValue(db.one<CopyFile>('SELECT * FROM files WHERE id=? AND deletedAt IS NULL', id))
    let companyId: number
    if (f.assetId) companyId = assetFor(db, me, f.assetId).unit.companyId
    else {
      const m = requireValue(
        db.one<Message>('SELECT * FROM messages WHERE id=? AND ticketId=?', f.messageId, f.ticketId),
      )
      if (me.role === 'client' && m.kind === 'note') return denied()
      companyId = ticketFor(db, me, m.ticketId).unit.companyId
    }
    const bytes = requireValue(
      db.one<{ sealed: Uint8Array }>('SELECT sealed FROM content WHERE id=?', id),
    )
    const out = db.decrypt('file:' + id, bytes.sealed)
    db.log(me.id, 'Baixou o arquivo #' + id, companyId, f.assetId, f.ticketId)
    res.setHeader(
      'Content-Disposition',
      "attachment; filename*=UTF-8''" +
        encodeURIComponent(f.filename).replaceAll('(', '%28').replaceAll(')', '%29'),
    )
    res.setHeader('Content-Type', 'application/octet-stream')
    res.send(out)
  })
  app.delete('/api/files/:id', (req, res) => {
    const me = admin(res),
      id = param.parse(req.params.id)
    const f = requireValue(
      db.one<CopyFile>(
        'SELECT * FROM files WHERE id=? AND assetId IS NOT NULL AND deletedAt IS NULL',
        id,
      ),
    )
    assetFor(db, me, f.assetId!)
    db.tx(() => removeCopy(db, f, me.id))
    res.json({ id })
  })
}
