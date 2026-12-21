import { RegistrationAction } from './Registration.tsx'
import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ClipboardCheck,
  FileArchive,
  FileText,
  LockKeyhole,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react'
import { DAY, dateKey, protocol, type CopyFile, type Pending } from '../shared/model.ts'
import {
  brDate,
  errText,
  match,
  personName,
  simpleDate,
  size,
  stamp,
  text,
  usePortal,
} from './portal.tsx'
import {
  AssignedSelect,
  Badge,
  Button,
  Confirm,
  DownloadButton,
  Empty,
  Field,
  FormModal,
  Heading,
  IconButton,
  Info,
  Paginate,
  RecordTable,
  SearchBox,
  Segments,
  Select,
  Surface,
} from './ui.tsx'

function AssetSelect({
  value,
  set,
  lock,
  unitId,
}: {
  value: number
  set: (v: number) => void
  lock?: boolean
  unitId?: number
}) {
  const p = usePortal()
  return (
    <Field label="Equipamento" full>
      <select
        aria-label="Equipamento"
        value={value || ''}
        disabled={lock}
        required
        onChange={(e) => set(+e.target.value)}
      >
        <option value="" disabled>
          Selecione o equipamento
        </option>
        {p.companies.map((c) => {
          const list = p.assets.filter(
            (a) => p.company(a.unitId)?.id === c.id && (!unitId || a.unitId === unitId),
          )
          return (
            list.length > 0 && (
              <optgroup key={c.id} label={c.name}>
                {list.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} · {p.unit(a.unitId)?.name} · {c.name}
                  </option>
                ))}
              </optgroup>
            )
          )
        })}
      </select>
    </Field>
  )
}
function TicketSelect({ unitId, ticketId }: { unitId?: number; ticketId?: number }) {
  const p = usePortal()
  return (
    <Field label="Chamado vinculado" full>
      <select name="ticketId" defaultValue={ticketId ?? ''} key={unitId}>
        <option value="">Sem vínculo</option>
        {p.tickets
          .filter((t) => t.unitId === unitId)
          .map((t) => (
            <option key={t.id} value={t.id}>
              {protocol(t.id)} · {t.title}
            </option>
          ))}
      </select>
    </Field>
  )
}
export function TaskForm({ task, assetId }: { task?: Pending; assetId?: number }) {
  const p = usePortal()
  const [aid, set] = useState(task?.assetId || assetId || 0)
  const unitId = p.asset(aid)?.unitId
  const auto = !!task && task.reason !== 'manual'
  return (
    <FormModal
      title={task ? 'Editar pendência' : 'Nova pendência'}
      disabled={!unitId}
      submit={task ? 'Salvar alterações' : 'Criar pendência'}
      onSave={(fd) => {
        const d = {
          assigneeId: Number(fd.get('assigneeId')),
          due: text(fd, 'due'),
          ...(auto ? {} : { title: text(fd, 'title') }),
        }
        return task
          ? p.mutate('/tasks/' + task.id, d, 'PATCH', 'Pendência atualizada.')
          : p.mutate(
              '/tasks',
              { ...d, assetId: aid, ticketId: Number(fd.get('ticketId')) || null },
              'POST',
              'Pendência criada.',
            )
      }}
    >
      <AssetSelect value={aid} set={set} lock={!!task || !!assetId} />
      <Field label="Tarefa" full>
        <input
          required
          name="title"
          defaultValue={task?.title}
          readOnly={auto}
          placeholder="O que ficou para resolver?"
          minLength={3}
          maxLength={180}
        />
      </Field>
      {!task && <TicketSelect unitId={unitId} />}
      <AssignedSelect value={task?.assigneeId ?? p.me.id} unitId={unitId || 0} required />
      <Field label="Prazo">
        <input
          type="date"
          name="due"
          required
          defaultValue={task?.due ?? dateKey(Date.now() + DAY * 2)}
        />
      </Field>
      {auto && (
        <div className="wide">
          <Info>A pendência será concluída quando a ficha do equipamento for atualizada.</Info>
        </div>
      )}
    </FormModal>
  )
}
export function TaskList({ rows }: { rows: Pending[] }) {
  const p = usePortal()
  const toggle = async (t: Pending) => {
    try {
      await p.mutate(
        '/tasks/' + t.id,
        { done: !t.doneAt },
        'PATCH',
        t.doneAt ? 'Tarefa reaberta.' : 'Tarefa concluída.',
      )
    } catch (e) {
      p.toast(errText(e), true)
    }
  }
  if (!rows.length)
    return (
      <Empty
        icon={ClipboardCheck}
        title="Fila vazia"
        detail={
          p.assets.length
            ? 'Não há pendências para estes filtros.'
            : 'As pendências ficam vinculadas às fichas de equipamentos.'
        }
      />
    )
  return (
    <RecordTable columns={['Tarefa', 'Equipamento', 'Responsável', 'Prazo', '']}>
      {rows.map((t) => {
        const a = p.asset(t.assetId)!,
          late = !t.doneAt && t.due < dateKey()
        const assignee = p.person(t.assigneeId)
        return (
          <tr key={t.id}>
            <td>
              <div className="multiline wrap-text">
                <strong>{t.title}</strong>
                <small>
                  {p.company(a.unitId)?.name}{' '}
                  {t.ticketId && (
                    <button type="button" className="link" onClick={() => p.go('tickets', t.ticketId!)}>
                      {protocol(t.ticketId)}
                    </button>
                  )}
                </small>
              </div>
            </td>
            <td>
              <button type="button" className="link" onClick={() => p.go('inventory', a.id)}>
                {a.name}
              </button>
            </td>
            <td>
              {assignee?.active && assignee.companies.includes(p.company(a.unitId)!.id) ? (
                assignee.name
              ) : (
                <Badge tone="red">Reatribuir</Badge>
              )}
            </td>
            <td>
              <Badge tone={t.doneAt ? 'green' : late ? 'red' : t.due === dateKey() ? 'orange' : 'gray'}>
                {t.doneAt ? 'Concluída' : t.due === dateKey() ? 'Hoje' : brDate(t.due)}
              </Badge>
            </td>
            <td>
              <div className="actions end">
                {!t.doneAt && (
                  <IconButton
                    icon={Pencil}
                    label="Editar pendência"
                    onClick={() => p.show(<TaskForm task={t} />)}
                  />
                )}
                {t.reason === 'manual' ? (
                  <IconButton
                    icon={t.doneAt ? RotateCcw : Check}
                    label={t.doneAt ? 'Reabrir tarefa' : 'Concluir tarefa'}
                    onClick={() => void toggle(t)}
                  />
                ) : (
                  !t.doneAt && (
                    <IconButton
                      icon={ArrowRight}
                      label="Abrir ficha"
                      onClick={() => p.go('inventory', a.id)}
                    />
                  )
                )}
              </div>
            </td>
          </tr>
        )
      })}
    </RecordTable>
  )
}
export function Tasks() {
  const p = usePortal()
  const [q, set] = useState(''),
    [tab, setTab] = useState('Em aberto'),
    [mine, setMine] = useState(false)
  const rows = p.tasks.filter((t) => {
    const a = p.asset(t.assetId)!
    return (
      (!mine || t.assigneeId === p.me.id) &&
      (tab === 'Concluídas' ? t.doneAt : !t.doneAt && (tab !== 'Atrasadas' || t.due < dateKey())) &&
      match(q, t.title, a.name, p.company(a.unitId)?.name, p.person(t.assigneeId)?.name)
    )
  })
  return (
    <>
      <Heading title="Pendências" subtitle="Acompanhe as tarefas que continuam após o atendimento.">
        <RegistrationAction equipment>
          <Button icon={Plus} onClick={() => p.show(<TaskForm />)}>
            Nova pendência
          </Button>
        </RegistrationAction>
      </Heading>
      <Surface>
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar tarefa ou equipamento" />
          <Segments options={['Em aberto', 'Atrasadas', 'Concluídas']} value={tab} onChange={setTab} />
          <label className="check-inline">
            <input type="checkbox" checked={mine} onChange={(e) => setMine(e.target.checked)} /> Minhas
          </label>
        </div>
        <Paginate key={q + tab + mine} items={rows} render={(part) => <TaskList rows={part} />} />
      </Surface>
    </>
  )
}
export function UploadForm({ assetId, ticketId }: { assetId?: number; ticketId?: number }) {
  const p = usePortal()
  const ticket = ticketId ? p.ticket(ticketId) : undefined
  const [aid, set] = useState(
    assetId || ticket?.assets.find((id) => p.asset(id)?.kind === 'Roteador') || 0,
  )
  const [type, change] = useState('Backup binário')
  const a = p.asset(aid),
    backup = type === 'Backup binário'
  return (
    <FormModal
      title="Enviar arquivo"
      submit="Guardar versão"
      disabled={!a?.os}
      onSave={async (fd) => {
        const file = fd.get('file') as File
        const params = new URLSearchParams({
          name: file.name,
          kind: backup ? 'backup' : 'export',
          stage: text(fd, 'stage'),
          reviewed: '1',
        })
        if (fd.get('ticketId')) params.set('ticketId', text(fd, 'ticketId'))
        await p.mutate(
          '/assets/' + aid + '/files?' + params,
          file,
          'POST',
          'Versão guardada com sucesso.',
        )
      }}
    >
      <AssetSelect value={aid} set={set} lock={!!assetId} unitId={ticket?.unitId} />
      <div className="wide">
        <Segments value={type} onChange={change} options={['Backup binário', 'Exportação de texto']} />
      </div>
      <Field label="Momento da cópia">
        <select name="stage">
          <option>Rotina</option>
          <option>Antes</option>
          <option>Depois</option>
        </select>
      </Field>
      <Field label="Versão da ficha">
        <input readOnly value={a?.os || 'Versão não informada'} />
      </Field>
      <TicketSelect unitId={a?.unitId} ticketId={ticketId} />
      {a && !a.os && (
        <div className="wide">
          <Info tone="orange">
            Informe a versão do sistema na ficha do equipamento para guardar uma cópia.
          </Info>
        </div>
      )}
      <Field
        label="Arquivo"
        full
        hint={
          backup
            ? 'Arquivo .backup de até 16 MB.'
            : 'Arquivo .rsc ou .txt em UTF-8 de até 1 MB. Não substitui um backup.'
        }
      >
        <input key={type} type="file" accept={backup ? '.backup' : '.txt,.rsc'} required name="file" />
      </Field>
      <div className="wide">
        <Info icon={LockKeyhole}>
          O portal criptografa o arquivo e o conserva por {a ? p.company(a.unitId)?.retention : '—'} dias.
        </Info>
      </div>
      <label className="check-inline wide" key={type + '-check'}>
        <input type="checkbox" required />
        {backup
          ? 'Confirmo que o backup foi gerado com senha e a senha está guardada fora do portal.'
          : 'Revisei o texto e removi senhas, identificadores desnecessários e scripts.'}
      </label>
    </FormModal>
  )
}
export function FileTable({ files }: { files: CopyFile[] }) {
  const p = usePortal()
  if (!files.length)
    return (
      <Empty
        icon={FileArchive}
        title="Nenhuma versão encontrada"
        detail={
          p.assets.length
            ? 'Envie uma cópia ou altere os filtros.'
            : 'Cadastre um equipamento com a versão do sistema para guardar a primeira cópia.'
        }
      />
    )
  return (
    <RecordTable columns={['Arquivo', 'Equipamento', 'Versão', 'Registro', 'Expiração', '']}>
      {files.map((f) => {
        const a = p.asset(f.assetId!)!,
          Icon = f.kind === 'backup' ? FileArchive : FileText
        return (
          <tr key={f.id}>
            <td>
              <div className="with-icon">
                <span className={'tile mini ' + (f.kind === 'backup' ? 'purple' : 'teal')}>
                  <Icon size={17} />
                </span>
                <div className="multiline">
                  <strong className="filename" title={f.filename}>
                    {f.filename}
                  </strong>
                  <small>
                    {f.stage} · {size(f.size)}{' '}
                    {f.ticketId && (
                      <button type="button" className="link" onClick={() => p.go('tickets', f.ticketId!)}>
                        {protocol(f.ticketId)}
                      </button>
                    )}
                  </small>
                </div>
              </div>
            </td>
            <td>
              <button type="button" className="multiline" onClick={() => p.go('inventory', a.id)}>
                <span className="link">{a.name}</span>
                <small>{p.company(a.unitId)?.name}</small>
              </button>
            </td>
            <td>{f.os}</td>
            <td>
              <div className="multiline">
                {stamp(f.createdAt)}
                <small>{personName(p.person(f.createdBy))}</small>
              </div>
            </td>
            <td>
              {f.deletedAt ? (
                <Badge tone="gray">Removido</Badge>
              ) : f.expiresAt ? (
                simpleDate(f.expiresAt)
              ) : (
                '—'
              )}
            </td>
            <td>
              <div className="actions end">
                {!f.deletedAt && (
                  <>
                    <DownloadButton file={f} />
                    {p.me.role === 'admin' && (
                      <IconButton
                        label={'Excluir ' + f.filename}
                        icon={Trash2}
                        onClick={() =>
                          p.show(
                            <Confirm
                              danger
                              title="Excluir esta versão?"
                              description={
                                f.filename +
                                ' será removido do portal. O registro de auditoria ficará preservado. A exclusão não pode ser desfeita.'
                              }
                              submit="Excluir arquivo"
                              onSave={() => p.mutate('/files/' + f.id, {}, 'DELETE', 'Arquivo excluído.')}
                            />,
                          )
                        }
                      />
                    )}
                  </>
                )}
              </div>
            </td>
          </tr>
        )
      })}
    </RecordTable>
  )
}
export function Backups() {
  const p = usePortal()
  const [q, set] = useState(''),
    [kind, setKind] = useState(''),
    [removed, setRemoved] = useState(false)
  const ticketId = p.route.filter?.startsWith('ticket:') ? +p.route.filter.slice(7) : undefined
  const assetId = p.route.id
  const files = p.files.filter(
    (f) =>
      f.kind !== 'attachment' &&
      (!assetId || f.assetId === assetId) &&
      (!ticketId || f.ticketId === ticketId) &&
      (!kind || f.kind === kind) &&
      (removed || !f.deletedAt) &&
      match(q, f.filename, f.os, p.asset(f.assetId!)?.name, p.company(p.asset(f.assetId!)!.unitId)?.name),
  )
  return (
    <>
      <Heading
        title={
          assetId
            ? 'Cópias do equipamento'
            : ticketId
              ? 'Cópias da visita ' + protocol(ticketId)
              : 'Backups'
        }
        subtitle={
          assetId ? p.asset(assetId)?.name : 'Versões criptografadas e exportações revisadas da equipe.'
        }
        back={
          assetId || ticketId
            ? () => p.go(assetId ? 'inventory' : 'tickets', assetId || ticketId)
            : undefined
        }
      >
        <RegistrationAction equipment>
          <Button
            icon={Upload}
            onClick={() => p.show(<UploadForm assetId={assetId} ticketId={ticketId} />)}
          >
            Enviar arquivo
          </Button>
        </RegistrationAction>
      </Heading>
      <Surface>
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar arquivo, versão ou cliente" />
          <Select
            label="Tipo de arquivo"
            value={kind}
            onChange={setKind}
            options={[
              ['', 'Todos os arquivos'],
              ['backup', 'Backups binários'],
              ['export', 'Exportações de texto'],
            ]}
          />
          <label className="check-inline">
            <input type="checkbox" checked={removed} onChange={(e) => setRemoved(e.target.checked)} />{' '}
            Incluir removidos
          </label>
          {(ticketId || assetId) && (
            <Button variant="ghost" onClick={() => p.go('backups')}>
              Ver todos
            </Button>
          )}
        </div>
        <Paginate key={q + kind + removed} items={files} render={(part) => <FileTable files={part} />} />
      </Surface>
    </>
  )
}
