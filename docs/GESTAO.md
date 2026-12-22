# Guia de gestão da TechPF

[Início](../README.md) · [Operação e cópias](OPERACAO.md) · [Matriz de permissões](MATRIZ-DE-PERMISSOES.md) · [Homologação de gestão](HOMOLOGACAO.md) · [Integração com o monitoramento](ACEITE-INFRAESTRUTURA.md)

A barra lateral reúne **Clientes**, **Contratos** e **Financeiro** em Gestão. Um mesmo cliente pode ter contratos simultâneos e receber atendimentos avulsos. O cadastro, o acordo e a cobrança têm fichas próprias.

Em **Monitoramento**, os equipamentos observados podem ser vinculados aos ativos já cadastrados na unidade. O chamado pode receber a cobertura e o SLA de um único contrato ativo aplicável. Se houver mais de um, confira o vínculo manualmente. A descoberta de um equipamento não cria obrigação de cobrança. Para ampliar cobertura, revise o contrato e formalize o aditivo conforme o caso.

## Primeiro atendimento

1. Entre no [portal local](http://127.0.0.1:4317) e troque a senha inicial antes de usar dados reais.
2. Em **Clientes → Novo cliente**, escolha pessoa física ou jurídica. Preencha os dados disponíveis. Desmarque **Cadastrar a matriz agora** se ainda não souber o endereço ou o escopo.
3. Abra **Unidades** para definir matriz, filiais, responsável e endereços de atendimento e cobrança. Com oito dígitos de CEP, o servidor consulta o [ViaCEP](https://viacep.com.br/). Só o CEP vai para esse serviço. Em caso de indisponibilidade, preencha os campos manualmente.
4. Em **Contatos**, indique as responsabilidades e, se houver conta de cliente, vincule-a à unidade correspondente. O controle de abertura de chamados se aplica à conta vinculada. Contas anteriores sem contato vinculado mantêm o fluxo original.
5. Em **Equipamentos**, cadastre o que existe em cada unidade antes de definir a cobertura. Os itens que não forem selecionados continuarão visíveis no inventário.
6. Escolha o fluxo de trabalho abaixo. Na ficha do cliente, as abas **Contratos** e **Financeiro** levam às respectivas fichas. As ações disponíveis dependem da conta.

| Necessidade | Caminho |
| --- | --- |
| Orçar e negociar | **Contratos → Nova proposta** |
| Preparar contratação direta | **Contratos → Novo contrato** |
| Trazer contrato em vigor | Crie o rascunho, envie o comprovante em **Documentos** e use **Importar contrato existente** |
| Cobrar atendimento avulso | **Contratos → Tabelas de preços → Condições avulsas** e depois **Financeiro → Nova cobrança** |
| Registrar tempo e visitas | Contrato ativo → **Atendimento e cobertura** |
| Analisar pedidos | **Contratos → Painel → Minhas aprovações** |

## Preparar propostas e contratos

Cadastre **Tipos de contrato**, **Catálogo de serviços** e, se necessário, **Modelos**. Os nomes sugeridos no catálogo são atalhos para preenchimento. Só os serviços que você salvar passarão a fazer parte do catálogo. Em **Configurações**, defina o nome da organização, rodapé dos PDFs, avisos e aprovações.

No editor, pesquise o cliente, selecione unidades e equipamentos, informe datas e defina a modalidade recorrente, avulsa ou mista. Os valores são em reais. O sistema guarda centavos e minutos inteiros. Marque horas ou visitas ilimitadas quando não houver franquia. O SLA de cada serviço é informado em minutos. Um serviço sem prazo próprio usa o SLA geral.

**Proposta comercial**. Informe validade, escopo, valores, serviços não incluídos e condições. Inicie a negociação. Editar preserva a revisão anterior e criar uma versão aumenta o número comercial. Encaminhe para aprovação. As alçadas de contratação, alteração de valor e desconto podem exigir decisões de pessoas diferentes. O painel do responsável mostra as decisões em que ele pode votar. A reprovação ou devolução reabre a negociação com justificativa.

**Apresentação ao cliente**. Use **Baixar proposta em PDF** para entregar pelo canal combinado. O envio pelo portal publica a versão aprovada e coloca um aviso no sino do cliente. Exige uma conta ativa autorizada a consultar a proposta inteira. Nova negociação retira a versão anterior do portal. A publicação não dispara mensagem externa. A conversão cria uma única vez o contrato com as condições aprovadas e a referência à proposta original.

**Contrato direto**. Um rascunho pode seguir para negociação e aprovação mesmo sem uma proposta de origem. Em qualquer fluxo, a situação é alterada pelos comandos da ficha. Exclusão existe apenas para rascunho sem vínculos impeditivos. O registro é preservado internamente.

### Formalizar e ativar

1. Em **Resumo**, prepare a minuta, escolha um modelo se desejar e acrescente cláusulas. Gere o PDF. Registre o encaminhamento e entregue o arquivo aos signatários.
2. A assinatura ocorre fora do portal. Em **Documentos**, envie o PDF com o tipo **Assinado**. Registre data, signatários e documento no **Resumo**. O responsável valida a formalização ou justifica a rejeição. Uma nova minuta preserva a anterior.
3. A ativação exige cliente ativo, unidade, serviço, vigência, valor líquido positivo, vencimento, forma de pagamento e formalização. Para início imediato, use **Ativar contrato**. Para início futuro, a validação programa a ativação, sujeita a nova conferência nessa data.
4. Na importação de um contrato já assinado, registre o comprovante, a data, os signatários e a justificativa. A cobrança começa na implantação ou no início futuro. A importação não recria débitos anteriores.
5. Confira **Atendimento e cobertura** e a primeira competência em **Financeiro**. Antes do início é possível cancelar com justificativa. Após o início, siga o encerramento formal.

Documentos de uso interno são privados por padrão. Marque o compartilhamento somente quando o arquivo puder ser entregue integralmente ao cliente. Documentos confidenciais têm permissão própria e não podem ser publicados no portal externo. As condições salvas na ficha e os documentos enviados são registros distintos. Confira o conteúdo de um PDF antes de compartilhá-lo.

## Durante a vigência

- **Consumo e SLA**. Vincule chamados das unidades atendidas e selecione o serviço. O sistema registra o prazo vigente no momento do vínculo. O tempo de resolução vai da abertura ao fechamento ou ao momento da consulta. Os lançamentos consomem o saldo do período vigente. Ajustes exigem justificativa. O acompanhamento ilimitado registra uso e dispensa o limite de saldo.
- **Serviço adicional**. Em **Alterações**, descreva o atendimento e, se aplicável, o chamado de origem e o preço. Após aprovação, registre a cobrança correspondente no Financeiro.
- **Aditivo**. Proponha as mudanças com data de vigência, descrição e justificativa. Compare condições anteriores e novas. Encaminhe, obtenha as aprovações e registre a formalização com o comprovante. Só passa a valer a partir da data definida. Se outra alteração substituir a versão de origem, o pedido fica marcado para revisão. Confira o contrato atualizado e prepare uma nova solicitação.
- **Reajuste**. Simule o percentual fixo, IPCA, IGP-M, valor negociado ou critério personalizado. Informe o percentual apurado no período para índices externos. Confira valor atual, novo valor, diferenças mensal e anual e data de aplicação. A data-base funciona como referência e aviso. A aplicação depende das aprovações do pedido. Lançamentos já emitidos ficam preservados.
- **Suspensão**. Registre motivo, início, previsão de retorno, observações, política financeira e serviços mantidos. O fluxo exige solicitação, aprovação e efetivação. Inadimplência por si só não suspende o contrato. Na suspensão, os apontamentos precisam de um serviço mantido.
- **Reativação**. Confirme a regularização, a vigência e a data do retorno. A aprovação autoriza a efetivação. A previsão de retorno da suspensão é informativa.
- **Renovação**. Escolha automática, mediante aprovação, mediante nova negociação ou sem renovação. Uma renovação manual pode revisar todas as condições e precisa de formalização. Os períodos e comprovantes anteriores ficam preservados. A automática depende de autorização contratual e da situação do contrato. Uma contratação sem data final não exige renovação de período.
- **Encerramento**. Registre solicitação, prazo de aviso, data efetiva, motivo, multa, saldo e documento. Uma isenção segue aprovação própria. Conclua os dez itens do checklist antes de efetivar. A conferência de backups, entrega de documentos, revogação de acessos e desligamento de monitoramento deve corresponder aos procedimentos efetivamente realizados. As contas existentes continuam disponíveis para conferência, baixa ou cancelamento autorizado.

## Cobrança e recebimentos

**Avulso**. Defina uma tabela padrão da TechPF ou condições personalizadas e atribua ao cliente. Em **Nova cobrança**, o cálculo pode combinar horas remotas e presenciais, visitas, quilômetros e emergência. Confira o mínimo, a forma de pagamento e o prazo. Quando o atendimento exigir autorização prévia, registre a confirmação. É possível cadastrar a cobrança sem contrato recorrente.

**Recorrência**. A cobrança usa a competência do início do ciclo. A periodicidade pode ser mensal, bimestral, trimestral, semestral ou anual. O dia de vencimento é limitado ao último dia do mês. Um vencimento que já passou no momento da emissão vai para o mês seguinte. Contratos da modalidade avulsa são cobrados manualmente. Uma chave única por contrato e competência protege a recorrência, inclusive após cancelamento, repetição de rotina ou troca de período.

| Suspensão | Tratamento dos ciclos sem cobrança emitida |
| --- | --- |
| Manter | A emissão continua na periodicidade do contrato. |
| Interromper | Ciclos inteiramente suspensos são omitidos. Ao retornar no meio do ciclo, é cobrado o ciclo corrente integral. |
| Proporcional | Ciclos inteiramente suspensos são omitidos. No retorno, o valor é proporcional aos dias restantes do ciclo. |

**Baixas e correções**. Abra a conta a receber. Registre valor, data, forma e comprovante do pagamento. O saldo fica em aberto até a quitação ou desconto aprovado. O estorno exige justificativa e mantém o movimento original. Para cancelar uma conta paga, primeiro estorne os recebimentos. O valor original da recorrência permanece vinculado ao contrato. A edição de cobrança avulsa exige ausência de recebimentos e descontos.

**Leitura do painel**. O previsto e a receita avulsa usam a competência selecionada. O recebido usa a data de pagamento. Em aberto e vencido refletem os saldos atuais. A receita recorrente mensal divide o valor líquido pelo intervalo em meses e considera contratos ativos e suspensos com cobrança mantida. A receita anualizada equivale a doze vezes essa base. A previsão separa valores já lançados e estimativas para os seis meses seguintes. Exclui cobranças canceladas e considera inícios agendados e alterações com aprovação e formalização exigidas.

## Permissões e aprovações

1. Em **Equipe e acessos → Novo acesso**, escolha **Equipe interna** e o perfil de trabalho para um colaborador. Escolha **Cliente** para o acesso externo à unidade do convite. A instalação traz Administrador, Diretoria, Comercial, Financeiro, Técnico e Cliente. O primeiro vínculo define o limite de clientes disponíveis.
2. Em **Permissões**, crie ou duplique um perfil, selecione grupos ou procure uma operação. Em **Usuários e escopo**, combine perfis, conceda e bloqueie permissões individuais. Bloqueios prevalecem. Nos filtros de escopo, uma seleção vazia bloqueia os registros. A alteração passa a valer na próxima requisição. Mantenha pelo menos um administrador com acesso completo.
3. A permissão de operação técnica dá acesso às ferramentas de atendimento nos limites da conta e das empresas. Sem ela, as áreas de gestão mostram referências necessárias ao contrato e à cobrança. A conta técnica inicial não recebe valores, painéis financeiros ou documentos comerciais. As operações de recebimento e estorno exigem autorização financeira independente.
4. Para um representante de várias unidades, marque **Outras unidades para contratos e propostas** apenas nas filiais autorizadas da mesma empresa. Isso permite ler as condições e os anexos compartilhados conforme o perfil. A consulta a chamados e ao inventário permanece na unidade do convite. Todas as unidades de um contrato precisam estar autorizadas.
5. Em **Contratos → Configurações → Fluxos de aprovação**, defina os responsáveis, o número e a ordem das aprovações e as faixas de valor ou desconto. A regra inicial é uma decisão simples. Para separar funções, marque **Impedir aprovação pelo solicitante e autor** e defina outros aprovadores habilitados. A regra é registrada no pedido e a permissão de quem vota é reavaliada a cada decisão. As faixas são inclusivas, sem sobreposição, com percentual arredondado para cima ao centésimo de ponto percentual.
6. Consulte **Histórico** e **Auditoria** no contrato e a auditoria de acessos em **Permissões**. A [matriz gerada](MATRIZ-DE-PERMISSOES.md) descreve a instalação inicial. As atribuições atuais estão na interface da sua instalação.

## Rotinas e limites

O servidor verifica o trabalho pendente na inicialização e a cada minuto enquanto estiver aberto. Uma marca diária e a fila de alterações evitam reprocessamentos desnecessários. As rotinas usam identidade de serviço sem login nem voto. O administrador pode conferir as execuções em **Contratos → Configurações → Rotinas automáticas** e usar **Executar rotinas** após corrigir um impedimento.

Os avisos de vencimento e reajuste aparecem no portal. O padrão é de 90, 60, 30, 15 e 7 dias, personalizável. Deixe o servidor em execução para processar os eventos nas datas programadas. Não há envio por e-mail ou WhatsApp, coleta automática de índices, assinatura eletrônica integrada, emissão de nota fiscal ou integração bancária. Para uso por outras pessoas e dispositivos, siga a [configuração de acesso remoto](OPERACAO.md#acesso-em-outro-dispositivo).
