import { resolveAccess, accessStamp } from './access/policy.ts'
import { ticketAccess, customerDetails, unitDetails } from './clients/service.ts'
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
  if (
    !resolveAccess(db, u).unitIds.includes(id) ||
    !u.companies.includes(unit.companyId) ||
    (u.role === 'client' && u.unitId !== id)
  )
    return denied()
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
export function assignee(db: Store, id: number, companyId: number, unitId?: number) {
  const person = userById(db, id)
  if (!person?.active || person.role === 'client' || !person.companies.includes(companyId))
    throw new Failure('Selecione um responsável autorizado para esta empresa.')
  const access = resolveAccess(db, person)
  if (
    !access.companyIds.includes(companyId) ||
    (unitId && (!access.permissions.includes('operations.technical') || !access.unitIds.includes(unitId)))
  )
    throw new Failure('Selecione um responsável autorizado para a unidade.')
  return person
}
export function workspace(db: Store, me: Person): Workspace {
  // Todas as seleções partem do vínculo do usuário, inclusive para anexos de uma mensagem.
  const access = resolveAccess(db, me)
  const client = me.role === 'client',
    adm = access.unrestricted
  const technical = access.permissions.includes('operations.technical')
  const restricted = !client && !technical
  const references = access.permissions.includes('contracts.access')
  const billing =
    access.permissions.includes('financial.access') &&
    (access.permissions.includes('financial.receivables.create') ||
      access.permissions.includes('financial.receivables.update'))
  const details =
    access.permissions.includes('clients.view') && access.permissions.includes('clients.access')
  const filter = ' IN (SELECT value FROM json_each(?))'
  const ids = (list: { id: number }[]) => JSON.stringify(list.map((r) => r.id))
  const companies = db.all<Company>(
    'SELECT ' +
      (!details ? "id,name,'' AS email,'' AS phone,'' AS doc,0 AS retention,0 AS createdAt" : '*') +
      ' FROM companies WHERE id' +
      filter +
      ' ORDER BY name',
    JSON.stringify(access.companyIds),
  )
  const units = db.all<Unit>(
    'SELECT id,name,companyId,' +
      (details || client ? 'address' : "'' AS address") +
      ' FROM units WHERE id' +
      filter +
      ' ORDER BY name',
    JSON.stringify(access.unitIds),
  )
  if (details) {
    for (const co of companies)
      co.details = customerDetails(db, co.id, access.permissions.includes('clients.notes.view'))
    for (const unit of units) unit.details = unitDetails(db, unit, true)
  }
  const assets =
    restricted && (!references || !access.permissions.includes('contracts.assets.view'))
      ? []
      : db.all<Asset>(
          'SELECT ' +
            (restricted
              ? "id,name,unitId,kind,'' AS location,0 AS shared,'' AS ip,'' AS os,'' AS model,'' AS serial,'' AS notes,0 AS hasVault,0 AS configAt,0 AS createdAt,0 AS updatedAt"
              : client
                ? "id,name,unitId,kind,location,shared,'' AS ip,'' AS os,'' AS model,'' AS serial,'' AS notes,0 AS hasVault,0 AS configAt,0 AS createdAt,0 AS updatedAt"
                : 'id,unitId,name,kind,model,ip,os,location,serial,notes,shared,vaultSeal IS NOT NULL AS hasVault,configAt,createdAt,updatedAt') +
            ' FROM assets WHERE unitId' +
            filter +
            (client ? ' AND shared=1' : '') +
            ' ORDER BY name',
          ids(units),
        )
  const tickets =
    restricted && !billing && (!references || !access.permissions.includes('contracts.tickets.view'))
      ? []
      : db.all<Ticket>(
          (restricted
            ? "SELECT id,unitId,title,status,NULL AS ownerId,'' AS requester,NULL AS assigneeId,'' AS description,'' AS impact,'' AS started,'Normal' AS priority,0 AS createdAt,0 AS updatedAt,NULL AS closedAt FROM tickets WHERE unitId"
            : 'SELECT * FROM tickets WHERE unitId') +
            filter +
            (client ? ' AND ownerId=?' : '') +
            ' ORDER BY updatedAt DESC,id DESC',
          ids(units),
          ...(client ? [me.id] : []),
        )
  const links = restricted
    ? []
    : db.all<{ ticketId: number; assetId: number }>(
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
  const messages = restricted
    ? []
    : db.all<Message>(
        'SELECT * FROM messages WHERE ticketId' +
          filter +
          (client ? " AND kind<>'note'" : '') +
          ' ORDER BY createdAt,id',
        ids(tickets),
      )
  if (client) for (const m of messages) if (m.userId !== me.id) m.userId = 0
  const files = restricted
    ? []
    : db.all<CopyFile>(
        "SELECT * FROM files WHERE (kind='attachment' AND messageId" +
          filter +
          ')' +
          (client ? '' : ' OR assetId' + filter) +
          ' ORDER BY createdAt DESC,id DESC',
        ids(messages),
        ...(client ? [] : [ids(assets)]),
      )
  if (client) for (const f of files) if (f.createdBy !== me.id) f.createdBy = 0
  const tasks = !technical
    ? []
    : db.all<Pending>(
        'SELECT * FROM tasks WHERE assetId' + filter + ' ORDER BY (doneAt IS NOT NULL),due,id DESC',
        ids(assets),
      )
  const logs = !technical
    ? []
    : db.all<Log>(
        'SELECT * FROM logs' +
          (adm
            ? ''
            : ' WHERE companyId' +
              filter +
              ' AND (assetId IS NULL OR assetId' +
              filter +
              ') AND (ticketId IS NULL OR ticketId' +
              filter +
              ')') +
          ' ORDER BY createdAt DESC,id DESC LIMIT 1500',
        ...(adm ? [] : [ids(companies), ids(assets), ids(tickets)]),
      )
  const reports = !technical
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
  const designs = !technical
    ? []
    : db.all<Design>(
        'SELECT * FROM designs WHERE assetId' + filter + ' ORDER BY createdAt DESC',
        ids(assets),
      )
  const rentalsEnabled = adm && db.options.rentalsEnabled
  const canOpen = client ? ticketAccess(db, me.id) : technical
  return {
    access,
    canOpen,
    accessVersion: accessStamp(access, canOpen),
    me: { ...me, companies: access.companyIds },
    security: {
      initialPassword: !!db.one('SELECT 1 FROM users WHERE id=? AND initialPassword=1', me.id),
      twoFactor: !!db.one('SELECT 1 FROM users WHERE id=? AND totpSeal IS NOT NULL', me.id),
    },
    ai: !!(db.options.localAI || db.options.model) && technical,
    rentalsEnabled,
    companies,
    units,
    assets,
    tickets,
    messages,
    files,
    tasks,
    logs,
    people: listPeople(db, me)
      .filter(
        (u) =>
          adm ||
          (u.unitId
            ? access.unitIds.includes(u.unitId)
            : u.id === me.id || u.companies.some((id) => access.companyIds.includes(id))),
      )
      .map((u) => {
        const visible = adm
          ? u
          : { ...u, companies: u.companies.filter((id) => access.companyIds.includes(id)) }
        if (client) return visible
        const rights = resolveAccess(db, u)
        return {
          ...visible,
          technical: u.role !== 'client' && rights.permissions.includes('operations.technical'),
          ...(adm && access.permissions.includes('access.view') ? { profileNames: rights.profiles } : {}),
        }
      }),
    reports,
    designs,
    kits: rentalsEnabled ? db.all('SELECT * FROM kits ORDER BY name') : [],
    rentals: rentalsEnabled ? db.all('SELECT * FROM rentals ORDER BY start DESC') : [],
  }
}
