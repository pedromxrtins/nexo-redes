import type { TestContext } from 'node:test'
import { createServer } from 'node:http'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { spawn } from 'node:child_process'
export function exec(file: string, args: string[], input = '', expected = 0, cwd = process.cwd()) {
  return new Promise<string>((resolve, reject) => {
    const child = spawn(file, args, { windowsHide: true, cwd, timeout: 180000 })
    let output = ''
    child.stdout.on('data', (v) => (output += v))
    child.stderr.on('data', (v) => (output += v))
    child.on('error', reject)
    child.stdin.on('error', () => {})
    child.stdin.end(input + '\n')
    child.on('close', (code) =>
      code === expected
        ? resolve(output)
        : reject(new Error('Processo ' + args[0] + ' (' + code + '). ' + output)),
    )
  })
}

export async function localRelay(t: TestContext, base: string) {
  let offline = false
  const relay = createServer(async (req, res) => {
    if (req.url === '/health') {
      res.end('OK')
      return
    }
    if (offline) {
      res.writeHead(503)
      res.end()
      return
    }
    try {
      const headers = { ...req.headers }
      delete headers.host
      delete headers.connection
      delete headers['content-length']
      delete headers['transfer-encoding']
      const chunks: Buffer[] = []
      for await (const chunk of req) chunks.push(chunk)
      const r = await fetch(base + req.url, {
        method: req.method,
        headers: headers as HeadersInit,
        body: Buffer.concat(chunks),
      })
      const response = Buffer.from(await r.arrayBuffer())
      res.writeHead(r.status, {
        'Content-Type': r.headers.get('content-type') || 'application/json',
        'Content-Length': response.length,
      })
      res.end(response)
    } catch {
      res.writeHead(502)
      res.end()
    }
  })
  relay.listen(0, '127.0.0.1')
  await once(relay, 'listening')
  t.after(() => {
    relay.closeAllConnections()
    relay.close()
  })
  const a = relay.address()
  assert.ok(a && typeof a === 'object')
  const origin = 'http://127.0.0.1:' + a.port
  return {
    origin,
    disconnect: () => {
      offline = true
    },
    reconnect: () => {
      offline = false
    },
  }
}
