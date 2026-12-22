import { Invite } from './Assistance.tsx'
import { useState } from 'react'
import {
  ArrowRight,
  BadgeCheck,
  Box,
  ClipboardList,
  FileCheck2,
  KeyRound,
  Link2,
  MapPin,
  Network,
  Unlink,
  Waypoints,
} from 'lucide-react'
import {
  families,
  sourceName,
  statusName,
  purposes,
  attributes,
  type NodeHistory,
  type NodeView,
  type Family,
} from '../../shared/infra.ts'
import { kinds } from '../../shared/model.ts'
import { match, relative, stamp, text, usePortal } from '../portal.tsx'
import { useCan, useRemote, Wait, Tabs, type Tab } from '../business/ui.tsx'
import {
  Badge,
  Button,
  Details,
  Empty,
  Field,
  FormModal,
  Heading,
  Info,
  Paginate,
  RecordTable,
  SearchBox,
  Select,
  Surface,
} from '../ui.tsx'
import {
  DeviceIcon,
  Entity,
  Health,
  Period,
  Reason,
  ReasonModal,
  RefreshOnUpdate,
  fmt,
  seconds,
  titleOf,
  useOperation,
  type Panel,
} from './common.tsx'
import { DiagnosticPanel, Flows, HistoryChart, Measurements, Versions } from './Evidence.tsx'
import { EdgeForm } from './Network.tsx'
import { IncidentList, Operations } from './Operations.tsx'

const factLabels: Record<(typeof attributes)[number], string> = {
  processor: 'Processador',
  reportAt: 'Dados de gestão coletados em',
  manufacturer: 'Fabricante',
  model: 'Modelo',
  os: 'Sistema',
  firmware: 'Firmware',
  hostname: 'Nome do host',
  domain: 'Domínio',
  location: 'Localização informada',
  registered: 'Registro',
  pon: 'PON',
  vlan: 'VLAN',
  ifName: 'Interface',
  license: 'Licença',
  warranty: 'Garantia',
  role: 'Função',
  network: 'Rede',
  lastBackup: 'Última cópia',
  status: 'Estado de origem',
  controller: 'Controlador',
  gateway: 'Gateway',
  dns: 'DNS',
  policy: 'Método de verificação',
  duplex: 'Duplex',
  build: 'Compilação',
  service: 'Serviço',
  lastUpdate: 'Última atualização',
  serialRef: 'Etiqueta patrimonial',
}
const initialKind: Partial<Record<Family, (typeof kinds)[number]>> = {
  router: 'Roteador',
  server: 'Servidor',
  switch: 'Switch',
  printer: 'Impressora',
  ap: 'Ponto de acesso',
  host: 'Computador',
}
function AssetForm({ n }: { n: NodeView }) {
  const p = usePortal(),
    act = useOperation()
  const list = p.assets.filter((a) => a.unitId === n.unitId)
  const [choice, pick] = useState(
    n.assetId ? 'unlink' : n.candidate ? String(n.candidate) : list.length ? '' : 'new',
  )
  return (
    <FormModal
      title="Vínculo com o inventário"
      description={n.name + ' · ' + titleOf(p, n.unitId)}
      submit={
        choice === 'unlink'
          ? 'Desvincular'
          : choice === 'new'
            ? 'Cadastrar e vincular'
            : 'Confirmar vínculo'
      }
      danger={choice === 'unlink'}
      disabled={!choice}
      onSave={(fd) =>
        act(
          '/nodes/' + n.id + '/asset',
          {
            revision: n.revision,
            assetId: +choice || null,
            ...(choice === 'new' ? { create: { name: text(fd, 'name'), kind: text(fd, 'kind') } } : {}),
          },
          'PUT',
          'Inventário atualizado',
          true,
        )
      }
    >
      <Field label="Ativo desta unidade" full>
        <select value={choice} onChange={(e) => pick(e.target.value)} required>
          <option value="" disabled>
            Selecione um equipamento
          </option>
          {n.assetId ? (
            <option value="unlink">Desvincular o ativo atual</option>
          ) : (
            <option value="new">Criar ativo no inventário</option>
          )}
          {list
            .filter((v) => v.id !== n.assetId)
            .map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
                {v.serial ? ' · ' + v.serial : v.ip ? ' · ' + v.ip : ''}
                {v.id === n.candidate ? ' · Sugestão' : ''}
              </option>
            ))}
        </select>
      </Field>
      {choice === 'new' && (
        <>
          <Field label="Nome do ativo">
            <input required minLength={2} maxLength={100} name="name" defaultValue={n.name} />
          </Field>
          <Field label="Tipo">
            <select name="kind" defaultValue={initialKind[n.family] || 'Outro'}>
              {kinds.map((k) => (
                <option key={k}>{k}</option>
              ))}
            </select>
          </Field>
        </>
      )}
      <div className="wide">
        <Info tone={n.assetId ? 'orange' : 'blue'}>
          {n.assetId
            ? 'Ao trocar o vínculo, as credenciais vinculadas a este sensor serão revogadas.'
            : 'Confirme a série e o endereço antes de escolher o ativo.'}{' '}
          Esta ação preserva a cobertura e os valores dos contratos existentes.
        </Info>
      </div>
    </FormModal>
  )
}
function CredentialForm({ n }: { n: NodeView }) {
  const act = useOperation()
  return (
    <FormModal
      title="Credencial de leitura"
      description={n.name + ' · ' + sourceName[n.source]}
      submit="Proteger credencial"
      onSave={(fd) =>
        act(
          '/nodes/' + n.id + '/credentials',
          {
            purpose: n.source,
            username: text(fd, 'username'),
            password: String(fd.get('password')),
            reason: text(fd, 'reason'),
          },
          'PUT',
          'Credencial protegida',
        )
      }
    >
      <Field label="Usuário">
        <input name="username" autoComplete="off" maxLength={100} />
      </Field>
      <Field label="Senha ou chave">
        <input name="password" type="password" required maxLength={500} autoComplete="new-password" />
      </Field>
      <Reason />
      <div className="wide">
        <Info tone="orange">
          Use uma conta de somente leitura. Ao salvar, a credencial anterior é revogada. O agente precisa
          de uma autorização de uso separada.
        </Info>
      </div>
    </FormModal>
  )
}
function Vault({ n, history: h }: { n: NodeView; history: NodeHistory }) {
  const p = usePortal(),
    can = useCan()
  const records = h.credentials || [],
    active = records.find((v) => !v.revokedAt)
  const path = '/nodes/' + n.id + '/credentials/' + active?.id
  return (
    <Surface title="Cofre de leitura" subtitle={'Finalidade exclusiva · ' + sourceName[n.source]}>
      <div className="nd-pad nd-stack">
        <Info icon={KeyRound}>
          Somente o agente vinculado pode usar a credencial na próxima coleta. A autorização expira em 15
          minutos. Use a referência local <code>portal</code> no coletor correspondente.
        </Info>
        {!n.assetId ? (
          <p>Vincule um ativo do inventário antes de configurar o acesso.</p>
        ) : (
          <div className="nd-row">
            {can('infra.secrets.manage') && (
              <Button icon={KeyRound} onClick={() => p.show(<CredentialForm n={n} />)}>
                {active ? 'Trocar credencial' : 'Adicionar credencial'}
              </Button>
            )}
            {active && can('infra.secrets.use') && (
              <Button
                variant="secondary"
                onClick={() =>
                  p.show(
                    <ReasonModal
                      title="Autorizar uma leitura"
                      path={path + '/permit'}
                      subtitle={n.name + ' · Uma única coleta em até 15 minutos.'}
                      submit="Autorizar leitura"
                    />,
                  )
                }
              >
                Autorizar leitura
              </Button>
            )}
            {active && can('infra.secrets.manage') && (
              <Button
                variant="ghost"
                onClick={() =>
                  p.show(
                    <ReasonModal
                      danger
                      title="Revogar credencial"
                      path={path + '/revoke'}
                      subtitle="O segredo armazenado será apagado e as autorizações pendentes serão invalidadas."
                      submit="Revogar"
                    />,
                  )
                }
              >
                Revogar
              </Button>
            )}
          </div>
        )}
        {records.length > 0 && (
          <RecordTable columns={['Versão', 'Criada em', 'Situação']}>
            {records.map((v) => (
              <tr key={v.id}>
                <td>
                  v{v.version} · {v.purpose}
                </td>
                <td>{stamp(v.createdAt)}</td>
                <td>
                  {v.revokedAt
                    ? 'Revogada em ' + stamp(v.revokedAt)
                    : v.permittedUntil
                      ? 'Autorizada até ' + stamp(v.permittedUntil)
                      : 'Protegida'}
                </td>
              </tr>
            ))}
          </RecordTable>
        )}
      </div>
    </Surface>
  )
}
export function Devices({ scope, feed, open, move }: Panel) {
  const p = usePortal()
  const [q, set] = useState(''),
    [family, pick] = useState(''),
    [state, select] = useState(''),
    [coverage, review] = useState('')
  const list = feed.nodes.filter(
    (n) =>
      (!scope.asset || n.assetId === scope.asset || n.candidate === scope.asset) &&
      (!family || n.family === family) &&
      (!state ||
        (state === 'stale'
          ? n.stale
          : state === 'attention'
            ? n.issues.length > 0
            : !n.stale && n.state === state)) &&
      (!coverage ||
        (coverage === 'pending'
          ? !n.assetId
          : coverage === 'covered'
            ? n.coverage?.some((v) => v.covered)
            : n.coverage && !n.coverage.some((v) => v.covered))) &&
      match(
        q,
        n.name,
        n.serial,
        n.ip,
        n.mac,
        n.facts.manufacturer,
        n.facts.model,
        n.facts.hostname,
        n.location,
        sourceName[n.source],
        titleOf(p, n.unitId),
      ),
  )
  const visible = feed.nodes.some((n) => n.coverage)
  return (
    <div className="nd-stack">
      {scope.archive > 0 && (
        <div className="nd-row nd-between">
          <Info>Histórico da instalação revogada #{scope.archive}. Somente consulta.</Info>
          <Button variant="secondary" onClick={() => move({ archive: 0, tab: 'agentes' })}>
            Voltar aos agentes
          </Button>
        </div>
      )}
      {scope.asset > 0 && (
        <div className="nd-row nd-between">
          <strong>Ativo · {p.asset(scope.asset)?.name || '#' + scope.asset}</strong>
          <Button variant="ghost" onClick={() => move({ asset: 0 })}>
            Mostrar todos da unidade
          </Button>
        </div>
      )}
      <div className="nd-row nd-controls">
        <SearchBox value={q} set={set} placeholder="Nome, IP, MAC ou série" />
        <Select
          label="Família"
          value={family}
          onChange={pick}
          options={[['', 'Todos os tipos'], ...Object.entries(families)] as [string, string][]}
        />
        <Select
          label="Saúde"
          value={state}
          onChange={select}
          options={
            [
              ['', 'Todos os estados'],
              ...Object.entries(statusName),
              ['stale', 'Desatualizado'],
              ['attention', 'Com alerta'],
            ] as [string, string][]
          }
        />
        <Select
          label="Vínculo e cobertura"
          value={coverage}
          onChange={review}
          options={
            [
              ['', 'Todos os vínculos'],
              ['pending', 'Vínculo pendente'],
              ...(visible
                ? [
                    ['covered', 'Coberto'],
                    ['missing', 'Sem cobertura'],
                  ]
                : []),
            ] as [string, string][]
          }
        />
      </div>
      <Surface
        title={'Equipamentos e sensores (' + list.length + ')'}
        subtitle={
          scope.archive
            ? 'Medições anteriores à revogação.'
            : 'Confirme os vínculos sugeridos antes de incluir os ativos no atendimento.'
        }
      >
        {!list.length ? (
          <Empty
            icon={Box}
            title="Nenhum equipamento neste filtro"
            detail="Confira as instalações da unidade e os critérios de busca."
          />
        ) : (
          <Paginate
            key={q + family + state + coverage}
            items={list}
            render={(part) => (
              <RecordTable
                columns={['Equipamento', 'Identificação', 'Estado', 'Inventário', 'Última leitura']}
              >
                {part.map((n) => (
                  <tr
                    key={n.id}
                    className="clickable"
                    onClick={(e) => {
                      if (!(e.target as Element).closest('button')) open(n.id)
                    }}
                  >
                    <td>
                      <Entity
                        icon={<DeviceIcon n={n} />}
                        title={n.name}
                        onClick={() => open(n.id)}
                        detail={titleOf(p, n.unitId)}
                      />
                    </td>
                    <td>
                      <Entity
                        title={n.ip || families[n.family]}
                        detail={[n.facts.manufacturer, n.facts.model || sourceName[n.source]]
                          .filter(Boolean)
                          .join(' · ')}
                      />
                    </td>
                    <td>
                      <div className="nd-state-cell">
                        <Health node={n} />
                        {!n.stale && n.issues.some((msg) => msg !== statusName[n.state]) && (
                          <small className="nd-sub">
                            {n.issues.find((msg) => msg !== statusName[n.state])}
                          </small>
                        )}
                      </div>
                    </td>
                    <td>
                      <Entity
                        title={
                          n.assetId
                            ? p.asset(n.assetId)?.name || 'Vinculado'
                            : n.candidate
                              ? 'Sugestão disponível'
                              : 'Vínculo pendente'
                        }
                        detail={
                          n.coverage &&
                          (n.coverage.some((v) => v.covered)
                            ? 'Com cobertura'
                            : 'Sem cobertura explícita')
                        }
                      />
                    </td>
                    <td>
                      <Entity title={relative(n.lastAt)} detail={stamp(n.lastAt)} />
                    </td>
                  </tr>
                ))}
              </RecordTable>
            )}
          />
        )}
      </Surface>
    </div>
  )
}
function Identification({ n, panel }: { n: NodeView; panel: Panel }) {
  const p = usePortal(),
    can = useCan()
  const source = panel.feed.nodes.find((v) => v.id === n.parentId)
  const children = panel.feed.nodes.filter((v) => v.parentId === n.id)
  const agent = panel.feed.agents.find((v) => v.id === n.agentId)
  const incidents = panel.feed.incidents.filter(
    (v) => !v.closedAt && (v.nodeId === n.id || v.affected.includes(n.id)),
  )
  return (
    <div className="nd-stack">
      {!!n.revokedAt && (
        <Info>Instalação revogada em {seconds(n.revokedAt)}. Histórico disponível para consulta.</Info>
      )}
      {n.stale && (
        <Info tone="orange">
          A medição está desatualizada. Os valores abaixo foram registrados em {seconds(n.lastAt)}.
        </Info>
      )}
      {!!n.missing?.length && <Info>{n.missing.join(' ')}</Info>}
      {n.issues.length > 0 && !n.stale && (
        <Info tone={n.state === 'down' ? 'red' : 'orange'}>{n.issues.join(' · ')}</Info>
      )}
      <div className="nd-split">
        <div className="nd-stack">
          <Surface title="Última leitura" subtitle={seconds(n.lastAt)} tools={<Health node={n} />}>
            <div className="nd-pad">
              {Object.keys(n.metrics).length ? (
                <Measurements n={n} />
              ) : (
                <p>Sem indicadores numéricos nesta leitura.</p>
              )}
            </div>
          </Surface>
          <Surface title="Identificação" subtitle={sourceName[n.source] + ' · ' + families[n.family]}>
            <Details
              rows={[
                ['Primeira leitura', seconds(n.firstAt)],
                ['Coletor', agent?.name || '#' + n.agentId],
                ['Endereço IP', n.ip],
                ['MAC', n.mac],
                ['Número de série', n.serial],
                ['Localização', n.location],
                ...attributes
                  .filter((k) => n.facts[k])
                  .map((k) => [factLabels[k], n.facts[k]] as [string, string | undefined]),
              ]}
            />
          </Surface>
          {incidents.length > 0 && (
            <Surface title="Incidentes em aberto">
              <IncidentList compact rows={incidents} nodes={panel.feed.nodes} />
            </Surface>
          )}
        </div>
        <div className="nd-stack">
          <Surface title="Inventário e contrato">
            <div className="nd-pad nd-stack">
              {n.assetId ? (
                <Entity
                  icon={<BadgeCheck size={19} />}
                  title={p.asset(n.assetId)?.name || 'Ativo #' + n.assetId}
                  onClick={() => p.go('inventory', n.assetId!)}
                />
              ) : (
                <p>
                  {n.candidate
                    ? 'Encontramos uma correspondência. Confira a identidade do equipamento.'
                    : 'Este registro ainda não está vinculado ao inventário.'}
                </p>
              )}
              {!n.revokedAt && can('infra.devices.link') && (
                <Button
                  icon={n.assetId ? Unlink : Link2}
                  variant="secondary"
                  onClick={() => p.show(<AssetForm n={n} />)}
                >
                  {n.assetId ? 'Gerenciar vínculo' : 'Vincular ao inventário'}
                </Button>
              )}
              {n.coverage && (
                <>
                  <Info tone={n.coverage.some((v) => v.covered) ? 'green' : 'orange'} icon={FileCheck2}>
                    {n.coverage.some((v) => v.covered)
                      ? 'Ativo coberto por contrato vigente.'
                      : 'Sem cobertura explícita. Para incluir um ativo em contrato ativo, encaminhe um aditivo à aprovação. A descoberta não gera cobrança.'}
                  </Info>
                  {n.coverage.map((v) => (
                    <Entity
                      key={v.id}
                      title={v.name}
                      detail={v.covered ? 'Coberto' : 'Fora da cobertura'}
                      onClick={() => p.go('contracts', v.id)}
                    />
                  ))}
                </>
              )}
              {!n.revokedAt && agent?.mode === 'endpoint' && n.uid === 'self' && can('infra.support') && (
                <Button variant="secondary" onClick={() => p.show(<Invite n={n} />)}>
                  Assistência visual
                </Button>
              )}
              {!n.revokedAt && n.assetId && n.family === 'router' && (
                <Button icon={ClipboardList} variant="ghost" onClick={() => p.go('config', n.assetId!)}>
                  Configurador de bancada
                </Button>
              )}
            </div>
          </Surface>
          <Surface title="Dependências">
            <div className="nd-pad nd-stack">
              {source ? (
                <Entity
                  title={source.name}
                  detail={[n.edge, n.port].filter(Boolean).join(' · ')}
                  icon={<Waypoints size={17} />}
                  onClick={() => panel.open(source.id)}
                />
              ) : (
                <p>Sem equipamento de origem confirmado.</p>
              )}
              {!n.revokedAt && can('infra.devices.map') && (
                <Button
                  variant="secondary"
                  icon={MapPin}
                  onClick={() => p.show(<EdgeForm n={n} nodes={panel.feed.nodes} />)}
                >
                  Editar conexão
                </Button>
              )}
              {children.length > 0 && (
                <>
                  <strong>Dependentes ({children.length})</strong>
                  <div className="nd-chips">
                    {children.map((v) => (
                      <button key={v.id} onClick={() => panel.open(v.id)}>
                        {v.name}
                      </button>
                    ))}
                  </div>
                </>
              )}
              {!n.revokedAt && can('infra.links.view') && n.family === 'link' && (
                <Button
                  variant="ghost"
                  icon={ArrowRight}
                  onClick={() => panel.move({ tab: 'links', unit: n.unitId })}
                >
                  Ver provedor
                </Button>
              )}
            </div>
          </Surface>
        </div>
      </div>
    </div>
  )
}
function Equipment({ n }: { n: NodeView }) {
  const [q, set] = useState('')
  const list = (n.software || []).filter((s) => match(q, s))
  return (
    <div className="nd-stack">
      {!!n.interfaces?.length && (
        <Surface title="Interfaces e portas">
          <Paginate
            items={n.interfaces}
            render={(rows) => (
              <RecordTable columns={['Porta', 'Estado', 'Recebidos', 'Enviados', 'Erros', 'VLAN', 'PoE']}>
                {rows.map((v, i) => (
                  <tr key={i}>
                    <td>{v.name}</td>
                    <td>
                      <Badge tone={v.up ? 'green' : 'gray'}>{v.up ? 'Ativa' : 'Inativa'}</Badge>
                    </td>
                    <td>{v.rx === undefined ? '—' : fmt(v.rx) + ' B'}</td>
                    <td>{v.tx === undefined ? '—' : fmt(v.tx) + ' B'}</td>
                    <td>{v.errors === undefined ? '—' : fmt(v.errors)}</td>
                    <td>{v.vlan || '—'}</td>
                    <td>{v.poe || '—'}</td>
                  </tr>
                ))}
              </RecordTable>
            )}
          />
        </Surface>
      )}
      {!!n.software?.length && (
        <Surface
          title={'Programas (' + n.software.length + ')'}
          tools={<SearchBox value={q} set={set} placeholder="Buscar programa" />}
        >
          <div className="nd-pad">
            {list.length ? (
              <Paginate
                items={list}
                render={(items) => (
                  <ul className="nd-list">
                    {items.map((s, i) => (
                      <li key={i}>{s}</li>
                    ))}
                  </ul>
                )}
              />
            ) : (
              <Empty />
            )}
          </div>
        </Surface>
      )}
    </div>
  )
}
export function Detail({ panel, node: n }: { panel: Panel; node: NodeView }) {
  const { scope, move } = panel,
    p = usePortal(),
    can = useCan()
  const [active, select] = useState('main'),
    [days, setDays] = useState(scope.days)
  const r = useRemote<NodeHistory>('/infra/nodes/' + n.id + '/history?days=' + days)
  const tabs: (Tab | false)[] = [
    ['main', 'Resumo'],
    ['history', 'Histórico'],
    !!(n.interfaces?.length || n.software?.length) && ['ports', 'Interfaces e programas'],
    n.family === 'flow' && ['flow', 'Tráfego'],
    can('infra.diagnostics') && ['diagnosis', 'Diagnóstico'],
    can('infra.config.view') &&
      (n.family === 'router' || !!r.data?.versions?.length) && ['versions', 'Configurações'],
    !n.revokedAt &&
      (can('infra.secrets.use') || can('infra.secrets.manage')) &&
      purposes.some((v) => v === n.source) && ['vault', 'Cofre'],
    !n.revokedAt && can('infra.actions.view') && ['plans', 'Operações'],
  ]
  const tab = tabs.some((v) => v && v[0] === active) ? active : 'main'
  return (
    <>
      <Heading
        title={n.name}
        subtitle={titleOf(p, n.unitId) + ' · ' + sourceName[n.source]}
        back={() => move({})}
      >
        <Period days={days} pick={setDays} />
        {!n.revokedAt && (
          <Button
            variant="secondary"
            icon={Network}
            onClick={() => move({ tab: 'topologia', asset: 0, company: n.companyId, unit: n.unitId })}
          >
            Topologia
          </Button>
        )}
      </Heading>
      <Tabs items={tabs} active={tab} onPick={select} label="Detalhes do equipamento" />
      <RefreshOnUpdate refresh={r.retry} />
      {tab === 'main' ? (
        <Identification n={n} panel={panel} />
      ) : tab === 'ports' ? (
        <Equipment n={n} />
      ) : tab === 'flow' ? (
        <Flows n={n} days={days} />
      ) : tab === 'diagnosis' ? (
        <DiagnosticPanel days={days} n={n} />
      ) : r.data ? (
        tab === 'history' ? (
          <HistoryChart history={r.data} />
        ) : tab === 'versions' ? (
          <Versions n={n} history={r.data} />
        ) : tab === 'vault' ? (
          <Vault n={n} history={r.data} />
        ) : (
          <Operations node={n} versions={r.data.versions} />
        )
      ) : (
        <Wait {...r} />
      )}
    </>
  )
}
