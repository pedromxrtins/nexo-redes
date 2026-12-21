import { protectedRoutes } from '../server/access/routes.ts'
import { createServer } from 'node:http'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '../server/store.ts'
import { makeApp } from '../server/app.ts'
import { seed } from './seed.ts'
import type { Page } from '@playwright/test'
import { token, digest } from '../server/security.ts'
import { bootstrap } from '../server/auth.ts'
import type { Workspace } from '../shared/model.ts'

export function temporary() {
  const dir = mkdtempSync(join(tmpdir(), 'nexo-test-'))
  return {
    dir,
    remove() {
      if (dirname(dir) === tmpdir()) rmSync(dir, { recursive: true, force: true })
    },
  }
}
export async function instance(populated = true, model?: string, origin?: string, restored?: string) {
  const temporaryDir = temporary()
  const store = new Store({
    directory: join(restored || temporaryDir.dir, 'private'),
    rentalsEnabled: populated,
    model,
    origin,
  })
  if (populated) seed(store)
  const code = await bootstrap(store)
  const app = makeApp(store)
  const output = process.env.NEXO_TEST_ROUTES
  // A autenticação também pode negar o acesso antes de o Express resolver req.route.
  const challenges = output
    ? new Map([...protectedRoutes.keys()].map((k) => [k.replace(/:[a-z]+/gi, '1'), k]))
    : undefined
  const server = createServer((req, res) => {
    const requested = req.method + ' ' + req.url?.split('?')[0]
    if (output)
      res.on('finish', () => {
        const path = (req as import('express').Request).route?.path
        const endpoint =
          typeof path === 'string' && path.startsWith('/api/')
            ? req.method + ' ' + path
            : challenges?.get(requested)
        if (endpoint)
          appendFileSync(
            join(output, process.pid + '.jsonl'),
            JSON.stringify([endpoint, res.statusCode]) + '\n',
          )
      })
    app(req, res)
  })
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const address = server.address()
  if (typeof address !== 'object' || !address) throw new Error('Falha na porta de teste')
  const base = 'http://127.0.0.1:' + address.port
  const close = async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((e) => (e ? reject(e) : resolve()))
      server.closeAllConnections()
    })
    store.close()
    temporaryDir.remove()
  }
  // As identidades artificiais pertencem exclusivamente ao banco efêmero desta suíte.
  function sessionFor(id: number) {
    if (!populated) throw new Error('Esta base exige login real.')
    const value = token()
    store.run('INSERT INTO sessions VALUES(?,?,?,?)', digest(value), id, Date.now(), Date.now())
    return value
  }
  function client(id: number) {
    const c = new Client(base)
    c.cookie = 'nexo_session=' + sessionFor(id)
    return c
  }
  async function asUser(page: Page, id = 1, path = '') {
    await page
      .context()
      .addCookies([
        { name: 'nexo_session', value: sessionFor(id), url: base, httpOnly: true, sameSite: 'Strict' },
      ])
    await page.goto(base + '/' + path)
    await page.locator('.account').waitFor()
  }
  return { base, store, code, close, dir: temporaryDir.dir, client, asUser }
}
export class Client {
  base: string
  cookie = ''
  constructor(base: string) {
    this.base = base
  }
  async raw(path: string, body?: unknown, method?: string, headers: Record<string, string> = {}) {
    const raw = Buffer.isBuffer(body)
    const r = await fetch(this.base + '/api' + path, {
      method: method ?? (body === undefined ? 'GET' : 'POST'),
      headers: {
        'X-Nexo': 'portal',
        Cookie: this.cookie,
        ...(body !== undefined
          ? { 'Content-Type': raw ? 'application/octet-stream' : 'application/json' }
          : {}),
        ...headers,
      },
      body: raw ? (body as Buffer<ArrayBuffer>) : body === undefined ? undefined : JSON.stringify(body),
    })
    const cookie = r.headers.get('set-cookie')
    if (cookie) this.cookie = cookie.split(';')[0]
    return r
  }
  async send(path: string, body?: unknown, method?: string, status?: number | number[]) {
    const r = await this.raw(path, body, method)
    const d = (await r.json()) as any
    const accepted = status == null ? [200, 201] : Array.isArray(status) ? status : [status]
    assert.ok(accepted.includes(r.status), path + ' · ' + r.status + ' ' + (d.error || ''))
    return d
  }
  async data(): Promise<Workspace> {
    return this.send('/workspace')
  }
}
