import type { ClientData, UnitData, Contact } from '../../shared/clients.ts'
import { formatAddress, blankLocation } from '../../shared/clients.ts'
import type { Company, Unit } from '../../shared/model.ts'
import { Store, denied, requireValue } from '../store.ts'
import { assertBusiness, assertVersion, can, scope, type Context } from '../access/policy.ts'
import type { Branch, ClientInput } from './validation.ts'
export function activeClient(db: Store, id: number) {
  return !!db.one(
    "SELECT 1 FROM companies c LEFT JOIN client_details d ON d.companyId=c.id WHERE c.id=? AND COALESCE(d.status,'Ativo')='Ativo'",
    id,
  )
}
export function companyFor(c: Context, id: number) {
  scope(c, id)
  return requireValue(c.db.one<Company>('SELECT * FROM companies WHERE id=?', id))
}
export function branchFor(c: Context, companyId: number, unitId: number) {
  scope(c, companyId, [unitId])
  return requireValue(c.db.one<Unit>('SELECT * FROM units WHERE id=? AND companyId=?', unitId, companyId))
}
export function customerDetails(db: Store, id: number, notes: boolean) {
  const data = db.one<ClientData>(
    'SELECT kind,alias,stateRegistration,municipalRegistration,whatsapp,website,sector,since,status,notes,revision FROM client_details WHERE companyId=?',
    id,
  )
  const profile: ClientData = data || {
    kind: 'PJ',
    alias: '',
    stateRegistration: '',
    municipalRegistration: '',
    whatsapp: '',
    website: '',
    sector: '',
    since: '',
    status: 'Ativo',
    notes: '',
    revision: 0,
  }
  if (!notes) delete profile.notes
  profile.logoId = db.one<{ id: number }>(
    "SELECT id FROM business_files WHERE domain='logo' AND ownerId=? AND removed=0 ORDER BY id DESC LIMIT 1",
    id,
  )?.id
  return profile
}
export function unitDetails(db: Store, u: Unit, billing: boolean): UnitData {
  const r = db.one<{
    location: string
    billing: string | null
    service: string | null
    contact: string
    headOffice: number
    revision: number
  }>('SELECT * FROM unit_details WHERE unitId=?', u.id)
  if (!r)
    return {
      headOffice: !!db.one(
        'SELECT 1 FROM units WHERE companyId=? AND id=(SELECT min(id) FROM units WHERE companyId=?) AND id=?',
        u.companyId,
        u.companyId,
        u.id,
      ),
      contact: '',
      location: { ...blankLocation(), street: u.address },
      billing: null,
      service: null,
      revision: 0,
    }
  return {
    headOffice: !!r.headOffice,
    location: JSON.parse(r.location),
    billing: billing && r.billing ? JSON.parse(r.billing) : null,
    service: r.service ? JSON.parse(r.service) : null,
    contact: r.contact,
    revision: r.revision,
  }
}
export function saveCompany(c: Context, d: ClientInput, existing?: Company) {
  const db = c.db
  const old = existing && customerDetails(db, existing.id, true)
  if (old) assertVersion(old.revision, d.revision)
  if (d.notes !== undefined && !can(c, 'clients.notes.view')) denied()
  if (d.doc && (d.doc !== existing?.doc || d.kind !== old?.kind)) {
    const doc = d.doc.replace(/[.\/\s-]/g, '').toUpperCase()
    assertBusiness(
      d.kind === 'PF' ? /^\d{11}$/.test(doc) : /^[A-Z0-9]{12}\d{2}$/.test(doc),
      'Confira o formato do CPF ou CNPJ.',
      400,
    )
    const other = db.all<{ id: number; doc: string }>(
      "SELECT id,doc FROM companies WHERE doc<>'' AND id<>?",
      existing?.id || 0,
    )
    assertBusiness(
      !other.some((o) => o.doc.replace(/[.\/\s-]/g, '').toUpperCase() === doc),
      'Já existe um cadastro com este documento.',
    )
  }
  const id =
    existing?.id ??
    db.add(
      'INSERT INTO companies(name,email,phone,doc,retention,createdAt) VALUES(?,?,?,?,?,?)',
      d.name,
      d.email,
      d.phone,
      d.doc,
      d.retention,
      Date.now(),
    )
  if (existing)
    db.run(
      'UPDATE companies SET name=?,email=?,phone=?,doc=?,retention=? WHERE id=?',
      d.name,
      d.email,
      d.phone,
      d.doc,
      d.retention,
      id,
    )
  db.run(
    `INSERT INTO client_details VALUES(?,?,?,?,?,?,?,?,?,?,?,?)
 ON CONFLICT(companyId) DO UPDATE SET kind=excluded.kind,alias=excluded.alias,stateRegistration=excluded.stateRegistration,municipalRegistration=excluded.municipalRegistration,
 whatsapp=excluded.whatsapp,website=excluded.website,sector=excluded.sector,since=excluded.since,status=excluded.status,notes=excluded.notes,revision=excluded.revision`,
    id,
    d.kind,
    d.alias,
    d.stateRegistration,
    d.municipalRegistration,
    d.whatsapp,
    d.website,
    d.sector,
    d.since,
    d.status,
    d.notes ?? old?.notes ?? '',
    (old?.revision || 0) + 1,
  )
  if (!existing && !c.access.unrestricted) {
    db.run('INSERT OR IGNORE INTO grants(userId,companyId) VALUES(?,?)', c.actorId!, id)
    c.access.companyIds.push(id)
  }
  c.companyId = id
  c.previous = existing && { ...existing, ...old }
  c.following = { ...d, id }
  db.log(c.actorId, existing ? 'Atualizou o cadastro de cliente' : 'Cadastrou a empresa ' + d.name, id)
  return id
}
export function saveUnit(c: Context, id: number, d: Branch, existing?: Unit) {
  const db = c.db
  const old = existing && unitDetails(db, existing, true)
  if (old) assertVersion(old.revision, d.revision)
  const siblings = db.all<Unit>('SELECT * FROM units WHERE companyId=? AND id<>?', id, existing?.id || 0)
  const main = !siblings.length || (d.headOffice ?? old?.headOffice ?? false)
  if (!main && old?.headOffice)
    assertBusiness(
      siblings.some((u) => unitDetails(db, u, true).headOffice),
      'Defina outra unidade como matriz antes de alterar esta.',
    )
  if (main && (!old || !old.headOffice))
    for (const u of siblings) {
      const data = unitDetails(db, u, true)
      if (!data.headOffice) continue
      if (!c.access.unitIds.includes(u.id)) denied()
      db.run(
        'INSERT INTO unit_details VALUES(?,0,?,?,?,?,?) ON CONFLICT(unitId) DO UPDATE SET headOffice=0,revision=revision+1',
        u.id,
        data.contact,
        JSON.stringify(data.location),
        data.billing && JSON.stringify(data.billing),
        data.service && JSON.stringify(data.service),
        data.revision + 1,
      )
    }
  const address = formatAddress(d.location) || d.address
  const uid =
    existing?.id ?? db.add('INSERT INTO units(companyId,name,address) VALUES(?,?,?)', id, d.name, address)
  if (existing) db.run('UPDATE units SET name=?,address=? WHERE id=?', d.name, address, uid)
  db.run(
    'INSERT INTO unit_details VALUES(?,?,?,?,?,?,?) ON CONFLICT(unitId) DO UPDATE SET headOffice=excluded.headOffice,contact=excluded.contact,location=excluded.location,billing=excluded.billing,service=excluded.service,revision=excluded.revision',
    uid,
    Number(main),
    d.contact,
    JSON.stringify({
      ...d.location,
      street: d.location.street || (!formatAddress(d.location) ? d.address : ''),
    }),
    d.billing && JSON.stringify(d.billing),
    d.service && JSON.stringify(d.service),
    (old?.revision || 0) + 1,
  )
  c.companyId = id
  c.units = [uid]
  c.previous = existing && { ...existing, ...old }
  c.following = { ...d, id: uid }
  db.log(c.actorId, existing ? 'Atualizou a unidade ' + d.name : 'Cadastrou a unidade ' + d.name, id)
  return uid
}
export function contacts(c: Context, companyId: number) {
  return c.db
    .all<Contact>('SELECT * FROM contacts WHERE companyId=? ORDER BY name', companyId)
    .filter((row) => !row.unitId || c.access.unitIds.includes(row.unitId))
    .map((row) => ({
      ...row,
      financial: !!row.financial,
      technical: !!row.technical,
      approver: !!row.approver,
      canOpen: !!row.canOpen,
    }))
}
export function ticketAccess(db: Store, userId: number) {
  return !db.one('SELECT 1 FROM contacts WHERE userId=? AND canOpen=0', userId)
}
