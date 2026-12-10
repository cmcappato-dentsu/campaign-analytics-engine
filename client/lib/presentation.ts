import { textOf } from './cleaner'
import type { Row } from './reportParser'

export const DISPLAY_COLUMN_LABELS: Record<string, string> = {
  date: 'Fecha',
  campaign: 'Campaña',
  campaign_status: 'Estado de la campaña',
  budget: 'Presupuesto original',
  budget_usd: 'Presupuesto en USD',
  budget_name: 'Nombre del presupuesto',
  budget_type: 'Tipo de presupuesto',
  currency: 'Moneda original',
  exchange_rate_to_usd: 'Tipo de cambio a USD',
  status: 'Estado',
  status_reasons: 'Motivos del estado',
  clicks: 'Clics',
  impressions: 'Impresiones',
  conversions: 'Conversiones',
  conversion_value: 'Valor de conversiones original',
  conversion_value_usd: 'Valor de conversiones en USD',
  spend: 'Inversión original',
  spend_usd: 'Inversión en USD',
  network: 'Red publicitaria',
  bid_strategy: 'Estrategia de puja',
  impression_share: 'Cuota de impresiones',
  lost_is_rank: 'Cuota perdida por ranking',
  lost_is_budget: 'Cuota perdida por presupuesto',
  ctr: 'CTR (tasa de clics)',
  cpc: 'CPC en USD',
  cpm: 'CPM en USD',
  conversion_rate: 'Tasa de conversión',
  cpa: 'CPA en USD',
  roas: 'ROAS (retorno de inversión publicitaria)',
}

export function formatInteger(value: number | null): string {
  if (value == null) return '—'
  return value.toLocaleString('es-AR', { maximumFractionDigits: 0 })
}

export function formatDecimal(value: number | null, decimals = 2): string {
  if (value == null) return '—'
  return value.toLocaleString('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })
}

export function formatCurrency(value: number | null, currency = 'USD'): string {
  if (value == null) return '—'
  const decimals = Math.abs(value) < 10000 ? 2 : 0
  return `${currency} ${value.toLocaleString('es-AR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`
}

export function formatPercentage(value: number | null): string {
  if (value == null) return '—'
  const pct = Math.abs(value) <= 1 ? value * 100 : value
  return `${pct.toLocaleString('es-AR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })}%`
}

export function formatDate(date: Date | null): string {
  if (!date) return '—'
  const day = String(date.getUTCDate()).padStart(2, '0')
  const month = String(date.getUTCMonth() + 1).padStart(2, '0')
  return `${day}/${month}/${date.getUTCFullYear()}`
}

const INTEGER_COLUMNS = new Set(['clicks', 'impressions', 'conversions'])
const ORIGINAL_MONEY = new Set(['budget', 'conversion_value', 'spend'])
const USD_MONEY = new Set(['budget_usd', 'conversion_value_usd', 'spend_usd', 'cpc', 'cpm', 'cpa'])
const PERCENT_COLUMNS = new Set([
  'ctr',
  'conversion_rate',
  'impression_share',
  'lost_is_rank',
  'lost_is_budget',
])

export interface DisplayRow {
  [column: string]: string
}

export function toDisplayRows(rows: Row[], columns: string[]): DisplayRow[] {
  return rows.map((row) => {
    const result: DisplayRow = {}
    for (const column of columns) {
      const value = row[column]
      let text: string
      if (column === 'date') {
        text = value instanceof Date ? formatDate(value) : '—'
      } else if (INTEGER_COLUMNS.has(column)) {
        text = formatInteger(typeof value === 'number' ? value : null)
      } else if (USD_MONEY.has(column)) {
        text = formatCurrency(typeof value === 'number' ? value : null)
      } else if (ORIGINAL_MONEY.has(column)) {
        const currency =
          typeof row.currency === 'string' && row.currency.trim() !== ''
            ? row.currency.trim().toUpperCase()
            : 'USD'
        text = formatCurrency(typeof value === 'number' ? value : null, currency)
      } else if (PERCENT_COLUMNS.has(column)) {
        text = formatPercentage(typeof value === 'number' ? value : null)
      } else if (column === 'roas') {
        text = formatDecimal(typeof value === 'number' ? value : null)
      } else if (column === 'exchange_rate_to_usd') {
        text = formatDecimal(typeof value === 'number' ? value : null, 6)
      } else if (value == null || textOf(value) === '') {
        text = '—'
      } else {
        text = textOf(value)
      }
      result[column] = text
    }
    return result
  })
}

export function displayColumns(columns: string[]): { key: string; label: string }[] {
  return columns.map((column) => ({
    key: column,
    label: DISPLAY_COLUMN_LABELS[column] ?? column,
  }))
}
