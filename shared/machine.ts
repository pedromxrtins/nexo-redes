import type { State, Kind, ChangeKind } from './contracts.ts'
import type { Permission } from './permissions.ts'
type Transition = { from: State[]; to?: State }
const action = (from: State[], to?: State): Transition => ({ from, to })
export const lifecycle = {
  'contracts.update_draft': action(['Rascunho', 'Em negociação']),
  'contracts.delete_draft': action(['Rascunho']),
  'contracts.duplicate': action([
    'Rascunho',
    'Em negociação',
    'Aguardando aprovação',
    'Aguardando assinatura',
    'Aguardando início',
    'Ativo',
    'Suspenso',
    'Vencido',
    'Encerrado',
    'Cancelado',
  ]),
  'contracts.lifecycle.negotiate': action(['Rascunho'], 'Em negociação'),
  'contracts.lifecycle.submit': action(['Em negociação'], 'Aguardando aprovação'),
  'contracts.lifecycle.reject': action(['Aguardando aprovação'], 'Em negociação'),
  'contracts.lifecycle.return': action(
    ['Aguardando aprovação', 'Aguardando assinatura'],
    'Em negociação',
  ),
  'contracts.lifecycle.approve': action(['Aguardando aprovação'], 'Aguardando assinatura'),
  'contracts.formalization.prepare': action(['Aguardando assinatura']),
  'contracts.formalization.generate': action(['Aguardando assinatura']),
  'contracts.formalization.submit': action(['Aguardando assinatura']),
  'contracts.formalization.signature.register': action(['Aguardando assinatura']),
  'contracts.formalization.signature.reject': action(['Aguardando assinatura']),
  'contracts.formalization.signature.validate': action(['Aguardando assinatura'], 'Aguardando início'),
  'contracts.formalization.import': action(['Rascunho'], 'Aguardando início'),
  'contracts.lifecycle.activate': action(['Aguardando início'], 'Ativo'),
  'contracts.lifecycle.schedule': action(['Aguardando início']),
  'contracts.lifecycle.cancel': action(
    ['Rascunho', 'Em negociação', 'Aguardando aprovação', 'Aguardando assinatura', 'Aguardando início'],
    'Cancelado',
  ),
  'contracts.lifecycle.suspend.execute': action(['Ativo'], 'Suspenso'),
  'contracts.lifecycle.reactivate.execute': action(['Suspenso'], 'Ativo'),
  'contracts.lifecycle.terminate.execute': action(['Ativo', 'Suspenso', 'Vencido'], 'Encerrado'),
  'contracts.renewals.execute': action(['Ativo', 'Vencido'], 'Ativo'),
  'automation.expire': action(['Ativo', 'Suspenso'], 'Vencido'),
  'automation.activate': action(['Aguardando início'], 'Ativo'),
  'automation.renewals': action(['Ativo'], 'Ativo'),
} as const
export const proposalFlow = {
  'contracts.proposals.update': action(['Rascunho', 'Em negociação']),
  'contracts.proposals.version': action(
    ['Rascunho', 'Em negociação', 'Aprovada', 'Enviada'],
    'Em negociação',
  ),
  'contracts.proposals.negotiate': action(['Rascunho'], 'Em negociação'),
  'contracts.proposals.submit': action(['Em negociação'], 'Aguardando aprovação'),
  'contracts.proposals.approve': action(['Aguardando aprovação'], 'Aprovada'),
  'contracts.proposals.reject': action(['Aguardando aprovação'], 'Em negociação'),
  'contracts.proposals.return': action(['Aguardando aprovação', 'Aprovada', 'Enviada'], 'Em negociação'),
  'contracts.proposals.send': action(['Aprovada'], 'Enviada'),
  'contracts.proposals.convert': action(['Aprovada', 'Enviada'], 'Convertida'),
  'contracts.proposals.cancel': action(
    ['Rascunho', 'Em negociação', 'Aguardando aprovação', 'Aprovada', 'Enviada'],
    'Cancelado',
  ),
} as const
export type MachineKey = keyof typeof lifecycle | keyof typeof proposalFlow
export function transition(kind: Kind, state: State, operation: MachineKey) {
  const t = (kind === 'proposal' ? proposalFlow : lifecycle) as Partial<Record<MachineKey, Transition>>
  const move = t[operation]
  return move?.from.includes(state) ? move.to || state : undefined
}
export function machineActions(kind: Kind, state: State) {
  return (Object.keys(kind === 'proposal' ? proposalFlow : lifecycle) as MachineKey[]).filter(
    (k) => k.startsWith('contracts.') && transition(kind, state, k),
  ) as Permission[]
}
export function canChange(state: State, kind: ChangeKind) {
  const permitted =
    kind === 'reactivate'
      ? ['Suspenso']
      : kind === 'terminate'
        ? ['Ativo', 'Suspenso', 'Vencido']
        : kind === 'renewals'
          ? ['Ativo', 'Vencido']
          : ['Ativo']
  return permitted.includes(state)
}
