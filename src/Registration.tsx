import { useState, type ReactNode } from 'react'
import { Building2, Plus } from 'lucide-react'
import { kinds, type Asset, type Kind, type Company } from '../shared/model.ts'
import { models } from '../shared/configurator.ts'
import { text, usePortal } from './portal.tsx'
import { Button, Field, FormModal, Info, UnitFields } from './ui.tsx'

export function RegistrationAction({
  equipment = false,
  children,
}: {
  equipment?: boolean
  children: ReactNode
}) {
  const p = usePortal()
  if (!p.units.length) {
    if (p.me.role !== 'admin') return <span className="hint">Solicite acesso a uma unidade.</span>
    return (
      <Button icon={Plus} onClick={() => p.show(<CompanyForm />)}>
        Novo cliente
      </Button>
    )
  }
  if (equipment && !p.assets.length) {
    return (
      <Button icon={Plus} onClick={() => p.show(<AssetForm />)}>
        Novo equipamento
      </Button>
    )
  }
  return children
}

export function CompanyForm({ company: c }: { company?: Company }) {
  const p = usePortal()
  return (
    <FormModal
      title={c ? 'Editar cliente' : 'Novo cliente'}
      submit={c ? 'Salvar alterações' : 'Cadastrar cliente'}
      onSave={async (fd) => {
        const payload = {
          name: text(fd, 'name'),
          email: text(fd, 'email'),
          phone: text(fd, 'phone'),
          doc: text(fd, 'doc'),
          retention: Number(fd.get('retention')),
          ...(!c ? { unit: { name: text(fd, 'unit'), address: text(fd, 'address') } } : {}),
        }
        const { id } = await p.mutate(
          c ? '/companies/' + c.id : '/companies',
          payload,
          c ? 'PUT' : 'POST',
          c ? 'Cliente atualizado.' : 'Cliente cadastrado.',
        )
        p.go('companies', id)
      }}
    >
      <Field label="Empresa" full>
        <input
          name="name"
          required
          defaultValue={c?.name}
          maxLength={100}
          minLength={2}
          placeholder="Nome ou razão social"
        />
      </Field>
      <Field label="E-mail de contato">
        <input
          name="email"
          type="email"
          maxLength={180}
          defaultValue={c?.email}
          placeholder="contato@empresa.com"
        />
      </Field>
      <Field label="Telefone">
        <input
          name="phone"
          type="tel"
          maxLength={35}
          defaultValue={c?.phone}
          placeholder="(00) 00000-0000"
        />
      </Field>
      <Field label="CNPJ ou identificação">
        <input name="doc" maxLength={35} defaultValue={c?.doc} />
      </Field>
      <Field label="Retenção de cópias (dias)" hint="Aplica-se a novas cópias.">
        <input
          name="retention"
          type="number"
          required
          min={7}
          max={3650}
          defaultValue={c?.retention ?? 180}
        />
      </Field>
      {!c && (
        <>
          <Field label="Primeira unidade">
            <input name="unit" defaultValue="Matriz" required minLength={2} maxLength={100} />
          </Field>
          <Field label="Endereço da unidade">
            <input name="address" maxLength={200} />
          </Field>
          <div className="wide">
            <Info icon={Building2}>
              Depois do cadastro, crie os acessos ao portal em Equipe e acessos.
            </Info>
          </div>
        </>
      )}
    </FormModal>
  )
}

export function AssetForm({ asset: a, unitId }: { asset?: Asset; unitId?: number }) {
  const p = usePortal()
  const [unit, setUnit] = useState(a?.unitId || unitId || (p.units.length === 1 ? p.units[0].id : 0)),
    [kind, setKind] = useState<Kind>(a?.kind || 'Roteador')
  return (
    <FormModal
      title={a ? 'Editar equipamento' : 'Novo equipamento'}
      submit={a ? 'Salvar alterações' : 'Cadastrar equipamento'}
      wide
      disabled={!p.units.length}
      onSave={async (fd) => {
        const d = {
          unitId: unit,
          kind,
          name: text(fd, 'name'),
          ip: text(fd, 'ip'),
          model: text(fd, 'model'),
          serial: text(fd, 'serial'),
          os: text(fd, 'os'),
          location: text(fd, 'location'),
          notes: text(fd, 'notes'),
          shared: fd.has('shared'),
          configChanged: fd.has('configChanged'),
          updatedAt: a?.updatedAt,
        }
        const { id } = await p.mutate(
          a ? '/assets/' + a.id : '/assets',
          d,
          a ? 'PUT' : 'POST',
          'Ficha salva.',
        )
        p.go('inventory', id)
      }}
    >
      <UnitFields unitId={unit} setUnit={setUnit} lock={!!a} />
      {!p.units.length && (
        <div className="wide">
          <Info>Cadastre a empresa em Clientes antes de criar uma ficha.</Info>
        </div>
      )}
      <Field label="Nome do equipamento">
        <input
          required
          minLength={2}
          maxLength={100}
          name="name"
          defaultValue={a?.name}
          placeholder="Ex. Roteador principal"
        />
      </Field>
      <Field label="Categoria">
        <select value={kind} onChange={(e) => setKind(e.target.value as Kind)}>
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </Field>
      <Field label="Modelo">
        <input
          list={kind === 'Roteador' ? 'router-models' : undefined}
          name="model"
          maxLength={90}
          defaultValue={a?.model}
          placeholder={kind === 'Roteador' ? models[0] : 'Fabricante e modelo'}
        />
        <datalist id="router-models">
          {models.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      </Field>
      <Field label="Endereço IP">
        <input name="ip" maxLength={45} defaultValue={a?.ip} placeholder="192.168.0.1" />
      </Field>
      <Field label="Versão do sistema">
        <input
          name="os"
          maxLength={60}
          defaultValue={a?.os}
          placeholder={kind === 'Roteador' ? 'Ex. 7.18.2' : 'Versão instalada'}
        />
      </Field>
      <Field label="Número de série">
        <input name="serial" maxLength={100} defaultValue={a?.serial} />
      </Field>
      <Field label="Localização" full>
        <input
          name="location"
          maxLength={100}
          defaultValue={a?.location}
          placeholder="Ex. Rack da recepção"
        />
      </Field>
      <Field
        label="Anotações técnicas"
        full
        hint="Apenas para a equipe. Guarde credenciais no cofre externo."
      >
        <textarea name="notes" maxLength={3000} rows={2} defaultValue={a?.notes} />
      </Field>
      <label className="check-inline wide">
        <input name="shared" type="checkbox" defaultChecked={!!a?.shared} /> Mostrar nome, categoria e
        localização aos clientes desta unidade
      </label>
      {a && kind === 'Roteador' && (
        <label className="check-inline wide">
          <input name="configChanged" type="checkbox" /> A configuração foi alterada. Solicitar novo
          backup.
        </label>
      )}
    </FormModal>
  )
}
