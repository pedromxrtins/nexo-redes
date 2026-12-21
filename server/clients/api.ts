import { z } from 'zod'
import type { Register } from '../access/routes.ts'
import { can, need, assertBusiness, assertVersion, type Context } from '../access/policy.ts'
import { trail } from '../access/audit.ts'
import { param } from '../validation.ts'
import { requireValue, Failure, denied } from '../store.ts'
import { listFiles, storeFile, deliverFile } from '../core/files.ts'
import { branch, company, contact } from './validation.ts'
import {
  companyFor,
  branchFor,
  customerDetails,
  unitDetails,
  saveCompany,
  saveUnit,
  contacts,
} from './service.ts'
import type { Unit } from '../../shared/model.ts'
export async function lookupCep(value: string, fetcher: typeof fetch = fetch) {
  const cep = z
    .string()
    .regex(/^\d{8}$/, 'Informe oito dígitos.')
    .parse(value)
  try {
    const result = await fetcher('https://viacep.com.br/ws/' + cep + '/json/', {
      redirect: 'error',
      signal: AbortSignal.timeout(5500),
    })
    if (!result.ok) throw new Error()
    const address = (await result.json()) as Record<string, string>
    if (address.erro) throw new Failure('CEP não encontrado. Preencha o endereço manualmente.', 404)
    return z
      .object({ street: z.string(), district: z.string(), city: z.string(), state: z.string() })
      .parse({
        street: address.logradouro,
        district: address.bairro,
        city: address.localidade,
        state: address.uf,
      })
  } catch (e) {
    if (e instanceof Failure) throw e
    throw new Failure(
      'A consulta de CEP está indisponível. Você pode preencher o endereço manualmente.',
      502,
    )
  }
}
function allowNew(c: Context, company = false) {
  const link = c.db.one<{ companies: string | null; units: string | null }>(
    'SELECT companies,units FROM access_assignments WHERE userId=?',
    c.actorId!,
  )
  if (link && (link.units !== null || (company && link.companies !== null))) denied()
}
export function installClients(route: Register) {
  route('get', '/cep/:code', 'clients.cep', (_c, req) => lookupCep(String(req.params.code)))
  route('get', '/companies', 'clients.access', (c) => {
    need(c, 'clients.view')
    return c.db.all(
      'SELECT id,name FROM companies WHERE id IN (SELECT value FROM json_each(?)) ORDER BY name',
      JSON.stringify(c.access.companyIds),
    )
  })
  route('get', '/companies/:id', 'clients.view', (c, req) => {
    const co = companyFor(c, param.parse(req.params.id))
    const units = c.db
      .all<Unit>('SELECT * FROM units WHERE companyId=? ORDER BY name', co.id)
      .filter((u) => c.access.unitIds.includes(u.id))
      .map((u) => ({ ...u, details: unitDetails(c.db, u, true) }))
    return { ...co, details: customerDetails(c.db, co.id, can(c, 'clients.notes.view')), units }
  })
  route('post', '/companies', 'clients.create', (c, req) => {
    allowNew(c, true)
    const { unit, ...d } = company.extend({ unit: branch.optional() }).parse(req.body)
    if (unit) need(c, 'clients.units.manage')
    const id = saveCompany(c, d)
    const unitId = unit ? saveUnit(c, id, { ...unit, headOffice: true }) : undefined
    c.following = { ...d, id, unitId, unit }
    return { id, unitId }
  })
  route('put', '/companies/:id', 'clients.update', (c, req) => {
    need(c, 'clients.view')
    const old = companyFor(c, param.parse(req.params.id))
    const details = customerDetails(c.db, old.id, false)
    const { logoId: _logo, ...prev } = details
    return {
      id: saveCompany(
        c,
        company.parse({
          name: old.name,
          phone: old.phone,
          email: old.email,
          doc: old.doc,
          retention: old.retention,
          ...prev,
          ...req.body,
        }),
        old,
      ),
    }
  })
  route('post', '/companies/:id/units', 'clients.units.manage', (c, req) => {
    need(c, 'clients.view')
    allowNew(c)
    const co = companyFor(c, param.parse(req.params.id))
    return { id: saveUnit(c, co.id, branch.parse(req.body)) }
  })
  route('put', '/units/:id', 'clients.units.manage', (c, req) => {
    need(c, 'clients.view')
    const old = requireValue(c.db.one<Unit>('SELECT * FROM units WHERE id=?', param.parse(req.params.id)))
    branchFor(c, old.companyId, old.id)
    const details = unitDetails(c.db, old, true)
    if (req.body.address && !req.body.location) details.location.street = req.body.address
    return {
      id: saveUnit(c, old.companyId, branch.parse({ name: old.name, ...details, ...req.body }), old),
    }
  })
  route('get', '/companies/:id/contacts', 'clients.contacts.view', (c, req) => {
    const co = companyFor(c, param.parse(req.params.id))
    return contacts(c, co.id)
  })
  for (const update of [false, true])
    route(
      update ? 'put' : 'post',
      '/companies/:id/contacts' + (update ? '/:contactId' : ''),
      'clients.contacts.manage',
      (c, req) => {
        need(c, 'clients.contacts.view')
        const co = companyFor(c, param.parse(req.params.id))
        const data = contact.parse(req.body)
        const old = update
          ? requireValue(contacts(c, co.id).find((row) => row.id === param.parse(req.params.contactId)))
          : null
        if (old) assertVersion(old.revision, data.revision)
        if (data.unitId) branchFor(c, co.id, data.unitId)
        if (data.userId) {
          const person = requireValue(
            c.db.one<{ unitId: number }>(
              'SELECT unitId FROM users WHERE id=? AND unitId IS NOT NULL',
              data.userId,
            ),
          )
          branchFor(c, co.id, person.unitId)
          assertBusiness(
            data.unitId === person.unitId,
            'A conta deve pertencer à unidade deste contato.',
            400,
          )
        }
        const values = [
          data.unitId,
          data.userId,
          data.name,
          data.position,
          data.department,
          data.phone,
          data.whatsapp,
          data.email,
          +data.financial,
          +data.technical,
          +data.approver,
          +data.canOpen,
        ]
        const id =
          old?.id ??
          c.db.add(
            'INSERT INTO contacts(companyId,unitId,userId,name,position,department,phone,whatsapp,email,financial,technical,approver,canOpen,revision) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1)',
            co.id,
            ...values,
          )
        if (old)
          c.db.run(
            'UPDATE contacts SET unitId=?,userId=?,name=?,position=?,department=?,phone=?,whatsapp=?,email=?,financial=?,technical=?,approver=?,canOpen=?,revision=revision+1 WHERE id=?',
            ...values,
            id,
          )
        c.units = [...new Set([old?.unitId, data.unitId].filter((x): x is number => !!x))]
        c.previous = old
        c.following = { ...data, id }
        c.event = old ? 'Atualizou contato' : 'Cadastrou contato'
        return { id }
      },
    )
  route('get', '/companies/:id/history', 'clients.history.view', (c, req) =>
    trail(c, 'client', companyFor(c, param.parse(req.params.id)).id),
  )
  route('get', '/companies/:id/documents', 'clients.documents.view', (c, req) =>
    listFiles(c.db, 'client', companyFor(c, param.parse(req.params.id)).id),
  )
  for (const logo of [false, true]) {
    const path = '/companies/:id/' + (logo ? 'logo' : 'documents')
    route('post', path, logo ? 'clients.update' : 'clients.documents.upload', (c, req) => {
      const co = companyFor(c, param.parse(req.params.id))
      const name = z.string().parse(req.query.name)
      if (logo)
        assertBusiness(
          /\.(jpe?g|png)$/i.test(name) && req.body.length <= 1024 * 1024,
          'Use uma imagem JPG ou PNG de até 1 MB.',
          400,
        )
      return storeFile(c, logo ? 'logo' : 'client', co.id, name, req.body, logo ? 'Logo' : 'Cadastro', {
        locked: true,
      })
    })
    route(
      'get',
      path + '/:fileId',
      logo ? 'clients.view' : 'clients.documents.view',
      (c, req, res) => {
        const co = companyFor(c, param.parse(req.params.id))
        deliverFile(c, res, logo ? 'logo' : 'client', co.id, param.parse(req.params.fileId), logo)
      },
      logo ? 'read' : 'audited',
    )
  }
}
