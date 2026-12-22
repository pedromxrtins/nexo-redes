import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  mkdtempSync,
  writeFileSync,
  readFileSync,
  renameSync,
  mkdirSync,
  readdirSync,
  rmSync,
} from 'node:fs'
import { resolve, join } from 'node:path'
import { tmpdir } from 'node:os'
import { zipSync, unzipSync, type Zippable } from 'fflate'
import type { Installer } from '../shared/infra.ts'

const root = resolve('agent'),
  out = resolve('output/agents')
const read = (name: string) => readFileSync(join(root, name), 'utf8').replaceAll('\r\n', '\n')
const version = read('protocol.go').match(/^var version = "(\d+\.\d+\.\d+)"$/m)?.[1]
if (!version) throw new Error('Versão do agente ausente.')
const sha = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const sum = (file: string, v: Uint8Array) => sha(v) + '  ' + file + '\n'
const temp = mkdtempSync(join(tmpdir(), 'nexo-agent-build-'))
const index: Installer[] = []
const platforms = ['windows-amd64', 'windows-arm64', 'linux-amd64', 'linux-arm64'] as const
mkdirSync(out, { recursive: true })
try {
  for (const platform of platforms) {
    const [os, cpu] = platform.split('-')
    const win = os === 'windows',
      name = 'nexo-agent-' + version + '-' + platform + '.zip'
    const bin = win ? 'nexo-agent.exe' : 'nexo-agent'
    const env = { ...process.env, CGO_ENABLED: '0', GOOS: os, GOARCH: cpu }
    const go = (...args: string[]) =>
      execFileSync('go', args, {
        windowsHide: true,
        env,
        cwd: root,
        encoding: 'utf8',
        maxBuffer: 16 << 20,
      })
    const target = join(temp, bin)
    go('build', '-buildvcs=false', '-trimpath', '-mod=readonly', '-ldflags', '-w -s', '-o', target, '.')
    const contents: Record<string, Uint8Array> = { [bin]: readFileSync(target) }
    const template = '{{if .Module}}{{.Module.Path}}|{{.Module.Version}}|{{.Module.Dir}}{{end}}'
    const dependencies = new Set(
      go('list', '-mod=readonly', '-deps', '-f', template, '.')
        .split(/\r?\n/)
        .filter((s) => s && !s.startsWith('nexo.local/')),
    )
    const notices = [
      go('version').trim() + '\n' + readFileSync(join(go('env', 'GOROOT').trim(), 'LICENSE'), 'utf8'),
    ]
    for (const row of [...dependencies].sort()) {
      const [module, rev, dir] = row.split('|')
      const license = readdirSync(dir).find((n) => /^license(\.(md|txt))?$/i.test(n))
      if (!license) throw new Error('Licença ausente em ' + module)
      notices.push(module + ' ' + rev + '\n' + readFileSync(join(dir, license), 'utf8'))
    }
    contents['LICENCAS.txt'] = Buffer.from(notices.join('\n\n').replaceAll('\r\n', '\n'))
    contents['AGENTE.md'] = Buffer.from(read('../docs/AGENTE.md'))
    for (const f of win
      ? ['instalar.ps1', 'desinstalar.ps1']
      : ['instalar.sh', 'desinstalar.sh', 'nexo-agent.service']) {
      contents[f] = Buffer.from(read('install/' + f))
    }
    if (!win) contents['Dockerfile'] = Buffer.from(read('Dockerfile'))
    for (const f of ['rede', 'endpoint', 'bancada']) {
      const example = read('examples/' + f + '.json')
      JSON.parse(example)
      contents[f + '.exemplo.json'] = Buffer.from(example)
    }
    contents.SHA256SUMS = Buffer.from(
      Object.keys(contents)
        .sort()
        .map((file) => sum(file, contents[file]))
        .join(''),
    )
    const files: Zippable = {}
    for (const [file, data] of Object.entries(contents)) {
      const mode = file === bin || file.endsWith('.sh') ? 0o100755 : 0o100644
      files[file] = [data, { attrs: (mode << 16) >>> 0, os: 3, mtime: new Date(2026, 11, 22, 0, 0) }]
    }
    const zip = zipSync(files, { level: 6 })
    const extracted = unzipSync(zip)
    for (const [file, data] of Object.entries(contents))
      if (sha(extracted[file]) !== sha(data)) throw new Error('Pacote inconsistente em ' + file)
    const full = join(out, name)
    writeFileSync(full + '.partial', zip)
    renameSync(full + '.partial', full)
    index.push({ platform, version, name, bytes: zip.length, sha256: sha(zip) })
    console.log(name, zip.length, 'bytes', dependencies.size, 'dependências verificadas')
  }
  const path = join(out, 'index.json')
  writeFileSync(path + '.partial', JSON.stringify(index, null, 2) + '\n')
  renameSync(path + '.partial', path)
  writeFileSync(join(out, 'SHA256SUMS'), index.map((r) => r.sha256 + '  ' + r.name + '\n').join(''))
} finally {
  // Diretório de compilação criado exclusivamente nesta execução.
  if (temp.startsWith(join(tmpdir(), 'nexo-agent-build-'))) rmSync(temp, { recursive: true, force: true })
}
