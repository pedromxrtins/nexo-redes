import type { Response } from 'express'
import { type DocumentInfo } from '../../shared/clients.ts'
import { validateFile } from '../files.ts'
import type { Store } from '../store.ts'
import { requireValue } from '../store.ts'
import { assertBusiness, type Context } from '../access/policy.ts'
type Domain = 'client' | 'logo' | 'contract' | 'receipt'
export const metadata = 'id,name,bytes,createdAt,kind,version,priorId,locked,shared,confidential'
export function listFiles(db: Store, domain: Domain, owner: number, units?: number[]) {
  const filter = units
    ? ' AND NOT EXISTS(SELECT 1 FROM json_each(business_files.units) u WHERE u.value NOT IN (SELECT value FROM json_each(?)))'
    : ''
  return db.all<DocumentInfo>(
    'SELECT ' +
      metadata +
      ' FROM business_files WHERE domain=? AND ownerId=? AND removed=0' +
      filter +
      ' ORDER BY id DESC',
    domain,
    owner,
    ...(units ? [JSON.stringify(units)] : []),
  )
}
export function storeFile(
  c: Context,
  domain: Domain,
  owner: number,
  filename: string,
  bytes: Buffer,
  kind: string,
  options: { priorId?: number; confidential?: boolean; shared?: boolean; locked?: boolean } = {},
) {
  validateFile('attachment', filename, bytes)
  assertBusiness(c.companyId && c.actorId, 'Defina o cliente e o autor do documento.')
  let version = 1
  if (options.priorId) {
    const prior = requireValue(listFiles(c.db, domain, owner).find((f) => f.id === options.priorId))
    version = prior.version + 1
    assertBusiness(
      !prior.confidential || options.confidential,
      'Uma nova versão deve preservar a confidencialidade.',
    )
  }
  const id = c.db.add(
    `INSERT INTO business_files(domain,ownerId,companyId,name,bytes,content,createdAt,userId,kind,priorId,version,confidential,shared,units)
 VALUES(?,?,?,?,?,x'',?,?,?,?,?,?,?,?)`,
    domain,
    owner,
    c.companyId,
    filename,
    bytes.length,
    Date.now(),
    c.actorId,
    kind,
    options.priorId || null,
    version,
    Number(!!options.confidential),
    Number(!!options.shared),
    JSON.stringify(c.units || []),
  )
  c.db.run(
    'UPDATE business_files SET content=?,locked=? WHERE id=?',
    c.db.encrypt('business:' + id, bytes),
    Number(!!options.locked),
    id,
  )
  c.following = { id, kind, version, owner }
  return { id }
}
export function download(
  res: Response,
  name: string,
  bytes: Buffer,
  type = 'application/octet-stream',
  show = false,
) {
  res.set(
    'Content-Disposition',
    (show ? 'inline' : 'attachment') + "; filename*=UTF-8''" + encodeURIComponent(name),
  )
  res.set('Content-Security-Policy', "default-src 'none'; sandbox")
  res.set('X-Content-Type-Options', 'nosniff')
  res.type(type).send(bytes)
}
export function deliverFile(
  c: Context,
  res: Response,
  domain: Domain,
  owner: number,
  id: number,
  show = false,
) {
  const f = requireValue(
    c.db.one<{ name: string; content: Uint8Array }>(
      'SELECT name,content FROM business_files WHERE domain=? AND ownerId=? AND id=? AND companyId=? AND removed=0',
      domain,
      owner,
      id,
      c.companyId!,
    ),
  )
  const mime = /\.pdf$/i.test(f.name)
    ? 'application/pdf'
    : /\.png$/i.test(f.name)
      ? 'image/png'
      : 'image/jpeg'
  c.following = { documentId: id, owner }
  download(res, f.name, c.db.decrypt('business:' + id, f.content), mime, show)
}
export function exportCsv(res: Response, name: string, rows: (string | number | null)[][]) {
  const csv = rows
    .map((r) =>
      r
        .map((cell) => {
          let text = String(cell ?? '').replace(/[\r\n]/g, ' ')
          if (typeof cell === 'string' && /^\s*[=+@-]/.test(text)) text = "'" + text
          return '"' + text.replaceAll('"', '""') + '"'
        })
        .join(';'),
    )
    .join('\r\n')
  download(res, name, Buffer.from('\uFEFF' + csv), 'text/csv')
}
