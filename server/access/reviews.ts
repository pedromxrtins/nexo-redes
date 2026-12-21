import {
  type Category,
  type Review,
  type Policy,
  type Rule,
  reviewSchema,
  policySchema,
  reviewNames,
} from '../../shared/contracts.ts'
import type { Permission } from '../../shared/permissions.ts'
import { denied, requireValue } from '../store.ts'
import { assertBusiness, assignment, need, type Context } from './policy.ts'
import { z } from 'zod'
const defaultRule = reviewSchema.parse({})
export const categories = Object.keys(reviewNames) as Category[]
export const reviewRights: Record<Category, Permission> = {
  contracts: 'contracts.lifecycle.approve',
  proposals: 'contracts.proposals.approve',
  discount: 'contracts.commercial.discount.approve',
  value: 'contracts.commercial.value.approve',
  amendments: 'contracts.amendments.approve',
  adjustments: 'contracts.adjustments.approve',
  suspend: 'contracts.lifecycle.suspend.approve',
  reactivate: 'contracts.lifecycle.reactivate.approve',
  terminate: 'contracts.lifecycle.terminate.approve',
  renewals: 'contracts.renewals.approve',
  waiver: 'contracts.commercial.penalty.waive',
  extra: 'contracts.extra.approve',
  financial: 'financial.discounts.approve',
}
export function policies(c: Context) {
  return categories.map((category) => {
    const row = c.db.one<{ policy: string; revision: number }>(
      'SELECT policy,revision FROM review_rules WHERE category=?',
      category,
    )
    const policy: Policy = row ? JSON.parse(row.policy) : { base: defaultRule, bands: [] }
    return { category, revision: row?.revision || 0, policy }
  })
}
function checkRule(c: Context, v: Rule) {
  const count = v.mode === 'Simples' ? 1 : v.count
  if (v.mode === 'Sequencial')
    assertBusiness(v.approvers.length === count, 'Informe os aprovadores na ordem das etapas.', 400)
  if (v.approvers.length)
    assertBusiness(v.approvers.length >= count, 'Faltam aprovadores para este fluxo.', 400)
  if (v.mode !== 'Simples') assertBusiness(count > 1, 'Use ao menos dois responsáveis.', 400)
  for (const id of v.approvers)
    requireValue(
      c.db.one('SELECT 1 FROM users WHERE id=? AND active=1 AND unitId IS NULL', id),
      'Aprovador inválido.',
      400,
    )
  for (const id of v.profiles)
    requireValue(c.db.one('SELECT 1 FROM access_profiles WHERE id=?', id), 'Perfil inválido.', 400)
}
export function configurePolicy(c: Context, body: unknown) {
  const { category, policy, revision } = z
    .strictObject({ category: z.enum(categories), policy: policySchema, revision: z.int().nonnegative() })
    .parse(body)
  const prev = requireValue(policies(c).find((p) => p.category === category))
  assertBusiness(revision === prev.revision, 'As regras mudaram. Abra novamente a configuração.')
  checkRule(c, policy.base)
  for (const [index, band] of policy.bands.entries()) {
    checkRule(c, band)
    assertBusiness(
      (band.max === null || band.max >= band.min) && band.minBps <= band.maxBps,
      'Faixa de aprovação inválida.',
      400,
    )
    assertBusiness(
      !policy.bands
        .slice(0, index)
        .some(
          (b) =>
            b.min <= (band.max ?? Infinity) &&
            band.min <= (b.max ?? Infinity) &&
            b.minBps <= band.maxBps &&
            band.minBps <= b.maxBps,
        ),
      'As faixas têm limites sobrepostos.',
      400,
    )
  }
  c.db.run(
    'INSERT INTO review_rules VALUES(?,?,?) ON CONFLICT(category) DO UPDATE SET policy=excluded.policy,revision=excluded.revision',
    category,
    JSON.stringify(policy),
    revision + 1,
  )
  c.previous = prev
  c.following = { category, policy }
  c.event = 'Configurou aprovações de ' + reviewNames[category].toLowerCase()
}
export function requestReview(
  c: Context,
  ref: string,
  category: Category,
  author: number,
  amount: number,
  discount = 0,
) {
  assertBusiness(c.actorId, 'Uma rotina não pode pedir nem conceder aprovação.')
  const policy = requireValue(policies(c).find((p) => p.category === category)).policy
  // Arredondar para cima impede que um desconto pouco acima da alçada caia na faixa inferior.
  const bps = amount ? Number((10000n * BigInt(discount) + BigInt(amount) - 1n) / BigInt(amount)) : 0
  const rule =
    policy.bands.find(
      (b) => amount >= b.min && amount <= (b.max ?? Infinity) && bps >= b.minBps && bps <= b.maxBps,
    ) ?? policy.base
  if (rule.justification)
    assertBusiness(c.reason?.trim(), 'Informe a justificativa obrigatória para a solicitação.', 400)
  const safe: Rule = reviewSchema.parse({
    mode: rule.mode,
    count: rule.mode === 'Simples' ? 1 : rule.count,
    approvers: rule.approvers,
    profiles: rule.profiles,
    justification: rule.justification,
    noSelf: rule.noSelf,
  })
  c.db.run(
    `INSERT INTO reviews(ref,category,requester,author,approverPermission,rule,status,at) VALUES(?,?,?,?,?,?,'Pendente',?)`,
    ref,
    category,
    c.actorId,
    author,
    reviewRights[category],
    JSON.stringify(safe),
    Date.now(),
  )
  c.requester = c.actorId
}
export function reviews(c: Context, ref: string) {
  return c.db
    .all<
      Omit<Review, 'rule' | 'votes'> & { rule: string; votes: string }
    >('SELECT * FROM reviews WHERE ref=? ORDER BY id', ref)
    .map((r) => ({ ...r, rule: JSON.parse(r.rule) as Rule, votes: JSON.parse(r.votes) as number[] }))
}
export function pending(c: Context, ref: string) {
  return reviews(c, ref).filter((r) => r.status === 'Pendente')
}
export function abandon(c: Context, ref: string) {
  c.db.run("UPDATE reviews SET status='Devolvida' WHERE ref=? AND status='Pendente'", ref)
}
export function eligible(c: Context, r: Review) {
  const id = c.actorId
  if (
    !id ||
    c.service ||
    r.status !== 'Pendente' ||
    r.votes.includes(id) ||
    (r.rule.noSelf && (r.author === id || r.requester === id))
  )
    return false
  if (r.rule.mode === 'Sequencial' && r.rule.approvers[r.votes.length] !== id) return false
  if (r.rule.approvers.length && !r.rule.approvers.includes(id)) return false
  if (r.rule.profiles.length) {
    const user = requireValue(
      c.db.one<{ id: number; role: 'admin' | 'client' | 'tech' }>(
        'SELECT id,role FROM users WHERE id=?',
        id,
      ),
    )
    if (!assignment(c.db, user).profiles.some((p) => r.rule.profiles.includes(p))) return false
  }
  return true
}
export function vote(c: Context, ref: string, category: Category, accept = true) {
  const r = requireValue(
    pending(c, ref).find((r) => r.category === category),
    'Não há aprovação pendente para essa operação.',
    409,
  )
  if (accept) need(c, r.approverPermission)
  if (!eligible(c, r)) denied()
  if (r.rule.justification || !accept)
    assertBusiness(c.reason?.trim(), 'Informe a justificativa da decisão.', 400)
  const votes = [...r.votes, c.actorId!],
    done = !accept || votes.length >= r.rule.count
  c.db.run(
    'UPDATE reviews SET votes=?,status=? WHERE id=?',
    JSON.stringify(votes),
    !accept ? 'Reprovada' : done ? 'Aprovada' : 'Pendente',
    r.id,
  )
  c.requester = r.requester
  c.approver = c.actorId!
  c.event =
    (accept ? (done ? 'Aprovou ' : 'Registrou aprovação parcial de ') : 'Reprovou ') +
    reviewNames[category].toLowerCase()
  c.previous = { status: r.status, votes: r.votes }
  c.following = { status: !accept ? 'Reprovada' : done ? 'Aprovada' : 'Pendente', votes }
  return done
}
