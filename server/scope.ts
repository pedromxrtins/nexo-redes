import type {
  Asset,
  Company,
  CopyFile,
  Design,
  Log,
  Message,
  Pending,
  Person,
  Report,
  Ticket,
  Unit,
  Workspace,
} from '../shared/model.ts'
import { listPeople, userById } from './auth.ts'
import { Store, denied, requireValue, Failure } from './store.ts'

export function unitFor(db: Store, u: Person, id: number) {
  const unit = requireValue(db.one<Unit>('SELECT * FROM units WHERE id=?', id))
  if (!u.companies.includes(unit.companyId) || (u.role === 'client' && u.unitId !== id)) return denied()
  return unit
}
export function assetFor(db: Store, u: Person, id: number) {
  if (u.role === 'client') return denied()
  const asset = requireValue(
    db.one<Asset & { vaultSeal: Uint8Array | null }>('SELECT * FROM assets WHERE id=?', id),
  )
  const unit = unitFor(db, u, asset.unitId)
  return { asset, unit }
}
export function ticketFor(db: Store, u: Person, id: number) {
  const ticket = requireValue(db.one<Ticket>('SELECT * FROM tickets WHERE id=?', id))
  if (u.role === 'client' && ticket.ownerId !== u.id) return denied()
  return { ticket, unit: unitFor(db, u, ticket.unitId) }
}
export function assignee(db: Store, id: number, companyId: number) {
  const person = userById(db, id)
  if (!person?.active || person.role === 'client' || !person.companies.includes(companyId))
    throw new Failure('Selecione um responsável autorizado para esta empresa.')
  return person
}
export function workspace(db: Store, me: Person): Workspace {
  // Todas as seleções partem do vínculo do usuário, inclusive para anexos de uma mensagem.
  const client = me.role === 'client',
    adm = me.role === 'admin'
  const filter = ' IN (SELECT value FROM json_each(?))'
  const ids = (list: { id: number }[]) => JSON.stringify(list.map((r) => r.id))
  const companies = db.all<Company>(
    'SELECT ' +
      (client ? "id,name,'' AS email,'' AS phone,'' AS doc,0 AS retention,0 AS createdAt" : '*') +
      ' FROM companies WHERE id' +
      filter +
      ' ORDER BY name',
    JSON.stringify(me.companies),
  )
  const units = db.all<Unit>(
    'SELECT * FROM units WHERE companyId' + filter + (client ? ' AND id=?' : '') + ' ORDER BY name',
    ids(companies),
    ...(client ? [me.unitId] : []),
  )
  const assets = db.all<Asset>(
    'SELECT ' +
      (client
        ? "id,name,unitId,kind,location,shared,'' AS ip,'' AS os,'' AS model,'' AS serial,'' AS notes,0 AS hasVault,0 AS configAt,0 AS createdAt,0 AS updatedAt"
        : 'id,unitId,name,kind,model,ip,os,location,serial,notes,shared,vaultSeal IS NOT NULL AS hasVault,configAt,createdAt,updatedAt') +
      ' FROM assets WHERE unitId' +
      filter +
      (client ? ' AND shared=1' : '') +
      ' ORDER BY name',
    ids(units),
  )
  const tickets = db.all<Ticket>(
    'SELECT * FROM tickets WHERE unitId' +
      filter +
      (client ? ' AND ownerId=?' : '') +
      ' ORDER BY updatedAt DESC,id DESC',
    ids(units),
    ...(client ? [me.id] : []),
  )
  const links = db.all<{ ticketId: number; assetId: number }>(
    'SELECT * FROM ticketAssets WHERE ticketId' + filter + ' AND assetId' + filter,
    ids(tickets),
    ids(assets),
  )
  const map = new Map(tickets.map((t) => [t.id, t]))
  for (const t of tickets) {
    t.assets = []
    if (client) t.assigneeId = null
  }
  for (const l of links) map.get(l.ticketId)?.assets.push(l.assetId)
  const messages = db.all<Message>(
    'SELECT * FROM messages WHERE ticketId' +
      filter +
      (client ? " AND kind<>'note'" : '') +
      ' ORDER BY createdAt,id',
    ids(tickets),
  )
  if (client) for (const m of messages) if (m.userId !== me.id) m.userId = 0
  const files = db.all<CopyFile>(
    "SELECT * FROM files WHERE (kind='attachment' AND messageId" +
      filter +
      ')' +
      (client ? '' : ' OR assetId' + filter) +
      ' ORDER BY createdAt DESC,id DESC',
    ids(messages),
    ...(client ? [] : [ids(assets)]),
  )
  if (client) for (const f of files) if (f.createdBy !== me.id) f.createdBy = 0
  const tasks = client
    ? []
    : db.all<Pending>(
        'SELECT * FROM tasks WHERE assetId' + filter + ' ORDER BY (doneAt IS NOT NULL),due,id DESC',
        ids(assets),
      )
  const logs = client
    ? []
    : db.all<Log>(
        'SELECT * FROM logs' +
          (adm ? '' : ' WHERE companyId' + filter) +
          ' ORDER BY createdAt DESC,id DESC LIMIT 1500',
        ...(adm ? [] : [ids(companies)]),
      )
  const reports = client
    ? []
    : db
        .all<
          Report & { findings: string; measurements: string }
        >('SELECT * FROM reports WHERE assetId' + filter + ' ORDER BY createdAt DESC', ids(assets))
        .map((r) => ({
          ...r,
          findings: JSON.parse(r.findings),
          measurements: JSON.parse(r.measurements),
        }))
  const designs = client
    ? []
    : db.all<Design>(
        'SELECT * FROM designs WHERE assetId' + filter + ' ORDER BY createdAt DESC',
        ids(assets),
      )
  const rentalsEnabled = adm && db.options.rentalsEnabled
  return {
    me,
    security: {
      initialPassword: !!db.one('SELECT 1 FROM users WHERE id=? AND initialPassword=1', me.id),
      twoFactor: !!db.one('SELECT 1 FROM users WHERE id=? AND totpSeal IS NOT NULL', me.id),
    },
    ai: !!(db.options.localAI || db.options.model) && !client,
    rentalsEnabled,
    companies,
    units,
    assets,
    tickets,
    messages,
    files,
    tasks,
    logs,
    people: listPeople(db, me),
    reports,
    designs,
    kits: rentalsEnabled ? db.all('SELECT * FROM kits ORDER BY name') : [],
    rentals: rentalsEnabled ? db.all('SELECT * FROM rentals ORDER BY start DESC') : [],
  }
}
