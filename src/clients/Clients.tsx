import { useEffect, useState } from 'react'
import {
  Building2,
  ChevronRight,
  MapPin,
  Monitor,
  Pencil,
  Plus,
  Ticket,
  Upload,
  UserRound,
} from 'lucide-react'
import type { Company, Unit } from '../../shared/model.ts'
import { formatAddress, type Contact, type DocumentInfo } from '../../shared/clients.ts'
import type { EventView } from '../../shared/views.ts'
import { brDate, match, request, simpleDate, usePortal } from '../portal.tsx'
import {
  Avatar,
  Badge,
  Button,
  Empty,
  FormModal,
  Heading,
  IconButton,
  More,
  Paginate,
  RecordTable,
  SearchBox,
  Select,
  Surface,
} from '../ui.tsx'
import { AssetForm } from '../Registration.tsx'
import { AssetTable } from '../Assets.tsx'
import { TicketsTable, TicketForm } from '../Tickets.tsx'
import {
  DocumentRow,
  FileButton,
  InfoList,
  Status,
  SummaryCards,
  Tabs,
  Timeline,
  Upload as FileInput,
  Wait,
  getFile,
  sendFile,
  useCan,
  useRemote,
  type Tab,
} from '../business/ui.tsx'
import { LinkedContracts } from '../contracts/Links.tsx'
import { LinkedInvoices } from '../financial/Links.tsx'
import { CompanyForm, ContactForm, UnitForm } from './Forms.tsx'
import './clients.css'

function Logo({ company: c }: { company: Company }) {
  const [src, set] = useState('')
  const id = c.details?.logoId
  useEffect(() => {
    if (!id) return
    let active = true,
      url = ''
    request('/companies/' + c.id + '/logo/' + id)
      .then((r) => r.blob())
      .then((b) => {
        if (active) {
          url = URL.createObjectURL(b)
          set(url)
        }
      })
      .catch(() => {
        if (active) set('')
      })
    return () => {
      active = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [c.id, id])
  return src && id ? <img src={src} alt="" className="client-logo" /> : <Avatar name={c.name} id={c.id} />
}
function Registration({ c, short = false }: { c: Company; short?: boolean }) {
  const p = usePortal(),
    d = c.details,
    pf = d?.kind === 'PF'
  return (
    <Surface
      title={
        <span className="with-icon">
          <Logo company={c} />
          {short ? 'Dados do cliente' : 'Dados cadastrais'}
        </span>
      }
      tools={
        short ? (
          <More onClick={() => p.go('companies', c.id, 'data')} />
        ) : (
          <Status value={d?.status || 'Ativo'} />
        )
      }
    >
      <InfoList
        items={[
          !short && [pf ? 'Nome completo' : 'Razão social', c.name],
          !pf && ['Nome fantasia', d?.alias],
          [pf ? 'CPF' : 'CNPJ', c.doc],
          !short && !pf && ['Inscrição estadual', d?.stateRegistration],
          !short && !pf && ['Inscrição municipal', d?.municipalRegistration],
          ['Telefone', c.phone],
          ['E-mail', c.email],
          ['WhatsApp', d?.whatsapp],
          !short && ['Site', d?.website],
          ['Segmento', d?.sector],
          !short && ['Início do relacionamento', d?.since && brDate(d.since)],
          !short && ['Cadastro no Nexo', simpleDate(c.createdAt)],
          !short && ['Retenção de cópias', c.retention + ' dias'],
          !short && d?.notes !== undefined && ['Observações internas', d.notes],
        ]}
      />
    </Surface>
  )
}
function Branches({ id, units, short = false }: { id: number; units: Unit[]; short?: boolean }) {
  const p = usePortal(),
    can = useCan()
  return (
    <Surface
      title="Unidades"
      tools={
        can('clients.units.manage') && (
          <Button variant="secondary" icon={Plus} onClick={() => p.show(<UnitForm companyId={id} />)}>
            Nova unidade
          </Button>
        )
      }
    >
      {!units.length && (
        <Empty
          icon={MapPin}
          title="Nenhuma unidade cadastrada"
          detail="Cadastre a matriz ou uma filial para vincular equipamentos e atendimentos."
        />
      )}
      {units.slice(0, short ? 3 : undefined).map((u) => {
        const d = u.details
        return (
          <div key={u.id} className="client-branch">
            <div className="biz-line">
              <MapPin size={18} />
              <div>
                <strong>{u.name}</strong>
                <small>{u.address || 'Endereço pendente'}</small>
              </div>
              <Badge dot={false} tone={d?.headOffice ? 'purple' : 'gray'}>
                {d?.headOffice ? 'Matriz' : 'Filial'}
              </Badge>
              {can('clients.units.manage') && (
                <IconButton
                  icon={Pencil}
                  label={'Editar ' + u.name}
                  onClick={() => p.show(<UnitForm companyId={id} unit={u} />)}
                />
              )}
            </div>
            {!short && (
              <InfoList
                items={[
                  ['Responsável', d?.contact],
                  ['Endereço de cobrança', d?.billing ? formatAddress(d.billing) : 'Mesmo da unidade'],
                  ['Endereço de atendimento', d?.service ? formatAddress(d.service) : 'Mesmo da unidade'],
                ]}
              />
            )}
          </div>
        )
      })}
      {short && units.length > 3 && (
        <Button variant="ghost" onClick={() => p.go('companies', id, 'units')}>
          Ver todas as unidades
        </Button>
      )}
    </Surface>
  )
}
function Contacts({ id }: { id: number }) {
  const p = usePortal(),
    can = useCan()
  const r = useRemote<Contact[]>('/companies/' + id + '/contacts')
  const [q, set] = useState('')
  const rows = r.data?.filter((c) =>
    match(
      q,
      c.name,
      c.email,
      c.whatsapp,
      c.phone,
      c.department,
      c.position,
      c.unitId ? p.unit(c.unitId)?.name : null,
    ),
  )
  return (
    <Surface
      title="Contatos"
      tools={
        can('clients.contacts.manage') && (
          <Button icon={Plus} onClick={() => p.show(<ContactForm companyId={id} />)}>
            Novo contato
          </Button>
        )
      }
    >
      {r.data && r.data.length > 0 && (
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar nome, função, unidade ou contato" />
        </div>
      )}
      {!rows ? (
        <Wait {...r} />
      ) : !rows.length ? (
        <Empty
          icon={UserRound}
          title={q ? 'Nenhum resultado' : 'Nenhum contato cadastrado'}
          detail={
            q ? 'Verifique a pesquisa.' : 'Registre os responsáveis e as autorizações deste cliente.'
          }
        />
      ) : (
        <Paginate
          items={rows}
          key={q}
          render={(part) =>
            part.map((c) => (
              <div key={c.id} className="client-branch">
                <div className="biz-line">
                  <Avatar name={c.name} id={c.id} round />
                  <div>
                    <strong>{c.name}</strong>
                    <small>
                      {[c.position, c.department, c.unitId ? p.unit(c.unitId)?.name : 'Contato geral']
                        .filter(Boolean)
                        .join(' · ')}
                    </small>
                  </div>
                  {can('clients.contacts.manage') && (
                    <Button
                      variant="secondary"
                      icon={Pencil}
                      onClick={() => p.show(<ContactForm companyId={id} contact={c} />)}
                    >
                      Editar contato
                    </Button>
                  )}
                </div>
                <InfoList
                  items={[
                    ['Telefone', c.phone],
                    ['WhatsApp', c.whatsapp],
                    ['E-mail', c.email],
                    [
                      'Responsabilidades',
                      [
                        c.financial && 'Financeiro',
                        c.technical && 'Técnico',
                        c.approver && 'Aprovação de serviços',
                      ]
                        .filter(Boolean)
                        .join(' · '),
                    ],
                    ['Abertura de chamados', c.canOpen ? 'Autorizada' : 'Bloqueada'],
                    ['Conta vinculada', c.userId ? p.person(c.userId)?.name : 'Sem vínculo'],
                  ]}
                />
              </div>
            ))
          }
        />
      )}
    </Surface>
  )
}
function Files({ id }: { id: number }) {
  const p = usePortal(),
    can = useCan(),
    path = '/companies/' + id + '/documents'
  const r = useRemote<DocumentInfo[]>(path)
  return (
    <Surface
      title="Documentos cadastrais"
      tools={
        can('clients.documents.upload') && (
          <Button
            icon={Upload}
            onClick={() =>
              p.show(
                <FormModal
                  title="Anexar documento cadastral"
                  submit="Anexar documento"
                  onSave={async (fd) => {
                    const file = getFile(fd)
                    if (!file) throw new Error('Selecione um arquivo.')
                    await sendFile(path, file)
                    await p.reload()
                    p.toast('Documento anexado.')
                  }}
                >
                  <FileInput />
                </FormModal>,
              )
            }
          >
            Anexar documento
          </Button>
        )
      }
    >
      {!r.data ? (
        <Wait {...r} />
      ) : r.data.length ? (
        r.data.map((d) => (
          <DocumentRow key={d.id} item={d}>
            <FileButton path={path + '/' + d.id} name={d.name} />
          </DocumentRow>
        ))
      ) : (
        <Empty
          title="Nenhum documento cadastral"
          detail="Os documentos de contratação ficam na ficha de cada contrato."
        />
      )}
    </Surface>
  )
}
function History({ id }: { id: number }) {
  const r = useRemote<EventView[]>('/companies/' + id + '/history')
  return (
    <Surface title="Histórico cadastral">
      {r.data ? <Timeline events={r.data} /> : <Wait {...r} />}
    </Surface>
  )
}
function Customer({ c }: { c: Company }) {
  const p = usePortal(),
    can = useCan()
  const [unit, pick] = useState('')
  const units = p.units.filter((u) => u.companyId === c.id)
  const matches = (uid: number) => (unit ? +unit === uid : p.company(uid)?.id === c.id)
  const assets = p.assets.filter((a) => matches(a.unitId)),
    tickets = p.tickets.filter((t) => matches(t.unitId))
  const items: (Tab | false)[] = [
    ['home', 'Visão geral'],
    ['data', 'Dados cadastrais'],
    ['units', 'Unidades', units.length],
    can('clients.contacts.view') && ['contacts', 'Contatos'],
    can('contracts.list') && ['agreements', 'Contratos'],
    can('financial.receivables.view') && ['ledger', 'Financeiro'],
    can('operations.technical') && ['assets', 'Equipamentos'],
    can('operations.technical') && ['tickets', 'Chamados'],
    can('clients.documents.view') && ['files', 'Documentos'],
    can('clients.history.view') && ['events', 'Histórico'],
  ]
  const tab = items.some((t) => t && t[0] === p.route.filter) ? p.route.filter : 'home'
  const unitId = +unit || units[0]?.id
  const unitFilter = units.length > 1 && (
    <Select
      label="Filtrar unidade"
      value={unit}
      onChange={pick}
      options={[['', 'Todas as unidades'], ...units.map((u) => [u.id, u.name] as const)]}
    />
  )
  return (
    <>
      <Heading
        title={c.name}
        subtitle={[
          c.details?.status,
          c.details?.alias || c.doc,
          c.details?.since && 'Desde ' + brDate(c.details.since),
        ]
          .filter(Boolean)
          .join(' · ')}
        back={() => p.go('companies')}
      >
        {can('infra.access') && (
          <Button
            variant="secondary"
            onClick={() => p.go('monitor', undefined, 'central|' + c.id + '|' + unit)}
          >
            Monitoramento
          </Button>
        )}
        {can('clients.update') && (
          <Button variant="secondary" icon={Pencil} onClick={() => p.show(<CompanyForm company={c} />)}>
            Editar cliente
          </Button>
        )}
        {!!units.length && p.canOpen && (
          <Button icon={Plus} onClick={() => p.show(<TicketForm unitId={unitId} />)}>
            Novo chamado
          </Button>
        )}
      </Heading>
      <Tabs
        items={items}
        active={tab!}
        label="Ficha do cliente"
        onPick={(v) => p.go('companies', c.id, v)}
      />
      {tab === 'home' && (
        <>
          <SummaryCards
            items={[
              ['Unidades', units.length, Building2],
              ['Equipamentos', assets.length, Monitor, unit ? p.unit(+unit)?.name : undefined],
              [
                'Chamados ativos',
                tickets.filter((t) => t.status !== 'Resolvido').length,
                Ticket,
                unit ? p.unit(+unit)?.name : undefined,
                'blue',
              ],
            ]}
          />
          <div className="biz-grid">
            <Registration c={c} short />
            <Branches id={c.id} units={units} short />
          </div>
        </>
      )}
      {tab === 'data' && <Registration c={c} />}
      {tab === 'units' && <Branches id={c.id} units={units} />}
      {tab === 'contacts' && <Contacts id={c.id} />}
      {tab === 'agreements' && <LinkedContracts companyId={c.id} />}
      {tab === 'ledger' && <LinkedInvoices companyId={c.id} />}
      {can('operations.technical') && (tab === 'assets' || tab === 'home') && (
        <Surface
          title="Equipamentos"
          tools={
            <div className="actions biz-actions">
              {unitFilter}
              {!!unitId && !p.access.external && (
                <Button
                  icon={Plus}
                  variant="secondary"
                  onClick={() => p.show(<AssetForm unitId={unitId} />)}
                >
                  Equipamento
                </Button>
              )}
            </div>
          }
        >
          <Paginate
            key={unit}
            items={assets}
            limit={tab === 'home' ? 4 : 12}
            render={(part) => <AssetTable rows={part} />}
          />
        </Surface>
      )}
      {can('operations.technical') && (tab === 'tickets' || tab === 'home') && (
        <Surface
          title={tab === 'home' ? 'Chamados recentes' : 'Chamados'}
          tools={
            tab === 'home' ? <More onClick={() => p.go('companies', c.id, 'tickets')} /> : unitFilter
          }
        >
          <Paginate
            key={unit}
            items={tab === 'home' ? tickets.slice(0, 4) : tickets}
            render={(part) => <TicketsTable tickets={part} />}
          />
        </Surface>
      )}
      {tab === 'files' && <Files id={c.id} />}
      {tab === 'events' && <History id={c.id} />}
    </>
  )
}
export default function Clients() {
  const p = usePortal(),
    can = useCan()
  const [q, set] = useState(''),
    [status, choose] = useState('')
  if (p.route.id) {
    const c = p.companies.find((c) => c.id === p.route.id)
    return c && can('clients.view') ? (
      <Customer key={c.id} c={c} />
    ) : (
      <Empty title="Cliente indisponível" detail="Confira seu acesso ao cadastro." />
    )
  }
  const rows = can('clients.view')
    ? p.companies.filter(
        (c) =>
          (!status || c.details?.status === status) &&
          match(
            q,
            c.name,
            c.details?.alias,
            c.details?.sector,
            c.doc,
            c.email,
            c.phone,
            c.details?.whatsapp,
            ...p.units.filter((u) => u.companyId === c.id).map((u) => u.address + ' ' + u.name),
          ),
      )
    : []
  return (
    <>
      <Heading title="Clientes" subtitle="Cadastros, unidades, contatos e histórico de atendimento.">
        {can('clients.create') && (
          <Button icon={Plus} onClick={() => p.show(<CompanyForm />)}>
            Novo cliente
          </Button>
        )}
      </Heading>
      <Surface>
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar nome, documento, contato ou endereço" />
          <Select
            label="Situação do cliente"
            value={status}
            onChange={choose}
            options={[['', 'Todas as situações'], 'Ativo', 'Suspenso', 'Inativo']}
          />
          <span className="hint">{rows.length === 1 ? '1 cliente' : rows.length + ' clientes'}</span>
        </div>
        {!rows.length ? (
          <Empty
            icon={Building2}
            title={q || status ? 'Nenhum resultado' : 'Nenhum cliente disponível'}
            detail={
              q || status
                ? 'Experimente outro filtro.'
                : 'O cadastro do cliente pode ser feito antes da contratação.'
            }
          />
        ) : (
          <Paginate
            key={q + status}
            items={rows}
            render={(part) => (
              <RecordTable
                columns={[
                  'Cliente',
                  'Contato',
                  'Unidades',
                  'Equipamentos',
                  'Chamados ativos',
                  'Situação',
                  '',
                ]}
              >
                {part.map((c) => {
                  const owns = (id: number) => p.company(id)?.id === c.id
                  return (
                    <tr key={c.id} className="clickable" onClick={() => p.go('companies', c.id)}>
                      <td>
                        <button type="button" className="with-icon">
                          <Logo company={c} />
                          <span className="multiline">
                            <strong>{c.name}</strong>
                            <small>{c.details?.alias || c.doc || c.details?.sector}</small>
                          </span>
                        </button>
                      </td>
                      <td>
                        <span className="multiline">
                          {c.phone || c.details?.whatsapp || '—'}
                          <small>{c.email}</small>
                        </span>
                      </td>
                      <td>{p.units.filter((u) => u.companyId === c.id).length}</td>
                      <td>{p.assets.filter((a) => owns(a.unitId)).length}</td>
                      <td>
                        {p.tickets.filter((t) => owns(t.unitId) && t.status !== 'Resolvido').length}
                      </td>
                      <td>
                        <Status value={c.details?.status || 'Ativo'} />
                      </td>
                      <td className="arrow-cell">
                        <ChevronRight size={16} />
                      </td>
                    </tr>
                  )
                })}
              </RecordTable>
            )}
          />
        )}
      </Surface>
    </>
  )
}
