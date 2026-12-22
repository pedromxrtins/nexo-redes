import { useState } from 'react'
import {
  Activity,
  ArrowRight,
  ClipboardCheck,
  FileCheck2,
  ListChecks,
  PlayCircle,
  ShieldCheck,
  Siren,
  Ticket,
  Undo2,
  XCircle,
} from 'lucide-react'
import {
  type Incident,
  type Intent,
  type NodeView,
  type JobView,
  type Configuration,
  rightOf,
} from '../../shared/infra.ts'
import { useCan, Tabs } from '../business/ui.tsx'
import { errText, match, stamp, text, usePortal } from '../portal.tsx'
import {
  Badge,
  Button,
  Empty,
  Field,
  FormModal,
  Info,
  Modal,
  Paginate,
  RecordTable,
  SearchBox,
  Select,
  Surface,
} from '../ui.tsx'
import {
  Entity,
  Label,
  Reason,
  ReasonModal,
  localDate,
  seconds,
  timestamp,
  titleOf,
  useOperation,
  type Panel,
} from './common.tsx'

export function IncidentInfo({ entry: i, nodes }: { entry: Incident; nodes: NodeView[] }) {
  const p = usePortal(),
    can = useCan(),
    act = useOperation()
  const [busy, set] = useState(false)
  const ref = '/incidents/' + i.id
  const n = nodes.find((v) => v.id === i.nodeId)
  const affected = nodes.filter((v) => i.affected.includes(v.id) && v.id !== n?.id)
  const ticket = async () => {
    try {
      set(true)
      const item = await act(ref + '/ticket', {}, 'POST', 'Chamado aberto', true)
      p.go('tickets', item.id)
    } catch (e) {
      p.toast(errText(e), true)
    } finally {
      set(false)
    }
  }
  return (
    <Modal title={'Incidente #' + i.id} description={titleOf(p, i.unitId)} wide>
      <div className="modal-body stack nd-dialog">
        <div className="nd-row">
          <Label value={i.level} />
          <Badge tone={i.closedAt ? 'green' : 'gray'}>
            {i.closedAt ? 'Encerrado' : i.ackAt ? 'Reconhecido' : 'Em aberto'}
          </Badge>
          <span className="nd-muted">{seconds(i.openedAt)}</span>
        </div>
        <h3>{i.title}</h3>
        <p>{i.evidence}</p>
        {i.ackAt && (
          <p>
            Reconhecido por {p.person(i.ackBy)?.name || 'técnico autorizado'} em {stamp(i.ackAt)}.
          </p>
        )}
        {i.closedAt && (
          <Info tone="green">
            {stamp(i.closedAt)} · {i.closeReason}
          </Info>
        )}
        {n && (
          <div className="nd-row">
            <Button
              variant="secondary"
              icon={Activity}
              onClick={() => p.go('monitor', n.id, 'eventos|' + n.companyId + '|' + i.unitId)}
            >
              Abrir equipamento
            </Button>
            {n.assetId && (
              <Button variant="ghost" onClick={() => p.go('inventory', n.assetId!)}>
                Ver ativo
              </Button>
            )}
          </div>
        )}
        {n?.coverage && (
          <Info>
            {n.coverage.some((v) => v.covered)
              ? 'Cobertura identificada em ' +
                n.coverage
                  .filter((v) => v.covered)
                  .map((v) => v.name)
                  .join(', ') +
                '.'
              : 'Sem cobertura explícita identificada. Confira o contrato antes do atendimento.'}
          </Info>
        )}
        {!!affected.length && (
          <div>
            <h3>Impactos registrados ({affected.length})</h3>
            <div className="nd-chips">
              {affected.map((v) => (
                <button
                  key={v.id}
                  onClick={() => p.go('monitor', v.id, 'eventos|' + v.companyId + '|' + i.unitId)}
                >
                  {v.name}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="nd-row">
          {i.ticketId ? (
            <Button icon={Ticket} onClick={() => p.go('tickets', i.ticketId!)}>
              Abrir chamado #{i.ticketId}
            </Button>
          ) : (
            !i.closedAt &&
            can('infra.events.ticket') && (
              <Button icon={Ticket} busy={busy} onClick={ticket}>
                Criar chamado
              </Button>
            )
          )}
          {!i.closedAt && can('infra.events.manage') && (
            <>
              {!i.ackAt && (
                <Button
                  variant="secondary"
                  icon={ClipboardCheck}
                  onClick={() =>
                    p.show(
                      <ReasonModal
                        path={ref + '/decision'}
                        title="Reconhecer incidente"
                        subtitle={i.title}
                        body={{ action: 'ack' }}
                        submit="Reconhecer"
                      />,
                    )
                  }
                >
                  Reconhecer
                </Button>
              )}
              <Button
                variant="ghost"
                onClick={() =>
                  p.show(
                    <ReasonModal
                      path={ref + '/decision'}
                      title="Encerrar incidente"
                      subtitle={i.title}
                      body={{ action: 'close' }}
                      submit="Encerrar"
                    />,
                  )
                }
              >
                Encerrar
              </Button>
            </>
          )}
        </div>
      </div>
    </Modal>
  )
}
export function IncidentList({
  rows,
  nodes,
  compact = false,
}: {
  rows: Incident[]
  nodes: NodeView[]
  compact?: boolean
}) {
  const p = usePortal()
  if (!rows.length)
    return (
      <Empty
        icon={ShieldCheck}
        title={compact ? 'Nenhum incidente aberto' : 'Nenhum incidente no filtro'}
        detail={
          compact
            ? 'As próximas ocorrências aparecerão aqui.'
            : 'Confira o período e a gravidade escolhidos.'
        }
      />
    )
  return (
    <Paginate
      items={rows}
      limit={compact ? 5 : 12}
      render={(part) => (
        <div className="nd-notices">
          {part.map((i) => (
            <button
              className="nd-notice"
              key={i.id}
              onClick={() => p.show(<IncidentInfo entry={i} nodes={nodes} />)}
            >
              <span
                className={'nd-icon ' + (i.closedAt ? 'up' : i.level === 'Crítico' ? 'down' : 'degraded')}
              >
                {i.closedAt ? <FileCheck2 size={18} /> : <Siren size={18} />}
              </span>
              <span className="nd-notice-text">
                <strong>{i.title}</strong>
                <small>
                  {titleOf(p, i.unitId)} · {stamp(i.openedAt)}
                </small>
                {!compact && (
                  <small>
                    {i.ackAt ? 'Reconhecido · ' : ''}
                    {i.affected.length ? i.affected.length + ' impactos · ' : ''}
                    {i.ticketId ? 'Chamado #' + i.ticketId : 'Sem chamado'}
                  </small>
                )}
              </span>
              <Label value={i.closedAt ? 'Encerrado' : i.level} />
              <ArrowRight size={15} />
            </button>
          ))}
        </div>
      )}
    />
  )
}
export function Events({
  scope,
  feed,
  open,
  severity,
  setSeverity,
  eventState,
  changeEventState,
}: Panel) {
  const p = usePortal(),
    { tab: state, query } = eventState
  const setState = (tab: string) => changeEventState({ ...eventState, tab })
  const search = (query: string) => changeEventState({ ...eventState, query })
  const since = feed.overview.now - scope.days * 86400000
  const events = feed.events.filter(
    (v) =>
      v.at >= since &&
      (!severity || v.level === severity) &&
      match(query, v.label, v.category, titleOf(p, v.unitId)),
  )
  const alerts = feed.incidents.filter(
    (i) =>
      (!i.closedAt || i.closedAt >= since) &&
      (!severity || i.level === severity) &&
      match(query, i.title, i.id, i.evidence, i.ticketId, titleOf(p, i.unitId)),
  )
  const selected = alerts.filter((v) => (state === 'open' ? !v.closedAt : !!v.closedAt))
  return (
    <div className="nd-stack">
      <div className="nd-row nd-between">
        <SearchBox value={query} set={search} placeholder="Buscar evento ou chamado" />
        <Select
          label="Gravidade"
          value={severity}
          onChange={setSeverity}
          options={[['', 'Todas as gravidades'], 'Crítico', 'Atenção', 'Informação']}
        />
      </div>
      <Tabs
        label="Lista de eventos"
        active={state}
        onPick={setState}
        items={[
          ['open', 'Em aberto', alerts.filter((v) => !v.closedAt).length],
          ['closed', 'Encerrados', alerts.filter((v) => v.closedAt).length],
          ['all', 'Linha do tempo', events.length],
        ]}
      />
      {state !== 'all' ? (
        <Surface>
          <IncidentList rows={selected} nodes={feed.nodes} />
        </Surface>
      ) : (
        <Surface
          title="Eventos recentes"
          subtitle="Até 500 registros mais recentes no escopo consultado."
        >
          {!events.length ? (
            <Empty />
          ) : (
            <Paginate
              items={events}
              render={(part) => (
                <RecordTable columns={['Quando', 'Evento', 'Origem', 'Gravidade']}>
                  {part.map((v) => {
                    const n = feed.nodes.find((x) => x.id === v.nodeId)
                    return (
                      <tr key={v.id}>
                        <td>{seconds(v.at)}</td>
                        <td>
                          <Entity title={v.category} detail={v.label} />
                        </td>
                        <td>
                          <Entity
                            title={n?.name || 'Agente #' + v.agentId}
                            onClick={n ? () => open(n.id) : undefined}
                            detail={titleOf(p, v.unitId)}
                          />
                        </td>
                        <td>
                          <Label value={v.level} />
                        </td>
                      </tr>
                    )
                  })}
                </RecordTable>
              )}
            />
          )}
        </Surface>
      )}
    </div>
  )
}
export function AuditLog({ scope, feed }: Panel) {
  const p = usePortal(),
    [query, set] = useState('')
  const list = feed.audit.filter(
    (v) =>
      v.at >= feed.overview.now - scope.days * 86400000 &&
      match(query, v.event, v.origin, v.detail, p.person(v.userId)?.name, titleOf(p, v.unitId)),
  )
  return (
    <Surface
      title="Auditoria da infraestrutura"
      subtitle="Até 500 registros recentes de instalações, intervenções e acessos."
      tools={<SearchBox value={query} set={set} placeholder="Buscar ação ou pessoa" />}
    >
      {list.length ? (
        <Paginate
          items={list}
          render={(part) => (
            <RecordTable columns={['Data', 'Responsável', 'Ação', 'Unidade']}>
              {part.map((v) => (
                <tr key={v.id}>
                  <td>{seconds(v.at)}</td>
                  <td>
                    <Entity
                      title={p.person(v.userId)?.name || v.origin}
                      detail={v.userId ? v.origin : undefined}
                    />
                  </td>
                  <td>
                    <Entity title={v.event} detail={v.detail} />
                  </td>
                  <td>
                    <Entity
                      title={titleOf(p, v.unitId)}
                      detail={
                        v.nodeId ? 'Equipamento #' + v.nodeId : v.agentId ? 'Agente #' + v.agentId : ''
                      }
                    />
                  </td>
                </tr>
              ))}
            </RecordTable>
          )}
        />
      ) : (
        <Empty />
      )}
    </Surface>
  )
}
export function IntentDetails({ op }: { op: Intent }) {
  return (
    <div className="nd-intent">
      <div className="nd-row nd-between">
        <strong>{op.title}</strong>
        <Badge tone={op.risk === 'Alto' ? 'red' : op.risk === 'Moderado' ? 'orange' : 'green'}>
          Risco {op.risk.toLowerCase()}
        </Badge>
      </div>
      <ol className="nd-list">
        {op.steps.map((s, i) => (
          <li key={i}>{s}</li>
        ))}
      </ol>
      <p>
        <strong>Validação</strong> · {op.checks.join('. ')}
      </p>
      <p>
        <strong>Recuperação</strong> · {op.recovery}
      </p>
      {op.packageDigest && (
        <details>
          <summary>SHA-256 do pacote</summary>
          <code>{op.packageDigest}</code>
        </details>
      )}
      <details>
        <summary>Identificador do plano</summary>
        <code>{op.hash}</code>
      </details>
    </div>
  )
}
export function ProposalForm({ n, op, restore }: { n: NodeView; op: Intent; restore?: Configuration }) {
  const act = useOperation()
  const now = Date.now()
  return (
    <FormModal
      title="Propor operação"
      description={n.name}
      submit="Enviar para aprovação"
      wide
      onSave={(fd) =>
        act(
          '/nodes/' + n.id + '/jobs',
          {
            action: op.id,
            hash: op.hash,
            startsAt: timestamp(fd, 'start'),
            expiresAt: timestamp(fd, 'end'),
            reason: text(fd, 'reason'),
            restoreId: restore?.id,
          },
          'POST',
          'Proposta registrada. Acompanhe em Operações.',
        )
      }
    >
      <div className="wide nd-dialog">
        <IntentDetails op={op} />
      </div>
      {op.kind !== 'refresh' && (
        <div className="wide">
          <Info tone="orange">
            {restore ? 'Restauração da versão ' + restore.version + '. ' : ''}Um segundo responsável
            precisa aprovar esta mudança. Alterações na configuração invalidam a proposta.
          </Info>
        </div>
      )}
      <Field label="Início local">
        <input type="datetime-local" name="start" required defaultValue={localDate(now)} />
      </Field>
      <Field label="Fim local" hint="Janela máxima de uma hora.">
        <input type="datetime-local" name="end" required defaultValue={localDate(now + 30 * 60000)} />
      </Field>
      <Reason />
    </FormModal>
  )
}
function Review({ job: j }: { job: JobView }) {
  const p = usePortal(),
    can = useCan()
  const decide =
    can('infra.actions.approve') &&
    (!['profile', 'restore'].includes(j.intent.kind) || can('infra.config.view'))
  const same = j.createdBy === p.me.id && j.intent.kind !== 'refresh'
  const pending = ['Proposta', 'Autorizada', 'Em execução'].includes(j.state)
  const path = '/jobs/' + j.id
  const decision = (approve: boolean) =>
    p.show(
      <ReasonModal
        title={(approve ? 'Autorizar' : 'Recusar') + ' operação #' + j.id}
        subtitle={j.intent.title + ' · ' + j.name}
        submit={approve ? 'Autorizar' : 'Recusar'}
        path={path + '/decision'}
        body={{ approve, hash: j.hash }}
        danger={!approve}
      />,
    )
  return (
    <Modal title={'Operação #' + j.id} description={j.name + ' · ' + titleOf(p, j.unitId)} wide>
      <div className="modal-body stack nd-dialog">
        <div className="nd-row">
          <Label value={j.state} />
          <small>
            {stamp(j.startsAt)} até {stamp(j.expiresAt)}
          </small>
        </div>
        <IntentDetails op={j.intent} />
        <p>
          <strong>Solicitante</strong> · {p.person(j.createdBy)?.name || '#' + j.createdBy} · {j.reason}
        </p>
        {!!j.approvedBy && (
          <p>
            <strong>Decisão</strong> · {p.person(j.approvedBy)?.name || '#' + j.approvedBy} · {j.decision}
          </p>
        )}
        {!!j.snapshotId && (
          <p>
            Cópia inicial #{j.snapshotId}
            {j.restoreId ? ' · Restaurar cópia #' + j.restoreId : ''}
          </p>
        )}
        <p>
          Executor · Agente #{j.agentId}
          {j.sentAt ? ' · Iniciado em ' + seconds(j.sentAt) : ' · Aguardando entrega'}
        </p>
        {j.result && <Info tone={j.state === 'Validada' ? 'green' : 'orange'}>{j.result}</Info>}
        {same && j.state === 'Proposta' && (
          <Info>O solicitante precisa de outro aprovador para esta operação.</Info>
        )}
        <div className="nd-row">
          {j.state === 'Proposta' && decide && (
            <>
              {!same && (
                <Button icon={PlayCircle} onClick={() => decision(true)}>
                  Autorizar
                </Button>
              )}
              <Button variant="ghost" onClick={() => decision(false)}>
                Recusar
              </Button>
            </>
          )}
          {pending && can('infra.actions.stop') && (
            <Button
              variant="secondary"
              icon={XCircle}
              onClick={() =>
                p.show(
                  <ReasonModal
                    title="Interromper operação"
                    path={path + '/stop'}
                    subtitle="O agente confere a autorização a cada etapa. Aguarde o resultado para confirmar a interrupção."
                    submit="Interromper"
                    danger
                  />,
                )
              }
            >
              Interromper
            </Button>
          )}
          {can('infra.devices.view') && (
            <Button variant="ghost" onClick={() => p.go('monitor', j.nodeId, 'operacoes|0|' + j.unitId)}>
              Ver equipamento
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
export function Jobs({ feed, scope }: Panel) {
  const p = usePortal(),
    [query, set] = useState(''),
    [status, pick] = useState('')
  const list = feed.jobs.filter(
    (j) =>
      (!j.finishedAt || j.finishedAt >= feed.overview.now - scope.days * 86400000) &&
      match(query, j.id, j.intent.title, j.name, titleOf(p, j.unitId)) &&
      (!status || j.state === status),
  )
  return (
    <div className="nd-stack">
      <div className="nd-row nd-between">
        <SearchBox value={query} set={set} placeholder="Buscar plano ou equipamento" />
        <Select
          value={status}
          onChange={pick}
          label="Estado da operação"
          options={[['', 'Todos os estados'], ...new Set(feed.jobs.map((j) => j.state))]}
        />
      </div>
      <Surface
        title="Fila de operações"
        subtitle="Apenas as ações declaradas pela instalação podem ser propostas."
      >
        {!list.length ? (
          <Empty
            icon={ListChecks}
            title="Nenhuma operação neste filtro"
            detail="Para propor uma mudança, abra o equipamento e consulte as operações disponíveis."
          />
        ) : (
          <Paginate
            items={list}
            render={(part) => (
              <RecordTable columns={['Plano', 'Equipamento', 'Janela', 'Situação', 'Revisão']}>
                {part.map((j) => (
                  <tr key={j.id}>
                    <td>
                      <Entity
                        title={'#' + j.id + ' · ' + j.intent.title}
                        detail={p.person(j.createdBy)?.name}
                        onClick={() => p.show(<Review job={j} />)}
                      />
                    </td>
                    <td>
                      <Entity title={j.name} detail={titleOf(p, j.unitId)} />
                    </td>
                    <td>
                      <Entity title={stamp(j.startsAt)} detail={'até ' + stamp(j.expiresAt)} />
                    </td>
                    <td>
                      <Label value={j.state} />
                    </td>
                    <td>
                      <Button variant="secondary" onClick={() => p.show(<Review job={j} />)}>
                        Detalhes
                      </Button>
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
export function Operations({ node: n, versions }: { node: NodeView; versions?: Configuration[] }) {
  const can = useCan(),
    p = usePortal()
  const list = n.capabilities || []
  const prior = versions?.[1]
  return (
    <Surface
      title="Operações disponíveis"
      subtitle="Cada plano está vinculado à identidade da instalação e ao estado medido."
    >
      {!list.length ? (
        <Empty
          icon={ListChecks}
          title="Nenhuma operação disponível"
          detail="Confira a coleta e os perfis habilitados localmente para este modelo."
        />
      ) : (
        <div className="nd-pad nd-stack">
          {list.map((op) => {
            const requires = ['profile', 'restore'].includes(op.kind)
            const blocked = n.stale
              ? 'Atualize a leitura antes de prosseguir.'
              : requires && (!n.assetId || !versions?.length)
                ? 'Vincule um ativo ao inventário e confirme a cópia de configuração.'
                : op.kind === 'restore' && !prior
                  ? 'Sem versão anterior compatível.'
                  : ''
            return (
              <div className="nd-stack" key={op.id}>
                <IntentDetails op={op} />
                {can('infra.actions.plan', rightOf[op.kind]) && (
                  <div className="nd-row">
                    {blocked ? (
                      <small>{blocked}</small>
                    ) : (
                      <Button
                        icon={op.kind === 'restore' ? Undo2 : PlayCircle}
                        onClick={() =>
                          p.show(
                            <ProposalForm
                              n={n}
                              op={op}
                              restore={op.kind === 'restore' ? prior : undefined}
                            />,
                          )
                        }
                      >
                        Propor operação
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </Surface>
  )
}
