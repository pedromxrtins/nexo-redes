import { useRemote, useCan, Wait } from './business/ui.tsx'
import type { AccessProfile } from '../shared/permissions.ts'
import { useState } from 'react'
import {
  Building2,
  Check,
  ChevronRight,
  ClipboardList,
  History,
  KeyRound,
  Mail,
  Pencil,
  Plus,
  Satellite,
  ShieldCheck,
  UserPlus,
  UserRoundCog,
} from 'lucide-react'
import { DAY, dateKey, roles, type Kit, type Person, type Rental, type Role } from '../shared/model.ts'
import { brDate, match, personName, stamp, text, usePortal } from './portal.tsx'
import {
  Avatar,
  Badge,
  Button,
  Confirm,
  CopyText,
  Empty,
  Field,
  FormModal,
  Heading,
  IconButton,
  Info,
  Modal,
  Paginate,
  RecordTable,
  SearchBox,
  Segments,
  Select,
  Surface,
  UnitFields,
} from './ui.tsx'

function Invitation({ code }: { code: string }) {
  const p = usePortal()
  return (
    <Modal title="Código de ativação">
      <div className="modal-body stack">
        <Info icon={KeyRound}>
          Válido por 24 horas e para um único uso. Entregue o código por um canal privado. O portal não
          envia e-mails.
        </Info>
        <p>
          Na tela de login, a pessoa deve escolher <b>Tenho um código de ativação</b> e cadastrar a
          própria senha.
        </p>
        <code className="invite-code">{code}</code>
        <div className="actions end">
          <CopyText value={code} />
          <Button icon={Check} onClick={p.close}>
            Concluir
          </Button>
        </div>
      </div>
    </Modal>
  )
}
function PersonForm({ user }: { user?: Person }) {
  const p = usePortal()
  const [role, setRole] = useState<Role>(user?.role || (p.units.length ? 'client' : 'tech'))
  const [unitId, setUnit] = useState(user?.unitId || 0)
  const can = useCan()
  const customize = !user && role === 'tech' && can('access.assign', 'access.view')
  const available = useRemote<{ profiles: AccessProfile[] }>(customize ? '/access' : undefined)
  const eligible = available.data?.profiles.filter(
    (r) =>
      r.code !== 'client' &&
      r.permissions.every((k) => !k.startsWith('access.') && p.access.permissions.includes(k)),
  )
  return (
    <FormModal
      title={user ? 'Permissões de ' + user.name : 'Novo acesso'}
      submit={user ? 'Salvar permissões' : 'Gerar convite'}
      disabled={customize && !eligible?.length}
      onSave={async (fd) => {
        const companies = fd.getAll('company').map(Number)
        const result = user
          ? await p.mutate('/users/' + user.id, { companies }, 'PATCH', 'Permissões atualizadas.')
          : await p.mutate('/users', {
              name: text(fd, 'name'),
              email: text(fd, 'email'),
              role,
              profileId: customize ? Number(fd.get('profileId')) || undefined : undefined,
              companies,
              unitId: role === 'client' ? unitId : null,
            })
        if (result.code) {
          p.show(<Invitation code={result.code} />)
          return false
        }
      }}
    >
      {!user && (
        <>
          <Field label="Nome completo">
            <input name="name" required maxLength={100} minLength={2} />
          </Field>
          <Field label="E-mail">
            <input name="email" required type="email" maxLength={180} />
          </Field>
          <Field label="Perfil" full>
            <select value={role} onChange={(e) => setRole(e.target.value as Role)}>
              {(['client', 'tech', 'admin'] as Role[]).map((k) => (
                <option
                  key={k}
                  value={k}
                  disabled={
                    (k === 'client' && !p.units.length) ||
                    (k === 'admin' && !p.access.permissions.includes('access.assign'))
                  }
                >
                  {k === 'tech' ? 'Equipe interna' : roles[k]}
                </option>
              ))}
            </select>
          </Field>
          {!p.units.length && (
            <div className="wide">
              <Info>Para convidar um cliente, cadastre primeiro a empresa e a unidade em Clientes.</Info>
            </div>
          )}
        </>
      )}
      {role === 'client' && <UnitFields unitId={unitId} setUnit={setUnit} />}
      {customize &&
        (eligible ? (
          <Field label="Perfil de trabalho" full>
            <select
              name="profileId"
              required
              defaultValue={eligible.find((v) => v.code === 'tech')?.id || ''}
            >
              <option value="" disabled>
                Escolha o perfil de acesso
              </option>
              {eligible.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </Field>
        ) : (
          <div className="wide">
            <Wait {...available} />
          </div>
        ))}
      {role === 'tech' && (
        <fieldset className="check-array wide">
          <legend>Empresas autorizadas</legend>
          {p.companies.map((c) => (
            <label key={c.id}>
              <input
                type="checkbox"
                name="company"
                value={c.id}
                defaultChecked={user?.companies.includes(c.id)}
              />
              {c.name}
            </label>
          ))}
          {!p.companies.length && <p>Não há empresas cadastradas.</p>}
        </fieldset>
      )}
      <div className="wide">
        <Info icon={ShieldCheck}>
          {role === 'client'
            ? 'Acesso aos próprios chamados e aos equipamentos compartilhados nesta unidade.'
            : role === 'admin'
              ? 'Acesso completo à consultoria, arquivos e permissões. Autenticador obrigatório.'
              : 'O perfil de trabalho controla os módulos disponíveis nas empresas selecionadas. Autenticador obrigatório. Ao remover uma empresa, você assume os chamados e as pendências em aberto dessa pessoa nela. Gerencie o cofre externo separadamente.'}
        </Info>
      </div>
    </FormModal>
  )
}
export function Team() {
  const p = usePortal(),
    [q, set] = useState(''),
    [role, setRole] = useState('')
  const rows = p.people.filter(
    (u) =>
      (!role || u.role === role) &&
      match(
        q,
        u.name,
        u.email,
        ...(u.profileNames || []),
        ...u.companies.map((id) => p.companies.find((c) => c.id === id)?.name),
      ),
  )
  const update = (u: Person, reset: boolean) => {
    const title = reset ? 'Redefinir acesso?' : u.active ? 'Revogar acesso?' : 'Reativar conta?'
    const description = reset
      ? 'A senha, o autenticador e os convites anteriores de ' +
        u.name +
        ' serão invalidados. Gere e entregue um novo código.'
      : u.active
        ? 'As sessões de ' +
          u.name +
          ' serão encerradas. Você assume os chamados e as pendências sob responsabilidade dessa pessoa. Revogue também o acesso ao cofre externo.'
        : 'A conta de ' + u.name + ' voltará a ter acesso às permissões atribuídas.'
    p.show(
      <Confirm
        {...{ title, description }}
        danger={reset || !!u.active}
        submit={reset ? 'Gerar novo código' : u.active ? 'Revogar' : 'Reativar'}
        onSave={async () => {
          const result = await p.mutate(
            '/users/' + u.id,
            reset ? { reset: true } : { active: !u.active },
            'PATCH',
            'Conta atualizada.',
          )
          if (result.code) {
            p.show(<Invitation code={result.code} />)
            return false
          }
        }}
      />,
    )
  }
  return (
    <>
      <Heading
        title="Equipe e acessos"
        subtitle="Convites, permissões por empresa e revogação de sessões."
      >
        <Button icon={UserPlus} onClick={() => p.show(<PersonForm />)}>
          Novo acesso
        </Button>
      </Heading>
      <Surface>
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar pessoa ou empresa" />
          <Select
            label="Perfil"
            options={
              [['', 'Todos os perfis'], ...Object.entries({ ...roles, tech: 'Equipe interna' })] as [
                string,
                string,
              ][]
            }
            value={role}
            onChange={setRole}
          />
        </div>
        {rows.length ? (
          <Paginate
            key={q + role}
            items={rows}
            render={(part) => (
              <RecordTable columns={['Pessoa', 'Perfil', 'Escopo', 'Situação', '']}>
                {part.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <span className="with-icon">
                        <Avatar name={u.name} id={u.id} round />
                        <span className="multiline">
                          <strong>{u.name}</strong>
                          <small>{u.email || u.username}</small>
                        </span>
                      </span>
                    </td>
                    <td>
                      {u.profileNames?.join(' · ') ||
                        (u.role === 'tech' ? 'Equipe interna' : roles[u.role])}
                    </td>
                    <td>
                      {u.role === 'client' ? (
                        <span className="multiline">
                          {p.company(u.unitId!)?.name}
                          <small>{p.unit(u.unitId!)?.name}</small>
                        </span>
                      ) : u.role === 'tech' ? (
                        u.companies.length === 1 ? (
                          '1 empresa'
                        ) : (
                          u.companies.length + ' empresas'
                        )
                      ) : (
                        'Todas as empresas'
                      )}
                    </td>
                    <td>
                      {!u.active ? (
                        <Badge tone="red">Revogado</Badge>
                      ) : u.enrolled ? (
                        <Badge tone="green">Ativo</Badge>
                      ) : (
                        <Badge tone="orange">A ativar</Badge>
                      )}
                    </td>
                    <td>
                      {u.id !== p.me.id &&
                        (u.role !== 'admin' || p.access.permissions.includes('access.assign')) && (
                          <div className="actions end">
                            {u.role === 'tech' && (
                              <IconButton
                                icon={UserRoundCog}
                                label={'Permissões de ' + u.name}
                                onClick={() => p.show(<PersonForm user={u} />)}
                              />
                            )}
                            {!!u.active && (
                              <IconButton
                                icon={u.enrolled ? KeyRound : Mail}
                                label={'Redefinir acesso de ' + u.name}
                                onClick={() => update(u, true)}
                              />
                            )}
                            <Button variant="secondary" onClick={() => update(u, false)}>
                              {u.active ? 'Revogar' : 'Reativar'}
                            </Button>
                          </div>
                        )}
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
    </>
  )
}

export function Audit() {
  const p = usePortal(),
    [q, set] = useState(''),
    [company, setCompany] = useState('')
  const rows = p.logs.filter(
    (l) =>
      (!company || l.companyId === +company) &&
      match(
        q,
        l.action,
        p.person(l.userId)?.name,
        p.asset(l.assetId || 0)?.name,
        p.companies.find((c) => c.id === l.companyId)?.name,
        stamp(l.createdAt),
      ),
  )
  return (
    <>
      <Heading title="Auditoria" subtitle="Até 1.500 registros recentes das empresas autorizadas." />
      <Surface>
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar ação, pessoa ou data" />
          <Select
            icon={Building2}
            label="Cliente"
            options={[['', 'Todos os clientes'], ...p.companies.map((c) => [c.id, c.name] as const)]}
            value={company}
            onChange={setCompany}
          />
        </div>
        {rows.length ? (
          <Paginate
            items={rows}
            key={q + company}
            limit={16}
            render={(part) => (
              <RecordTable columns={['Data e hora', 'Pessoa', 'Ação', 'Cliente', 'Registro']}>
                {part.map((l) => (
                  <tr key={l.id}>
                    <td>{stamp(l.createdAt)}</td>
                    <td>{l.userId ? personName(p.person(l.userId)) : 'Sistema'}</td>
                    <td>
                      <div className="wrap-text">{l.action}</div>
                    </td>
                    <td>{p.companies.find((c) => c.id === l.companyId)?.name ?? '—'}</td>
                    <td>
                      {l.assetId ? (
                        <button className="link" onClick={() => p.go('inventory', l.assetId!)}>
                          Ficha #{l.assetId}
                        </button>
                      ) : l.ticketId ? (
                        <button className="link" onClick={() => p.go('tickets', l.ticketId!)}>
                          Chamado #{l.ticketId}
                        </button>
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
          <Empty icon={History} />
        )}
      </Surface>
    </>
  )
}
function KitForm({ kit }: { kit?: Kit }) {
  const p = usePortal()
  return (
    <FormModal
      title={kit ? 'Editar kit' : 'Novo kit'}
      onSave={(fd) =>
        p.mutate(
          kit ? '/kits/' + kit.id : '/kits',
          {
            name: text(fd, 'name'),
            serial: text(fd, 'serial'),
            notes: text(fd, 'notes'),
            active: fd.has('active'),
          },
          kit ? 'PATCH' : 'POST',
          'Kit salvo.',
        )
      }
    >
      <Field label="Nome">
        <input
          name="name"
          defaultValue={kit?.name}
          minLength={2}
          maxLength={100}
          required
          placeholder="Starlink Mini 01"
        />
      </Field>
      <Field label="Número de série">
        <input name="serial" defaultValue={kit?.serial} minLength={2} maxLength={100} required />
      </Field>
      <Field label="Itens e observações" full>
        <textarea name="notes" rows={3} maxLength={1000} defaultValue={kit?.notes} />
      </Field>
      {kit && (
        <label className="check-inline wide">
          <input type="checkbox" name="active" defaultChecked={!!kit.active} /> Kit ativo
        </label>
      )}
    </FormModal>
  )
}
function BookingForm({ kitId }: { kitId?: number }) {
  const p = usePortal()
  return (
    <FormModal
      title="Nova reserva"
      submit="Reservar kit"
      onSave={(fd) =>
        p.mutate(
          '/rentals',
          {
            kitId: Number(fd.get('kitId')),
            customer: text(fd, 'customer'),
            phone: text(fd, 'phone'),
            start: text(fd, 'start'),
            end: text(fd, 'end'),
            cents: Math.round(Number(fd.get('amount')) * 100),
          },
          'POST',
          'Reserva registrada.',
        )
      }
    >
      <Field label="Kit" full>
        <select required name="kitId" defaultValue={kitId ?? ''}>
          <option disabled value="">
            Selecione
          </option>
          {p.kits
            .filter((k) => k.active)
            .map((k) => (
              <option key={k.id} value={k.id}>
                {k.name} · {k.serial}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Locatário">
        <input name="customer" minLength={2} maxLength={90} required />
      </Field>
      <Field label="Contato">
        <input type="tel" maxLength={35} name="phone" />
      </Field>
      <Field label="Retirada">
        <input type="date" required name="start" defaultValue={dateKey()} />
      </Field>
      <Field label="Devolução">
        <input type="date" required name="end" defaultValue={dateKey(Date.now() + 2 * DAY)} />
      </Field>
      <Field
        label="Valor total (R$)"
        full
        hint="O dia da devolução também fica reservado. Não há cobrança automática."
      >
        <input
          type="number"
          required
          step=".01"
          min={0}
          max={999999.99}
          name="amount"
          placeholder="0,00"
        />
      </Field>
    </FormModal>
  )
}
const money = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
function BookingView({ id }: { id: number }) {
  const p = usePortal(),
    r = p.rentals.find((r) => r.id === id)!
  const kit = p.kits.find((k) => k.id === r.kitId)!
  const steps: Rental['status'][] =
    r.status === 'Reservado' ? ['Retirado', 'Cancelado'] : r.status === 'Retirado' ? ['Devolvido'] : []
  const [step, set] = useState<string>('')
  return (
    <FormModal
      title={'Reserva #' + id}
      description={kit.name + ' · ' + r.customer}
      submit="Salvar registro"
      onSave={(fd) =>
        p.mutate(
          '/rentals/' + id,
          { paid: fd.has('paid'), status: step || undefined, notes: text(fd, 'notes') },
          'PATCH',
          'Reserva atualizada.',
        )
      }
    >
      <div className="wide stack tight">
        <strong>
          {brDate(r.start)} a {brDate(r.end)} · {money(r.cents)}
        </strong>
        <p>{r.phone}</p>
        {kit.notes && <p>Itens · {kit.notes}</p>}
        {r.checkout && <p>Retirada · {r.checkout}</p>}
        {r.inspection && (
          <p>
            {r.status === 'Cancelado' ? 'Cancelamento' : 'Devolução'} · {r.inspection}
          </p>
        )}
      </div>
      {steps.length > 0 && (
        <Field label="Movimentação" full>
          <select value={step} onChange={(e) => set(e.target.value)}>
            <option value="">Manter situação atual</option>
            {steps.map((s) => (
              <option key={s} value={s}>
                {s === 'Retirado'
                  ? 'Registrar retirada'
                  : s === 'Devolvido'
                    ? 'Registrar devolução'
                    : 'Cancelar reserva'}
              </option>
            ))}
          </select>
        </Field>
      )}
      {!!step && (
        <Field label={step === 'Cancelado' ? 'Motivo do cancelamento' : 'Vistoria dos equipamentos'} full>
          <textarea rows={3} maxLength={1000} name="notes" required />
        </Field>
      )}
      <label className="check-inline wide">
        <input type="checkbox" name="paid" defaultChecked={!!r.paid} /> Pagamento recebido fora do portal
      </label>
    </FormModal>
  )
}
export function Rentals() {
  const p = usePortal(),
    [q, set] = useState(''),
    [tab, setTab] = useState('Reservas')
  const leases = p.rentals.filter((r) =>
    match(q, r.customer, r.phone, r.status, p.kits.find((k) => k.id === r.kitId)?.name),
  )
  return (
    <>
      <Heading title="Locações" subtitle="Agenda de kits Starlink, retiradas e devoluções.">
        <Button variant="secondary" icon={Satellite} onClick={() => p.show(<KitForm />)}>
          Novo kit
        </Button>
        <Button
          icon={Plus}
          disabled={!p.kits.some((k) => k.active)}
          onClick={() => p.show(<BookingForm />)}
        >
          Nova reserva
        </Button>
      </Heading>
      <Info tone="orange" icon={ClipboardList}>
        Antes de oferecer o serviço, confirme as condições do plano com a Starlink. O portal apenas
        registra a operação e não processa cobranças.
      </Info>
      <Surface>
        <div className="toolbar">
          <Segments options={['Reservas', 'Kits']} value={tab} onChange={setTab} />
          {tab === 'Reservas' && (
            <SearchBox value={q} set={set} placeholder="Buscar locatário, status ou kit" />
          )}
        </div>
        {tab === 'Reservas' ? (
          leases.length ? (
            <Paginate
              items={leases}
              key={q}
              render={(part) => (
                <RecordTable columns={['Locatário', 'Kit', 'Período', 'Valor', 'Status', '']}>
                  {part.map((r) => (
                    <tr
                      className="clickable"
                      key={r.id}
                      onClick={() => p.show(<BookingView id={r.id} />)}
                    >
                      <td>
                        <button type="button" className="multiline">
                          <strong>{r.customer}</strong>
                          <small>{r.phone}</small>
                        </button>
                      </td>
                      <td>{p.kits.find((k) => k.id === r.kitId)?.name}</td>
                      <td>
                        {brDate(r.start)} – {brDate(r.end)}
                      </td>
                      <td>
                        <div className="multiline">
                          {money(r.cents)}
                          <small>{r.paid ? 'Pago' : 'Não pago'}</small>
                        </div>
                      </td>
                      <td>
                        <Badge
                          tone={
                            r.status === 'Reservado'
                              ? 'blue'
                              : r.status === 'Retirado'
                                ? 'orange'
                                : r.status === 'Devolvido'
                                  ? 'green'
                                  : 'gray'
                          }
                        >
                          {r.status}
                        </Badge>
                      </td>
                      <td>
                        <ChevronRight size={16} />
                      </td>
                    </tr>
                  ))}
                </RecordTable>
              )}
            />
          ) : (
            <Empty title="Nenhuma reserva" detail="Cadastre um kit para iniciar ou confira a pesquisa." />
          )
        ) : p.kits.length ? (
          p.kits.map((k) => (
            <div key={k.id} className="list-btn">
              <Satellite size={18} />
              <span>
                <strong>{k.name}</strong>
                <small>
                  {k.serial} · {k.active ? 'Ativo' : 'Inativo'} · {k.notes}
                </small>
              </span>
              <IconButton
                icon={Pencil}
                label={'Editar ' + k.name}
                onClick={() => p.show(<KitForm kit={k} />)}
              />
              {!!k.active && (
                <Button variant="secondary" onClick={() => p.show(<BookingForm kitId={k.id} />)}>
                  Reservar
                </Button>
              )}
            </div>
          ))
        ) : (
          <Empty title="Nenhum kit cadastrado" detail="Cadastre um kit para usar a agenda." />
        )}
      </Surface>
    </>
  )
}
