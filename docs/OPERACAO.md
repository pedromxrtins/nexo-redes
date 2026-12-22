# Operação do Nexo

[Voltar ao início](../README.md) · [Acesso local](http://127.0.0.1:4317) · [Recuperação do portal](#recuperação-do-portal)

[Clientes, contratos e financeiro](GESTAO.md) · [Perfis e permissões](MATRIZ-DE-PERMISSOES.md) · [Homologação de gestão](HOMOLOGACAO.md) · [Agentes](AGENTE.md) · [Aceite de infraestrutura](ACEITE-INFRAESTRUTURA.md)

## Primeiro acesso

1. Abra **Iniciar-Nexo.cmd**, escolha **1** e aguarde a mensagem **PORTAL LOCAL**. Acesse [127.0.0.1:4317](http://127.0.0.1:4317) no computador do servidor.
2. Use `admin` no campo **Usuário ou e-mail** e `admin` em **Senha**. O portal cria essa conta uma única vez, ao abrir uma base local vazia.
3. Em **Trocar senha inicial**, escolha uma senha pessoal com pelo menos 12 caracteres. Atualize o nome e, se desejar, o e-mail. O usuário `admin` continua válido. As outras sessões da conta são encerradas ao salvar. Para voltar a esse formulário, abra **Minha conta → Senha e segurança**.
4. Em **Ativar autenticador**, leia o QR com seu aplicativo, informe o código de seis dígitos e salve. A tela oferece a chave manual caso não possa usar a câmera. O QR precisa ser confirmado em até dez minutos. Cada código é aceito uma vez. Se preciso, aguarde o seguinte e confira a hora dos dispositivos.
5. Em **Novo cliente**, informe os dados cadastrais. Você pode adiar a criação da matriz e cadastrar a unidade pela ficha. Ajuste a retenção desejada. Cadastre os equipamentos na ficha e informe a versão do sistema para poder vincular cópias.
6. Em **Equipe e acessos → Novo acesso**, escolha o tipo de conta. Para **Equipe interna**, selecione o perfil de trabalho e as empresas. Para **Cliente**, escolha a unidade do convite. Entregue o código por um canal privado. Ele vale por 24 horas e a pessoa o informa em **Tenho um código de ativação**. O envio é manual.
7. Valide uma segunda conta administrativa de confiança antes de depender do portal para a operação. Ela pode redefinir o acesso da primeira conta. Não há recuperação por e-mail. Preserve uma forma de recuperar o autenticador em local protegido.

![Tela de acesso local sem campos preenchidos](acesso.png)

### Quem acessa cada registro

O convite define o tipo da conta e os vínculos originais. Use **Permissões → Usuários e escopo** para atribuir os perfis comerciais e financeiros. O perfil de trabalho pode ser escolhido já no convite da equipe. Somente os perfis com a permissão de operação técnica acessam chamados completos, equipamentos, cofre e arquivos de rede. Os acessos administrativos e técnicos originais foram mantidos na atualização.

| Conta inicial | Escopo |
| --- | --- |
| Administrador | Todas as empresas. Gerencia acessos, retenção, exclusão de versões e auditoria. O primeiro administrador local pode ativar o autenticador posteriormente. Os administradores convidados precisam dele para ativar a conta. |
| Equipe interna · Técnico | Empresas atribuídas. Consulta os cadastros, registra horas e visitas e administra chamados, equipamentos, pendências, relatórios e arquivos técnicos. O perfil inicial restringe as condições comerciais. Autenticador obrigatório. |
| Equipe interna · Perfis de gestão | Diretoria, Comercial, Financeiro ou perfil personalizado nas empresas autorizadas. As fichas completas da operação técnica exigem permissão própria. |
| Cliente | Próprios chamados, respostas públicas e seus anexos. Vê os equipamentos compartilhados da unidade, propostas publicadas, contratos formalizados e documentos disponibilizados. A consulta contratual de filiais da mesma empresa exige autorização expressa. |

A sessão expira após 30 minutos sem atividade ou 12 horas no total. As alterações de conta em **Equipe e acessos** encerram as sessões da pessoa. As regras alteradas em **Permissões** valem na próxima requisição, inclusive com sessão aberta. **Revogar** bloqueia o acesso. Ao retirar uma empresa ou revogar uma conta, o administrador assume os chamados e as pendências em aberto que perderiam o responsável. Se o autor da alteração também perder a operação técnica, outro administrador ativo e habilitado recebe os itens. O histórico concluído fica preservado. **Redefinir acesso** gera outro convite, invalida senha e autenticador e mantém as empresas atribuídas.

O acesso ao cofre externo é independente. Conceda e revogue as permissões também no cofre. Na ficha do inventário, o Nexo armazena a referência informada e registra sua consulta. As credenciais de leitura do monitoramento têm um [fluxo separado](AGENTE.md#credenciais-de-leitura), com finalidade, versão e uso autorizado. Consulte as práticas da [OWASP sobre segredos](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) e [isolamento entre empresas](https://cheatsheetseries.owasp.org/cheatsheets/Multi_Tenant_Security_Cheat_Sheet.html).

## Rotina de atendimento

1. Abra o chamado na unidade correta. Para um chamado aberto pela consultoria aparecer no portal do cliente, vincule a conta do solicitante. Um nome avulso apenas identifica quem pediu atendimento.
2. Assuma o chamado, confirme o impacto e vincule os equipamentos. Use **Nota interna** para evidências reservadas e **Resposta pública** para o solicitante. Cada mensagem aceita um PDF, PNG ou JPEG de até 5 MB. Revise a visibilidade antes de enviar. A validação de tipo não equivale a uma varredura antivírus.
3. Na ficha, registre modelo, sistema, série, IP e localização. Em **Referência do cofre**, informe o caminho do item, um ID ou um endereço HTTPS permanente sem credenciais ou parâmetros. Nunca cole senhas em notas, anexos ou mensagens.
4. Antes de alterar um equipamento autorizado, guarde uma cópia vinculada ao chamado com o momento **Antes**. Atualize a ficha após a alteração. Se apenas a configuração mudou, marque o campo correspondente. Guarde o novo arquivo com **Depois**. Para cópias periódicas, use **Rotina**.
5. Registre o teste realizado e a solução pública. Quando o solicitante responde a um chamado em **Aguardando cliente**, o atendimento é retomado. Confira os responsáveis e prazos em **Pendências** antes de encerrar a visita.

### Arquivos de equipamento

- **Backup binário** · `.backup` de até 16 MB. Gere o arquivo com senha explícita no RouterOS e mantenha a senha no cofre. O portal exige confirmação do técnico, sem verificar a proteção interna do binário. Planeje a restauração no mesmo equipamento e versão e valide em bancada. Consulte a [documentação de backup da MikroTik](https://manual.mikrotik.com/docs/getting-started/configuration-management/backup/).
- **Exportação** · `.rsc` ou `.txt` em UTF-8 de até 1 MB. Remova credenciais, scripts e informações desnecessárias. A verificação automática sinaliza padrões conhecidos e exige revisão humana. Use o texto para análise. Consulte a [documentação de configuração da MikroTik](https://manual.mikrotik.com/docs/getting-started/configuration-management/).
- **Pendência automática** · é encerrada por uma cópia binária **Depois** ou **Rotina** que cubra a última alteração e corresponda à versão atual. Uma exportação ou cópia **Antes** deixa a tarefa em aberto. As tarefas sobrevivem ao encerramento do chamado.
- **Retenção** · por padrão, 180 dias. O administrador pode escolher de 7 a 3.650 dias para novas cópias. O vencimento remove o conteúdo, mantém o registro e pode reabrir a pendência. A regra não alcança anexos de mensagens, cópias externas já geradas e arquivos baixados. Defina a guarda desses itens separadamente.

## Recuperação do portal

O arquivo `.nexo` inclui a base e a chave necessárias à restauração. A senha da cópia protege o conjunto. Guarde-a separadamente em um cofre. Use um terminal interativo na raiz do projeto e escolha nomes novos em cada execução.

```powershell
npm run backup -- copias\nexo-01.nexo
npm run restore -- copias\nexo-01.nexo restauracao-01
```

O arquivo inclui também os perfis, contratos, versões, documentos, cobranças, comprovantes e auditoria. A primeira operação pede uma senha de pelo menos 14 caracteres e confirmação. A restauração pede a mesma senha, valida a integridade da base, os vínculos e a leitura dos conteúdos protegidos. O destino precisa ser uma pasta inexistente. Sessões e convites não são restaurados. A cópia inclui o estado da infraestrutura, as medições, o histórico criptografado das configurações e as credenciais de leitura protegidas. A restauração revoga os agentes antigos, encerra incidentes ativos e marca tarefas pendentes para revisão. Confirme a unidade, revogue as credenciais antigas nos equipamentos e faça novo pareamento. Os arquivos de estado de cada máquina não fazem parte desta cópia.

As contas ativadas continuam com a senha e o autenticador anteriores. Volte a convidar as pessoas com ativação pendente.

Para conferir a cópia em outra porta, abra uma nova janela de PowerShell na raiz do projeto e use um perfil separado do navegador. Feche esse terminal ao terminar para descartar as variáveis temporárias.

```powershell
$env:NEXO_DATA_DIR = (Resolve-Path .\restauracao-01).Path
$env:PORT = '4328'
npm start
```

Acesse [127.0.0.1:4328](http://127.0.0.1:4328). Confira um vínculo entre cliente, ficha, chamado e arquivo. Baixe uma versão e compare-a com a original. Confira um contrato, seu PDF, os valores recebidos e o saldo. Uma base restaurada em execução também processa rotinas. Mantenha a restauração de teste isolada das operações.

Restrinja o acesso às pastas de dados e cópias, use proteção de disco e guarde uma cópia verificada fora do computador. Os conteúdos dos arquivos, referências do cofre e segredos de autenticação usam AES-256-GCM. A chave local `vault.key` fica junto do arquivo `nexo.sqlite`. As fichas, mensagens, metadados e registros da base local ficam legíveis para quem tem acesso à pasta. Não apague nem substitua a chave. Proteja também as pastas de teste restauradas.

## Monitoramento de infraestrutura

Use a ficha da unidade ou **Monitoramento → Agentes**. Escolha o sistema do coletor, confira o ZIP e emita o código para uma instalação autorizada. Acompanhe a primeira coleta em **Central**. A primeira política usa prévia de chamados. Teste a qualidade do alerta antes de mudar a política.

Em **Equipamentos**, confira IP, série e fonte. Vincule o ativo e revise a cobertura contratual. Em **Topologia**, confirme as dependências físicas. Um dispositivo em estado desconhecido pode ser apenas uma entrada do cache. Uma instalação sem sinal informa uma lacuna na observação. Confira os dados independentes antes de concluir a causa.

Para instruções de instalação, controle de credenciais, atualização, consentimento e registros de operação, consulte o [guia do agente](AGENTE.md). Confira as [evidências por meta](ACEITE-INFRAESTRUTURA.md) antes do piloto de campo.

## Diagnóstico de rede

Obtenha autorização e revise o texto antes de selecioná-lo. O navegador interpreta localmente um subconjunto de entradas `add` de endereçamento, rotas, clientes DHCP/PPPoE e filtros IPv4 do RouterOS. A leitura ignora entradas desativadas reconhecidas. O relatório salva os resultados, medições e parecer. A guarda da exportação bruta é uma operação separada em **Backups**.

Registre o nível de sinal em dBm e a perda percentual no ambiente afetado e em um ponto de referência. Os avisos abaixo de −70 dBm ou acima de 2% de perda são critérios iniciais de triagem. Valide-os em campo. A contagem de rotas ou regras não comprova a disponibilidade do link, redundância ou eficácia do firewall.

O diagnóstico oferece **Resumir com IA local** depois que você seleciona uma ficha e analisa os dados. Ao confirmar, o Nexo inicia um processo temporário do Ollama no próprio computador com a nuvem desativada, seleciona um modelo de texto instalado e encerra o processo ao concluir. A escolha padrão prioriza o menor modelo elegível. Para definir outro, informe o nome instalado em `NEXO_OLLAMA_MODEL` antes de executar `npm start`. O Nexo não instala modelos.

A solicitação ao modelo contém apenas os dados exibidos na revisão. A API do Nexo também recebe o identificador da ficha para validar o acesso. O portal calcula as contagens e os extremos das medições. O modelo usa uma [resposta estruturada do Ollama](https://docs.ollama.com/capabilities/structured-outputs) para priorizar uma verificação dentre as compatíveis com as evidências. Revise o parecer antes de salvar ou compartilhar. Sem IA, as evidências e os testes sugeridos continuam disponíveis. Para desativar o recurso, use `npm start -- --sem-ia`. Confira a [configuração local do Ollama](https://docs.ollama.com/faq).

## Bancada MikroTik

O configurador gera propostas para portas Ethernet livres de um roteador sem configuração anterior. Preencha os endereços a partir do projeto da instalação. O cadastro de um modelo no formulário não certifica sua compatibilidade física.

- Há modelos iniciais para hEX (RB750Gr3 e E50UG), hAP ax² e RB4011iGS+RM. O formulário aceita versões numéricas do RouterOS 7 a partir da 7.12. Modelo e versão precisam coincidir com a ficha.
- Selecione dois a quatro links IPv4 estáticos e uma LAN privada entre ether1 e ether5, sem repetir portas ou redes. Os dispositivos da LAN precisam de IP e DNS manuais. O gerador bloqueia DHCP e PPPoE como links. Revise IPv6, gestão local e serviços separadamente.
- **Contingência** prioriza o primeiro link disponível. **Balanceamento PCC** distribui pares de endereços entre as rotas. O teste por ping verifica apenas o gateway. Uma falha além dele pode passar despercebida. Consulte a MikroTik sobre [contingência](https://manual.mikrotik.com/docs/high-availability-solutions/load-balancing/failover-wan-backup/) e [PCC](https://manual.mikrotik.com/docs/high-availability-solutions/load-balancing/per-connection-classifier/).
- Revise a prévia em texto e teste em bancada isolada. O download `.rsc` exige registro de cinco verificações e das evidências pelo técnico. O portal não executa esses testes. Antes de qualquer mudança em rede de cliente, combine aprovação, janela de manutenção e plano de retorno.

![Configurador com os campos de endereçamento em branco](configurador.png)

## Acesso em outro dispositivo

A instalação padrão atende somente em `127.0.0.1`. O acesso externo requer um proxy reverso HTTPS instalado no mesmo computador.

- **Base local já inicializada** — troque a senha inicial e ative o autenticador do administrador antes de mudar a origem. Encerre o servidor local com **Ctrl+C** ou `npm run parar`. Quando um administrador ativo com senha ainda está sem autenticador, o serviço com origem HTTPS recusa a inicialização.
- **Base nova iniciada diretamente com HTTPS** — o terminal exibe um código de primeiro acesso de uso único com validade de 30 minutos. Abra a origem configurada, informe o código, cadastre nome, e-mail e senha e confirme o autenticador. O acesso inicial `admin` / `admin` é exclusivo do modo local.

Defina a origem que o navegador usará. O endereço abaixo é ilustrativo. Nenhum domínio, certificado ou proxy é provisionado pelo projeto.

```powershell
$env:NEXO_ORIGIN = 'https://suporte.exemplo.com.br'
npm start
```

Use a origem exata, sem caminho. O proxy deve atender o nome configurado com certificado válido, encaminhar ao servidor em `127.0.0.1:4317`, preservar o `Host` e substituir `X-Forwarded-Proto` por `https`. Configure o limite de upload no proxy para aceitar os arquivos permitidos. Restrinja o acesso às pessoas autorizadas. A sessão via proxy usa cookie `Secure`, `HttpOnly` e `SameSite=Strict`. Veja as orientações de [proxy do Express](https://expressjs.com/en/guide/behind-proxies/) e de [gestão de sessões da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

Antes de liberar para clientes, revise hospedagem, permissões de disco, atualizações, controle de tráfego, tratamento de anexos e privacidade. Confira o login, os convites e o isolamento de empresas com contas distintas. Valide também o envio de um anexo e o encerramento da sessão em um segundo dispositivo.

## Kits Starlink

O módulo **Locações** vem ativo para administradores. Antes de oferecer o serviço, confirme as [condições aplicáveis ao plano no Brasil](https://starlink.com/br/legal) com a Starlink.

1. Em **Novo kit**, registre nome e número de série.
2. Em **Nova reserva**, escolha um kit ativo, registre locatário, período e valor. A agenda inclui o dia da devolução e impede conflitos.
3. Registre a vistoria de retirada e a vistoria de devolução. Atualize manualmente o status de pagamento.

O módulo não processa cobranças nem altera serviços da Starlink. Para ocultá-lo, defina `$env:NEXO_LOCACOES = '0'` no PowerShell antes de iniciar o portal. A alteração preserva os registros existentes.
