import { useState } from 'react'
import {
  CalendarDays,
  Clock3,
  FileCheck,
  Monitor,
  Repeat2,
  Ticket,
  Users,
  WalletCards,
} from 'lucide-react'
import {
  money,
  numberFor,
  negotiatedRate,
  changeLabel,
  closure,
  type ChangeKind,
} from '../../shared/contracts.ts'
import type { Permission } from '../../shared/permissions.ts'
import { changeKeys, operationKeys } from '../../shared/commands.ts'
import type { Options, VisibleTerms, ContractView, ViewChange, Usage } from '../../shared/views.ts'
import { protocol } from '../../shared/model.ts'
import { brDate, usePortal, personName, stamp } from '../portal.tsx'
import { Button, Empty, Heading, Info, Paginate, Select, Surface } from '../ui.tsx'
import {
  InfoList,
  Wait,
  Tabs,
  SummaryCards,
  Status,
  Timeline,
  FileButton,
  useCan,
  useRemote,
  type Tab,
} from '../business/ui.tsx'
import { InvoiceTable } from '../financial/Links.tsx'
import { Forecast } from '../financial/Forecast.tsx'
import { Actions, Documents, Reviews } from './Actions.tsx'
import { percent, kindFor } from './ChangeForm.tsx'

function duration(minutes: number) {
  const v = Math.abs(minutes)
  return (
    (minutes < 0 ? '−' : '') +
    (v >= 60 ? Math.floor(v / 60) + 'h ' : '') +
    (v % 60 || !v ? (v % 60) + 'min' : '')
  )
}
function coverage(t: VisibleTerms) {
  return t.indefinite ? 'Indeterminada' : t.end ? brDate(t.end) : 'A definir'
}
function Conditions({ t, options }: { t: VisibleTerms; options: Options }) {
  const p = usePortal(),
    c = t.amount !== undefined
  return (
    <div className="term-detail">
      <InfoList
        items={[
          ['Nome', t.name],
          t.mode !== undefined && ['Modalidade', t.mode],
          !!t.typeId && [
            'Tipo de contrato',
            options.types?.find((i) => i.id === t.typeId)?.name || '#' + t.typeId,
          ],
          ['Início', brDate(t.start)],
          ['Término', coverage(t)],
          !!t.validThrough && ['Validade da proposta', brDate(t.validThrough)],
          t.renewal !== undefined && [
            'Renovação',
            t.renewal + (t.renewal === 'Sem renovação' ? '' : ' · ' + t.renewalMonths + ' meses'),
          ],
          !!t.responsibleId && ['Responsável', personName(p.person(t.responsibleId))],
          !!t.units && [
            'Unidades',
            t.units.map((id) => p.unit(id)?.name || t.unitNames?.[id]).join(', '),
          ],
          t.slaMinutes !== undefined && [
            'SLA',
            t.slaMinutes ? duration(t.slaMinutes) : 'Sem prazo definido',
          ],
          t.minutes !== undefined && [
            'Horas técnicas',
            t.minutes === null ? 'Ilimitadas' : duration(t.minutes),
          ],
          t.visits !== undefined && ['Visitas', t.visits === null ? 'Ilimitadas' : t.visits],
          !!t.description && ['Descrição', t.description],
          !!t.excluded && ['Serviços não inclusos', t.excluded],
        ]}
      />
      {c && (
        <>
          <h3>Condições comerciais</h3>
          <InfoList
            items={[
              ['Valor por cobrança', money(t.amount!)],
              ['Desconto', money(t.discount!)],
              ['Valor líquido', money(t.amount! - t.discount!)],
              ['Periodicidade', t.interval],
              ['Vencimento', t.dueDay ? 'Dia ' + t.dueDay : 'A definir'],
              !!t.firstDue && ['Primeiro vencimento', brDate(t.firstDue)],
              ['Pagamento', t.method],
              ['Multa', percent(t.penaltyBps!)],
              ['Juros', percent(t.interestBps!)],
              ['Hora adicional', money(t.extraHour!)],
              ['Visita adicional', money(t.extraVisit!)],
              ['Deslocamento', money(t.travel!)],
              ['Emergência', money(t.emergency!)],
              [
                'Reajuste',
                t.index === 'Valor negociado' ? t.index : t.index + ' · ' + percent(t.indexBps!),
              ],
              ['Data-base', t.adjustmentDate && brDate(t.adjustmentDate)],
              ['Periodicidade do reajuste', t.adjustmentMonths + ' meses'],
              !!t.criterion && ['Critério', t.criterion],
              !!t.conditions && ['Condições gerais', t.conditions],
              !!t.clauses && ['Cláusulas', t.clauses],
              !!t.internal && ['Observações internas', t.internal],
            ]}
          />
        </>
      )}
      {!!t.services?.length && (
        <>
          <h3>Serviços</h3>
          {t.services.map((v) => (
            <div className="biz-line" key={v.serviceId}>
              <div>
                <strong>{v.name}</strong>
                <small>
                  {[
                    v.quantity + ' ' + (v.unit || 'un.'),
                    v.interval,
                    v.limits,
                    v.slaMinutes ? 'SLA de ' + duration(v.slaMinutes) : '',
                    v.additional !== undefined ? 'Adicional de ' + money(v.additional) : '',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
            </div>
          ))}
        </>
      )}
      {t.assets && (
        <>
          <h3>Equipamentos cobertos</h3>
          <p className="contract-text">
            {t.assets
              .map((id) => p.asset(id)?.name || t.sharedAssets?.[id]?.name)
              .filter(Boolean)
              .join(', ') || 'Nenhum equipamento vinculado.'}
          </p>
        </>
      )}
    </div>
  )
}
function Operational({ r }: { r: ContractView }) {
  const p = usePortal(),
    can = useCan()
  const active = r.state === 'Ativo'
  return (
    <>
      {r.terms.services && (
        <Surface
          title="Serviços contratados"
          subtitle={r.terms.slaMinutes ? 'SLA geral de ' + duration(r.terms.slaMinutes) : undefined}
        >
          {r.terms.services.length ? (
            r.terms.services.map((s) => (
              <div key={s.serviceId} className="biz-line">
                <div>
                  <strong>{s.name}</strong>
                  <small>
                    {[
                      s.quantity + ' ' + (s.unit || 'un.'),
                      s.interval,
                      s.limits,
                      s.slaMinutes ? 'SLA ' + duration(s.slaMinutes) : '',
                      s.additional !== undefined ? 'Adicional ' + money(s.additional) : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </div>
                <Status
                  value={
                    active || r.available?.includes(s.serviceId)
                      ? 'Ativo'
                      : r.state === 'Suspenso'
                        ? 'Suspenso'
                        : 'Fora de operação'
                  }
                />
              </div>
            ))
          ) : (
            <Empty title="Nenhum serviço" detail="Vincule serviços do catálogo durante a elaboração." />
          )}
        </Surface>
      )}
      {(r.covered || r.uncovered) && (
        <div className="biz-grid">
          {[r.covered, r.uncovered].map(
            (ids, i) =>
              ids && (
                <Surface
                  key={i}
                  title={(i ? 'Fora da cobertura' : 'Equipamentos cobertos') + ' (' + ids.length + ')'}
                >
                  {ids.length ? (
                    ids.map((id) => {
                      const a = p.asset(id) || r.terms.sharedAssets?.[id]
                      return (
                        a && (
                          <div key={id} className="biz-line">
                            <Monitor size={18} />
                            <div>
                              <strong>{a.name}</strong>
                              <small>
                                {a.kind} · {p.unit(a.unitId)?.name || r.terms.unitNames?.[a.unitId]}
                              </small>
                            </div>
                            {can('operations.technical') && (
                              <Button variant="ghost" onClick={() => p.go('inventory', id)}>
                                Abrir ficha
                              </Button>
                            )}
                          </div>
                        )
                      )
                    })
                  ) : (
                    <p className="biz-empty">Nenhum equipamento nesta categoria.</p>
                  )}
                </Surface>
              ),
          )}
        </div>
      )}
      {(r.hours || r.visits) && (
        <div className="biz-grid">
          {r.hours && <Balance r={r} data={r.hours} time />}
          {r.visits && <Balance r={r} data={r.visits} />}
        </div>
      )}
      {r.tickets && (
        <Surface
          title="Chamados vinculados"
          tools={<Actions r={r} ops={r.actions.filter((k) => k === 'contracts.tickets.link')} />}
        >
          {r.tickets.length ? (
            r.tickets.map((t) => (
              <div className="biz-line" key={t.id}>
                <Ticket size={18} />
                <div>
                  {can('operations.technical') ? (
                    <button className="biz-link" onClick={() => p.go('tickets', t.id)}>
                      {protocol(t.id)} · {t.title}
                    </button>
                  ) : (
                    <strong>
                      {protocol(t.id)} · {t.title}
                    </strong>
                  )}
                  <small>
                    {t.status}
                    {t.serviceId
                      ? ' · ' +
                        (r.terms.services?.find((v) => v.serviceId === t.serviceId)?.name ||
                          'Serviço #' + t.serviceId)
                      : ''}
                    {t.elapsed !== undefined ? ' · ' + duration(t.elapsed) + ' decorridos' : ''}
                    {t.slaMinutes ? ' · SLA de ' + duration(t.slaMinutes) : ''}
                  </small>
                </div>
                {can('contracts.sla.view') && (
                  <Status
                    value={
                      t.met === null
                        ? 'Sem SLA'
                        : !t.met
                          ? 'Vencido'
                          : t.status === 'Resolvido'
                            ? 'Cumprido'
                            : 'No prazo'
                    }
                  />
                )}
              </div>
            ))
          ) : (
            <p className="biz-empty">Nenhum chamado vinculado.</p>
          )}
        </Surface>
      )}
    </>
  )
}
function Balance({ r, data: d, time = false }: { r: ContractView; data: Usage; time?: boolean }) {
  const p = usePortal()
  const format = (n: number | null) => (n === null ? 'Ilimitado' : time ? duration(n) : String(n))
  return (
    <Surface title={time ? 'Horas técnicas' : 'Visitas'} subtitle="Consumo no período vigente">
      <InfoList
        items={[
          ['Contratado', format(d.limit)],
          ['Utilizado', format(d.used)],
          ['Saldo', format(d.balance)],
        ]}
      />
      <div className="biz-pad">
        <Actions
          r={r}
          ops={r.actions.filter((k) => k.startsWith(time ? 'contracts.hours.' : 'contracts.visits.'))}
        />
      </div>
      <Paginate
        items={d.entries}
        limit={6}
        render={(rows) =>
          rows.map((e) => (
            <div className="biz-line" key={e.id}>
              <Clock3 size={18} />
              <div>
                <strong>
                  {format(e.qty)} · {brDate(e.day)}
                </strong>
                <small>
                  {personName(p.person(e.userId))}
                  {e.ticketId ? ' · ' + protocol(e.ticketId) : ''}
                  {e.serviceId
                    ? ' · ' +
                      (r.terms.services?.find((s) => s.serviceId === e.serviceId)?.name ||
                        'Serviço #' + e.serviceId)
                    : ''}
                  {e.detail ? ' · ' + e.detail : ''}
                </small>
              </div>
            </div>
          ))
        }
      />
    </Surface>
  )
}
function Revision({ r, v, options }: { r: ContractView; v: ViewChange; options: Options }) {
  const p = usePortal()
  const d = v.detail,
    kind = v.kind,
    a = v.previous,
    b = v.terms
  const doc = r.documents?.find((x) => x.id === v.documentId)
  const impact = kind === 'adjustments' && a?.amount !== undefined && b?.amount !== undefined
  return (
    <Surface
      title={changeLabel[kind] + ' #' + v.id}
      subtitle={personName(p.person(v.author)) + ' · ' + stamp(v.createdAt)}
      tools={<Status value={v.state} />}
    >
      <InfoList
        items={[
          ['Vigência', brDate(v.effective)],
          !!d.description && ['Descrição', d.description],
          !!d.reason && ['Justificativa', d.reason],
          !!d.observations && ['Observações', d.observations],
          !!v.signedOn && ['Formalizado em', brDate(v.signedOn)],
          !!doc && ['Comprovante', doc.name],
          !!d.returnDate && ['Previsão de retorno', brDate(d.returnDate)],
          kind === 'suspend' && !!d.mode && ['Cobrança', d.mode],
          kind === 'suspend' &&
            !!d.available && [
              'Serviços mantidos',
              d.available
                .map((id) => r.terms.services?.find((s) => s.serviceId === id)?.name)
                .join(', ') || 'Nenhum',
            ],
          kind === 'reactivate' && d.regularized && ['Regularização', 'Confirmada'],
          kind === 'terminate' && !!d.requestedOn && ['Solicitado em', brDate(d.requestedOn)],
          kind === 'terminate' && d.noticeDays !== undefined && ['Aviso prévio', d.noticeDays + ' dias'],
          kind === 'terminate' &&
            d.penalty !== undefined && [
              'Multa rescisória',
              money(d.penalty) + (d.waive ? ' · Isenção solicitada' : ''),
            ],
          kind === 'terminate' && d.pending !== undefined && ['Saldo na solicitação', money(d.pending)],
          kind === 'terminate' &&
            !!d.checklist && ['Checklist', d.checklist.length + ' de ' + closure.length + ' itens'],
          kind === 'extra' && d.amount !== undefined && ['Valor do serviço', money(d.amount)],
          !!d.ticketId && ['Chamado', protocol(d.ticketId)],
          impact && ['Índice', d.index],
          impact && ['Valor anterior', money(a.amount!)],
          impact && ['Novo valor', money(b.amount!)],
          impact && [
            'Percentual',
            percent(b.index === 'Valor negociado' ? negotiatedRate(a.amount!, b.amount!) : b.indexBps!),
          ],
        ]}
      />
      {v.previous && v.terms && ['amendments', 'renewals', 'adjustments'].includes(kind) && (
        <div className="biz-pad biz-grid">
          <details className="biz-box">
            <summary>Condições anteriores</summary>
            <Conditions t={v.previous} options={options} />
          </details>
          <details className="biz-box">
            <summary>Novas condições</summary>
            <Conditions t={v.terms} options={options} />
          </details>
        </div>
      )}
      {v.state === 'Revisão necessária' && (
        <Info>
          As condições do contrato mudaram. Confira a versão atual e abra uma nova solicitação se a
          alteração ainda for necessária.
        </Info>
      )}
      <Reviews list={v.reviews} />
      {v.actions.length > 0 && (
        <div className="biz-pad">
          <Actions r={r} v={v} ops={v.actions} />
        </div>
      )}
    </Surface>
  )
}
function Changes({ r, options, ops }: { r: ContractView; options: Options; ops: Permission[] }) {
  const [filter, set] = useState('')
  const kinds = [...new Set([...ops.map(kindFor), ...r.changes.map((v) => v.kind)])] as ChangeKind[]
  const list = r.changes.filter((v) => !filter || v.kind === filter)
  return (
    <>
      <Surface
        title="Alterações e solicitações"
        tools={
          <Select
            label="Operação"
            value={filter}
            onChange={set}
            options={[['', 'Todas as operações'], ...kinds.map((k) => [k, changeLabel[k]] as const)]}
          />
        }
      >
        {ops.length > 0 && (
          <div className="biz-line">
            <Actions r={r} ops={ops.filter((k) => !filter || kindFor(k) === filter)} />
          </div>
        )}
        {!list.length && <p className="biz-empty">Nenhuma solicitação encontrada.</p>}
      </Surface>
      <Paginate
        items={list}
        key={filter}
        limit={6}
        render={(rows) => rows.map((v) => <Revision key={v.id} r={r} v={v} options={options} />)}
      />
    </>
  )
}
function History({ r, options }: { r: ContractView; options: Options }) {
  const [view, set] = useState('')
  const periods = !!r.periods?.length
  return (
    <Surface
      title="Histórico"
      tools={
        <Select
          label="Exibir histórico"
          value={view}
          onChange={set}
          options={[
            ['', 'Linha do tempo'],
            ['versions', 'Versões'],
            ...(periods ? [['periods', 'Períodos'] as const] : []),
          ]}
        />
      }
    >
      {view === 'versions' ? (
        r.versions?.map((v, i) => (
          <details key={i} className="contract-history">
            <summary>
              Versão {v.version} · {v.state} · {stamp(v.at)}
            </summary>
            <Conditions t={v.terms} options={options} />
          </details>
        ))
      ) : view === 'periods' ? (
        r.periods?.map((v, i) => (
          <details key={i} className="contract-history">
            <summary>
              {brDate(v.start)} — {v.end ? brDate(v.end) : 'Indeterminado'}
              {v.automatic ? ' · Automático' : ''}
            </summary>
            {!!v.documentId && (
              <p className="contract-text">
                Documento · {r.documents?.find((d) => d.id === v.documentId)?.name || '#' + v.documentId}
              </p>
            )}
            <Conditions t={v.terms} options={options} />
          </details>
        ))
      ) : (
        <Timeline events={r.history || []} />
      )}
    </Surface>
  )
}
function Formal({ r }: { r: ContractView }) {
  const p = usePortal(),
    f = r.formal
  if (!f || !Object.keys(f).length) return null
  const doc = (id?: number) => r.documents?.find((d) => d.id === id)?.name
  return (
    <Surface title="Formalização">
      <InfoList
        items={[
          !!f.approvedBy && ['Aprovação comercial', personName(p.person(f.approvedBy))],
          !!f.approvedAt && ['Aprovado em', stamp(f.approvedAt)],
          !!f.generated && ['Minuta', doc(f.generated) || 'Gerada'],
          !!f.submitted && ['Encaminhado em', stamp(f.submitted)],
          !!f.signers && ['Signatários', f.signers],
          !!f.signedOn && ['Assinatura', brDate(f.signedOn)],
          !!f.documentId && ['Documento assinado', doc(f.documentId)],
          !!f.validatedBy && ['Validação', personName(p.person(f.validatedBy))],
          !!f.imported && ['Implantação', f.importReason],
          !!f.prepared && ['Cláusulas complementares', f.prepared],
        ]}
      />
    </Surface>
  )
}

function OperationSummary({
  r,
  options,
  life,
}: {
  r: ContractView
  options: Options
  life: Permission[]
}) {
  const p = usePortal(),
    can = useCan()
  const due = r.invoices?.filter((v) => v.balance > 0).sort((a, b) => a.due.localeCompare(b.due))[0]
  const proposal = r.kind === 'proposal'
  const latest =
    r.state === 'Aguardando aprovação'
      ? 'Decisões pendentes'
      : proposal
        ? 'Proposta comercial'
        : 'Gestão do contrato'
  return (
    <>
      <SummaryCards
        items={[
          [
            'Situação',
            <Status value={r.state} />,
            FileCheck,
            r.scheduled ? 'Ativação programada' : 'Versão ' + r.version,
          ],
          [
            'Início',
            brDate(r.start) || 'A definir',
            CalendarDays,
            r.startedOn ? 'Ativado em ' + brDate(r.startedOn) : undefined,
          ],
          [
            proposal ? 'Validade da proposta' : 'Fim da vigência',
            proposal ? brDate(r.terms.validThrough || '') || 'A definir' : coverage(r.terms),
            Repeat2,
            r.terms.renewal,
          ],
          ...(r.amount !== undefined
            ? [
                [
                  'Valor líquido',
                  money(r.amount - (r.discount || 0)),
                  WalletCards,
                  r.terms.interval,
                  'green',
                ] as [string, string, typeof WalletCards, string | undefined, string],
              ]
            : [
                ['Unidades', r.terms.units?.length ?? '—', Users] as [
                  string,
                  number | string,
                  typeof Users,
                ],
              ]),
        ]}
      />
      {(!!life.length || r.reviews.length > 0) && (
        <Surface title={latest} subtitle={r.published ? 'Versão disponibilizada ao cliente.' : undefined}>
          <Reviews list={r.reviews} />
          <div className="biz-line">
            <Actions r={r} ops={life} />
          </div>
        </Surface>
      )}
      {r.state === 'Aguardando assinatura' && r.formal?.signatureRequested && !r.formal.documentId && (
        <Info>
          Na aba Documentos, anexe o PDF como Assinado. Depois registre os signatários e a data da
          assinatura.
        </Info>
      )}
      {(due || r.nextAdjustment || r.sourceId || r.finishedOn) && (
        <Surface title="Acompanhamento">
          <InfoList
            items={[
              !!r.sourceId &&
                can('contracts.proposals.view') && [
                  'Proposta de origem',
                  <button className="biz-link" onClick={() => p.go('contracts', r.sourceId!, 'proposal')}>
                    {numberFor(r.sourceId!, 'proposal')}
                  </button>,
                ],
              !!due && [
                'Primeiro saldo em aberto',
                <button className="biz-link" onClick={() => p.go('financial', due.id)}>
                  {brDate(due.due)} · {money(due.balance)}
                </button>,
              ],
              !!r.nextAdjustment && ['Data-base do reajuste', brDate(r.nextAdjustment)],
              !!r.finishedOn && ['Conclusão', brDate(r.finishedOn)],
            ]}
          />
        </Surface>
      )}
      <Formal r={r} />
      <Surface title={proposal ? 'Condições propostas' : 'Condições da versão atual'}>
        <Conditions t={r.terms} options={options} />
      </Surface>
    </>
  )
}
export function Detail({ id, proposal, options }: { id: number; proposal: boolean; options: Options }) {
  const p = usePortal(),
    can = useCan()
  const source = useRemote<ContractView>((proposal ? '/proposals/' : '/contracts/') + id)
  const r = source.data
  const back = () => p.go('contracts', undefined, proposal ? 'proposals' : 'list')
  if (!r)
    return (
      <>
        <Heading title={proposal ? 'Proposta' : 'Contrato'} back={back} />
        <Wait {...source} />
      </>
    )
  const changes = r.actions.filter(
    (k) => changeKeys.includes(k) && /\.(create|request|simulate)$/.test(k),
  )
  const life = r.actions.filter((k) => !operationKeys.includes(k) && !changes.includes(k))
  const company = p.companies.find((c) => c.id === r.companyId)
  const sections: (Tab | false)[] = [
    ['summary', 'Resumo'],
    !proposal &&
      !!(r.terms.services || r.covered || r.hours || r.visits || r.tickets) && [
        'operation',
        'Atendimento e cobertura',
      ],
    (!!r.changes.length || !!changes.length) && ['changes', 'Alterações', r.changes.length],
    !!r.documents && ['documents', 'Documentos', r.documents.length],
    !!r.invoices && ['invoices', 'Financeiro', r.invoices.length],
    !!r.history && ['history', 'Histórico'],
    !!r.audit && ['audit', 'Auditoria'],
  ]
  const selected = p.route.filter?.replace(/^proposal-?/, '')
  const active = sections.some((t) => t && t[0] === selected) ? selected! : 'summary'
  return (
    <>
      <Heading
        title={r.name}
        back={back}
        subtitle={numberFor(r.id, r.kind) + ' · ' + company?.name + ' · ' + r.state}
      >
        {can('clients.view') && (
          <Button variant="secondary" onClick={() => p.go('companies', r.companyId)}>
            Ficha do cliente
          </Button>
        )}
      </Heading>
      <Tabs
        items={sections}
        active={active}
        onPick={(v) => p.go('contracts', id, (proposal ? 'proposal-' : '') + v)}
        label="Ficha contratual"
      />
      {active === 'summary' && <OperationSummary r={r} options={options} life={life} />}
      {active === 'operation' && <Operational r={r} />}
      {active === 'changes' && <Changes r={r} options={options} ops={changes} />}
      {active === 'documents' && <Documents r={r} />}
      {active === 'invoices' && r.invoices && (
        <>
          <Surface
            title="Cobranças vinculadas"
            tools={
              can('contracts.financial.export', 'financial.reports.export', 'financial.reports.view') && (
                <FileButton
                  path={'/contracts/' + id + '/financial/export'}
                  name="Cobrancas.csv"
                  label="Exportar CSV"
                />
              )
            }
          >
            <InvoiceTable rows={r.invoices} compact />
          </Surface>
          {r.forecast && <Forecast summary={r.forecast} />}
        </>
      )}
      {active === 'history' && <History r={r} options={options} />}
      {active === 'audit' && (
        <Surface title="Auditoria contratual">
          <Timeline audit events={r.audit || []} />
        </Surface>
      )}
    </>
  )
}
