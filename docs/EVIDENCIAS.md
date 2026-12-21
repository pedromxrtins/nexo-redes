# Registro dos testes do Nexo 2.0.0

[Homologação das metas](HOMOLOGACAO.md) · [Matriz das rotas](MATRIZ-DE-PERMISSOES.md)

Execução de 21/12/2026 no Windows com Node.js 24.18.0, npm 12.2.2 e Chrome 159.0.8154.108. O comando `npm run verify` terminou com código zero. Abaixo estão os totais dos executores, seguidos dos nomes e tempos observados. Os tempos variam entre execuções. Os arquivos dos cenários estão vinculados nas tabelas.

```text
✓ built in 1.40s
ℹ tests 61
ℹ pass 61
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 5078.2136
Matriz validada em 189 rotas e 175 permissões.
  19 passed (21.4s)
```

## Servidor e banco de dados

| ID | Arquivo | Cenário aprovado | Duração |
| --- | --- | --- | ---: |
| S01 | [access](../tests/access.test.ts) | matriz completa de permissões e negação direta em todas as rotas comerciais | 2101 ms |
| S02 | [access](../tests/access.test.ts) | filtro de campos, exportações, documentos e portal externo sem vazamento de preço ou cadastro | 416 ms |
| S03 | [access](../tests/access.test.ts) | perfil personalizado, conta sem novo login, escopo de filial, revogação e prevenção de escalada | 451 ms |
| S04 | [access](../tests/access.test.ts) | aprovações por faixa, justificativa obrigatória, segregação, voto único e ordem dos responsáveis | 328 ms |
| S05 | [access](../tests/access.test.ts) | permissões de campos sensíveis são exigidas ao criar ou editar por API | 340 ms |
| S06 | [access](../tests/access.test.ts) | execução automática não aprova pendências nem opera sem a permissão de serviço | 230 ms |
| S07 | [archive](../tests/archive.test.ts) | a base privada restaurada exige novo login e mantém os vínculos e o cofre | 1685 ms |
| S08 | [archive](../tests/archive.test.ts) | cópia portátil, restauração isolada, vínculos, senha errada e corrupção acidental | 871 ms |
| S09 | [clients](../tests/clients.test.ts) | cadastro independente, múltiplas unidades, contatos, documentos, logo e autorização de chamado | 1078 ms |
| S10 | [clients](../tests/clients.test.ts) | CEP valida oito dígitos, trata ausência e retorna endereço com campos mapeados | 1 ms |
| S11 | [clients](../tests/clients.test.ts) | condições avulsas aceitam tabela padrão ou própria sem recorrência | 203 ms |
| S12 | [contracts](../tests/contracts.test.ts) | proposta versionada, negociação, aprovação, publicação, conversão, formalização e ativação | 953 ms |
| S13 | [contracts](../tests/contracts.test.ts) | contratação manual, rejeição, revisão, importação, cópia e cancelamento antes do início | 438 ms |
| S14 | [contracts](../tests/contracts.test.ts) | ativação programada, renovação automática, limites da vigência e idempotência das rotinas | 279 ms |
| S15 | [contracts](../tests/contracts.test.ts) | operação, SLA, limites, extras, aditivo, reajuste, suspensão, reativação e encerramento | 839 ms |
| S16 | [contracts](../tests/contracts.test.ts) | renovação negociada e assinada mantém os dois períodos do contrato | 244 ms |
| S17 | [contracts](../tests/contracts.test.ts) | mudança de valor em negociação exige decisão separada e preserva o aprovador principal | 316 ms |
| S18 | [contracts](../tests/contracts.test.ts) | o valor negociado preserva os centavos, mostra o impacto e não fixa um índice para o ano seguinte | 221 ms |
| S19 | [endpoints](../tests/endpoints.test.ts) | API cadastral, configurações, CEP e ciclo de atualização dos quatro catálogos | 603 ms |
| S20 | [endpoints](../tests/endpoints.test.ts) | anexos, novas versões, histórico e permissões de consulta dos recursos vinculados | 484 ms |
| S21 | [endpoints](../tests/endpoints.test.ts) | reprovação, cancelamento e efetivação manual após virada do período | 533 ms |
| S22 | [financial](../tests/financial.test.ts) | conta manual, desconto condicionado, pagamento parcial, comprovante, quitação, estorno e cancelamento | 579 ms |
| S23 | [financial](../tests/financial.test.ts) | vigência, cobrança em centavos, periodicidade, vencimento, projeção e preservação de pagamentos | 218 ms |
| S24 | [financial](../tests/financial.test.ts) | suspensão com cobrança manter, sem apagar o histórico | 173 ms |
| S25 | [financial](../tests/financial.test.ts) | suspensão com cobrança interromper, sem apagar o histórico | 173 ms |
| S26 | [financial](../tests/financial.test.ts) | suspensão com cobrança proporcional, sem apagar o histórico | 178 ms |
| S27 | [lab](../tests/lab.test.ts) | o modo local exclui modelos remotos e escolhe um modelo de texto instalado | 1 ms |
| S28 | [lab](../tests/lab.test.ts) | exportação parcial, entradas desativadas, rotas automáticas e medição de campo | 2 ms |
| S29 | [lab](../tests/lab.test.ts) | configuração de bancada, limites de suporte e mudanças de modo | 4 ms |
| S30 | [lab](../tests/lab.test.ts) | histórico de propostas e parecer, permissões e bloqueio da IA por padrão | 258 ms |
| S31 | [lab](../tests/lab.test.ts) | integração de IA transmite somente medições e contadores para o Ollama local | 65 ms |
| S32 | [lab](../tests/lab.test.ts) | o parecer mantém as medições corretas e recusa respostas livres ou incompatíveis | 0 ms |
| S33 | [lab](../tests/lab.test.ts) | locações são opcionais e exclusivas do administrador, com agenda e vistoria | 152 ms |
| S34 | [launcher](../tests/launcher.test.ts) | portal local encerra e reabre na mesma pasta preservando os dados | 3606 ms |
| S35 | [migration](../tests/migration.test.ts) | migração aditiva do esquema 2 preserva vínculos, endereços, sessão, chamados e equipamento existentes | 119 ms |
| S36 | [migration](../tests/migration.test.ts) | restauração comercial conserva PDF e comprovante, perfis, eventos, valores e recorrência sem duplicação | 702 ms |
| S37 | [origin](../tests/origin.test.ts) | o acesso via proxy exige domínio HTTPS explícito no portal e cookie seguro | 404 ms |
| S38 | [origin](../tests/origin.test.ts) | somente a conta local nasce com a senha inicial e a troca encerra outras sessões | 2128 ms |
| S39 | [portal](../tests/portal.test.ts) | visibilidade por empresa, unidade e solicitante inclui vínculos, notas e arquivos | 502 ms |
| S40 | [portal](../tests/portal.test.ts) | fluxo completo de atendimento, anexo privado, solução e reabertura pelo cliente | 359 ms |
| S41 | [portal](../tests/portal.test.ts) | cofre, histórico, versões criptografadas, pendência independente e retenção | 518 ms |
| S42 | [portal](../tests/portal.test.ts) | portal isolado com ativação, segundo fator, expiração, escopo e revogação imediata | 2214 ms |
| S43 | [portal](../tests/portal.test.ts) | redefinição preserva empresas e perda de acesso transfere apenas os atendimentos afetados | 501 ms |
| S44 | [portal](../tests/portal.test.ts) | HTTP recusa chamadas alheias ao portal e separa conteúdo ativo de downloads | 451 ms |
| S45 | [safeguards](../tests/safeguards.test.ts) | SLA próprio por serviço e somente serviços mantidos durante a suspensão | 341 ms |
| S46 | [safeguards](../tests/safeguards.test.ts) | alteração de escopo revoga a leitura e transfere o trabalho aberto sem encerrar a sessão | 281 ms |
| S47 | [safeguards](../tests/safeguards.test.ts) | controle dos campos de cadastro, do último administrador e do registro de convites | 189 ms |
| S48 | [safeguards](../tests/safeguards.test.ts) | publicação exige destinatário habilitado e o sino acompanha devolução e escopo | 376 ms |
| S49 | [safeguards](../tests/safeguards.test.ts) | auditoria e histórico respeitam documentos confidenciais, cobranças e campos independentes | 189 ms |
| S50 | [safeguards](../tests/safeguards.test.ts) | aditivo com troca de unidades isola os documentos, lançamentos e versões anteriores | 278 ms |
| S51 | [safeguards](../tests/safeguards.test.ts) | a fila reavalia o contrato no mesmo dia, evita aplicação concorrente e conserva o preço cobrado | 293 ms |
| S52 | [safeguards](../tests/safeguards.test.ts) | previsão distingue início programado, reajuste com aprovação completa e cobrança cancelada | 298 ms |
| S53 | [safeguards](../tests/safeguards.test.ts) | retomada no meio do ciclo · Interromper | 221 ms |
| S54 | [safeguards](../tests/safeguards.test.ts) | retomada no meio do ciclo · Proporcional | 222 ms |
| S55 | [safeguards](../tests/safeguards.test.ts) | retomada no meio do ciclo · Manter | 228 ms |
| S56 | [safeguards](../tests/safeguards.test.ts) | decisões do painel seguem alçada, solicitação, aprovação sequencial e revogação | 321 ms |
| S57 | [safeguards](../tests/safeguards.test.ts) | representante de matriz e filial exige concessão explícita sem ampliar chamados ou inventário | 403 ms |
| S58 | [safeguards](../tests/safeguards.test.ts) | convite direto do Financeiro isola conversas, arquivos, cofre e ferramentas até concessão explícita | 189 ms |
| S59 | [safeguards](../tests/safeguards.test.ts) | retirar a própria operação técnica transfere chamados e tarefas para outro administrador habilitado | 171 ms |
| S60 | [safeguards](../tests/safeguards.test.ts) | contratos simultâneos mantêm franquias independentes e o plano ilimitado só acumula consumo | 312 ms |
| S61 | [safeguards](../tests/safeguards.test.ts) | ativação programada revalida o cliente e retoma no mesmo dia após regularização | 215 ms |

## Navegador

| ID | Arquivo | Cenário aprovado | Duração |
| --- | --- | --- | ---: |
| N01 | [app](../tests/browser/app.spec.ts#L8) | chamado pelo celular, atendimento, nota, anexo e retorno | 1,9s |
| N02 | [app](../tests/browser/app.spec.ts#L80) | cadastro de empresa e roteador, pendências, cópias e busca | 1,4s |
| N03 | [app](../tests/browser/app.spec.ts#L132) | segunda visita com IP repetido, cofre, histórico e cópia da empresa certa | 734ms |
| N04 | [app](../tests/browser/app.spec.ts#L167) | instalação limpa, primeiro login, troca da senha, autenticador e convite para cliente | 4,1s |
| N05 | [business](../tests/browser/business.spec.ts#L53) | proposta até o pagamento parcial, estorno, desconto, quitação e navegação pelo cadastro | 4,8s |
| N06 | [business](../tests/browser/business.spec.ts#L163) | técnico e cliente com escopo limitado, saldos e ações no contrato em execução | 893ms |
| N07 | [business](../tests/browser/business.spec.ts#L198) | aditivo, simulação, reajuste, suspensão, retorno e encerramento pelo navegador | 4,7s |
| N08 | [business](../tests/browser/business.spec.ts#L285) | fichas, painéis e permissões cabem no celular e passam nas verificações de acessibilidade | 2,5s |
| N09 | [business](../tests/browser/business.spec.ts#L322) | cadastro PF sem contratação, contato, tabela de preço e atendimento avulso com aprovação prévia | 2,0s |
| N10 | [business](../tests/browser/business.spec.ts#L401) | duplicação de perfil, exceções individuais, escopo e regra de aprovação por faixa | 1,3s |
| N11 | [business](../tests/browser/business.spec.ts#L458) | instalação limpa com login inicial, primeiro cadastro, catálogo, contrato importado e quitação | 2,4s |
| N12 | [business](../tests/browser/business.spec.ts#L536) | perda da consulta comercial fecha o formulário aberto e retira os valores sem novo login | 345ms |
| N13 | [business](../tests/browser/business.spec.ts#L566) | o cliente encontra no sino a proposta enviada e consulta apenas a versão publicada | 509ms |
| N14 | [business](../tests/browser/business.spec.ts#L587) | convite pelo perfil financeiro e consulta sem acesso ao atendimento técnico | 797ms |
| N15 | [tools](../tests/browser/tools.spec.ts#L7) | diagnóstico revisto, proposta de duas WANs e controle da bancada | 1,1s |
| N16 | [tools](../tests/browser/tools.spec.ts#L76) | kit, reserva, conflito de datas, retirada e vistoria de devolução | 1,2s |
| N17 | [tools](../tests/browser/tools.spec.ts#L116) | navegação, atalhos e uso em tela pequena sem transbordar | 2,1s |
| N18 | [tools](../tests/browser/tools.spec.ts#L163) | acessibilidade automatizada do painel, da fila, do atendimento e da janela de cadastro | 1,6s |
| N19 | [tools](../tests/browser/tools.spec.ts#L194) | primeiro uso acessível encaminha ao cliente e depois à ficha de equipamento | 1,6s |
