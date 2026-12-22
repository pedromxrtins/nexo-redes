# Nexo Agent 3.0 · Guia de operação

O mesmo binário atende à rede da unidade e a uma máquina individual. O portal fixa **cliente, unidade e modo** no pareamento. A instalação inicia em leitura e as propostas de mudança dependem dos perfis locais habilitados. Cada instalação tem identidade própria. Não copie o estado para outra máquina.

## 1 · Preparar a unidade

1. Confirme a autorização do responsável, quais redes e equipamentos entram na coleta, a retenção e a janela de manutenção. Cadastre o cliente e a unidade no Nexo.
2. No primeiro uso, troque a senha inicial do administrador. Atribua ao técnico apenas o acesso necessário à unidade. Para mudanças, separe o solicitante do aprovador.
3. Abra **Monitoramento → Agentes → Instaladores**. Escolha Windows ou Linux conforme o sistema e x64 ou ARM64 conforme o processador. Compare o SHA-256 do ZIP com o valor exibido no portal antes de extrair.
4. Escolha **Parear agente**. Em **Rede da unidade**, habilite apenas fontes autorizadas. Em **Máquina individual**, instale no próprio computador gerenciado. Dê um nome identificável à instalação. O código aparece uma vez e vale por 15 minutos. Digite-o no instalador sem registrá-lo em comandos, arquivos ou chamados.
5. Após a instalação, confirme o primeiro sinal, a arquitetura, a versão e a unidade. Em **Política**, mantenha chamados em **Prévia** durante o piloto.

### Endereço do portal

O endereço `http://127.0.0.1:4317` só atende no próprio computador. Em outra máquina use a origem HTTPS estável, por exemplo `https://portal.exemplo.test`. O agente inicia as conexões e não requer uma porta de entrada na unidade. Use certificados aceitos pelo sistema e relógios sincronizados.

Para o servidor externo, configure `NEXO_ORIGIN` com a origem HTTPS exata, sem caminho. O Node continua em `127.0.0.1`. Um proxy local deve terminar TLS, preservar o `Host` configurado, definir `X-Forwarded-Proto` como `https` e encaminhar o portal, `/api/` e `/agent/v1/`. Preserve o corpo JSON e os cabeçalhos de assinatura. Permita os lotes de até 2 MiB e a transferência binária da atualização com o tamanho original. Mantenha os registros do proxy sem corpos, códigos, cookies ou credenciais. Teste com uma instalação isolada antes de ligar clientes reais.

## 2 · Instalar, conferir e retirar

### Windows

Na pasta extraída, use o PowerShell. A primeira linha só confere o pacote e o executável. Execute a instalação como administrador.

```powershell
.\instalar.ps1 -Verificar
.\instalar.ps1 -Servidor 'https://portal.exemplo.test'
Get-Service -Name NexoAgent
& "$env:ProgramFiles\TechPF\NexoAgent\nexo-agent.exe" status
```

O serviço `NexoAgent` inicia automaticamente como `LocalService` com recuperação configurada. O estado fica em `%ProgramData%\TechPF\NexoAgent\state`. O instalador cria uma pasta privada e usa DPAPI da máquina para a identidade. Preserve as permissões dessa pasta. Se o registro falhou **após** o pareamento e o serviço ainda não existe, corrija a causa e execute `.\instalar.ps1 -Retomar` com o mesmo pacote. Para remover o serviço e o binário, use `.\desinstalar.ps1` e confirme a operação.

### Linux com systemd

Use o ZIP da arquitetura do host, inclusive ARM64 para sistema de 64 bits em processador ARM. Requer systemd, runuser e ferramentas administrativas de uma distribuição Linux convencional. Se o extrator remover os bits de execução, aplique `chmod 755 nexo-agent instalar.sh desinstalar.sh` na pasta extraída.

```sh
./instalar.sh --verificar
sudo ./instalar.sh https://portal.exemplo.test
systemctl status nexo-agent.service
sudo -u nexo-agent /usr/local/bin/nexo-agent status
```

O serviço usa o usuário `nexo-agent` e o estado em `/var/lib/nexo-agent`, exclusivo dessa conta com modo `0700`. A identidade local é um arquivo privado. Proteja o disco e exclua esta pasta de cópias compartilhadas. Para retomar um registro incompleto depois do pareamento, use `sudo ./instalar.sh --retomar`. Para retirar o serviço use `sudo ./desinstalar.sh` com o pacote original.

**Ao desativar uma instalação**, selecione **Agentes → Revogar**, informe o motivo e confira a recusa no próximo contato. A desinstalação preserva o estado local, inclusive fila e credenciais. Guarde ou descarte esse material conforme a política da unidade e retire também os acessos concedidos pelos equipamentos. Uma instalação revogada permanece consultável em **Incluir revogados → Histórico**. Para voltar a operar, use pasta privada nova e novo pareamento.

### Bancada sem serviço

Para validar a conexão sem instalar serviço, use uma pasta de estado nova. No Windows substitua `./nexo-agent` por `.\nexo-agent.exe` e escolha um caminho local exclusivo.

```sh
./nexo-agent pair --server http://127.0.0.1:4317 --data ./estado-piloto
./nexo-agent check --data ./estado-piloto
./nexo-agent supervise-once --data ./estado-piloto
./nexo-agent status --data ./estado-piloto
```

`supervise` mantém a rotina com verificação de atualizações. `supervise-once` conclui um ciclo supervisionado. `once` realiza uma coleta com o próprio executável. `run` executa em primeiro plano, com atualização pela distribuição do binário ou da imagem. Use um único supervisor por identidade.

### Docker

Use o binário Linux da arquitetura da imagem, o `Dockerfile` e um arquivo `ca-certificates.crt` com as autoridades confiáveis da organização. Restrinja o contexto de construção a esses três arquivos. A imagem usa o usuário `65532:65532` e o modo `run`. Crie uma pasta nova dedicada ao estado no host Linux e deixe-a acessível apenas por esse usuário. Exemplo em uma pasta de trabalho vazia com os três arquivos conferidos.

```sh
docker build --network none -t nexo-agent:3.0.0 .
sudo install -d -m 0700 -o 65532 -g 65532 /var/lib/nexo-container-piloto
docker run --rm -it --read-only --cap-drop ALL --security-opt no-new-privileges \
  --mount type=bind,src=/var/lib/nexo-container-piloto,dst=/var/lib/nexo-agent \
  nexo-agent:3.0.0 pair --server https://portal.exemplo.test
docker run -d --name nexo-piloto --restart unless-stopped --read-only \
  --cap-drop ALL --security-opt no-new-privileges \
  --mount type=bind,src=/var/lib/nexo-container-piloto,dst=/var/lib/nexo-agent \
  nexo-agent:3.0.0
```

As interfaces, o sistema de arquivos e os processos visíveis pertencem ao contêiner. O endereço de loopback dentro da imagem aponta para o contêiner. Conceda somente a conectividade de saída necessária. Não monte o socket do Docker. Para acompanhar o host e seus serviços, prefira o serviço nativo. Para atualizar a implantação em contêiner, publique a nova imagem verificada e reutilize a pasta privada da mesma instalação.

## 3 · Definir o que será observado

Sem `agent.json` o agente mede saúde básica do próprio host, versão do sistema, uso de CPU, memória, disco e tempo ligado, conforme disponibilidade. Abra **Agentes → Coleta** para gerar o arquivo localmente no navegador. Ele permite preparar o piloto MikroTik com duas WANs ou o acompanhamento de uma cópia em um endpoint. Os exemplos do ZIP trazem opções adicionais e valores fictícios. Não use os endereços dos exemplos em produção.

Faça a validação em uma pasta de revisão que contenha apenas o novo `agent.json`. O comando não consulta a rede. Depois de conferir as diferenças, copie apenas o arquivo revisado para o estado da instalação, preservando proprietário e permissões. Use UTF-8 sem BOM. O agente relê a configuração a cada ciclo.

```sh
./nexo-agent validate --mode network --data ./revisao
./nexo-agent validate --mode endpoint --data ./outra-revisao
```

| Opção | Uso |
| --- | --- |
| `queueMB` | Limite local de 4 a 1.024 MiB. O padrão é 64 MiB. Dimensione com o volume real da unidade. |
| `inventory` | Inclui interfaces, primeiro IPv4 privado encontrado, MAC, processador, fabricante, modelo e série quando disponíveis. |
| `software` | Inclui até 500 nomes de programas. No Windows consulta o catálogo de instalação e no Linux a base dpkg, quando presente. |
| `neighbors` e `neighborNetworks` | No modo rede, lê até 512 endereços MAC do cache ARP já existente. Exige uma lista de 1 a 32 redes IPv4 privadas autorizadas, como `["192.168.4.0/24"]`. A presença no cache não prova disponibilidade. |
| `endpointReportSeconds` | No modo endpoint, aceita um relatório local recente por 10 a 86.400 segundos. Ausente ou zero desativa essa fonte. |
| `targets` | Até 128 verificações explícitas, com até oito simultâneas. O prazo `timeout` vale de 1 a 20 segundos, com padrão de 5. |
| `release` | Origem e chave pública para o supervisor verificar uma versão mais nova. Opcional. |

Cada alvo tem `uid` estável, `name`, `type`, `family` e `address`. O identificador `self` é reservado ao próprio agente. Use `parent` para a origem física ou lógica e `port` para a porta. O vínculo nasce como inferido. Confira-o no mapa antes de confirmar manualmente a dependência. Evite reutilizar um identificador de um equipamento substituído. A combinação entre instalação, alvo e horário da observação impede duplicar a mesma leitura reenviada.

### Credenciais de leitura

- **Cofre local.** Em `credential` informe o nome da referência. Cadastre uma conta específica do equipamento com o mínimo de acesso necessário. O valor sensível é digitado no prompt. Repita o cadastro com a mesma referência para fazer a rotação. No Linux execute como `nexo-agent` e, no Windows, como administrador. Exemplos para uma instalação nativa Linux, em momentos diferentes.

```sh
sudo -u nexo-agent /usr/local/bin/nexo-agent set-key --name leitura-roteador --user observador
sudo -u nexo-agent /usr/local/bin/nexo-agent revoke-key --name leitura-roteador
```

- **Cofre do portal.** Em uma instalação de rede use `"credential":"portal"`. A primeira tentativa identifica o alvo sem inventar dados. Em **Equipamentos**, vincule o alvo ao ativo correto. Em **Cofre**, cadastre a credencial para o conector e autorize uma leitura. A autorização vale por até 15 minutos e é consumida uma vez pelo agente pareado. Em interrupção ou manutenção o uso fica bloqueado. Só a versão ativa pode ser usada. A rotação elimina o conteúdo anterior e a revogação invalida o uso. Essa opção exige nova autorização para a próxima leitura e não habilita escrita.
- **Referência do inventário.** Continua sendo a identificação de um item em cofre externo. O campo não fornece uma credencial para o agente.
- Use apenas nomes neutros em títulos, notas e interfaces. A senha de um conector, o código de pareamento, os arquivos de identidade e as chaves de assinatura não pertencem a esses campos. O equipamento ou programa que exporta dados deve remover os segredos na origem.

### Piloto MikroTik e provedores

1. Comece por `rede.exemplo.json` ou pelo assistente. Informe apenas a origem HTTPS do MikroTik em `address`. O conector monta os caminhos REST. Use uma conta de leitura com acesso restrito ao agente. O coletor aceita **RouterOS 7.x** e depende da presença dos menus e campos correspondentes. Valide o firmware real antes de usar. [Referência da API REST do RouterOS](https://manual.mikrotik.com/docs/developer-guides/rest-api/).
2. Confirme recursos do sistema, placa, interfaces, túneis suportados, rotas, endereços, VLAN, portas da bridge, regras selecionadas de NAT e filtro e parâmetros públicos de WireGuard. Um menu indisponível pode impedir a versão de configuração. O histórico registra um recorte dos campos gerenciados, sem chaves privadas ou scripts. Preserve também o backup nativo de recuperação do fabricante.
3. Escolha dois IPv4 de origem **realmente atribuídos** ao agente e com roteamento validado por provedor. Informe um gateway diferente em `tags.gateway` para cada origem e o `uid` do MikroTik em `tags.router`. Use um destino HTTPS que responda ao teste, de preferência sob gestão da organização. O agente não cria rotas de saída.
4. A cada ciclo são feitas três tentativas HTTP por link. A perda é a porcentagem de tentativas sem sucesso. A latência é a média até a resposta e o jitter mede a diferença absoluta média entre tempos sucessivos com sucesso. Um endereço de origem ausente fica sem medição. A rota ativa é observada na tabela principal. Verifique tráfego real na bancada, em especial com múltiplas rotas ativas.
5. Em **Links**, cadastre o provedor, as velocidades contratadas, o SLA e o custo, quando autorizado. **Comparar links** reúne até quatro conexões da mesma unidade. Escolha latência, perda ou jitter e percorra os intervalos com o ponteiro ou as setas da barra. As médias ignoram leituras desconhecidas. Intervalos vazios interrompem a linha. A disponibilidade usa apenas tempo coberto por amostras conhecidas. Cada leitura cobre no máximo a tolerância aos sinais perdidos. As mudanças entre estados de rota são observações, inclusive quando há uma lacuna entre as coletas. Sem dados contínuos não é possível determinar o instante exato da troca.
6. Durante uma interrupção controlada em bancada, confira a falha do principal, a leitura da reserva e o motivo em **Diagnóstico**. A navegação pelo secundário exige evidência de rota e resposta pela origem correta. Registre o chamado, observe a recuperação e gere o relatório do link para o provedor.

### Matriz de coleta

Confirme no fabricante os identificadores, os índices, as unidades e as permissões de cada modelo e versão. Uma resposta incompatível deve ser tratada como ausência de dados.

| Tipo | Requisitos e alcance |
| --- | --- |
| `snmp` | Um endereço de gestão por alvo em UDP 161. SNMPv3 com autenticação SHA-256 e privacidade AES. Informe o usuário e, **apenas no prompt do cofre**, um JSON com as propriedades `auth` e `privacy`, cada uma com a respectiva frase de acesso. O driver usa GET para OIDs definidos. [GoSNMP](https://pkg.go.dev/github.com/gosnmp/gosnmp). |
| `snmp` em switches | `tags.ports` lista os índices de interface separados por vírgula. `tags.required` identifica as portas necessárias. Para VLAN use o índice de bridge correspondente em `tags.bridge.7`, por exemplo. Para alimentação por porta informe `tags.poeBase` compatível com o modelo. [IF-MIB](https://www.rfc-editor.org/rfc/rfc2863) e [Q-BRIDGE-MIB](https://www.rfc-editor.org/rfc/rfc4363). |
| `snmp` em fibra | Para `olt` ou `onu` associe à porta PON em `tags.pon`. Mapeie os OIDs exatos do fabricante em `metrics`. Em `rxDbm` use `OID\|100` para centésimos de dBm. Para `los` e `dyingGasp` use `OID\|1\|valor` para comparar com o código de alarme. Se a gestão não fornecer uma leitura, ela fica sem confirmação. |
| `ups` | Família `ups`. Lê fabricante, modelo, alimentação, bateria, temperatura e autonomia disponíveis via [UPS-MIB](https://www.rfc-editor.org/rfc/rfc1628). Um nobreak em bateria confirma o estado desse ponto. Para um agente que perdeu o sinal, só outra instalação recente da mesma unidade fornece uma observação independente. |
| `unifi` | URL HTTPS completa do detalhe do dispositivo adotado e `tags.id` esperado. O segredo é a chave da API. Modelo, revisão, estado, portas e PoE dependem do controlador. [UniFi Network](https://developer.ui.com/network/v11.0.97/getadopteddevicedetails). |
| `uisp` | Recurso individual do dispositivo ou rádio airMAX. Informe `tags.id` e, para validar o local, `tags.siteId`. O segredo é o token da API. Confirme o formato em `/api-docs/` da instalação. [Documentação do UISP](https://help.uisp.com/hc/en-us/articles/22590956856087-UISP-CRM-API-Usage). |
| `omada` | URL HTTPS de detalhe, `tags.id` com MAC no formato de pares separados por dois-pontos e, se necessário, `tags.online` e `tags.offline` com os códigos usados pelo controlador. Confira o método de autorização da versão. [Omada Open API](https://support.omadanetworks.com/id/document/139218/). |
| `redfish` | Recurso individual `ComputerSystem` com `tags.id` correspondente. Consulta energia, saúde, BIOS, RAM, identificação e etiqueta. Valide a capacidade no iDRAC, iLO ou controlador utilizado. [Esquemas Redfish](https://redfish.dmtf.org/schemas/v1/DSP0268_2025.2.pdf#page=399). |
| `system` | Em `address` use o nome de um serviço instalado localmente. Consulta o estado no Windows ou em systemd. Compare com uma verificação funcional do aplicativo. |
| `http` e `dns` | Para HTTP use um recurso de saúde, resposta 2xx e opcionalmente `tags.contains`. Acompanhe o prazo de validade do certificado quando a conexão TLS se completar. Para DNS informe o nome, opcionalmente `tags.resolver` e `tags.expected`. DNS exige modo rede. |
| `docker` | URL de um proxy autorizado para consulta de saúde e `tags.container`. O agente consulta o recurso individual do contêiner. Quando não há teste de saúde configurado, só pode afirmar o estado do processo. |
| `prometheus` | URL de um exportador com métricas numéricas simples sem rótulos. Associe `metrics.serviceUp` e `metrics.connections` aos nomes expostos. O exemplo de Firebird depende de um exportador instalado e autorizado na origem. |
| `backup` | Caminho absoluto de um arquivo, `tags.maxHours` entre 1 e 8.760 e `tags.sha256` opcional. A disponibilidade de um arquivo recente precisa ser complementada por um ensaio de restauração do aplicativo. |
| `import` | JSON local de equipamento com o mesmo `uid`, estado `up`, `down`, `degraded` ou `unknown`, e campos permitidos de inventário e métricas. Arquivo regular de até 4 MiB. Atualize atomicamente. |
| `flows` | NDJSON de intervalos sem sobreposição, até 8 MiB, por exemplo de [GoFlow2](https://github.com/netsampler/goflow2). Use `tags.network` como filtro CIDR e registros com `src_addr`, `proto`, `src_vlan` ou `vlan_id` e `bytes`. O agente resume até 100 combinações relevantes por leitura, sem conteúdo de pacotes. Não use esse recorte para faturamento. |

Em `import` e `flows` defina `tags.maxSeconds` de 10 a 86.400 segundos. O instante da observação é o de modificação do arquivo. Evite regravar um intervalo de tráfego já consolidado com horário diferente. O portal agrupa as observações por hora e permite consultar até 30 dias de fluxos, conforme a retenção.

### Dados extras do endpoint

O modo endpoint limita os conectores a `http`, `system`, `backup`, `docker`, `prometheus` e `redfish` para famílias de host, servidor ou serviço. A coleta de vizinhos e o cofre de uso único do portal dependem de uma instalação de rede.

Para incorporar indicadores já verificados pela equipe de gestão, grave `endpoint-status.json` na pasta privada e ajuste `endpointReportSeconds`. Exemplo de formato com **valores ilustrativos**.

```json
{
  "license": "Ativa",
  "warranty": "2028-04-30",
  "lastUpdate": "2026-12-20",
  "domain": "No domínio",
  "updates": 2,
  "avActive": true,
  "smartOK": true,
  "temperature": 43
}
```

Omita os campos desconhecidos. A licença aceita Ativa, Inativa, Expirada, Não verificada, Avaliação ou Isenta. O domínio aceita No domínio, Fora do domínio, Não verificado ou Não aplicável. O painel identifica a data do relatório. O agente não procura chaves de produto nem instala correções do sistema.

## 4 · Atender uma ocorrência

**Central.** Filtre cliente e unidade. A central apresenta os estados atuais e os incidentes em aberto. Em **Eventos**, filtre gravidade, intervalo e situação. Uma instalação sem sinal por três intervalos de 60 segundos gera um incidente. O servidor confere os estados também a cada 15 segundos. Leituras antigas ficam no histórico. Elas não comprovam o estado atual dos equipamentos.

**Equipamentos e topologia.** Compare os identificadores propostos com o patrimônio real. Confirme ou corrija as dependências no mapa. Uma falha comprovada no equipamento de origem reúne os impactos dos dependentes confirmados. Em **Endereços**, cadastre a sub-rede IPv4, o gateway e as reservas. Revise endereços associados a mais de um MAC. A sugestão de endereço livre usa só os registros conhecidos.

**Diagnóstico.** Leia a hipótese, as medições citadas, as lacunas e o próximo teste. Quando habilitada, a IA local pode priorizar uma das verificações apresentadas. O contexto contém números, horários e estados. Os arquivos de configuração, os segredos e os nomes de clientes ficam fora da consulta. A revisão do MikroTik compara os campos permitidos com a versão anterior. A análise segue disponível por regras se o modelo não responder.

**Chamado e contrato.** Em prévia, abra o chamado manualmente após conferir a causa. O modo automático aguarda a persistência da falha por um intervalo e respeita as permissões atuais, manutenção, pausa e intervalo entre chamados. Há um chamado por incidente. Havendo um único contrato ativo aplicável ao ativo e autorização, o vínculo e o SLA são registrados. Se faltar cobertura, encaminhe a inclusão pelo fluxo de contrato e aditivo. Descobertas e alertas não lançam cobranças. A recuperação do monitor encerra o incidente. Registre a solução e conclua o chamado no módulo de atendimento.

**Prontuário.** Selecione a unidade para exportar o documento técnico em Word ou PDF. Para encaminhar uma falha ao provedor, use o relatório do link específico e confira o período, a cobertura das medições e as lacunas antes de compartilhar. Os documentos podem conter nomes de equipamentos e endereços. Encaminhe-os somente a destinatários autorizados.

### Assistência visual com o cliente presente

1. Vincule o endpoint ao ativo. Confirme que há sinal recente, que o técnico tem `infra.support` e que o participante da unidade tem a permissão explícita `support.share`.
2. Solicite **Assistência visual** na ficha do endpoint. Explique o motivo e identifique o participante. O convite expira em três minutos.
3. O participante abre **Meu portal → Revisar convite** no computador indicado, fecha dados sensíveis, confirma o consentimento e escolhe uma aba ou janela. A indicação do equipamento é confirmada pelo participante. O navegador não atesta fisicamente a máquina.
4. O técnico acompanha imagens periódicas. Não há áudio, teclado, mouse ou gravação pelo portal. A imagem mais recente fica em memória. O usuário pode recusar, interromper no navegador ou usar **Parar compartilhamento**. O técnico também pode encerrar. O acesso expira em até 15 minutos e termina por inatividade de 15 segundos ou perda de permissão. A auditoria registra decisões e horários.

A escolha depende do suporte do navegador. Consulte a documentação da MDN sobre [seleção da janela](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getDisplayMedia) e [encerramento da captura](https://developer.mozilla.org/en-US/docs/Web/API/MediaStreamTrack/stop).

## 5 · Mudanças e recuperação em bancada

O portal só oferece as operações anunciadas pela instalação. **Atualizar leituras** repete a coleta. As demais ações exigem um segundo responsável para aprovar, uma justificativa e uma janela de até uma hora nos próximos sete dias. Confira o resumo, a versão inicial e os passos antes de autorizar em **Operações**. O portal revalida permissões e estado. Uma tarefa iniciada não é reenviada como outra tentativa.

- **RouterOS.** Use `bancada.exemplo.json` apenas como referência de forma. Confirme série, modelo, firmware, acesso de gestão e caminho de recuperação fora da sessão principal. Os marcadores locais `management=confirmed` e `recovery=verified` registram verificações já feitas pelo técnico. O perfil `dual-wan` ajusta a distância de duas rotas padrão, os identificadores de duas VLANs e a porta de escuta de uma interface WireGuard. As cinco entradas devem existir e estar desativadas. O perfil `staging` permite um subconjunto dos mesmos campos. O agente não cria interfaces, não ativa o tráfego e não publica regras de firewall.
- **Redfish.** O perfil `assetTag` só altera a etiqueta administrativa no sistema registrado, com ETag válido, modelo, série, firmware e acesso de recuperação confirmados. O campo `description` do recurso `system` representa `AssetTag`. Sem suporte verificado, a ação fica indisponível.
- **Backup.** O perfil `verify-zip` examina um arquivo ZIP cadastrado sem extraí-lo nem enviar o conteúdo. Aceita até 256 MiB comprimidos, 1 GiB descomprimido e 4.096 entradas. Ao concluir, valide em ambiente isolado se o aplicativo consegue recuperar os dados.
- **Versões.** Para configuração, o portal exige vínculo com o ativo e leitura completa. Uma alteração gera uma versão criptografada e comparável. Sem correspondência com uma operação validada, a autoria permanece sem confirmação. A restauração requer a cópia local do mesmo equipamento e a versão imediatamente anterior compatível no portal.
- **Interrupção.** Use **Operações → Detalhes → Interromper**. A autorização é verificada entre etapas. Uma alteração em andamento pode exigir reversão. O agente registra e relê a cópia antes da primeira escrita, confere cada passo e tenta desfazer o que mudou em caso de falha. Se faltar confirmação, pause o agente no portal, confira o equipamento e preserve os arquivos `pending-*.bin` e `recovery-*.bin` para análise. Um marcador pendente bloqueia novas mudanças. Não repita uma ação sem verificar o estado final.

Políticas de manutenção e pausa impedem novas intervenções autorizadas enquanto vigentes. A manutenção planejada também suprime a abertura de novos incidentes. A coleta local continua. Para interromper a coleta, pare o serviço na máquina autorizada.

## 6 · Atualizações assinadas

O ZIP de instalação inicial é conferido pelos resumos SHA-256. Para atualizações posteriores, o supervisor confere a assinatura Ed25519 de um manifesto de plataforma e versão. A chave privada fica **fora do projeto e dos agentes**. Os exemplos de comandos são para o responsável pela distribuição em uma estação de publicação, na raiz do código do portal.

1. Uma única vez, crie a chave em uma pasta privada já existente fora do repositório. Use uma frase própria com pelo menos 14 caracteres e guarde a chave protegida separadamente.
2. No assistente de coleta, informe somente a chave pública retornada. A configuração correspondente é `"release":{"directory":"portal","publicKey":"CHAVE_PUBLICA_BASE64URL"}`, com a chave pública real de 43 caracteres. Em bancada também é possível indicar em `directory` uma pasta local absoluta contendo o par publicado.
3. Compile, teste e confira o binário da próxima versão. O comando de publicação abaixo ilustra uma versão posterior fictícia. Confira o resultado de `nexo-agent version` no sistema correspondente. Assine o binário nativo da nova versão, sem compactação, em pasta de destino nova. A assinatura deve corresponder ao binário, à versão e à plataforma.

```sh
npm run agent:sign -- nova-chave /local-privado/assinatura.pem
npm run agent:sign -- publicar /local-privado/assinatura.pem 3.0.1 windows/amd64 /pacotes/nexo-agent.exe output/releases/windows-amd64
```

4. Disponibilize no servidor somente `manifest.json` e `nexo-agent.bin` sob `output/releases/<plataforma>`. Exemplos de pasta são `linux-arm64` e `windows-amd64`. Preserve a publicação anterior em diretório separado. Não sobrescreva arquivos em uso por uma operação aberta.
5. Quando o supervisor reconhecer uma versão mais nova, em **Agentes → Grupo piloto** selecione até 25 instalações da mesma empresa. Cada instalação recebe sua própria proposta. A outra pessoa verifica a versão, o SHA-256, o horário e o escopo antes de aprovar cada uma.
6. Durante a preparação, a operação permanece **Em execução**. O supervisor volta a conferir a janela e a autorização antes de iniciar o novo binário. A opção **Interromper** pode cancelar a ativação após a transferência. O resultado **Validada** exige a confirmação de saúde e comunicação. Confira a versão no portal nos ciclos seguintes. Sem sinal de saúde na ativação, o supervisor preserva a versão anterior. Uma falha posterior permite retornar à anterior se ela confirmar comunicação. Só amplie a distribuição depois do aceite do grupo.

## 7 · Continuidade e incidentes de instalação

| Sintoma | Ação |
| --- | --- |
| Código não aceito | Confira validade, uso prévio, origem, relógio e vínculo. Em resposta perdida use o mesmo código e a mesma pasta para recuperar a identidade local. Se necessário revogue o vínculo antigo antes de parear de novo. |
| Sem comunicação | Confira `status` local, serviço, DNS do portal, TLS, horário e rota de saída. O agente repete tentativas com intervalo progressivo limitado pelo intervalo de sinal. Recusa de identidade exige verificar a revogação ou sincronizar o relógio antes de reiniciar. |
| Fila alta | Preserve o estado. O agente prioriza resultados e observações recentes, enviando até 64 lotes por passagem. Cada lote contém até 128 leituras. O limite em MiB ou de 10.000 lotes descarta primeiro as medições mais antigas. Confira a contagem de descartes na aba Agentes. |
| Sensor sem dados | Verifique permissões, origem, formato, versão do modelo e prazo da coleta. Uma origem de gestão sem resposta pode deixar a disponibilidade desconhecida mesmo com a máquina ligada. |
| Dúvida após alteração | Interrompa novas autorizações, preserve as versões e confira a situação no equipamento por um caminho independente. Registre os passos e a solução no chamado. |
| Restauração do portal | Restaure a cópia protegida em uma pasta nova, confira a integridade e os contratos e reautorize cada instalação. O processo invalida as identidades antigas, códigos, permissões de uso e tarefas pendentes. Não reutilize uma pasta privada de outra instalação. |

O padrão é de 30 dias de medições. A limpeza periódica segue a política de cada agente para amostras, fluxos associados e eventos sem incidente. O inventário atual, o histórico de endereços, as versões, os chamados, os incidentes e a auditoria têm ciclo próprio e devem ser considerados no dimensionamento do disco. Proteja os arquivos locais, as cópias e os relatórios exportados de acordo com a política de cada cliente.
