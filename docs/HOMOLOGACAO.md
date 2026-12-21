# Homologação do Nexo 2.0.0

[Guia de gestão](GESTAO.md) · [Matriz de permissões e rotas](MATRIZ-DE-PERMISSOES.md) · [Resultados dos testes](EVIDENCIAS.md)

Em 21 de dezembro de 2026, a execução de `npm run verify` compilou o projeto e concluiu **61 testes de servidor e 19 testes de navegador**. Os 80 cenários passaram. Cada identificador nas tabelas remete ao [registro de execução](EVIDENCIAS.md). A homologação técnica usa bases temporárias separadas da instalação de uso.

| Verificação | Resultado |
| --- | --- |
| TypeScript e Vite | Compilação de produção concluída |
| Permissões | 136 identificadores solicitados, todos presentes. O conjunto de 168 permissões de usuário inclui controles de gestão e operação técnica. Há outras 7 exclusivas das rotinas. |
| Rotas | 189 pares de método e caminho no registro granular. Para cada par, a suíte observou sucesso, 401 sem sessão e 403 sem o direito principal. O escopo também pode gerar 404. |
| Perfis | Administrador, Diretoria, Comercial, Financeiro, Técnico e Cliente. O banco salva as configurações e os limites individuais. |
| Persistência | SQLite atualizado do esquema 2 para o 3. Testes de migração e restauração com registros, anexos, histórico e cobranças. |
| Leitura dos PDFs | Proposta, minuta, versão revisada e aditivo gerados na aplicação. Extração de texto, renderização e conferência de ausência da observação interna usada no teste. |
| Interface | Foram inspecionadas 16 telas em larguras de 375 e 1440 pixels. O axe-core não encontrou violações nas regras executadas. Os testes automáticos cobrem apenas parte dos critérios de acessibilidade. |

## Meta 01 · Clientes, Contratos e Financeiro

O domínio de [Clientes](../server/clients) mantém cadastro, locais e contatos. [Contratos](../server/contracts) produz as condições, a cobertura, o calendário e a previsão dos ciclos de cobrança. [Financeiro](../server/financial) emite e controla os lançamentos e os recebimentos. Cada módulo tem páginas, estilos, validações, permissões e rotas. Os arquivos `service.ts` expõem as consultas e operações usadas por outros módulos. Os dados da pessoa ou da empresa ficam no cadastro. As versões contratuais preservam as condições pactuadas e as cobranças preservam os valores emitidos.

| Item | Verificado | Evidências |
| --- | --- | --- |
| 01 · Cadastro independente | PF e PJ, unidades, CEP, contatos, documentos e abertura de chamado. | S09–S10, S19, N09 |
| 02 · Cliente existente | Contrato e proposta usam o cadastro e o inventário da unidade. | S12–S13, S60, N11 |
| 03 · Atendimento avulso | Tabela padrão ou própria, aprovação prévia e cálculo sem mensalidade. | S11, S22, N09 |
| 04 · Equipamentos e chamados | Cobertura, itens de fora do escopo, vínculo de chamado e SLA. | S15, S20, S45, N06 |
| 05 · Recorrência e baixas | Competências, recibos parciais, estorno, desconto e quitação. | S22–S26, N05, N11 |
| 06 · Preservação | Migração do esquema 2, recuperação de cópias e regressão do suporte. | S34–S43, N01–N04 |

## Meta 02 · Ciclo de vida

A [máquina de estados](../shared/machine.ts) determina as ações possíveis. O servidor verifica a permissão, o escopo e os pré-requisitos antes de gravar. As [rotinas](../server/contracts/routines.ts) usam a identidade de serviço. O financeiro impede duas emissões do mesmo contrato na mesma competência, inclusive após cancelamento ou nova execução.

| Item | Verificado | Evidências |
| --- | --- | --- |
| 01 · Proposta | Versões, condições anteriores, PDF e publicação. | S12, S48, N13 |
| 02 · Negociação e aprovação | Devolução, alçadas de preço, desconto e decisão final. | S04, S13, S17 |
| 03 · Formalização | Conversão, minuta, documento assinado e validação. | S12–S13, N05 |
| 04 · Ativação | Início imediato, importação e entrada na data agendada. | S12–S14, S61, N11 |
| 05 · Cobranças | Geração pela periodicidade, competência e vencimento. | S14, S23 |
| 06 · Horas e visitas | Ajustes, SLA e franquias separadas ou ilimitadas. | S15, S45, S60, N06 |
| 07 · Aditivos | Aprovação, assinatura, vigência e separação de unidades. | S15, S50–S51, N07 |
| 08 · Reajustes | Simulação, novo preço e conservação dos recebíveis. | S15, S18, S52, N07 |
| 09 · Suspensão | Manter, interromper ou cobrar dias proporcionais. | S24–S26, S45 |
| 10 · Reativação | Regularização e retorno no meio do ciclo. | S53–S55, N07 |
| 11 · Renovação | Autorização automática e período negociado e assinado. | S14, S16, S21 |
| 12 · Vencimento | Fim da vigência sem renovação e limites de cobrança. | S14, S21, S23 |
| 13 · Encerramento | Documento, multa, aprovação e dez itens de conclusão. | S15, N07 |
| 14 · Cancelamento | Cancelamento antes da execução e bloqueios posteriores. | S13, S21 |
| 15 · Histórico | Versões de documentos, valores e períodos restaurados. | S16, S20, S36 |
| 16 · Permissões | Ações dependem de permissão, escopo e alçada. | S01–S06, S56 |
| 17 · Financeiro | Baixas, estornos e projeção das condições aprovadas. | S22–S23, S52, N05 |
| 18 · Duplicidade | Reexecução, virada de período e cancelamento de conta. | S14, S36, S51–S52 |
| 19 · Transições inválidas | Bloqueio por estado, assinatura ou decisão pendente. | S12–S15, S18 |

## Meta 02.01 · Controle de acesso e aprovações

A [matriz completa](MATRIZ-DE-PERMISSOES.md) inclui os perfis de instalação, as alçadas, as permissões adicionais por campo, as atribuições do serviço e os resultados observados em cada rota. Os 189 caminhos representam as operações registradas no controle granular. Login, sessão, recuperação, leitura do ambiente e locações mantêm suas verificações próprias, cobertas pelos testes do portal.

| Item | Verificado | Evidências |
| --- | --- | --- |
| 01 · Acesso autorizado | Concessão individual e respostas de sucesso por rota. | S01, S19–S21 |
| 02 · Negação por operação | Cada permissão retirada e cada rota sem sessão. | S01, S05–S06 |
| 03 · API direta | Chamada sem direito e alteração de campo protegido. | S01, S05, S47 |
| 04 · Clientes e unidades | Filiais, troca de escopo e delegação para representante. | S03, S50, S57 |
| 05 · Visão do técnico | Valores restritos na resposta, no painel e nos arquivos. | S02, S49, N06 |
| 06 · Portal do cliente | Proposta publicada, documentos e registros próprios. | S02, S48, S57, N13 |
| 07 · Segregação | Autor, ordem, faixas e voto único por responsável. | S04, S17, S56 |
| 08 · Estado do contrato | A permissão sozinha não permite saltar uma etapa. | S12–S15, S18 |
| 09 · Revogação imediata | Próxima requisição com a mesma sessão e tela atualizada. | S03, S46, N12 |
| 10 · Elevação de privilégios | Bloqueio de concessão indevida e proteção do último admin. | S03, S47, S59 |
| 11 · Arquivos e exportações | Sigilo, escopo, versões e downloads autorizados. | S02, S20, S49–S50 |
| 12 · Financeiro independente | Direitos próprios de cobrança, quitação e estorno. | S01–S02, S58, N14 |
| 13 · Rotinas automáticas | Identidade limitada, sem voto ou aprovação de pendências. | S06, S14, S51, S61 |
| 14 · Auditoria | Alteração e exclusão bloqueadas, sigilo e rastreamento. | S02–S03, S47, S49 |
| 15 · Compatibilidade | Autenticação, chamados, cofre, laboratório e locações. | S27–S43, N15–N16 |

## Reprodução

Use Node.js 24.14 ou superior e Chrome no Windows ou Chromium instalado pelo Playwright. Na raiz de uma cópia do repositório, use os comandos abaixo.

```powershell
npm ci
npm run verify
```

O comando `verify` confere o TypeScript, gera o pacote, executa os testes HTTP com SQLite, compara a matriz observada com o documento e roda o Playwright. Se uma alteração intencional modificar a matriz, `npm run matrix` regenera o arquivo a partir da aplicação e dos testes. Revise as diferenças antes de publicar a alteração.

Para guardar as amostras de PDF na execução, defina `$env:NEXO_EVIDENCE='1'` antes de rodar os testes. A pasta `tmp/pdfs` fica fora do repositório. Para validar enquanto outro Nexo está em execução na mesma pasta, use `$env:NEXO_VALIDATION='1'` e `npm run verify` em uma sessão separada. A compilação ficará em `tmp/build`. Feche a sessão de validação ao terminar.

A verificação opcional `npm run test:ia` passou com o Ollama local. A checagem `npm audit --omit=dev` retornou zero avisos de vulnerabilidade nas dependências de produção na data da execução. A consulta real de CEP foi conferida separadamente com o CEP público 01001-000. O teste reprodutível substitui a resposta do [ViaCEP](https://viacep.com.br/) para dispensar internet.

## Decisões de implantação e pendências

- A instalação começa sem clientes, serviços, contratos, tabelas ou lançamentos de demonstração. Antes do uso comercial, altere a senha inicial, cadastre os serviços reais e defina preços e responsáveis pelas aprovações.
- A regra inicial aceita uma decisão simples, permitindo que uma empresa de uma pessoa conclua o fluxo. Para exigir segregação, cadastre outro responsável e ative a restrição por operação. Os exemplos de faixas não foram gravados como política da TechPF.
- O envio de propostas, avisos de reajuste e vencimento usa o portal. A assinatura é externa e o PDF assinado precisa ser anexado. Os percentuais de IPCA e IGP-M são informados pelo operador.
- As rotinas dependem do servidor em execução. O checklist de encerramento registra a conferência de tarefas feitas pela equipe. A aplicação não revoga credenciais em roteadores e não interfere em sistemas de terceiros.
- Emissão fiscal e integrações com bancos e assinadores ficam fora desta versão. O teste de navegador cobre Chrome com telas grandes e pequenas. A validação em outros navegadores e em infraestrutura pública não faz parte desta execução.
- A execução não deixou testes com falha ou ignorados. As decisões comerciais, a conferência das cláusulas e o aceite dos responsáveis da TechPF cabem à operação.
