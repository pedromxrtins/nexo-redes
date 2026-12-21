import { DAY, dateKey, kinds, type Status, type Priority, type Role } from '../shared/model.ts'
import { models } from '../shared/configurator.ts'
import { sampleExport } from './samples.ts'
import { Store } from '../server/store.ts'
import { refreshTasks } from '../server/tasks.ts'
import { addFile } from '../server/files.ts'

const customers = [
  ['Clínica Horizonte', 'Marina Lopes', 'Campinas', 'horizonte'],
  ['Atlas Contabilidade', 'Luís Araújo', 'São Paulo', 'atlas'],
  ['Vértice Engenharia', 'Davi Leite', 'Jundiaí', 'vertice'],
  ['Colégio Monte Azul', 'Carla Andrade', 'Sorocaba', 'monteazul'],
  ['Café do Vale', 'Elisa Dias', 'Indaiatuba', 'vale'],
  ['Logística Orion', 'Daniel Torres', 'Campinas', 'orion'],
  ['Studio Forma', 'Bianca Rocha', 'Valinhos', 'forma'],
  ['Grupo Aurora', 'Carlos Teixeira', 'São Paulo', 'aurora'],
  ['Mercado Central', 'Sofia Martins', 'Itu', 'central'],
  ['Norte Distribuição', 'André Nunes', 'Limeira', 'norte'],
  ['Livraria Alameda', 'Leonardo Souza', 'Americana', 'alameda'],
  ['Hotel Boa Vista', 'Clara Ferreira', 'Campinas', 'boavista'],
]
const topics = [
  [
    'Impressora da recepção sem conexão',
    'A impressora ficou indisponível depois da troca de operadora. Os computadores continuam com acesso à internet.',
    'Recepção sem imprimir guias',
    3,
  ],
  [
    'Wi-Fi instável na sala de reuniões',
    'O sinal cai durante as videoconferências na sala de reuniões do primeiro andar.',
    'Reuniões da equipe interrompidas',
    1,
  ],
  [
    'Link principal fora do ar',
    'O escritório está usando o link de contingência. Precisamos conferir a situação da operadora principal.',
    'Conexão mais lenta em toda a unidade',
    0,
  ],
  [
    'Configuração de novo ponto de acesso',
    'Precisamos instalar um ponto de acesso na sala de treinamento. Há uma tomada e um ponto de rede no local.',
    'Sala de treinamento',
    1,
  ],
  [
    'Acesso à pasta compartilhada',
    'As estações do financeiro não conseguem abrir a pasta compartilhada depois da mudança de sala.',
    'Dois computadores da equipe financeira',
    4,
  ],
  [
    'Revisão do backup do roteador',
    'Por favor, validar a cópia de segurança depois da última manutenção.',
    'Manutenção preventiva',
    0,
  ],
  [
    'Computador sem acesso à rede',
    'A estação do balcão não recebe endereço IP. As outras estações funcionam normalmente.',
    'Uma estação parada',
    4,
  ],
  [
    'Lentidão no sistema de gestão',
    'O aplicativo de gestão está respondendo lentamente no fim do expediente.',
    'Equipe de atendimento',
    5,
  ],
  [
    'Quedas intermitentes de internet',
    'A conexão oscila durante a manhã. Solicitamos uma conferência dos dois links.',
    'Todos os usuários da unidade',
    0,
  ],
  [
    'Documentação da rede da filial',
    'A equipe precisa atualizar a lista de equipamentos e seus locais de instalação.',
    'Cadastro técnico',
    2,
  ],
  [
    'Mudança de estação de trabalho',
    'Precisamos mover o computador de atendimento para a mesa ao lado e conferir a rede.',
    'Uma estação',
    4,
  ],
  [
    'Verificação do switch principal',
    'Solicitamos uma janela para conferir a distribuição dos pontos de rede.',
    'Manutenção da sala técnica',
    2,
  ],
  [
    'Revisão da rede de visitantes',
    'Gostaríamos de revisar a disponibilidade de internet na sala de espera.',
    'Visitantes da unidade',
    1,
  ],
  [
    'Impressão lenta no financeiro',
    'Os trabalhos de impressão levam mais de um minuto para começar.',
    'Equipe do financeiro',
    3,
  ],
  [
    'Atualização do inventário',
    'Identificar os novos computadores do atendimento e registrar a localização.',
    'Equipe administrativa',
    4,
  ],
  [
    'Troca do equipamento da operadora',
    'A operadora agendou a troca do equipamento. Precisamos de acompanhamento no local.',
    'Unidade principal',
    0,
  ],
] as const

export function seed(db: Store, now = Date.now()) {
  if (db.one('SELECT 1 FROM users LIMIT 1')) return
  db.tx(() => {
    const ago = (days: number) => now - Math.floor(days * DAY)
    const person = (name: string, email: string, role: Role, unitId: number | null) =>
      db.add(
        'INSERT INTO users(name,email,role,unitId,createdAt) VALUES(?,?,?,?,?)',
        name,
        email + '@exemplo.invalid',
        role,
        unitId,
        ago(140),
      )
    const manager = person('Rafael Costa', 'rafael', 'admin', null)
    const tech = person('Ana Souza', 'ana', 'tech', null)
    const tech2 = person('Bruno Lima', 'bruno', 'tech', null)
    const units: number[] = [],
      owners: number[] = [],
      assets: number[][] = [],
      clients: number[] = []
    const deviceModels = [
      models[0],
      'UniFi U6 Lite',
      'TL-SG1016D',
      'HP LaserJet Pro M404',
      'Dell OptiPlex',
      'Dell PowerEdge',
      'MikroTik hEX',
    ]
    const names = [
      'Roteador principal',
      'Wi-Fi do escritório',
      'Switch principal',
      'Impressora da recepção',
      'Estação financeira',
      'Servidor de arquivos',
      'Terminal de atendimento',
    ]
    customers.forEach(([name, owner, city, slug], i) => {
      const company = db.add(
        'INSERT INTO companies(name,email,phone,doc,retention,createdAt) VALUES(?,?,?,?,?,?)',
        name,
        'contato@' + slug + '.invalid',
        '(19) 0000-' + String(i + 1).padStart(4, '0'),
        '',
        180,
        ago(120 - i * 6),
      )
      const unit = db.add(
        'INSERT INTO units(companyId,name,address) VALUES(?,?,?)',
        company,
        'Matriz',
        city + ' · SP',
      )
      clients.push(company)
      units.push(unit)
      owners.push(person(owner, slug, 'client', unit))
      db.run('INSERT INTO grants VALUES(?,?)', i % 3 === 1 ? tech2 : tech, company)
      db.log(manager, 'Cadastrou a empresa ' + name, company, null, null, ago(120 - i * 6))
      const row: number[] = []
      for (let j = 0; j < 6 + (i % 3); j++) {
        const k = j === 7 ? 1 : j === 6 ? 4 : j
        const kind = kinds[k],
          os =
            k === 0
              ? '7.18.2'
              : k === 1
                ? '6.6.77'
                : k === 4
                  ? 'Windows 11'
                  : k === 5
                    ? 'Debian 12'
                    : '1.4'
        const model = k === 0 ? models[i % models.length] : deviceModels[k]
        const at = ago(29 + i * 1.5 + j * 0.1)
        const title = j === 7 ? 'Wi-Fi da recepção' : names[j]
        const asset = db.add(
          `INSERT INTO assets(unitId,name,kind,model,ip,os,location,serial,notes,shared,configAt,updatedAt,createdAt)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          unit,
          title,
          kind,
          model,
          '192.168.10.' + [1, 10, 2, 45, 62, 5, 63, 11][j],
          os,
          [
            'Rack principal',
            'Sala de reuniões',
            'Rack principal',
            'Recepção',
            'Financeiro',
            'Sala técnica',
            'Balcão',
            'Recepção',
          ][j],
          'DEMO-' + (i + 1) + '-' + (j + 1),
          k === 0
            ? 'Porta 1 · operadora principal. Porta 2 · link de reserva. Porta 5 · rede interna.'
            : '',
          Number(j === 3 || j === 1),
          at,
          at,
          at,
        )
        row.push(asset)
        db.log(manager, 'Cadastrou ' + title, company, asset, null, at)
        if (k !== 0) continue
        if (i !== 3 && i !== 7) {
          db.run(
            'UPDATE assets SET vaultSeal=? WHERE id=?',
            db.encrypt('vault:' + asset, 'Demonstração / ' + slug + ' / Roteador principal'),
            asset,
          )
          db.log(manager, 'Vinculou a referência do cofre', company, asset, null, at + 60000)
        }
        if (i !== 2 && i !== 6 && i !== 9) {
          for (const age of [16 + i / 3, 1 + i / 2]) {
            const createdAt = ago(age),
              filename = slug + '-' + dateKey(createdAt) + '.backup'
            const number = addFile(
              db,
              {
                assetId: asset,
                ticketId: null,
                messageId: null,
                kind: 'backup',
                filename,
                os,
                stage: 'Rotina',
                createdAt,
                createdBy: manager,
                expiresAt: createdAt + 180 * DAY,
              },
              Buffer.from(
                'SIMULAÇÃO NEXO. Este arquivo ilustra o versionamento e não é restaurável em um equipamento. ' +
                  dateKey(createdAt),
              ),
            )
            db.log(manager, 'Guardou backup #' + number + ' · Rotina', company, asset, null, createdAt)
          }
        }
        if (i % 4 === 0)
          addFile(
            db,
            {
              assetId: asset,
              ticketId: null,
              messageId: null,
              kind: 'export',
              filename: slug + '-revisado.rsc',
              os,
              stage: 'Rotina',
              createdAt: ago(1 + i / 2),
              createdBy: manager,
              expiresAt: ago(-160),
            },
            Buffer.from(sampleExport),
          )
        refreshTasks(db, asset, manager, null, ago(1 + i / 2))
      }
      assets.push(row)
      if (i % 3 === 0)
        db.add(
          'INSERT INTO units(companyId,name,address) VALUES(?,?,?)',
          company,
          'Filial',
          city + ' · SP',
        )
    })
    db.run("INSERT INTO sqlite_sequence(name,seq) VALUES('tickets',1000)")
    const put = (
      topic: number,
      index: number,
      status: Status,
      priority: Priority,
      created: number,
      updated: number,
    ) => {
      const [title, description, impact, k] = topics[topic]
      const uid = units[index],
        owner = owners[index],
        company = clients[index]
      const technician = index % 3 === 1 ? tech2 : tech
      const responsible = status === 'Aberto' ? null : topic % 2 === 0 ? manager : technician
      const id = db.add(
        `INSERT INTO tickets(unitId,ownerId,requester,assigneeId,title,description,impact,started,priority,status,createdAt,updatedAt,closedAt)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        uid,
        owner,
        customers[index][1],
        responsible,
        title,
        description,
        impact,
        '',
        priority,
        status,
        created,
        updated,
        status === 'Resolvido' ? updated : null,
      )
      db.run('INSERT INTO ticketAssets VALUES(?,?)', id, assets[index][k])
      if (!topic) db.run('INSERT INTO ticketAssets VALUES(?,?)', id, assets[index][0])
      db.log(owner, 'Abriu o chamado #' + id, company, null, id, created)
      if (responsible) {
        const msg = (kind: string, text: string, time: number) =>
          db.run(
            'INSERT INTO messages(ticketId,userId,kind,body,createdAt) VALUES(?,?,?,?,?)',
            id,
            responsible,
            kind,
            text,
            time,
          )
        msg('event', 'Situação alterada para em atendimento', created + 1000)
        if (!topic)
          msg(
            'note',
            'Comparar o IP configurado com o da ficha técnica. Conferir a reserva de endereço na unidade.',
            created + 2000,
          )
        if (status === 'Resolvido')
          msg(
            'reply',
            'Verificação concluída. O funcionamento foi confirmado com a equipe da unidade.',
            updated - 1000,
          )
        else
          msg(
            'reply',
            status === 'Aguardando cliente'
              ? 'Pode confirmar um horário para validarmos o funcionamento com a equipe?'
              : 'Recebi o chamado e estou conferindo o histórico da unidade. Aviso assim que concluir os testes.',
            updated - 1000,
          )
        if (status !== 'Em atendimento')
          msg('event', 'Situação alterada para ' + status.toLowerCase(), updated)
        db.log(
          responsible,
          (status === 'Resolvido' ? 'Resolveu' : 'Atualizou') + ' o chamado #' + id,
          company,
          null,
          id,
          updated,
        )
      }
      return id
    }
    const trend = [
      3, 4, 3, 2, 6, 4, 5, 6, 3, 4, 6, 3, 5, 3, 2, 3, 4, 3, 5, 4, 6, 3, 4, 6, 4, 3, 6, 5, 3, 4,
    ]
    let n = 0
    for (let d = 58; d >= 1; d--) {
      const total = d > 30 ? 1 + (d % 3) : trend[30 - d]
      for (let j = 0; j < total; j++) {
        const at = Date.parse(dateKey(ago(d)) + 'T08:00:00-03:00') + j * 53 * 60000
        put(
          (n * 7 + Math.floor(n / 7)) % topics.length,
          (n * 5 + Math.floor(n / 11)) % customers.length,
          'Resolvido',
          (['Média', 'Baixa', 'Alta', 'Média'] as Priority[])[n % 4],
          at,
          Math.min(now - 3600000, at + (((d * 2 + j * 11) % 29) + 2) * 3600000),
        )
        n++
      }
    }
    for (let i = 15; i >= 5; i--) {
      const at = ago(0.8 + (i - 5) * 0.61)
      put(
        i,
        i % customers.length,
        (['Aguardando cliente', 'Aberto', 'Em atendimento'] as Status[])[i % 3],
        (
          [
            'Baixa',
            'Média',
            'Alta',
            'Média',
            'Baixa',
            'Urgente',
            'Média',
            'Alta',
            'Baixa',
            'Alta',
            'Média',
          ] as Priority[]
        )[i - 5],
        at,
        i % 3 === 1 ? at : at + 1200000,
      )
    }
    put(4, 4, 'Em atendimento', 'Média', ago(0.8), ago(0.19))
    put(3, 3, 'Aguardando cliente', 'Baixa', ago(1.37), ago(0.11))
    put(2, 2, 'Aberto', 'Urgente', ago(0.035), ago(0.035))
    put(1, 1, 'Aberto', 'Média', ago(0.014), ago(0.014))
    const current = put(0, 0, 'Em atendimento', 'Alta', ago(0.09), ago(0.003))
    db.run(
      "INSERT INTO tasks(assetId,ticketId,reason,title,assigneeId,due,createdAt) VALUES(?,?,'manual',?,?,?,?)",
      assets[0][3],
      current,
      'Confirmar impressão com a recepção',
      manager,
      dateKey(),
      ago(0.003),
    )
    const k = db.add(
      'INSERT INTO kits(name,serial,notes) VALUES(?,?,?)',
      'Starlink Mini 01',
      'DEMO-MINI-01',
      'Antena, fonte, cabo e suporte.',
    )
    db.add(
      'INSERT INTO kits(name,serial,notes) VALUES(?,?,?)',
      'Starlink Standard 02',
      'DEMO-STD-02',
      'Kit de demonstração.',
    )
    db.run(
      "INSERT INTO rentals(kitId,customer,phone,start,end,cents,status,createdAt) VALUES(?,?,?,?,?,?,'Reservado',?)",
      k,
      'Fazenda Santa Luzia',
      '',
      dateKey(ago(-4)),
      dateKey(ago(-7)),
      20000,
      ago(1),
    )
  })
}
