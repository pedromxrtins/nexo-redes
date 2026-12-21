import { useState } from 'react'
import { dateKey, protocol } from '../../shared/model.ts'
import { daysAfter, money, numberFor, priceLabels, type Prices } from '../../shared/contracts.ts'
import { modes, type Receivable, type Receipt, type Connected } from '../../shared/finance.ts'
import { text, errText, usePortal } from '../portal.tsx'
import { Button, Field, FormModal, Info } from '../ui.tsx'
import {
  Amount,
  Check,
  ChooseCompany,
  Title,
  Wait,
  Upload,
  currencyField,
  sendFile,
  getFile,
  useRemote,
  useCan,
} from '../business/ui.tsx'
import { invoiceCode } from './Links.tsx'

type Options = {
  contracts: Connected[]
  services: { id: number; name: string }[]
  spot: { companyId: number; conditions: Prices }[]
}
export function Method({ value }: { value?: string }) {
  return (
    <Field label="Forma de pagamento">
      <input
        name="method"
        list="payment-methods"
        defaultValue={value}
        required
        minLength={2}
        maxLength={80}
        placeholder="PIX, boleto, cartão…"
      />
      <datalist id="payment-methods">
        {modes.map((v) => (
          <option key={v}>{v}</option>
        ))}
      </datalist>
    </Field>
  )
}
function Calculator({ price, apply }: { price: Prices; apply: (value: number) => void }) {
  const [items, set] = useState<Partial<Record<keyof typeof priceLabels, number>>>({})
  const keys = (Object.keys(priceLabels) as (keyof typeof priceLabels)[]).filter((k) => k !== 'minimum')
  const sum = keys.reduce((n, k) => n + Math.round(price[k] * (items[k] || 0)), 0)
  const total = Math.max(sum, price.minimum)
  return (
    <details className="wide biz-box">
      <summary>Calcular com a tabela avulsa · mínimo {money(price.minimum)}</summary>
      <div className="fields">
        {keys.map((k) => (
          <Field label={priceLabels[k] + ' · ' + money(price[k])} key={k}>
            <input
              type="number"
              min={0}
              max={100000}
              step="0.01"
              placeholder="Quantidade"
              onChange={(e) => set({ ...items, [k]: +e.target.value })}
            />
          </Field>
        ))}
        <Button variant="secondary" disabled={!total} onClick={() => apply(total)}>
          Usar {money(total)}
        </Button>
      </div>
    </details>
  )
}
export function InvoiceForm({ initial, client = 0 }: { initial?: Receivable; client?: number }) {
  const p = usePortal(),
    can = useCan(),
    r = useRemote<Options>('/financial')
  const [id, choose] = useState(initial?.companyId || client)
  const [contract, link] = useState(initial?.contractId || 0)
  const [issued, issue] = useState(initial?.issued || dateKey())
  const [price, apply] = useState({ value: initial?.original || 0, key: 0 })
  const origin = r.data?.contracts.filter((v) => v.companyId === id) || []
  const connected = origin.find((v) => v.id === contract)
  const tickets = p.tickets.filter(
    (v) => p.company(v.unitId)?.id === id && (!connected || connected.units.includes(v.unitId)),
  )
  const spot = !contract ? r.data?.spot.find((v) => v.companyId === id)?.conditions : undefined
  const dates =
    issued && issued.length === 10 && !Number.isNaN(Date.parse(issued))
      ? daysAfter(issued, spot?.days || 0)
      : ''
  return (
    <FormModal
      title={initial ? 'Editar cobrança' : 'Nova cobrança'}
      description="Lançamento manual em contas a receber"
      submit={initial ? 'Salvar cobrança' : 'Criar cobrança'}
      wide
      disabled={!r.data || !id}
      onSave={async (fd) => {
        const values = {
          companyId: id,
          contractId: contract || null,
          serviceId: +text(fd, 'service') || null,
          ticketId: +text(fd, 'ticket') || null,
          description: text(fd, 'description'),
          competence: text(fd, 'competence'),
          issued,
          due: text(fd, 'due'),
          original: currencyField(fd, 'original'),
          addition: currencyField(fd, 'addition'),
          method: text(fd, 'method'),
          notes: text(fd, 'notes'),
          approved: fd.has('approved'),
          revision: initial?.revision,
        }
        const result = await p.mutate(
          '/financial/receivables' + (initial ? '/' + initial.id : ''),
          values,
          initial ? 'PUT' : 'POST',
          'Cobrança salva.',
        )
        if (can('financial.receivables.view')) p.go('financial', result.id)
      }}
    >
      <ChooseCompany
        value={id}
        disabled={!!initial}
        set={(v) => {
          if (id !== v) {
            choose(v)
            link(0)
            apply({ key: price.key + 1, value: 0 })
          }
        }}
      />
      {!r.data ? (
        <div className="wide">
          <Wait {...r} />
        </div>
      ) : (
        <>
          <Field label="Contrato de origem">
            <select value={contract} onChange={(e) => link(+e.target.value)}>
              <option value={0}>Atendimento avulso</option>
              {origin.map((v) => (
                <option key={v.id} value={v.id}>
                  {numberFor(v.id)} · {v.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Chamado">
            <select name="ticket" key={id + '-' + contract} defaultValue={initial?.ticketId || 0}>
              <option value={0}>Sem vínculo</option>
              {tickets.map((v) => (
                <option value={v.id} key={v.id}>
                  {protocol(v.id)} · {v.title}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Serviço">
            <select name="service" defaultValue={initial?.serviceId || 0}>
              <option value={0}>Sem vínculo</option>
              {r.data.services.map((v) => (
                <option value={v.id} key={v.id}>
                  {v.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Descrição da cobrança">
            <input
              name="description"
              required
              minLength={2}
              maxLength={250}
              defaultValue={initial?.description}
            />
          </Field>
          {spot && (
            <Calculator price={spot} key={id} apply={(value) => apply({ key: price.key + 1, value })} />
          )}
          <Field label="Competência">
            <input
              type="month"
              name="competence"
              required
              defaultValue={initial?.competence || dateKey().slice(0, 7)}
            />
          </Field>
          <Field label="Emissão">
            <input type="date" value={issued} required onChange={(e) => issue(e.target.value)} />
          </Field>
          <Field label="Vencimento">
            <input
              type="date"
              name="due"
              required
              min={issued}
              key={issued + '-' + id + '-' + contract}
              defaultValue={initial && initial.issued === issued ? initial.due : dates}
            />
          </Field>
          <Method key={id + '-' + contract} value={initial?.method || spot?.method} />
          <Amount
            name="original"
            label="Valor original"
            min={0.01}
            key={price.key}
            required
            value={price.value}
          />
          <Amount name="addition" label="Acréscimos" value={initial?.addition} />
          {!contract && (
            <div className="wide">
              <Check
                name="approved"
                label={
                  spot?.priorApproval
                    ? 'Aprovação prévia do cliente confirmada (obrigatória)'
                    : 'O cliente aprovou o atendimento previamente'
                }
              />
            </div>
          )}
          <Field label="Observações" full>
            <textarea name="notes" maxLength={2000} rows={2} defaultValue={initial?.notes} />
          </Field>
        </>
      )}
    </FormModal>
  )
}

export function PaymentForm({ invoice: r }: { invoice: Receivable }) {
  const p = usePortal(),
    can = useCan()
  return (
    <FormModal
      title="Registrar recebimento"
      description={invoiceCode(r.id) + ' · saldo de ' + money(r.balance)}
      submit="Confirmar recebimento"
      onSave={async (fd) => {
        const file = getFile(fd)
        const result = await p.mutate(
          '/financial/receivables/' + r.id + '/receipts',
          {
            day: text(fd, 'day'),
            cents: currencyField(fd, 'amount'),
            method: text(fd, 'method'),
            notes: text(fd, 'notes'),
            revision: r.revision,
          },
          'POST',
          'Recebimento registrado.',
        )
        if (file)
          try {
            await sendFile('/financial/receipts/' + result.id + '/proof', file)
            await p.reload()
          } catch (e) {
            p.toast('O recebimento foi salvo. Anexe o comprovante na ficha. ' + errText(e), true)
          }
      }}
    >
      <Field label="Data do pagamento">
        <input type="date" name="day" required defaultValue={dateKey()} min={r.issued} max={dateKey()} />
      </Field>
      <Amount
        name="amount"
        label="Valor recebido"
        value={r.balance}
        min={0.01}
        max={r.balance / 100}
        required
      />
      <div className="wide">
        <Method value={r.method} />
      </div>
      <Field label="Observações" full>
        <textarea name="notes" rows={2} maxLength={1000} />
      </Field>
      {can('financial.receipts.proof', 'financial.receipts.view') && (
        <Upload label="Comprovante" required={false} />
      )}
      <div className="wide">
        <Info>Informe o valor efetivamente recebido. Pagamentos parciais mantêm o saldo em aberto.</Info>
      </div>
    </FormModal>
  )
}
export function ProofForm({ receipt: r }: { receipt: Receipt }) {
  const p = usePortal()
  return (
    <FormModal
      title="Anexar comprovante"
      description={invoiceCode(r.receivableId) + ' · ' + money(r.cents)}
      submit="Salvar comprovante"
      onSave={async (fd) => {
        const file = getFile(fd)
        if (!file) throw new Error('Selecione um comprovante.')
        await sendFile('/financial/receipts/' + r.id + '/proof', file)
        await p.reload()
        p.toast('Comprovante anexado.')
      }}
    >
      <Upload />
    </FormModal>
  )
}
export function Correction({
  invoice: r,
  receipt,
  action,
}: {
  invoice: Receivable
  receipt?: Receipt
  action: 'reverse' | 'cancel' | 'request' | 'approve' | 'reject'
}) {
  const p = usePortal()
  const title = {
    reverse: 'Estornar recebimento',
    cancel: 'Cancelar cobrança',
    request: 'Solicitar desconto',
    approve: 'Aprovar desconto',
    reject: 'Reprovar desconto',
  }[action]
  const decision = action === 'approve' || action === 'reject'
  const path = receipt
    ? '/financial/receipts/' + receipt.id + '/reverse'
    : '/financial/receivables/' +
      r.id +
      (action === 'cancel' ? '/cancel' : '/discounts' + (decision ? '/decision' : ''))
  return (
    <FormModal
      title={title}
      submit={title}
      description={invoiceCode(r.id) + ' · ' + r.description}
      danger={['reverse', 'reject', 'cancel'].includes(action)}
      onSave={async (fd) => {
        const result = await p.mutate(
          path,
          {
            reason: text(fd, 'reason'),
            revision: r.revision,
            ...(action === 'request'
              ? { cents: currencyField(fd, 'amount') }
              : decision
                ? { reject: action === 'reject' }
                : {}),
          },
          'POST',
        )
        p.toast(
          decision && !result.done
            ? 'Voto registrado. Aguardando as próximas aprovações.'
            : 'Operação registrada.',
        )
      }}
    >
      {action === 'request' && (
        <div className="wide">
          <Amount name="amount" label="Desconto" min={0.01} max={r.balance / 100} required />
        </div>
      )}
      {decision && r.pendingDiscount && (
        <div className="wide">
          <Title>Solicitação de {money(r.pendingDiscount.cents)}</Title>
          <p className="biz-tagline">{r.pendingDiscount.reason}</p>
        </div>
      )}
      {receipt && (
        <div className="wide">
          <Info>
            O valor de {money(receipt.cents)} voltará ao saldo da cobrança. O histórico será preservado.
          </Info>
        </div>
      )}
      <Field label="Justificativa" full>
        <textarea name="reason" maxLength={1000} minLength={3} required={!decision} rows={3} />
      </Field>
    </FormModal>
  )
}
