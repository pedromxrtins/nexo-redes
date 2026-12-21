import { useState } from 'react'
import { MapPin, Search } from 'lucide-react'
import { dateKey, type Company, type Unit } from '../../shared/model.ts'
import { blankLocation, type Location, type UnitData, type Contact } from '../../shared/clients.ts'
import { api, text, errText, usePortal } from '../portal.tsx'
import { Button, Field, FormModal, Info, ErrorLine } from '../ui.tsx'
import { Title, Check, Upload, useCan, sendFile, getFile } from '../business/ui.tsx'
function Address({ prefix, initial }: { prefix: string; initial?: Location | null }) {
  const [a, set] = useState(initial || blankLocation())
  const [busy, loading] = useState(false),
    [error, show] = useState('')
  const can = useCan()
  async function search(cep: string) {
    const digits = cep.replace(/\D/g, '')
    if (digits.length !== 8 || !can('clients.cep')) return
    loading(true)
    show('')
    try {
      const found = await api<Pick<Location, 'street' | 'district' | 'city' | 'state'>>('/cep/' + digits)
      set((old) => (old.cep.replace(/\D/g, '') === digits ? { ...old, ...found } : old))
    } catch (e) {
      show(errText(e))
    } finally {
      loading(false)
    }
  }
  const field = (key: keyof Location, label: string, len: number, wide = false) => (
    <Field label={label} full={wide}>
      <input
        name={prefix + key}
        value={a[key]}
        maxLength={len}
        onChange={(e) =>
          set({ ...a, [key]: key === 'state' ? e.target.value.toUpperCase() : e.target.value })
        }
      />
    </Field>
  )
  return (
    <>
      <Field label="CEP">
        <input
          name={prefix + 'cep'}
          value={a.cep}
          inputMode="numeric"
          maxLength={9}
          pattern="[0-9]{5}-?[0-9]{3}"
          placeholder="00000-000"
          onChange={(e) => {
            const cep = e.target.value.replace(/[^0-9-]/g, '')
            set({ ...a, cep })
            show('')
            if (cep.replace(/\D/g, '').length === 8) void search(cep)
          }}
        />
      </Field>
      {can('clients.cep') && (
        <Button
          variant="secondary"
          className="cep-btn"
          icon={Search}
          busy={busy}
          disabled={a.cep.replace(/\D/g, '').length !== 8}
          onClick={() => void search(a.cep)}
        >
          Consultar CEP
        </Button>
      )}
      {error && (
        <div className="wide">
          <ErrorLine error={error} />
        </div>
      )}
      {field('street', 'Logradouro', 150)}
      {field('number', 'Número', 20)}
      {field('district', 'Bairro', 100)}
      {field('complement', 'Complemento', 120)}
      {field('city', 'Cidade', 100)}
      {field('state', 'UF', 2)}
    </>
  )
}
function getAddress(fd: FormData, prefix: string) {
  const a = blankLocation()
  for (const key of Object.keys(a) as (keyof Location)[]) a[key] = text(fd, prefix + key)
  return a
}
function branchData(fd: FormData, old?: UnitData) {
  return {
    name: text(fd, 'unit'),
    contact: text(fd, 'contact'),
    headOffice: fd.has('main'),
    location: getAddress(fd, 'local.'),
    billing: fd.has('billing') ? getAddress(fd, 'billing.') : null,
    service: fd.has('service') ? getAddress(fd, 'service.') : null,
    revision: old?.revision,
  }
}
function UnitFields({ unit, first = false }: { unit?: Unit; first?: boolean }) {
  const d = unit?.details
  const [billing, bill] = useState(!!d?.billing),
    [service, visit] = useState(!!d?.service)
  return (
    <>
      <Field label={first ? 'Primeira unidade' : 'Nome da unidade'}>
        <input
          name="unit"
          required
          minLength={2}
          maxLength={100}
          defaultValue={unit?.name || (first ? 'Matriz' : '')}
        />
      </Field>
      <Field label="Responsável pela unidade">
        <input name="contact" defaultValue={d?.contact} maxLength={120} />
      </Field>
      <div className="wide">
        <Check
          name="main"
          label={first ? 'Unidade matriz' : 'Definir como matriz'}
          initial={d?.headOffice ?? first}
          disabled={first}
        />
      </div>
      <details className="wide biz-box" open={!first || undefined}>
        <summary>Endereço da unidade</summary>
        <div className="fields">
          <Address prefix="local." initial={d?.location} />
        </div>
      </details>
      <div className="wide biz-choices">
        <Check name="billing" label="Cobrança em outro endereço" checked={billing} onChange={bill} />
        <Check name="service" label="Atendimento em outro endereço" checked={service} onChange={visit} />
      </div>
      {billing && (
        <>
          <Title>Endereço de cobrança</Title>
          <Address prefix="billing." initial={d?.billing} />
        </>
      )}
      {service && (
        <>
          <Title>Endereço de atendimento</Title>
          <Address prefix="service." initial={d?.service} />
        </>
      )}
    </>
  )
}
export function UnitForm({ companyId, unit }: { companyId: number; unit?: Unit }) {
  const p = usePortal()
  const first = !p.units.some((u) => u.companyId === companyId)
  return (
    <FormModal
      title={unit ? 'Editar unidade' : 'Nova unidade'}
      wide
      submit="Salvar unidade"
      onSave={async (fd) => {
        const values = branchData(fd, unit?.details)
        await p.mutate(
          unit ? '/units/' + unit.id : '/companies/' + companyId + '/units',
          { ...values, headOffice: first || values.headOffice },
          unit ? 'PUT' : 'POST',
          'Unidade salva.',
        )
      }}
    >
      <UnitFields unit={unit} first={first} />
    </FormModal>
  )
}
export function CompanyForm({ company: c }: { company?: Company }) {
  const p = usePortal(),
    can = useCan(),
    d = c?.details
  const [kind, choose] = useState(d?.kind || 'PJ'),
    [unit, add] = useState(can('clients.units.manage'))
  const pj = kind === 'PJ'
  return (
    <FormModal
      title={c ? 'Editar cliente' : 'Novo cliente'}
      description="Identificação, contato e relacionamento"
      wide
      submit={c ? 'Salvar alterações' : 'Cadastrar cliente'}
      onSave={async (fd) => {
        const file = getFile(fd, 'logo', 1024 * 1024)
        if (file && !/\.(png|jpe?g)$/i.test(file.name)) throw new Error('Use um logo PNG ou JPEG.')
        const payload = {
          kind,
          name: text(fd, 'name'),
          alias: text(fd, 'alias'),
          doc: text(fd, 'doc'),
          stateRegistration: text(fd, 'stateRegistration'),
          municipalRegistration: text(fd, 'municipalRegistration'),
          phone: text(fd, 'phone'),
          whatsapp: text(fd, 'whatsapp'),
          email: text(fd, 'email'),
          website: text(fd, 'website'),
          sector: text(fd, 'sector'),
          since: text(fd, 'since'),
          status: text(fd, 'status'),
          retention: Number(fd.get('retention')),
          revision: d?.revision,
          ...(can('clients.notes.view') ? { notes: text(fd, 'notes') } : {}),
          ...(!c && unit ? { unit: { ...branchData(fd), headOffice: true } } : {}),
        }
        const { id } = await p.mutate(
          c ? '/companies/' + c.id : '/companies',
          payload,
          c ? 'PUT' : 'POST',
          c ? 'Cliente atualizado.' : 'Cliente cadastrado.',
        )
        if (file)
          try {
            await sendFile('/companies/' + id + '/logo', file)
            await p.reload()
          } catch (e) {
            p.toast('O cliente foi salvo. Confira o logo. ' + errText(e), true)
          }
        p.go('companies', id)
      }}
    >
      <Field label="Pessoa">
        <select name="kind" value={kind} onChange={(e) => choose(e.target.value as 'PF' | 'PJ')}>
          <option value="PJ">Pessoa jurídica</option>
          <option value="PF">Pessoa física</option>
        </select>
      </Field>
      <Field label="Situação">
        <select name="status" defaultValue={d?.status || 'Ativo'}>
          {['Ativo', 'Inativo', 'Suspenso'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label={pj ? 'Empresa · Razão social' : 'Nome completo'} full={!pj}>
        <input required name="name" minLength={2} maxLength={100} defaultValue={c?.name} />
      </Field>
      {pj && (
        <Field label="Nome fantasia">
          <input name="alias" maxLength={120} defaultValue={d?.alias} />
        </Field>
      )}
      <Field label={pj ? 'CNPJ' : 'CPF'}>
        <input name="doc" maxLength={35} defaultValue={c?.doc} />
      </Field>
      <Field label="Segmento de atuação">
        <input name="sector" maxLength={110} defaultValue={d?.sector} />
      </Field>
      {pj && (
        <>
          <Field label="Inscrição estadual">
            <input name="stateRegistration" maxLength={35} defaultValue={d?.stateRegistration} />
          </Field>
          <Field label="Inscrição municipal">
            <input name="municipalRegistration" maxLength={35} defaultValue={d?.municipalRegistration} />
          </Field>
        </>
      )}
      <Title>Relacionamento</Title>
      <Field label="E-mail de contato">
        <input type="email" name="email" defaultValue={c?.email} maxLength={180} />
      </Field>
      <Field label="Site">
        <input
          name="website"
          type="url"
          defaultValue={d?.website}
          placeholder="https://"
          maxLength={240}
        />
      </Field>
      <Field label="Telefone">
        <input name="phone" defaultValue={c?.phone} type="tel" maxLength={35} />
      </Field>
      <Field label="WhatsApp">
        <input name="whatsapp" defaultValue={d?.whatsapp} type="tel" maxLength={35} />
      </Field>
      <Field label="Início do relacionamento">
        <input type="date" name="since" defaultValue={d?.since || (c ? '' : dateKey())} />
      </Field>
      <Field label="Retenção de cópias (dias)">
        <input
          name="retention"
          type="number"
          required
          min={7}
          max={3650}
          defaultValue={c?.retention ?? 180}
        />
      </Field>
      {can('clients.update') && (
        <Upload
          label="Logo do cliente"
          name="logo"
          accept=".png,.jpg,.jpeg"
          hint="JPG ou PNG de até 1 MB."
          required={false}
        />
      )}
      {can('clients.notes.view') && (
        <Field label="Observações internas" full>
          <textarea name="notes" defaultValue={d?.notes} maxLength={4000} rows={2} />
        </Field>
      )}
      {!c && can('clients.units.manage') && (
        <>
          <Title>Unidade inicial</Title>
          <div className="wide">
            <Check label="Cadastrar a matriz agora" checked={unit} onChange={add} />
          </div>
          {unit ? (
            <UnitFields first />
          ) : (
            <div className="wide">
              <Info icon={MapPin}>Você pode adicionar as unidades na ficha do cliente.</Info>
            </div>
          )}
        </>
      )}
    </FormModal>
  )
}
export function ContactForm({ companyId, contact: c }: { companyId: number; contact?: Contact }) {
  const p = usePortal()
  const units = p.units.filter((u) => u.companyId === companyId)
  const [unit, set] = useState(c?.unitId || units[0]?.id || 0)
  const accounts = p.people.filter((v) => v.unitId && v.unitId === unit && v.active)
  return (
    <FormModal
      title={c ? 'Editar contato' : 'Novo contato'}
      wide
      submit="Salvar contato"
      onSave={async (fd) => {
        const input = {
          unitId: unit || null,
          userId: Number(text(fd, 'person')) || null,
          name: text(fd, 'personName'),
          position: text(fd, 'position'),
          department: text(fd, 'department'),
          phone: text(fd, 'phone'),
          whatsapp: text(fd, 'whatsapp'),
          email: text(fd, 'email'),
          financial: fd.has('financial'),
          technical: fd.has('technical'),
          approver: fd.has('approver'),
          canOpen: fd.has('canOpen'),
          revision: c?.revision,
        }
        await p.mutate(
          '/companies/' + companyId + '/contacts' + (c ? '/' + c.id : ''),
          input,
          c ? 'PUT' : 'POST',
          'Contato salvo.',
        )
      }}
    >
      <Field label="Nome do contato">
        <input name="personName" required minLength={2} maxLength={120} defaultValue={c?.name} />
      </Field>
      <Field label="Unidade">
        <select value={unit} onChange={(e) => set(+e.target.value)}>
          <option value={0}>Contato geral</option>
          {units.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Cargo">
        <input name="position" defaultValue={c?.position} maxLength={100} />
      </Field>
      <Field label="Departamento">
        <input name="department" defaultValue={c?.department} maxLength={100} />
      </Field>
      <Field label="Telefone">
        <input name="phone" defaultValue={c?.phone} maxLength={35} />
      </Field>
      <Field label="WhatsApp">
        <input name="whatsapp" defaultValue={c?.whatsapp} maxLength={35} />
      </Field>
      <Field label="E-mail">
        <input type="email" name="email" defaultValue={c?.email} />
      </Field>
      <Field label="Conta no portal">
        <select key={unit} name="person" defaultValue={c?.userId || ''}>
          <option value="">Sem vínculo</option>
          {accounts.map((u) => (
            <option key={u.id} value={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </Field>
      <Title>Responsabilidades e autorização</Title>
      <div className="wide biz-choices">
        <Check label="Responsável financeiro" name="financial" initial={!!c?.financial} />
        <Check label="Responsável técnico" name="technical" initial={!!c?.technical} />
        <Check label="Aprova serviços" name="approver" initial={!!c?.approver} />
        <Check label="Pode abrir chamados" name="canOpen" initial={c?.canOpen ?? true} />
      </div>
      <p className="wide biz-tagline">
        A autorização de chamados é aplicada à conta vinculada neste formulário.
      </p>
    </FormModal>
  )
}
