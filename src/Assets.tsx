import { useState } from 'react'
import {
  Activity,
  Building2,
  Check,
  ChevronRight,
  ExternalLink,
  FileArchive,
  HardDrive,
  KeyRound,
  MapPin,
  Monitor,
  Network,
  Pencil,
  Plus,
  Printer,
  Router,
  Server,
  ShieldCheck,
  Ticket,
  Upload,
  Wifi,
  type LucideIcon,
} from 'lucide-react'
import { kinds, type Asset, type Company, type Kind, type Unit } from '../shared/model.ts'
import { AssetForm, CompanyForm, RegistrationAction } from './Registration.tsx'
import { api, errText, match, personName, stamp, text, usePortal } from './portal.tsx'
import {
  Avatar,
  Badge,
  Button,
  Confirm,
  CopyText,
  Details,
  DownloadButton,
  Empty,
  Field,
  FormModal,
  Heading,
  IconButton,
  Info,
  More,
  Paginate,
  RecordTable,
  SearchBox,
  Select,
  Surface,
} from './ui.tsx'
import { TicketForm, TicketsTable } from './Tickets.tsx'
import { Backups, Tasks, FileTable, UploadForm, TaskForm, TaskList } from './Records.tsx'
export { Backups, Tasks }
const icons: Record<Kind, LucideIcon> = {
  Roteador: Router,
  'Ponto de acesso': Wifi,
  Switch: Network,
  Impressora: Printer,
  Computador: Monitor,
  Servidor: Server,
  Outro: HardDrive,
}

function UnitForm({ companyId, unit }: { companyId: number; unit?: Unit }) {
  const p = usePortal()
  return (
    <FormModal
      title={unit ? 'Editar unidade' : 'Nova unidade'}
      onSave={(fd) =>
        p.mutate(
          unit ? '/units/' + unit.id : '/companies/' + companyId + '/units',
          { name: text(fd, 'name'), address: text(fd, 'address') },
          unit ? 'PUT' : 'POST',
          'Unidade salva.',
        )
      }
    >
      <Field label="Nome da unidade" full>
        <input
          name="name"
          placeholder="Matriz, filial..."
          required
          maxLength={100}
          minLength={2}
          defaultValue={unit?.name}
        />
      </Field>
      <Field label="Endereço" full>
        <input name="address" maxLength={200} defaultValue={unit?.address} />
      </Field>
    </FormModal>
  )
}
function CompanyView({ c }: { c: Company }) {
  const p = usePortal(),
    admin = p.me.role === 'admin'
  const units = p.units.filter((u) => u.companyId === c.id),
    [unit, setUnit] = useState('')
  const matches = (uid: number) => (unit ? +unit === uid : p.company(uid)?.id === c.id)
  const tickets = p.tickets.filter((t) => matches(t.unitId)),
    assets = p.assets.filter((a) => matches(a.unitId))
  return (
    <>
      <Heading
        title={c.name}
        subtitle={
          (units.length === 1 ? '1 unidade' : units.length + ' unidades') +
          ' · ' +
          (assets.length === 1 ? '1 equipamento' : assets.length + ' equipamentos')
        }
        back={() => p.go('companies')}
      >
        {admin && (
          <Button variant="secondary" icon={Pencil} onClick={() => p.show(<CompanyForm company={c} />)}>
            Editar
          </Button>
        )}
        <Button icon={Plus} onClick={() => p.show(<TicketForm unitId={+unit || units[0]?.id} />)}>
          Novo chamado
        </Button>
      </Heading>
      <div className="two-columns">
        <Surface title="Dados do cliente">
          <Details
            rows={[
              ['E-mail', c.email],
              ['Telefone', c.phone],
              ['Identificação', c.doc],
              ['Retenção', c.retention + ' dias'],
            ]}
          />
        </Surface>
        <Surface
          title="Unidades"
          tools={
            admin && (
              <Button variant="ghost" icon={Plus} onClick={() => p.show(<UnitForm companyId={c.id} />)}>
                Adicionar
              </Button>
            )
          }
        >
          {units.map((u) => (
            <div key={u.id} className="list-btn">
              <MapPin size={17} />
              <span>
                <strong>{u.name}</strong>
                <small>{u.address || 'Sem endereço'}</small>
              </span>
              {admin && (
                <IconButton
                  icon={Pencil}
                  label={'Editar ' + u.name}
                  onClick={() => p.show(<UnitForm companyId={c.id} unit={u} />)}
                />
              )}
            </div>
          ))}
        </Surface>
      </div>
      <Surface
        title="Equipamentos"
        tools={
          <div className="actions">
            <Select
              label="Filtrar unidade"
              value={unit}
              onChange={setUnit}
              options={[['', 'Todas as unidades'], ...units.map((u) => [u.id, u.name] as const)]}
            />
            <Button
              icon={Plus}
              variant="secondary"
              onClick={() => p.show(<AssetForm unitId={+unit || units[0]?.id} />)}
            >
              Equipamento
            </Button>
          </div>
        }
      >
        <Paginate key={unit} items={assets} limit={6} render={(part) => <AssetTable rows={part} />} />
      </Surface>
      <Surface
        title="Chamados recentes"
        tools={<More onClick={() => p.go('tickets', undefined, 'co:' + c.id)} />}
      >
        <TicketsTable tickets={tickets.slice(0, 4)} />
      </Surface>
    </>
  )
}
export function Companies() {
  const p = usePortal(),
    [q, set] = useState('')
  if (p.route.id) {
    const c = p.companies.find((c) => c.id === p.route.id)
    return c ? (
      <CompanyView c={c} />
    ) : (
      <Empty title="Cliente indisponível" detail="Confira seu acesso à empresa." />
    )
  }
  const rows = p.companies.filter((c) =>
    match(
      q,
      c.name,
      c.doc,
      c.phone,
      c.email,
      ...p.units.filter((u) => u.companyId === c.id).map((u) => u.address + ' ' + u.name),
    ),
  )
  return (
    <>
      <Heading title="Clientes" subtitle="Empresas, unidades e histórico de atendimento.">
        {p.me.role === 'admin' && (
          <Button icon={Plus} onClick={() => p.show(<CompanyForm />)}>
            Novo cliente
          </Button>
        )}
      </Heading>
      <Surface>
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar nome, contato ou endereço" />
          <span className="hint">{rows.length === 1 ? '1 cliente' : rows.length + ' clientes'}</span>
        </div>
        {rows.length ? (
          <Paginate
            key={q}
            items={rows}
            render={(part) => (
              <RecordTable
                columns={['Empresa', 'Unidades', 'Equipamentos', 'Chamados ativos', 'Retenção', '']}
              >
                {part.map((c) => {
                  const matches = (id: number) => p.company(id)?.id === c.id
                  return (
                    <tr key={c.id} className="clickable" onClick={() => p.go('companies', c.id)}>
                      <td>
                        <button type="button" className="with-icon">
                          <Avatar name={c.name} id={c.id} />
                          <span className="multiline">
                            <strong>{c.name}</strong>
                            <small>{c.email || c.phone}</small>
                          </span>
                        </button>
                      </td>
                      <td>{p.units.filter((u) => u.companyId === c.id).length}</td>
                      <td>{p.assets.filter((a) => matches(a.unitId)).length}</td>
                      <td>
                        {p.tickets.filter((t) => matches(t.unitId) && t.status !== 'Resolvido').length}
                      </td>
                      <td>{c.retention} dias</td>
                      <td>
                        <ChevronRight size={16} />
                      </td>
                    </tr>
                  )
                })}
              </RecordTable>
            )}
          />
        ) : (
          <Empty
            icon={Building2}
            title="Nenhum cliente"
            detail={
              p.companies.length
                ? 'Confira a busca.'
                : 'Cadastre a primeira empresa ou peça acesso ao administrador.'
            }
          />
        )}
      </Surface>
    </>
  )
}
function AssetTable({ rows }: { rows: Asset[] }) {
  const p = usePortal(),
    client = p.me.role === 'client'
  if (!rows.length)
    return (
      <Empty
        icon={Monitor}
        title="Nenhum equipamento"
        detail={
          client
            ? 'O consultor ainda não compartilhou equipamentos com você.'
            : !p.units.length
              ? p.me.role === 'admin'
                ? 'Cadastre um cliente para criar a primeira ficha.'
                : 'Peça ao administrador acesso a uma unidade.'
              : 'Confira os filtros ou cadastre um equipamento.'
        }
      />
    )
  return (
    <RecordTable
      columns={
        client
          ? ['Equipamento', 'Localização', '']
          : ['Equipamento', 'Cliente / unidade', 'Endereço IP', 'Localização', 'Documentação', '']
      }
    >
      {rows.map((a) => {
        const Icon = icons[a.kind],
          count = p.tasks.filter((t) => t.assetId === a.id && !t.doneAt).length
        return (
          <tr key={a.id} className="clickable" onClick={() => p.go('inventory', a.id)}>
            <td>
              <button type="button" className="with-icon">
                <span className="tile mini purple">
                  <Icon size={17} />
                </span>
                <span className="multiline">
                  <strong>{a.name}</strong>
                  <small>{a.model || a.kind}</small>
                </span>
              </button>
            </td>
            {!client && (
              <>
                <td>
                  <div className="multiline">
                    {p.company(a.unitId)?.name}
                    <small>{p.unit(a.unitId)?.name}</small>
                  </div>
                </td>
                <td>
                  <code>{a.ip || '—'}</code>
                </td>
              </>
            )}
            <td>{a.location || '—'}</td>
            {!client && (
              <td>
                {count ? (
                  <Badge tone="orange">{count === 1 ? '1 pendente' : count + ' pendentes'}</Badge>
                ) : (
                  <Badge tone="green">Sem pendências</Badge>
                )}
              </td>
            )}
            <td>
              <ChevronRight size={16} />
            </td>
          </tr>
        )
      })}
    </RecordTable>
  )
}
function VaultDialog({ asset: a, reference }: { asset: Asset; reference: string }) {
  const p = usePortal()
  return (
    <FormModal
      title="Referência do cofre"
      description={a.name}
      submit="Salvar referência"
      onSave={(fd) =>
        p.mutate(
          '/assets/' + a.id + '/vault',
          { reference: text(fd, 'reference') },
          'PUT',
          'Referência salva.',
        )
      }
    >
      <div className="wide">
        <Info icon={ShieldCheck}>
          Guarde senhas em um cofre externo. Informe apenas o caminho do item ou o link permanente sem
          parâmetros de acesso.
        </Info>
      </div>
      <Field label="Item no cofre" full>
        <input
          name="reference"
          maxLength={280}
          required
          placeholder="Empresa / Rede / Roteador"
          autoComplete="off"
          defaultValue={reference}
        />
      </Field>
      {reference && (
        <div className="actions wide">
          <CopyText value={reference} />
          {/^https:\/\//i.test(reference) && (
            <a href={reference} target="_blank" rel="noreferrer" className="btn secondary">
              <ExternalLink size={16} /> Abrir no cofre
            </a>
          )}
          <Button
            variant="ghost"
            onClick={() =>
              p.show(
                <Confirm
                  title="Remover referência?"
                  description="O item no cofre externo será preservado. A ficha ficará pendente."
                  submit="Remover vínculo"
                  danger
                  onSave={() =>
                    p.mutate(
                      '/assets/' + a.id + '/vault',
                      { reference: '' },
                      'PUT',
                      'Referência removida.',
                    )
                  }
                />,
              )
            }
          >
            Remover vínculo
          </Button>
        </div>
      )}
    </FormModal>
  )
}
function AssetDetail({ asset: a }: { asset: Asset }) {
  const p = usePortal(),
    client = p.me.role === 'client',
    router = a.kind === 'Roteador'
  const unit = p.unit(a.unitId)!,
    co = p.company(a.unitId)!
  const tasks = p.tasks.filter((t) => t.assetId === a.id && !t.doneAt),
    files = p.files.filter((f) => f.assetId === a.id && !f.deletedAt)
  const tickets = p.tickets.filter((t) => t.assets.includes(a.id)),
    logs = p.logs.filter((log) => log.assetId === a.id)
  const backup = files.find(
    (f) => f.kind === 'backup' && f.stage !== 'Antes' && f.createdAt >= a.configAt && f.os === a.os,
  )
  const latestChange = logs.find(
    (l) => l.action.startsWith('Atualizou a ficha') || l.action.startsWith('Cadastrou '),
  )
  const vault = async () => {
    try {
      const reference = a.hasVault
        ? (await api<{ reference: string }>('/assets/' + a.id + '/vault/view', {})).reference
        : ''
      p.show(<VaultDialog asset={a} reference={reference} />)
      if (a.hasVault) await p.reload()
    } catch (e) {
      p.toast(errText(e), true)
    }
  }
  return (
    <>
      <Heading back={() => p.go('inventory')} title={a.name} subtitle={co.name + ' · ' + unit.name}>
        {!client && (
          <Button variant="secondary" icon={Pencil} onClick={() => p.show(<AssetForm asset={a} />)}>
            Editar ficha
          </Button>
        )}
        <Button icon={Ticket} onClick={() => p.show(<TicketForm unitId={a.unitId} assetId={a.id} />)}>
          Novo chamado
        </Button>
      </Heading>
      <div className={client ? '' : 'two-columns'}>
        <Surface
          title="Ficha técnica"
          tools={!client && <More onClick={() => p.go('companies', co.id)}>Ver cliente</More>}
        >
          <Details
            rows={
              client
                ? [
                    ['Categoria', a.kind],
                    ['Localização', a.location],
                  ]
                : [
                    ['Categoria', a.kind],
                    ['Endereço IP', <code>{a.ip || '—'}</code>],
                    ['Localização', a.location],
                    ['Modelo', a.model],
                    ['Versão', a.os],
                    ['Série', a.serial],
                    ['Visível ao cliente', a.shared ? 'Nome, categoria e local' : 'Não'],
                  ]
            }
          />
          {a.notes && <p className="note-block">{a.notes}</p>}
        </Surface>
        {!client && (
          <Surface title="Acesso e recuperação">
            <button type="button" className="list-btn" onClick={vault}>
              <span className="tile purple">
                <KeyRound size={18} />
              </span>
              <span>
                <strong>Referência do cofre</strong>
                <small>{a.hasVault ? 'Vinculada · consultar item' : 'Nenhum item vinculado'}</small>
              </span>
              <ChevronRight size={17} />
            </button>
            <div className="list-btn">
              <span className="tile blue">
                <FileArchive size={18} />
              </span>
              <span>
                <strong>Backup binário</strong>
                <small>
                  {backup
                    ? 'Última cópia · ' + stamp(backup.createdAt)
                    : tasks.some((t) => t.reason === 'backup')
                      ? 'Atualização pendente'
                      : 'Sem cópia atual'}
                </small>
              </span>
              {backup ? (
                <DownloadButton file={backup} />
              ) : (
                <IconButton
                  label="Enviar backup"
                  icon={Upload}
                  onClick={() => p.show(<UploadForm assetId={a.id} />)}
                />
              )}
            </div>
            <div className="last-change">
              <h3>Última alteração da ficha</h3>
              <p>{latestChange?.action ?? 'Cadastro atualizado'}</p>
              <small>
                {stamp(latestChange?.createdAt || a.updatedAt)}
                {latestChange?.userId ? ' · ' + personName(p.person(latestChange.userId)) : ''}
              </small>
            </div>
            <div className="actions pad">
              <Button variant="secondary" icon={Activity} onClick={() => p.go('diagnostic', a.id)}>
                Diagnóstico
              </Button>
              {router && (
                <Button variant="secondary" icon={Router} onClick={() => p.go('config', a.id)}>
                  Configurar
                </Button>
              )}
            </div>
          </Surface>
        )}
      </div>
      {!client && (
        <>
          <Surface
            title={'Pendências · ' + tasks.length}
            tools={
              <Button variant="ghost" icon={Plus} onClick={() => p.show(<TaskForm assetId={a.id} />)}>
                Criar pendência
              </Button>
            }
          >
            {tasks.length ? (
              <TaskList rows={tasks} />
            ) : (
              <div className="hint-pad with-icon">
                <Check size={16} /> Nenhuma pendência aberta para este equipamento.
              </div>
            )}
          </Surface>
          <Surface
            title="Backups e exportações"
            tools={
              <div className="actions">
                <Button
                  variant="secondary"
                  icon={Upload}
                  onClick={() => p.show(<UploadForm assetId={a.id} />)}
                >
                  Enviar arquivo
                </Button>
                <More onClick={() => p.go('backups', a.id)} />
              </div>
            }
          >
            {files.length ? (
              <FileTable files={files.slice(0, 4)} />
            ) : (
              <p className="hint-pad">Ainda não há arquivos disponíveis.</p>
            )}
          </Surface>
        </>
      )}
      <Surface title="Chamados vinculados">
        {tickets.length ? (
          <TicketsTable tickets={tickets.slice(0, 5)} />
        ) : (
          <p className="hint-pad">Nenhum chamado relacionado.</p>
        )}
      </Surface>
      {!client && (
        <Surface title="Histórico de alterações">
          <Paginate
            items={logs}
            limit={8}
            render={(part) => (
              <div className="activity-list">
                {part.map((l) => (
                  <div key={l.id}>
                    <i />
                    <div>
                      {l.action}
                      <small>
                        {l.userId ? personName(p.person(l.userId)) : 'Sistema'} · {stamp(l.createdAt)}
                      </small>
                    </div>
                  </div>
                ))}
              </div>
            )}
          />
        </Surface>
      )}
    </>
  )
}
export function Inventory() {
  const p = usePortal(),
    client = p.me.role === 'client'
  const [q, set] = useState(''),
    [kind, setKind] = useState(''),
    [company, setCompany] = useState('')
  if (p.route.id) {
    const a = p.asset(p.route.id)
    return a ? (
      <AssetDetail asset={a} />
    ) : (
      <Empty title="Equipamento indisponível" detail="Confira seu acesso à ficha." />
    )
  }
  const rows = p.assets.filter(
    (a) =>
      (!kind || a.kind === kind) &&
      (!company || p.company(a.unitId)?.id === +company) &&
      match(
        q,
        a.name,
        a.ip,
        a.kind,
        a.model,
        a.serial,
        a.location,
        p.unit(a.unitId)?.name,
        p.company(a.unitId)?.name,
      ),
  )
  return (
    <>
      <Heading
        title={client ? 'Equipamentos' : 'Inventário'}
        subtitle={
          client
            ? 'Equipamentos compartilhados pela consultoria.'
            : 'Fichas técnicas, acessos e histórico de cada equipamento.'
        }
      >
        {!client && (
          <RegistrationAction>
            <Button icon={Plus} onClick={() => p.show(<AssetForm />)}>
              Novo equipamento
            </Button>
          </RegistrationAction>
        )}
      </Heading>
      <Surface>
        <div className="toolbar">
          <SearchBox
            value={q}
            set={set}
            placeholder={client ? 'Buscar por nome ou local' : 'Buscar nome, IP, série ou modelo'}
          />
          <Select
            label="Categoria"
            value={kind}
            onChange={setKind}
            options={[['', 'Todas as categorias'], ...kinds]}
          />
          {!client && (
            <Select
              label="Cliente"
              value={company}
              onChange={setCompany}
              options={[['', 'Todos os clientes'], ...p.companies.map((c) => [c.id, c.name] as const)]}
            />
          )}
          <span className="hint">
            {rows.length === 1 ? '1 equipamento' : rows.length + ' equipamentos'}
          </span>
        </div>
        <Paginate
          key={[q, company, kind].join()}
          items={rows}
          render={(part) => <AssetTable rows={part} />}
        />
      </Surface>
    </>
  )
}
