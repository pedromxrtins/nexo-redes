import type { ChangeKind } from './contracts.ts'
import type { Permission } from './permissions.ts'
import { lifecycle, proposalFlow } from './machine.ts'
export const lifeKeys = Object.keys(lifecycle).filter(
  (k) =>
    !k.startsWith('automation.') &&
    !/\.(?:suspend|reactivate|terminate|renewals)\.execute$/.test(k) &&
    k !== 'contracts.formalization.generate',
) as Permission[]
export const proposalKeys = Object.keys(proposalFlow) as Permission[]
export const operationKeys: Permission[] = [
  'contracts.hours.register',
  'contracts.hours.adjust',
  'contracts.visits.register',
  'contracts.visits.adjust',
  'contracts.tickets.link',
]
export const edits: Record<ChangeKind, string[]> = {
  amendments: ['create', 'update', 'submit', 'approve', 'reject', 'sign', 'apply', 'cancel'],
  adjustments: ['simulate', 'create', 'update', 'submit', 'approve', 'reject', 'apply', 'cancel'],
  renewals: ['create', 'negotiate', 'update', 'submit', 'approve', 'reject', 'sign', 'execute', 'cancel'],
  suspend: ['request', 'approve', 'execute'],
  reactivate: ['request', 'approve', 'execute'],
  terminate: ['request', 'approve', 'execute'],
  extra: ['request', 'approve'],
}
export function keyFor(kind: ChangeKind, action: string): Permission {
  return ('contracts.' +
    (['suspend', 'reactivate', 'terminate'].includes(kind) ? 'lifecycle.' : '') +
    kind +
    '.' +
    action) as Permission
}
export const changeKeys: Permission[] = [
  ...Object.entries(edits).flatMap(([k, v]) => v.map((op) => keyFor(k as ChangeKind, op))),
  'contracts.lifecycle.checklist',
  'contracts.commercial.value.approve',
  'contracts.commercial.penalty.waive',
]
export const commercialDecision: Permission = 'contracts.commercial.discount.approve'
export function command(id: number, op: Permission, proposal = false) {
  return (
    '/' + (proposal ? 'proposals' : 'contracts') + '/' + id + '/actions/' + op.slice('contracts.'.length)
  )
}
