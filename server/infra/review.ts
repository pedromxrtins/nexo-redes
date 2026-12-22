import type { Diagnosis, Snapshot } from '../../shared/infra.ts'

type Review = NonNullable<Diagnosis['review']>[number]
type Resource = Snapshot[number]
function groups(data: Snapshot, fields: (keyof Resource['values'])[]) {
  const groups = new Map<string, Resource[]>()
  for (const item of data) {
    if (fields.some((k) => !item.values[k])) continue
    const key = JSON.stringify(fields.map((k) => item.values[k]))
    const list = groups.get(key) ?? []
    list.push(item)
    groups.set(key, list)
  }
  return [...groups.values()].filter((s) => s.length > 1)
}
// A revisão compara somente os campos presentes na cópia normalizada. Não gera escrita.
export function reviewRouter(snapshot: Snapshot, version: number, links: number, previous?: Snapshot) {
  const notes: Review[] = []
  const live = snapshot.filter((v) => v.values.disabled === 'false')
  const routes = live.filter(
    (v) =>
      v.section === 'route' &&
      v.values.destination === '0.0.0.0/0' &&
      (!v.values.role || v.values.role === 'main'),
  )
  const cite = (rows: Resource[]) =>
    'Cópia v' +
    version +
    ' · ' +
    rows
      .slice(0, 8)
      .map((v) => v.section + ' ' + v.key)
      .join(', ') +
    (rows.length > 8 ? ' e outros' : '') +
    '. '
  const propose = (
    change: string,
    why: string,
    impact: string,
    steps: string[],
    checks: string[],
    risk = 'Moderado',
  ) => {
    notes.push({
      change,
      why,
      impact,
      steps,
      checks,
      risk,
      recovery:
        'A análise não altera o roteador. Para uma intervenção, conferir a cópia v' +
        version +
        ' e autorizar separadamente a reversão dos campos gerenciados.',
    })
  }
  if (links > 1 && new Set(routes.map((v) => v.values.gateway).filter(Boolean)).size < 2)
    propose(
      'Conferir a contingência dos provedores',
      'Cópia v' +
        version +
        ' · Há ' +
        links +
        ' sondas de link e menos de duas saídas estáticas habilitadas na tabela principal. As rotas dinâmicas ficam fora desta cópia.',
      'O caminho de reserva ainda precisa de confirmação. Uma rota dinâmica ou outra tabela pode atender o tráfego.',
      [
        'Comparar cada sonda com o gateway cadastrado e a tabela em uso',
        'Em bancada, repetir o teste por cada origem e registrar qual saída assumiu o tráfego',
      ],
      [
        'Confirmar resposta independente nos dois links',
        'Conferir a volta ao caminho preferencial quando aplicável',
      ],
    )
  const priorities = groups(routes, ['distance']).filter(
    (group) => new Set(group.map((v) => v.values.gateway)).size > 1,
  )
  if (priorities.length) {
    const set = priorities.flat()
    propose(
      'Validar a prioridade das rotas padrão',
      cite(set) + 'Há gateways diferentes com a mesma distância na tabela principal.',
      'Pode ser uma distribuição intencional. Se o contrato prevê uma única reserva, confirme a preferência.',
      [
        'Identificar o papel de cada provedor e verificar as rotas efetivamente ativas',
        'Se necessário, preparar prioridades distintas nas entradas de bancada',
      ],
      [
        'Comparar a rota ativa antes e depois de uma interrupção autorizada',
        'Confirmar acesso de gestão durante o ensaio',
      ],
    )
  }
  const repeated = groups(routes, ['distance', 'gateway'])
  if (repeated.length)
    propose(
      'Revisar rotas com os mesmos parâmetros',
      cite(repeated.flat()) + 'As entradas habilitadas têm o mesmo destino, gateway e distância.',
      'Os campos disponíveis sugerem repetição. Critérios específicos do equipamento podem justificar as entradas.',
      [
        'Conferir a finalidade e os atributos completos no equipamento',
        'Documentar a decisão antes de preparar qualquer ajuste',
      ],
      ['Comparar tabelas, prioridades e saúde de cada link'],
    )
  const vlans = groups(
    live.filter((v) => v.section === 'vlan'),
    ['interface', 'vlan'],
  )
  if (vlans.length)
    propose(
      'Conferir o mapeamento das VLANs',
      cite(vlans.flat()) + 'O mesmo identificador aparece mais de uma vez na mesma interface.',
      'A identificação da rede pode ficar ambígua. Confirme a finalidade e os equipamentos dependentes.',
      [
        'Comparar as VLANs com as sub-redes da unidade',
        'Conferir as portas correspondentes no mapa físico',
      ],
      ['Validar o tráfego das redes afetadas em bancada', 'Manter um acesso de gestão independente'],
    )
  if (previous) {
    const initial = new Map(previous.map((v) => [v.section + '/' + v.key, v]))
    const changed = snapshot.filter(
      (v) => JSON.stringify(v.values) !== JSON.stringify(initial.get(v.section + '/' + v.key)?.values),
    )
    const keys = new Set(snapshot.map((v) => v.section + '/' + v.key))
    const removed = previous.filter((v) => !keys.has(v.section + '/' + v.key))
    const focus = [...changed, ...removed].filter((v) =>
      ['route', 'vlan', 'address', 'bridge', 'wireguard', 'interface'].includes(v.section),
    )
    if (focus.length) {
      propose(
        'Reconciliar mudanças com o histórico',
        cite(focus) +
          'Foram observadas diferenças desde a cópia anterior sem operação correspondente confirmada.',
        'Mudanças de conectividade podem exigir a revisão do mapa e da contingência.',
        [
          'Comparar as duas versões na aba Configurações',
          'Consultar o responsável pela unidade e identificar a janela da mudança',
        ],
        [
          'Confirmar a disponibilidade dos serviços dependentes',
          'Anexar ao chamado a conclusão da revisão',
        ],
      )
    }
  }
  return notes
}
