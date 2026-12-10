import { textOf } from './cleaner'
import type { Row } from './reportParser'

export interface CurrencySnapshot {
  rates: Record<string, number>
  updated_at: string | null
  provider: string
}

export interface CurrencyInfo {
  target: string
  updated_at: string | null
  provider: string
}

export async function fetchUsdExchangeRates(): Promise<CurrencySnapshot> {
  const response = await fetch('https://open.er-api.com/v6/latest/USD')
  if (!response.ok) {
    throw new Error(
      'No se pudo consultar la cotización de monedas. Reintentá el análisis.',
    )
  }
  const payload = await response.json()
  if (payload.result !== 'success' || payload.base_code !== 'USD') {
    throw new Error('La respuesta del servicio de cotizaciones no es válida.')
  }
  const rates: Record<string, number> = {}
  for (const [code, value] of Object.entries(payload.rates)) {
    rates[code.toUpperCase()] = value as number
  }
  rates.USD = 1.0
  return {
    rates,
    updated_at: payload.time_last_update_utc ?? null,
    provider: 'ExchangeRate-API',
  }
}

export function addUsdConversionColumns(
  rows: Row[],
  snapshot: CurrencySnapshot,
): void {
  for (const row of rows) {
    const currency = textOf(row.currency).toUpperCase()
    if (currency === '') {
      throw new Error(
        'Hay filas sin código de moneda. Revisá la columna "Código de moneda" del reporte.',
      )
    }
    const rate = snapshot.rates[currency]
    if (rate == null || rate === 0) {
      throw new Error(
        `No hay cotización disponible para la moneda "${currency}".`,
      )
    }
    const toUsd = 1 / rate
    row.exchange_rate_to_usd = toUsd
    for (const column of ['budget', 'conversion_value', 'spend']) {
      if (column in row && typeof row[column] === 'number') {
        row[`${column}_usd`] = (row[column] as number) * toUsd
      }
    }
  }
}

export function currencyInfo(snapshot: CurrencySnapshot): CurrencyInfo {
  return { target: 'USD', updated_at: snapshot.updated_at, provider: snapshot.provider }
}
