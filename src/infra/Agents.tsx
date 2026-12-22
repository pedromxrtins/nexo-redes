import { CollectionForm } from './Setup.tsx'
import { useState } from 'react'
import {
  Ban,
  ClipboardCheck,
  Download,
  FileJson,
  Monitor,
  PackageCheck,
  Network,
  PlugZap,
  Settings2,
} from 'lucide-react'
import { relative, size, stamp, text, usePortal } from '../portal.tsx'
import {
  Button,
  CopyText,
  Empty,
  Field,
  FormModal,
  Info,
  Modal,
  Paginate,
  RecordTable,
  UnitFields,
} from '../ui.tsx'
import { useCan, useRemote, Wait } from '../business/ui.tsx'
import {
  Entity,
  FileButton,
  Label,
  localDate,
  Reason,
  ReasonModal,
  timestamp,
  titleOf,
  useOperation,
  type Panel,
} from './common.tsx'
import type { Agent, Installer } from '../../shared/infra.ts'

function Packages() {
  const r = useRemote<Installer[]>('/infra/installers')
  if (!r.data) return <Wait {...r} />
  if (!r.data.length)
    return (
      <Info>
        Nenhum pacote publicado neste servidor. A equipe de implantação pode gerar os instaladores com{' '}
        <code>npm run agent:package</code>.
      </Info>
    )
  return (
    <div className="nd-downloads">
      {r.data.map((v) => (
        <div key={v.name}>
          <div>
            <strong>
              {v.platform
                .replace('windows-', 'Windows · ')
                .replace('linux-', 'Linux · ')
                .replace('amd64', 'x64')
                .replace('arm64', 'ARM64')}
            </strong>
            <small>
              v{v.version} · {size(v.bytes)}
            </small>
          </div>
          <FileButton path={'/installers/' + v.platform} name={v.name} label="Baixar ZIP" />
          <details>
            <summary>Conferir SHA-256</summary>
            <code>{v.sha256}</code>
          </details>
        </div>
      ))}
    </div>
  )
}
export function PairModal({ unitId = 0 }: { unitId?: number }) {
  const [unit, set] = useState(unitId)
  const [mode, choose] = useState('network')
  const p = usePortal(),
    act = useOperation()
  return (
    <FormModal
      title="Parear agente"
      description="O código vincula uma única instalação à unidade escolhida."
      submit="Gerar código"
      onSave={async (fd) => {
        const name = text(fd, 'name')
        const result = await act('/agents', { unitId: unit, mode, name }, 'POST', '')
        p.show(
          <InstallModal
            code={result.code}
            expires={result.expiresAt}
            subtitle={name + ' · ' + titleOf(p, unit)}
          />,
        )
        return false
      }}
    >
      <UnitFields unitId={unit} setUnit={set} />
      <Field label="Nome da instalação" full>
        <input
          name="name"
          required
          minLength={2}
          maxLength={80}
          placeholder="Ex. Matriz · sala técnica"
        />
      </Field>
      <Field label="Modo de instalação" full>
        <select value={mode} onChange={(e) => choose(e.target.value)}>
          <option value="network">Rede da unidade</option>
          <option value="endpoint">Máquina individual</option>
        </select>
      </Field>
      <div className="wide">
        <Info icon={mode === 'network' ? Network : Monitor}>
          {mode === 'network'
            ? 'Começa pelo próprio host. Configure localmente os equipamentos e serviços autorizados para a coleta.'
            : 'Acompanha o próprio computador e os serviços cadastrados. A leitura de programas é opcional.'}
        </Info>
      </div>
    </FormModal>
  )
}
export function InstallModal({
  code,
  expires,
  subtitle,
}: {
  code?: string
  expires?: number
  subtitle?: string
}) {
  const p = usePortal()
  return (
    <Modal
      title={code ? 'Instalar o agente' : 'Pacotes de instalação'}
      description={subtitle || 'Escolha o sistema e a arquitetura do equipamento.'}
      wide
    >
      <div className="modal-body stack nd-install">
        {code && (
          <>
            <Info tone="orange" icon={ClipboardCheck}>
              O código aparece uma única vez e vale até {stamp(expires!)}. Digite-o no instalador do
              equipamento autorizado.
            </Info>
            <div className="nd-code">
              <code>{code}</code>
              <CopyText value={code} />
            </div>
          </>
        )}
        <Packages />
        <h3>Como conectar</h3>
        <ol className="nd-list">
          <li>Confira o resumo SHA-256 do pacote e extraia o ZIP no equipamento.</li>
          <li>
            Use <code>instalar.ps1</code> no Windows ou <code>instalar.sh</code> no Linux. Informe o
            endereço do portal e o código quando solicitado.
          </li>
          <li>
            Confirme o primeiro sinal na aba Agentes. Habilite medições adicionais em{' '}
            <code>agent.json</code> após validar a unidade.
          </li>
        </ol>
        <div className="nd-code">
          <code>{location.origin}</code>
          <CopyText value={location.origin} />
        </div>
        {location.protocol !== 'https:' && (
          <Info>
            Este endereço local funciona apenas neste computador. Instalações em outros equipamentos
            exigem uma origem HTTPS acessível e confiável.
          </Info>
        )}
        <Button onClick={() => p.close()}>Concluir</Button>
      </div>
    </Modal>
  )
}
function pilotOptions(feed: Panel['feed']) {
  return feed.nodes.flatMap((n) => {
    if (n.uid !== 'self' || n.stale || n.revokedAt) return []
    const update = n.capabilities?.find(
      (op) => op.kind === 'update' && op.id === 'update' && op.packageDigest,
    )
    const a = feed.agents.find((a) => a.id === n.agentId)
    return update && a && a.status === 'Conectado' ? [{ nodeId: n.id, update, a }] : []
  })
}
function Pilot({ available }: { available: ReturnType<typeof pilotOptions> }) {
  const p = usePortal(),
    act = useOperation()
  const choices = p.companies.filter((c) => available.some((v) => v.a.companyId === c.id))
  const [company, select] = useState(choices.length === 1 ? choices[0].id : 0),
    [selected, pick] = useState<number[]>([])
  const rows = available.filter((v) => v.a.companyId === company)
  const now = Date.now()
  return (
    <FormModal
      title="Atualizar grupo piloto"
      description="Selecione até 25 instalações do mesmo cliente."
      wide
      submit="Propor atualizações"
      disabled={!selected.length}
      onSave={async (fd) => {
        const items = rows
          .filter((r) => selected.includes(r.nodeId))
          .map((v) => ({ nodeId: v.nodeId, hash: v.update.hash }))
        await act(
          '/updates',
          {
            companyId: company,
            items,
            startsAt: timestamp(fd, 'start'),
            expiresAt: timestamp(fd, 'end'),
            reason: text(fd, 'reason'),
          },
          'POST',
          'Propostas registradas. Acompanhe as aprovações em Operações.',
        )
      }}
    >
      <Field label="Cliente do grupo" full>
        <select
          required
          value={company}
          onChange={(e) => {
            select(+e.target.value)
            pick([])
          }}
        >
          <option value={0} disabled>
            Selecione o cliente
          </option>
          {choices.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </Field>
      <div className="wide nd-stack">
        {rows.map(({ nodeId, a, update }) => (
          <label key={nodeId} className="nd-check">
            <input
              type="checkbox"
              checked={selected.includes(nodeId)}
              disabled={!selected.includes(nodeId) && selected.length >= 25}
              onChange={(e) =>
                pick(e.target.checked ? [...selected, nodeId] : selected.filter((v) => v !== nodeId))
              }
            />
            <span>
              <strong>{a.name}</strong> · {p.unit(a.unitId)?.name}
              <small className="nd-sub">
                {a.platform} · v{a.version} · {update.title}
              </small>
            </span>
          </label>
        ))}
      </div>
      <Field label="Início local">
        <input type="datetime-local" name="start" required defaultValue={localDate(now)} />
      </Field>
      <Field label="Fim local" hint="Janela de até uma hora.">
        <input type="datetime-local" name="end" required defaultValue={localDate(now + 30 * 60000)} />
      </Field>
      <Reason />
      <div className="wide">
        <Info>
          Cada instalação terá uma proposta e exigirá aprovação independente. Confira a nova versão e o
          sinal do grupo piloto antes de ampliar a distribuição.
        </Info>
      </div>
    </FormModal>
  )
}
function PolicyForm({ a }: { a: Agent }) {
  const act = useOperation(),
    p = a.policy
  const fields = [
    ['heartbeat', 'Intervalo dos sinais (s)', 15, 900],
    ['misses', 'Sinais perdidos até o alerta', 2, 20],
    ['cooldown', 'Intervalo entre chamados (min)', 5, 1440],
    ['retention', 'Retenção das leituras (dias)', 1, 365],
    ['criticalDisk', 'Limite de disco usado (%)', 30, 100],
    ['warningLoss', 'Perda nas provas (%)', 0.01, 100],
    ['limitMs', 'Latência máxima (ms)', 1, 60000],
  ] as const
  return (
    <FormModal
      title="Política do agente"
      description={a.name}
      wide
      submit="Salvar política"
      onSave={(fd) =>
        act(
          '/agents/' + a.id + '/policy',
          {
            revision: a.revision,
            policy: {
              ...p,
              ...Object.fromEntries(fields.map(([k]) => [k, Number(text(fd, k))])),
              maintenanceUntil: timestamp(fd, 'maintenance'),
              tickets: text(fd, 'tickets'),
              paused: fd.has('paused'),
              notifyUnknown: fd.has('notifyUnknown'),
            },
          },
          'PUT',
          'Política atualizada',
        )
      }
    >
      {fields.map(([k, label, min, max]) => (
        <Field key={k} label={label}>
          <input
            type="number"
            name={k}
            min={min}
            max={max}
            step={k === 'warningLoss' ? 0.01 : 1}
            required
            defaultValue={p[k]}
          />
        </Field>
      ))}
      <Field label="Abertura de chamados">
        <select name="tickets" defaultValue={p.tickets}>
          {['Prévia', 'Automático', 'Desligado'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label="Manutenção até" full hint="Horário local. Deixe vazio para encerrar a janela.">
        <input
          name="maintenance"
          type="datetime-local"
          defaultValue={p.maintenanceUntil > Date.now() ? localDate(p.maintenanceUntil) : ''}
        />
      </Field>
      <label className="nd-check wide">
        <input type="checkbox" name="notifyUnknown" defaultChecked={p.notifyUnknown} />
        Destacar descobertas sem classificação
      </label>
      <label className="nd-check wide">
        <input type="checkbox" name="paused" defaultChecked={p.paused} />
        Pausar intervenções e chamados automáticos
      </label>
      <div className="wide">
        <Info>
          Em prévia, os incidentes ficam disponíveis para revisão. O modo automático exige persistência da
          falha e acesso vigente do responsável. Reduzir a retenção elimina medições antigas na próxima
          limpeza.
        </Info>
      </div>
    </FormModal>
  )
}
export function Agents({ feed, scope, open, move }: Panel) {
  const p = usePortal(),
    can = useCan()
  const [showAll, toggle] = useState(false)
  const list = feed.agents.filter((a) => showAll || !a.revokedAt)
  const pair = can('infra.agents.pair')
  const offers = can(
    'infra.actions.update',
    'infra.actions.plan',
    'infra.actions.view',
    'infra.devices.view',
  )
    ? pilotOptions(feed)
    : []
  const actions =
    pair ||
    can('infra.agents.policy') ||
    can('infra.agents.revoke') ||
    (showAll && can('infra.devices.view'))
  return (
    <div className="nd-stack">
      <div className="nd-row nd-between">
        <label className="nd-check">
          <input type="checkbox" checked={showAll} onChange={(e) => toggle(e.target.checked)} />
          Incluir revogados
        </label>
        <div className="nd-row">
          {offers.length > 0 && (
            <Button
              icon={PackageCheck}
              variant="secondary"
              onClick={() => p.show(<Pilot available={offers} />)}
            >
              Grupo piloto ({offers.length})
            </Button>
          )}
          {pair && (
            <>
              <Button icon={Download} variant="secondary" onClick={() => p.show(<InstallModal />)}>
                Instaladores
              </Button>
              <Button
                icon={PlugZap}
                disabled={!p.units.length}
                onClick={() => p.show(<PairModal unitId={scope.unit} />)}
              >
                Parear agente
              </Button>
            </>
          )}
        </div>
      </div>
      <section className="surface">
        {!list.length ? (
          <Empty
            icon={Network}
            title="Nenhum agente neste filtro"
            detail={
              pair
                ? 'Gere um código para a primeira instalação desta unidade.'
                : 'Aguardando uma instalação autorizada.'
            }
          />
        ) : (
          <Paginate
            items={list}
            render={(part) => (
              <RecordTable
                columns={[
                  'Instalação',
                  'Situação',
                  'Último sinal',
                  'Fila local',
                  ...(actions ? ['Ações'] : []),
                ]}
              >
                {part.map((a) => {
                  const self = feed.nodes.find((n) => n.agentId === a.id && n.uid === 'self')
                  const policy = a.policy
                  return (
                    <tr key={a.id}>
                      <td>
                        <Entity
                          title={a.name}
                          onClick={self ? () => open(self.id) : undefined}
                          detail={titleOf(p, a.unitId)}
                          icon={a.mode === 'network' ? <Network size={18} /> : <Monitor size={18} />}
                        />
                        <small className="nd-sub">
                          {a.mode === 'network' ? 'Rede' : 'Endpoint'}
                          {a.version ? ' · v' + a.version + ' · ' + a.platform : ''}
                        </small>
                      </td>
                      <td>
                        <Label value={a.status} />
                        <small className="nd-sub">
                          {a.revokedAt
                            ? 'Revogado em ' + stamp(a.revokedAt)
                            : !a.pairedAt
                              ? 'Código até ' + stamp(a.expiresAt)
                              : 'Chamados · ' + policy.tickets}
                        </small>
                      </td>
                      <td>
                        {a.lastAt ? (
                          <Entity title={relative(a.lastAt)} detail={stamp(a.lastAt)} />
                        ) : (
                          'Ainda sem sinal'
                        )}
                        <small className="nd-sub">A cada {policy.heartbeat} s</small>
                      </td>
                      <td>
                        {a.queued} pendentes<small className="nd-sub">{a.dropped} descartes</small>
                      </td>
                      {actions && (
                        <td>
                          <div className="nd-row">
                            {!!a.revokedAt && a.pairedAt && can('infra.devices.view') && (
                              <Button
                                variant="secondary"
                                onClick={() =>
                                  move({
                                    tab: 'equipamentos',
                                    archive: a.id,
                                    company: a.companyId,
                                    unit: a.unitId,
                                    asset: 0,
                                  })
                                }
                              >
                                Histórico
                              </Button>
                            )}
                            {!a.revokedAt && pair && a.pairedAt && (
                              <Button
                                variant="secondary"
                                icon={FileJson}
                                onClick={() => p.show(<CollectionForm agent={a} />)}
                              >
                                Coleta
                              </Button>
                            )}
                            {!a.revokedAt && can('infra.agents.policy') && (
                              <Button
                                icon={Settings2}
                                variant="secondary"
                                onClick={() => p.show(<PolicyForm a={a} />)}
                              >
                                Política
                              </Button>
                            )}
                            {!a.revokedAt && can('infra.agents.revoke') && (
                              <Button
                                icon={Ban}
                                variant="ghost"
                                onClick={() =>
                                  p.show(
                                    <ReasonModal
                                      title="Revogar instalação"
                                      subtitle={
                                        a.name +
                                        ' perderá o acesso ao portal. O código, as autorizações e os planos pendentes serão invalidados.'
                                      }
                                      danger
                                      submit="Revogar"
                                      path={'/agents/' + a.id + '/revoke'}
                                    />,
                                  )
                                }
                              >
                                Revogar
                              </Button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  )
                })}
              </RecordTable>
            )}
          />
        )}
      </section>
    </div>
  )
}
