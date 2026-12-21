import { useState } from 'react'
import { Calculator } from 'lucide-react'
import {
  adjustments,
  reasons,
  changeLabel,
  money,
  daysAfter,
  type RateImpact,
  type ChangeKind,
  type Terms,
} from '../../shared/contracts.ts'
import { command, keyFor } from '../../shared/commands.ts'
import { permissions, type Permission } from '../../shared/permissions.ts'
import type { ContractView, Options, ViewChange } from '../../shared/views.ts'
import { dateKey, protocol } from '../../shared/model.ts'
import { api, text, errText, brDate, usePortal } from '../portal.tsx'
import { Button, ErrorLine, Field, FormModal, Info } from '../ui.tsx'
import {
  Amount,
  Check,
  Title,
  Wait,
  InfoList,
  currencyField,
  useRemote,
  useCan,
} from '../business/ui.tsx'
import { TermsEditor, checked, editable, renewalTerms } from './Editor.tsx'

export const percent = (n: number) =>
  (n / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + '%'
export function Evidence({ r, kind }: { r: ContractView; kind: string }) {
  const docs =
    r.documents?.filter((d) =>
      kind === 'Assinado' ? d.kind === kind : [kind, 'Anexo', 'Assinado'].includes(d.kind),
    ) || []
  return (
    <Field
      label={'Documento · ' + kind}
      full
      hint={
        docs.length
          ? 'Selecione a versão que formaliza a operação.'
          : 'Anexe primeiro o arquivo na aba Documentos.'
      }
    >
      <select name="documentId" required defaultValue={docs.length === 1 ? docs[0].id : ''}>
        <option value="">Selecione um documento</option>
        {docs.map((d) => (
          <option key={d.id} value={d.id}>
            {d.name} · v{d.version}
          </option>
        ))}
      </select>
    </Field>
  )
}
export function Impact({ data: d }: { data: RateImpact }) {
  return (
    <div className="wide biz-box contract-impact">
      <strong>Simulação do reajuste</strong>
      <InfoList
        items={[
          ['Valor atual', money(d.current)],
          ['Reajuste', percent(d.percent)],
          ['Novo valor', money(d.next)],
          ['Diferença mensal', money(d.monthlyDifference)],
          ['Aplicação', brDate(d.effective)],
          ['Impacto em 12 meses', money(d.annualDifference)],
        ]}
      />
    </div>
  )
}
export function kindFor(op: Permission): ChangeKind {
  const parts = op.split('.')
  return (parts[1] === 'lifecycle' ? parts[2] : parts[1]) as ChangeKind
}
export function ChangeForm({
  r,
  op,
  existing: v,
}: {
  r: ContractView
  op: Permission
  existing?: ViewChange
}) {
  const kind = v?.kind || kindFor(op)
  const d = v?.detail
  const renew = kind === 'renewals',
    amend = kind === 'amendments',
    adjust = kind === 'adjustments',
    rescind = kind === 'terminate',
    pause = kind === 'suspend'
  const simulation = op === 'contracts.adjustments.simulate'
  const p = usePortal(),
    can = useCan()
  const config = useRemote<Options>(renew || amend ? '/contracts/options' : undefined)
  const today = dateKey()
  const [draft, set] = useState<Terms | undefined>(() => {
    if (!(renew || amend)) return undefined
    if (v?.terms) return editable(v.terms)
    if (amend) return editable(r.terms)
    const terms = renewalTerms(r.terms)
    if (terms.start < today) {
      terms.start = today
      terms.end = daysAfter(today, 364)
    }
    return terms
  })
  const [effective, start] = useState(
    v?.effective ||
      (renew
        ? draft!.start
        : adjust && r.terms.adjustmentDate && r.terms.adjustmentDate > today
          ? r.terms.adjustmentDate
          : today),
  )
  const [index, pick] = useState(d?.index || r.terms.index || 'Percentual fixo')
  const [preview, show] = useState<RateImpact>()
  const [error, warn] = useState(''),
    [busy, work] = useState(false)
  const [mode, choose] = useState(d?.mode || 'Manter')
  const [category, select] = useState('')
  const rate = (fd: FormData) => ({
    effective,
    index,
    percent: currencyField(fd, 'percent'),
    negotiated: currencyField(fd, 'negotiated'),
    observations: text(fd, 'observations'),
  })
  async function simulate(fd: FormData) {
    if (!effective) throw new Error('Informe a data de aplicação.')
    const result = await api<RateImpact>(command(r.id, keyFor('adjustments', 'simulate')), {
      revision: r.revision,
      change: rate(fd),
    })
    show(result)
  }
  const enableSimulation = adjust && can('contracts.adjustments.simulate')
  const button = simulation
    ? 'Simular reajuste'
    : v
      ? 'Salvar alterações'
      : amend || adjust || renew
        ? 'Salvar proposta de alteração'
        : 'Enviar solicitação'
  return (
    <FormModal
      title={permissions[op][1]}
      description={r.name + ' · ' + changeLabel[kind]}
      wide
      submit={button}
      disabled={busy || (!!draft && !config.data)}
      onSave={async (fd) => {
        if (simulation) {
          await simulate(fd)
          return false
        }
        if (enableSimulation && !preview) {
          await simulate(fd)
          throw new Error('Confira o impacto calculado e confirme o reajuste.')
        }
        const reason = text(fd, 'reason')
        const change = {
          effective,
          description: text(fd, 'description') || category,
          reason,
          observations: text(fd, 'observations'),
          ...(adjust ? rate(fd) : {}),
          ...(draft ? { terms: checked(draft) } : {}),
          ...(pause
            ? { returnDate: text(fd, 'returnDate'), mode, available: fd.getAll('available').map(Number) }
            : {}),
          ...(kind === 'reactivate' ? { regularized: fd.has('regularized') } : {}),
          ...(rescind
            ? {
                requestedOn: text(fd, 'requestedOn'),
                noticeDays: +text(fd, 'noticeDays'),
                penalty: currencyField(fd, 'penalty'),
                waive: fd.has('waive'),
                documentId: +text(fd, 'documentId'),
              }
            : {}),
          ...(kind === 'extra'
            ? { amount: currencyField(fd, 'amount'), ticketId: +text(fd, 'ticketId') || null }
            : {}),
        }
        await p.mutate(
          command(r.id, op),
          { revision: r.revision, changeId: v?.id, changeRevision: v?.revision, reason, change },
          'POST',
          'Operação registrada.',
        )
        p.go('contracts', r.id, 'changes')
      }}
    >
      {pause || rescind ? (
        <Field label={pause ? 'Motivo da suspensão' : 'Motivo do encerramento'}>
          <select required name="description" value={category} onChange={(e) => select(e.target.value)}>
            <option value="">Selecione</option>
            {(pause ? reasons.suspend : reasons.terminate).map((v) => (
              <option key={v}>{v}</option>
            ))}
          </select>
        </Field>
      ) : (
        !simulation && (
          <Field label="Descrição da solicitação">
            <input name="description" maxLength={1500} required defaultValue={d?.description} />
          </Field>
        )
      )}
      <Field
        label={
          rescind
            ? 'Data efetiva do encerramento'
            : kind === 'reactivate'
              ? 'Data de retorno'
              : adjust
                ? 'Data de aplicação'
                : 'Início da vigência'
        }
      >
        <input
          type="date"
          min={today}
          value={effective}
          required
          disabled={renew && r.state === 'Ativo'}
          onChange={(e) => {
            start(e.target.value)
            show(undefined)
            if (renew && draft) set({ ...draft, start: e.target.value })
          }}
        />
      </Field>
      {!simulation && (
        <Field label="Justificativa" full>
          <textarea name="reason" required maxLength={1500} defaultValue={d?.reason} rows={2} />
        </Field>
      )}
      {draft &&
        (config.data ? (
          <>
            <Title>Novas condições</Title>
            <TermsEditor
              terms={draft}
              company={r.companyId}
              set={set}
              options={config.data}
              renewing={renew}
              preserveStart
            />
          </>
        ) : (
          <div className="wide">
            <Wait {...config} />
          </div>
        ))}

      {adjust && (
        <>
          <Field label="Índice ou critério">
            <select
              value={index}
              onChange={(e) => {
                pick(e.target.value as Terms['index'])
                show(undefined)
              }}
            >
              {adjustments.map((i) => (
                <option key={i}>{i}</option>
              ))}
            </select>
          </Field>
          {index === 'Valor negociado' ? (
            <Amount
              key="negotiated"
              name="negotiated"
              label="Novo valor"
              required
              min={0.01}
              value={d?.negotiated}
              onChange={() => show(undefined)}
            />
          ) : (
            <Amount
              key="index"
              name="percent"
              label="Percentual apurado"
              required
              min={-99.99}
              max={1000}
              percent
              value={d?.percent || r.terms.indexBps}
              onChange={() => show(undefined)}
            />
          )}
          <p className="wide biz-tagline">
            Informe o percentual apurado para o período. O sistema não consulta um índice externo. A
            simulação considera a recorrência contratada e mantém os lançamentos já emitidos.
          </p>
        </>
      )}
      {pause && (
        <>
          <Field label="Previsão de retorno">
            <input type="date" name="returnDate" min={effective || today} />
          </Field>
          {can('contracts.commercial.view') && (
            <Field label="Cobrança durante a suspensão">
              <select value={mode} onChange={(e) => choose(e.target.value as typeof mode)}>
                {['Manter', 'Interromper', 'Proporcional'].map((m) => (
                  <option key={m}>{m}</option>
                ))}
              </select>
            </Field>
          )}
          <Title>Serviços mantidos durante a suspensão</Title>
          <div className="wide biz-choices">
            {r.terms.services?.map((s) => (
              <Check key={s.serviceId} name="available" value={s.serviceId} label={s.name} />
            ))}
          </div>
          <div className="wide">
            <Info>
              As cobranças já emitidas serão preservadas. O retorno depende de uma reativação autorizada.
            </Info>
          </div>
        </>
      )}
      {kind === 'reactivate' && (
        <div className="wide">
          <Check label="Confirmei a regularização das condições de suspensão" name="regularized" />
        </div>
      )}
      {kind === 'extra' && (
        <>
          {can('contracts.tickets.view') && (
            <Field label="Chamado de origem">
              <select name="ticket">
                <option value="">Sem vínculo</option>
                {p.tickets
                  .filter((t) => r.terms.units?.includes(t.unitId))
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {protocol(t.id)} · {t.title}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          {can('contracts.commercial.view', 'contracts.commercial.extra.update') && (
            <Amount name="amount" label="Valor do adicional" />
          )}
        </>
      )}
      {rescind && (
        <>
          <Field label="Data da solicitação">
            <input name="requestedOn" type="date" defaultValue={today} max={today} required />
          </Field>
          <Field label="Aviso prévio (dias)">
            <input type="number" name="noticeDays" defaultValue={0} min={0} max={3650} required />
          </Field>
          <Amount name="penalty" label="Multa rescisória" />
          {can('contracts.commercial.penalty.request') && (
            <Check label="Solicitar isenção da multa" name="waive" />
          )}
          <Evidence r={r} kind="Encerramento" />
          <div className="wide">
            <Info>
              Valores pendentes de {money(r.invoices?.reduce((a, b) => a + b.balance, 0) || 0)}. O
              encerramento exige a conferência de todos os itens do checklist.
            </Info>
          </div>
        </>
      )}
      <Field label={index === 'Outro' && adjust ? 'Critério personalizado' : 'Observações'} full>
        <textarea
          name="observations"
          required={index === 'Outro' && adjust && !simulation}
          maxLength={2000}
          defaultValue={d?.observations}
          rows={2}
        />
      </Field>
      {enableSimulation && !simulation && (
        <Button
          icon={Calculator}
          variant="secondary"
          busy={busy}
          onClick={async (e) => {
            const fd = new FormData(e.currentTarget.form!)
            work(true)
            warn('')
            try {
              await simulate(fd)
            } catch (e) {
              warn(errText(e))
            } finally {
              work(false)
            }
          }}
        >
          Simular reajuste
        </Button>
      )}
      {error && (
        <div className="wide">
          <ErrorLine error={error} />
        </div>
      )}
      {preview && <Impact data={preview} />}
    </FormModal>
  )
}
