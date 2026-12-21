import { money } from '../../shared/contracts.ts'
import type { FinancialStats } from '../../shared/finance.ts'
import { brDate } from '../portal.tsx'
import { Surface } from '../ui.tsx'
import './financial.css'
export function Forecast({ summary }: { summary: FinancialStats }) {
  const scale = Math.max(1, ...summary.future.map((v) => v.expected))
  return (
    <Surface title="Previsão de receitas" subtitle="Seis competências após o mês selecionado">
      <div className="finance-forecast">
        <div className="forecast-legend">
          <span>Já lançado</span>
          <span>Projetado</span>
        </div>
        {summary.future.map((f) => (
          <div
            key={f.month}
            className="forecast-row"
            title={'Lançado ' + money(f.posted) + ' · Projetado ' + money(f.projected)}
          >
            <span>{brDate(f.month)}</span>
            <div aria-hidden="true">
              <i style={{ width: (100 * f.posted) / scale + '%' }} />
              <i style={{ width: (100 * f.projected) / scale + '%' }} />
            </div>
            <strong>{money(f.expected)}</strong>
            <small>
              Lançado {money(f.posted)} · Projetado {money(f.projected)}
            </small>
          </div>
        ))}
      </div>
    </Surface>
  )
}
