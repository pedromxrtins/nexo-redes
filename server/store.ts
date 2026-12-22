import { upgradeMonitoring } from './infra/migration.ts'
import { DatabaseSync, type SQLInputValue, type StatementSync } from 'node:sqlite'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import { digest, openSeal, seal } from './security.ts'

export class Failure extends Error {
  status: number
  constructor(message: string, status = 400) {
    super(message)
    this.status = status
  }
}
export function requireValue<T>(
  v: T | false | undefined | null,
  message = 'Registro não encontrado.',
  status = 404,
): T {
  if (!v) throw new Failure(message, status)
  return v
}
export const denied = () => {
  throw new Failure('Você não tem permissão para esta ação.', 403)
}
export type Options = {
  directory: string
  installers?: string
  releases?: string
  rentalsEnabled: boolean
  model?: string
  localAI?: boolean
  origin?: string
}
export class Store {
  db: DatabaseSync
  key: Buffer
  options: Options
  constructor(options: Options) {
    this.options = options
    const dir = options.directory
    mkdirSync(dir, { recursive: true, mode: 0o700 })
    const dbPath = join(dir, 'nexo.sqlite')
    const keyFile = join(dir, 'vault.key')
    if (!existsSync(keyFile)) {
      if (existsSync(dbPath))
        throw new Error('Chave não encontrada. Recupere a chave correta antes de abrir a base.')
      writeFileSync(keyFile, randomBytes(32), { mode: 0o600, flag: 'wx' })
    }
    this.key = readFileSync(keyFile)
    if (this.key.length !== 32) throw new Error('Chave local inválida.')
    this.db = new DatabaseSync(dbPath, { enableDoubleQuotedStringLiterals: false })
    const version = this.one<{ user_version: number }>('PRAGMA user_version')?.user_version
    if (version !== 0 && version !== 1 && version !== 2 && version !== 3 && version !== 4)
      throw new Error('Versão de banco incompatível.')
    if (
      version !== 0 &&
      (this.one<{ value: string }>("SELECT value FROM meta WHERE key='mode'")?.value !== 'private' ||
        this.one<{ value: string }>("SELECT value FROM meta WHERE key='keyId'")?.value !==
          digest(this.key))
    ) {
      this.close()
      throw new Error('A pasta deve conter uma base privada do Nexo com a chave correspondente.')
    }
    if (version === 1)
      this.tx(() => {
        this.db.exec(
          'ALTER TABLE users ADD COLUMN username TEXT COLLATE NOCASE; ALTER TABLE users ADD COLUMN initialPassword INTEGER NOT NULL DEFAULT 0 CHECK(initialPassword IN (0,1)); PRAGMA user_version=2;',
        )
      })
    this.db.exec(readFileSync(new URL('schema.sql', import.meta.url), 'utf8'))
    this.tx(() => {
      for (const domain of ['access', 'clients', 'contracts', 'financial', 'infra']) {
        this.db.exec(readFileSync(new URL('./' + domain + '/schema.sql', import.meta.url), 'utf8'))
      }
      if (version! < 3)
        this.db.exec(readFileSync(new URL('./access/defaults.sql', import.meta.url), 'utf8'))
      if (version !== 4) upgradeMonitoring(this.db)
      this.db.exec('PRAGMA user_version=4')
    })
    for (const [key, value] of [
      ['mode', 'private'],
      ['keyId', digest(this.key)],
    ]) {
      this.run('INSERT OR IGNORE INTO meta VALUES(?,?)', key, value)
      if (this.one<{ value: string }>('SELECT value FROM meta WHERE key=?', key)?.value !== value) {
        this.db.close()
        throw new Error('Ambiente ou chave incompatível com a base selecionada.')
      }
    }
  }
  // Reutilização por conexão das consultas parametrizadas repetidas a cada sensor.
  private readonly monitoringStatements = new Map<string, StatementSync>()
  private statement(sql: string) {
    if (!/\bnd_/.test(sql)) return this.db.prepare(sql)
    const current = this.monitoringStatements.get(sql)
    if (current) return current
    const statement = this.db.prepare(sql)
    if (this.monitoringStatements.size >= 160)
      this.monitoringStatements.delete(this.monitoringStatements.keys().next().value!)
    this.monitoringStatements.set(sql, statement)
    return statement
  }
  one<T>(sql: string, ...args: SQLInputValue[]): T | undefined {
    return this.statement(sql).get(...args) as T | undefined
  }
  all<T>(sql: string, ...args: SQLInputValue[]): T[] {
    return this.statement(sql).all(...args) as T[]
  }
  run(sql: string, ...args: SQLInputValue[]) {
    return this.statement(sql).run(...args)
  }
  add(sql: string, ...args: SQLInputValue[]) {
    return Number(this.run(sql, ...args).lastInsertRowid)
  }
  tx<T>(fn: () => T): T {
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const v = fn()
      this.db.exec('COMMIT')
      return v
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  log(
    userId: number | null,
    action: string,
    companyId: number | null = null,
    assetId: number | null = null,
    ticketId: number | null = null,
    at = Date.now(),
  ) {
    this.run(
      'INSERT INTO logs(userId,companyId,assetId,ticketId,action,createdAt) VALUES(?,?,?,?,?,?)',
      userId,
      companyId,
      assetId,
      ticketId,
      action,
      at,
    )
  }
  encrypt(context: string, data: string | Buffer) {
    return seal(this.key, context, data)
  }
  decrypt(context: string, data: Uint8Array) {
    return openSeal(this.key, context, data)
  }
  close() {
    this.monitoringStatements.clear()
    this.db.close()
    this.key.fill(0)
  }
}
