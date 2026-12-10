import { canonicalizeGrid } from './headerDetection'
import { cleanReport } from './cleaner'
import {
  addUsdConversionColumns,
  currencyInfo,
  fetchUsdExchangeRates,
  type CurrencyInfo,
} from './currency'
import { aggregateByCampaign, calculateDerivedMetrics } from './metrics'
import { parseReportToGrid, rewrapSingleFieldRows } from './reportParser'
import type { CellValue, Row } from './reportParser'

export interface PipelineResult {
  daily: Row[]
  campaign: Row[]
  currency: CurrencyInfo
}

export async function runIngestionPipeline(
  buffer: ArrayBuffer,
  fileName: string,
): Promise<PipelineResult> {
  let grid = parseReportToGrid(buffer, fileName)
  grid = rewrapSingleFieldRows(grid)
  const rows = canonicalizeGrid(grid)
  const cleaned = cleanReport(rows)
  if (cleaned.length === 0) {
    throw new Error(
      'El archivo no tiene filas válidas después de la limpieza. Verificá el contenido del reporte.',
    )
  }
  const snapshot = await fetchUsdExchangeRates()
  addUsdConversionColumns(cleaned, snapshot)

  const daily = calculateDerivedMetrics(cleaned)
  const campaign = calculateDerivedMetrics(aggregateByCampaign(daily))
  return { daily, campaign, currency: currencyInfo(snapshot) }
}
