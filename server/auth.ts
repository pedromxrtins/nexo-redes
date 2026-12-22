import {
  resolveAccess,
  profiles,
  assignedRights,
  need,
  preserveAdministration,
  accessStamp,
} from './access/policy.ts'
import { guard } from './access/routes.ts'
import { transferOpenWork } from './access/ownership.ts'
import { ticketAccess } from './clients/service.ts'
import type { Express, Request, Response } from 'express'
import { z } from 'zod'
import QRCode from 'qrcode'
import { DAY, type Person, type Role, type Unit } from '../shared/model.ts'
import { Store, Failure, requireValue, denied } from './store.ts'
import { token, digest, checkPassword, passwordHash, otp, verifyOtp } from './security.ts'

const fullUser = 'id,name,email,username,role,unitId,active,passwordHash IS NOT NULL AS enrolled'
const email = z.email('Informe um e-mail válido.').max(180).toLowerCase()
const name = z.string().trim().min(2, 'Informe o nome completo.').max(100)
const positive = z.int().positive()
const inviteCode = z.string().trim().length(43, 'O código de ativação tem 43 caracteres.')
type Invite = { hash: string; userId: number | null; expiresAt: number; totpSeal: Uint8Array | null }
type Account = Person & {
  passwordHash: string | null
  totpSeal: Uint8Array | null
  lastOtp: number | null
}
export function userById(db: Store, id: number) {
  const u = db.one<Person>('SELECT ' + fullUser + ' FROM users WHERE id=?', id)
  if (u) u.companies = companiesFor(db, u)
  return u
}
export function companiesFor(db: Store, u: Pick<Person, 'id' | 'role' | 'unitId'>) {
  const sql =
    u.role === 'admin'
      ? 'SELECT id FROM companies'
      : u.role === 'client'
        ? 'SELECT companyId AS id FROM units WHERE id=?'
        : 'SELECT companyId AS id FROM grants WHERE userId=?'
  return db
    .all<{ id: number }>(sql, ...(u.role === 'admin' ? [] : [u.role === 'client' ? u.unitId : u.id]))
    .map((r) => r.id)
}
export const actor = (res: Response): Person => res.locals.user
export function staff(res: Response) {
  const u = actor(res)
  if (u.role === 'client') denied()
  return u
}
export function admin(res: Response) {
  const u = actor(res)
  if (u.role !== 'admin') denied()
  return u
}
export function createInvite(db: Store, id: number | null, role: Role) {
  const code = token(),
    hash = digest(code)
  db.run('DELETE FROM invites WHERE userId IS ? OR expiresAt<=?', id, Date.now())
  db.run(
    'INSERT INTO invites VALUES (?,?,?,?)',
    hash,
    id,
    Date.now() + (id === null ? 30 * 60000 : DAY),
    role === 'client' ? null : db.encrypt('invite:' + hash, otp('Nexo').secret.base32),
  )
  return code
}
export async function bootstrap(db: Store) {
  if (db.one('SELECT 1 FROM users LIMIT 1')) {
    if (
      db.options.origin &&
      db.one(
        "SELECT 1 FROM users WHERE active=1 AND role='admin' AND (initialPassword=1 OR (passwordHash IS NOT NULL AND totpSeal IS NULL))",
      )
    ) {
      throw new Error(
        'Antes de usar HTTPS, inicie o Nexo localmente, troque a senha inicial e ative o autenticador em Minha conta.',
      )
    }
    return
  }
  // Em uma implantação remota nova, somente um código de uso único pode cadastrar a primeira conta.
  if (db.options.origin) return createInvite(db, null, 'admin')
  const encoded = await passwordHash('admin')
  db.tx(() => {
    if (db.one('SELECT 1 FROM users LIMIT 1')) return
    db.run('DELETE FROM invites WHERE userId IS NULL')
    db.run(
      "INSERT INTO users(name,email,username,role,initialPassword,passwordHash,createdAt) VALUES('Admin','','admin','admin',1,?,?)",
      encoded,
      Date.now(),
    )
  })
}
function inviteInfo(db: Store, code: string) {
  const inv = requireValue(
    db.one<Invite>('SELECT * FROM invites WHERE hash=? AND expiresAt>?', digest(code), Date.now()),
    'Código inválido, expirado ou já usado.',
    401,
  )
  const user = inv.userId ? userById(db, inv.userId) : null
  if ((inv.userId && !user?.active) || (!inv.userId && db.one('SELECT 1 FROM users LIMIT 1'))) denied()
  const secret = inv.totpSeal ? db.decrypt('invite:' + inv.hash, inv.totpSeal).toString() : ''
  return { inv, user, secret }
}
function scopeFor(db: Store) {
  const cookieName = db.options.origin ? '__Host-nexo_session' : 'nexo_session'
  const cookieOpts = {
    httpOnly: true,
    sameSite: 'strict' as const,
    secure: !!db.options.origin,
    path: '/',
  }
  const session = (req: Request) =>
    digest(
      req.headers.cookie
        ?.split(/;\s*/)
        .find((s) => s.startsWith(cookieName + '='))
        ?.slice(cookieName.length + 1) || '',
    )
  function set(req: Request, res: Response, id: number) {
    const fresh = token(),
      now = Date.now()
    db.run(
      'DELETE FROM sessions WHERE hash=? OR seenAt<? OR createdAt<?',
      session(req),
      now - 30 * 60000,
      now - DAY / 2,
    )
    db.run('INSERT INTO sessions VALUES(?,?,?,?)', digest(fresh), id, now, now)
    res.cookie(cookieName, fresh, { ...cookieOpts, maxAge: DAY / 2 })
  }
  function get(req: Request, touch = true) {
    const hash = session(req),
      now = Date.now()
    const s = db.one<{ userId: number; seenAt: number }>(
      'SELECT userId,seenAt FROM sessions WHERE hash=? AND seenAt>? AND createdAt>?',
      hash,
      now - 30 * 60000,
      now - DAY / 2,
    )
    if (!s) return null
    const u = userById(db, s.userId)
    if (!u?.active) return null
    if (touch && now - s.seenAt > 15000) db.run('UPDATE sessions SET seenAt=? WHERE hash=?', now, hash)
    return u
  }
  return {
    get,
    session,
    set,
    clear(req: Request, res: Response) {
      db.run('DELETE FROM sessions WHERE hash=?', session(req))
      res.clearCookie(cookieName, cookieOpts)
    },
  }
}

export function installAuth(app: Express, db: Store) {
  const session = scopeFor(db)
  const attempts = new Map<string, number[]>()
  function limit(key: string, max = 7) {
    const now = Date.now(),
      recent = (attempts.get(key) || []).filter((t) => t > now - 5 * 60000)
    if (recent.length >= max) throw new Failure('Muitas tentativas. Aguarde cinco minutos.', 429)
    recent.push(now)
    attempts.set(key, recent)
  }
  app.get('/api/init', (req, res) => {
    const me = session.get(req)
    res.json({
      me: me && { ...me, companies: resolveAccess(db, me).companyIds },
      first: !db.one('SELECT 1 FROM users LIMIT 1'),
    })
  })
  app.get('/api/identity', (req, res) => {
    const user = session.get(req, false)
    if (!user) throw new Failure('Sessão encerrada. Entre novamente.', 401)
    res.json({
      id: user.id,
      accessVersion: accessStamp(
        resolveAccess(db, user),
        user.role !== 'client' || ticketAccess(db, user.id),
      ),
    })
  })
  app.post('/api/logout', (req, res) => {
    session.clear(req, res)
    res.json({ ok: true })
  })
  app.post('/api/invite', (req, res, next) => {
    limit('setup', 30)
    const { user, secret } = inviteInfo(db, inviteCode.parse(req.body.code))
    const info = { name: user?.name || '', email: user?.email || '', role: user?.role || 'admin', secret }
    if (!secret) {
      res.json({ ...info, qr: '' })
      return
    }
    QRCode.toDataURL(otp(user?.email || 'Administrador', secret).toString(), { margin: 2, width: 184 })
      .then((qr) => res.json({ ...info, qr }))
      .catch(next)
  })
  app.post('/api/activate', async (req, res) => {
    limit('activation', 16)
    const data = z
      .object({
        code: inviteCode,
        name,
        email,
        password: z.string().min(12, 'Use pelo menos 12 caracteres.').max(200),
        otp: z.string().max(6).default(''),
      })
      .parse(req.body)
    inviteInfo(db, data.code)
    const hash = await passwordHash(data.password)
    const id = db.tx(() => {
      const { inv, user, secret } = inviteInfo(db, data.code)
      const step = secret ? verifyOtp(secret, data.otp, null) : null
      if (secret && !step)
        throw new Failure('O código do autenticador não confere. Confira o horário do dispositivo.')
      const uid =
        user?.id ??
        db.add(
          "INSERT INTO users(name,email,role,createdAt) VALUES(?,?,'admin',?)",
          data.name,
          data.email,
          Date.now(),
        )
      db.run(
        'UPDATE users SET passwordHash=?,totpSeal=?,lastOtp=?,initialPassword=0,email=? WHERE id=?',
        hash,
        secret ? db.encrypt('otp:' + uid, secret) : null,
        step,
        user?.email || data.email,
        uid,
      )
      db.run('DELETE FROM invites WHERE hash=?', inv.hash)
      db.run('DELETE FROM sessions WHERE userId=?', uid)
      db.log(uid, 'Ativou a conta')
      return uid
    })
    session.set(req, res, id)
    res.json({ id })
  })
  app.post('/api/login', async (req, res) => {
    const input = z
      .object({
        username: z.string().trim().min(1, 'Informe seu usuário ou e-mail.').max(180).toLowerCase(),
        password: z.string().min(1, 'Informe a senha.').max(200),
        otp: z.string().max(6).default(''),
      })
      .parse({
        username: req.body.username ?? req.body.email,
        password: req.body.password,
        otp: req.body.otp,
      })
    limit('global', 40)
    const key = 'login:' + input.username
    limit(key)
    const record = db.one<Account>(
      "SELECT * FROM users WHERE active=1 AND (username=? OR (email<>'' AND email=?))",
      input.username,
      input.username,
    )
    const ok = await checkPassword(input.password, record?.passwordHash)
    const current = record && db.one<Account>('SELECT * FROM users WHERE id=? AND active=1', record.id)
    const fail = () => {
      throw new Failure('Usuário, senha ou código inválido. Cada código só pode ser usado uma vez.', 401)
    }
    if (!ok || !current || current.passwordHash !== record?.passwordHash) return fail()
    if (current.totpSeal) {
      if (!input.otp) {
        res.status(401).json({ error: 'Informe o código do seu autenticador.', requiresOtp: true })
        return
      }
      const slot = verifyOtp(
        db.decrypt('otp:' + current.id, current.totpSeal).toString(),
        input.otp,
        current.lastOtp,
      )
      if (slot === null) return fail()
      db.run('UPDATE users SET lastOtp=? WHERE id=?', slot, current.id)
    } else if (
      current.role !== 'client' &&
      !(current.username === 'admin' && current.role === 'admin' && !db.options.origin)
    )
      return fail()
    attempts.delete(key)
    session.set(req, res, current.id)
    db.log(current.id, 'Entrou no portal')
    res.json({ id: current.id })
  })
  app.use('/api', (req, res, next) => {
    const u = session.get(req)
    if (!u) throw new Failure('Sessão encerrada. Entre novamente.', 401)
    if (req.get('X-Nexo-Actor') && req.get('X-Nexo-Actor') !== String(u.id))
      throw new Failure('A conta em uso mudou. Recarregue a página.', 401)
    res.locals.user = u
    res.locals.current = () => session.get(req, false)
    res.locals.sessionHash = session.session(req)
    next()
  })
  app.post('/api/account/authenticator', async (req, res) => {
    const me = staff(res)
    limit('enroll:' + me.id, 12)
    if (db.one('SELECT 1 FROM users WHERE id=? AND totpSeal IS NOT NULL', me.id))
      throw new Failure('O autenticador já está ativo.')
    const generator = otp(me.email || me.username || me.name)
    const secret = generator.secret.base32
    const challenge = db
      .encrypt(
        'setup:' + session.session(req),
        JSON.stringify({ secret, until: Date.now() + 10 * 60000 }),
      )
      .toString('base64url')
    const qr = await QRCode.toDataURL(generator.toString(), { margin: 2, width: 184 })
    res.json({ secret, challenge, qr })
  })
  app.post('/api/account/security', async (req, res) => {
    const me = actor(res),
      key = 'security:' + me.id
    limit(key)
    const input = z
      .object({
        currentPassword: z.string().min(1, 'Digite a senha atual.').max(200),
        newPassword: z
          .string()
          .min(12, 'A nova senha precisa de pelo menos 12 caracteres.')
          .max(200)
          .optional(),
        name: name.optional(),
        email: email.optional(),
        otp: z.string().max(6).default(''),
        challenge: z.string().max(800).optional(),
      })
      .strict()
      .parse(req.body)
    const old = db.one<Account & { initialPassword: number }>(
      'SELECT * FROM users WHERE id=? AND active=1',
      me.id,
    )
    if (!old || !(await checkPassword(input.currentPassword, old.passwordHash)))
      throw new Failure('A senha atual não confere.')
    if (old.initialPassword && !input.newPassword)
      throw new Failure('Troque a senha inicial para salvar.')
    if (input.newPassword && input.newPassword === input.currentPassword)
      throw new Failure('Escolha uma senha diferente da atual.')
    if (
      !input.newPassword &&
      !input.challenge &&
      (!input.name || input.name === old.name) &&
      (!input.email || input.email === old.email)
    )
      throw new Failure('Nenhuma alteração selecionada.')
    const hash = input.newPassword ? await passwordHash(input.newPassword) : old.passwordHash
    db.tx(() => {
      const current = db.one<Account>('SELECT * FROM users WHERE id=? AND active=1', me.id)
      if (!current || session.get(req, false)?.id !== me.id || current.passwordHash !== old.passwordHash)
        throw new Failure('A sessão mudou. Faça login novamente.', 401)
      let enrolled = current.totpSeal,
        step = current.lastOtp
      if (input.challenge) {
        if (me.role === 'client' || enrolled) return denied()
        let setup: { secret: string; until: number }
        try {
          setup = JSON.parse(
            db
              .decrypt('setup:' + session.session(req), Buffer.from(input.challenge, 'base64url'))
              .toString(),
          )
        } catch {
          throw new Failure('Inicie a ativação do autenticador novamente.')
        }
        if (setup.until < Date.now()) throw new Failure('O QR expirou. Inicie a ativação novamente.')
        enrolled = db.encrypt('otp:' + me.id, setup.secret)
      }
      if (enrolled) {
        step = verifyOtp(db.decrypt('otp:' + me.id, enrolled).toString(), input.otp, current.lastOtp)
        if (step === null) throw new Failure('Confira o código do autenticador. Use um código novo.')
      }
      db.run(
        'UPDATE users SET name=?,email=?,passwordHash=?,initialPassword=0,totpSeal=?,lastOtp=? WHERE id=?',
        input.name || me.name,
        input.email || me.email,
        hash,
        enrolled,
        step,
        me.id,
      )
      db.run('DELETE FROM sessions WHERE userId=?', me.id)
      db.run('DELETE FROM invites WHERE userId=?', me.id)
      session.set(req, res, me.id)
      db.log(
        me.id,
        [
          input.newPassword ? 'Alterou a senha' : 'Atualizou a conta',
          input.challenge ? 'Ativou o autenticador' : '',
        ]
          .filter(Boolean)
          .join(' · '),
      )
    })
    attempts.delete(key)
    res.json({ id: me.id })
  })
  const companyIds = z.array(positive).max(500)
  const permissionShape = z.object({ companies: companyIds.default([]) })
  function grants(userId: number, ids: number[]) {
    const list = Array.from(new Set(ids))
    for (const id of list)
      requireValue(db.one('SELECT id FROM companies WHERE id=?', id), 'Empresa inválida.')
    db.run('DELETE FROM grants WHERE userId=?', userId)
    for (const id of list) db.run('INSERT INTO grants VALUES(?,?)', userId, id)
  }
  const route = guard(app, db)
  route('post', '/users', 'access.users.manage', (c, req, res) => {
    const me = admin(res)
    const input = permissionShape
      .extend({
        email,
        name,
        role: z.enum(['tech', 'client', 'admin']),
        profileId: positive.optional(),
        unitId: positive.nullable().default(null),
      })
      .parse(req.body)
    if (input.role === 'admin') need(c, 'access.assign')
    if (input.profileId) {
      need(c, 'access.view', 'access.assign')
      if (input.role !== 'tech') denied()
    }
    const profile = requireValue(
      profiles(db).find((p) => (input.profileId ? p.id === input.profileId : p.code === input.role)),
    )
    if (
      input.profileId &&
      (profile.code === 'client' || profile.permissions.some((k) => k.startsWith('access.')))
    )
      denied()
    if (profile.permissions.some((k) => !c.access.permissions.includes(k))) denied()
    const unit =
      input.role === 'client'
        ? requireValue(
            db.one<Unit>('SELECT * FROM units WHERE id=?', input.unitId),
            'Selecione a unidade do cliente.',
            400,
          )
        : null
    const id = db.add(
      'INSERT INTO users(name,email,role,unitId,createdAt) VALUES(?,?,?,?,?)',
      input.name,
      input.email,
      input.role,
      unit?.id ?? null,
      Date.now(),
    )
    if (input.role === 'tech') grants(id, input.companies)
    if (input.profileId)
      c.db.run(
        "INSERT INTO access_assignments(userId,profiles,allow,deny,companies,units,revision) VALUES(?,?,'[]','[]',NULL,NULL,1)",
        id,
        JSON.stringify([profile.id]),
      )
    db.log(me.id, 'Convidou ' + input.name, unit?.companyId)
    c.event = 'Convidou usuário'
    c.following = {
      id,
      role: input.role,
      profileId: profile.id,
      unitId: unit?.id,
      companies: input.companies,
    }
    return { id, code: createInvite(db, id, input.role) }
  })
  route('patch', '/users/:id', 'access.users.manage', (c, req, res) => {
    const me = admin(res)
    const id = z.coerce.number().int().positive().parse(req.params.id)
    const target = requireValue(userById(db, id))
    if (me.id === id) throw new Failure('Gerencie a própria conta pelo menu Minha conta.')
    const input = z
      .object({
        companies: companyIds.optional(),
        active: z.boolean().optional(),
        reset: z.boolean().optional(),
      })
      .strict()
      .parse(req.body)
    if (input.companies && target.role !== 'tech')
      throw new Failure('Só contas de equipe interna têm vínculos por empresa nessa tela.')
    if (!input.companies && input.active === undefined && !input.reset)
      throw new Failure('Escolha uma alteração de acesso.')
    if (target.role === 'admin') need(c, 'access.assign')
    if (assignedRights(db, target).some((k) => !c.access.permissions.includes(k))) denied()
    const before = resolveAccess(db, target)
    if (input.companies && target.role === 'tech') grants(id, input.companies)
    if (input.active !== undefined)
      db.run('UPDATE users SET active=? WHERE id=?', Number(input.active), id)
    db.run('DELETE FROM sessions WHERE userId=?', id)
    db.run('DELETE FROM invites WHERE userId=?', id)
    if (input.reset)
      db.run('UPDATE users SET passwordHash=NULL,totpSeal=NULL,lastOtp=NULL WHERE id=?', id)
    const after = requireValue(userById(db, id))
    if (target.role === 'admin') preserveAdministration(c)
    transferOpenWork(db, me.id, target, before.unitIds, after)
    const code = after.active && !after.enrolled ? createInvite(db, id, after.role) : undefined
    db.log(
      me.id,
      (input.reset
        ? 'Redefiniu o acesso de '
        : !after.active
          ? 'Revogou o acesso de '
          : 'Atualizou o acesso de ') + target.name,
    )
    c.previous = { id, role: target.role, active: target.active, companies: target.companies }
    c.following = { id, role: after.role, active: after.active, companies: after.companies }
    c.event = input.reset ? 'Redefiniu o acesso de usuário' : 'Alterou acesso de usuário'
    return { id, code }
  })
}

export function listPeople(db: Store, me: Person) {
  if (me.role === 'admin')
    return db
      .all<Person>('SELECT ' + fullUser + ' FROM users ORDER BY name')
      .map((u) => ({ ...u, companies: companiesFor(db, u) }))
  if (me.role === 'client') return [me]
  const allowed = new Set(me.companies)
  return db
    .all<Person>('SELECT ' + fullUser + ' FROM users ORDER BY name')
    .map((u) => ({ ...u, companies: companiesFor(db, u).filter((id) => allowed.has(id)) }))
    .filter((u) => u.id === me.id || u.companies.length > 0)
}
