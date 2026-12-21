import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'
import { instance } from '../tests/fixture.ts'
import { protectedRoutes } from '../server/access/routes.ts'
import { profiles } from '../server/access/policy.ts'
import { fieldGuards } from '../server/access/fields.ts'
import { groups, permissions, keys, jobs, externalCeiling } from '../shared/permissions.ts'
import { reviewRights } from '../server/access/reviews.ts'
import { reviewNames, type Category } from '../shared/contracts.ts'
import assert from 'node:assert/strict'

mkdirSync('tmp', { recursive: true })
const dir = mkdtempSync(join('tmp', 'routes-'))
const tests = readdirSync('tests')
  .filter((x) => x.endsWith('.test.ts'))
  .map((n) => join('tests', n))
const result = spawnSync(process.execPath, ['--test', ...tests], {
  stdio: 'inherit',
  env: { ...process.env, NEXO_TEST_ROUTES: dir },
})
if (result.status !== 0) throw new Error('Corrija os testes antes de atualizar a matriz.')
const calls = new Map<string, Set<number>>()
for (const file of readdirSync(dir)) {
  for (const line of readFileSync(join(dir, file), 'utf8').trim().split('\n')) {
    const [path, status] = JSON.parse(line) as [string, number]
    const codes = calls.get(path) ?? new Set<number>()
    codes.add(status)
    calls.set(path, codes)
  }
}
const session = await instance(false)
const pool = profiles(session.store)
const service = JSON.parse(
  session.store.one<{ permissions: string }>(
    "SELECT permissions FROM service_identities WHERE name='rotinas'",
  )!.permissions,
) as string[]
await session.close()
assert.deepEqual(service, [...jobs])
const md: string[] = []
const add = (...lines: string[]) => md.push(...lines)
const row = (...fields: string[]) => add('| ' + fields.join(' | ') + ' |')
const header = (...fields: string[]) => {
  row(...fields)
  row(...fields.map(() => '---'))
}
const code = (v: string) => String.fromCharCode(96) + v + String.fromCharCode(96)
const routes = [...protectedRoutes.entries()].sort(([a], [b]) => a.localeCompare(b, 'en'))
add(
  '# Matriz de permissões do Nexo',
  '',
  'Gerada por ' +
    code('npm run matrix') +
    ' a partir de um banco novo, das rotas registradas pela aplicação e das respostas HTTP durante os testes. O processo interrompe a geração se faltar um dos três resultados esperados em qualquer rota da matriz.',
  '',
  'Há ' +
    keys.length +
    ' permissões de usuário, ' +
    jobs.length +
    ' atribuições exclusivas do serviço e ' +
    routes.length +
    ' rotas integradas ao controle granular, incluindo a administração de contas e a operação técnica. A conta, os vínculos e as restrições individuais são resolvidos a cada solicitação. Os perfis podem ser personalizados após a instalação.',
  '',
  'Cada coluna mostra a concessão inicial. O acesso efetivo ainda depende da entrada no módulo, da leitura do registro, dos clientes e unidades autorizados, da situação, dos campos e das regras de aprovação. O bloqueio individual prevalece. O portal externo recebe o subconjunto autorizado da sua unidade. Um administrador pode liberar expressamente a consulta contratual de outras unidades da mesma empresa. Chamados e inventário permanecem na unidade do convite. Documentos exigem compartilhamento.',
  '',
  '## Perfis iniciais',
  '',
)
for (const group of groups) {
  add('### ' + group, '')
  header('Permissão', 'Operação', ...pool.map((p) => p.name))
  for (const k of keys.filter((k) => permissions[k][0] === group)) {
    assert.ok(routes.some(([, v]) => v === k) || fieldGuards[k], k)
    row(
      code(k),
      permissions[k][1],
      ...pool.map((p) =>
        p.permissions.includes(k) && (p.code !== 'client' || externalCeiling.includes(k))
          ? p.code === 'client'
            ? 'Próprio'
            : 'Sim'
          : '—',
      ),
    )
  }
  add('')
}
add(
  '## Aprovações',
  '',
  'Em uma instalação limpa, cada operação exige uma decisão simples de uma conta com a permissão indicada. As regras por faixa de valor e percentual usam limites inclusivos. A escolha de perfis e pessoas restringe o conjunto de aprovadores. O pedido guarda uma cópia da regra utilizada. A permissão da pessoa é verificada novamente ao votar.',
  '',
)
header('Categoria', 'Permissão exigida')
for (const category of Object.keys(reviewNames) as Category[])
  row(reviewNames[category], code(reviewRights[category]))
add(
  '',
  '## Permissões adicionais de campo ou vínculo',
  '',
  'A tabela identifica autorizações que complementam as rotas. Inclui a administração das contas preexistentes em ' +
    code('POST /api/users') +
    ' e ' +
    code('PATCH /api/users/:id') +
    '.',
  '',
)
header('Permissão', 'Ponto de aplicação')
for (const [k, note] of Object.entries(fieldGuards)) row(code(k), note)
add(
  '',
  '## Identidade das rotinas',
  '',
  'Não possui sessão interativa. Cada rotina confere a própria permissão e verifica novamente a vigência, os documentos e as aprovações necessárias. Nenhuma rotina vota.',
  '',
)
for (const k of service) add('- ' + code(k))
add(
  '',
  '## Rotas e respostas observadas',
  '',
  'As colunas 401 e 403 correspondem às requisições diretas sem sessão e com a permissão principal revogada. As chamadas de sucesso usam dados temporários em SQLite e a aplicação HTTP real. O teste automático da rota de CEP substitui apenas o serviço externo para funcionar sem internet. Retornos 404 também podem ocultar registros alheios.',
  '',
  '### Regras comuns',
  '',
  '- A autorização de operação técnica preserva as regras de administrador e técnico existentes. Uma conta de cliente mantém o fluxo legado de abertura, resposta, anexo e reabertura apenas nos próprios chamados. Perfis internos sem essa autorização não recebem mensagens, cofre, arquivos, endereços de rede ou relatórios técnicos.',
  '- Ações e consultas de um contrato ou proposta exigem a visualização correspondente, além da permissão específica. O servidor confere o escopo e os estados aceitos.',
  '- Valores e exportações comerciais respeitam a consulta comercial. Documentos confidenciais têm autorização adicional. A previsão e as cobranças vinculadas exigem permissões independentes do Financeiro.',
  '- Operações em perfis e contas conferem os limites de quem administra. Ações financeiras são validadas sobre a cobrança e seus vínculos.',
  '',
)
header('Método e caminho', 'Permissão principal', 'Sucesso', '401', '403')
for (const [path, k] of routes) {
  const codes = Array.from(calls.get(path) || [])
  const ok = codes.filter((v) => v >= 200 && v < 300)
  assert.ok(ok.length && codes.includes(401) && codes.includes(403), path + ' · HTTP ' + codes.join(', '))
  row(code(path), code(k), ok.join(', '), 'Sim', 'Sim')
}
add('')
const content = md.join('\n')
const target = join('docs', 'MATRIZ-DE-PERMISSOES.md')
if (process.argv.includes('--check'))
  assert.equal(
    readFileSync(target, 'utf8').replaceAll('\r', ''),
    content,
    'Atualize a matriz com npm run matrix.',
  )
else writeFileSync(target, content, 'utf8')
console.log(
  'Matriz validada em ' + routes.length + ' rotas e ' + (keys.length + jobs.length) + ' permissões.',
)
