import { installInfrastructure } from './infra/api.ts'
import { installProtocol } from './infra/protocol.ts'
import { protectTechnical } from './access/technical.ts'
import { installContracts } from './contracts/api.ts'
import { installSettings } from './contracts/settings.ts'
import { installFinance } from './financial/api.ts'
import { guard } from './access/routes.ts'
import { installAccess } from './access/api.ts'
import { installClients } from './clients/api.ts'
import express, { type ErrorRequestHandler } from 'express'
import helmet from 'helmet'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { Store, Failure } from './store.ts'
import { installAuth } from './auth.ts'
import { installOperations } from './operations.ts'
import { installFiles } from './files.ts'
import { installLab } from './lab.ts'
import { installRentals } from './rentals.ts'
import { fileLimit } from '../shared/model.ts'

export function portalOrigin(value: string | undefined) {
  if (!value?.trim()) return
  const setting = value.trim()
  const url = URL.parse(setting)
  if (
    !url ||
    url.protocol !== 'https:' ||
    ![url.origin, url.origin + '/'].includes(setting) ||
    url.hostname.includes('*')
  ) {
    throw new Error('Use NEXO_ORIGIN com um endereço HTTPS exato, sem caminho, usuário ou parâmetros.')
  }
  return url.origin
}
export function makeApp(db: Store) {
  const app = express()
  const origin = portalOrigin(db.options.origin)
  const host = origin && new URL(origin).host
  app.disable('x-powered-by')
  app.disable('etag')
  app.use(
    helmet({
      strictTransportSecurity: origin ? { maxAge: 86400, includeSubDomains: false } : false,
      referrerPolicy: { policy: 'no-referrer' },
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          connectSrc: ["'self'"],
          imgSrc: ["'self'", 'data:', 'blob:'],
          fontSrc: ["'self'"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: null,
        },
      },
    }),
  )
  app.use((req, _res, next) => {
    const port = req.socket.localPort
    if (host) {
      if (
        req.headers.host !== host ||
        req.get('X-Forwarded-Proto') !== 'https' ||
        req.socket.remoteAddress !== '127.0.0.1'
      ) {
        return next(new Failure('Use o endereço HTTPS configurado para o portal.', 403))
      }
    } else if (
      !['127.0.0.1:' + port, 'localhost:' + port].includes(req.headers.host || '') ||
      req.get('X-Forwarded-Proto') ||
      req.get('Forwarded') ||
      req.get('X-Forwarded-Host')
    ) {
      return next(new Failure('Host inválido.', 403))
    }
    next()
  })
  app.use(
    '/api',
    (req, res, next) => {
      res.setHeader('Cache-Control', 'private, no-store')
      if (req.headers.origin && req.headers.origin !== (origin || 'http://' + req.headers.host))
        return next(new Failure('Origem inválida.', 403))
      if (
        req.get('X-Nexo') !== 'portal' ||
        (req.get('sec-fetch-site') && !['same-origin', 'none'].includes(req.get('sec-fetch-site')!))
      )
        return next(new Failure('Use o portal para esta solicitação.', 403))
      next()
    },
    express.json({ limit: '96kb', strict: true, inflate: false }),
    express.raw({ type: 'application/octet-stream', limit: fileLimit('backup'), inflate: false }),
    (req, _res, next) => {
      if (
        Buffer.isBuffer(req.body) &&
        !/^(?:\/assets\/\d+\/files|\/messages\/\d+\/attachment|\/companies\/\d+\/(?:logo|documents)|\/contracts\/\d+\/documents(?:\/\d+\/versions)?|\/financial\/receipts\/\d+\/proof)\/?$/i.test(
          req.path,
        )
      )
        return next(new Failure('Conteúdo binário fora de uma rota de anexos.', 415))
      if (!req.body) req.body = {}
      next()
    },
  )
  installProtocol(app, db)
  installAuth(app, db)
  const route = guard(app, db)
  installAccess(route)
  installInfrastructure(route)
  installClients(route)
  installSettings(route)
  installContracts(route)
  installFinance(route)
  protectTechnical(app, db)
  installOperations(app, db)
  installFiles(app, db)
  installLab(app, db)
  installRentals(app, db)
  app.use('/api', () => {
    throw new Failure('Rota não encontrada.', 404)
  })
  app.use(
    express.static(
      fileURLToPath(
        new URL(process.env.NEXO_VALIDATION === '1' ? '../tmp/build' : '../dist', import.meta.url),
      ),
      {
        dotfiles: 'deny',
        redirect: false,
        etag: true,
      },
    ),
  )
  const errors: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof z.ZodError) {
      const issue = error.issues[0]
      const msg =
        issue.message.startsWith('Invalid') || issue.message.startsWith('Too ')
          ? 'Confira os campos obrigatórios e os valores enviados.'
          : issue.message
      res.status(400).json({ error: msg })
    } else if (error instanceof Failure) res.status(error.status).json({ error: error.message })
    else if (error.type === 'entity.too.large')
      res.status(413).json({ error: 'Arquivo ou conteúdo muito grande.' })
    else if (error.status === 400 || error.status === 415)
      res.status(error.status).json({ error: 'Conteúdo inválido.' })
    else if (error.code === 'ERR_SQLITE_ERROR' && /UNIQUE constraint/.test(error.message)) {
      const reason = error.message.includes('assets.ip')
        ? 'Já existe um equipamento com este IP na unidade.'
        : 'Este registro já existe. Confira os dados.'
      res.status(409).json({ error: reason })
    } else {
      console.error(
        'Falha interna:',
        error?.name,
        error?.code || '',
        error?.stack?.split('\n').slice(1, 3).join('\n'),
      )
      res.status(500).json({ error: 'Não foi possível concluir a operação. Confira o serviço local.' })
    }
  }
  app.use(errors)
  return app
}
