import { useState, type ReactNode } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  serviceSchema,
  termsSchema,
  adjustments,
  renewals,
  intervals,
  billingModes,
  daysAfter,
  monthsAfter,
  money,
  type Terms,
  type ServiceLine,
} from '../../shared/contracts.ts'
import { command } from '../../shared/commands.ts'
import type { ContractView, VisibleTerms, Options } from '../../shared/views.ts'
import type { Permission } from '../../shared/permissions.ts'
import { dateKey } from '../../shared/model.ts'
import { usePortal, text } from '../portal.tsx'
import { Button, Field, FormModal, IconButton, Info } from '../ui.tsx'
import { Amount, Check, ChooseCompany, Title, Wait, useCan, useRemote } from '../business/ui.tsx'

export function editable(t: VisibleTerms): Terms {
  return termsSchema.parse({ ...t, services: t.services?.map(({ name: _name, ...s }) => s) })
}
export function renewalTerms(t: VisibleTerms): Terms {
  const initial = editable(t)
  const start = daysAfter(initial.end, 1)
  return {
    ...initial,
    start,
    end: daysAfter(monthsAfter(start, initial.renewalMonths), -1),
    firstDue: '',
  }
}
export function checked(t: Terms) {
  const result = termsSchema.safeParse(t)
  if (!result.success)
    throw new Error(
      'Confira os campos do contrato. ' + result.error.issues.map((v) => v.path.join(' · ')).join(', '),
    )
  return result.data
}
function Section({
  title,
  summary,
  children,
  expanded = false,
}: {
  title: string
  summary?: string
  children: ReactNode
  expanded?: boolean
}) {
  return (
    <details className="wide biz-box term-box" open={expanded || undefined}>
      <summary>
        {title}
        {summary && <span>{summary}</span>}
      </summary>
      <div className="fields">{children}</div>
    </details>
  )
}
const ids = (values: number[], id: number, on: boolean) =>
  on ? [...new Set([...values, id])] : values.filter((v) => v !== id)
type EditorProps = {
  company: number
  terms: Terms
  set: (t: Terms) => void
  options: Options
  proposal?: boolean
  renewing?: boolean
  preserveStart?: boolean
}
function ServiceLines({ terms: t, set, options }: EditorProps) {
  const can = useCan()
  const [selection, pick] = useState(0)
  const available =
    options.services?.filter((s) => s.active && !t.services.some((line) => line.serviceId === s.id)) || []
  const add = () => {
    if (!selection) return
    set({ ...t, services: [...t.services, serviceSchema.parse({ serviceId: selection })] })
    pick(0)
  }
  return (
    <Section title="Serviços contratados" summary={String(t.services.length)}>
      {can('contracts.services.add') && (
        <div className="wide contract-add">
          <Field label="Serviço do catálogo">
            <select value={selection} onChange={(e) => pick(+e.target.value)}>
              <option value={0}>Selecione um serviço</option>
              {available.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
          <Button icon={Plus} variant="secondary" disabled={!selection} onClick={add}>
            Vincular serviço
          </Button>
        </div>
      )}
      {!options.services?.length && (
        <div className="wide">
          <Info>
            Cadastre serviços na aba Catálogo de serviços. É possível salvar o rascunho agora e completar
            o escopo depois.
          </Info>
        </div>
      )}
      {t.services.map((line) => {
        const change = (partial: Partial<ServiceLine>) =>
          set({ ...t, services: t.services.map((s) => (s === line ? { ...line, ...partial } : s)) })
        const locked = !can('contracts.scope.update')
        const name =
          options.services?.find((s) => s.id === line.serviceId)?.name || 'Serviço #' + line.serviceId
        return (
          <div key={line.serviceId} className="wide fields contract-service">
            <div className="wide contract-split">
              <strong>{name}</strong>
              {can('contracts.services.remove') &&
                (!line.additional || can('contracts.commercial.extra.update')) && (
                  <IconButton
                    icon={Trash2}
                    label={'Remover ' + name}
                    onClick={() => set({ ...t, services: t.services.filter((s) => s !== line) })}
                  />
                )}
            </div>
            <Field label="Quantidade">
              <input
                type="number"
                min={0.01}
                max={1000000}
                step="0.01"
                required
                defaultValue={line.quantity}
                disabled={locked}
                onChange={(e) => change({ quantity: +e.target.value })}
              />
            </Field>
            <Field label="Unidade de cobrança">
              <input
                defaultValue={line.unit}
                placeholder="Hora, visita, equipamento…"
                maxLength={70}
                disabled={locked}
                onChange={(e) => change({ unit: e.target.value })}
              />
            </Field>
            <Field label="Limites">
              <input
                defaultValue={line.limits}
                maxLength={250}
                disabled={locked}
                onChange={(e) => change({ limits: e.target.value })}
              />
            </Field>
            <Field label="Periodicidade do serviço">
              <input
                defaultValue={line.interval}
                placeholder="Por mês"
                maxLength={80}
                disabled={locked}
                onChange={(e) => change({ interval: e.target.value })}
              />
            </Field>
            {can('contracts.sla.view') && (
              <Field label="SLA do serviço (min)">
                <input
                  type="number"
                  min={0}
                  max={10000000}
                  defaultValue={line.slaMinutes || ''}
                  disabled={!can('contracts.sla.update')}
                  onChange={(e) => change({ slaMinutes: +e.target.value })}
                />
              </Field>
            )}
            {can('contracts.commercial.view') && (
              <Amount
                name={'additional' + line.serviceId}
                label="Valor adicional"
                value={line.additional}
                disabled={!can('contracts.commercial.extra.update')}
                onChange={(additional) => change({ additional })}
              />
            )}
          </div>
        )
      })}
    </Section>
  )
}
export function TermsEditor(props: EditorProps) {
  const { company, terms: t, set, options, proposal = false, renewing = false } = props
  const p = usePortal(),
    can = useCan()
  const change = (partial: Partial<Terms>) => set({ ...t, ...partial })
  const scope = can('contracts.scope.update'),
    commercial = can('contracts.commercial.view')
  const payment = can('contracts.commercial.payment.update')
  const units = p.units.filter((u) => u.companyId === company)
  const assets = p.assets.filter((a) => t.units.includes(a.unitId))
  const people = p.people.filter((u) => !u.unitId && u.active && u.companies.includes(company))
  const amount = (
    name: keyof Terms,
    label: string,
    permission: Permission = 'contracts.commercial.update',
    percent = false,
    min = 0,
    max = percent ? 100 : 9999999999.99,
  ) => (
    <Amount
      label={label}
      name={name}
      key={name}
      value={Number(t[name])}
      percent={percent}
      min={min}
      max={max}
      disabled={!can(permission)}
      onChange={(v) => change({ [name]: v })}
    />
  )
  const area = (
    name: 'conditions' | 'description' | 'excluded' | 'internal' | 'clauses',
    label: string,
    max: number,
  ) => (
    <Field label={label} full>
      <textarea
        rows={2}
        maxLength={max}
        defaultValue={t[name]}
        disabled={!scope}
        onChange={(e) => change({ [name]: e.target.value })}
      />
    </Field>
  )
  const balance = (name: 'minutes' | 'visits', label: string) => (
    <div className="stack contract-limit">
      <Field label={label}>
        <input
          type="number"
          min={0}
          max={10000000}
          value={t[name] ?? ''}
          placeholder={t[name] === null ? 'Ilimitado' : '0'}
          disabled={!scope || t[name] === null}
          onChange={(e) => change({ [name]: +e.target.value })}
        />
      </Field>
      <Check
        label={name === 'minutes' ? 'Horas ilimitadas' : 'Visitas ilimitadas'}
        checked={t[name] === null}
        disabled={!scope}
        onChange={(v) => change({ [name]: v ? null : 0 })}
      />
    </div>
  )
  return (
    <>
      <Field label={proposal ? 'Nome da proposta' : 'Nome do contrato'} full>
        <input
          required
          minLength={2}
          maxLength={140}
          value={t.name}
          onChange={(e) => change({ name: e.target.value })}
        />
      </Field>
      <Field label="Modalidade comercial">
        <select
          value={t.mode}
          disabled={!scope || !can('contracts.commercial.update')}
          onChange={(e) => change({ mode: e.target.value as Terms['mode'] })}
        >
          {billingModes.map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label="Tipo de contrato">
        <select
          value={t.typeId || 0}
          disabled={!scope}
          onChange={(e) => change({ typeId: +e.target.value || null })}
        >
          <option value={0}>Sem classificação</option>
          {options.types
            ?.filter((i) => i.active || i.id === t.typeId)
            .map((i) => (
              <option key={i.id} value={i.id}>
                {i.name}
              </option>
            ))}
        </select>
      </Field>
      <Field label="Responsável">
        <select
          disabled={!scope}
          value={t.responsibleId || 0}
          onChange={(e) => change({ responsibleId: +e.target.value || null })}
        >
          <option value={0}>Sem responsável</option>
          {people.map((u) => (
            <option value={u.id} key={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </Field>
      {proposal && (
        <Field label="Validade da proposta">
          <input
            type="date"
            value={t.validThrough}
            disabled={!scope}
            onChange={(e) => change({ validThrough: e.target.value })}
          />
        </Field>
      )}
      <Title>Unidades atendidas</Title>
      <div className="wide biz-choices">
        {!units.length && (
          <p className="biz-tagline">
            {company
              ? 'Cadastre as unidades na ficha do cliente.'
              : 'Selecione o cliente para ver as unidades.'}
          </p>
        )}
        {units.map((u) => (
          <Check
            label={u.name}
            key={u.id}
            checked={t.units.includes(u.id)}
            disabled={!scope}
            onChange={(v) => {
              const next = ids(t.units, u.id, v)
              change({
                units: next,
                assets: t.assets.filter((id) => next.includes(p.asset(id)?.unitId || 0)),
              })
            }}
          />
        ))}
      </div>
      <Section title="Vigência e renovação" expanded>
        <Field label="Data de início">
          <input
            type="date"
            disabled={!scope || props.preserveStart}
            value={t.start}
            onChange={(e) => change({ start: e.target.value })}
          />
        </Field>
        <Field label="Data de término">
          <input
            type="date"
            disabled={!scope || t.indefinite}
            min={t.start}
            value={t.end}
            onChange={(e) => change({ end: e.target.value })}
          />
        </Field>
        <div className="wide">
          <Check
            label="Vigência indeterminada"
            disabled={!scope || renewing}
            checked={t.indefinite}
            onChange={(v) =>
              change({ indefinite: v, end: v ? '' : t.end, renewal: v ? 'Sem renovação' : t.renewal })
            }
          />
        </div>
        <Field label="Renovação">
          <select
            value={t.renewal}
            disabled={
              !scope ||
              t.indefinite ||
              (t.renewal === 'Automática' && !can('contracts.renewals.automatic.configure'))
            }
            onChange={(e) => change({ renewal: e.target.value as Terms['renewal'] })}
          >
            {renewals
              .filter(
                (v) =>
                  v !== 'Automática' || t.renewal === v || can('contracts.renewals.automatic.configure'),
              )
              .map((v) => (
                <option key={v}>{v}</option>
              ))}
          </select>
        </Field>
        {t.renewal !== 'Sem renovação' && (
          <Field label="Novo período (meses)">
            <input
              type="number"
              min={1}
              max={120}
              required
              disabled={
                !scope || (t.renewal === 'Automática' && !can('contracts.renewals.automatic.configure'))
              }
              defaultValue={t.renewalMonths}
              onChange={(e) => change({ renewalMonths: +e.target.value })}
            />
          </Field>
        )}
      </Section>
      {can('contracts.services.view') && <ServiceLines {...props} />}
      <Section
        title="Cobertura, horas, visitas e SLA"
        summary={
          can('contracts.assets.view') ? t.assets.length + ' de ' + assets.length + ' equipamentos' : ''
        }
      >
        {can('contracts.hours.view') && balance('minutes', 'Tempo contratado (minutos)')}
        {can('contracts.visits.view') && balance('visits', 'Visitas contratadas')}
        {can('contracts.sla.view') && (
          <Field label="SLA geral (minutos)" hint="Prazo de resolução do chamado.">
            <input
              type="number"
              min={0}
              max={10000000}
              disabled={!can('contracts.sla.update')}
              defaultValue={t.slaMinutes || ''}
              onChange={(e) => change({ slaMinutes: +e.target.value })}
            />
          </Field>
        )}
        {can('contracts.assets.view') && (
          <>
            <Title>Equipamentos cobertos</Title>
            <div className="wide biz-choices">
              {assets.length ? (
                assets.map((a) => (
                  <Check
                    key={a.id}
                    label={a.name + ' · ' + p.unit(a.unitId)?.name}
                    disabled={
                      !can(t.assets.includes(a.id) ? 'contracts.assets.remove' : 'contracts.assets.add')
                    }
                    checked={t.assets.includes(a.id)}
                    onChange={(v) => change({ assets: ids(t.assets, a.id, v) })}
                  />
                ))
              ) : (
                <p className="biz-tagline">Selecione unidades com itens no inventário.</p>
              )}
            </div>
            {!!assets.length && (
              <p className="wide biz-tagline">Os itens desmarcados ficam fora da cobertura.</p>
            )}
          </>
        )}
      </Section>
      {commercial && (
        <>
          <Section title="Condições comerciais" summary={money(t.amount - t.discount)}>
            {amount('amount', 'Valor do contrato')}
            {amount('discount', 'Desconto por cobrança', 'contracts.commercial.discount')}
            <Field label="Periodicidade de cobrança">
              <select
                value={t.interval}
                disabled={!payment}
                onChange={(e) => change({ interval: e.target.value as Terms['interval'] })}
              >
                {Object.keys(intervals)
                  .filter((i) => i !== 'Única' || t.mode === 'Avulso')
                  .map((i) => (
                    <option key={i}>{i}</option>
                  ))}
              </select>
            </Field>
            <Field label="Dia de vencimento">
              <input
                type="number"
                min={1}
                max={31}
                defaultValue={t.dueDay || ''}
                disabled={!payment}
                onChange={(e) => change({ dueDay: +e.target.value })}
              />
            </Field>
            <Field label="Forma de pagamento">
              <input
                value={t.method}
                placeholder="PIX, boleto, transferência…"
                disabled={!payment}
                maxLength={100}
                onChange={(e) => change({ method: e.target.value })}
              />
            </Field>
            <Field label="Primeiro vencimento" hint="Opcional. O calendário usa o dia definido acima.">
              <input
                type="date"
                min={t.start}
                value={t.firstDue}
                disabled={!payment}
                onChange={(e) => change({ firstDue: e.target.value })}
              />
            </Field>
            {amount('penaltyBps', 'Multa', 'contracts.commercial.penalty.update', true)}
            {amount('interestBps', 'Juros', 'contracts.commercial.penalty.update', true)}
            <Title>Valores adicionais</Title>
            {amount('extraHour', 'Hora técnica', 'contracts.commercial.extra.update')}
            {amount('extraVisit', 'Visita', 'contracts.commercial.extra.update')}
            {amount('travel', 'Deslocamento', 'contracts.commercial.extra.update')}
            {amount('emergency', 'Atendimento emergencial', 'contracts.commercial.extra.update')}
          </Section>
          <Section title="Critério de reajuste" summary={t.index}>
            <Field label="Data-base do reajuste">
              <input
                type="date"
                value={t.adjustmentDate}
                disabled={!can('contracts.commercial.update')}
                onChange={(e) => change({ adjustmentDate: e.target.value })}
              />
            </Field>
            <Field label="Intervalo entre reajustes (meses)">
              <input
                type="number"
                required
                min={1}
                max={120}
                disabled={!can('contracts.commercial.update')}
                defaultValue={t.adjustmentMonths}
                onChange={(e) => change({ adjustmentMonths: +e.target.value })}
              />
            </Field>
            <Field label="Índice de reajuste">
              <select
                value={t.index}
                disabled={!can('contracts.commercial.update')}
                onChange={(e) => change({ index: e.target.value as Terms['index'] })}
              >
                {adjustments.map((i) => (
                  <option key={i}>{i}</option>
                ))}
              </select>
            </Field>
            {amount(
              'indexBps',
              'Percentual de referência',
              'contracts.commercial.update',
              true,
              -99.99,
              1000,
            )}
            <Field label="Critério personalizado" full>
              <input
                value={t.criterion}
                maxLength={250}
                disabled={!can('contracts.commercial.update')}
                onChange={(e) => change({ criterion: e.target.value })}
              />
            </Field>
          </Section>
        </>
      )}
      <Section title="Descrição e condições gerais">
        {area('description', 'Descrição', 2000)}
        {area('excluded', 'Serviços não inclusos', 2000)}
        {commercial && (
          <>
            {area('conditions', 'Condições gerais', 4000)}
            {area('clauses', 'Cláusulas personalizadas', 6000)}
            {area('internal', 'Observações internas', 2000)}
          </>
        )}
      </Section>
    </>
  )
}

export function ContractForm({
  record,
  client = 0,
  proposal = false,
  version = false,
}: {
  record?: ContractView
  client?: number
  proposal?: boolean
  version?: boolean
}) {
  const p = usePortal(),
    can = useCan()
  const options = useRemote<Options>('/contracts/options')
  const [company, setCompany] = useState(record?.companyId || client)
  const [terms, set] = useState<Terms>(() =>
    record
      ? editable(record.terms)
      : {
          ...termsSchema.parse({
            name: 'Novo',
            start: can('contracts.scope.update') ? dateKey() : '',
            validThrough: proposal && can('contracts.scope.update') ? daysAfter(dateKey(), 30) : '',
          }),
          name: '',
        },
  )
  const label = proposal ? 'proposta' : 'contrato'
  const op = proposal
    ? version
      ? 'contracts.proposals.version'
      : 'contracts.proposals.update'
    : 'contracts.update_draft'
  const title = record
    ? version
      ? 'Nova versão da proposta'
      : 'Editar ' + label
    : proposal
      ? 'Nova proposta'
      : 'Novo contrato'
  return (
    <FormModal
      title={title}
      description={
        record
          ? 'Uma revisão será preservada no histórico.'
          : 'Comece pelo cliente e pelo nome. Complete as condições antes de solicitar aprovação.'
      }
      wide
      submit={version ? 'Criar versão' : record ? 'Salvar alterações' : 'Salvar rascunho'}
      disabled={!options.data || !company}
      onSave={async (fd) => {
        const data = checked(terms)
        const path = record ? command(record.id, op, proposal) : proposal ? '/proposals' : '/contracts'
        const result = await p.mutate(
          path,
          record
            ? { terms: data, reason: text(fd, 'reason'), revision: record.revision }
            : { companyId: company, terms: data },
          'POST',
          record ? 'Alterações registradas.' : 'Rascunho salvo.',
        )
        if (!record && can(proposal ? 'contracts.proposals.view' : 'contracts.view'))
          p.go('contracts', result.id, proposal ? 'proposal' : undefined)
      }}
    >
      <ChooseCompany
        value={company}
        disabled={!!record}
        set={(id) => {
          if (id !== company) {
            setCompany(id)
            set({ ...terms, units: [], assets: [], responsibleId: null })
          }
        }}
      />
      {options.data ? (
        <TermsEditor
          company={company}
          terms={terms}
          set={set}
          options={options.data}
          proposal={proposal}
        />
      ) : (
        <div className="wide">
          <Wait {...options} />
        </div>
      )}
      {record && (
        <Field full label="Justificativa da alteração">
          <textarea rows={2} name="reason" maxLength={1500} />
        </Field>
      )}
    </FormModal>
  )
}
