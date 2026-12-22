import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'
import { backup, DatabaseSync } from 'node:sqlite'
import {
  appendFileSync,
  constants,
  copyFileSync,
  createReadStream,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { open } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { derive, digest, openSeal } from '../server/security.ts'

const magic = Buffer.from('NEXO-DB1')
const headerSize = magic.length + 16 + 12
const wrappedSize = 32,
  tagSize = 16

function inspect(db: DatabaseSync, key: Buffer) {
  db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON')
  const keyId = db.prepare("SELECT value FROM meta WHERE key='keyId'").get()?.value
  if (key.length !== 32 || digest(key) !== keyId) throw new Error('A chave local não corresponde à base.')
  if (![1, 2, 3, 4].includes(Number(db.prepare('PRAGMA user_version').get()?.user_version)))
    throw new Error('Versão de banco incompatível.')
  if (
    db.prepare('PRAGMA integrity_check').get()?.integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    throw new Error('A base não passou na verificação de integridade.')
  const mode = db.prepare("SELECT value FROM meta WHERE key='mode'").get()?.value
  if (mode !== 'private') throw new Error('Ambiente de origem inválido.')
  const count = (table: string) => Number(db.prepare('SELECT COUNT(*) AS n FROM ' + table).get()!.n)
  let files = 0
  for (const f of db
    .prepare(
      'SELECT f.id,f.size,c.sealed FROM files f LEFT JOIN content c ON f.id=c.id WHERE f.deletedAt IS NULL',
    )
    .iterate()) {
    if (!f.sealed || openSeal(key, 'file:' + f.id, f.sealed as Uint8Array).length !== f.size)
      throw new Error('Conteúdo de arquivo ausente ou inválido.')
    files++
  }
  if (Number(db.prepare('PRAGMA user_version').get()?.user_version) >= 3) {
    for (const row of db.prepare('SELECT id,bytes,content FROM business_files').iterate()) {
      if (openSeal(key, 'business:' + row.id, row.content as Uint8Array).length !== row.bytes)
        throw new Error('Um documento comercial não pôde ser validado.')
      files++
    }
  }
  if (Number(db.prepare('PRAGMA user_version').get()?.user_version) >= 4) {
    for (const v of db.prepare('SELECT nodeId,version,content FROM nd_versions').iterate()) {
      openSeal(key, 'snapshot:' + v.nodeId + ':' + v.version, v.content as Uint8Array)
    }
    for (const s of db
      .prepare('SELECT nodeId,purpose,version,content FROM nd_secrets WHERE content IS NOT NULL')
      .iterate()) {
      openSeal(key, 'nd-secret:' + s.nodeId + ':' + s.purpose + ':' + s.version, s.content as Uint8Array)
    }
  }
  for (const [table, col, context] of [
    ['assets', 'vaultSeal', 'vault'],
    ['users', 'totpSeal', 'otp'],
  ]) {
    for (const r of db
      .prepare(`SELECT id,${col} AS sealed FROM ${table} WHERE ${col} IS NOT NULL`)
      .iterate()) {
      openSeal(key, context + ':' + r.id, r.sealed as Uint8Array)
    }
  }
  return {
    mode: mode as 'private',
    companies: count('companies'),
    assets: count('assets'),
    tickets: count('tickets'),
    files,
  }
}
function scratch(parent: string) {
  const dir = mkdtempSync(join(parent, '.nexo-temporario-'))
  return {
    dir,
    clean() {
      if (dirname(dir) === parent && basename(dir).startsWith('.nexo-temporario-'))
        rmSync(dir, { recursive: true, force: true })
    },
  }
}
function passCheck(password: string) {
  if (password.length < 14 || password.length > 512)
    throw new Error('Use uma senha de 14 a 512 caracteres para o arquivo.')
}
export async function createArchive(source: string, destination: string, password: string) {
  passCheck(password)
  const src = resolve(source),
    dest = resolve(destination)
  if (existsSync(dest)) throw new Error('O arquivo de saída já existe. Escolha outro nome.')
  if (!existsSync(join(src, 'nexo.sqlite')) || !existsSync(join(src, 'vault.key')))
    throw new Error('Base ou chave local ausente. Confira o ambiente selecionado.')
  const work = scratch(src)
  const key = readFileSync(join(src, 'vault.key'))
  try {
    const snapshot = join(work.dir, 'copia.sqlite')
    const db = new DatabaseSync(join(src, 'nexo.sqlite'), { readOnly: true })
    try {
      await backup(db, snapshot)
    } finally {
      db.close()
    }
    const copy = new DatabaseSync(snapshot)
    let result
    try {
      copy.exec(
        'PRAGMA journal_mode=DELETE;PRAGMA secure_delete=ON;DELETE FROM sessions;DELETE FROM invites;VACUUM;',
      )
      if (Number(copy.prepare('PRAGMA user_version').get()?.user_version) >= 4) {
        copy.exec('UPDATE nd_agents SET codeHash=NULL; DELETE FROM nd_nonce; DELETE FROM nd_permits;')
      }
      result = inspect(copy, key)
    } finally {
      copy.close()
    }
    const salt = randomBytes(16),
      iv = randomBytes(12),
      header = Buffer.concat([magic, salt, iv])
    const secret = await derive(password, salt)
    const cipher = createCipheriv('aes-256-gcm', secret, iv)
    secret.fill(0)
    cipher.setAAD(header)
    const archive = join(work.dir, 'protegido.nexo')
    writeFileSync(archive, Buffer.concat([header, cipher.update(key)]), { flag: 'wx', mode: 0o600 })
    await pipeline(createReadStream(snapshot), cipher, createWriteStream(archive, { flags: 'a' }))
    appendFileSync(archive, cipher.getAuthTag())
    mkdirSync(dirname(dest), { recursive: true, mode: 0o700 })
    copyFileSync(archive, dest, constants.COPYFILE_EXCL)
    return result
  } finally {
    key.fill(0)
    work.clean()
  }
}
export async function restoreArchive(source: string, destination: string, password: string) {
  passCheck(password)
  const file = resolve(source),
    dest = resolve(destination),
    parent = dirname(dest)
  if (existsSync(dest))
    throw new Error('Destino já existe. Use uma pasta nova para preservar a base atual.')
  if (!existsSync(file)) throw new Error('Cópia não encontrada.')
  mkdirSync(parent, { recursive: true, mode: 0o700 })
  const work = scratch(parent)
  const handle = await open(file, 'r')
  let key: Buffer | undefined
  try {
    const { size } = await handle.stat()
    if (size <= headerSize + wrappedSize + tagSize) throw new Error('Cópia incompleta.')
    const header = Buffer.alloc(headerSize),
      wrapped = Buffer.alloc(wrappedSize),
      tag = Buffer.alloc(tagSize)
    await handle.read(header, 0, headerSize, 0)
    if (!header.subarray(0, magic.length).equals(magic)) throw new Error('Formato de cópia desconhecido.')
    await handle.read(wrapped, 0, wrappedSize, headerSize)
    await handle.read(tag, 0, tagSize, size - tagSize)
    const secret = await derive(password, header.subarray(magic.length, magic.length + 16))
    const decipher = createDecipheriv('aes-256-gcm', secret, header.subarray(-12))
    secret.fill(0)
    decipher.setAAD(header)
    decipher.setAuthTag(tag)
    key = decipher.update(wrapped)
    const staging = join(work.dir, 'validar')
    mkdirSync(staging, { mode: 0o700 })
    const dbFile = join(staging, 'nexo.sqlite')
    try {
      await pipeline(
        handle.createReadStream({
          start: headerSize + wrappedSize,
          end: size - tagSize - 1,
          autoClose: false,
        }),
        decipher,
        createWriteStream(dbFile, { flags: 'wx', mode: 0o600 }),
      )
    } catch (e) {
      if ((e as Error).message.includes('authenticate'))
        throw new Error('Senha incorreta ou arquivo corrompido.')
      throw e
    }
    const db = new DatabaseSync(dbFile)
    let result
    try {
      result = inspect(db, key)
      db.exec('DELETE FROM sessions;DELETE FROM invites;')
      if (Number(db.prepare('PRAGMA user_version').get()?.user_version) >= 4) {
        const now = Date.now()
        db.exec('DELETE FROM nd_nonce; DELETE FROM nd_permits;')
        db.prepare(
          'UPDATE nd_agents SET codeHash=NULL,publicKey=NULL,revokedAt=? WHERE revokedAt IS NULL',
        ).run(now)
        db.prepare(
          "UPDATE nd_jobs SET state='Revisão necessária',finishedAt=?,delivery=NULL,result='Base restaurada' WHERE finishedAt IS NULL",
        ).run(now)
        db.prepare(
          "UPDATE nd_incidents SET closedAt=?,closeReason='Base restaurada, pareie novamente' WHERE closedAt IS NULL",
        ).run(now)
      }
      db.prepare(
        "INSERT INTO logs(action,createdAt) VALUES('Base restaurada em diretório isolado',?)",
      ).run(Date.now())
    } finally {
      db.close()
    }
    writeFileSync(join(staging, 'vault.key'), key, { mode: 0o600, flag: 'wx' })
    const target = join(work.dir, 'restaurado')
    mkdirSync(target, { mode: 0o700 })
    renameSync(staging, join(target, result.mode))
    if (existsSync(dest)) throw new Error('Destino já existe.')
    renameSync(target, dest)
    return result
  } finally {
    key?.fill(0)
    await handle.close()
    work.clean()
  }
}
