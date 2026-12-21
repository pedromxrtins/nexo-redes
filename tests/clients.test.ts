import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup, today } from './business.ts'
import { lookupCep } from '../server/clients/api.ts'
import { instance, Client } from './fixture.ts'
test('cadastro independente, múltiplas unidades, contatos, documentos, logo e autorização de chamado', async (t) => {
  const x = await instance(false)
  t.after(x.close)
  const c = new Client(x.base)
  await c.send('/login', { username: 'admin', password: 'admin' })
  const individual = await c.send('/companies', {
    name: 'Pessoa de teste',
    kind: 'PF',
    doc: '111.222.333-44',
    since: today,
  })
  const id = individual.id
  assert.equal(individual.unitId, undefined)
  await c.send('/companies', { name: 'Duplicado', doc: '11122233344', kind: 'PF' }, 'POST', 409)
  await c.send('/companies', { name: 'Comercial indevido', amount: 4000 }, 'POST', 400)
  assert.equal((await c.send('/companies')).length, 1)
  const co = await c.send('/companies/' + id)
  assert.equal(co.details.kind, 'PF')
  assert.equal((await c.send('/contracts')).length, 0)
  assert.equal((await c.send('/financial/receivables')).length, 0)
  const updated = {
    name: 'Nome completo do cliente',
    kind: 'PF',
    doc: co.doc,
    notes: 'Conteúdo privativo',
    since: today,
    revision: 1,
  }
  await c.send('/companies/' + id, updated, 'PUT')
  await c.send('/companies/' + id, updated, 'PUT', 409)
  const unit = await c.send('/companies/' + id + '/units', {
    name: 'Matriz',
    location: { cep: '01001-000', street: 'Rua Um', number: '45' },
    billing: { street: 'Rua Dois' },
    service: { street: 'Rua Três' },
    contact: 'Recepção',
  })
  const branch = await c.send('/companies/' + id + '/units', { name: 'Centro', headOffice: false })
  await c.send('/units/' + branch.id, { name: 'Sede atual', headOffice: true }, 'PUT')
  const units = (await c.send('/companies/' + id)).units
  assert.equal(units.filter((u: { details: { headOffice: boolean } }) => u.details.headOffice).length, 1)
  const previous = units.find((u: { id: number }) => u.id === unit.id)
  assert.equal(previous.details.billing.street, 'Rua Dois')
  assert.equal(previous.details.service.street, 'Rua Três')
  const invite = await c.send('/users', {
    name: 'Contato cliente',
    unitId: branch.id,
    role: 'client',
    email: 'contato@example.invalid',
  })
  const external = new Client(x.base)
  await external.send('/activate', {
    name: 'Contato cliente',
    code: invite.code,
    email: 'contato@example.invalid',
    password: 'Somente para os testes',
  })
  const data = {
    unitId: branch.id,
    userId: invite.id,
    name: 'Contato cliente',
    technical: true,
    financial: true,
    approver: true,
    canOpen: false,
  }
  const path = '/companies/' + id + '/contacts'
  const contact = await c.send(path, data)
  assert.equal((await c.send(path))[0].technical, true)
  const ticket = { unitId: branch.id, title: 'Teste de suporte', description: 'Solicitação de contato' }
  await external.send('/tickets', ticket, 'POST', 403)
  await c.send(path + '/' + contact.id, { ...data, canOpen: true }, 'PUT')
  await external.send('/tickets', ticket)
  await external.send(path, undefined, 'GET', 403)
  const file = Buffer.from('%PDF-1.7\nDocumento de homologação')
  const doc = await c.send('/companies/' + id + '/documents?name=cadastro.pdf', file)
  assert.equal((await c.send('/companies/' + id + '/documents')).length, 1)
  assert.equal(await (await c.raw('/companies/' + id + '/documents/' + doc.id)).text(), file.toString())
  const logo = await c.send(
    '/companies/' + id + '/logo?name=logo.png',
    Buffer.from('89504e470d0a1a0a', 'hex'),
  )
  assert.equal((await c.raw('/companies/' + id + '/logo/' + logo.id)).status, 200)
  assert.ok((await c.send('/companies/' + id + '/history')).length > 2)
})
test('CEP valida oito dígitos, trata ausência e retorna endereço com campos mapeados', async () => {
  const stub: typeof fetch = async (url) => {
    assert.equal(url, 'https://viacep.com.br/ws/01001000/json/')
    return Response.json({ logradouro: 'Praça da Sé', bairro: 'Sé', localidade: 'São Paulo', uf: 'SP' })
  }
  assert.equal((await lookupCep('01001000', stub)).city, 'São Paulo')
  await assert.rejects(
    lookupCep('00000000', async () => Response.json({ erro: 'true' })),
    /CEP não encontrado/,
  )
  await assert.rejects(lookupCep('abc', stub))
  await assert.rejects(
    lookupCep('01001000', async () => {
      throw new Error()
    }),
    /indisponível/,
  )
})
test('condições avulsas aceitam tabela padrão ou própria sem recorrência', async (t) => {
  const { admin, tech, companyId } = await setup(t)
  const path = '/contracts/catalog/prices'
  const data = {
    method: 'PIX',
    remote: 8500,
    onsite: 11000,
    minimum: 6000,
    visit: 2500,
    kilometer: 300,
    emergency: 25000,
    days: 10,
    standard: true,
  }
  const table = await admin.send(path, { name: 'Tabela padrão da consultoria', data })
  await admin.send('/contracts/spot/' + companyId, { priceId: table.id }, 'PUT')
  assert.equal((await admin.send('/contracts/options')).spot[0].conditions.remote, 8500)
  await admin.send(
    '/contracts/spot/' + companyId,
    { terms: { ...data, standard: false, remote: 5500 } },
    'PUT',
  )
  assert.equal((await admin.send('/contracts/options')).spot[0].conditions.remote, 5500)
  await tech.send(path, undefined, 'GET', 403)
  await tech.send('/contracts/spot/' + companyId, { priceId: table.id }, 'PUT', 403)
  assert.equal((await admin.send('/contracts')).length, 0)
  assert.equal((await admin.send('/financial/receivables')).length, 0)
})
