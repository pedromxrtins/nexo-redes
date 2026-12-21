import { z } from 'zod'
import { type Permission } from '../../shared/permissions.ts'
import {
  proposalKeys,
  lifeKeys,
  operationKeys,
  changeKeys,
  commercialDecision,
} from '../../shared/commands.ts'
import { numberFor } from '../../shared/contracts.ts'
import { type Register } from '../access/routes.ts'
import { type Context, need, can } from '../access/policy.ts'
import { param } from '../validation.ts'
import { exportCsv } from '../core/files.ts'
import { ledger, stats, csv } from '../financial/service.ts'
import { agreement } from './repository.ts'
import { installDocuments } from './documents.ts'
import { installPdf } from './pdf.ts'
import { registerUsage, usage, relatedTickets } from './operations.ts'
import { lifeAction, newRecord } from './lifecycle.ts'
import { changeAction } from './changes.ts'
import {
  contractTrail,
  list,
  readContract,
  summary,
  serialized,
  contractChanges,
  getSingleChange,
} from './views.ts'
import { jobHistory, runDue } from './routines.ts'
import { denied } from '../store.ts'
export function installContracts(route: Register) {
  installDocuments(route)
  installPdf(route)
  route('get', '/contracts/dashboard', 'contracts.dashboard.view', (c) => summary(c))
  route('get', '/contracts/dashboard/financial', 'contracts.dashboard.financial', (c) => {
    need(c, 'contracts.dashboard.view', 'contracts.commercial.view')
    return summary(c)
  })
  route(
    'get',
    '/contracts/export',
    'contracts.export',
    (c, req, res) => {
      need(c, 'contracts.list')
      const { company } = z.strictObject({ company: param.optional() }).parse(req.query)
      const show = can(c, 'contracts.commercial.view')
      const rows = list(c, 'contract', company)
      exportCsv(res, 'Contratos.csv', [
        [
          'Contrato',
          'Nome',
          'Cliente',
          'Situação',
          'Início',
          'Fim',
          ...(show ? ['Valor líquido em centavos'] : []),
        ],
        ...rows.map((r) => [
          numberFor(r.id),
          r.name,
          r.companyId,
          r.state,
          r.start,
          r.end,
          ...(show ? [r.amount! - r.discount!] : []),
        ]),
      ])
    },
    'audited',
  )
  route(
    'post',
    '/contracts/run',
    'contracts.routines.run',
    (c) => {
      if (!c.access.unrestricted) denied()
      const result = runDue(c.db, c.day, true)
      c.following = result
      return result
    },
    'audited',
  )
  route('get', '/contracts/routines', 'contracts.audit.view', (c) =>
    c.access.unrestricted ? jobHistory(c.db) : [],
  )
  for (const [base, kind] of [
    ['/contracts', 'contract'],
    ['/proposals', 'proposal'],
  ] as const) {
    const prefix = kind === 'contract' ? 'contracts.' : 'contracts.proposals.'
    route('get', base, (prefix + 'list') as Permission, (c, req) => {
      const { company } = z.strictObject({ company: param.optional() }).parse(req.query)
      return list(c, kind, company)
    })
    route('post', base, (prefix + 'create') as Permission, (c, req) => newRecord(c, kind, req.body))
    route('get', base + '/:id', (prefix + 'view') as Permission, (c, req) =>
      readContract(c, agreement(c, param.parse(req.params.id), kind)),
    )
    route('get', base + '/:id/history', 'contracts.history.view', (c, req) =>
      contractTrail(c, agreement(c, param.parse(req.params.id), kind)),
    )
    route('get', base + '/:id/audit', 'contracts.audit.view', (c, req) =>
      contractTrail(c, agreement(c, param.parse(req.params.id), kind), true),
    )
    for (const k of [
      ...(kind === 'contract' ? lifeKeys : proposalKeys),
      commercialDecision,
      'contracts.commercial.value.approve' as const,
    ]) {
      route('post', base + '/:id/actions/' + k.slice(10), k, (c, req) => {
        const id = param.parse(req.params.id)
        if (
          (k === commercialDecision || k === 'contracts.commercial.value.approve') &&
          req.body.changeId &&
          kind === 'contract'
        )
          return changeAction(c, id, k, req.body)
        return lifeAction(c, id, kind, k, req.body)
      })
    }
  }
  for (const k of operationKeys)
    route('post', '/contracts/:id/actions/' + k.slice(10), k, (c, req) =>
      registerUsage(c, param.parse(req.params.id), k, req.body),
    )
  for (const k of changeKeys.filter((k) => k !== 'contracts.commercial.value.approve'))
    route('post', '/contracts/:id/actions/' + k.slice(10), k, (c, req) =>
      changeAction(c, param.parse(req.params.id), k, req.body),
    )
  for (const kind of ['adjustments', 'amendments', 'renewals', 'extra'] as const) {
    route(
      'get',
      '/contracts/:id/' + kind,
      ('contracts.' + kind + (kind === 'amendments' ? '.list' : '.view')) as Permission,
      (c, req) => {
        if (kind === 'adjustments') need(c, 'contracts.commercial.view')
        return contractChanges(c, agreement(c, param.parse(req.params.id)), kind)
      },
    )
  }
  route('get', '/contracts/:id/amendments/:changeId', 'contracts.amendments.view', (c, req) =>
    getSingleChange(c, agreement(c, param.parse(req.params.id)), param.parse(req.params.changeId)),
  )
  for (const kind of ['hours', 'visits'] as const)
    route('get', '/contracts/:id/' + kind, ('contracts.' + kind + '.view') as Permission, (c, req) => {
      if (c.access.external) denied()
      return usage(c, agreement(c, param.parse(req.params.id)), kind)
    })
  route('get', '/contracts/:id/tickets', 'contracts.tickets.view', (c, req) =>
    relatedTickets(c, agreement(c, param.parse(req.params.id))).map((t) =>
      can(c, 'contracts.sla.view') ? t : { id: t.id, title: t.title, status: t.status },
    ),
  )
  for (const field of ['commercial', 'scope', 'services', 'assets', 'sla'] as const) {
    route('get', '/contracts/:id/' + field, ('contracts.' + field + '.view') as Permission, (c, req) => {
      const terms = serialized(c, agreement(c, param.parse(req.params.id)).terms)
      return field === 'services'
        ? terms.services
        : field === 'assets'
          ? terms.assets
          : field === 'sla'
            ? { slaMinutes: terms.slaMinutes }
            : terms
    })
  }
  const finance = (c: Context, id: number) => {
    need(c, 'contracts.commercial.view', 'contracts.financial.view', 'financial.receivables.view')
    return agreement(c, id).id
  }
  route('get', '/contracts/:id/financial', 'contracts.financial.view', (c, req) =>
    ledger(c, finance(c, param.parse(req.params.id))),
  )
  route('get', '/contracts/:id/forecast', 'contracts.financial.forecast', (c, req) => {
    need(c, 'financial.reports.view')
    return stats(c, c.day.slice(0, 7), finance(c, param.parse(req.params.id)))
  })
  route(
    'get',
    '/contracts/:id/financial/export',
    'contracts.financial.export',
    (c, req, res) => {
      need(c, 'financial.reports.export', 'financial.reports.view')
      csv(res, ledger(c, finance(c, param.parse(req.params.id))))
    },
    'audited',
  )
}
