import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { randomBytes } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { instance, temporary, Client } from './fixture.ts'
import { setup, today } from './business.ts'
import { digest, token } from '../server/security.ts'
import { Store } from '../server/store.ts'
import { createArchive, restoreArchive } from '../scripts/archive.ts'
import { resolveAccess } from '../server/access/policy.ts'
import { userById } from '../server/auth.ts'
import { runDue } from '../server/contracts/routines.ts'

test('migração aditiva do esquema 2 preserva vínculos, endereços, sessão, chamados e equipamento existentes', async (t) => {
  const tmp = temporary()
  t.after(tmp.remove)
  const path = join(tmp.dir, 'private')
  mkdirSync(path)
  const key = randomBytes(32),
    session = token()
  writeFileSync(join(path, 'vault.key'), key)
  const legacy = new DatabaseSync(join(path, 'nexo.sqlite'))
  try {
    legacy.exec(readFileSync(new URL('../server/schema.sql', import.meta.url), 'utf8'))
    legacy.prepare("INSERT INTO meta VALUES('mode','private'),('keyId',?)").run(digest(key))
    legacy.exec(`PRAGMA user_version=2;
    INSERT INTO companies VALUES(18,'Cliente anterior','suporte@example.invalid','1100','',90,777);
    INSERT INTO units VALUES(7,18,'Local anterior','Avenida de teste, 70');
    INSERT INTO users(id,username,name,role,email,createdAt) VALUES(1,'admin','Administrador','admin','',888),(2,'tecnico','Técnico','tech','tecnico@example.invalid',888);
    INSERT INTO grants VALUES(2,18);
    INSERT INTO assets VALUES(41,7,'Equipamento anterior','Switch','Modelo','','','Sala 1','ID-41','',NULL,0,0,888,888);
    INSERT INTO tickets VALUES(17,7,NULL,'Solicitante',2,'Chamado anterior','Histórico de suporte','','','Média','Aberto',888,888,NULL);
    INSERT INTO ticketAssets VALUES(17,41);
  `)
    legacy.prepare('INSERT INTO sessions VALUES(?,?,?,?)').run(digest(session), 2, Date.now(), Date.now())
  } finally {
    legacy.close()
  }
  const server = await instance(false, undefined, undefined, tmp.dir)
  try {
    assert.equal(server.store.one<{ user_version: number }>('PRAGMA user_version')?.user_version, 4)
    assert.deepEqual(server.store.all('PRAGMA foreign_key_check'), [])
    const existing = new Client(server.base)
    existing.cookie = 'nexo_session=' + session
    const w = await existing.data()
    assert.equal(w.me.id, 2)
    assert.deepEqual(w.me.companies, [18])
    assert.equal(w.companies[0].retention, 90)
    assert.equal(w.companies[0].details?.status, 'Ativo')
    assert.equal(w.units[0].details?.location.street, 'Avenida de teste, 70')
    assert.equal(w.assets[0].id, 41)
    assert.deepEqual(w.tickets[0].assets, [41])
    assert.deepEqual(await existing.send('/contracts'), [])
    await existing.send('/financial/receivables', undefined, 'GET', 403)
    assert.deepEqual(readFileSync(join(path, 'vault.key')), key)
    assert.equal(server.store.one<{ n: number }>('SELECT count(*) n FROM users')?.n, 2)
  } finally {
    await server.close()
  }
})
test('restauração comercial conserva PDF e comprovante, perfis, eventos, valores e recorrência sem duplicação', async (t) => {
  const x = await setup(t)
  const id = await x.imported(),
    r = await x.read(id)
  const invoice = r.invoices![0]
  const payment = await x.admin.send('/financial/receivables/' + invoice.id + '/receipts', {
    day: today,
    method: 'PIX',
    cents: 15700,
  })
  const proof = await x.admin.send('/financial/receipts/' + payment.id + '/proof?name=prova.pdf', x.bytes)
  await x.admin.send(
    '/access/users/2',
    {
      profiles: [5],
      allow: [],
      deny: ['contracts.visits.register'],
      companies: [x.companyId],
      units: [x.unitId],
      revision: 0,
    },
    'PUT',
  )
  const path = join(x.dir, 'comercial.nexo'),
    dest = join(x.dir, 'reaberta'),
    pass = token()
  const count = (db: Store, name: string) => db.one<{ n: number }>('SELECT count(*) n FROM ' + name)!.n
  await createArchive(x.store.options.directory, path, pass)
  await restoreArchive(path, dest, pass)
  const restored = new Store({ directory: join(dest, 'private'), rentalsEnabled: false })
  try {
    for (const table of [
      'companies',
      'units',
      'users',
      'tickets',
      'assets',
      'contracts',
      'terms_versions',
      'periods',
      'effects',
      'receivables',
      'receipts',
      'movements',
      'business_audit',
      'business_files',
      'access_profiles',
      'access_assignments',
    ])
      assert.equal(count(restored, table), count(x.store, table), table)
    assert.equal(count(restored, 'sessions'), 0)
    const policy = resolveAccess(restored, userById(restored, 2)!)
    assert.deepEqual(policy.unitIds, [x.unitId])
    assert.equal(policy.permissions.includes('contracts.visits.register'), false)
    for (const docId of [proof.id, r.formal!.documentId!]) {
      const stored = restored.one<{ content: Uint8Array }>(
        'SELECT content FROM business_files WHERE id=?',
        docId,
      )!
      assert.deepEqual(restored.decrypt('business:' + docId, stored.content), x.bytes)
    }
    runDue(restored, today, true)
    assert.equal(count(restored, 'receivables'), 1)
    assert.equal(restored.one<{ cents: number }>('SELECT cents FROM receipts')?.cents, 15700)
    assert.deepEqual(restored.all('PRAGMA foreign_key_check'), [])
  } finally {
    restored.close()
  }
})
test('migração do esquema 3 concede o novo módulo aos perfis originais sem promover cópias ou substituir restrições', (t) => {
  const tmp = temporary()
  t.after(tmp.remove)
  const directory = join(tmp.dir, 'private')
  mkdirSync(directory)
  const key = randomBytes(32)
  writeFileSync(join(directory, 'vault.key'), key)
  const db = new DatabaseSync(join(directory, 'nexo.sqlite'))
  let custom = ''
  try {
    for (const file of [
      'schema',
      'access/schema',
      'clients/schema',
      'contracts/schema',
      'financial/schema',
      'access/defaults',
    ]) {
      db.exec(readFileSync(new URL('../server/' + file + '.sql', import.meta.url), 'utf8'))
    }
    db.prepare("INSERT INTO meta VALUES('mode','private'),('keyId',?)").run(digest(key))
    custom = String(
      db.prepare("SELECT permissions FROM access_profiles WHERE code='admin'").get()!.permissions,
    )
    db.prepare(
      "INSERT INTO access_profiles(code,name,permissions,revision) VALUES(NULL,'Cópia administrativa',?,1)",
    ).run(custom)
    db.prepare("UPDATE access_profiles SET revision=2,permissions=? WHERE code='tech'").run(
      JSON.stringify(['operations.technical', 'clients.access']),
    )
    db.exec('PRAGMA user_version=3')
  } finally {
    db.close()
  }
  const options = { directory, rentalsEnabled: true }
  for (let pass = 0; pass < 2; pass++) {
    const store = new Store(options)
    try {
      const read = (name: string) =>
        store.one<{ permissions: string; revision: number }>(
          'SELECT permissions,revision FROM access_profiles WHERE name=?',
          name,
        )!
      assert.equal(store.one<{ user_version: number }>('PRAGMA user_version')!.user_version, 4)
      assert.ok(JSON.parse(read('Administrador').permissions).includes('infra.access'))
      assert.equal(read('Administrador').revision, 2)
      assert.equal(read('Cópia administrativa').permissions, custom)
      assert.equal(read('Cópia administrativa').revision, 1)
      assert.deepEqual(JSON.parse(read('Técnico').permissions), [
        'operations.technical',
        'clients.access',
      ])
      assert.equal(read('Técnico').revision, 2)
      assert.ok(!read('Cliente').permissions.includes('support.share'))
      assert.deepEqual(store.all('PRAGMA foreign_key_check'), [])
    } finally {
      store.close()
    }
  }
})
