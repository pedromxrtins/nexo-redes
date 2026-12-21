import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Client, instance } from './fixture.ts'
import { otp } from '../server/security.ts'
import { dateKey } from '../shared/model.ts'
import { exampleConfig } from './samples.ts'
import { sampleExport } from './samples.ts'

test('visibilidade por empresa, unidade e solicitante inclui vínculos, notas e arquivos', async (t) => {
  const x = await instance()
  t.after(x.close)
  const admin = x.client(1),
    tech = x.client(2)
  const first = x.client(4),
    second = x.client(5)
  const full = await admin.data(),
    ana = await tech.data(),
    a = await first.data(),
    b = await second.data()
  assert.ok(
    a.companies.length === 1 &&
      a.companies[0].id === 1 &&
      b.companies.length === 1 &&
      b.companies[0].id === 2,
  )
  assert.ok(ana.companies.every((c) => c.id !== 2))
  assert.ok(a.assets.every((asset) => !asset.ip && !asset.notes && !asset.model && asset.shared))
  assert.ok(a.tickets.every((t) => t.ownerId === a.me.id))
  assert.equal(a.people.length, 1)
  assert.ok(a.messages.every((m) => m.kind !== 'note'))
  for (const list of [a.tasks, a.logs, a.files, a.kits, a.reports, a.designs, a.rentals])
    assert.equal(list.length, 0)
  const target = full.assets.find((e) => e.unitId === b.me.unitId && e.kind === 'Roteador')!
  assert.equal(target.ip, full.assets.find((e) => e.unitId === a.me.unitId && e.kind === 'Roteador')?.ip)
  assert.ok(!ana.assets.some((e) => e.id === target.id))
  assert.ok(!ana.logs.some((l) => l.companyId === 2))
  const backup = full.files.find((f) => f.assetId === target.id)!
  for (const u of [tech, first, second]) {
    await u.send('/files/' + backup.id, undefined, 'GET', 403)
    await u.send('/assets/' + target.id + '/vault/view', {}, 'POST', 403)
    await u.send('/assets/' + target.id + '/vault', { reference: 'Item' }, 'PUT', 403)
    await u.send('/users', { name: 'Teste' }, 'POST', 403)
    await u.send('/kits', {}, 'POST', 403)
  }
  await tech.send(
    '/tickets',
    { unitId: target.unitId, title: 'Teste não permitido', description: 'Uma área não atribuída' },
    'POST',
    403,
  )
  const count = (await tech.data()).tickets.length
  await tech.send(
    '/tickets',
    {
      unitId: a.me.unitId,
      title: 'Vínculo indevido',
      description: 'Equipamento de fora',
      assets: [target.id],
    },
    'POST',
    403,
  )
  assert.equal(
    (await tech.data()).tickets.length,
    count,
    'Falha no vínculo deve reverter a abertura inteira',
  )
  await first.send(
    '/tickets/' + b.tickets[0].id + '/messages',
    { kind: 'reply', body: 'Resposta sem acesso' },
    'POST',
    403,
  )
  await first.send(
    '/tickets/' + a.tickets[0].id + '/messages',
    { kind: 'note', body: 'Nota do cliente' },
    'POST',
    403,
  )
  const raw = await admin.raw('/files/' + backup.id)
  assert.match(raw.headers.get('content-disposition') || '', /^attachment/)
  assert.equal(raw.headers.get('cache-control'), 'private, no-store')
  assert.ok((await raw.text()).startsWith('SIMULAÇÃO'))
  assert.ok((await admin.data()).logs.some((l) => l.action.includes('Baixou o arquivo #' + backup.id)))
})

test('fluxo completo de atendimento, anexo privado, solução e reabertura pelo cliente', async (t) => {
  const x = await instance()
  t.after(x.close)
  const customer = x.client(4),
    tech = x.client(2),
    other = x.client(5)
  await customer.send(
    '/tickets',
    { title: 'Vínculo indevido', description: 'Ativo privado', unitId: 1, assets: [1] },
    'POST',
    403,
  )
  const { id } = await customer.send('/tickets', {
    title: 'Recepção sem impressão',
    description: 'Desde às 9',
    unitId: 1,
    ownerId: 5,
    assigneeId: 1,
    assets: [4],
  })
  const created = (await customer.data()).tickets.find((t) => t.id === id)!
  assert.equal(created.ownerId, 4)
  assert.equal(created.assigneeId, null)
  assert.deepEqual(created.assets, [4])
  const url = '/tickets/' + id
  await customer.send(url, { status: 'Resolvido', reply: 'Manual' }, 'PATCH', 403)
  await tech.send(
    url,
    {
      status: 'Em atendimento',
      assigneeId: 2,
      priority: 'Alta',
      assets: [1, 4],
      updatedAt: created.updatedAt,
    },
    'PATCH',
  )
  await tech.send(url, { priority: 'Média', updatedAt: created.updatedAt }, 'PATCH', 409)
  const note = await tech.send(url + '/messages', { kind: 'note', body: 'Somente para técnicos' })
  const bytes = Buffer.from('%PDF-1.7\nexemplo de teste')
  const secret = await tech.send('/messages/' + note.id + '/attachment?name=interno.pdf', bytes)
  await customer.send('/files/' + secret.id, undefined, 'GET', 403)
  const reply = await tech.send(url + '/messages', { kind: 'reply', body: 'Confirme a impressão.' })
  const pub = await tech.send('/messages/' + reply.id + '/attachment?name=publico.pdf', bytes)
  const before = await customer.data()
  assert.ok(!JSON.stringify(before).includes('Somente para técnicos'))
  assert.ok(before.files.some((f) => f.id === pub.id))
  assert.ok(!before.files.some((f) => f.id === secret.id))
  assert.deepEqual(Buffer.from(await (await customer.raw('/files/' + pub.id)).arrayBuffer()), bytes)
  await other.send('/files/' + pub.id, undefined, 'GET', 403)
  await tech.send(url, { status: 'Aguardando cliente' }, 'PATCH')
  await customer.send(url + '/messages', { kind: 'reply', body: 'Impressão ok' })
  assert.equal((await tech.data()).tickets.find((t) => t.id === id)?.status, 'Em atendimento')
  await tech.send(url, { status: 'Resolvido' }, 'PATCH', 400)
  await tech.send(url, { status: 'Resolvido', reply: 'Impressora funcionando.' }, 'PATCH')
  await customer.send(url + '/messages', { kind: 'reply', body: 'teste' }, 'POST', 400)
  await customer.send(url, { status: 'Aberto', reply: 'Voltou a falhar' }, 'PATCH')
  const after = await tech.data()
  const updated = after.tickets.find((t) => t.id === id)!
  assert.equal(updated.status, 'Aberto')
  assert.equal(updated.closedAt, null)
  assert.equal(updated.priority, 'Alta')
  assert.deepEqual(updated.assets, [1, 4])
  assert.ok(after.messages.some((m) => m.ticketId === id && m.body === 'Somente para técnicos'))
  assert.ok(after.messages.some((m) => m.ticketId === id && m.body === 'Chamado reaberto'))
})

test('cofre, histórico, versões criptografadas, pendência independente e retenção', async (t) => {
  const x = await instance()
  t.after(x.close)
  const admin = x.client(1)
  const company = await admin.send('/companies', {
    name: 'Laboratório',
    retention: 30,
    unit: { name: 'Matriz' },
  })
  const device = {
    unitId: company.unitId,
    name: 'Bancada',
    kind: 'Roteador',
    os: '7.18.2',
    model: exampleConfig.model,
    ip: '192.168.10.1',
  }
  const a = await admin.send('/assets', device)
  const url = '/assets/' + a.id
  await admin.send('/assets', { ...device, name: 'Outro roteador' }, 'POST', 409)
  const ticket = await admin.send('/tickets', {
    unitId: company.unitId,
    title: 'Teste em bancada',
    description: 'Conferir retorno',
    assets: [a.id],
  })
  await admin.send(
    '/tickets/' + ticket.id,
    { status: 'Resolvido', reply: 'Tratado, backup pendente' },
    'PATCH',
  )
  const pending = async () => (await admin.data()).tasks.filter((t) => t.assetId === a.id && !t.doneAt)
  const tasks = await pending()
  assert.equal(tasks.length, 2)
  assert.ok(tasks.every((t) => t.ticketId === ticket.id && t.assigneeId === 1 && t.due >= dateKey()))
  await admin.send('/tasks/' + tasks[0].id, { done: true }, 'PATCH', 400)
  await admin.send(url + '/vault', { reference: 'https://user:abc@localhost/token' }, 'PUT', 400)
  const ref = 'Exemplo / Acesso / Roteador-02'
  await admin.send(url + '/vault', { reference: ref }, 'PUT')
  assert.equal((await admin.send(url + '/vault/view', {})).reference, ref)
  assert.ok(!JSON.stringify(await admin.data()).includes(ref))
  assert.equal((await pending()).length, 1)
  const upload = url + '/files?name=copia.backup&kind=backup&reviewed=1&stage='
  const bytes = Buffer.from('conteudo binario de QA')
  await admin.send(upload + 'Antes', bytes)
  assert.equal((await pending()).length, 1)
  const old = await admin.send(upload + 'Depois', bytes)
  await admin.send(
    url + '/files?name=rede.rsc&kind=export&stage=Depois&reviewed=1',
    Buffer.from(sampleExport),
  )
  assert.equal(
    (await pending()).length,
    0,
    'Exportação posterior não deve invalidar o binário já guardado.',
  )
  const recent = await admin.send(upload + 'Rotina', Buffer.from('nova versao da copia'))
  assert.equal((await pending()).length, 0)
  const sealed = x.store.one<{ sealed: Uint8Array }>('SELECT sealed FROM content WHERE id=?', old.id)!
  assert.ok(!Buffer.from(sealed.sealed).includes(bytes))
  assert.deepEqual(Buffer.from(await (await admin.raw('/files/' + old.id)).arrayBuffer()), bytes)
  await admin.send('/files/' + recent.id, {}, 'DELETE')
  await admin.send('/files/' + recent.id, undefined, 'GET', 404)
  assert.equal((await pending()).length, 0)
  x.store.run('UPDATE files SET expiresAt=0 WHERE id=?', old.id)
  assert.equal((await pending()).length, 1)
  assert.ok(!x.store.one('SELECT * FROM content WHERE id=?', old.id))
  await admin.send(
    url + '/files?name=rede.rsc&kind=export&stage=Rotina&reviewed=1',
    Buffer.from('add password="exemplo"'),
    'POST',
    400,
  )
  await admin.send(
    url + '/files?name=rede.rsc&kind=export&stage=Rotina&reviewed=1',
    Buffer.from(sampleExport),
  )
  assert.equal((await pending()).length, 1, 'Exportação não substitui a cópia binária')
  await admin.send(upload + 'Rotina', bytes)
  const snapshot = (await admin.data()).assets.find((x) => x.id === a.id)!
  await admin.send(url, { ...device, updatedAt: snapshot.updatedAt, os: '7.18.3' }, 'PUT')
  assert.equal((await pending()).length, 1)
  await admin.send(url, { ...device, updatedAt: snapshot.updatedAt }, 'PUT', 409)
  const manual = await admin.send('/tasks', {
    title: 'Revisar política',
    assetId: a.id,
    assigneeId: 1,
    due: dateKey(),
  })
  await admin.send('/tasks/' + manual.id, { done: true }, 'PATCH')
  assert.equal((await pending()).length, 1)
})

test('portal isolado com ativação, segundo fator, expiração, escopo e revogação imediata', async (t) => {
  const x = await instance(false)
  t.after(x.close)
  const admin = new Client(x.base)
  assert.deepEqual(await admin.send('/init'), { me: null, first: false })
  await admin.send('/demo', { id: 1 }, 'POST', 401)
  await admin.send('/workspace', undefined, 'GET', 401)
  await admin.send('/login', { username: 'admin', password: 'admin' })
  await admin.send('/demo', { id: 2 }, 'POST', 404)
  const { secret, qr, challenge } = await admin.send('/account/authenticator', {})
  assert.ok(secret && qr.startsWith('data:image/png;'))
  const input = {
    email: 'admin@example.invalid',
    password: 'Senha longa - teste local',
    name: 'Técnico QA',
  }
  const update = {
    currentPassword: 'admin',
    name: input.name,
    email: input.email,
    newPassword: input.password,
    challenge,
  }
  await admin.send('/account/security', { ...update, otp: '' }, 'POST', 400)
  const step = otp(input.email, secret)
  const valid = step.generate()
  await admin.send('/account/security', { ...update, otp: valid })
  await admin.send('/logout', {})
  await admin.send('/login', { ...input, otp: valid }, 'POST', 401)
  await admin.send('/login', { ...input, otp: step.generate({ timestamp: Date.now() + 30000 }) })
  assert.equal((await admin.data()).companies.length, 0)
  const co = await admin.send('/companies', { name: 'Cliente teste', unit: { name: 'Unidade 01' } })
  const u = { name: 'Outro usuário', email: 'tecnico@example.invalid', role: 'tech', companies: [co.id] }
  const { id, code } = await admin.send('/users', u)
  const tech = new Client(x.base)
  const totp = (await tech.send('/invite', { code })).secret
  await tech.send('/activate', {
    ...u,
    code,
    password: input.password,
    otp: otp(u.email, totp).generate(),
  })
  assert.equal((await tech.data()).companies[0].id, co.id)
  await tech.send('/users/' + id, { active: false }, 'PATCH', 403)
  await admin.send('/users/' + id, { active: false }, 'PATCH')
  await tech.send('/workspace', undefined, 'GET', 401)
  assert.ok((await admin.data()).logs.some((l) => l.action.startsWith('Revogou')))
  const clientUser = {
    name: 'Cliente QA',
    email: 'cliente@example.invalid',
    role: 'client',
    unitId: co.unitId,
  }
  const invite = await admin.send('/users', clientUser)
  const customer = new Client(x.base)
  await customer.send('/activate', { ...clientUser, code: invite.code, password: input.password })
  assert.equal((await customer.data()).me.role, 'client')
  x.store.run('UPDATE sessions SET seenAt=0 WHERE userId=?', invite.id)
  await customer.send('/workspace', undefined, 'GET', 401)
  await admin.send('/kits', {}, 'POST', 403)
})
test('redefinição preserva empresas e perda de acesso transfere apenas os atendimentos afetados', async (t) => {
  const x = await instance()
  t.after(x.close)
  const admin = x.client(1)
  const profile = {
    name: 'Técnica de plantão',
    email: 'plantao@example.invalid',
    role: 'tech',
    companies: [1, 2],
  }
  const u = await admin.send('/users', profile)
  const path = '/users/' + u.id
  const reset = await admin.send(path, { reset: true }, 'PATCH')
  const staff = new Client(x.base)
  await staff.send('/invite', { code: u.code }, 'POST', 401)
  const info = await staff.send('/invite', { code: reset.code })
  await staff.send('/activate', {
    ...profile,
    code: reset.code,
    password: 'Senha de teste aleatória',
    otp: otp(profile.email, info.secret).generate(),
  })
  const ws = await staff.data()
  assert.deepEqual(ws.me.companies, [1, 2])
  const work = async (companyId: number) => {
    const unitId = ws.units.find(
      (u) => u.companyId === companyId && ws.assets.some((a) => a.unitId === u.id),
    )!.id
    const assetId = ws.assets.find((a) => a.unitId === unitId)!.id
    const ticket = await staff.send('/tickets', {
      unitId,
      title: 'Atendimento de teste',
      description: 'Teste da fila',
      assigneeId: u.id,
    })
    const task = await staff.send('/tasks', {
      assetId,
      ticketId: ticket.id,
      title: 'Verificar novamente',
      due: dateKey(),
      assigneeId: u.id,
    })
    return { ticket: ticket.id, task: task.id }
  }
  const first = await work(1),
    second = await work(2),
    closed = await work(1)
  await staff.send('/tickets/' + closed.ticket, { status: 'Resolvido', reply: 'Concluído' }, 'PATCH')
  await staff.send('/tasks/' + closed.task, { done: true }, 'PATCH')
  const verify = async (item: typeof first, expected: number) => {
    const w = await admin.data()
    assert.equal(w.tickets.find((t) => t.id === item.ticket)?.assigneeId, expected)
    assert.equal(w.tasks.find((t) => t.id === item.task)?.assigneeId, expected)
  }
  await admin.send(path, { companies: [2] }, 'PATCH')
  await staff.send('/workspace', undefined, 'GET', 401)
  await verify(first, 1)
  await verify(second, u.id)
  await verify(closed, u.id)
  await admin.send(path, { active: false }, 'PATCH')
  await verify(second, 1)
  await admin.send(path, { active: true }, 'PATCH')
  assert.deepEqual((await admin.data()).people.find((p) => p.id === u.id)?.companies, [2])
})
test('HTTP recusa chamadas alheias ao portal e separa conteúdo ativo de downloads', async (t) => {
  const x = await instance(false)
  t.after(x.close)
  const a = new Client(x.base)
  assert.equal((await fetch(x.base + '/api/init')).status, 403)
  assert.equal(
    (
      await a.raw('/login', { username: 'admin', password: 'admin' }, 'POST', {
        Origin: 'https://outro.invalid',
      })
    ).status,
    403,
  )
  const response = await a.raw('/login', { username: 'admin', password: 'admin' })
  assert.match(response.headers.get('set-cookie') || '', /HttpOnly/i)
  assert.match(response.headers.get('set-cookie') || '', /SameSite=Strict/i)
  assert.match(response.headers.get('content-security-policy') || '', /script-src 'self'/)
  assert.equal((await a.raw('/workspace', undefined, 'GET', { 'X-Nexo-Actor': '92' })).status, 401)
  const seenAt = Date.now() - 55000
  x.store.run('UPDATE sessions SET seenAt=?', seenAt)
  assert.equal((await a.send('/identity')).id, 1)
  assert.equal(x.store.one<{ seenAt: number }>('SELECT seenAt FROM sessions')?.seenAt, seenAt)
  assert.equal((await fetch(x.base + '/.data/private/vault.key')).status, 404)
  assert.equal((await fetch(x.base + '/server/store.ts')).status, 404)
  const site = await a.send('/companies', { name: 'Exemplo limitado', unit: { name: 'Matriz' } })
  await a.send('/assets', { name: 'Roteador', unitId: site.unitId, kind: 'Roteador', os: '7.18' })
  const invalid = await a.raw(
    '/assets/1/files?name=arquivo.rsc&kind=export&stage=Antes&reviewed=1',
    Buffer.alloc(1024 * 1024 + 10),
  )
  assert.equal(invalid.status, 413)
})
