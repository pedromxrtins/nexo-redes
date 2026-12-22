# Matriz de permissões do Nexo

Gerada por `npm run matrix` a partir de um banco novo, das rotas registradas pela aplicação e das respostas HTTP durante os testes. O processo interrompe a geração se faltar um dos três resultados esperados em qualquer rota da matriz.

Há 199 permissões de usuário, 7 atribuições exclusivas do serviço e 230 rotas integradas ao controle granular, incluindo a administração de contas e a operação técnica. A conta, os vínculos e as restrições individuais são resolvidos a cada solicitação. Os perfis podem ser personalizados após a instalação.

Cada coluna mostra a concessão inicial. O acesso efetivo ainda depende da entrada no módulo, da leitura do registro, dos clientes e unidades autorizados, da situação, dos campos e das regras de aprovação. O bloqueio individual prevalece. O portal externo recebe o subconjunto autorizado da sua unidade. Um administrador pode liberar expressamente a consulta contratual de outras unidades da mesma empresa. Chamados e inventário permanecem na unidade do convite. Documentos exigem compartilhamento.

## Perfis iniciais

### Assistência remota

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.support` | Solicitar e visualizar sessão assistida em um endpoint | Sim | — | — | — | — | — |
| `support.share` | Autorizar e compartilhar uma janela com o técnico da unidade | Sim | — | — | — | — | — |

### Monitoramento

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.access` | Consultar a central de monitoramento e a disponibilidade das unidades | Sim | — | — | — | Sim | — |
| `infra.events.view` | Consultar eventos e incidentes correlacionados | Sim | — | — | — | Sim | — |
| `infra.events.manage` | Reconhecer e encerrar incidentes | Sim | — | — | — | Sim | — |
| `infra.events.ticket` | Abrir chamado a partir de incidente | Sim | — | — | — | Sim | — |
| `infra.audit` | Consultar auditoria de infraestrutura e uso de credenciais | Sim | — | — | — | — | — |

### Agentes

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.agents.view` | Ver instalações, versões e estado da fila | Sim | — | — | — | Sim | — |
| `infra.agents.pair` | Gerar código temporário de instalação | Sim | — | — | — | — | — |
| `infra.agents.revoke` | Revogar uma instalação ou código de pareamento | Sim | — | — | — | — | — |
| `infra.agents.policy` | Definir limites, manutenção e abertura automática de chamados | Sim | — | — | — | — | — |

### Infraestrutura

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.devices.view` | Consultar descoberta, medições, serviços e topologia | Sim | — | — | — | Sim | — |
| `infra.devices.link` | Identificar e vincular um ativo ao inventário | Sim | — | — | — | — | — |
| `infra.devices.map` | Editar conexões confirmadas e localização | Sim | — | — | — | — | — |
| `infra.ipam.view` | Consultar sub-redes, reservas e conflitos de IP | Sim | — | — | — | Sim | — |
| `infra.ipam.manage` | Cadastrar sub-redes e reservar endereços | Sim | — | — | — | — | — |

### Provedores

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.links.view` | Acompanhar provedores, SLA e contingência | Sim | — | — | — | Sim | — |
| `infra.links.manage` | Registrar contratos de link e parâmetros de serviço | Sim | — | — | — | — | — |
| `infra.links.cost` | Consultar e atualizar custo dos links | Sim | — | — | — | — | — |

### Cofre técnico

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.secrets.manage` | Vincular, trocar e revogar credenciais por equipamento e finalidade | Sim | — | — | — | — | — |
| `infra.secrets.use` | Autorizar uso de credencial por conector específico | Sim | — | — | — | — | — |

### Configurações técnicas

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.config.view` | Consultar e comparar versões protegidas de configuração | Sim | — | — | — | — | — |
| `infra.config.export` | Exportar cópia técnica de configuração | Sim | — | — | — | — | — |

### Mudanças técnicas

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.actions.view` | Ver operações disponíveis e histórico de execuções | Sim | — | — | — | Sim | — |
| `infra.actions.plan` | Preparar intervenções para um equipamento | Sim | — | — | — | — | — |
| `infra.actions.approve` | Autorizar um plano específico para a janela indicada | Sim | — | — | — | — | — |
| `infra.actions.stop` | Cancelar entrega ou solicitar interrupção | Sim | — | — | — | — | — |
| `infra.actions.restore` | Solicitar retorno às condições salvas | Sim | — | — | — | — | — |
| `infra.actions.update` | Planejar atualização assinada de um agente | Sim | — | — | — | — | — |

### Inteligência técnica

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `infra.diagnostics` | Analisar evidências e solicitar parecer assistido | Sim | — | — | — | Sim | — |
| `infra.reports` | Exportar documentação e desempenho por unidade | Sim | — | — | — | — | — |

### Cadastro

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.access` | Acessar o módulo de Contratos | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.list` | Listar contratos | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.view` | Visualizar contrato | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.create` | Criar contrato | Sim | Sim | Sim | — | — | — |
| `contracts.update_draft` | Editar contrato em elaboração | Sim | Sim | Sim | — | — | — |
| `contracts.duplicate` | Duplicar contrato como rascunho | Sim | Sim | Sim | — | — | — |
| `contracts.delete_draft` | Excluir rascunho sem vínculos impeditivos | Sim | Sim | Sim | — | — | — |
| `contracts.export` | Exportar contratos | Sim | Sim | Sim | Sim | — | — |

### Auditoria

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.history.view` | Visualizar histórico | Sim | Sim | Sim | Sim | — | — |
| `contracts.audit.view` | Visualizar auditoria | Sim | Sim | — | — | — | — |

### Propostas

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.proposals.list` | Listar propostas | Sim | Sim | Sim | — | — | Próprio |
| `contracts.proposals.view` | Visualizar proposta | Sim | Sim | Sim | — | — | Próprio |
| `contracts.proposals.create` | Criar proposta | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.update` | Editar proposta | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.version` | Criar nova versão | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.negotiate` | Iniciar negociação | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.submit` | Encaminhar para aprovação | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.approve` | Aprovar proposta | Sim | Sim | — | — | — | — |
| `contracts.proposals.reject` | Reprovar proposta | Sim | Sim | — | — | — | — |
| `contracts.proposals.return` | Devolver para negociação | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.send` | Enviar proposta ao cliente | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.export` | Gerar ou exportar PDF | Sim | Sim | Sim | — | — | Próprio |
| `contracts.proposals.convert` | Converter proposta em contrato | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.cancel` | Cancelar proposta | Sim | Sim | Sim | — | — | — |
| `contracts.proposals.receive` | Consultar proposta disponibilizada pelo portal | Sim | Sim | — | — | — | Próprio |

### Formalização

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.formalization.prepare` | Preparar documento contratual | Sim | Sim | Sim | — | — | — |
| `contracts.formalization.generate` | Gerar documento contratual | Sim | Sim | Sim | — | — | — |
| `contracts.formalization.submit` | Encaminhar para assinatura | Sim | Sim | Sim | — | — | — |
| `contracts.formalization.signature.register` | Registrar assinatura | Sim | Sim | Sim | — | — | — |
| `contracts.formalization.signature.validate` | Validar formalização | Sim | Sim | — | — | — | — |
| `contracts.formalization.signature.reject` | Rejeitar formalização | Sim | Sim | — | — | — | — |
| `contracts.formalization.import` | Importar contrato existente | Sim | Sim | — | — | — | — |

### Ciclo de vida

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.lifecycle.negotiate` | Iniciar negociação | Sim | Sim | Sim | — | — | — |
| `contracts.lifecycle.submit` | Solicitar aprovação | Sim | Sim | Sim | — | — | — |
| `contracts.lifecycle.approve` | Aprovar contratação | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.reject` | Reprovar contratação | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.return` | Retornar para negociação | Sim | Sim | Sim | — | — | — |
| `contracts.lifecycle.activate` | Ativar contrato | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.schedule` | Programar ativação | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.suspend.request` | Solicitar suspensão | Sim | Sim | Sim | Sim | — | — |
| `contracts.lifecycle.suspend.approve` | Aprovar suspensão | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.suspend.execute` | Efetivar suspensão | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.reactivate.request` | Solicitar reativação | Sim | Sim | Sim | — | — | — |
| `contracts.lifecycle.reactivate.approve` | Aprovar reativação | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.reactivate.execute` | Efetivar reativação | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.terminate.request` | Solicitar encerramento | Sim | Sim | Sim | — | — | — |
| `contracts.lifecycle.terminate.approve` | Aprovar encerramento | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.terminate.execute` | Efetivar encerramento | Sim | Sim | — | — | — | — |
| `contracts.lifecycle.cancel` | Cancelar contratação | Sim | Sim | Sim | — | — | — |
| `contracts.lifecycle.checklist` | Registrar tarefas de encerramento | Sim | Sim | — | — | — | — |

### Comercial

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.commercial.view` | Visualizar condições comerciais | Sim | Sim | Sim | Sim | — | Próprio |
| `contracts.commercial.update` | Alterar condições em elaboração | Sim | Sim | Sim | — | — | — |
| `contracts.commercial.discount` | Conceder descontos | Sim | Sim | Sim | — | — | — |
| `contracts.commercial.discount.approve` | Aprovar descontos | Sim | Sim | — | — | — | — |
| `contracts.commercial.payment.update` | Definir condições de pagamento | Sim | Sim | Sim | — | — | — |
| `contracts.commercial.extra.update` | Definir valores adicionais | Sim | Sim | Sim | — | — | — |
| `contracts.commercial.penalty.update` | Definir multas contratuais | Sim | Sim | Sim | — | — | — |
| `contracts.commercial.penalty.waive` | Autorizar isenção de multa | Sim | Sim | — | — | — | — |
| `contracts.pricing.view` | Visualizar tabelas de preços | Sim | Sim | Sim | Sim | — | — |
| `contracts.pricing.manage` | Administrar tabelas de preços | Sim | — | Sim | — | — | — |
| `contracts.commercial.value.approve` | Aprovar alteração de valor | Sim | Sim | — | — | — | — |
| `contracts.commercial.penalty.request` | Solicitar isenção de multa | Sim | Sim | Sim | — | — | — |
| `contracts.pricing.assign` | Definir condições avulsas por cliente | Sim | Sim | Sim | — | — | — |

### Financeiro

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.financial.view` | Visualizar informações financeiras vinculadas | Sim | Sim | — | Sim | — | — |
| `contracts.financial.forecast` | Visualizar projeções financeiras | Sim | Sim | — | Sim | — | — |
| `contracts.financial.export` | Exportar informações financeiras | Sim | Sim | — | Sim | — | — |
| `financial.receivables.view` | Consultar contas a receber | Sim | Sim | — | Sim | — | — |
| `financial.receivables.create` | Criar cobrança manual | Sim | Sim | — | Sim | — | — |
| `financial.receivables.update` | Alterar cobrança permitida | Sim | Sim | — | Sim | — | — |
| `financial.receivables.cancel` | Cancelar cobrança | Sim | Sim | — | Sim | — | — |
| `financial.receipts.register` | Registrar recebimento | Sim | Sim | — | Sim | — | — |
| `financial.receipts.reverse` | Estornar recebimento | Sim | Sim | — | Sim | — | — |
| `financial.discounts.apply` | Aplicar desconto financeiro | Sim | Sim | — | Sim | — | — |
| `financial.discounts.approve` | Aprovar desconto financeiro | Sim | Sim | — | Sim | — | — |
| `financial.reports.view` | Visualizar relatórios | Sim | Sim | — | Sim | — | — |
| `financial.reports.export` | Exportar relatórios | Sim | Sim | — | Sim | — | — |
| `financial.access` | Acessar o módulo Financeiro | Sim | Sim | — | Sim | — | — |
| `financial.receipts.view` | Consultar recebimentos e comprovantes | Sim | Sim | — | Sim | — | — |
| `financial.receipts.proof` | Anexar comprovante de recebimento | Sim | Sim | — | Sim | — | — |
| `financial.dashboard.view` | Consultar o painel financeiro | Sim | Sim | — | Sim | — | — |

### Serviços

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.scope.view` | Visualizar escopo contratado | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.scope.update` | Definir escopo em elaboração | Sim | Sim | Sim | — | — | — |
| `contracts.services.view` | Visualizar serviços contratados | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.services.add` | Vincular serviço | Sim | Sim | Sim | — | — | — |
| `contracts.services.remove` | Desvincular serviço | Sim | Sim | Sim | — | — | — |
| `contracts.sla.view` | Visualizar SLA | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.sla.update` | Configurar SLA | Sim | Sim | Sim | — | — | — |
| `contracts.hours.view` | Consultar horas contratadas | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.hours.register` | Registrar horas utilizadas | Sim | — | — | — | Sim | — |
| `contracts.hours.adjust` | Ajustar horas utilizadas | Sim | Sim | — | — | — | — |
| `contracts.visits.view` | Consultar visitas contratadas | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.visits.register` | Registrar visitas realizadas | Sim | — | — | — | Sim | — |
| `contracts.visits.adjust` | Ajustar visitas realizadas | Sim | Sim | — | — | — | — |
| `contracts.extra.request` | Solicitar serviço adicional | Sim | Sim | Sim | — | Sim | — |
| `contracts.extra.approve` | Aprovar serviço adicional | Sim | Sim | — | — | — | — |
| `contracts.tickets.link` | Vincular chamado ao contrato | Sim | Sim | — | — | Sim | — |
| `contracts.tickets.view` | Consultar chamados e atendimento do SLA | Sim | Sim | Sim | Sim | Sim | — |
| `contracts.extra.view` | Consultar serviços adicionais | Sim | Sim | Sim | Sim | Sim | — |

### Equipamentos

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.assets.view` | Visualizar equipamentos cobertos | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.assets.add` | Vincular equipamento | Sim | Sim | Sim | — | — | — |
| `contracts.assets.remove` | Desvincular equipamento | Sim | Sim | Sim | — | — | — |

### Aditivos

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.amendments.list` | Listar aditivos | Sim | Sim | Sim | Sim | — | — |
| `contracts.amendments.view` | Visualizar aditivo | Sim | Sim | Sim | Sim | — | — |
| `contracts.amendments.create` | Criar aditivo | Sim | Sim | Sim | — | — | — |
| `contracts.amendments.update` | Editar aditivo em elaboração | Sim | Sim | Sim | — | — | — |
| `contracts.amendments.submit` | Solicitar aprovação | Sim | Sim | Sim | — | — | — |
| `contracts.amendments.approve` | Aprovar aditivo | Sim | Sim | — | — | — | — |
| `contracts.amendments.reject` | Reprovar aditivo | Sim | Sim | — | — | — | — |
| `contracts.amendments.sign` | Registrar formalização | Sim | Sim | Sim | — | — | — |
| `contracts.amendments.apply` | Aplicar aditivo vigente | Sim | Sim | — | — | — | — |
| `contracts.amendments.cancel` | Cancelar aditivo não efetivado | Sim | Sim | Sim | — | — | — |
| `contracts.amendments.export` | Exportar documento | Sim | Sim | Sim | — | — | — |

### Reajustes

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.adjustments.view` | Visualizar reajustes | Sim | Sim | Sim | Sim | — | — |
| `contracts.adjustments.simulate` | Simular reajuste | Sim | Sim | Sim | Sim | — | — |
| `contracts.adjustments.create` | Propor reajuste | Sim | Sim | Sim | Sim | — | — |
| `contracts.adjustments.update` | Editar reajuste pendente | Sim | Sim | Sim | Sim | — | — |
| `contracts.adjustments.submit` | Solicitar aprovação | Sim | Sim | Sim | Sim | — | — |
| `contracts.adjustments.approve` | Aprovar reajuste | Sim | Sim | — | — | — | — |
| `contracts.adjustments.reject` | Reprovar reajuste | Sim | Sim | — | — | — | — |
| `contracts.adjustments.apply` | Aplicar reajuste | Sim | Sim | — | — | — | — |
| `contracts.adjustments.cancel` | Cancelar reajuste não efetivado | Sim | Sim | Sim | Sim | — | — |

### Renovações

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.renewals.view` | Visualizar renovações | Sim | Sim | Sim | Sim | — | — |
| `contracts.renewals.create` | Iniciar renovação | Sim | Sim | Sim | — | — | — |
| `contracts.renewals.negotiate` | Negociar renovação | Sim | Sim | Sim | — | — | — |
| `contracts.renewals.update` | Alterar condições da renovação | Sim | Sim | Sim | — | — | — |
| `contracts.renewals.submit` | Solicitar aprovação | Sim | Sim | Sim | — | — | — |
| `contracts.renewals.approve` | Aprovar renovação | Sim | Sim | — | — | — | — |
| `contracts.renewals.reject` | Reprovar renovação | Sim | Sim | — | — | — | — |
| `contracts.renewals.sign` | Registrar formalização | Sim | Sim | Sim | — | — | — |
| `contracts.renewals.execute` | Efetivar renovação | Sim | Sim | — | — | — | — |
| `contracts.renewals.cancel` | Cancelar renovação pendente | Sim | Sim | Sim | — | — | — |
| `contracts.renewals.automatic.configure` | Configurar renovação automática | Sim | Sim | Sim | — | — | — |

### Documentos

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.documents.list` | Listar documentos | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.documents.view` | Visualizar documentos | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.documents.upload` | Anexar documento | Sim | Sim | Sim | Sim | — | — |
| `contracts.documents.download` | Baixar documento | Sim | Sim | Sim | Sim | Sim | Próprio |
| `contracts.documents.version` | Criar nova versão | Sim | Sim | Sim | Sim | — | — |
| `contracts.documents.delete_draft` | Excluir documento não formalizado | Sim | Sim | Sim | — | — | — |
| `contracts.documents.confidential.view` | Visualizar documentos confidenciais | Sim | Sim | — | — | — | — |
| `contracts.templates.manage` | Administrar modelos contratuais | Sim | — | — | — | — | — |

### Configurações

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `contracts.settings.view` | Visualizar configurações | Sim | — | — | — | — | — |
| `contracts.settings.update` | Alterar configurações | Sim | — | — | — | — | — |
| `contracts.types.manage` | Administrar tipos de contrato | Sim | — | — | — | — | — |
| `contracts.catalog.manage` | Administrar catálogo de serviços | Sim | — | — | — | — | — |
| `contracts.approvals.configure` | Configurar fluxos de aprovação | Sim | — | — | — | — | — |
| `contracts.notifications.configure` | Configurar notificações | Sim | — | — | — | — | — |
| `contracts.dashboard.view` | Visualizar dashboard operacional | Sim | Sim | Sim | Sim | Sim | — |
| `contracts.dashboard.financial` | Visualizar indicadores financeiros | Sim | Sim | Sim | Sim | — | — |
| `contracts.notifications.view` | Consultar avisos de vencimento | Sim | Sim | Sim | Sim | Sim | — |
| `contracts.routines.run` | Executar as rotinas vencidas sem aprovar pedidos | Sim | — | — | — | — | — |

### Clientes

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `clients.access` | Acessar o cadastro de clientes | Sim | Sim | Sim | Sim | Sim | — |
| `clients.view` | Visualizar fichas e dados cadastrais | Sim | Sim | Sim | Sim | Sim | — |
| `clients.create` | Cadastrar clientes | Sim | Sim | Sim | — | — | — |
| `clients.update` | Editar dados cadastrais e logo | Sim | Sim | Sim | — | — | — |
| `clients.units.manage` | Cadastrar e editar unidades | Sim | Sim | Sim | — | — | — |
| `clients.contacts.view` | Consultar contatos | Sim | Sim | Sim | Sim | Sim | — |
| `clients.contacts.manage` | Cadastrar e editar contatos e autorizações | Sim | Sim | Sim | — | — | — |
| `clients.notes.view` | Ler observações internas | Sim | Sim | Sim | — | — | — |
| `clients.documents.view` | Consultar e baixar documentos cadastrais | Sim | Sim | Sim | — | — | — |
| `clients.documents.upload` | Anexar documentos cadastrais | Sim | Sim | Sim | — | — | — |
| `clients.history.view` | Consultar histórico cadastral | Sim | Sim | Sim | — | — | — |
| `clients.cep` | Consultar um CEP | Sim | Sim | Sim | — | — | — |

### Operação técnica

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `operations.technical` | Operar chamados, inventário, cofre, cópias e ferramentas de rede com os limites da conta original | Sim | — | — | — | Sim | — |

### Administração de acessos

| Permissão | Operação | Administrador | Diretoria | Comercial | Financeiro | Técnico | Cliente |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `access.view` | Consultar perfis e atribuições | Sim | — | — | — | — | — |
| `access.profiles.manage` | Administrar e duplicar perfis | Sim | — | — | — | — | — |
| `access.assign` | Atribuir permissões e restringir o escopo de acesso | Sim | — | — | — | — | — |
| `access.audit` | Consultar auditoria de acessos | Sim | — | — | — | — | — |
| `access.users.manage` | Convidar e administrar outras contas | Sim | — | — | — | — | — |

## Aprovações

Em uma instalação limpa, cada operação exige uma decisão simples de uma conta com a permissão indicada. As regras por faixa de valor e percentual usam limites inclusivos. A escolha de perfis e pessoas restringe o conjunto de aprovadores. O pedido guarda uma cópia da regra utilizada. A permissão da pessoa é verificada novamente ao votar.

| Categoria | Permissão exigida |
| --- | --- |
| Contratação | `contracts.lifecycle.approve` |
| Proposta | `contracts.proposals.approve` |
| Desconto comercial | `contracts.commercial.discount.approve` |
| Alteração de valor | `contracts.commercial.value.approve` |
| Aditivo | `contracts.amendments.approve` |
| Reajuste | `contracts.adjustments.approve` |
| Suspensão | `contracts.lifecycle.suspend.approve` |
| Reativação | `contracts.lifecycle.reactivate.approve` |
| Renovação | `contracts.renewals.approve` |
| Encerramento | `contracts.lifecycle.terminate.approve` |
| Isenção de multa | `contracts.commercial.penalty.waive` |
| Serviço adicional | `contracts.extra.approve` |
| Desconto financeiro | `financial.discounts.approve` |

## Permissões adicionais de campo ou vínculo

A tabela identifica autorizações que complementam as rotas. Inclui a administração das contas preexistentes em `POST /api/users` e `PATCH /api/users/:id`.

| Permissão | Ponto de aplicação |
| --- | --- |
| `infra.links.cost` | GET e PUT /api/infra/links · mensalidade, com acesso independente ao Financeiro |
| `infra.actions.restore` | POST /api/infra/nodes/:id/jobs · restaurar versão compatível |
| `infra.actions.update` | POST /api/infra/nodes/:id/jobs · atualizar binário assinado |
| `contracts.commercial.update` | POST /api/contracts, /api/proposals e operações de edição, aditivo e renovação · valor e reajuste |
| `contracts.commercial.discount` | Mesmas gravações · desconto comercial |
| `contracts.commercial.payment.update` | Mesmas gravações · periodicidade, forma e vencimento |
| `contracts.commercial.extra.update` | Mesmas gravações · adicionais e extras |
| `contracts.commercial.penalty.update` | Mesmas gravações · multa e juros |
| `contracts.scope.update` | Mesmas gravações · escopo, vigência, horas, visitas e unidades |
| `contracts.services.add` | Mesmas gravações · inclusão de serviço |
| `contracts.services.remove` | Mesmas gravações · retirada de serviço |
| `contracts.assets.add` | Mesmas gravações · inclusão de equipamento |
| `contracts.assets.remove` | Mesmas gravações · retirada de equipamento |
| `contracts.sla.update` | Mesmas gravações · SLA geral e por serviço |
| `contracts.renewals.automatic.configure` | Mesmas gravações · autorização de renovação automática |
| `contracts.documents.confidential.view` | GET e POST /api/contracts/:id/documents e versões · confidencialidade |
| `clients.notes.view` | GET /api/workspace e GET, PUT e POST /api/companies · notas internas |
| `contracts.commercial.penalty.request` | POST /api/contracts/:id/actions/lifecycle.terminate.request · solicitar isenção |
| `contracts.proposals.receive` | GET /api/proposals e GET /api/proposals/:id · apenas propostas publicadas no portal externo |
| `contracts.notifications.view` | GET /api/contracts/options · avisos visíveis no portal |
| `access.users.manage` | POST /api/users e PATCH /api/users/:id |

## Identidade das rotinas

Não possui sessão interativa. Cada rotina confere a própria permissão e verifica novamente a vigência, os documentos e as aprovações necessárias. Nenhuma rotina vota.

- `automation.activate`
- `automation.expire`
- `automation.amendments`
- `automation.adjustments`
- `automation.renewals`
- `automation.billing`
- `automation.notify`

## Rotas e respostas observadas

As colunas 401 e 403 correspondem às requisições diretas sem sessão e com a permissão principal revogada. As chamadas de sucesso usam dados temporários em SQLite e a aplicação HTTP real. O teste automático da rota de CEP substitui apenas o serviço externo para funcionar sem internet. Retornos 404 também podem ocultar registros alheios.

### Regras comuns

- A autorização de operação técnica preserva as regras de administrador e técnico existentes. Uma conta de cliente mantém o fluxo legado de abertura, resposta, anexo e reabertura apenas nos próprios chamados. Perfis internos sem essa autorização não recebem mensagens, cofre, arquivos, endereços de rede ou relatórios técnicos.
- Ações e consultas de um contrato ou proposta exigem a visualização correspondente, além da permissão específica. O servidor confere o escopo e os estados aceitos.
- Valores e exportações comerciais respeitam a consulta comercial. Documentos confidenciais têm autorização adicional. A previsão e as cobranças vinculadas exigem permissões independentes do Financeiro.
- Operações em perfis e contas conferem os limites de quem administra. Ações financeiras são validadas sobre a cobrança e seus vínculos.

| Método e caminho | Permissão principal | Sucesso | 401 | 403 |
| --- | --- | --- | --- | --- |
| `DELETE /api/contracts/:id/documents/:fileId` | `contracts.documents.delete_draft` | 200 | Sim | Sim |
| `DELETE /api/files/:id` | `operations.technical` | 200 | Sim | Sim |
| `DELETE /api/infra/reservations/:id` | `infra.ipam.manage` | 200 | Sim | Sim |
| `GET /api/access` | `access.view` | 200 | Sim | Sim |
| `GET /api/access/audit` | `access.audit` | 200 | Sim | Sim |
| `GET /api/assistance` | `support.share` | 200 | Sim | Sim |
| `GET /api/cep/:code` | `clients.cep` | 200 | Sim | Sim |
| `GET /api/companies` | `clients.access` | 200 | Sim | Sim |
| `GET /api/companies/:id` | `clients.view` | 200 | Sim | Sim |
| `GET /api/companies/:id/contacts` | `clients.contacts.view` | 200 | Sim | Sim |
| `GET /api/companies/:id/documents` | `clients.documents.view` | 200 | Sim | Sim |
| `GET /api/companies/:id/documents/:fileId` | `clients.documents.view` | 200 | Sim | Sim |
| `GET /api/companies/:id/history` | `clients.history.view` | 200 | Sim | Sim |
| `GET /api/companies/:id/logo/:fileId` | `clients.view` | 200 | Sim | Sim |
| `GET /api/contracts` | `contracts.list` | 200 | Sim | Sim |
| `GET /api/contracts/:id` | `contracts.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/adjustments` | `contracts.adjustments.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/amendments` | `contracts.amendments.list` | 200 | Sim | Sim |
| `GET /api/contracts/:id/amendments/:changeId` | `contracts.amendments.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/assets` | `contracts.assets.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/audit` | `contracts.audit.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/commercial` | `contracts.commercial.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/documents` | `contracts.documents.list` | 200 | Sim | Sim |
| `GET /api/contracts/:id/documents/:fileId/download` | `contracts.documents.download` | 200 | Sim | Sim |
| `GET /api/contracts/:id/documents/:fileId/view` | `contracts.documents.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/extra` | `contracts.extra.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/financial` | `contracts.financial.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/financial/export` | `contracts.financial.export` | 200 | Sim | Sim |
| `GET /api/contracts/:id/forecast` | `contracts.financial.forecast` | 200 | Sim | Sim |
| `GET /api/contracts/:id/history` | `contracts.history.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/hours` | `contracts.hours.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/renewals` | `contracts.renewals.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/scope` | `contracts.scope.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/services` | `contracts.services.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/sla` | `contracts.sla.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/tickets` | `contracts.tickets.view` | 200 | Sim | Sim |
| `GET /api/contracts/:id/visits` | `contracts.visits.view` | 200 | Sim | Sim |
| `GET /api/contracts/catalog/prices` | `contracts.pricing.view` | 200 | Sim | Sim |
| `GET /api/contracts/catalog/services` | `contracts.catalog.manage` | 200 | Sim | Sim |
| `GET /api/contracts/catalog/templates` | `contracts.templates.manage` | 200 | Sim | Sim |
| `GET /api/contracts/catalog/types` | `contracts.types.manage` | 200 | Sim | Sim |
| `GET /api/contracts/dashboard` | `contracts.dashboard.view` | 200 | Sim | Sim |
| `GET /api/contracts/dashboard/financial` | `contracts.dashboard.financial` | 200 | Sim | Sim |
| `GET /api/contracts/export` | `contracts.export` | 200 | Sim | Sim |
| `GET /api/contracts/notices` | `contracts.notifications.view` | 200 | Sim | Sim |
| `GET /api/contracts/options` | `contracts.access` | 200 | Sim | Sim |
| `GET /api/contracts/routines` | `contracts.audit.view` | 200 | Sim | Sim |
| `GET /api/contracts/settings` | `contracts.settings.view` | 200 | Sim | Sim |
| `GET /api/files/:id` | `operations.technical` | 200 | Sim | Sim |
| `GET /api/financial` | `financial.access` | 200 | Sim | Sim |
| `GET /api/financial/dashboard` | `financial.dashboard.view` | 200 | Sim | Sim |
| `GET /api/financial/export` | `financial.reports.export` | 200 | Sim | Sim |
| `GET /api/financial/receipts` | `financial.receipts.view` | 200 | Sim | Sim |
| `GET /api/financial/receipts/:id/proof` | `financial.receipts.view` | 200 | Sim | Sim |
| `GET /api/financial/receivables` | `financial.receivables.view` | 200 | Sim | Sim |
| `GET /api/financial/receivables/:id` | `financial.receivables.view` | 200 | Sim | Sim |
| `GET /api/financial/reports` | `financial.reports.view` | 200 | Sim | Sim |
| `GET /api/infra/agents` | `infra.agents.view` | 200 | Sim | Sim |
| `GET /api/infra/assistance/:key/view` | `infra.support` | 200 | Sim | Sim |
| `GET /api/infra/audit` | `infra.audit` | 200 | Sim | Sim |
| `GET /api/infra/events` | `infra.events.view` | 200 | Sim | Sim |
| `GET /api/infra/installers` | `infra.agents.pair` | 200 | Sim | Sim |
| `GET /api/infra/installers/:platform` | `infra.agents.pair` | 200 | Sim | Sim |
| `GET /api/infra/jobs` | `infra.actions.view` | 200 | Sim | Sim |
| `GET /api/infra/links` | `infra.links.view` | 200 | Sim | Sim |
| `GET /api/infra/networks` | `infra.ipam.view` | 200 | Sim | Sim |
| `GET /api/infra/nodes` | `infra.devices.view` | 200 | Sim | Sim |
| `GET /api/infra/nodes/:id/assistance` | `infra.support` | 200 | Sim | Sim |
| `GET /api/infra/nodes/:id/flows` | `infra.devices.view` | 200 | Sim | Sim |
| `GET /api/infra/nodes/:id/history` | `infra.devices.view` | 200 | Sim | Sim |
| `GET /api/infra/nodes/:id/versions/:versionId` | `infra.config.view` | 200 | Sim | Sim |
| `GET /api/infra/nodes/:id/versions/:versionId/export` | `infra.config.export` | 200 | Sim | Sim |
| `GET /api/infra/overview` | `infra.access` | 200 | Sim | Sim |
| `GET /api/proposals` | `contracts.proposals.list` | 200 | Sim | Sim |
| `GET /api/proposals/:id` | `contracts.proposals.view` | 200 | Sim | Sim |
| `GET /api/proposals/:id/audit` | `contracts.audit.view` | 200 | Sim | Sim |
| `GET /api/proposals/:id/history` | `contracts.history.view` | 200 | Sim | Sim |
| `PATCH /api/designs/:id` | `operations.technical` | 200 | Sim | Sim |
| `PATCH /api/tasks/:id` | `operations.technical` | 200 | Sim | Sim |
| `PATCH /api/tickets/:id` | `operations.technical` | 200 | Sim | Sim |
| `PATCH /api/users/:id` | `access.users.manage` | 200 | Sim | Sim |
| `POST /api/access/profiles` | `access.profiles.manage` | 201 | Sim | Sim |
| `POST /api/assets` | `operations.technical` | 201 | Sim | Sim |
| `POST /api/assets/:id/files` | `operations.technical` | 201 | Sim | Sim |
| `POST /api/assets/:id/vault/view` | `operations.technical` | 200 | Sim | Sim |
| `POST /api/assistance/:key/decision` | `support.share` | 201 | Sim | Sim |
| `POST /api/assistance/:key/frame` | `support.share` | 200 | Sim | Sim |
| `POST /api/companies` | `clients.create` | 201 | Sim | Sim |
| `POST /api/companies/:id/contacts` | `clients.contacts.manage` | 201 | Sim | Sim |
| `POST /api/companies/:id/documents` | `clients.documents.upload` | 201 | Sim | Sim |
| `POST /api/companies/:id/logo` | `clients.update` | 201 | Sim | Sim |
| `POST /api/companies/:id/units` | `clients.units.manage` | 201 | Sim | Sim |
| `POST /api/contracts` | `contracts.create` | 201 | Sim | Sim |
| `POST /api/contracts/:id/actions/adjustments.apply` | `contracts.adjustments.apply` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/adjustments.approve` | `contracts.adjustments.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/adjustments.cancel` | `contracts.adjustments.cancel` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/adjustments.create` | `contracts.adjustments.create` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/adjustments.reject` | `contracts.adjustments.reject` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/adjustments.simulate` | `contracts.adjustments.simulate` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/adjustments.submit` | `contracts.adjustments.submit` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/adjustments.update` | `contracts.adjustments.update` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.apply` | `contracts.amendments.apply` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.approve` | `contracts.amendments.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.cancel` | `contracts.amendments.cancel` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.create` | `contracts.amendments.create` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.export` | `contracts.amendments.export` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.reject` | `contracts.amendments.reject` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.sign` | `contracts.amendments.sign` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.submit` | `contracts.amendments.submit` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/amendments.update` | `contracts.amendments.update` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/commercial.discount.approve` | `contracts.commercial.discount.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/commercial.penalty.waive` | `contracts.commercial.penalty.waive` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/commercial.value.approve` | `contracts.commercial.value.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/delete_draft` | `contracts.delete_draft` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/duplicate` | `contracts.duplicate` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/extra.approve` | `contracts.extra.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/extra.request` | `contracts.extra.request` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/formalization.generate` | `contracts.formalization.generate` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/formalization.import` | `contracts.formalization.import` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/formalization.prepare` | `contracts.formalization.prepare` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/formalization.signature.register` | `contracts.formalization.signature.register` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/formalization.signature.reject` | `contracts.formalization.signature.reject` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/formalization.signature.validate` | `contracts.formalization.signature.validate` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/formalization.submit` | `contracts.formalization.submit` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/hours.adjust` | `contracts.hours.adjust` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/hours.register` | `contracts.hours.register` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.activate` | `contracts.lifecycle.activate` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.approve` | `contracts.lifecycle.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.cancel` | `contracts.lifecycle.cancel` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.checklist` | `contracts.lifecycle.checklist` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.negotiate` | `contracts.lifecycle.negotiate` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.reactivate.approve` | `contracts.lifecycle.reactivate.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.reactivate.execute` | `contracts.lifecycle.reactivate.execute` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.reactivate.request` | `contracts.lifecycle.reactivate.request` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.reject` | `contracts.lifecycle.reject` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.return` | `contracts.lifecycle.return` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.schedule` | `contracts.lifecycle.schedule` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.submit` | `contracts.lifecycle.submit` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.suspend.approve` | `contracts.lifecycle.suspend.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.suspend.execute` | `contracts.lifecycle.suspend.execute` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.suspend.request` | `contracts.lifecycle.suspend.request` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.terminate.approve` | `contracts.lifecycle.terminate.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.terminate.execute` | `contracts.lifecycle.terminate.execute` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/lifecycle.terminate.request` | `contracts.lifecycle.terminate.request` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.approve` | `contracts.renewals.approve` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.cancel` | `contracts.renewals.cancel` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.create` | `contracts.renewals.create` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.execute` | `contracts.renewals.execute` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.negotiate` | `contracts.renewals.negotiate` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.reject` | `contracts.renewals.reject` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.sign` | `contracts.renewals.sign` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.submit` | `contracts.renewals.submit` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/renewals.update` | `contracts.renewals.update` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/tickets.link` | `contracts.tickets.link` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/update_draft` | `contracts.update_draft` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/visits.adjust` | `contracts.visits.adjust` | 200 | Sim | Sim |
| `POST /api/contracts/:id/actions/visits.register` | `contracts.visits.register` | 200 | Sim | Sim |
| `POST /api/contracts/:id/documents` | `contracts.documents.upload` | 201 | Sim | Sim |
| `POST /api/contracts/:id/documents/:fileId/versions` | `contracts.documents.version` | 201 | Sim | Sim |
| `POST /api/contracts/catalog/prices` | `contracts.pricing.manage` | 201 | Sim | Sim |
| `POST /api/contracts/catalog/services` | `contracts.catalog.manage` | 201 | Sim | Sim |
| `POST /api/contracts/catalog/templates` | `contracts.templates.manage` | 201 | Sim | Sim |
| `POST /api/contracts/catalog/types` | `contracts.types.manage` | 201 | Sim | Sim |
| `POST /api/contracts/run` | `contracts.routines.run` | 200 | Sim | Sim |
| `POST /api/designs` | `operations.technical` | 201 | Sim | Sim |
| `POST /api/financial/receipts/:id/proof` | `financial.receipts.proof` | 201 | Sim | Sim |
| `POST /api/financial/receipts/:id/reverse` | `financial.receipts.reverse` | 201 | Sim | Sim |
| `POST /api/financial/receivables` | `financial.receivables.create` | 201 | Sim | Sim |
| `POST /api/financial/receivables/:id/cancel` | `financial.receivables.cancel` | 201 | Sim | Sim |
| `POST /api/financial/receivables/:id/discounts` | `financial.discounts.apply` | 201 | Sim | Sim |
| `POST /api/financial/receivables/:id/discounts/decision` | `financial.discounts.approve` | 201 | Sim | Sim |
| `POST /api/financial/receivables/:id/receipts` | `financial.receipts.register` | 201 | Sim | Sim |
| `POST /api/infra/agents` | `infra.agents.pair` | 201 | Sim | Sim |
| `POST /api/infra/agents/:id/revoke` | `infra.agents.revoke` | 201 | Sim | Sim |
| `POST /api/infra/assistance/:key/stop` | `infra.support` | 201 | Sim | Sim |
| `POST /api/infra/incidents/:id/decision` | `infra.events.manage` | 201 | Sim | Sim |
| `POST /api/infra/incidents/:id/ticket` | `infra.events.ticket` | 201 | Sim | Sim |
| `POST /api/infra/jobs/:id/decision` | `infra.actions.approve` | 201 | Sim | Sim |
| `POST /api/infra/jobs/:id/stop` | `infra.actions.stop` | 201 | Sim | Sim |
| `POST /api/infra/networks` | `infra.ipam.manage` | 201 | Sim | Sim |
| `POST /api/infra/networks/:id/reservations` | `infra.ipam.manage` | 201 | Sim | Sim |
| `POST /api/infra/nodes/:id/assistance` | `infra.support` | 201 | Sim | Sim |
| `POST /api/infra/nodes/:id/credentials/:secretId/permit` | `infra.secrets.use` | 201 | Sim | Sim |
| `POST /api/infra/nodes/:id/credentials/:secretId/revoke` | `infra.secrets.manage` | 201 | Sim | Sim |
| `POST /api/infra/nodes/:id/diagnostics` | `infra.diagnostics` | 200 | Sim | Sim |
| `POST /api/infra/nodes/:id/jobs` | `infra.actions.plan` | 201 | Sim | Sim |
| `POST /api/infra/reports` | `infra.reports` | 200 | Sim | Sim |
| `POST /api/infra/updates` | `infra.actions.update` | 201 | Sim | Sim |
| `POST /api/lab/summary` | `operations.technical` | 200 | Sim | Sim |
| `POST /api/messages/:id/attachment` | `operations.technical` | 201 | Sim | Sim |
| `POST /api/proposals` | `contracts.proposals.create` | 201 | Sim | Sim |
| `POST /api/proposals/:id/actions/commercial.discount.approve` | `contracts.commercial.discount.approve` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/commercial.value.approve` | `contracts.commercial.value.approve` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.approve` | `contracts.proposals.approve` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.cancel` | `contracts.proposals.cancel` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.convert` | `contracts.proposals.convert` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.export` | `contracts.proposals.export` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.negotiate` | `contracts.proposals.negotiate` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.reject` | `contracts.proposals.reject` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.return` | `contracts.proposals.return` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.send` | `contracts.proposals.send` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.submit` | `contracts.proposals.submit` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.update` | `contracts.proposals.update` | 200 | Sim | Sim |
| `POST /api/proposals/:id/actions/proposals.version` | `contracts.proposals.version` | 200 | Sim | Sim |
| `POST /api/reports` | `operations.technical` | 201 | Sim | Sim |
| `POST /api/tasks` | `operations.technical` | 201 | Sim | Sim |
| `POST /api/tickets` | `operations.technical` | 201 | Sim | Sim |
| `POST /api/tickets/:id/messages` | `operations.technical` | 201 | Sim | Sim |
| `POST /api/users` | `access.users.manage` | 201 | Sim | Sim |
| `PUT /api/access/profiles/:id` | `access.profiles.manage` | 200 | Sim | Sim |
| `PUT /api/access/users/:id` | `access.assign` | 200 | Sim | Sim |
| `PUT /api/assets/:id` | `operations.technical` | 200 | Sim | Sim |
| `PUT /api/assets/:id/vault` | `operations.technical` | 200 | Sim | Sim |
| `PUT /api/companies/:id` | `clients.update` | 200 | Sim | Sim |
| `PUT /api/companies/:id/contacts/:contactId` | `clients.contacts.manage` | 200 | Sim | Sim |
| `PUT /api/contracts/catalog/prices/:id` | `contracts.pricing.manage` | 200 | Sim | Sim |
| `PUT /api/contracts/catalog/services/:id` | `contracts.catalog.manage` | 200 | Sim | Sim |
| `PUT /api/contracts/catalog/templates/:id` | `contracts.templates.manage` | 200 | Sim | Sim |
| `PUT /api/contracts/catalog/types/:id` | `contracts.types.manage` | 200 | Sim | Sim |
| `PUT /api/contracts/settings/approvals` | `contracts.approvals.configure` | 200 | Sim | Sim |
| `PUT /api/contracts/settings/base` | `contracts.settings.update` | 200 | Sim | Sim |
| `PUT /api/contracts/settings/notices` | `contracts.notifications.configure` | 200 | Sim | Sim |
| `PUT /api/contracts/spot/:companyId` | `contracts.pricing.assign` | 200 | Sim | Sim |
| `PUT /api/financial/receivables/:id` | `financial.receivables.update` | 200 | Sim | Sim |
| `PUT /api/infra/agents/:id/policy` | `infra.agents.policy` | 200 | Sim | Sim |
| `PUT /api/infra/links/:id` | `infra.links.manage` | 200 | Sim | Sim |
| `PUT /api/infra/nodes/:id/asset` | `infra.devices.link` | 200 | Sim | Sim |
| `PUT /api/infra/nodes/:id/credentials` | `infra.secrets.manage` | 200 | Sim | Sim |
| `PUT /api/infra/nodes/:id/topology` | `infra.devices.map` | 200 | Sim | Sim |
| `PUT /api/units/:id` | `clients.units.manage` | 200 | Sim | Sim |
