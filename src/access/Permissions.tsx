import { useState } from 'react'
import { Copy, LockKeyhole, Pencil, Plus, ShieldCheck, Users } from 'lucide-react'
import {
  keys,
  groups,
  permissions,
  externalCeiling,
  type Permission,
  type AccessProfile,
  type Assignment,
} from '../../shared/permissions.ts'
import { roles, type Person } from '../../shared/model.ts'
import type { EventView } from '../../shared/views.ts'
import { Button, Empty, Field, FormModal, Heading, Info, Paginate, SearchBox, Surface } from '../ui.tsx'
import { match, text, usePortal } from '../portal.tsx'
import { Check, Title, Timeline, Wait, Tabs, useRemote, useCan } from '../business/ui.tsx'
import './access.css'

type PolicyData = { profiles: AccessProfile[]; assignments: Assignment[] }
function toggle<T>(list: T[], k: T, v: boolean) {
  return v ? [...new Set([...list, k])] : list.filter((i) => i !== k)
}
type Flag = 'allow' | 'deny' | 'inherit'
type Editor = {
  value: (k: Permission) => Flag
  set: (ks: Permission[], value: Flag) => void
  disabled: (k: Permission) => boolean
  inherited?: Set<Permission>
}
function Rights({ value, set, disabled, inherited }: Editor) {
  const [filter, search] = useState('')
  const rows = keys.filter((k) => match(filter, k, ...permissions[k]))
  return (
    <div className="wide access-tree">
      <SearchBox value={filter} set={search} placeholder="Buscar permissão, grupo ou identificador" />
      {!rows.length && <p className="biz-empty">Não há permissões com esse termo.</p>}
      {groups.map((g) => {
        const group = rows.filter((k) => permissions[k][0] === g)
        if (!group.length) return null
        const canChange = group.filter((k) => !disabled(k))
        const active = group.filter(
          (k) => value(k) === 'allow' || (value(k) === 'inherit' && inherited?.has(k)),
        ).length
        return (
          <details
            className="biz-box"
            key={g + (filter ? 'search' : '')}
            open={filter ? true : undefined}
          >
            <summary>
              {g}{' '}
              <span>
                {active} de {group.length}
              </span>
            </summary>
            {canChange.length > 0 && (
              <div className="biz-actions">
                <Button variant="secondary" onClick={() => set(canChange, 'allow')}>
                  Selecionar grupo
                </Button>
                <Button variant="quiet" onClick={() => set(canChange, 'deny')}>
                  {inherited ? 'Bloquear grupo' : 'Limpar grupo'}
                </Button>
                {inherited && (
                  <Button variant="quiet" onClick={() => set(canChange, 'inherit')}>
                    Herdar do perfil
                  </Button>
                )}
              </div>
            )}
            {group.map((k) => (
              <div className="access-row" key={k}>
                <div>
                  <strong>{permissions[k][1]}</strong>
                  <small>{k}</small>
                </div>
                {inherited ? (
                  <select
                    value={value(k)}
                    aria-label={permissions[k][1] + ' · ' + k}
                    disabled={disabled(k)}
                    onChange={(e) => set([k], e.target.value as Flag)}
                  >
                    <option value="inherit">Herdar ({inherited.has(k) ? 'sim' : 'não'})</option>
                    <option value="allow">Permitir</option>
                    <option value="deny">Bloquear</option>
                  </select>
                ) : (
                  <input
                    type="checkbox"
                    aria-label={permissions[k][1] + ' · ' + k}
                    disabled={disabled(k)}
                    checked={value(k) === 'allow'}
                    onChange={(e) => set([k], e.target.checked ? 'allow' : 'deny')}
                  />
                )}
              </div>
            ))}
          </details>
        )
      })}
    </div>
  )
}
function ProfileForm({
  profile,
  duplicate = false,
  read = false,
}: {
  profile?: AccessProfile
  duplicate?: boolean
  read?: boolean
}) {
  const p = usePortal()
  const [rights, set] = useState(profile?.permissions || [])
  const edit = profile && !duplicate
  const fixed = (k: Permission) =>
    read ||
    !p.access.permissions.includes(k) ||
    (!!edit &&
      ((profile.code === 'client' && !externalCeiling.includes(k)) ||
        (profile.code === 'admin' && k.startsWith('access.')) ||
        (p.access.profiles.includes(profile.name) && !profile.permissions.includes(k))))
  return (
    <FormModal
      wide
      title={
        read ? 'Consultar perfil' : duplicate ? 'Duplicar perfil' : edit ? 'Editar perfil' : 'Novo perfil'
      }
      submit={read ? 'Fechar' : duplicate ? 'Duplicar perfil' : 'Salvar perfil'}
      description={rights.length + ' permissões selecionadas'}
      onSave={async (fd) => {
        if (read) return
        const data = {
          name: text(fd, 'profile'),
          permissions: rights,
          ...(edit ? { revision: profile.revision } : duplicate ? { copyFrom: profile?.id } : {}),
        }
        await p.mutate(
          '/access/profiles' + (edit ? '/' + profile.id : ''),
          data,
          edit ? 'PUT' : 'POST',
          'Perfil salvo.',
        )
      }}
    >
      <Field label="Nome do perfil" full>
        <input
          name="profile"
          defaultValue={profile ? (duplicate ? 'Cópia de ' : '') + profile.name : ''}
          minLength={2}
          maxLength={80}
          required
          readOnly={read}
        />
      </Field>
      {duplicate ? (
        <div className="wide">
          <Info>
            As permissões atuais serão copiadas. Você poderá editar o novo perfil depois de salvar.
          </Info>
        </div>
      ) : (
        <>
          <div className="wide">
            <Info>
              Para liberar uma operação, habilite o acesso ao módulo e as consultas necessárias. As
              alterações afetam todas as contas vinculadas.
            </Info>
          </div>
          <Rights
            disabled={fixed}
            value={(k) => (rights.includes(k) ? 'allow' : 'deny')}
            set={(ks, v) =>
              set(
                v === 'allow' ? [...new Set([...rights, ...ks])] : rights.filter((k) => !ks.includes(k)),
              )
            }
          />
        </>
      )}
    </FormModal>
  )
}
function AssignmentForm({
  profiles,
  person,
  initial,
}: {
  profiles: AccessProfile[]
  person: Person
  initial: Assignment
}) {
  const p = usePortal()
  const [a, change] = useState(initial)
  const allowed = p.companies.filter((c) => person.companies.includes(c.id))
  const units = p.units.filter(
    (u) =>
      person.companies.includes(u.companyId) &&
      (!person.unitId || person.unitId === u.id) &&
      (!a.companies || a.companies.includes(u.companyId)),
  )
  const branches =
    person.role === 'client' && person.unitId && (!a.units || a.units.includes(person.unitId))
      ? p.units.filter(
          (u) =>
            u.id !== person.unitId &&
            allowed.some((v) => v.id === u.companyId) &&
            (!a.companies || a.companies.includes(u.companyId)),
        )
      : []
  const inherited = new Set(
    profiles.filter((r) => a.profiles.includes(r.id)).flatMap((r) => r.permissions),
  )
  const fixed = (k: Permission) =>
    !p.access.permissions.includes(k) ||
    (person.role === 'client' && !externalCeiling.includes(k)) ||
    (person.role !== 'admin' && k.startsWith('access.'))
  function restrict(companies: number[] | null) {
    const units = a.units?.filter((id) => !companies || companies.includes(p.unit(id)!.companyId)) ?? null
    change({ ...a, companies, units })
  }
  return (
    <FormModal
      wide
      title="Atribuir permissões"
      description={person.name + ' · ' + (person.role === 'tech' ? 'Equipe interna' : roles[person.role])}
      submit="Salvar atribuições"
      onSave={async () => {
        const { userId, ...body } = a
        await p.mutate(
          '/access/users/' + userId,
          { ...body, portalUnits: body.portalUnits?.filter((id) => branches.some((u) => u.id === id)) },
          'PUT',
          'Permissões e escopo atualizados.',
        )
      }}
    >
      <Title>Perfis de acesso</Title>
      <div className="wide biz-choices">
        {profiles.map((r) => (
          <Check
            key={r.id}
            label={r.name}
            checked={a.profiles.includes(r.id)}
            disabled={r.permissions.some(fixed)}
            onChange={(v) => change({ ...a, profiles: toggle(a.profiles, r.id, v) })}
          />
        ))}
      </div>
      <Title>Escopo dos registros</Title>
      <p className="wide biz-tagline">
        O escopo só pode reduzir os vínculos definidos em Equipe e acessos. Uma seleção vazia bloqueia
        todos os registros. Restringir uma conta administrativa desativa a gestão de acessos dessa conta.
        Ao revogar o acesso a uma unidade, você assume os chamados e as pendências em aberto dessa pessoa
        na unidade.
      </p>
      <Check
        label="Restringir clientes"
        checked={!!a.companies}
        onChange={(v) => restrict(v ? allowed.map((c) => c.id) : null)}
      />
      <Check
        label="Restringir unidades"
        checked={!!a.units}
        onChange={(v) => change({ ...a, units: v ? units.map((u) => u.id) : null })}
      />
      {a.companies && (
        <div className="wide biz-box">
          <h3>Clientes autorizados</h3>
          <div className="biz-choices">
            {allowed.length
              ? allowed.map((c) => (
                  <Check
                    key={c.id}
                    label={c.name}
                    checked={a.companies!.includes(c.id)}
                    onChange={(v) => restrict(toggle(a.companies!, c.id, v))}
                  />
                ))
              : 'Sem clientes vinculados.'}
          </div>
        </div>
      )}
      {a.units && (
        <div className="wide biz-box">
          <h3>Unidades autorizadas</h3>
          <div className="biz-choices">
            {units.length
              ? units.map((u) => (
                  <Check
                    key={u.id}
                    label={p.company(u.id)?.name + ' · ' + u.name}
                    checked={a.units!.includes(u.id)}
                    onChange={(v) => change({ ...a, units: toggle(a.units!, u.id, v) })}
                  />
                ))
              : 'Sem unidades disponíveis.'}
          </div>
        </div>
      )}
      {branches.length > 0 && (
        <div className="wide biz-box">
          <h3>Outras unidades para contratos e propostas</h3>
          <p className="biz-tagline">
            Libere somente as filiais que esta pessoa representa. A consulta inclui as condições
            comerciais e os documentos compartilhados autorizados. Chamados e inventário continuam na
            unidade do convite.
          </p>
          <div className="biz-choices">
            {branches.map((u) => (
              <Check
                key={u.id}
                label={u.name}
                checked={a.portalUnits?.includes(u.id) ?? false}
                onChange={(v) => change({ ...a, portalUnits: toggle(a.portalUnits || [], u.id, v) })}
              />
            ))}
          </div>
        </div>
      )}
      <Title>Exceções individuais</Title>
      <p className="wide biz-tagline">
        Bloquear uma permissão prevalece sobre todos os perfis. Escolha Herdar para remover a exceção.
      </p>
      <Rights
        inherited={inherited}
        disabled={fixed}
        value={(k) => (a.allow.includes(k) ? 'allow' : a.deny.includes(k) ? 'deny' : 'inherit')}
        set={(ks, v) =>
          change({
            ...a,
            allow: [...a.allow.filter((k) => !ks.includes(k)), ...(v === 'allow' ? ks : [])],
            deny: [...a.deny.filter((k) => !ks.includes(k)), ...(v === 'deny' ? ks : [])],
          })
        }
      />
    </FormModal>
  )
}

function Profiles({ profiles, assignments }: PolicyData) {
  const p = usePortal(),
    can = useCan()
  return (
    <div className="biz-grid">
      {profiles.map((r) => {
        const total = assignments.filter((a) => a.profiles.includes(r.id)).length
        const manage =
          can('access.profiles.manage') && r.permissions.every((k) => p.access.permissions.includes(k))
        const read = !manage || !can('access.assign')
        return (
          <Surface key={r.id} className="access-card">
            <div className="biz-line">
              <span className="tile purple">
                <ShieldCheck size={20} />
              </span>
              <div>
                <strong>{r.name}</strong>
                <small>
                  {total} {total === 1 ? 'conta vinculada' : 'contas vinculadas'} · {r.permissions.length}{' '}
                  permissões
                </small>
              </div>
            </div>
            <div className="access-scopes">
              {groups.map(
                (g) => r.permissions.some((k) => permissions[k][0] === g) && <span key={g}>{g}</span>,
              )}
            </div>
            <div className="biz-actions">
              <Button
                icon={read ? LockKeyhole : Pencil}
                variant="secondary"
                onClick={() => p.show(<ProfileForm profile={r} read={read} />)}
              >
                {read ? 'Consultar' : 'Editar perfil'}
              </Button>
              {manage && (
                <Button
                  icon={Copy}
                  variant="quiet"
                  onClick={() => p.show(<ProfileForm profile={r} duplicate />)}
                >
                  Duplicar
                </Button>
              )}
            </div>
          </Surface>
        )
      })}
    </div>
  )
}
function UsersView({ profiles, assignments }: PolicyData) {
  const p = usePortal(),
    can = useCan()
  const [q, set] = useState('')
  const names = (v: Assignment) =>
    profiles
      .filter((r) => v.profiles.includes(r.id))
      .map((v) => v.name)
      .join(', ')
  const list = assignments.filter(
    (a) => p.person(a.userId) && match(q, p.person(a.userId)?.name, names(a), p.person(a.userId)?.email),
  )
  return (
    <Surface
      title="Perfis por usuário"
      tools={
        can('access.users.manage') && (
          <Button variant="secondary" icon={Users} onClick={() => p.go('team')}>
            Equipe e acessos
          </Button>
        )
      }
    >
      <div className="toolbar">
        <SearchBox value={q} set={set} placeholder="Buscar conta ou perfil" />
      </div>
      {list.length ? (
        <Paginate
          items={list}
          key={q}
          render={(part) =>
            part.map((a) => {
              const person = p.person(a.userId)!
              const editable =
                can('access.assign') &&
                person.id !== p.me.id &&
                [
                  ...a.allow,
                  ...profiles.filter((v) => a.profiles.includes(v.id)).flatMap((v) => v.permissions),
                ].every((k) => p.access.permissions.includes(k))
              return (
                <div className="biz-line" key={person.id}>
                  <div>
                    <strong>
                      {person.name}
                      {!person.active ? ' · Inativo' : ''}
                    </strong>
                    <small>
                      {names(a) || 'Sem perfil'} ·{' '}
                      {a.companies === null ? 'Clientes da conta' : a.companies.length + ' clientes'} ·{' '}
                      {a.units === null ? 'Unidades da conta' : a.units.length + ' unidades'}
                    </small>
                    {a.allow.length + a.deny.length > 0 && (
                      <small>
                        {a.allow.length} permissões adicionais · {a.deny.length} bloqueios
                      </small>
                    )}
                  </div>
                  {editable ? (
                    <Button
                      icon={Pencil}
                      variant="secondary"
                      onClick={() =>
                        p.show(<AssignmentForm profiles={profiles} initial={a} person={person} />)
                      }
                    >
                      Atribuir permissões
                    </Button>
                  ) : (
                    person.id === p.me.id && <span className="hint">Sua conta</span>
                  )}
                </div>
              )
            })
          }
        />
      ) : (
        <Empty />
      )}
    </Surface>
  )
}
export default function Permissions() {
  const p = usePortal(),
    can = useCan()
  const active =
    p.route.filter === 'audit' && can('access.audit')
      ? 'audit'
      : p.route.filter === 'users'
        ? 'users'
        : 'profiles'
  const data = useRemote<PolicyData>(active !== 'audit' ? '/access' : undefined)
  const audit = useRemote<EventView[]>(active === 'audit' ? '/access/audit' : undefined)
  return (
    <>
      <Heading title="Permissões" subtitle="Controle por operação, cliente e unidade.">
        {active === 'profiles' && can('access.profiles.manage') && (
          <Button icon={Plus} onClick={() => p.show(<ProfileForm />)}>
            Novo perfil
          </Button>
        )}
      </Heading>
      <Tabs
        active={active}
        onPick={(v) => p.go('permissions', undefined, v)}
        items={[
          ['profiles', 'Perfis'],
          ['users', 'Usuários e escopo'],
          can('access.audit') && ['audit', 'Auditoria'],
        ]}
      />
      {active === 'audit' ? (
        <Surface title="Alterações de acesso">
          {audit.data ? <Timeline events={audit.data} audit /> : <Wait {...audit} />}
        </Surface>
      ) : data.data ? (
        active === 'profiles' ? (
          <Profiles {...data.data} />
        ) : (
          <UsersView {...data.data} />
        )
      ) : (
        <Wait {...data} />
      )}
    </>
  )
}
