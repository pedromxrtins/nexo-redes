import {
  createHash,
  createPrivateKey,
  createPublicKey,
  generateKeyPairSync,
  sign,
  type KeyObject,
} from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, resolve, join, relative, isAbsolute } from 'node:path'
import { failed, promptPassword } from './prompt.ts'

export function publishAgent(
  key: KeyObject,
  version: string,
  platform: string,
  file: string,
  dir: string,
) {
  if (key.type !== 'private' || key.asymmetricKeyType !== 'ed25519')
    throw new Error('Use a chave privada Ed25519 do grupo de atualização.')
  if (
    !/^(0|[1-9]\d{0,5})(\.(0|[1-9]\d{0,5})){2}$/.test(version) ||
    !/^(linux|windows)\/(amd64|arm64)$/.test(platform)
  )
    throw new Error('Versão ou plataforma inválida.')
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.size < 1 || stat.size > 96 * 1024 * 1024)
    throw new Error('Arquivo fora dos limites.')
  const binary = readFileSync(file)
  const sha256 = createHash('sha256').update(binary).digest('hex')
  const signature = sign(
    null,
    Buffer.from(['Nexo-Agent/v1', version, platform, sha256].join('\n')),
    key,
  ).toString('base64url')
  const manifest = { version, platform, sha256, signature }
  mkdirSync(dirname(resolve(dir)), { recursive: true, mode: 0o700 })
  mkdirSync(dir, { mode: 0o700 })
  writeFileSync(join(dir, 'nexo-agent.bin'), binary, { flag: 'wx', mode: 0o600 })
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  })
  return manifest
}
async function cli() {
  const [command, path, version, platform, file, dest] = process.argv.slice(2)
  if (!path || !['nova-chave', 'publicar'].includes(command) || (command === 'publicar' && !dest))
    throw new Error(
      'Use nova-chave /fora/chave.pem ou publicar /fora/chave.pem VERSAO SISTEMA/ARQUITETURA BINARIO PASTA_NOVA.',
    )
  const full = resolve(path)
  const dir = relative(realpathSync('.'), realpathSync(dirname(full)))
  if ((!isAbsolute(dir) && !dir.startsWith('..')) || !full.endsWith('.pem'))
    throw new Error('Guarde a chave PEM em uma pasta privada fora do projeto.')
  if (process.env.NEXO_ARCHIVE_PASSWORD)
    throw new Error(
      'Abra um terminal sem senha de backup configurada e use uma senha própria para a chave de assinatura.',
    )
  const create = command === 'nova-chave'
  const passphrase = await promptPassword(create)
  if (passphrase.length < 14) throw new Error('A senha deve ter pelo menos 14 caracteres.')
  if (!create && !lstatSync(full).isFile()) throw new Error('Selecione o arquivo privado da chave.')
  const key = create
    ? generateKeyPairSync('ed25519').privateKey
    : createPrivateKey({ key: readFileSync(full), passphrase })
  if (create)
    writeFileSync(full, key.export({ type: 'pkcs8', format: 'pem', cipher: 'aes-256-cbc', passphrase }), {
      flag: 'wx',
      mode: 0o600,
    })
  else
    console.log(
      'Pacote assinado em',
      resolve(dest),
      publishAgent(key, version, platform, file, dest).sha256,
    )
  console.log('Chave pública para agent.json', createPublicKey(key).export({ format: 'jwk' }).x)
}
if (import.meta.main) cli().catch(failed)
