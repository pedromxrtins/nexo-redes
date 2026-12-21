import { useState } from 'react'
import { Upload, Trash2 } from 'lucide-react'
import { closure, changeLabel, numberFor, reviewNames } from '../../shared/contracts.ts'
import { command, operationKeys, changeKeys } from '../../shared/commands.ts'
import { permissions, type Permission } from '../../shared/permissions.ts'
import type { DocumentInfo } from '../../shared/clients.ts'
import type { ContractView, ActionReview, Options, ViewChange } from '../../shared/views.ts'
import { dateKey, protocol } from '../../shared/model.ts'
import { usePortal, text, personName, brDate } from '../portal.tsx'
import { Button, Confirm, Empty, Field, FormModal, IconButton, Info, Surface } from '../ui.tsx'
import {
  Check,
  DocumentRow,
  FileButton,
  Title,
  Upload as FileInput,
  Wait,
  getFile,
  sendFile,
  useRemote,
  useCan,
} from '../business/ui.tsx'
import { ChangeForm, Evidence } from './ChangeForm.tsx'
import { ContractForm } from './Editor.tsx'

const names: Partial<Record<Permission, string>> = {
  'contracts.update_draft': 'Editar rascunho',
  'contracts.duplicate': 'Duplicar',
  'contracts.delete_draft': 'Excluir rascunho',
  'contracts.formalization.prepare': 'Preparar minuta',
  'contracts.formalization.generate': 'Gerar PDF do contrato',
  'contracts.proposals.export': 'Baixar proposta em PDF',
  'contracts.proposals.convert': 'Converter em contrato',
  'contracts.amendments.export': 'Baixar aditivo em PDF',
  'contracts.lifecycle.checklist': 'Checklist de encerramento',
}
const hints: Partial<Record<Permission, string>> = {
  'contracts.lifecycle.activate':
    'Os serviços entram em vigor e as cobranças previstas até hoje serão geradas.',
  'contracts.lifecycle.schedule': 'O início depende da validação dos requisitos na data programada.',
  'contracts.lifecycle.terminate.execute':
    'O encerramento interrompe novas competências e mantém documentos, chamados e contas já registradas.',
  'contracts.formalization.submit':
    'Registre o encaminhamento da minuta para assinatura externa. Entregue o PDF aos signatários pelo canal combinado.',
  'contracts.formalization.import':
    'Use o PDF já assinado de um contrato existente. A cobrança inicia na implantação ou no início futuro, sem gerar débitos retroativos.',
  'contracts.proposals.send': 'Publica a versão aprovada no portal das contas autorizadas do cliente.',
  'contracts.proposals.convert':
    'Cria um contrato aguardando assinatura com todas as condições aprovadas.',
  'contracts.delete_draft': 'O rascunho sairá da lista. A operação ficará registrada na auditoria.',
}
type Action = { r: ContractView; op: Permission; v?: ViewChange }
function title(op: Permission) {
  return names[op] || permissions[op][1]
}
function StandardForm({ r, op, v }: Action) {
  const p = usePortal(),
    can = useCan()
  const proposal = r.kind === 'proposal',
    prepare = op === 'contracts.formalization.prepare'
  const config = useRemote<Options>(prepare ? '/contracts/options' : undefined)
  const [model, choose] = useState(0)
  const sign =
    op === 'contracts.formalization.signature.register' || op === 'contracts.formalization.import'
  const usage = operationKeys.includes(op)
  const link = op === 'contracts.tickets.link'
  const checklist = op === 'contracts.lifecycle.checklist'
  const corrective = /\.(reject|return|cancel|adjust|import)$/.test(op)
  const review = (v?.reviews || r.reviews).find((a) => a.approverPermission === op)
  const reversible =
    !!review &&
    v &&
    (!['amendments', 'adjustments', 'renewals'].includes(v.kind) ||
      op.startsWith('contracts.commercial.'))
  const [reject, setReject] = useState(false)
  const tickets = link
    ? p.tickets.filter((t) => r.terms.units?.includes(t.unitId) && !r.tickets?.some((i) => i.id === t.id))
    : r.tickets || []
  const label = title(op)
  const documentKind = v ? changeLabel[v.kind] : 'Assinado'
  const proof = sign || op.endsWith('.sign')
  return (
    <FormModal
      title={label}
      description={numberFor(r.id, r.kind) + ' · ' + (v ? changeLabel[v.kind] + ' #' + v.id : r.name)}
      wide={checklist || prepare}
      submit={reject ? 'Reprovar solicitação' : label}
      danger={(corrective && !usage && !sign) || reject || op === 'contracts.delete_draft'}
      disabled={prepare && !config.data}
      onSave={async (fd) => {
        const data = {
          revision: r.revision,
          reason: text(fd, 'reason'),
          changeId: v?.id,
          changeRevision: v?.revision,
          ...(proof ? { documentId: +text(fd, 'documentId'), signedOn: text(fd, 'signedOn') } : {}),
          ...(sign ? { signers: text(fd, 'signers') } : {}),
          ...(prepare ? { modelId: model || undefined, clauses: text(fd, 'clauses') } : {}),
          ...(usage
            ? {
                ticketId: +text(fd, 'ticketId') || undefined,
                serviceId: +text(fd, 'serviceId') || undefined,
              }
            : {}),
          ...(usage && !link ? { qty: +text(fd, 'qty'), date: text(fd, 'day') } : {}),
          ...(checklist ? { checklist: fd.getAll('check').map(Number) } : {}),
          ...(reject ? { reject: true } : {}),
        }
        const result = await p.mutate(command(r.id, op, proposal), data, 'POST', 'Operação registrada.')
        if (op === 'contracts.delete_draft') p.go('contracts', undefined, 'list')
        else if (op === 'contracts.duplicate' || op === 'contracts.proposals.convert')
          p.go('contracts', result.id)
      }}
    >
      {hints[op] && (
        <div className="wide">
          <Info>{hints[op]}</Info>
        </div>
      )}
      {prepare &&
        (!config.data ? (
          <div className="wide">
            <Wait {...config} />
          </div>
        ) : (
          <>
            <Field label="Modelo do contrato" full>
              <select value={model} onChange={(e) => choose(+e.target.value)}>
                <option value={0}>Somente condições do contrato</option>
                {config.data.templates
                  ?.filter((v) => v.active)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </Field>
            {!!model && (
              <p className="wide contract-text">
                {config.data.templates?.find((v) => v.id === model)?.description}
              </p>
            )}
            <Field label="Cláusulas complementares" full>
              <textarea name="clauses" rows={5} maxLength={6000} />
            </Field>
          </>
        ))}
      {proof && (
        <>
          <Evidence r={r} kind={documentKind} />
          <Field full label="Data de assinatura">
            <input type="date" required name="signedOn" defaultValue={dateKey()} max={dateKey()} />
          </Field>
          {sign && (
            <Field label="Responsáveis pela assinatura" full>
              <textarea name="signers" rows={2} required maxLength={500} />
            </Field>
          )}
        </>
      )}
      {usage && (
        <>
          {!link && (
            <>
              <Field label={op.includes('hours') ? 'Tempo (minutos)' : 'Quantidade de visitas'}>
                <input
                  name="qty"
                  type="number"
                  min={op.endsWith('.adjust') ? -1000000 : 1}
                  max={1000000}
                  required
                />
              </Field>
              <Field label="Data do atendimento">
                <input
                  type="date"
                  name="day"
                  defaultValue={dateKey()}
                  required
                  min={r.start}
                  max={dateKey()}
                />
              </Field>
              {op.endsWith('.adjust') && (
                <p className="wide biz-tagline">
                  Um valor negativo reduz o consumo. Um valor positivo acrescenta consumo.
                </p>
              )}
            </>
          )}
          {r.terms.services && (
            <Field label="Serviço contratado" full>
              <select name="serviceId" required={r.state === 'Suspenso'}>
                <option value="">
                  {r.state === 'Suspenso'
                    ? 'Escolha um serviço mantido'
                    : 'Condições gerais ou serviço do chamado'}
                </option>
                {r.terms.services
                  .filter((v) => r.state !== 'Suspenso' || r.available?.includes(v.serviceId))
                  .map((v) => (
                    <option key={v.serviceId} value={v.serviceId}>
                      {v.name}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          {can('contracts.tickets.view') && (
            <Field label="Chamado" full>
              <select name="ticketId" required={link}>
                <option value="">{link ? 'Escolha um chamado' : 'Sem vínculo'}</option>
                {tickets.map((t) => (
                  <option value={t.id} key={t.id}>
                    {protocol(t.id)} · {t.title}
                  </option>
                ))}
              </select>
            </Field>
          )}
        </>
      )}
      {checklist && (
        <>
          <Title>Conferência do encerramento</Title>
          <p className="wide biz-tagline">
            Registre apenas as tarefas já realizadas ou verificadas como dispensadas. A conclusão depende
            de todos os itens.
          </p>
          {closure.map((item, i) => (
            <div className="wide" key={item}>
              <Check name="check" label={item} initial={v?.detail.checklist?.includes(i)} value={i} />
            </div>
          ))}
        </>
      )}
      {reversible && (
        <div className="wide">
          <Check label="Reprovar em vez de aprovar" checked={reject} onChange={setReject} />
        </div>
      )}
      <Field label="Justificativa" full>
        <textarea
          name="reason"
          rows={2}
          minLength={op === 'contracts.formalization.import' ? 4 : undefined}
          required={corrective || review?.justification || reject}
          maxLength={1500}
        />
      </Field>
    </FormModal>
  )
}

export function Actions({ r, v, ops }: { r: ContractView; v?: ViewChange; ops: Permission[] }) {
  const p = usePortal()
  function open(op: Permission) {
    if (
      ['contracts.proposals.update', 'contracts.proposals.version', 'contracts.update_draft'].includes(op)
    )
      p.show(
        <ContractForm record={r} proposal={r.kind === 'proposal'} version={op.endsWith('.version')} />,
      )
    else if (changeKeys.includes(op) && /\.(create|request|simulate|update)$/.test(op))
      p.show(<ChangeForm r={r} op={op} existing={v} />)
    else p.show(<StandardForm r={r} op={op} v={v} />)
  }
  return (
    <div className="biz-actions">
      {ops.map((op, i) => {
        const pdf = op.endsWith('.export') || op === 'contracts.formalization.generate'
        const negative = /\.(cancel|delete_draft|reject|return)$/.test(op)
        const pending = v && v.effective > dateKey() && /\.(apply|execute)$/.test(op)
        return pdf ? (
          <FileButton
            key={op}
            path={command(r.id, op, r.kind === 'proposal')}
            body={{ revision: r.revision, changeId: v?.id, changeRevision: v?.revision }}
            name=""
            label={title(op)}
            after={op.endsWith('.generate') ? p.reload : undefined}
          />
        ) : (
          <Button
            key={op}
            disabled={!!pending}
            variant={negative ? 'quiet' : i === 0 && ops.length > 1 ? 'primary' : 'secondary'}
            onClick={() => open(op)}
          >
            {title(op)}
            {pending ? ' em ' + brDate(v.effective) : ''}
          </Button>
        )
      })}
    </div>
  )
}
export function Reviews({ list }: { list: ActionReview[] }) {
  const p = usePortal()
  if (!list.length) return null
  return (
    <div className="contract-reviews">
      {list.map((v) => (
        <div key={v.id}>
          <strong>{reviewNames[v.category]}</strong>
          <span>
            {v.mode} · {v.votes.length} de {v.count} aprovações ·{' '}
            {v.allowed ? 'Você pode decidir' : 'Aguardando responsável'}
          </span>
          <small>
            Solicitação de {personName(p.person(v.requester))}
            {v.justification ? ' · Justificativa obrigatória' : ''}
          </small>
        </div>
      ))}
    </div>
  )
}
function FileForm({ r, prior }: { r: ContractView; prior?: DocumentInfo }) {
  const p = usePortal(),
    can = useCan()
  const kinds = can('contracts.commercial.view')
    ? ['Assinado', 'Anexo', 'Aditivo', 'Renovação', 'Encerramento', 'Operacional']
    : ['Operacional']
  const [kind, choose] = useState(
    prior?.kind ||
      (r.state === 'Aguardando assinatura' ? kinds[0] : kinds.includes('Anexo') ? 'Anexo' : kinds[0]),
  )
  const [confidential, lock] = useState(!!prior?.confidential),
    [shared, share] = useState(!!prior?.shared)
  return (
    <FormModal
      title={prior ? 'Nova versão do documento' : 'Anexar documento'}
      description={prior ? prior.name : r.name}
      submit="Salvar documento"
      onSave={async (fd) => {
        const file = getFile(fd)
        if (!file) throw new Error('Selecione o documento.')
        const path = '/contracts/' + r.id + '/documents' + (prior ? '/' + prior.id + '/versions' : '')
        await sendFile(
          path,
          file,
          '&kind=' +
            encodeURIComponent(kind) +
            '&shared=' +
            Number(shared) +
            '&confidential=' +
            Number(confidential),
        )
        await p.reload()
        p.toast('Documento salvo.')
      }}
    >
      <Field label="Tipo de documento" full>
        <select disabled={!!prior} value={kind} onChange={(e) => choose(e.target.value)}>
          {kinds.map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </Field>
      <FileInput
        accept={kind === 'Assinado' ? '.pdf' : undefined}
        hint={kind === 'Assinado' ? 'PDF assinado de até 5 MB.' : undefined}
      />
      {can('contracts.documents.confidential.view') && (
        <Check
          label="Confidencial"
          disabled={shared || !!prior?.confidential}
          checked={confidential}
          onChange={lock}
        />
      )}
      <Check
        label="Disponibilizar no portal do cliente"
        disabled={confidential}
        checked={shared}
        onChange={share}
      />
      <p className="wide biz-tagline">
        O cliente só pode consultar arquivos compartilhados de um contrato formalizado. Documentos
        protegidos mantêm a versão anterior.
      </p>
    </FormModal>
  )
}
export function Documents({ r }: { r: ContractView }) {
  const p = usePortal(),
    can = useCan()
  const base = '/contracts/' + r.id + '/documents/'
  return (
    <Surface
      title="Documentos do contrato"
      tools={
        can('contracts.documents.upload') && (
          <Button icon={Upload} onClick={() => p.show(<FileForm r={r} />)}>
            Anexar documento
          </Button>
        )
      }
    >
      {r.documents?.length ? (
        r.documents.map((d) => {
          const next = r.documents?.some((v) => v.priorId === d.id)
          const path = base + d.id
          return (
            <DocumentRow key={d.id} item={d}>
              {can('contracts.documents.view') && (
                <FileButton label="Visualizar" preview name={d.name} path={path + '/view'} />
              )}
              {can('contracts.documents.download') && (
                <FileButton name={d.name} path={path + '/download'} />
              )}
              {!next &&
                d.kind !== 'Minuta' &&
                can('contracts.documents.version', 'contracts.documents.view') && (
                  <Button variant="ghost" onClick={() => p.show(<FileForm prior={d} r={r} />)}>
                    Nova versão
                  </Button>
                )}
              {!d.locked &&
                !r.formal?.validatedBy &&
                !next &&
                can('contracts.documents.delete_draft', 'contracts.documents.view') && (
                  <IconButton
                    icon={Trash2}
                    label={'Excluir ' + d.name}
                    onClick={() =>
                      p.show(
                        <Confirm
                          title="Excluir anexo de rascunho"
                          description={d.name}
                          submit="Excluir anexo"
                          danger
                          onSave={() => p.mutate(path, undefined, 'DELETE', 'Anexo removido.')}
                        />,
                      )
                    }
                  />
                )}
            </DocumentRow>
          )
        })
      ) : (
        <Empty
          title="Nenhum documento disponível"
          detail={
            can('contracts.documents.upload')
              ? 'Anexe o PDF assinado ou os comprovantes das operações.'
              : 'Os arquivos liberados aparecem aqui.'
          }
        />
      )}
    </Surface>
  )
}
