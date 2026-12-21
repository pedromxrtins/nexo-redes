import { bootstrap } from '../server/auth.ts'
import { test } from 'node:test'
import { request } from 'node:http'
import assert from 'node:assert/strict'
import { portalOrigin } from '../server/app.ts'
import { otp } from '../server/security.ts'
import { instance, Client } from './fixture.ts'

test('o acesso via proxy exige domínio HTTPS explícito no portal e cookie seguro', async (t) => {
  const host = 'portal.example.invalid',
    origin = 'https://' + host
  for (const value of [
    'http://' + host,
    origin + '/area',
    origin + '?key=teste',
    'https://*.invalid',
    'https://a:b@' + host,
    'example',
  ])
    assert.throws(() => portalOrigin(value))
  assert.equal(portalOrigin(origin + '/'), origin)
  assert.equal(portalOrigin(''), undefined)
  const local = await instance()
  t.after(local.close)
  assert.equal(
    (await new Client(local.base).raw('/init', undefined, 'GET', { 'X-Forwarded-Proto': 'https' }))
      .status,
    403,
  )
  const x = await instance(false, undefined, origin)
  t.after(x.close)
  assert.equal((await new Client(x.base).raw('/init')).status, 403)
  const via = (path: string, headers: Record<string, string> = {}, body?: unknown) =>
    new Promise<{ status: number; data: any; cookie?: string }>((resolve, reject) => {
      const req = request(
        x.base + '/api/' + path,
        {
          method: body ? 'POST' : 'GET',
          headers: {
            Host: host,
            Origin: origin,
            'X-Forwarded-Proto': 'https',
            'X-Nexo': 'portal',
            'Content-Type': 'application/json',
            ...headers,
          },
        },
        (res) => {
          let str = ''
          res.on('data', (data) => {
            str += data
          })
          res.on('end', () =>
            resolve({
              status: res.statusCode!,
              data: JSON.parse(str),
              cookie: res.headers['set-cookie']?.[0],
            }),
          )
        },
      )
      req.on('error', reject)
      req.end(body ? JSON.stringify(body) : undefined)
    })
  assert.equal((await via('init')).status, 200)
  for (const key of ['Host', 'Origin', 'X-Forwarded-Proto'])
    assert.equal((await via('init', { [key]: 'otro.invalid' })).status, 403)
  const { secret } = (await via('invite', {}, { code: x.code })).data
  const user = {
    name: 'Admin de teste',
    email: 'teste@example.invalid',
    password: 'Acesso de teste em HTTPS',
    otp: otp('QA', secret).generate(),
    code: x.code,
  }
  const activation = await via('activate', {}, user)
  assert.equal(activation.status, 200)
  assert.match(activation.cookie!, /^__Host-nexo_session=/)
  assert.match(activation.cookie!, /; Secure/)
  assert.match(activation.cookie!, /; HttpOnly/)
  assert.doesNotMatch(activation.cookie!, /Domain=/)
  const session = { Cookie: activation.cookie!.split(';')[0] }
  assert.equal((await via('workspace', session)).status, 200)
  assert.equal((await via('logout', session, {})).status, 200)
  assert.equal((await via('workspace', session)).status, 401)
})
test('somente a conta local nasce com a senha inicial e a troca encerra outras sessões', async (t) => {
  const x = await instance(false)
  t.after(x.close)
  const users = x.store.all<{ username: string; passwordHash: string }>(
    'SELECT username,passwordHash FROM users',
  )
  assert.deepEqual(
    users.map((u) => u.username),
    ['admin'],
  )
  assert.notEqual(users[0].passwordHash, 'admin')
  const guard = async () => {
    x.store.options.origin = 'https://portal.example.invalid'
    try {
      await assert.rejects(bootstrap(x.store), /Antes de usar HTTPS/)
    } finally {
      x.store.options.origin = undefined
    }
  }
  await guard()
  const main = new Client(x.base),
    other = new Client(x.base)
  const login = { username: 'admin', password: 'admin' }
  await main.send('/login', login)
  await other.send('/login', login)
  const change = { currentPassword: 'admin', newPassword: 'Uma senha pessoal diferente' }
  await main.send('/account/security', { ...change, currentPassword: 'senha errada' }, 'POST', 400)
  await main.send('/account/security', { ...change, newPassword: 'curta' }, 'POST', 400)
  await main.send('/account/security', { currentPassword: 'admin', name: 'Acesso inicial' }, 'POST', 400)
  const setup = await other.send('/account/authenticator', {})
  const code = otp('admin', setup.secret).generate()
  await main.send('/account/security', { ...change, challenge: setup.challenge, otp: code }, 'POST', 400)
  assert.equal((await other.data()).security.initialPassword, true)
  await main.send('/account/security', change)
  await other.send('/workspace', undefined, 'GET', 401)
  assert.equal((await main.data()).security.initialPassword, false)
  await guard()
  const own = await main.send('/account/authenticator', {})
  await main.send('/account/security', {
    currentPassword: change.newPassword,
    challenge: own.challenge,
    otp: otp('admin', own.secret).generate(),
  })
  assert.equal((await main.data()).security.twoFactor, true)
  x.store.options.origin = 'https://portal.example.invalid'
  assert.equal(await bootstrap(x.store), undefined)
})
