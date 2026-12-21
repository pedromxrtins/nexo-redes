import { useState } from 'react'
import { ArrowDown, ArrowUp, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react'
import {
  reviewNames,
  reviewSchema,
  policySchema,
  type Rule,
  type Policy,
} from '../../shared/contracts.ts'
import type { Settings } from '../../shared/views.ts'
import { Button, Empty, Field, FormModal, IconButton, Info, Paginate, Surface } from '../ui.tsx'
import { errText, personName, stamp, text, usePortal } from '../portal.tsx'
import { InfoList, Check, Title, Wait, unitsFrom, useCan, useRemote } from '../business/ui.tsx'

type Flow = NonNullable<Settings['policies']>[number]
type Profiles = NonNullable<Settings['profiles']>
type Band = Policy['bands'][number]
function RuleView({
  rule: r,
  change,
  profiles,
}: {
  rule: Rule
  change: (next: Rule) => void
  profiles: Profiles
}) {
  const p = usePortal()
  const available = p.people.filter((u) => !u.unitId && u.active && !r.approvers.includes(u.id))
  const patch = (d: Partial<Rule>) => change({ ...r, ...d })
  function reorder(from: number, to: number) {
    const next = [...r.approvers]
    next.splice(to, 0, ...next.splice(from, 1))
    patch({ approvers: next })
  }
  return (
    <>
      <Field label="Modo de aprovação">
        <select
          value={r.mode}
          onChange={(e) =>
            patch({
              mode: e.target.value as Rule['mode'],
              count: e.target.value === 'Simples' ? 1 : Math.max(2, r.count),
            })
          }
        >
          {['Simples', 'Múltipla', 'Sequencial'].map((v) => (
            <option key={v}>{v}</option>
          ))}
        </select>
      </Field>
      <Field label="Aprovações necessárias">
        <input
          type="number"
          min={r.mode === 'Simples' ? 1 : 2}
          max={20}
          required
          value={r.count || ''}
          disabled={r.mode === 'Simples'}
          onChange={(e) => patch({ count: +e.target.value })}
        />
      </Field>
      <Check
        label="Exigir justificativa"
        checked={r.justification}
        onChange={(justification) => patch({ justification })}
      />
      <Check
        label="Impedir aprovação pelo solicitante e autor"
        checked={r.noSelf}
        onChange={(noSelf) => patch({ noSelf })}
      />
      <Title>Perfis habilitados</Title>
      <div className="wide biz-choices">
        {profiles.map((v) => (
          <Check
            key={v.id}
            label={v.name}
            checked={r.profiles.includes(v.id)}
            onChange={(on) =>
              patch({ profiles: on ? [...r.profiles, v.id] : r.profiles.filter((id) => id !== v.id) })
            }
          />
        ))}
      </div>
      <Field
        label={
          r.mode === 'Sequencial' ? 'Ordem dos aprovadores' : 'Restringir aos aprovadores selecionados'
        }
        full
        hint={
          r.mode === 'Sequencial'
            ? 'Adicione uma pessoa por etapa, na ordem de aprovação.'
            : 'Deixe a lista vazia para aceitar qualquer pessoa com a permissão exigida e o perfil definido.'
        }
      >
        <select
          value=""
          onChange={(e) => {
            if (e.target.value) patch({ approvers: [...r.approvers, +e.target.value] })
          }}
        >
          <option value="">Adicionar responsável</option>
          {available.map((u) => (
            <option value={u.id} key={u.id}>
              {u.name}
            </option>
          ))}
        </select>
      </Field>
      {r.approvers.map((id, i) => (
        <div className="wide contract-split" key={id}>
          <span>
            {i + 1}. {personName(p.person(id))}
          </span>
          <div className="actions">
            {r.mode === 'Sequencial' && (
              <>
                <IconButton
                  icon={ArrowUp}
                  label="Subir etapa"
                  onClick={() => reorder(i, i - 1)}
                  disabled={!i}
                />
                <IconButton
                  icon={ArrowDown}
                  label="Descer etapa"
                  disabled={i === r.approvers.length - 1}
                  onClick={() => reorder(i, i + 1)}
                />
              </>
            )}
            <IconButton
              icon={Trash2}
              label="Remover aprovador"
              onClick={() => patch({ approvers: r.approvers.filter((v) => v !== id) })}
            />
          </div>
        </div>
      ))}
    </>
  )
}
function PolicyForm({ flow, profiles }: { flow: Flow; profiles: Profiles }) {
  const p = usePortal()
  const [base, setBase] = useState(flow.policy.base)
  const [bands, set] = useState(() =>
    flow.policy.bands.map((b) => ({ key: crypto.randomUUID(), data: b })),
  )
  function update(key: string, update: Partial<Band>) {
    set(bands.map((b) => (b.key === key ? { key, data: { ...b.data, ...update } } : b)))
  }
  return (
    <FormModal
      wide
      title={reviewNames[flow.category] + ' · aprovações'}
      submit="Salvar fluxo"
      onSave={async () => {
        const policy = policySchema.parse({ base, bands: bands.map((v) => v.data) })
        await p.mutate(
          '/contracts/settings/approvals',
          { category: flow.category, revision: flow.revision, policy },
          'PUT',
          'Fluxo salvo para as próximas solicitações.',
        )
      }}
    >
      <div className="wide">
        <Info>
          O perfil e a lista de pessoas restringem quem já tem permissão para decidir. Cada pedido
          preserva a regra vigente no envio. As faixas têm limites inclusivos e não podem se sobrepor.
        </Info>
      </div>
      <Title>Regra geral</Title>
      <RuleView rule={base} change={setBase} profiles={profiles} />
      <Title>Faixas por valor e percentual de desconto</Title>
      {bands.map(({ data: b, key }, i) => (
        <div key={key} className="wide fields biz-box">
          <div className="wide contract-split">
            <strong>Faixa {i + 1}</strong>
            <Button variant="quiet" icon={Trash2} onClick={() => set(bands.filter((v) => v.key !== key))}>
              Excluir faixa
            </Button>
          </div>
          {(['min', 'max', 'minBps', 'maxBps'] as const).map((field, j) => (
            <Field key={field} label={['De (R$)', 'Até (R$)', 'Desconto de (%)', 'Desconto até (%)'][j]}>
              <input
                type="number"
                step="0.01"
                min={0}
                max={j < 2 ? 9999999999.99 : 100}
                placeholder={field === 'max' ? 'Sem limite' : '0'}
                defaultValue={b[field] === null ? '' : b[field] / 100}
                onChange={(e) =>
                  update(key, {
                    [field]: e.target.value === '' && field === 'max' ? null : unitsFrom(e.target.value),
                  })
                }
              />
            </Field>
          ))}
          <RuleView rule={b} profiles={profiles} change={(v) => update(key, v)} />
        </div>
      ))}
      <Button
        variant="secondary"
        icon={Plus}
        disabled={bands.length >= 30}
        onClick={() =>
          set([
            ...bands,
            {
              key: crypto.randomUUID(),
              data: { ...reviewSchema.parse({}), min: 0, max: null, minBps: 0, maxBps: 10000 },
            },
          ])
        }
      >
        Adicionar faixa
      </Button>
    </FormModal>
  )
}

function Basic({ data, notice = false }: { data: Settings; notice?: boolean }) {
  const p = usePortal()
  const key = notice ? 'notices' : 'base'
  return (
    <FormModal
      title={notice ? 'Avisos de vencimento' : 'Dados contratuais'}
      submit="Salvar configurações"
      onSave={async (fd) => {
        const dates = text(fd, 'days').split(/[,\s]+/)
        if (notice && dates.some((v) => !/^\d+$/.test(v) || +v > 730))
          throw new Error('Use números de 0 a 730 separados por vírgulas.')
        const value = notice
          ? { enabled: fd.has('enabled'), days: dates.map((v) => +v) }
          : { organization: text(fd, 'name'), footer: text(fd, 'footer'), currency: 'BRL' }
        await p.mutate(
          '/contracts/settings/' + key,
          { value, revision: data[key].revision },
          'PUT',
          'Configurações salvas.',
        )
      }}
    >
      {notice ? (
        <>
          <Check name="enabled" label="Avisos no painel" initial={data.notices.value.enabled} />
          <Field
            label="Dias de antecedência"
            full
            hint="Separe os prazos com vírgulas. Use 0 para o próprio dia."
          >
            <input name="days" required defaultValue={data.notices.value.days.join(', ')} />
          </Field>
        </>
      ) : (
        <>
          <Field label="Organização" full>
            <input
              name="name"
              minLength={2}
              required
              maxLength={150}
              defaultValue={data.base.value.organization}
            />
          </Field>
          <Field label="Rodapé dos documentos" full>
            <textarea name="footer" rows={3} maxLength={450} defaultValue={data.base.value.footer} />
          </Field>
        </>
      )}
    </FormModal>
  )
}
type Ran = { job: string; count: number; errors: number }
export function Routines() {
  const p = usePortal(),
    can = useCan()
  const list = useRemote<{ job: string; day: string; name: string; at: number }[]>(
    can('contracts.audit.view') && p.access.unrestricted ? '/contracts/routines' : undefined,
  )
  const [busy, start] = useState(false)
  const [last, set] = useState<Ran[]>()
  if (!p.access.unrestricted || (!can('contracts.audit.view') && !can('contracts.routines.run')))
    return null
  async function run() {
    start(true)
    try {
      set(await p.mutate('/contracts/run', {}, 'POST', 'Rotinas executadas.'))
    } catch (e) {
      p.toast(errText(e), true)
    } finally {
      start(false)
    }
  }
  return (
    <Surface
      title="Rotinas automáticas"
      subtitle="Ativação, vigência, alterações, renovação, cobrança e avisos."
      tools={
        can('contracts.routines.run') && (
          <Button icon={RefreshCw} busy={busy} variant="secondary" onClick={run}>
            Executar rotinas
          </Button>
        )
      }
    >
      {last && (
        <div className="biz-pad">
          <Info tone={last.some((r) => r.errors) ? 'orange' : 'green'}>
            {last.length} rotinas · {last.reduce((n, r) => n + r.count, 0)} registros processados ·{' '}
            {last.reduce((n, r) => n + r.errors, 0)} ocorrências.
          </Info>
        </div>
      )}
      {can('contracts.audit.view') &&
        (!list.data ? (
          <Wait {...list} />
        ) : list.data.length ? (
          <Paginate
            limit={7}
            items={list.data}
            render={(rows) =>
              rows.map((r) => (
                <div key={r.job + r.day} className="biz-line">
                  <div>
                    <strong>{r.name}</strong>
                    <small>{stamp(r.at)} · Serviço de rotinas</small>
                  </div>
                </div>
              ))
            }
          />
        ) : (
          <Empty
            title="Sem execuções registradas"
            detail="O processamento será iniciado com o primeiro contrato."
          />
        ))}
    </Surface>
  )
}
export function Configuration() {
  const p = usePortal(),
    can = useCan()
  const r = useRemote<Settings>('/contracts/settings')
  if (!r.data) return <Wait {...r} />
  const d = r.data
  return (
    <>
      <div className="biz-grid">
        <Surface
          title="Dados contratuais"
          tools={
            can('contracts.settings.update') && (
              <Button icon={Pencil} variant="secondary" onClick={() => p.show(<Basic data={d} />)}>
                Editar dados
              </Button>
            )
          }
        >
          <InfoList
            items={[
              ['Organização', d.base.value.organization],
              ['Moeda', d.base.value.currency],
              ['Rodapé', d.base.value.footer],
            ]}
          />
        </Surface>
        <Surface
          title="Avisos de vencimento"
          tools={
            can('contracts.notifications.configure') && (
              <Button icon={Pencil} variant="secondary" onClick={() => p.show(<Basic data={d} notice />)}>
                Configurar avisos
              </Button>
            )
          }
        >
          <InfoList
            items={[
              ['Painel', d.notices.value.enabled ? 'Habilitado' : 'Desabilitado'],
              ['Antecedência', d.notices.value.days.join(', ') + ' dias'],
            ]}
          />
        </Surface>
      </div>
      {d.policies && (
        <Surface title="Fluxos de aprovação" subtitle="Defina responsáveis e exigências por operação.">
          {d.policies.map((flow) => (
            <div className="biz-line" key={flow.category}>
              <div>
                <strong>{reviewNames[flow.category]}</strong>
                <small>
                  {flow.policy.base.mode} · {flow.policy.bands.length} faixas
                  {flow.policy.base.noSelf ? ' · Sem autoaprovação' : ''}
                  {flow.policy.base.justification ? ' · Justificativa obrigatória' : ''}
                </small>
              </div>
              <Button
                variant="secondary"
                icon={Pencil}
                aria-label={'Configurar ' + reviewNames[flow.category]}
                onClick={() => p.show(<PolicyForm flow={flow} profiles={d.profiles || []} />)}
              >
                Configurar
              </Button>
            </div>
          ))}
        </Surface>
      )}
      <Routines />
    </>
  )
}
