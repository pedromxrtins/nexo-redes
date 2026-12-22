# Nexo 3.0.0 · Evidências de bancada

22/12/2026 · [Aceite das 28 metas](ACEITE-INFRAESTRUTURA.md) · [Matriz de permissões](MATRIZ-DE-PERMISSOES.md) · [Guia do agente](AGENTE.md)

A execução de `npm run verify` compilou o portal e passou nos 80 cenários do servidor e nos 28 cenários do navegador, sem falhas ou cenários ignorados. As durações abaixo são as registradas pelos executores, arredondadas para milissegundos. O conjunto de 108 cenários exclui os testes adicionais do agente, do piloto, da carga e do modelo local.

## Ensaios adicionais

| Implementação do ensaio | Observação |
| --- | --- |
| [Agente e fila](../tests/agent-e2e.ts) | 30 minutos reais de indisponibilidade simulada com 30 reinícios e 30 lotes recuperados sem repetição. Os testes curtos posteriores verificaram também a interrupção após download e a segunda autorização, pelo portal e por uma pasta local. |
| [Supervisor do ZIP](../tests/agent-service.ts) | Windows x64, 304,416 s de ensaio. Detecção em 194,820 s a partir do último sinal. Sete lotes em espera, recuperação observada em 49,117 s após reconexão e nove amostras únicas. A revogação interrompeu o supervisor. |
| [Piloto](../tests/pilot-e2e.ts) | Dois cenários aprovados. O primeiro mediu dois links em loopback e consultou uma API RouterOS simulada. Testou falha, atendimento, reversão, restauração, mudança externa, endpoint e validação de backup. O segundo confirmou o [transporte HTTPS](../agent/portal_test.go) em proxy de teste com confiança restrita ao processo. |
| [Carga e retenção](../scripts/benchmark-infra.ts) | 92.160 medições, 2.880 envios, 96 consultas conjuntas da central e 20 do histórico de quatro links. O reenvio não acrescentou amostra, a cobrança permaneceu inalterada e a limpeza eliminou as amostras fora da retenção. |
| [IA local](../scripts/check-ai.ts) | A instância local do Ollama retornou uma das verificações permitidas. O teste usou fatos de bancada e conferiu a citação da evidência. |
| [Relatórios](../server/infra/report.ts) | Arquivos DOCX e PDF dos dois escopos gerados na API e baixados pelo navegador. O ensaio de servidor conferiu o conteúdo e a separação por unidade e provedor. |

## ZIPs de instalação

Os arquivos contêm o binário, instaladores e instruções, modelos de configuração, licenças e `SHA256SUMS`. Os resumos abaixo correspondem aos ZIPs entregues. Um novo empacotamento pode produzir valores diferentes com outro compilador. O portal valida o pacote publicado contra o índice a cada download.

| Plataforma | Bytes | SHA-256 |
| --- | ---: | --- |
| windows-amd64 | 3.606.818 | `eea8c2feef71580714ec0ab63e9c3245a74d164e28cff0e43645dd378f44fdab` |
| windows-arm64 | 3.205.327 | `bddc474ad878421791f1964bae6ba4c310857f4be2631145055b4ab7cf390385` |
| linux-amd64 | 3.510.400 | `29af8ae8a441ffbaae3abda0108689f59c0b890047210605f0471409821005c1` |
| linux-arm64 | 3.149.536 | `fe3caccae9ff9a769d7e1c023fee97028f886be749896872a9ddf3c83e7cef68` |

## Agente Go

Go 1.27.5, CGO desativado. A tabela lista testes de nível superior, sem contar subtestes novamente. Windows x64 teve 17 aprovações e cobertura de 64,6% das instruções. Linux x64 e ARM64 tiveram 15 aprovações cada, em contêineres isolados. A validação em Windows ARM64 foi de compilação e integridade.

| ID | Teste | Windows x64 | Linux x64 | Linux ARM64 |
| --- | --- | --- | --- | --- |
| G01 | [TestRouterApprovalRollbackRestore](../agent/actions_test.go) | Passou | Passou | Passou |
| G02 | [TestProfileConstraints](../agent/actions_test.go) | Passou | Passou | Passou |
| G03 | [TestRedfishAssetTag](../agent/actions_test.go) | Passou | Passou | Passou |
| G04 | [TestSignedUpdatesAndRecovery](../agent/actions_test.go) | Passou | Passou | Passou |
| G05 | [TestQueueLimitAndAuthentication](../agent/actions_test.go) | Passou | Passou | Passou |
| G06 | [TestInventoryAndIsolation](../agent/collect_test.go) | Passou | Passou | Passou |
| G07 | [TestHealthAndBoundSources](../agent/collect_test.go) | Passou | Passou | Passou |
| G08 | [TestUPSAndSwitch](../agent/collect_test.go) | Passou | Passou | Passou |
| G09 | [TestFiberMissingVersusLOS](../agent/collect_test.go) | Passou | Passou | Passou |
| G10 | [TestBackupAndFlowRetention](../agent/collect_test.go) | Passou | Passou | Passou |
| G11 | [TestControllers](../agent/collect_test.go) | Passou | Passou | Passou |
| G12 | [TestOptionalEndpointReport](../agent/endpoint_test.go) | Passou | Passou | Passou |
| G13 | [TestIsolatedBackupRehearsal](../agent/maintenance_test.go) | Passou | Passou | Passou |
| G14 | [TestEndpointRestartAndInventory](../agent/protocol_test.go) | Passou | Passou | Passou |
| G15 | [TestWindowsServiceLifecycle](../agent/service_windows_test.go) | Passou | Específico do Windows | Específico do Windows |
| G16 | [TestWindowsServiceStatePermissions](../agent/service_windows_test.go) | Passou | Específico do Windows | Específico do Windows |
| G17 | [TestSettingsAndPrivateFolder](../agent/settings_test.go) | Passou | Passou | Passou |

## Servidor e banco de dados

Node.js 24.18.0 no Windows x64. A matriz registrou sucesso HTTP, recusa sem sessão e recusa sem a permissão principal nas 230 rotas do controle granular. O transporte dos agentes possui testes próprios de autenticação por instalação.

| ID | Arquivo | Cenário aprovado | Duração |
| --- | --- | --- | ---: |
| S01 | [access](../tests/access.test.ts) | matriz completa de permissões e negação direta em todas as rotas comerciais | 1744 ms |
| S02 | [access](../tests/access.test.ts) | filtro de campos, exportações, documentos e portal externo sem vazamento de preço ou cadastro | 386 ms |
| S03 | [access](../tests/access.test.ts) | perfil personalizado, conta sem novo login, escopo de filial, revogação e prevenção de escalada | 481 ms |
| S04 | [access](../tests/access.test.ts) | aprovações por faixa, justificativa obrigatória, segregação, voto único e ordem dos responsáveis | 346 ms |
| S05 | [access](../tests/access.test.ts) | permissões de campos sensíveis são exigidas ao criar ou editar por API | 346 ms |
| S06 | [access](../tests/access.test.ts) | execução automática não aprova pendências nem opera sem a permissão de serviço | 248 ms |
| S07 | [archive](../tests/archive.test.ts) | a base privada restaurada exige novo login e mantém os vínculos e o cofre | 1934 ms |
| S08 | [archive](../tests/archive.test.ts) | cópia portátil, restauração isolada, vínculos, senha errada e corrupção acidental | 902 ms |
| S09 | [clients](../tests/clients.test.ts) | cadastro independente, múltiplas unidades, contatos, documentos, logo e autorização de chamado | 1201 ms |
| S10 | [clients](../tests/clients.test.ts) | CEP valida oito dígitos, trata ausência e retorna endereço com campos mapeados | 1 ms |
| S11 | [clients](../tests/clients.test.ts) | condições avulsas aceitam tabela padrão ou própria sem recorrência | 214 ms |
| S12 | [continuity](../tests/continuity.test.ts) | cliente, unidade, prazo e gravidade restringem as consultas antes da paginação | 412 ms |
| S13 | [continuity](../tests/continuity.test.ts) | chamado automático acompanha o contrato e o SLA sem gerar efeitos financeiros | 392 ms |
| S14 | [continuity](../tests/continuity.test.ts) | cópia e restauração conservam medições e versões e invalidam vínculos de execução antigos | 725 ms |
| S15 | [contracts](../tests/contracts.test.ts) | proposta versionada, negociação, aprovação, publicação, conversão, formalização e ativação | 979 ms |
| S16 | [contracts](../tests/contracts.test.ts) | contratação manual, rejeição, revisão, importação, cópia e cancelamento antes do início | 476 ms |
| S17 | [contracts](../tests/contracts.test.ts) | ativação programada, renovação automática, limites da vigência e idempotência das rotinas | 280 ms |
| S18 | [contracts](../tests/contracts.test.ts) | operação, SLA, limites, extras, aditivo, reajuste, suspensão, reativação e encerramento | 859 ms |
| S19 | [contracts](../tests/contracts.test.ts) | renovação negociada e assinada mantém os dois períodos do contrato | 249 ms |
| S20 | [contracts](../tests/contracts.test.ts) | mudança de valor em negociação exige decisão separada e preserva o aprovador principal | 325 ms |
| S21 | [contracts](../tests/contracts.test.ts) | o valor negociado preserva os centavos, mostra o impacto e não fixa um índice para o ano seguinte | 239 ms |
| S22 | [endpoints](../tests/endpoints.test.ts) | API cadastral, configurações, CEP e ciclo de atualização dos quatro catálogos | 658 ms |
| S23 | [endpoints](../tests/endpoints.test.ts) | anexos, novas versões, histórico e permissões de consulta dos recursos vinculados | 525 ms |
| S24 | [endpoints](../tests/endpoints.test.ts) | reprovação, cancelamento e efetivação manual após virada do período | 544 ms |
| S25 | [financial](../tests/financial.test.ts) | conta manual, desconto condicionado, pagamento parcial, comprovante, quitação, estorno e cancelamento | 610 ms |
| S26 | [financial](../tests/financial.test.ts) | vigência, cobrança em centavos, periodicidade, vencimento, projeção e preservação de pagamentos | 234 ms |
| S27 | [financial](../tests/financial.test.ts) | suspensão com cobrança manter, sem apagar o histórico | 186 ms |
| S28 | [financial](../tests/financial.test.ts) | suspensão com cobrança interromper, sem apagar o histórico | 199 ms |
| S29 | [financial](../tests/financial.test.ts) | suspensão com cobrança proporcional, sem apagar o histórico | 195 ms |
| S30 | [lab](../tests/lab.test.ts) | o modo local exclui modelos remotos e escolhe um modelo de texto instalado | 2 ms |
| S31 | [lab](../tests/lab.test.ts) | exportação parcial, entradas desativadas, rotas automáticas e medição de campo | 2 ms |
| S32 | [lab](../tests/lab.test.ts) | configuração de bancada, limites de suporte e mudanças de modo | 5 ms |
| S33 | [lab](../tests/lab.test.ts) | histórico de propostas e parecer, permissões e bloqueio da IA por padrão | 299 ms |
| S34 | [lab](../tests/lab.test.ts) | integração de IA transmite somente medições e contadores para o Ollama local | 65 ms |
| S35 | [lab](../tests/lab.test.ts) | o parecer mantém as medições corretas e recusa respostas livres ou incompatíveis | 1 ms |
| S36 | [lab](../tests/lab.test.ts) | locações são opcionais e exclusivas do administrador, com agenda e vistoria | 175 ms |
| S37 | [launcher](../tests/launcher.test.ts) | portal local encerra e reabre na mesma pasta preservando os dados | 3850 ms |
| S38 | [migration](../tests/migration.test.ts) | migração aditiva do esquema 2 preserva vínculos, endereços, sessão, chamados e equipamento existentes | 163 ms |
| S39 | [migration](../tests/migration.test.ts) | restauração comercial conserva PDF e comprovante, perfis, eventos, valores e recorrência sem duplicação | 723 ms |
| S40 | [migration](../tests/migration.test.ts) | migração do esquema 3 concede o novo módulo aos perfis originais sem promover cópias ou substituir restrições | 53 ms |
| S41 | [monitoring](../tests/monitoring.test.ts) | agente com identidade de uso único, assinatura, rejeição de repetição, isolamento e revogação | 511 ms |
| S42 | [monitoring](../tests/monitoring.test.ts) | a fila preserva o horário original, sincroniza uma vez e separa medições atrasadas de falhas atuais | 403 ms |
| S43 | [monitoring](../tests/monitoring.test.ts) | trinta dependências confirmadas formam um único incidente com abertura controlada de chamado | 650 ms |
| S44 | [monitoring](../tests/monitoring.test.ts) | identidades e IPs repetidos ficam isolados na unidade, inclusive na reserva e no inventário | 375 ms |
| S45 | [monitoring](../tests/monitoring.test.ts) | credencial de coleta tem validade e finalidade, uso único pelo agente, rotação, revogação e logs limpos | 269 ms |
| S46 | [monitoring](../tests/monitoring.test.ts) | perda de sinal só é correlacionada com nobreak recente em outra instalação da mesma unidade | 352 ms |
| S47 | [operations](../tests/operations.test.ts) | intervenção exige versão e aprovação independente, restringe o executor, registra interrupção, reversão e vencimento | 824 ms |
| S48 | [operations](../tests/operations.test.ts) | a autorização de uma atualização não concede ação em outra instalação nem sobrevive à pausa | 260 ms |
| S49 | [operations](../tests/operations.test.ts) | links, contingência comprovada, lacunas de SLA, prioridade local e relatórios segregados | 460 ms |
| S50 | [operations](../tests/operations.test.ts) | metadados de tráfego separam VLAN e endereço, respeitam o tempo de retenção e a revogação de acesso | 209 ms |
| S51 | [operations](../tests/operations.test.ts) | o portal só entrega o pacote publicado e íntegro ao instalador autorizado | 125 ms |
| S52 | [operations](../tests/operations.test.ts) | revisão de rotas, prioridades, VLANs e mudanças só aparece para o perfil autorizado e na leitura completa | 182 ms |
| S53 | [operations](../tests/operations.test.ts) | grupo piloto atomiza propostas por instalação, recusa mistura de empresas e requer aprovação individual | 340 ms |
| S54 | [operations](../tests/operations.test.ts) | pacote de atualização exige plataforma original, entrega efetiva, agente e versão autorizados | 376 ms |
| S55 | [origin](../tests/origin.test.ts) | o acesso via proxy exige domínio HTTPS explícito no portal e cookie seguro | 515 ms |
| S56 | [origin](../tests/origin.test.ts) | somente a conta local nasce com a senha inicial e a troca encerra outras sessões | 2322 ms |
| S57 | [portal](../tests/portal.test.ts) | visibilidade por empresa, unidade e solicitante inclui vínculos, notas e arquivos | 526 ms |
| S58 | [portal](../tests/portal.test.ts) | fluxo completo de atendimento, anexo privado, solução e reabertura pelo cliente | 369 ms |
| S59 | [portal](../tests/portal.test.ts) | cofre, histórico, versões criptografadas, pendência independente e retenção | 543 ms |
| S60 | [portal](../tests/portal.test.ts) | portal isolado com ativação, segundo fator, expiração, escopo e revogação imediata | 2222 ms |
| S61 | [portal](../tests/portal.test.ts) | redefinição preserva empresas e perda de acesso transfere apenas os atendimentos afetados | 538 ms |
| S62 | [portal](../tests/portal.test.ts) | HTTP recusa chamadas alheias ao portal e separa conteúdo ativo de downloads | 478 ms |
| S63 | [safeguards](../tests/safeguards.test.ts) | SLA próprio por serviço e somente serviços mantidos durante a suspensão | 408 ms |
| S64 | [safeguards](../tests/safeguards.test.ts) | alteração de escopo revoga a leitura e transfere o trabalho aberto sem encerrar a sessão | 261 ms |
| S65 | [safeguards](../tests/safeguards.test.ts) | controle dos campos de cadastro, do último administrador e do registro de convites | 173 ms |
| S66 | [safeguards](../tests/safeguards.test.ts) | publicação exige destinatário habilitado e o sino acompanha devolução e escopo | 387 ms |
| S67 | [safeguards](../tests/safeguards.test.ts) | auditoria e histórico respeitam documentos confidenciais, cobranças e campos independentes | 235 ms |
| S68 | [safeguards](../tests/safeguards.test.ts) | aditivo com troca de unidades isola os documentos, lançamentos e versões anteriores | 293 ms |
| S69 | [safeguards](../tests/safeguards.test.ts) | a fila reavalia o contrato no mesmo dia, evita aplicação concorrente e conserva o preço cobrado | 292 ms |
| S70 | [safeguards](../tests/safeguards.test.ts) | previsão distingue início programado, reajuste com aprovação completa e cobrança cancelada | 317 ms |
| S71 | [safeguards](../tests/safeguards.test.ts) | retomada no meio do ciclo · Interromper | 244 ms |
| S72 | [safeguards](../tests/safeguards.test.ts) | retomada no meio do ciclo · Proporcional | 255 ms |
| S73 | [safeguards](../tests/safeguards.test.ts) | retomada no meio do ciclo · Manter | 261 ms |
| S74 | [safeguards](../tests/safeguards.test.ts) | decisões do painel seguem alçada, solicitação, aprovação sequencial e revogação | 316 ms |
| S75 | [safeguards](../tests/safeguards.test.ts) | representante de matriz e filial exige concessão explícita sem ampliar chamados ou inventário | 477 ms |
| S76 | [safeguards](../tests/safeguards.test.ts) | convite direto do Financeiro isola conversas, arquivos, cofre e ferramentas até concessão explícita | 190 ms |
| S77 | [safeguards](../tests/safeguards.test.ts) | retirar a própria operação técnica transfere chamados e tarefas para outro administrador habilitado | 195 ms |
| S78 | [safeguards](../tests/safeguards.test.ts) | contratos simultâneos mantêm franquias independentes e o plano ilimitado só acumula consumo | 324 ms |
| S79 | [safeguards](../tests/safeguards.test.ts) | ativação programada revalida o cliente e retoma no mesmo dia após regularização | 216 ms |
| S80 | [support](../tests/support.test.ts) | assistência visual exige consentimento, sessão, perfil, unidade e encerramento dos dois lados | 605 ms |

## Portal no navegador

O Playwright executou 28 cenários em 29,3 segundos. As verificações automatizadas de acessibilidade e largura cobrem as telas exercitadas nos cenários.

| ID | Arquivo | Cenário aprovado | Duração |
| --- | --- | --- | ---: |
| N01 | [app](../tests/browser/app.spec.ts#L8) | chamado pelo celular, atendimento, nota, anexo e retorno | 1800 ms |
| N02 | [business](../tests/browser/business.spec.ts#L53) | proposta até o pagamento parcial, estorno, desconto, quitação e navegação pelo cadastro | 4900 ms |
| N03 | [app](../tests/browser/app.spec.ts#L80) | cadastro de empresa e roteador, pendências, cópias e busca | 1500 ms |
| N04 | [app](../tests/browser/app.spec.ts#L132) | segunda visita com IP repetido, cofre, histórico e cópia da empresa certa | 716 ms |
| N05 | [app](../tests/browser/app.spec.ts#L167) | instalação limpa, primeiro login, troca da senha, autenticador e convite para cliente | 4200 ms |
| N06 | [business](../tests/browser/business.spec.ts#L163) | técnico e cliente com escopo limitado, saldos e ações no contrato em execução | 897 ms |
| N07 | [business](../tests/browser/business.spec.ts#L198) | aditivo, simulação, reajuste, suspensão, retorno e encerramento pelo navegador | 4800 ms |
| N08 | [infra](../tests/browser/infra.spec.ts#L171) | instalação por código único, recebimento de sinal, política e revogação | 1300 ms |
| N09 | [infra](../tests/browser/infra.spec.ts#L211) | central, gráficos de links, diagnóstico, consulta de falha e chamado | 1500 ms |
| N10 | [business](../tests/browser/business.spec.ts#L285) | fichas, painéis e permissões cabem no celular e passam nas verificações de acessibilidade | 2400 ms |
| N11 | [infra](../tests/browser/infra.spec.ts#L243) | inventário, conexão confirmada, mapa, cofre, versões, sub-rede e reserva | 1800 ms |
| N12 | [infra](../tests/browser/infra.spec.ts#L285) | tarefas autorizadas e exportação de relatórios Word e PDF pelo painel | 7000 ms |
| N13 | [business](../tests/browser/business.spec.ts#L322) | cadastro PF sem contratação, contato, tabela de preço e atendimento avulso com aprovação prévia | 2000 ms |
| N14 | [business](../tests/browser/business.spec.ts#L401) | duplicação de perfil, exceções individuais, escopo e regra de aprovação por faixa | 1300 ms |
| N15 | [business](../tests/browser/business.spec.ts#L460) | instalação limpa com login inicial, primeiro cadastro, catálogo, contrato importado e quitação | 2200 ms |
| N16 | [business](../tests/browser/business.spec.ts#L538) | perda da consulta comercial fecha o formulário aberto e retira os valores sem novo login | 344 ms |
| N17 | [business](../tests/browser/business.spec.ts#L568) | o cliente encontra no sino a proposta enviada e consulta apenas a versão publicada | 522 ms |
| N18 | [business](../tests/browser/business.spec.ts#L589) | convite pelo perfil financeiro e consulta sem acesso ao atendimento técnico | 828 ms |
| N19 | [infra](../tests/browser/infra.spec.ts#L350) | uso móvel, limites por função e remoção de acesso em sessão aberta | 1100 ms |
| N20 | [tools](../tests/browser/tools.spec.ts#L7) | diagnóstico revisto, proposta de duas WANs e controle da bancada | 1100 ms |
| N21 | [infra](../tests/browser/infra.spec.ts#L385) | assistência visual com janela sintética, consentimento e parada pelo participante | 3800 ms |
| N22 | [tools](../tests/browser/tools.spec.ts#L76) | kit, reserva, conflito de datas, retirada e vistoria de devolução | 1200 ms |
| N23 | [tools](../tests/browser/tools.spec.ts#L116) | navegação, atalhos e uso em tela pequena sem transbordar | 2100 ms |
| N24 | [tools](../tests/browser/tools.spec.ts#L163) | acessibilidade automatizada do painel, da fila, do atendimento e da janela de cadastro | 1700 ms |
| N25 | [infra](../tests/browser/infra.spec.ts#L445) | assistente gera configurações locais de rede e endpoint sem credenciais | 953 ms |
| N26 | [infra](../tests/browser/infra.spec.ts#L513) | grupo piloto mostra versões e exige outro aprovador em cada instalação | 1100 ms |
| N27 | [tools](../tests/browser/tools.spec.ts#L194) | primeiro uso acessível encaminha ao cliente e depois à ficha de equipamento | 1800 ms |
| N28 | [infra](../tests/browser/infra.spec.ts#L551) | instaladores por plataforma entregam os bytes publicados ou informam a ausência do pacote | 960 ms |
