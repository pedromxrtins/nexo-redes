import { z } from 'zod'
import { type CatalogItem, type CatalogKind, priceSchema, type Prices } from '../../shared/contracts.ts'
import { type Permission } from '../../shared/permissions.ts'
import { line, body, param, id } from '../validation.ts'
import { requireValue, denied, type Store } from '../store.ts'
import {
  can,
  assertBusiness,
  assertVersion,
  need,
  scope,
  inScope,
  type Context,
} from '../access/policy.ts'
import { type Register } from '../access/routes.ts'
import { configurePolicy, policies } from '../access/reviews.ts'
import { profiles } from '../access/policy.ts'
const managing: Record<CatalogKind, Permission> = {
  types: 'contracts.types.manage',
  services: 'contracts.catalog.manage',
  templates: 'contracts.templates.manage',
  prices: 'contracts.pricing.manage',
}
const catalogInput = z.strictObject({
  name: line(120, 2),
  description: body(6000).default(''),
  active: z.boolean().default(true),
  companyId: id.nullable().default(null),
  data: priceSchema.optional(),
  revision: id.optional(),
})
export function catalog(c: Context, kind: CatalogKind) {
  return c.db
    .all<Omit<CatalogItem, 'data'> & { data: string }>(
      'SELECT * FROM catalog WHERE kind=? ORDER BY name',
      kind,
    )
    .filter((r) => !r.companyId || inScope(c, r.companyId))
    .map((r) => ({ ...r, data: JSON.parse(r.data) as Prices }))
}
export function spotTerms(db: Store, companyId: number) {
  const r = db.one<{
    terms: string | null
    priceId: number | null
    revision: number
    data: string | null
  }>(
    'SELECT s.terms,s.priceId,s.revision,b.data FROM spot_terms s LEFT JOIN catalog b ON b.id=s.priceId AND b.active=1 WHERE s.companyId=?',
    companyId,
  )
  return r
    ? {
        companyId,
        priceId: r.priceId,
        revision: r.revision,
        conditions: r.terms || r.data ? (JSON.parse(r.terms || r.data!) as Prices) : null,
      }
    : undefined
}
export const baseSettings = { organization: 'TechPF', footer: '', currency: 'BRL' }
export const baseNotices = { days: [90, 60, 30, 15, 7], enabled: true }
export function setting<T extends object>(db: Store, name: string, initial: T) {
  const row = db.one<{ value: string; revision: number }>(
    'SELECT value,revision FROM commercial_settings WHERE name=?',
    name,
  )
  return { value: (row ? JSON.parse(row.value) : initial) as T, revision: row?.revision || 0 }
}
function noticeFeed(c: Context) {
  type Notice = {
    contractId: number
    message: string
    day: string
    companyId: number
    units: string
    proposal: number
    topic: string
    end: string
    adjustment: string
  }
  const rows = c.db
    .all<Notice>(`SELECT n.contractId,n.message,n.day,n.topic,t.companyId,json_extract(t.terms,'$.units') units,(t.kind='proposal') proposal,
 json_extract(t.terms,'$.end') end,json_extract(t.terms,'$.adjustmentDate') adjustment FROM notices n JOIN contracts t ON t.id=n.contractId
 WHERE t.discarded=0 AND (t.kind='proposal' AND t.published=1 AND t.state='Enviada' AND n.topic='proposal-'||t.version
 OR t.kind='contract' AND t.state IN ('Ativo','Suspenso','Aguardando início')) ORDER BY n.id DESC`)
  const seen = new Set<string>()
  return rows.flatMap((n) => {
    if (
      !inScope(c, n.companyId, JSON.parse(n.units)) ||
      !can(c, n.proposal ? 'contracts.proposals.view' : 'contracts.view')
    )
      return []
    if (n.topic === 'reajuste' && !can(c, 'contracts.commercial.view')) return []
    if (!n.proposal) {
      const target = n.topic === 'reajuste' ? n.adjustment : n.end
      if (!target || target < c.day || !n.message.endsWith(target.split('-').reverse().join('/')))
        return []
    }
    const key = n.contractId + '-' + n.topic
    if (seen.has(key)) return []
    seen.add(key)
    return [{ contractId: n.contractId, message: n.message, day: n.day, proposal: !!n.proposal }]
  })
}
export function installSettings(route: Register) {
  route('get', '/contracts/notices', 'contracts.notifications.view', (c) => noticeFeed(c))
  route('get', '/contracts/options', 'contracts.access', (c) => {
    const commercial = can(c, 'contracts.commercial.view')
    if (c.access.external) return {}
    const manageService = can(c, 'contracts.catalog.manage'),
      manageType = can(c, 'contracts.types.manage')
    const pricing = can(c, 'contracts.pricing.view')
    return {
      ...(manageService || can(c, 'contracts.services.view')
        ? { services: catalog(c, 'services').filter((x) => x.active || manageService) }
        : {}),
      ...(manageType || can(c, 'contracts.scope.view')
        ? { types: catalog(c, 'types').filter((x) => x.active || manageType) }
        : {}),
      ...(can(c, 'contracts.templates.manage') ||
      (can(c, 'contracts.formalization.prepare') && commercial)
        ? { templates: catalog(c, 'templates') }
        : {}),
      ...(pricing
        ? {
            prices: catalog(c, 'prices'),
            spot: c.access.companyIds.map((id) => spotTerms(c.db, id)).filter(Boolean),
          }
        : {}),
      ...(can(c, 'contracts.notifications.view') ? { notices: noticeFeed(c) } : {}),
    }
  })
  for (const kind of Object.keys(managing) as CatalogKind[]) {
    const manage = managing[kind]
    const path = '/contracts/catalog/' + kind
    route('get', path, kind === 'prices' ? 'contracts.pricing.view' : manage, (c) => catalog(c, kind))
    for (const edit of [false, true])
      route(edit ? 'put' : 'post', path + (edit ? '/:id' : ''), manage, (c, req) => {
        const d = catalogInput.parse(req.body)
        const old = edit
          ? requireValue(catalog(c, kind).find((x) => x.id === param.parse(req.params.id)))
          : undefined
        if (old) assertVersion(old.revision, d.revision)
        if (kind === 'prices') {
          need(c, 'contracts.pricing.view')
          assertBusiness(
            d.data && d.data.method,
            'Informe as condições da tabela e a forma de pagamento.',
            400,
          )
          if (d.companyId) scope(c, d.companyId)
          if (old)
            assertBusiness(old.companyId === d.companyId, 'O cliente da tabela não pode ser alterado.')
          assertBusiness(
            !d.data.standard || !d.companyId,
            'A tabela padrão deve estar disponível para todos os clientes.',
            400,
          )
        } else if (d.data || d.companyId) denied()
        if (kind === 'templates')
          assertBusiness(d.description.length, 'Preencha as cláusulas do modelo.', 400)
        const values = [
          d.name,
          d.description,
          JSON.stringify(d.data || {}),
          Number(d.active),
          d.companyId,
        ]
        const id =
          old?.id ??
          c.db.add(
            'INSERT INTO catalog(name,description,data,active,companyId,kind,revision) VALUES(?,?,?,?,?,?,1)',
            ...values,
            kind,
          )
        if (old)
          c.db.run(
            'UPDATE catalog SET name=?,description=?,data=?,active=?,companyId=?,revision=revision+1 WHERE id=?',
            ...values,
            old.id,
          )
        c.previous = old
        c.following = { ...d, id, kind }
        return { id }
      })
  }
  route('put', '/contracts/spot/:companyId', 'contracts.pricing.assign', (c, req) => {
    need(c, 'contracts.pricing.view')
    const co = param.parse(req.params.companyId)
    scope(c, co)
    const data = z
      .strictObject({
        priceId: id.nullable().default(null),
        terms: priceSchema.optional(),
        revision: z.int().nonnegative().optional(),
      })
      .parse(req.body)
    const old = spotTerms(c.db, co)
    assertVersion(old?.revision || 0, data.revision)
    assertBusiness(
      Boolean(data.priceId) !== Boolean(data.terms),
      'Escolha uma tabela ou condições personalizadas.',
      400,
    )
    if (data.terms) {
      need(c, 'contracts.pricing.manage')
      assertBusiness(
        !data.terms.standard && data.terms.method,
        'Defina o pagamento para este cliente.',
        400,
      )
    }
    if (data.priceId)
      requireValue(
        catalog(c, 'prices').find(
          (t) => t.id === data.priceId && t.active && (!t.companyId || t.companyId === co),
        ),
      )
    c.db.run(
      'INSERT INTO spot_terms VALUES(?,?,?,1) ON CONFLICT(companyId) DO UPDATE SET priceId=excluded.priceId,terms=excluded.terms,revision=revision+1',
      co,
      data.priceId,
      data.terms ? JSON.stringify(data.terms) : null,
    )
    c.previous = old
    c.following = spotTerms(c.db, co)
    return { id: co }
  })
  route('get', '/contracts/settings', 'contracts.settings.view', (c) => ({
    base: setting(c.db, 'base', baseSettings),
    notices: setting(c.db, 'notices', baseNotices),
    ...(can(c, 'contracts.approvals.configure')
      ? { policies: policies(c), profiles: profiles(c.db).map(({ id, name }) => ({ id, name })) }
      : {}),
  }))
  for (const key of ['base', 'notices'] as const)
    route(
      'put',
      '/contracts/settings/' + key,
      key === 'base' ? 'contracts.settings.update' : 'contracts.notifications.configure',
      (c, req) => {
        need(c, 'contracts.settings.view')
        const { value, revision } = z
          .strictObject({
            revision: z.int().nonnegative(),
            value:
              key === 'base'
                ? z.strictObject({
                    organization: line(150, 2),
                    footer: body(450).default(''),
                    currency: z.literal('BRL').default('BRL'),
                  })
                : z.strictObject({
                    enabled: z.boolean(),
                    days: z
                      .array(z.int().min(0).max(730))
                      .min(1)
                      .max(40)
                      .refine((arr) => arr.length === new Set(arr).size, 'Intervalo repetido.'),
                  }),
          })
          .parse(req.body)
        const old = setting(c.db, key, key === 'base' ? baseSettings : baseNotices)
        assertVersion(old.revision, revision)
        c.db.run(
          'INSERT INTO commercial_settings VALUES(?,?,1) ON CONFLICT(name) DO UPDATE SET value=excluded.value,revision=revision+1',
          key,
          JSON.stringify(value),
        )
        c.previous = old
        c.following = value
      },
    )
  route('put', '/contracts/settings/approvals', 'contracts.approvals.configure', (c, req) => {
    need(c, 'contracts.settings.view')
    configurePolicy(c, req.body)
    return { ok: true }
  })
}
