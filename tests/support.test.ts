import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setup } from './business.ts'

import { attended } from './infra.ts'
test('assistência visual exige consentimento, sessão, perfil, unidade e encerramento dos dois lados', async (t) => {
  const x = await setup(t)
  const { admin, client, store, tech } = x
  const jpeg = Buffer.concat([
    Buffer.from([255, 216, 255, 224]),
    Buffer.alloc(120, 7),
    Buffer.from([255, 217]),
  ]).toString('base64')
  await client.send('/assistance', undefined, 'GET', 403)
  const { grant, path, n } = await attended(x)
  const create = () => admin.send(path, { recipient: 4, reason: 'Auxiliar no aplicativo' })
  const people = await admin.send(path)
  assert.equal(people.length, 1)
  store.run('UPDATE nd_nodes SET lastAt=? WHERE id=?', Date.now() - 190000, n.id)
  assert.deepEqual(await admin.send(path), [])
  await admin.send(path, { recipient: 4, reason: 'Sinal antigo' }, 'POST', 409)
  store.run('UPDATE nd_nodes SET lastAt=? WHERE id=?', Date.now(), n.id)
  await tech.send(path, undefined, 'GET', 403)
  await admin.send(path, { recipient: 5, reason: 'Outra conta' }, 'POST', 403)
  const s = await create()
  const user = '/assistance/' + s.id,
    view = '/infra' + user
  assert.equal((await client.send('/assistance'))[0].id, s.id)
  await client.send(user + '/frame', { jpeg }, 'POST', 403)
  assert.equal((await admin.send(view + '/view')).state, 'waiting')
  await x.session(1).send(view + '/view', undefined, 'GET', 403)
  await client.send(user + '/decision', { share: true })
  await client.send(user + '/decision', { share: true }, 'POST', 409)
  await x.session(4).send(user + '/frame', { jpeg }, 'POST', 403)
  await client.send(user + '/frame', { jpeg })
  const picture = await admin.send(view + '/view')
  assert.equal(picture.image, jpeg)
  assert.ok(!(await admin.send(view + '/view?after=' + picture.at)).image)
  await client.send(user + '/frame', { jpeg }, 'POST', 429)
  await client.send(user + '/decision', { share: false })
  await admin.send(view + '/view', undefined, 'GET', 404)
  const second = await create()
  await admin.send('/infra/assistance/' + second.id + '/stop', {})
  assert.deepEqual(await client.send('/assistance'), [])
  const third = await create()
  await client.send('/assistance/' + third.id + '/decision', { share: true })
  await admin.send('/access/users/4', { ...grant, revision: 1, allow: [] }, 'PUT')
  await admin.send('/infra/assistance/' + third.id + '/view', undefined, 'GET', 410)
  assert.ok(
    !JSON.stringify([
      store.all('SELECT * FROM nd_audit'),
      store.all('SELECT * FROM business_audit'),
    ]).includes(jpeg),
  )
})
