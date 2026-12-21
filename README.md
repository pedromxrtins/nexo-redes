# Nexo · Redes, contratos e suporte

O Nexo reúne clientes, contratos, cobranças, equipamentos, chamados e cópias de configuração. A instalação local começa com uma conta administrativa e sem clientes, serviços, contratos ou lançamentos de exemplo. Os dados da operação ficam em SQLite no computador que executa o portal.

[Acesso local](http://127.0.0.1:4317) · [Guia de operação](docs/OPERACAO.md) · [Cópia e recuperação](docs/OPERACAO.md#recuperação-do-portal)

[Guia de gestão da TechPF](docs/GESTAO.md) · [Permissões e rotas](docs/MATRIZ-DE-PERMISSOES.md) · [Homologação da versão 2.0](docs/HOMOLOGACAO.md)

## Primeiro acesso no Windows

1. Instale o Node.js 24.14 ou mais recente, com npm. Baixe o projeto e extraia a pasta se estiver em um ZIP.
2. Abra **Iniciar-Nexo.cmd** e escolha **1**. A primeira instalação precisa de internet para baixar as dependências. Mantenha a janela aberta.
3. Entre em [http://127.0.0.1:4317](http://127.0.0.1:4317) com o usuário `admin` e a senha `admin`.
4. Clique em **Trocar senha inicial**. Informe seu nome e uma senha pessoal com pelo menos 12 caracteres. Você pode adicionar o e-mail e configurar o autenticador nessa mesma tela.
5. Em **Novo cliente**, cadastre uma pessoa física ou jurídica. A unidade inicial é opcional. Você pode cadastrar unidades e contatos na ficha depois.
6. Em **Contratos → Catálogo de serviços**, defina os serviços prestados. Crie a primeira proposta ou importe um contrato assinado. Para atendimento avulso, use **Tabelas de preços → Condições avulsas** e emita a cobrança em **Financeiro**.

> **Proteja o primeiro acesso.** Troque a senha antes de cadastrar informações reais. A senha inicial vale somente na instalação local vazia. Reiniciar ou atualizar o Nexo preserva a senha escolhida. O acesso por outro dispositivo exige uma [configuração HTTPS separada](docs/OPERACAO.md#acesso-em-outro-dispositivo).

Para encerrar, pressione **Ctrl+C** na janela do servidor ou escolha **2** no iniciador. Os registros ficam em `.data/private/`. Preserve o arquivo `vault.key` junto com o banco `nexo.sqlite`. Faça cópias protegidas regularmente.

![Painel de uma instalação nova com os contadores zerados e a ação Novo cliente](docs/painel.png)

## Rotina de trabalho

| Área | Como usar |
| --- | --- |
| Clientes | Cadastre pessoas, unidades, endereços e contatos. As abas Contratos e Financeiro abrem os registros de origem. |
| Contratos | Prepare propostas, PDFs e assinaturas. Acompanhe aprovações, cobertura, horas, visitas, aditivos, reajustes, renovações e encerramento. |
| Financeiro | Confira lançamentos previstos, pagamentos parciais ou integrais, comprovantes, descontos, estornos e projeção de seis meses. |
| Inventário | Registre equipamentos e referências de um cofre externo. Busque por cliente, protocolo, IP ou equipamento com **Ctrl+K**. |
| Chamados | Atribua responsáveis, vincule equipamentos e acompanhe a conversa com o solicitante. Separe as notas internas das respostas públicas. |
| Pendências e backups | Acompanhe tarefas de cada equipamento, registre alterações e guarde versões antes e depois do atendimento. |
| Diagnóstico | Analise uma exportação revisada do RouterOS e as medições de Wi-Fi feitas na visita. Salve o relatório e imprima em PDF. O resumo assistido por Ollama é opcional. |
| Configurador MikroTik | Prepare e revise uma proposta de contingência ou balanceamento PCC para dois a quatro links IPv4 estáticos. O arquivo fica disponível após o registro dos testes de bancada. |
| Equipe e acessos | Convide administradores, profissionais da equipe e clientes por unidade. Consulte as ações operacionais em **Auditoria**. |
| Permissões | Personalize os seis perfis iniciais, combine funções, configure exceções por conta e restrinja clientes e unidades. |
| Locações | Cadastre kits Starlink, consulte a agenda e registre reservas, vistorias, devoluções e pagamentos manuais. |

O diagnóstico depende dos dados fornecidos pelo consultor. O Nexo não faz varreduras de rede, não mede o Wi-Fi à distância nem aplica mudanças em roteadores. Confira os [limites do configurador](docs/OPERACAO.md#bancada-mikrotik) antes de usar uma proposta.

## Atualização para a versão 2.0

Faça uma [cópia recuperável](docs/OPERACAO.md#recuperação-do-portal), encerre o servidor anterior e preserve a pasta de dados. Atualize o código e rode `npm ci` e `npm start`. A abertura atualiza o esquema SQLite para a versão 3. Os cadastros existentes são mantidos, inclusive senhas, equipamentos e chamados. Não abra uma base atualizada com a versão antiga do programa.

As rotinas de vigência e cobrança dependem do servidor em execução. Avisos e envio de propostas usam o portal. O registro da assinatura é externo, com envio do PDF assinado. Não há integração fiscal, bancária ou com plataformas de assinatura.

## Instalação pelo terminal

Com acesso ao repositório, execute no PowerShell com Git e Node.js instalados.

```powershell
git clone https://github.com/pedromxrtins/nexo-redes.git
Set-Location nexo-redes
npm ci
npm start
```

O servidor escuta em `127.0.0.1:4317`. Para mudar a porta, defina `PORT` antes de iniciar. Para usar outra pasta, defina `NEXO_DATA_DIR` com o caminho que deve conter a subpasta `private`. Uma nova pasta vazia inicia uma instalação independente.

| Comando | Resultado |
| --- | --- |
| `npm start` | Compila a interface e inicia o portal local. |
| `npm start -- --sem-ia` | Desativa o resumo por modelo local. A análise por regras continua disponível. |
| `npm run parar` | Solicita o encerramento da instância desta pasta de dados e porta. |
| `npm run backup` | Cria um arquivo protegido em `copias/`. A senha é solicitada no terminal. |
| `npm run build` e `npm run serve` | Verifica os tipos e compila, depois serve a interface já compilada. |
| `npm run matrix` | Executa os testes do servidor e regenera a matriz pelas autorizações e chamadas HTTP observadas. |
| `npm run verify` | Compila, confere a matriz e executa os testes do servidor e do navegador em bases temporárias. |
| `npm run test:ia` | Valida o fluxo opcional com um modelo de texto já instalado no Ollama. |

O Playwright usa o Chrome instalado no caminho padrão do Windows ou o Chromium do Playwright. Se precisar instalar o navegador para os testes, use `npx playwright install chromium`.

## Código e dados

A interface React e TypeScript está em `src/`. O Express e o esquema SQLite ficam em `server/`. As regras de análise e configuração ficam em `shared/`. A pasta `scripts/` contém os utilitários de operação. Os cenários fictícios pertencem aos testes em `tests/`. O servidor inicia sem importar esses dados.

O repositório contém o código e as instruções de instalação. Bancos, chaves, cópias protegidas e arquivos de configuração dos clientes ficam fora do Git. Consulte o [guia de operação](docs/OPERACAO.md) para recuperar uma instalação ou habilitar o acesso por HTTPS.
