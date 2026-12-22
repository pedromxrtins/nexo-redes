# Nexo TechPF 3.0 · Aceite de infraestrutura

22/12/2026 · [Plano original](PLANEJAMENTO-INFRAESTRUTURA.md) · [Instalação e operação](AGENTE.md) · [Permissões por perfil e rota](MATRIZ-DE-PERMISSOES.md)

**Resultado de bancada** — O portal, a API, os coletores e os fluxos de autorização funcionaram em bases descartáveis. O piloto reproduziu a falha de um link, a continuidade pela reserva, a abertura de um único chamado, o retorno da conexão e a recuperação de configuração. Nenhum equipamento de cliente foi consultado ou configurado durante os ensaios.

**Decisão de implantação** — O próximo passo é uma unidade autorizada em leitura, com chamados em **Prévia**. Para qualquer operação externa faltam a origem HTTPS definitiva, o ensaio de inicialização no sistema de destino e a conferência dos modelos e versões da unidade. A tabela distingue o comportamento observado em software das dependências de campo.

## Percurso do técnico

1. Em **Monitoramento → Agentes**, escolha o instalador, confira o resumo do pacote e gere um código para a unidade. Verifique o primeiro sinal e mantenha a política de chamados em prévia.
2. Em **Coleta**, prepare o arquivo da instalação. Para o piloto de dois provedores, confira com o responsável as duas origens locais, o roteamento e o destino de medição. Vincule o roteador ao inventário e confirme suas dependências na topologia.
3. Em **Central**, abra o link em falha. Em **Diagnóstico**, leia as medições e confira se a rota alternativa está ativa e respondeu pela origem correta. Se faltar uma das evidências, mantenha a navegação como não confirmada.
4. Confira o incidente em **Eventos**, abra o chamado e acompanhe a recuperação. Em **Links**, compare o período e gere o relatório do provedor. O encerramento técnico do incidente preserva o chamado para o registro da solução.

![Comparação de dois links de uma unidade fictícia com uma lacuna nas leituras e a reserva ativa](comparativo-links.png)

## Resultado por meta

| Meta | O que foi implementado e verificado | Condição de uso ou pendência |
| --- | --- | --- |
| 03 · Agente | Núcleo Go, instaladores de serviço, supervisor, estado local, fila limitada e reconexão. O executável do ZIP foi acompanhado em execução contínua. | Falta reiniciar Windows e Linux reais sem login com os serviços instalados. Windows ARM64 teve compilação e conferência do pacote. |
| 04 · Identidade | Pareamento de uso único, assinatura por instalação, rejeição de repetição, relógio fora da janela, isolamento, revogação e sincronização sem duplicidade. Envio assinado por HTTPS em bancada. | Configurar o certificado e o proxy do ambiente final. Uma máquina substituída precisa de novo vínculo. |
| 05 · Descoberta | Inventário do host, vizinhos já presentes no cache das redes privadas autorizadas, gestão e importação. Um vizinho sem prova de disponibilidade permanece desconhecido com origem e horário. | O alcance depende das fontes habilitadas. Um item ausente do cache pode precisar de cadastro explícito. |
| 06 · Inventário | Reconciliação por unidade, confirmação de vínculo, IP, MAC, série, fabricante, histórico e revisão após troca de identidade. Unidades com endereços coincidentes ficaram isoladas. | O técnico confirma associações ambíguas. |
| 07 · Cofre | Segredos protegidos por equipamento e finalidade, autorização temporária de leitura, uso único, rotação, revogação e auditoria. Os testes conferiram os retornos e registros. | O cofre do portal requer nova autorização para cada uso. Para coleta contínua, provisionar no agente uma conta local restrita. |
| 08 · Coletores | Interface comum e leitura SNMPv3 com OIDs definidos. Respostas representativas de switch, fibra e nobreak foram convertidas em métricas, com ausência de leitura preservada. | Conferir OIDs, índices, escalas e autenticação com o modelo físico. |
| 09 · MikroTik | REST RouterOS 7, recursos, interfaces, rotas, VLANs, túneis e campos selecionados da configuração. O simulador exigiu a lista explícita de propriedades. | A referência simula 7.20. Validar os menus disponíveis no firmware real e guardar backup nativo. |
| 10 · Controladores | UniFi, UISP, incluindo exemplo airMAX, e Omada. Os testes de consulta individual aceitaram a identidade esperada e recusaram a divergente. | Confirmar endpoint, ID, estado e versão da API do controlador instalado. |
| 11 · Switches | Estado e contadores por porta, erros, VLAN, PoE e indicação de porta obrigatória indisponível. A correlação foi ensaiada com dependências confirmadas. | Associar índices físicos e confirmar as portas no mapa. |
| 12 · Fibra | OLT, ONU ou ONT, porta PON, potência, LOS e Dying Gasp por mapeamento. O ensaio distinguiu alarme óptico de falta de informação. | A medição depende do acesso à gestão do provedor e dos OIDs do fabricante. |
| 13 · Endpoint | Inventário Windows e Linux, serviços, software, relatório local de licença, atualização e garantia, validação aprovada de ZIP e assistência visual consentida com parada e expiração. | A assistência transmite a janela selecionada. O participante mantém teclado e mouse. A captura foi simulada no navegador. Confirmar interação no posto real. |
| 14 · Mapa e IP | Relações inferidas e confirmadas, correção de ligação, prevenção de ciclo, sub-redes IPv4, reservas, histórico e conflitos por unidade. | A sugestão de endereço livre considera o inventário conhecido. Conferir no DHCP antes de atribuir. |
| 15 · Saúde | Histórico com lacunas, teste de aplicação separado do estado do host, DNS, serviços, métricas, saúde de contêiner e idade ou integridade de backup. | Docker depende de um proxy autorizado. Firebird e outras aplicações podem exigir exportador. A leitura de um ZIP não garante recuperação do aplicativo. |
| 16 · Provedores | Sondas independentes, rota observada, disponibilidade coberta, latência, perda de tentativas HTTP, jitter, alternâncias, SLA, custo restrito e relatório. Comparação interativa de até quatro links da unidade. | As duas origens de bancada usaram loopback. Confirmar por qual operadora cada origem realmente sai. |
| 17 · Energia | Falta de sinal ficou como causa não confirmada. Somente uma leitura independente, recente e da mesma unidade serviu de indício adicional de contingência elétrica. | Identificar os circuitos e a autonomia antes de atribuir uma queda à energia. |
| 18 · Eventos | Gravidade, manutenção, reconhecimento, encerramento e recuperação. A falha de um switch com 30 dependentes confirmados gerou um incidente principal. | Ajustar tolerâncias à frequência de coleta e à janela de manutenção. |
| 19 · Central | Filtros por cliente, unidade, período e gravidade aplicados no escopo das consultas. Testes em desktop, largura de 375 px e revogação de acesso com sessão aberta. | Indicadores atuais e histórico têm janelas distintas. A política do usuário limita ambos. |
| 20 · Diagnóstico | Hipótese, evidências com data, lacunas e próximo teste diferenciam agente sem sinal, aplicação indisponível e falha de link com ou sem reserva confirmada. | A conclusão depende da qualidade e atualidade das medições. |
| 21 · IA | Priorização opcional via Ollama local, com medições autorizadas e referências. O ensaio usou um modelo local, dados sintéticos e regras de contingência. | O modelo escolhe entre verificações delimitadas. A decisão, a aprovação e a execução ficam separadas. |
| 22 · Revisão | Comparação de versões, prioridades de rotas, repetição de VLAN, justificativas, risco, impacto, validação e reversão para revisão humana. | As verificações exigem uma leitura completa do recorte gerenciado e permissão de configuração. |
| 23 · Modelo MikroTik | Em bancada, o perfil de duas WANs ajustou distâncias de duas rotas, IDs de duas VLANs e porta WireGuard. Falha intermediária produziu reversão. Mudança externa cancelou a proposta antes da escrita. | As cinco entradas precisam estar desativadas. Ativação de tráfego, criação de regras e mudança em rota ativa ficam fora deste perfil. |
| 24 · Outro fabricante | O conector Redfish testou a alteração de etiqueta patrimonial com identidade, firmware e versão do recurso conferidos. | Escrita limitada a `AssetTag` em equipamento compatível. Homologar cada modelo e caminho de recuperação. |
| 25 · Versões e recuperação | Versões cifradas dos campos coletados, histórico, diferença e identificação de origem. A restauração aprovada recuperou a impressão da versão anterior. | Exige cópia local do mesmo equipamento e versão compatível. Preservar também a cópia integral do fabricante. |
| 26 · Atendimento | Prévia, abertura manual ou automática, pausa, intervalo entre chamados, manutenção, autorização vigente e interrupção. Um incidente manteve o mesmo atendimento durante a recuperação. | Habilitar o modo automático somente depois de avaliar a qualidade dos alertas na unidade. |
| 27 · Gestão | Consulta de ativos sem cobertura, vínculo contratual e SLA quando há contrato aplicável inequívoco. O ensaio conferiu ausência de cobrança gerada pela descoberta e pelo incidente. | Inclusões e mudanças comerciais seguem o fluxo de aditivo e aprovação já existente. |
| 28 · Relatórios | Prontuário da unidade e relatório de um único link exportados em DOCX e PDF. Conferidos inventário, mapa, serviços, licenças, manutenção, recuperação e exclusão de segredos e custos nos cenários testados. | A prévia do DOCX foi conferida em renderizador web. A paginação pode variar na versão do Word do destinatário. |
| 29 · Atualização | Assinatura, plataforma e resumo do pacote, grupo de até 25 agentes da empresa, aprovação por instalação, cancelamento após download e confirmação de saúde. Ensaios via portal e pasta local. | Para distribuir outras versões, a organização precisa de chave própria, independente dos pares temporários de teste. |
| 30 · Continuidade | Carga, retenção, migração, regressão, perfis e cópia restaurada em outra pasta. A restauração manteve os dados históricos e invalidou identidades e autorizações antigas. | Medir novamente com latência, volume e retenção da unidade. Testar recuperação com a cópia e credenciais sob guarda da organização. |

## Ensaios e medições

Os [registros de teste e resumos dos instaladores](EVIDENCIAS-INFRAESTRUTURA.md) identificam cada cenário e o arquivo que o executa. O monitor usa bancos independentes da instalação de operação.

| Ensaio | Resultado observado em 22/12/2026 |
| --- | --- |
| Compilação e regressão | TypeScript e Vite concluídos. 80 cenários do servidor e 28 do navegador passaram. A matriz confirmou 230 rotas com resposta válida, sem sessão e sem a permissão exigida. Foram registradas 199 permissões de usuário e 7 de serviço. |
| Windows x64 | 17 testes de nível superior do agente passaram. Cobertura Go de 64,6% das instruções nessa execução. Verificações adicionais com o executável compilado, com o ZIP servido e com o instalador em modo de verificação. |
| Linux x64 e ARM64 | 15 testes em cada arquitetura, incluindo pareamento, inventário e dois ciclos de um endpoint. Imagens de ensaio e de distribuição executaram o autoteste em Docker sem rede externa, volumes do host ou privilégios adicionais. ARM64 foi executado sob emulação. |
| Interrupção prolongada | Durante 1.800.000 ms de indisponibilidade do portal de bancada, foram iniciadas 30 execuções de coleta. Os 30 lotes persistiram. A reconexão preservou horários originais e unicidade. O teste também conferiu a expiração da sessão do operador. |
| Serviço contínuo | O ZIP Windows x64 servido pelo portal iniciou o supervisor com intervalo de 60 s. O incidente apareceu em 194,820 s após o último sinal. O limite era de 180 s e o monitor verificava a cada 15 s. Havia sete lotes em espera pelas tentativas progressivas. Após liberar o acesso, foram 49,117 s para observar fila zero e incidente encerrado. O histórico ficou com nove medições distintas e zero descartes. Depois da revogação, o supervisor encerrou com código 3 sem nova gravação no servidor. |
| Transporte | O cliente Go recusou o certificado de teste sem confiança. Com confiança restrita ao cliente do ensaio, o pareamento e a medição assinada atravessaram o proxy HTTPS local. O servidor recusou uma chamada direta sem o proxy configurado. |
| Mudança de versão | O agente recusou um pacote divergente e preservou a versão anterior após o cancelamento. Uma segunda proposta aprovada ativou a versão de teste 3.0.1. O portal aguardou o sinal de saúde antes de registrar sucesso. Os instaladores distribuídos são 3.0.0. |
| Relatórios | O prontuário de bancada gerou três páginas de PDF e o relatório individual uma página. Foi conferida a renderização das quatro páginas e dos dois DOCX em exibição contínua. Os dados dos exemplos são fictícios. |

### Capacidade observada

O [ensaio de carga](../scripts/benchmark-infra.ts) simulou um dia em tempo acelerado. Foram duas empresas com uma unidade cada, 32 sensores por unidade e 1.440 ciclos por unidade, com um ciclo a cada 60 segundos simulados. A medição foi feita no Windows x64, com Node.js 24.18.0 e SQLite local. O percentil 95 indica o tempo em que 95% das operações foram concluídas.

| Medida | Resultado |
| --- | ---: |
| Amostras armazenadas | 92.160 |
| Requisições assinadas de coleta | 2.880 |
| Tempo da ingestão e consultas intercaladas | 22,92 s |
| Vazão média no ensaio | 4.022 amostras/s |
| Percentil 95 do envio assinado | 20,54 ms |
| Percentil 95 da consulta conjunta à central, equipamentos e eventos, em 96 ciclos | 15,40 ms |
| Percentil 95 da comparação de quatro links, em 20 consultas | 57,78 ms |
| Crescimento medido no banco por dia simulado | 11,13 MiB |
| Pico observado de memória residente do processo de ensaio | 225,09 MiB |
| Limpeza ao avançar a data em 31 dias | 244,89 ms |

Mantida a mesma composição, a projeção linear é de cerca de 334 MiB por 30 dias. É uma referência para esse conjunto sintético. Reserve espaço adicional para banco de operação, arquivos temporários, cópias, históricos de configuração, anexos e fluxos de tráfego. A exclusão por retenção permite reutilizar páginas do banco e pode manter o tamanho do arquivo no disco. Refaça a medição no ambiente pretendido antes de assumir uma capacidade ou prazo de atendimento.

## Reproduzir

Use Node.js 24.14 ou superior e Go 1.26 ou superior. Rode os comandos na raiz do projeto. Os testes utilizam dados descartáveis. A compilação de validação pode ser separada da pasta `dist` da operação com a variável abaixo.

```powershell
$env:NEXO_VALIDATION = '1'
npm ci
npm run agent:package
npm run verify
npm run test:pilot
npm run test:agent
$env:NEXO_AGENT_UPDATE_LOCAL = '1'
npm run test:agent
Remove-Item Env:NEXO_AGENT_UPDATE_LOCAL
$env:NEXO_SERVICE_INTERVAL = '60'
npm run test:service
$env:NEXO_BENCH_CYCLES = '1440'
npm run test:load
Push-Location agent
go mod verify
go vet ./...
go test -count=1 -cover ./...
Pop-Location
Remove-Item Env:NEXO_VALIDATION
```

Para o ensaio longo, defina `$env:NEXO_OUTAGE_MINUTES = '30'` antes de `npm run test:agent` e remova a variável depois. Para a verificação opcional da IA, execute `npm run test:ia` somente com o modelo local disponível. A abertura automática de chamados é testada com permissões e dados exclusivos da bancada.

## Registro para a primeira unidade

Preencha uma cópia desta lista com o responsável pela unidade. Registre horários, identificadores de chamados e referências dos relatórios. Mantenha códigos e segredos fora do registro.

- [ ] Cliente, unidade, técnico, responsável, escopo das redes e autorização definidos.
- [ ] Origem HTTPS, certificado, relógios, acesso de saída e cópia restaurável do portal verificados.
- [ ] Plataforma, arquitetura e versão do agente anotadas. Serviço retornou sem login com a mesma identidade depois do reinício.
- [ ] Modelo e firmware conferidos por conector. Leituras e campos indisponíveis comparados com o painel do fabricante.
- [ ] Duas origens e respectivas rotas confirmadas. Medição independente da reserva e lacunas no histórico revisadas.
- [ ] Interrupção autorizada e retorno registrados em janela de teste. Incidente, chamado, SLA e relatório conferidos pelo responsável.
- [ ] Ausência de cobrança automática, escopo das credenciais, revogação e encerramento de assistência demonstrados.
- [ ] Antes de liberar escrita, comprovar o acesso alternativo, restaurar cópia compatível em bancada e validar o plano com outro aprovador. Registrar a decisão por modelo e versão.
