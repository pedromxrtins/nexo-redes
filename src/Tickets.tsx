import { RegistrationAction } from './Registration.tsx'
import { useState, type FormEvent } from 'react'
import {
  Archive,
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  FileText,
  Lock,
  MessageSquare,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Send,
  Ticket as TicketIcon,
  UserRoundCheck,
  X,
} from 'lucide-react'
import { fileLimit, priorities, protocol, statuses, type Ticket } from '../shared/model.ts'
import { api, errText, match, personName, relative, size, stamp, text, usePortal } from './portal.tsx'
import {
  AssignedSelect,
  Avatar,
  Button,
  Details,
  DownloadButton,
  Empty,
  ErrorLine,
  Field,
  FormModal,
  Heading,
  IconButton,
  Info,
  Paginate,
  PriorityTag,
  SearchBox,
  Segments,
  Select,
  StatusTag,
  Surface,
  UnitFields,
} from './ui.tsx'

function TicketOptions({
  unitId,
  ticket,
  assets = [],
}: {
  unitId: number
  ticket?: Ticket
  assets?: number[]
}) {
  const p = usePortal()
  const available = p.assets.filter((a) => a.unitId === unitId)
  return (
    <>
      <Field label="Prioridade">
        <select name="priority" defaultValue={ticket?.priority ?? 'Média'}>
          {priorities.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <AssignedSelect value={ticket?.assigneeId} unitId={unitId} />
      {available.length > 0 && (
        <fieldset className="check-array wide">
          <legend>Equipamentos vinculados</legend>
          {available.map((a) => (
            <label key={a.id}>
              <input type="checkbox" name="assets" value={a.id} defaultChecked={assets.includes(a.id)} />
              <span>
                {a.name}
                {a.ip && <small>{a.ip}</small>}
              </span>
            </label>
          ))}
        </fieldset>
      )}
    </>
  )
}
function options(fd: FormData) {
  return {
    priority: text(fd, 'priority'),
    assigneeId: Number(fd.get('assigneeId')) || null,
    assets: fd.getAll('assets').map(Number),
  }
}

export function TicketForm({ unitId, assetId }: { unitId?: number; assetId?: number }) {
  const p = usePortal(),
    client = p.me.role === 'client'
  const [unit, setUnit] = useState(unitId || p.me.unitId || (p.units.length === 1 ? p.units[0].id : 0))
  const [owner, setOwner] = useState(0)
  const eligible = p.people.filter((u) => u.role === 'client' && u.unitId === unit && u.active)
  return (
    <FormModal
      title="Novo chamado"
      submit="Abrir chamado"
      wide={!client}
      disabled={!p.units.length}
      onSave={async (fd) => {
        const body = {
          unitId: unit,
          title: text(fd, 'title'),
          description: text(fd, 'description'),
          started: text(fd, 'started'),
          impact: text(fd, 'impact'),
          ...(client
            ? { priority: text(fd, 'priority'), assets: assetId ? [assetId] : [] }
            : { ownerId: owner || null, requester: text(fd, 'requester'), ...options(fd) }),
        }
        const { id } = await p.mutate('/tickets', body, 'POST', 'Chamado aberto.')
        p.go('tickets', id)
      }}
    >
      {client ? (
        <div className="wide">
          <Info icon={TicketIcon}>
            {p.company(unit)?.name} · {p.unit(unit)?.name}
            {assetId ? ' · ' + p.asset(assetId)?.name : ''}
          </Info>
        </div>
      ) : (
        <>
          <UnitFields
            unitId={unit}
            setUnit={(v) => {
              setUnit(v)
              setOwner(0)
            }}
            lock={!!assetId}
          />
          {!p.units.length && (
            <div className="wide">
              <Info>Cadastre um cliente e uma unidade para abrir o primeiro chamado.</Info>
            </div>
          )}
          <Field
            label="Solicitante"
            full={!!owner}
            hint={owner ? 'Visível para esta conta no portal.' : undefined}
          >
            <select value={owner} onChange={(e) => setOwner(+e.target.value)}>
              <option value="0">Sem conta vinculada</option>
              {eligible.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
            </select>
          </Field>
          {!owner && (
            <Field label="Nome do contato" hint="Sem conta, o chamado fica só com a equipe.">
              <input name="requester" placeholder={p.me.name} maxLength={100} />
            </Field>
          )}
        </>
      )}
      <Field label="Assunto" full>
        <input
          name="title"
          minLength={3}
          maxLength={140}
          required
          placeholder="Ex. Impressora da recepção sem conexão"
        />
      </Field>
      <Field
        label="Descrição"
        full
        hint="Não inclua senhas. Você pode anexar uma imagem ou PDF na conversa."
      >
        <textarea
          name="description"
          rows={4}
          minLength={3}
          maxLength={5000}
          required
          placeholder="Descreva o problema e o que já foi testado."
        />
      </Field>
      <Field label="Desde quando?">
        <input name="started" placeholder="Ex. Hoje às 9h" maxLength={90} />
      </Field>
      <Field label="Quem foi afetado?">
        <input name="impact" placeholder="Ex. Toda a recepção" maxLength={240} />
      </Field>
      {client ? (
        <Field label="Prioridade" full>
          <select name="priority" defaultValue="Média">
            {priorities.map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
      ) : (
        <TicketOptions unitId={unit} assets={assetId ? [assetId] : []} />
      )}
    </FormModal>
  )
}
export function TicketsTable({ tickets, compact = false }: { tickets: Ticket[]; compact?: boolean }) {
  const p = usePortal(),
    client = p.me.role === 'client'
  if (!tickets.length)
    return (
      <Empty
        icon={TicketIcon}
        title="Nenhum chamado"
        detail={
          p.tickets.length
            ? 'Não há chamados para os filtros atuais.'
            : !p.units.length
              ? p.me.role === 'admin'
                ? 'Cadastre o primeiro cliente para abrir um chamado.'
                : 'Peça ao administrador acesso a uma unidade.'
              : 'Abra o primeiro chamado para acompanhar o atendimento.'
        }
      />
    )
  return (
    <div className="table-scroll tickets-scroll">
      <table
        className={
          'data-table ticket-table ' + (compact ? 'compact' : '') + (client ? ' client-table' : '')
        }
      >
        <thead>
          <tr>
            <th>Chamado</th>
            {!client && <th>Cliente</th>}
            <th>Prioridade</th>
            <th>Status</th>
            <th>Atualização</th>
            <th aria-label="Abrir" />
          </tr>
        </thead>
        <tbody>
          {tickets.map((t) => {
            const co = p.company(t.unitId)
            return (
              <tr key={t.id} className="clickable" onClick={() => p.go('tickets', t.id)}>
                <td>
                  <button type="button" className="cell-btn" title={t.title}>
                    <span className="protocol">{protocol(t.id)}</span>
                    <strong>{t.title}</strong>
                  </button>
                </td>
                {!client && (
                  <td className="client-cell">
                    <span className="with-icon">
                      <Avatar name={co?.name || ''} id={co?.id} />
                      <span>{co?.name}</span>
                    </span>
                  </td>
                )}
                <td className="priority-cell">
                  <PriorityTag priority={t.priority} />
                </td>
                <td className="status-cell">
                  <StatusTag status={t.status} />
                </td>
                <td className="muted time-cell" title={stamp(t.updatedAt)}>
                  {relative(t.updatedAt)}
                </td>
                <td className="arrow-cell">
                  <ChevronRight size={16} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
function EditTicket({ ticket: t }: { ticket: Ticket }) {
  const p = usePortal()
  return (
    <FormModal
      title={'Editar atendimento ' + protocol(t.id)}
      wide
      submit="Salvar alterações"
      onSave={(fd) =>
        p.mutate(
          '/tickets/' + t.id,
          { ...options(fd), updatedAt: t.updatedAt },
          'PATCH',
          'Atendimento atualizado.',
        )
      }
    >
      <TicketOptions unitId={t.unitId} ticket={t} assets={t.assets} />
    </FormModal>
  )
}
function StatusForm({ ticket: t, reopen = false }: { ticket: Ticket; reopen?: boolean }) {
  const p = usePortal()
  return (
    <FormModal
      title={reopen ? 'Reabrir chamado' : 'Resolver chamado'}
      submit={reopen ? 'Reabrir chamado' : 'Resolver chamado'}
      onSave={(fd) =>
        p.mutate(
          '/tickets/' + t.id,
          { status: reopen ? 'Aberto' : 'Resolvido', reply: text(fd, 'reply'), updatedAt: t.updatedAt },
          'PATCH',
          reopen ? 'Chamado reaberto.' : 'Chamado resolvido.',
        )
      }
    >
      <Field
        label={reopen ? 'Por que o problema voltou?' : 'Solução para o solicitante'}
        full
        hint="Esta mensagem é pública no chamado."
      >
        <textarea
          rows={4}
          name="reply"
          maxLength={5000}
          required
          placeholder={reopen ? 'Descreva o que aconteceu.' : 'Registre o resultado e como foi validado.'}
        />
      </Field>
      {!reopen && (
        <div className="wide">
          <Info tone="orange">
            As pendências dos equipamentos continuam na fila até a conclusão de cada tarefa.
          </Info>
        </div>
      )}
    </FormModal>
  )
}
function Conversation({ t }: { t: Ticket }) {
  const p = usePortal()
  const [internal, setInternal] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [reply, setReply] = useState(''),
    [note, setNote] = useState(''),
    [attachment, setAttachment] = useState<File>(),
    [privateFile, setPrivateFile] = useState<File>()
  const [msg, setMsg] = internal ? ([note, setNote] as const) : ([reply, setReply] as const)
  const [file, setFile] = internal
    ? ([privateFile, setPrivateFile] as const)
    : ([attachment, setAttachment] as const)
  const client = p.me.role === 'client'
  const messages = p.messages.filter((m) => m.ticketId === t.id)
  async function send(e: FormEvent) {
    e.preventDefault()
    setError('')
    if (busy) return
    if (
      file &&
      (!/\.(pdf|png|jpe?g)$/i.test(file.name) || !file.size || file.size > fileLimit('attachment'))
    ) {
      setError('Anexe um PDF, PNG ou JPG de até 5 MB.')
      return
    }
    setBusy(true)
    try {
      const { id } = await api<{ id: number }>('/tickets/' + t.id + '/messages', {
        body: msg.trim(),
        kind: internal ? 'note' : 'reply',
      })
      setMsg('')
      if (file) {
        try {
          await api('/messages/' + id + '/attachment?name=' + encodeURIComponent(file.name), file)
          setFile(undefined)
        } catch (e) {
          setError('Mensagem enviada sem anexo. ' + errText(e))
        }
      }
      await p.reload()
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }
  return (
    <Surface title="Conversa" className="conversation">
      <div className="messages">
        <div className="message">
          <Avatar name={t.requester} round id={t.ownerId ?? 0} />
          <div>
            <div className="msg-meta">
              <strong>{t.requester}</strong>
              <span>{stamp(t.createdAt)}</span>
            </div>
            <p>{t.description}</p>
            {(t.started || t.impact) && (
              <div className="msg-impact">
                {t.started && <span>Início · {t.started}</span>}
                {t.impact && <span>Impacto · {t.impact}</span>}
              </div>
            )}
          </div>
        </div>
        {messages.map((m) => {
          if (m.kind === 'event')
            return (
              <div key={m.id} className="message-event">
                <Clock3 size={14} />
                <span>{m.body}</span>
                <small>{stamp(m.createdAt)}</small>
              </div>
            )
          const author = personName(p.person(m.userId))
          return (
            <div key={m.id} className={'message ' + (m.kind === 'note' ? 'internal' : '')}>
              <Avatar name={author} id={m.userId} round />
              <div>
                <div className="msg-meta">
                  <strong>{author}</strong>
                  {m.kind === 'note' && (
                    <b>
                      <Lock size={12} /> Nota interna
                    </b>
                  )}
                  <span>{stamp(m.createdAt)}</span>
                </div>
                <p>{m.body}</p>
                {p.files
                  .filter((f) => f.messageId === m.id)
                  .map((f) => (
                    <DownloadButton key={f.id} file={f} label />
                  ))}
              </div>
            </div>
          )
        })}
      </div>
      {t.status !== 'Resolvido' ? (
        <form className={'composer ' + (internal ? 'internal' : '')} onSubmit={send}>
          {!client && (
            <Segments
              value={internal ? 'Nota interna' : 'Resposta pública'}
              options={['Resposta pública', 'Nota interna']}
              onChange={(v) => {
                if (!busy) {
                  setInternal(v === 'Nota interna')
                  setError('')
                }
              }}
            />
          )}
          <textarea
            maxLength={5000}
            value={msg}
            disabled={busy}
            onChange={(e) => setMsg(e.target.value)}
            rows={3}
            aria-label="Mensagem"
            required
            placeholder={internal ? 'Visível somente para a equipe técnica.' : 'Escreva sua resposta...'}
          />
          <ErrorLine error={error} />
          <div className="row between wrap">
            {file ? (
              <span className="with-icon small">
                <FileText size={16} />
                {file.name} · {size(file.size)}
                <IconButton label="Remover arquivo" icon={X} onClick={() => setFile(undefined)} />
              </span>
            ) : (
              <label className="file-trigger">
                <Paperclip size={16} /> Anexar arquivo
                <input
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg"
                  onChange={(e) => setFile(e.target.files?.[0])}
                />
              </label>
            )}
            <Button type="submit" busy={busy} disabled={!msg.trim()} icon={internal ? Lock : Send}>
              {internal ? 'Salvar nota' : 'Enviar resposta'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="pad">
          <Info tone="green" icon={Check}>
            Chamado resolvido. Você pode reabrir o atendimento se o problema voltar.
          </Info>
        </div>
      )}
    </Surface>
  )
}
function TicketDetails({ t }: { t: Ticket }) {
  const p = usePortal(),
    client = p.me.role === 'client'
  const done = t.status === 'Resolvido'
  const copies = p.files.filter((f) => f.ticketId === t.id && f.kind !== 'attachment' && !f.deletedAt)
  const change = async (d: object) => {
    try {
      await p.mutate(
        '/tickets/' + t.id,
        { ...d, updatedAt: t.updatedAt },
        'PATCH',
        'Atendimento atualizado.',
      )
    } catch (e) {
      p.toast(errText(e), true)
    }
  }
  return (
    <>
      <Heading
        back={() => p.go('tickets')}
        title={t.title}
        subtitle={protocol(t.id) + ' · ' + p.company(t.unitId)?.name + ' · ' + p.unit(t.unitId)?.name}
      >
        {done ? (
          <Button icon={RotateCcw} onClick={() => p.show(<StatusForm ticket={t} reopen />)}>
            Reabrir
          </Button>
        ) : (
          !client && (
            <>
              <Button variant="secondary" icon={Pencil} onClick={() => p.show(<EditTicket ticket={t} />)}>
                Editar
              </Button>
              {t.status === 'Aberto' ? (
                <Button
                  icon={UserRoundCheck}
                  onClick={() => void change({ status: 'Em atendimento', assigneeId: p.me.id })}
                >
                  Assumir chamado
                </Button>
              ) : (
                <Button icon={Check} onClick={() => p.show(<StatusForm ticket={t} />)}>
                  Resolver chamado
                </Button>
              )}
            </>
          )
        )}
      </Heading>
      <div className="detail-grid">
        <Conversation t={t} />
        <div className="stack">
          <Surface title="Atendimento">
            <Details
              rows={[
                ['Status', <StatusTag status={t.status} />],
                ['Prioridade', <PriorityTag priority={t.priority} />],
                ['Solicitante', t.requester],
                ...(client
                  ? []
                  : [
                      ['Responsável', p.person(t.assigneeId)?.name || 'Sem responsável'] as [
                        string,
                        string,
                      ],
                    ]),
                ['Abertura', stamp(t.createdAt)],
                ['Atualização', stamp(t.updatedAt)],
              ]}
            />
            {!done && !client && (
              <div className="pad actions">
                {t.status === 'Aberto' ? (
                  <Button
                    variant="secondary"
                    icon={Check}
                    onClick={() => p.show(<StatusForm ticket={t} />)}
                  >
                    Resolver
                  </Button>
                ) : (
                  <Button
                    variant="secondary"
                    icon={MessageSquare}
                    onClick={() =>
                      void change({
                        status:
                          t.status === 'Aguardando cliente' ? 'Em atendimento' : 'Aguardando cliente',
                      })
                    }
                  >
                    {t.status === 'Aguardando cliente' ? 'Retomar atendimento' : 'Aguardar cliente'}
                  </Button>
                )}
              </div>
            )}
          </Surface>
          {(!client || t.assets.length > 0) && (
            <Surface title="Equipamentos">
              {t.assets.length ? (
                t.assets.map((id) => {
                  const a = p.asset(id)
                  return (
                    a && (
                      <button
                        key={id}
                        type="button"
                        className="list-btn"
                        onClick={() => p.go('inventory', id)}
                      >
                        <span>
                          <strong>{a.name}</strong>
                          <small>{[a.ip, a.location].filter(Boolean).join(' · ')}</small>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    )
                  )
                })
              ) : (
                <p className="hint-pad">Nenhum equipamento vinculado.</p>
              )}
              {!client && !!p.tasks.filter((q) => !q.doneAt && t.assets.includes(q.assetId)).length && (
                <div className="pad">
                  <Info tone="orange">Há pendências técnicas nas fichas vinculadas.</Info>
                </div>
              )}
            </Surface>
          )}
          {!client && (
            <Surface title="Cópias da visita">
              <div className="stack pad">
                {copies.map((f) => (
                  <DownloadButton key={f.id} file={f} label />
                ))}
                <Button
                  icon={Archive}
                  variant="secondary"
                  onClick={() => p.go('backups', undefined, 'ticket:' + t.id)}
                >
                  Gerenciar cópias
                </Button>
              </div>
            </Surface>
          )}
        </div>
      </div>
    </>
  )
}

export default function Tickets() {
  const p = usePortal()
  const byPriority = p.route.filter?.startsWith('p:')
  const [q, setQ] = useState(''),
    [priority, setPriority] = useState(byPriority ? p.route.filter!.slice(2) : ''),
    [status, setStatus] = useState(
      p.route.filter === 'active' || byPriority
        ? 'active'
        : p.route.filter === 'closed'
          ? 'Resolvido'
          : '',
    ),
    [company, setCompany] = useState(p.route.filter?.startsWith('co:') ? p.route.filter.slice(3) : ''),
    [mine, setMine] = useState(false)
  const client = p.me.role === 'client'
  if (p.route.id) {
    const t = p.ticket(p.route.id)
    return t ? (
      <TicketDetails t={t} />
    ) : (
      <Empty title="Chamado indisponível" detail="Confira o código ou acesse a fila de atendimento.">
        <Button onClick={() => p.go('tickets')}>Ver chamados</Button>
      </Empty>
    )
  }
  const rows = p.tickets.filter(
    (t) =>
      (!mine || t.assigneeId === p.me.id) &&
      (!status || (status === 'active' ? t.status !== 'Resolvido' : t.status === status)) &&
      (!priority || t.priority === priority) &&
      (!company || p.company(t.unitId)?.id === +company) &&
      match(q, t.title, protocol(t.id), t.requester, t.description, p.company(t.unitId)?.name),
  )
  return (
    <>
      <Heading
        title={client ? 'Meus chamados' : 'Chamados'}
        subtitle={
          client
            ? 'Converse com a equipe e acompanhe suas solicitações.'
            : 'Acompanhe a fila de atendimento e o histórico de suporte.'
        }
      >
        <RegistrationAction>
          <Button icon={Plus} onClick={() => p.show(<TicketForm />)}>
            Novo chamado
          </Button>
        </RegistrationAction>
      </Heading>
      <Surface>
        <div className="toolbar">
          <SearchBox value={q} set={setQ} placeholder="Buscar por assunto ou protocolo" />
          <Select
            label="Status"
            value={status}
            onChange={setStatus}
            options={[['', 'Todos os status'], ['active', 'Em aberto'], ...statuses]}
          />
          <Select
            label="Prioridade"
            value={priority}
            onChange={setPriority}
            options={[['', 'Todas as prioridades'], ...priorities]}
          />
          {!client && (
            <>
              <Select
                label="Cliente"
                value={company}
                onChange={setCompany}
                options={[['', 'Todos os clientes'], ...p.companies.map((c) => [c.id, c.name] as const)]}
              />
              <label className="check-inline">
                <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Meus
              </label>
            </>
          )}
        </div>
        <Paginate
          key={[q, status, priority, company, mine].join()}
          items={rows}
          render={(part) => <TicketsTable tickets={part} />}
        />
        {!rows.length && p.tickets.length > 0 && (
          <div className="center">
            <Button
              icon={ArrowRight}
              variant="ghost"
              onClick={() => {
                setQ('')
                setCompany('')
                setPriority('')
                setStatus('')
                setMine(false)
              }}
            >
              Limpar filtros
            </Button>
          </div>
        )}
      </Surface>
    </>
  )
}
