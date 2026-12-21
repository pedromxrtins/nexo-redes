import { useState } from 'react'
import { Pencil, Plus, Tags } from 'lucide-react'
import {
  money,
  priceLabels,
  suggestedServices,
  type Prices,
  type CatalogKind,
  type CatalogItem,
} from '../../shared/contracts.ts'
import type { Permission } from '../../shared/permissions.ts'
import type { Options, Spot } from '../../shared/views.ts'
import { match, text, usePortal } from '../portal.tsx'
import { Badge, Button, Empty, Field, FormModal, Paginate, SearchBox, Surface } from '../ui.tsx'
import { Amount, Check, ChooseCompany, InfoList, Title, currencyField, useCan } from '../business/ui.tsx'
const fees = Object.entries(priceLabels) as [keyof typeof priceLabels, string][]
const labels: Record<CatalogKind, [string, string, string, Permission]> = {
  services: ['Catálogo de serviços', 'serviço', 'Novo serviço', 'contracts.catalog.manage'],
  types: ['Tipos de contrato', 'tipo de contrato', 'Novo tipo de contrato', 'contracts.types.manage'],
  prices: ['Tabelas de preços', 'tabela de preços', 'Nova tabela de preços', 'contracts.pricing.manage'],
  templates: ['Modelos contratuais', 'modelo', 'Novo modelo', 'contracts.templates.manage'],
}
function PriceFields({ initial, standard }: { initial?: Prices; standard?: boolean }) {
  return (
    <>
      <Title>Atendimento avulso</Title>
      {fees.map(([key, label]) => (
        <Amount key={key} name={key} label={label} value={initial?.[key]} />
      ))}
      <Field label="Prazo de pagamento (dias)">
        <input name="days" type="number" min={0} max={365} required defaultValue={initial?.days || 0} />
      </Field>
      <Field label="Forma de pagamento">
        <input
          name="method"
          maxLength={80}
          minLength={2}
          required
          defaultValue={initial?.method}
          placeholder="PIX, cartão, boleto…"
        />
      </Field>
      <Check name="priorApproval" initial={initial?.priorApproval} label="Exigir aprovação prévia" />
      {standard && <Check name="standard" initial={initial?.standard} label="Tabela padrão da TechPF" />}
    </>
  )
}
function PriceView({ data }: { data: Prices }) {
  return (
    <InfoList
      items={[
        ...fees.map(([key, label]) => [label, money(data[key])] as [string, string]),
        ['Pagamento', data.method + ' · ' + (data.days ? data.days + ' dias' : 'à vista')],
        ['Aprovação prévia', data.priorApproval ? 'Obrigatória' : 'Dispensada'],
      ]}
    />
  )
}
function prices(form: FormData): Prices {
  const fields = Object.fromEntries(fees.map(([key]) => [key, currencyField(form, key)])) as Pick<
    Prices,
    keyof typeof priceLabels
  >
  return {
    ...fields,
    days: Number(text(form, 'days')),
    method: text(form, 'method'),
    priorApproval: form.has('priorApproval'),
    standard: form.has('standard'),
  }
}
export function CatalogForm({ kind, initial: r }: { kind: CatalogKind; initial?: CatalogItem }) {
  const p = usePortal(),
    price = kind === 'prices'
  const [co, set] = useState(r?.companyId || 0)
  const [, name, newLabel] = labels[kind]
  const [label, fill] = useState(r?.name || '')
  return (
    <FormModal
      wide={price || kind === 'templates'}
      title={r ? 'Editar ' + name : newLabel}
      submit="Salvar"
      onSave={async (fd) => {
        const values = {
          name: label,
          description: text(fd, 'description'),
          active: fd.has('active'),
          revision: r?.revision,
          ...(price ? { companyId: co || null, data: prices(fd) } : {}),
        }
        await p.mutate(
          '/contracts/catalog/' + kind + (r ? '/' + r.id : ''),
          values,
          r ? 'PUT' : 'POST',
          'Cadastro salvo.',
        )
      }}
    >
      <Field full label="Nome">
        <input
          required
          minLength={2}
          maxLength={120}
          value={label}
          onChange={(e) => fill(e.target.value)}
        />
      </Field>
      {kind === 'services' && !r && (
        <div className="wide catalog-hints">
          {suggestedServices.map((s) => (
            <button key={s} type="button" onClick={() => fill(s)}>
              {s}
            </button>
          ))}
        </div>
      )}
      <Field label={kind === 'templates' ? 'Cláusulas do modelo' : 'Descrição'} full>
        <textarea
          name="description"
          defaultValue={r?.description}
          maxLength={6000}
          rows={kind === 'templates' ? 10 : 2}
          required={kind === 'templates'}
        />
      </Field>
      {price && (
        <>
          <ChooseCompany value={co} set={set} optional disabled={!!r} />
          <PriceFields initial={r?.data as Prices | undefined} standard={!co} />
        </>
      )}
      <div className="wide">
        <Check name="active" initial={r ? !!r.active : true} label="Disponível para novos vínculos" />
      </div>
    </FormModal>
  )
}
export function Catalog({ kind, options }: { kind: CatalogKind; options: Options }) {
  const p = usePortal(),
    can = useCan()
  const [title, , newLabel, right] = labels[kind]
  const [q, set] = useState('')
  const all = options[kind] || []
  const company = (id: number | null) => p.companies.find((c) => c.id === id)?.name
  const list = all.filter((r) => match(q, r.name, r.description, company(r.companyId)))
  return (
    <Surface
      title={title}
      tools={
        can(right) && (
          <Button icon={Plus} onClick={() => p.show(<CatalogForm kind={kind} />)}>
            {newLabel}
          </Button>
        )
      }
    >
      {all.length > 0 && (
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar por nome ou descrição" />
        </div>
      )}
      {!list.length ? (
        <Empty
          title="Nenhum item encontrado"
          icon={Tags}
          detail={q ? 'Altere a busca.' : 'Os itens cadastrados estarão disponíveis para reutilização.'}
        />
      ) : (
        <Paginate
          items={list}
          key={q}
          render={(rows) =>
            rows.map((r) => (
              <div className="catalog-entry" key={r.id}>
                <div className="biz-line">
                  <div>
                    <strong>{r.name}</strong>
                    {kind === 'prices' && (
                      <small>
                        {r.data.standard
                          ? 'Padrão da TechPF'
                          : company(r.companyId) || 'Todos os clientes'}
                      </small>
                    )}
                    {r.description && <small>{r.description}</small>}
                  </div>
                  <Badge tone={r.active ? 'green' : 'gray'}>{r.active ? 'Ativo' : 'Inativo'}</Badge>
                  {can(right) && (
                    <Button
                      icon={Pencil}
                      variant="secondary"
                      onClick={() => p.show(<CatalogForm kind={kind} initial={r} />)}
                    >
                      Editar
                    </Button>
                  )}
                </div>
                {kind === 'prices' && <PriceView data={r.data as Prices} />}
              </div>
            ))
          }
        />
      )}
    </Surface>
  )
}

function SpotForm({ options, initial }: { options: Options; initial?: Spot }) {
  const p = usePortal(),
    can = useCan()
  const [company, choose] = useState(initial?.companyId || 0)
  const [price, pick] = useState(initial ? initial.priceId || -1 : 0)
  const old = options.spot?.find((r) => r.companyId === company)
  const available =
    options.prices?.filter((b) => b.active && (!b.companyId || b.companyId === company)) || []
  const selected = available.find((b) => b.id === price)
  return (
    <FormModal
      title="Condições comerciais avulsas"
      description="Defina a cobrança de serviços sem contratar recorrência."
      wide
      disabled={!company || !price || (price < 0 && !can('contracts.pricing.manage'))}
      submit="Salvar condições"
      onSave={async (fd) => {
        await p.mutate(
          '/contracts/spot/' + company,
          {
            priceId: price > 0 ? price : null,
            revision: old?.revision || 0,
            ...(price < 0 ? { terms: prices(fd) } : {}),
          },
          'PUT',
          'Condições avulsas salvas.',
        )
      }}
    >
      <ChooseCompany
        value={company}
        disabled={!!initial}
        set={(id) => {
          choose(id)
          const old = options.spot?.find((r) => r.companyId === id)
          pick(
            old ? old.priceId || -1 : options.prices?.find((r) => r.active && r.data.standard)?.id || 0,
          )
        }}
      />
      <Field label="Tabela de preços" full>
        <select value={price} onChange={(e) => pick(+e.target.value)} disabled={!company}>
          <option value={0}>Escolha uma tabela ativa</option>
          {available.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
              {b.data.standard ? ' · Padrão TechPF' : ''}
            </option>
          ))}
          {can('contracts.pricing.manage') && <option value={-1}>Personalizar para o cliente</option>}
        </select>
      </Field>
      {price < 0 && can('contracts.pricing.manage') && (
        <PriceFields key={company} initial={old?.conditions || undefined} />
      )}
      {selected && (
        <div className="wide biz-box">
          <PriceView data={selected.data as Prices} />
        </div>
      )}
    </FormModal>
  )
}
export function SpotList({ options }: { options: Options }) {
  const p = usePortal(),
    can = useCan()
  const name = (id: number) => p.companies.find((c) => c.id === id)?.name
  const [q, set] = useState('')
  const list = (options.spot || []).filter((v) => match(q, name(v.companyId)))
  return (
    <Surface
      title="Condições avulsas"
      subtitle="Vincule uma tabela ou personalize os preços por cliente."
      tools={
        can('contracts.pricing.assign') && (
          <Button icon={Plus} onClick={() => p.show(<SpotForm options={options} />)}>
            Definir condições
          </Button>
        )
      }
    >
      {Boolean(options.spot?.length) && (
        <div className="toolbar">
          <SearchBox value={q} set={set} placeholder="Buscar cliente" />
        </div>
      )}
      {!list.length ? (
        <Empty
          title="Nenhuma condição avulsa encontrada"
          detail={
            q ? 'Verifique sua busca.' : 'Estas condições são usadas nas cobranças avulsas do Financeiro.'
          }
        />
      ) : (
        <Paginate
          items={list}
          key={q}
          render={(rows) =>
            rows.map((r) => (
              <div className="catalog-entry" key={r.companyId}>
                <div className="biz-line">
                  <div>
                    <strong>{name(r.companyId)}</strong>
                    <small>
                      {r.priceId
                        ? options.prices?.find((v) => v.id === r.priceId)?.name
                        : 'Condições personalizadas'}
                    </small>
                  </div>
                  {can('contracts.pricing.assign') && (
                    <Button
                      variant="secondary"
                      icon={Pencil}
                      onClick={() => p.show(<SpotForm options={options} initial={r} />)}
                    >
                      Editar condições
                    </Button>
                  )}
                </div>
                {r.conditions ? (
                  <PriceView data={r.conditions} />
                ) : (
                  <p className="biz-empty">Tabela inativa. Selecione outra tabela.</p>
                )}
              </div>
            ))
          }
        />
      )}
    </Surface>
  )
}
