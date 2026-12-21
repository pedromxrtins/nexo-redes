import type { Express, Request, Response } from 'express'
import { dateKey } from '../../shared/model.ts'
import { type Permission } from '../../shared/permissions.ts'
import type { Person } from '../../shared/model.ts'
import { Failure, Store } from '../store.ts'
import { type Context, need, resolveAccess } from './policy.ts'
import { record } from './audit.ts'

type Method = 'get' | 'post' | 'put' | 'delete' | 'patch'
type Mode = 'read' | 'write' | 'audited'
export type Run = (ctx: Context, req: Request, res: Response) => unknown
export const protectedRoutes = new Map<string, Permission>()
export function startContext(db: Store, permission: Permission, req: Request, res: Response): Context {
  const user = res.locals.user as Person
  return {
    db,
    access: resolveAccess(db, user),
    actorId: user.id,
    permission,
    day: dateKey(),
    ip: req.socket.remoteAddress || '',
  }
}
export function guard(app: Express, db: Store) {
  return (
    method: Method,
    path: string,
    permission: Permission,
    handler: Run,
    mode: Mode = method === 'get' ? 'read' : 'write',
  ) => {
    const url = '/api' + path
    protectedRoutes.set(method.toUpperCase() + ' ' + url, permission)
    app[method](url, async (req, res) => {
      const c = startContext(db, permission, req, res)
      try {
        need(c, permission)
        if (mode === 'write') {
          const output = db.tx(() => {
            const result = handler(c, req, res)
            if (result instanceof Promise) throw new Error('Uma transação comercial deve ser síncrona.')
            record(c)
            return result
          })
          if (!res.headersSent)
            res
              .status(method === 'post' && path.indexOf('/actions/') < 0 ? 201 : 200)
              .json(output ?? { ok: true })
        } else {
          const output = await handler(c, req, res)
          if (mode === 'audited') record(c)
          if (!res.headersSent) res.json(output ?? { ok: true })
        }
      } catch (e) {
        const rejected = e instanceof Failure && [401, 403, 404].includes(e.status)
        if (mode !== 'read' || rejected) {
          const denied = { ...c, previous: undefined, following: undefined, reason: '', event: undefined }
          if (denied.companyId && !db.one('SELECT id FROM companies WHERE id=?', denied.companyId))
            denied.companyId = undefined
          record(denied, {}, rejected ? 'Negada' : 'Recusada')
        }
        throw e
      }
    })
  }
}
export type Register = ReturnType<typeof guard>
