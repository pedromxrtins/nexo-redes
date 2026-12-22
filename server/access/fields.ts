import type { Permission } from '../../shared/permissions.ts'
// Autorização adicional sobre campos ou ações compartilhadas. As rotas principais são registradas em guard().
export const fieldGuards: Partial<Record<Permission, string>> = {
  'infra.links.cost': 'GET e PUT /api/infra/links · mensalidade, com acesso independente ao Financeiro',
  'infra.actions.restore': 'POST /api/infra/nodes/:id/jobs · restaurar versão compatível',
  'infra.actions.update': 'POST /api/infra/nodes/:id/jobs · atualizar binário assinado',
  'contracts.commercial.update':
    'POST /api/contracts, /api/proposals e operações de edição, aditivo e renovação · valor e reajuste',
  'contracts.commercial.discount': 'Mesmas gravações · desconto comercial',
  'contracts.commercial.payment.update': 'Mesmas gravações · periodicidade, forma e vencimento',
  'contracts.commercial.extra.update': 'Mesmas gravações · adicionais e extras',
  'contracts.commercial.penalty.update': 'Mesmas gravações · multa e juros',
  'contracts.scope.update': 'Mesmas gravações · escopo, vigência, horas, visitas e unidades',
  'contracts.services.add': 'Mesmas gravações · inclusão de serviço',
  'contracts.services.remove': 'Mesmas gravações · retirada de serviço',
  'contracts.assets.add': 'Mesmas gravações · inclusão de equipamento',
  'contracts.assets.remove': 'Mesmas gravações · retirada de equipamento',
  'contracts.sla.update': 'Mesmas gravações · SLA geral e por serviço',
  'contracts.renewals.automatic.configure': 'Mesmas gravações · autorização de renovação automática',
  'contracts.documents.confidential.view':
    'GET e POST /api/contracts/:id/documents e versões · confidencialidade',
  'clients.notes.view': 'GET /api/workspace e GET, PUT e POST /api/companies · notas internas',
  'contracts.commercial.penalty.request':
    'POST /api/contracts/:id/actions/lifecycle.terminate.request · solicitar isenção',
  'contracts.proposals.receive':
    'GET /api/proposals e GET /api/proposals/:id · apenas propostas publicadas no portal externo',
  'contracts.notifications.view': 'GET /api/contracts/options · avisos visíveis no portal',
  'access.users.manage': 'POST /api/users e PATCH /api/users/:id',
}
