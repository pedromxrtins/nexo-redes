import { LinkComparison } from './LinkComparison.tsx'
import { useState, type ReactNode } from 'react'
import {
  Cable,
  ChevronRight,
  CircleAlert,
  Download,
  Globe2,
  MapPin,
  Network as MapIcon,
  PenLine,
  Plus,
  ShieldCheck,
  Trash2,
  Waypoints,
} from 'lucide-react'
import {
  Badge,
  Button,
  Confirm,
  Details,
  Empty,
  Field,
  FormModal,
  Info,
  Paginate,
  RecordTable,
  SearchBox,
  Select,
  Surface,
  UnitFields,
} from '../ui.tsx'
import { useCan, Tabs, currencyField } from '../business/ui.tsx'
import { match, text, usePortal } from '../portal.tsx'
import { families, type NodeView, type Link, type Network, type LinkData } from '../../shared/infra.ts'
import {
  DeviceIcon,
  Entity,
  ExportModal,
  Health,
  duration,
  fmt,
  seconds,
  titleOf,
  useOperation,
  type Panel,
} from './common.tsx'

export function EdgeForm({ n, nodes }: { n: NodeView; nodes: NodeView[] }) {
  const act = useOperation()
  const candidates = nodes.filter((v) => v.unitId === n.unitId && v.id !== n.id)
  return (
    <FormModal
      title="Confirmar conexão"
      description={n.name}
      submit="Confirmar"
      onSave={(fd) =>
        act(
          '/nodes/' + n.id + '/topology',
          {
            parentId: +text(fd, 'parent') || null,
            port: text(fd, 'port'),
            location: text(fd, 'location'),
            revision: n.revision,
          },
          'PUT',
          'Conexão confirmada',
        )
      }
    >
      <Field label="Equipamento de origem" full>
        <select name="parent" defaultValue={n.parentId || 0}>
          <option value={0}>Sem dependência</option>
          {candidates.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name} {v.ip && '· ' + v.ip}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Porta ou interface">
        <input name="port" maxLength={65} defaultValue={n.port} placeholder="Ex. ether3" />
      </Field>
      <Field label="Localização">
        <input name="location" maxLength={100} defaultValue={n.location} placeholder="Ex. Sala 2" />
      </Field>
      <div className="wide">
        <Info>
          A correlação de incidentes usa apenas conexões confirmadas. A escolha manual prevalece sobre a
          sugestão do agente.
        </Info>
      </div>
    </FormModal>
  )
}
export function Topology({ feed, open, scope, move }: Panel) {
  const p = usePortal(),
    can = useCan()
  const [view, choose] = useState('physical')
  const [q, set] = useState('')
  const index = new Map(feed.nodes.map((v) => [v.id, v]))
  const children = new Map<number, NodeView[]>()
  const keep = new Set<number>()
  for (const n of feed.nodes) {
    const id = n.parentId && index.has(n.parentId) ? n.parentId : 0
    children.set(id, [...(children.get(id) || []), n])
    if (match(q, n.name, n.ip, n.mac, n.location, n.port, n.facts.vlan, n.facts.pon)) {
      let next: NodeView | undefined = n
      while (next && !keep.has(next.id)) {
        keep.add(next.id)
        next = index.get(next.parentId || 0)
      }
    }
  }
  const display = (n: NodeView) => {
    const port = [n.port, n.location].filter(Boolean).join(' · ')
    return (
      <div className="nd-branch-card">
        <button className="nd-branch-link" onClick={() => open(n.id)}>
          <DeviceIcon n={n} />
          <span>
            <strong>{n.name}</strong>
            <small>{[families[n.family], n.ip, port].filter(Boolean).join(' · ')}</small>
          </span>
        </button>
        <div className="nd-row">
          {n.parentId && (
            <Badge tone={n.edge === 'confirmada' ? 'teal' : 'gray'} dot={false}>
              {n.edge === 'confirmada' ? 'Confirmada' : 'Inferida'}
            </Badge>
          )}
          {can('infra.devices.map') && (
            <Button
              variant="ghost"
              icon={Cable}
              aria-label={'Editar conexão de ' + n.name}
              onClick={() => p.show(<EdgeForm n={n} nodes={feed.nodes} />)}
            >
              Conexão
            </Button>
          )}
        </div>
      </div>
    )
  }
  const branch = (n: NodeView, depth = 0): ReactNode => {
    if (!keep.has(n.id)) return null
    const kids = (children.get(n.id) || []).filter((v) => keep.has(v.id))
    return (
      <li key={n.id} className={n.edge === 'confirmada' ? 'verified' : 'inferred'}>
        {display(n)}
        {!!kids.length &&
          (depth < 8 ? (
            <ul>{kids.map((c) => branch(c, depth + 1))}</ul>
          ) : (
            <Button variant="ghost" onClick={() => open(n.id)}>
              Ver dependências no equipamento
            </Button>
          ))}
      </li>
    )
  }
  return (
    <div className="nd-stack">
      <div className="nd-row nd-between">
        <Tabs
          items={[
            ['physical', 'Dependências'],
            ['logical', 'Redes lógicas'],
          ]}
          label="Visualização da rede"
          active={view}
          onPick={choose}
        />
        <SearchBox value={q} set={set} placeholder="Nome, endereço ou porta" />
      </div>
      {view === 'physical' ? (
        <Surface
          title="Mapa de dependências"
          subtitle="A linha contínua indica uma ligação confirmada. A tracejada vem do agente."
        >
          {!keep.size ? (
            <Empty icon={MapIcon} />
          ) : (
            <div className="nd-pad nd-stack">
              {feed.overview.units.map((v) => {
                const root = (children.get(0) || []).filter(
                  (n) => n.unitId === v.unitId && keep.has(n.id),
                )
                return root.length ? (
                  <div key={v.unitId}>
                    <h3 className="nd-row">
                      <MapPin size={16} />
                      {titleOf(p, v.unitId)}
                    </h3>
                    <ul className="nd-tree">{root.map((n) => branch(n))}</ul>
                  </div>
                ) : null
              })}
            </div>
          )}
        </Surface>
      ) : (
        <Surface
          title="Associações lógicas"
          tools={
            can('infra.ipam.view') && (
              <Button variant="secondary" onClick={() => move({ tab: 'enderecos' })}>
                Ver endereços
              </Button>
            )
          }
        >
          <div className="nd-pad nd-stack">
            {feed.networks.map((net) => {
              const list = net.entries.flatMap((v) => v.nodes).filter((n) => keep.has(n.id))
              return (
                <div className="nd-group" key={net.id}>
                  <Entity
                    title={net.name + ' · ' + net.cidr}
                    detail={titleOf(p, net.unitId) + (net.vlan ? ' · VLAN ' + net.vlan : '')}
                  />
                  <div className="nd-chips">
                    {list.map((n) => (
                      <button key={n.id} onClick={() => open(n.id)}>
                        {n.name}
                      </button>
                    ))}
                    {!list.length && <small>Nenhum equipamento associado neste filtro.</small>}
                  </div>
                </div>
              )
            })}
            {feed.nodes
              .filter(
                (v) =>
                  keep.has(v.id) &&
                  (v.facts.vlan || v.facts.pon || v.facts.network || v.interfaces?.some((i) => i.vlan)),
              )
              .map((n) => (
                <div className="nd-group" key={'n' + n.id}>
                  <Entity
                    title={n.name}
                    onClick={() => open(n.id)}
                    detail={[
                      n.facts.vlan && 'VLAN ' + n.facts.vlan,
                      n.facts.pon && 'PON ' + n.facts.pon,
                      n.facts.network,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  />
                  <div className="nd-chips">
                    {n.interfaces
                      ?.filter((i) => i.vlan)
                      .map((i, k) => (
                        <Badge tone="blue" key={k}>
                          {i.name} · VLAN {i.vlan}
                        </Badge>
                      ))}
                  </div>
                </div>
              ))}
            {!feed.networks.length && (
              <Info icon={Waypoints}>
                As redes cadastradas e as VLANs informadas pelos equipamentos aparecem aqui.
              </Info>
            )}
          </div>
        </Surface>
      )}
      {!scope.unit && feed.overview.units.length > 1 && (
        <small className="nd-muted">Escolha uma unidade para ver somente suas dependências.</small>
      )}
    </div>
  )
}
function NewNetwork({ unit }: { unit: number }) {
  const [id, pick] = useState(unit),
    act = useOperation()
  return (
    <FormModal
      title="Cadastrar sub-rede"
      submit="Cadastrar"
      onSave={(fd) =>
        act('/networks', {
          unitId: id,
          name: text(fd, 'name'),
          cidr: text(fd, 'cidr'),
          gateway: text(fd, 'gateway'),
          dns: text(fd, 'dns'),
          vlan: +text(fd, 'vlan') || null,
          description: text(fd, 'description'),
        })
      }
    >
      <UnitFields unitId={id} setUnit={pick} />
      <Field label="Nome">
        <input name="name" required minLength={2} maxLength={90} />
      </Field>
      <Field label="Rede IPv4 em CIDR">
        <input name="cidr" placeholder="192.168.1.0/24" required />
      </Field>
      <Field label="VLAN">
        <input name="vlan" type="number" min={1} max={4094} />
      </Field>
      <Field label="Gateway">
        <input name="gateway" placeholder="192.168.1.1" />
      </Field>
      <Field label="DNS">
        <input name="dns" />
      </Field>
      <Field label="Descrição">
        <input name="description" maxLength={180} />
      </Field>
    </FormModal>
  )
}
function Reserve({ n }: { n: Network }) {
  const act = useOperation()
  return (
    <FormModal
      title="Reservar endereço"
      description={n.name + ' · ' + n.cidr}
      submit="Reservar"
      onSave={(fd) =>
        act('/networks/' + n.id + '/reservations', {
          ip: text(fd, 'ip'),
          mac: text(fd, 'mac').replaceAll('-', ':'),
          label: text(fd, 'label'),
          kind: text(fd, 'kind'),
        })
      }
    >
      <Field label="Identificação" full>
        <input name="label" minLength={2} maxLength={100} required />
      </Field>
      <Field label="Endereço IP">
        <input name="ip" defaultValue={n.next} required />
      </Field>
      <Field label="Endereço MAC">
        <input name="mac" placeholder="00:00:00:00:00:00" />
      </Field>
      <Field label="Tipo de uso" full>
        <select name="kind">
          {['Reserva', 'Estático', 'DHCP'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <div className="wide">
        <Info>
          Este cadastro organiza a documentação. A atribuição no servidor DHCP deve ser conferida pelo
          técnico.
        </Info>
      </div>
    </FormModal>
  )
}
export function Addresses({ feed, scope, open }: Panel) {
  const p = usePortal(),
    can = useCan(),
    act = useOperation(),
    manage = can('infra.ipam.manage')
  const [q, set] = useState(''),
    [choice, select] = useState(''),
    [conflicts, only] = useState(false)
  const nets = feed.networks.filter((v) => !choice || v.id === +choice)
  return (
    <div className="nd-stack">
      <div className="nd-row nd-between">
        <div className="nd-row">
          <Select
            label="Sub-rede"
            value={choice}
            onChange={select}
            options={[
              ['', 'Todas as redes'],
              ...feed.networks.map((v) => [v.id, v.name + ' · ' + v.cidr] as const),
            ]}
          />
          <SearchBox value={q} set={set} placeholder="IP, MAC ou nome" />
          <label className="nd-check">
            <input type="checkbox" checked={conflicts} onChange={(e) => only(e.target.checked)} />
            Somente conflitos
          </label>
        </div>
        {manage && (
          <Button
            disabled={!p.units.length}
            icon={Plus}
            onClick={() => p.show(<NewNetwork unit={scope.unit} />)}
          >
            Nova sub-rede
          </Button>
        )}
      </div>
      {!nets.length && (
        <Surface>
          <Empty
            icon={MapIcon}
            title="Sem sub-redes cadastradas"
            detail="Cadastre a faixa da unidade para associar os endereços observados e identificar conflitos."
          />
        </Surface>
      )}
      {nets.map((n) => {
        const rows = n.entries.filter(
          (v) =>
            (!conflicts || v.conflict) &&
            match(
              q,
              v.ip,
              v.reservation?.label,
              v.reservation?.mac,
              ...v.nodes.flatMap((item) => [item.mac, item.name]),
            ),
        )
        return (
          <Surface
            key={n.id}
            title={n.name + ' · ' + n.cidr}
            subtitle={titleOf(p, n.unitId) + (n.vlan ? ' · VLAN ' + n.vlan : '')}
            tools={
              manage && (
                <Button variant="secondary" icon={Plus} onClick={() => p.show(<Reserve n={n} />)}>
                  Reservar IP
                </Button>
              )
            }
          >
            <div className="nd-pad nd-stack">
              <div className="nd-row nd-between">
                <span>
                  {fmt(n.used)} em uso · {fmt(n.available)} livres
                </span>
                <Badge tone={n.conflicts ? 'red' : 'green'}>
                  {n.conflicts ? n.conflicts + ' conflitos' : 'Sem conflitos'}
                </Badge>
              </div>
              <div className="nd-track">
                <span style={{ width: (100 * n.used) / n.capacity + '%' }} />
              </div>
              <small>
                Gateway {n.gateway || 'não informado'} · DNS {n.dns || 'não informado'}
                {n.next ? ' · Próximo livre ' + n.next : ''}
              </small>
              {n.description && <p>{n.description}</p>}
            </div>
            {rows.length ? (
              <Paginate
                items={rows}
                render={(part) => (
                  <RecordTable columns={['Endereço', 'Dispositivos', 'Uso', 'Reserva']}>
                    {part.map((v) => (
                      <tr key={v.ip}>
                        <td>
                          <Entity title={v.ip} detail={v.gateway ? 'Gateway' : v.reservation?.kind} />
                        </td>
                        <td>
                          {v.nodes.length
                            ? v.nodes.map((item) => (
                                <Entity
                                  key={item.id}
                                  title={item.name}
                                  detail={item.mac}
                                  onClick={() => open(item.id)}
                                />
                              ))
                            : 'Não observado'}
                        </td>
                        <td>
                          <Badge tone={v.conflict ? 'red' : 'blue'}>
                            {v.conflict ? 'Conflito' : v.reservation ? 'Reservado' : 'Identificado'}
                          </Badge>
                        </td>
                        <td>
                          {v.reservation ? (
                            <div className="nd-row">
                              <Entity title={v.reservation.label} detail={v.reservation.mac} />
                              {manage && (
                                <Button
                                  variant="ghost"
                                  icon={Trash2}
                                  onClick={() =>
                                    p.show(
                                      <Confirm
                                        title="Liberar endereço"
                                        description={v.ip + ' · ' + v.reservation!.label}
                                        danger
                                        submit="Liberar"
                                        onSave={() =>
                                          act('/reservations/' + v.reservation!.id, undefined, 'DELETE')
                                        }
                                      />,
                                    )
                                  }
                                >
                                  Liberar
                                </Button>
                              )}
                            </div>
                          ) : (
                            '—'
                          )}
                        </td>
                      </tr>
                    ))}
                  </RecordTable>
                )}
              />
            ) : (
              <Empty
                title="Sem endereços neste filtro"
                detail="As reservas e os dispositivos observados aparecerão aqui."
              />
            )}
          </Surface>
        )
      })}
    </div>
  )
}
function LinkForm({ l }: { l: Link }) {
  const act = useOperation(),
    can = useCan()
  const cost = can('infra.links.cost', 'financial.access')
  const data = l.data
  const select = (name: keyof LinkData, label: string, options: string[]) => (
    <Field label={label}>
      <select name={name} defaultValue={data?.[name]}>
        {options.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </select>
    </Field>
  )
  return (
    <FormModal
      title="Dados do provedor"
      description={l.name}
      wide
      onSave={(fd) =>
        act(
          '/links/' + l.nodeId,
          {
            revision: l.revision,
            ...(cost ? { cost: text(fd, 'cost') ? currencyField(fd, 'cost') : null } : {}),
            data: {
              ...Object.fromEntries(
                [
                  'provider',
                  'contact',
                  'contract',
                  'connection',
                  'publicIP',
                  'gateway',
                  'cgnat',
                  'role',
                ].map((k) => [k, text(fd, k)]),
              ),
              download: +text(fd, 'download'),
              upload: +text(fd, 'upload'),
              sla: +text(fd, 'sla'),
            },
          },
          'PUT',
          'Provedor atualizado',
        )
      }
    >
      <Field label="Provedor">
        <input name="provider" required minLength={2} maxLength={90} defaultValue={data?.provider} />
      </Field>
      {select('role', 'Função', ['Principal', 'Reserva', 'Balanceado'])}
      <Field label="Contato de suporte">
        <input name="contact" maxLength={120} defaultValue={data?.contact} />
      </Field>
      <Field label="Referência contratual">
        <input name="contract" maxLength={80} defaultValue={data?.contract} />
      </Field>
      {(['download', 'upload', 'sla'] as const).map((k, i) => (
        <Field
          key={k}
          label={
            ['Download contratado (Mb/s)', 'Upload contratado (Mb/s)', 'Disponibilidade contratada (%)'][
              i
            ]
          }
        >
          <input
            type="number"
            min={0}
            max={k === 'sla' ? 100 : 1000000}
            step="0.001"
            name={k}
            required
            defaultValue={data?.[k]}
          />
        </Field>
      ))}
      {cost && (
        <Field label="Mensalidade (R$)">
          <input
            type="number"
            step=".01"
            min={0}
            name="cost"
            defaultValue={l.cost == null ? '' : l.cost / 100}
          />
        </Field>
      )}
      {select('connection', 'Conexão', ['DHCP', 'IP fixo', 'PPPoE', 'Outro'])}
      {select('cgnat', 'CGNAT', ['Desconhecido', 'Sim', 'Não'])}
      <Field label="IP público">
        <input name="publicIP" defaultValue={data?.publicIP} />
      </Field>
      <Field label="Gateway">
        <input name="gateway" defaultValue={data?.gateway} />
      </Field>
    </FormModal>
  )
}
export function Providers({ feed, open, scope }: Panel) {
  const p = usePortal(),
    can = useCan()
  const [q, set] = useState(''),
    [filter, pick] = useState('')
  const list = feed.links.filter(
    (l) =>
      match(q, l.name, l.data?.provider, titleOf(p, l.unitId)) && (!filter || l.data?.role === filter),
  )
  return (
    <div className="nd-stack">
      <div className="nd-row nd-between">
        <SearchBox value={q} set={set} placeholder="Buscar link ou provedor" />
        <Select
          value={filter}
          label="Função do link"
          onChange={pick}
          options={[['', 'Todas as funções'], 'Principal', 'Reserva', 'Balanceado']}
        />
      </div>
      <LinkComparison links={list} />
      {!list.length && (
        <Surface>
          <Empty
            icon={Globe2}
            title="Nenhum link neste filtro"
            detail="Configure no agente uma prova por provedor com seu próprio endereço de origem. A identificação comercial é feita após a primeira medição."
          />
        </Surface>
      )}
      <div className="nd-cards">
        {list.map((l) => {
          const d = l.data
          const m = l.averages
          const fmtAvg = (v?: number, suffix = ' ms') => (v === undefined ? '—' : fmt(v) + suffix)
          const info: [string, ReactNode][] = [
            ['Tempo coberto', duration(l.knownMs)],
            ['Sem medição', duration(scope.days * 86400000 - l.knownMs)],
            ['Indisponibilidade', duration(l.downMs)],
            ['Alternâncias', String(l.switches)],
            ['Amostras', String(l.sampleCount)],
          ]
          if (d)
            info.push(
              ['Contrato', d.contract],
              ['Contato', d.contact],
              ['Conexão', d.connection + ' · CGNAT ' + d.cgnat],
              ['IP público', d.publicIP],
              ['Gateway', d.gateway],
              ['Plano', d.download + ' / ' + d.upload + ' Mb/s'],
            )
          if (l.cost != null)
            info.push([
              'Mensalidade',
              (l.cost / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }),
            ])
          return (
            <Surface
              key={l.nodeId}
              title={
                <button className="nd-name" onClick={() => open(l.nodeId)}>
                  {l.name}
                  <ChevronRight size={14} />
                </button>
              }
              subtitle={titleOf(p, l.unitId)}
              tools={<Health node={{ state: l.current, stale: false }} />}
            >
              <div className="nd-pad nd-stack">
                <div className="nd-row nd-between">
                  <Entity title={d?.provider || 'Provedor pendente'} detail={d?.role} />
                  <Badge tone={l.active === undefined ? 'gray' : l.active ? 'green' : 'blue'}>
                    {l.active === undefined
                      ? 'Rota sem confirmação'
                      : l.active
                        ? 'Rota ativa'
                        : 'Rota inativa'}
                  </Badge>
                </div>
                <div className="nd-big">
                  <strong>{l.availability === null ? '—' : fmt(l.availability) + '%'}</strong>
                  <span>de disponibilidade medida{d ? ' · SLA ' + fmt(d.sla) + '%' : ''}</span>
                </div>
                <small className="nd-muted">
                  Cobertura de {duration(l.knownMs)} no período ·{' '}
                  {duration(Math.max(0, scope.days * 86400000 - l.knownMs))} sem medição
                </small>
                {d && l.availability !== null && l.availability < d.sla && (
                  <Info icon={CircleAlert} tone="orange">
                    Abaixo do SLA na parte observada do intervalo.
                  </Info>
                )}
                <div className="nd-values">
                  {[
                    ['Latência', fmtAvg(m.latency)],
                    ['Perda', fmtAvg(m.loss, '%')],
                    ['Jitter', fmtAvg(m.jitter)],
                  ].map(([label, v]) => (
                    <div key={label}>
                      <small>{label}</small>
                      <strong>{v}</strong>
                    </div>
                  ))}
                </div>
                <details>
                  <summary>Dados do link e cobertura</summary>
                  <Details rows={info} />
                </details>
                <details>
                  <summary>
                    {l.outages.length} {l.outages.length === 1 ? 'intervalo' : 'intervalos'} de falha
                  </summary>
                  {l.outages.length ? (
                    <Paginate
                      items={l.outages.slice().reverse()}
                      limit={5}
                      render={(part) =>
                        part.map((v) => (
                          <Entity
                            key={v.start}
                            title={seconds(v.start) + ' · ' + duration(v.end - v.start)}
                            detail={
                              v.confirmed ? 'Voltou em ' + seconds(v.end) : 'Recuperação sem confirmação'
                            }
                          />
                        ))
                      }
                    />
                  ) : (
                    <Info icon={ShieldCheck}>Sem falhas registradas no período.</Info>
                  )}
                </details>
                <div className="nd-row">
                  {can('infra.links.manage') && (
                    <Button icon={PenLine} variant="secondary" onClick={() => p.show(<LinkForm l={l} />)}>
                      {d ? 'Editar provedor' : 'Cadastrar provedor'}
                    </Button>
                  )}
                  {can('infra.reports') && (
                    <Button
                      icon={Download}
                      variant="ghost"
                      onClick={() => p.show(<ExportModal unitId={l.unitId} link={l} days={scope.days} />)}
                    >
                      Relatório do link
                    </Button>
                  )}
                </div>
              </div>
            </Surface>
          )
        })}
      </div>
    </div>
  )
}
