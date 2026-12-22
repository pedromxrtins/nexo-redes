# Nexo TechPF · Planejamento de infraestrutura

Proposta de evolução do Nexo 2.0 · 22/12/2026 · Metas 03 a 30

> Este documento conserva os critérios definidos para a evolução da versão 2.0. Para a implementação da versão 3.0, consulte o [quadro de aceite por meta](ACEITE-INFRAESTRUTURA.md) e o [guia do agente](AGENTE.md).

## Objetivo

Permitir que a TechPF acompanhe a infraestrutura de cada cliente, detecte incidentes, explique a causa provável com evidências e execute correções autorizadas com possibilidade de recuperação. O técnico deve conseguir partir de um alerta, consultar o equipamento, verificar a cobertura contratual e registrar a solução no mesmo atendimento.

O ponto de partida é o [Nexo 2.0](GESTAO.md). Reutilizar clientes, unidades, inventário, cofre, chamados, contratos, financeiro, auditoria e [permissões](MATRIZ-DE-PERMISSOES.md). Na versão 2.0 o diagnóstico usava dados fornecidos pelo técnico e o configurador preparava uma proposta para bancada.

## Primeira entrega utilizável

Em uma unidade piloto autorizada, acompanhar um MikroTik com dois provedores. Quando o principal falhar, o painel deve informar o link afetado, se a unidade continua navegando pelo secundário e quais medições sustentam a conclusão. Criar um único chamado conforme a política do cliente, acompanhar a recuperação e gerar um histórico para o provedor.

Começar em bancada com duas unidades isoladas, inclusive com endereços locais iguais. Depois, operar em uma unidade real em modo de leitura. A abertura de chamados começa em modo de prévia até o técnico validar a qualidade dos alertas.

## Arquitetura proposta

- **Portal web** — acrescentar Agentes, Monitoramento, Topologia e Eventos à navegação existente. Da ficha do cliente, abrir os registros de origem sem replicar cadastros.
- **Servidor central** — manter a API modular do Nexo. Registrar agentes, receber medições, correlacionar eventos e autorizar tarefas. Separar o processamento das medições das transações financeiras. Medir volume, retenção e custo antes de escolher outro banco.
- **Agentes locais** — compartilhar um núcleo em Go com dois modos de instalação. O Network Agent observa a unidade. O Endpoint Agent acompanha uma máquina específica e, quando autorizado, executa tarefas de manutenção. Instalar o segundo apenas nos equipamentos gerenciados.

Para o piloto externo, disponibilizar a API central em HTTPS com endereço estável. O portal atual em 127.0.0.1 atende apenas ao próprio computador. A conexão parte do agente, sem abertura de portas de entrada no cliente. Cada instalação usa identidade própria, revogável, vinculada no servidor a cliente e unidade. Separar data da medição e data de recebimento para que uma fila atrasada não reabra incidentes resolvidos.

## Ordem de entrega

A numeração acompanha o documento original. As fases antecipam partes das metas 18, 19, 25, 26, 29 e 30 para permitir uso e validação progressivos.

| Fase | Metas | Resultado que libera a próxima etapa |
| --- | --- | --- |
| A · Conectar | 03, 04 e base de 29–30 | Serviço reinicia sozinho, sincroniza sem duplicidade e respeita revogação e isolamento. |
| B · Identificar | 05–09 e base de 25 | Equipamentos reconciliados com o inventário. MikroTik consultado em leitura, com versão de configuração protegida. |
| C · Operar o piloto | 15–16, 18–20 e parte de 26 | Queda e recuperação de link reproduzidas, com evidências no painel e um chamado por incidente. |
| D · Ampliar cobertura | 10–14, 17 e extensão de 15–20 | Novos equipamentos, aplicações, energia e topologia validados por capacidade real. |
| E · Diagnosticar | 21–22, 25 e parte de 28 | Recomendações rastreáveis, configuração comparável e recuperação demonstrada em bancada. |
| F · Corrigir | 23–24, extensão de 13 e 26 | Mudanças aprovadas, executadas, verificadas e revertidas em teste de falha. |
| G · Integrar e escalar | 27–30 | Aceite operacional, documentação, indicadores de contrato, atualização gradual e recuperação comprovada. |

## Metas e critérios de aceite

| Meta | Entrega | Como comprovar |
| --- | --- | --- |
| 03 | Núcleo do agente em Go, serviço Windows e Linux, estado local e fila persistente | Reiniciar sem login, interromper a conexão e recuperar medições após nova inicialização. Validar ARM64 e Docker em uma etapa de compatibilidade. |
| 04 | Pareamento de uso único, comunicação autenticada, identidade por instalação e revogação | Recusar código reutilizado, agente revogado e envio para outra unidade. Repetir lote sem criar registros extras. |
| 05 | Descoberta limitada ao escopo autorizado, com fontes de inventário, vizinhança e interfaces de gestão | Reconhecer equipamento que não responde a ping e conservar desconhecidos com fonte e horário. |
| 06 | Reconciliação com o inventário, classificação, fabricante, modelo, série, IP, MAC e histórico | Troca de IP preserva o ativo. Identidade ambígua vai para revisão. Unidades diferentes permanecem isoladas. |
| 07 | Extensão do cofre com autorização por equipamento e finalidade | Comprovar uso auditado, rotação e revogação, sem segredo em logs, relatórios ou contexto da IA. |
| 08 | Interface comum de integração e primeiro coletor SNMP | Dois modelos entregam métricas padronizadas. Campos indisponíveis aparecem como tal. |
| 09 | MikroTik em leitura, versão, interfaces, rotas, links, recursos, VPN e configuração | Comparar os dados com a referência de bancada e documentar versões RouterOS suportadas. Escrita fica na 23. |
| 10 | UniFi, UISP e airMAX conforme compatibilidade | Associar controladores, pontos de acesso e enlaces à unidade correta. |
| 11 | Switches gerenciáveis, portas, tráfego, erros, VLAN e PoE | Identificar uma porta indisponível e os ativos dependentes. |
| 12 | OLT, ONU, ONT, portas PON, sinal óptico, LOS e Dying Gasp | Distinguir perda de sinal de equipamento sem dados administrativos disponíveis. |
| 13 | Endpoint Windows e Linux, hardware, software, serviços, licenças e atualizações | Inventariar uma máquina de cada sistema. Na fase F, testar manutenção e acesso remoto com permissão, consentimento e encerramento de sessão. |
| 14 | Mapa físico e lógico e gestão de endereços IP | Diferenciar ligações confirmadas, inferidas e corrigidas pelo técnico. Acompanhar sub-redes, reservas, conflitos e histórico de IP e MAC. |
| 15 | Séries de disponibilidade, desempenho, serviços e backups | Exibir última leitura e lacunas. Distinguir servidor ligado de aplicação indisponível. |
| 16 | Provedores, links, custos restritos, SLA, latência, perda, jitter e alternâncias | Medir cada link separadamente, inclusive reserva quando possível. Gerar relatório de falhas e tempo de recuperação. |
| 17 | Energia, nobreaks e sensores | Exigir evidência independente para confirmar falta de energia. Sem sinal do agente, registrar causa não confirmada. |
| 18 | Eventos, gravidade, manutenção, deduplicação e recuperação | Uma queda de switch com 30 ativos afetados gera um incidente principal e registra os impactos. |
| 19 | Central de monitoramento multicliente | Filtrar por cliente, unidade, gravidade e período. Contadores e detalhes respeitam o mesmo escopo. |
| 20 | Diagnóstico baseado em dependências e evidências | Explicar a hipótese, os fatos, as lacunas e o próximo teste. Distinguir falha do link, do agente e da aplicação. |
| 21 | IA com histórico técnico autorizado por cliente e ferramentas controladas | Citar medições e datas, recusar dados de outro cliente e sinalizar quando faltarem evidências. |
| 22 | Revisão assistida de configurações MikroTik | Apresentar diferença proposta, justificativa, risco, impacto, validação e reversão para revisão humana. |
| 23 | Provisionamento MikroTik por modelos TechPF | Validar modelo com duas WANs, contingência, redes segregadas e VPN em bancada. Cancelar se a configuração mudar após a aprovação. |
| 24 | Provisionamento de outros fabricantes | Validar cada ação por modelo e versão. Bloquear funções sem suporte ou recuperação comprovada. |
| 25 | Backup automático, comparação, histórico criptografado e restauração | Detectar alteração externa, indicar autoria desconhecida quando necessário e restaurar versão compatível em bancada. |
| 26 | Chamados e automações independentes da IA | Vincular alerta, cliente, ativo e SLA. Limitar tentativas, respeitar manutenção e testar interrupção pelo operador. |
| 27 | Cobertura contratual e integração financeira | Listar ativos descobertos fora da cobertura. Exigir aprovação e aditivo quando aplicável. Descoberta sozinha nunca gera cobrança. |
| 28 | Prontuário técnico e relatórios Word/PDF | Exportar mapa, ativos, provedores, serviços, licenças, garantias, manutenção e recuperação sem incluir credenciais. |
| 29 | Atualização assinada e gradual dos agentes | Rejeitar pacote inválido, atualizar um grupo piloto e recuperar a versão anterior se o agente perder saúde. |
| 30 | Segurança, desempenho, continuidade e aceite geral | Medir carga e armazenamento, testar isolamento, perda de conexão e recuperação de cópia. Reexecutar a suíte existente e registrar resultados. |

## Ampliações por prioridade

1. **Servidores e aplicações** — começar com Firebird, Docker e backups. Depois incluir PostgreSQL, MySQL/MariaDB, SQL Server, Redis, Active Directory, DNS, arquivos, IIS, Nginx/Apache, Proxmox, Hyper-V e VMware. Definir para cada serviço uma verificação funcional e uma evidência de recuperação.
2. **Equipamentos** — priorizar os fabricantes da carteira piloto. Manter matriz de modelo, versão, leitura, configuração, restauração e limitações. Prever Omada, Intelbras, Huawei, Cisco, Hikvision, Dell e HPE, além de impressoras, câmeras, gravadores e telefonia.
3. **Tráfego** — incorporar NetFlow, IPFIX, sFlow e MikroTik Traffic Flow para consumo por ativo, VLAN, protocolo e horário. Trabalhar com metadados agregados e retenção aprovada.
4. **Segurança técnica** — correlacionar inventário, versões, avisos dos fabricantes, certificados, mudanças administrativas, autenticações, políticas de segmentação e backups. Identificar desvios a partir dos dados autorizados e encaminhar revisão humana.
5. **Gestão empresarial** — avaliar ordens de serviço e emissão fiscal em metas próprias, com requisitos e homologação separados. O piloto mantém os fluxos financeiros atuais.

## Autonomia e aprovação

| Nível | Limite |
| --- | --- |
| 1 · Consulta | Ler informações autorizadas da unidade. |
| 2 · Diagnóstico | Executar verificações permitidas e registrar evidências. |
| 3 · Recomendação | Preparar plano de mudança para revisão. |
| 4 · Execução autorizada | Aplicar somente o plano aprovado para aquele ativo, versão e janela. |
| 5 · Automação | Executar procedimentos previamente autorizados, com limite de tentativas, intervalo e interrupção. |

O piloto começa no nível 1. O servidor decide a autorização de cada operação. A IA não recebe senhas, acesso irrestrito ao terminal nem poder de aprovar seus planos. Uma operação entre duas empresas exige autorização de ambas. Mudanças críticas dependem de backup verificado, acesso administrativo confirmado, teste posterior e caminho de recuperação validado. Sem esses requisitos, bloquear a execução. Registrar solicitante, aprovador, executor, estado anterior, resultado e eventual reversão.

## Primeiro ciclo planejado · Metas 03 e 04

**História de uso.** Como técnico autorizado, quero instalar um agente em uma unidade, confirmar a coleta pelo portal e retirar o acesso quando o atendimento terminar.

1. **Portal** — criar a seção Agentes com instalação, cliente, unidade, versão, última comunicação, estado da fila e ações de parear e revogar. Separar permissões de leitura, instalação e revogação.
2. **Servidor** — definir identidade da instalação, vínculo, versão do protocolo, confirmação de recebimento, deduplicação e auditoria. Prever expiração e substituição da identidade.
3. **Agente** — entregar serviço Windows e Linux com inicialização automática, sinal periódico, fila local limitada e reconexão progressiva. Na primeira versão, transmitir somente saúde do agente e dados do próprio host autorizados.
4. **Operação** — documentar instalação, desinstalação, revogação, atualização, retenção e recuperação. Usar bases de teste isoladas. Não importar dados fictícios para a operação.

### Roteiro de homologação proposto

| Ensaio | Resultado esperado |
| --- | --- |
| Iniciar Windows e Linux sem usuário logado | Os dois agentes voltam ao painel com a mesma identidade. |
| Duas unidades usam o mesmo endereço local | Cada uma vê somente seus agentes e medições. |
| Interromper comunicação por 30 minutos e reiniciar o agente | A fila sobrevive. Ao retornar, cada amostra é registrada uma única vez e conserva seu horário original. |
| Perder três sinais consecutivos de 60 segundos | Exibir “Agente sem comunicação” com horário da última leitura. Não atribuir causa elétrica nem marcar todos os ativos como desligados. |
| Revogar agente conectado e tentar novo envio | Recusar o lote e registrar a decisão. Exigir novo pareamento autorizado. |
| Remover permissão do técnico com sessão aberta | O servidor recusa a próxima operação protegida e o portal atualiza as ações disponíveis. |

Os intervalos são hipóteses iniciais configuráveis. Antes de ampliar o piloto, medir volume diário, atraso de sincronização, uso de disco, alertas repetidos e tempo até a detecção. Definir metas de capacidade e estimar prazos com base nessas medições, nos equipamentos disponíveis e na equipe.

**Entrega para aceite.** Apresentar instaladores de teste, guia de operação, registros de cada ensaio, matriz atualizada de permissões e rotas, resultados da regressão e limitações por plataforma. Só então iniciar a descoberta na unidade piloto.
