import { test } from 'node:test'
import assert from 'node:assert/strict'
import { join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createArchive, restoreArchive } from '../scripts/archive.ts'
import { Client, instance } from './fixture.ts'
import { Store } from '../server/store.ts'
import { otp, token } from '../server/security.ts'

test('a base privada restaurada exige novo login e mantém os vínculos e o cofre', async (t) => {
  const original = await instance(false)
  t.after(original.close)
  const user = new Client(original.base)
  const details = { email: 'tecnico@example.invalid', name: 'Admin QA', password: token() }
  await user.send('/login', { username: 'admin', password: 'admin' })
  const { secret, challenge } = await user.send('/account/authenticator', {})
  const secondFactor = otp(details.email, secret)
  await user.send('/account/security', {
    name: details.name,
    email: details.email,
    newPassword: details.password,
    currentPassword: 'admin',
    challenge,
    otp: secondFactor.generate(),
  })
  const site = await user.send('/companies', { name: 'Cliente de teste', unit: { name: 'Matriz' } })
  const { id } = await user.send('/assets', {
    name: 'Roteador de teste',
    unitId: site.unitId,
    os: '7.18.2',
    kind: 'Roteador',
  })
  const reference = 'Teste / Roteador principal'
  await user.send('/assets/' + id + '/vault', { reference }, 'PUT')
  const ticket = await user.send('/tickets', {
    title: 'Conferência de arquivos',
    description: 'Dados de teste',
    unitId: site.unitId,
    assets: [id],
  })
  const contents = Buffer.from('Exemplo não utilizável em equipamento')
  const file = await user.send(
    '/assets/' +
      id +
      '/files?name=teste.backup&stage=Depois&kind=backup&reviewed=1&ticketId=' +
      ticket.id,
    contents,
  )
  const path = join(original.dir, 'piloto.nexo'),
    destination = join(original.dir, 'teste-recuperacao'),
    pass = token()
  await createArchive(original.store.options.directory, path, pass)
  const result = await restoreArchive(path, destination, pass)
  assert.deepEqual(result, { mode: 'private', companies: 1, assets: 1, tickets: 1, files: 1 })
  const restored = await instance(false, undefined, undefined, destination)
  try {
    assert.equal(restored.code, undefined)
    const session = new Client(restored.base)
    session.cookie = user.cookie
    await session.send('/workspace', undefined, 'GET', 401)
    await session.send('/login', {
      ...details,
      otp: secondFactor.generate({ timestamp: Date.now() + 30000 }),
    })
    const ws = await session.data()
    assert.deepEqual(ws.security, { initialPassword: false, twoFactor: true })
    assert.equal(ws.files[0].ticketId, ticket.id)
    assert.deepEqual(ws.tickets[0].assets, [id])
    assert.equal(ws.tasks.filter((task) => !task.doneAt).length, 0)
    assert.equal((await session.send('/assets/' + id + '/vault/view', {})).reference, reference)
    assert.deepEqual(Buffer.from(await (await session.raw('/files/' + file.id)).arrayBuffer()), contents)
  } finally {
    await restored.close()
  }
})

test('cópia portátil, restauração isolada, vínculos, senha errada e corrupção acidental', async (t) => {
  const x = await instance()
  t.after(x.close)
  const client = x.client(1)
  await client.send('/users', {
    email: 'demo@example.invalid',
    name: 'Convidado QA',
    role: 'tech',
    companies: [1],
  })
  const w = await client.data()
  const input = join(x.dir, 'teste.nexo'),
    output = join(x.dir, 'reconstruida'),
    password = token()
  const counts = await createArchive(x.store.options.directory, input, password)
  assert.equal(counts.assets, w.assets.length)
  assert.equal(counts.files, w.files.length)
  const bytes = readFileSync(input)
  assert.equal(bytes.includes('SQLite format'), false)
  assert.equal(bytes.includes(x.store.key), false)
  assert.equal(bytes.includes('Clínica Horizonte'), false)
  await assert.rejects(createArchive(x.store.options.directory, input, password), /já existe/)
  await assert.rejects(restoreArchive(input, output, token()), /Senha incorreta/)
  assert.equal(existsSync(output), false)
  assert.deepEqual(await restoreArchive(input, output, password), counts)
  await assert.rejects(restoreArchive(input, output, password), /já existe/)
  const restored = new Store({ directory: join(output, 'private'), rentalsEnabled: true })
  try {
    assert.equal(restored.one('SELECT * FROM invites'), undefined)
    assert.equal(restored.one('SELECT * FROM sessions'), undefined)
    assert.ok(restored.one('SELECT 1 FROM ticketAssets WHERE ticketId=? AND assetId=1', w.tickets[0].id))
    const ref = restored.one<{ vaultSeal: Uint8Array }>('SELECT vaultSeal FROM assets WHERE id=1')!
    assert.ok(restored.decrypt('vault:1', ref.vaultSeal).toString().includes('horizonte'))
    const b = restored.one<{ sealed: Uint8Array }>('SELECT sealed FROM content WHERE id=1')!
    assert.deepEqual(
      restored.decrypt('file:1', b.sealed),
      Buffer.from(await (await client.raw('/files/1')).arrayBuffer()),
    )
  } finally {
    restored.close()
  }
  const invalid = join(x.dir, 'corrompida.nexo')
  bytes[bytes.length - 55] ^= 1
  writeFileSync(invalid, bytes)
  await assert.rejects(restoreArchive(invalid, output + '2', password), /corrompido/)
  assert.ok(!existsSync(output + '2'))
})
