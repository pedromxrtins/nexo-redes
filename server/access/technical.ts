import type { Express } from 'express'
import { denied, type Store } from '../store.ts'
import { record } from './audit.ts'
import { can } from './policy.ts'
import { startContext, protectedRoutes } from './routes.ts'

// A sessão de cliente continua passando pelas regras de titularidade de seus chamados e anexos.
// Uma conta interna sem operação técnica recebe apenas referências para a gestão.
const paths = [
  ['post', '/assets'],
  ['put', '/assets/:id'],
  ['post', '/assets/:id/vault/view'],
  ['put', '/assets/:id/vault'],
  ['post', '/tickets'],
  ['patch', '/tickets/:id'],
  ['post', '/tickets/:id/messages'],
  ['post', '/tasks'],
  ['patch', '/tasks/:id'],
  ['post', '/assets/:id/files'],
  ['post', '/messages/:id/attachment'],
  ['get', '/files/:id'],
  ['delete', '/files/:id'],
  ['post', '/lab/summary'],
  ['post', '/reports'],
  ['post', '/designs'],
  ['patch', '/designs/:id'],
] as const
export function protectTechnical(app: Express, db: Store) {
  for (const [method, path] of paths) {
    const url = '/api' + path
    protectedRoutes.set(method.toUpperCase() + ' ' + url, 'operations.technical')
    app[method](url, (req, res, next) => {
      const c = startContext(db, 'operations.technical', req, res)
      if (
        c.access.external &&
        ((method === 'post' &&
          ['/tickets', '/tickets/:id/messages', '/messages/:id/attachment'].includes(path)) ||
          (method === 'patch' && path === '/tickets/:id') ||
          (method === 'get' && path === '/files/:id'))
      )
        return next()
      if (!can(c, 'operations.technical')) {
        record(c, { event: 'Acesso à operação técnica' }, 'Negada')
        return denied()
      }
      next()
    })
  }
}
