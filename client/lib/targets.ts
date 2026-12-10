import type { Row } from './lib/reportParser'
import { calculateDerivedMetrics, type DailyPerformancePoint } from './lib/metrics'

export interface Targets {
  ctr: number | null
  cpc: number | null
  cpa: number | null
  conversion_rate: number | null
}

export interface TargetsInput {
  target_ctr_pct: number
  target_cpc: number
  target_cpa: number
  target_cvr_pct: number
}

export function buildTargets(input: TargetsInput): Targets {
  return {
    ctr: input.target_ctr_pct > 0 ? input.target_ctr_pct / 100 : null,
    cpc: input.target_cpc > 0 ? input.target_cpc : null,
    cpa: input.target_cpa > 0 ? input.target_cpa : null,
    conversion_rate: input.target_cvr_pct > 0 ? input.target_cvr_pct / 100 : null,
  }
}

export interface TargetComparisonRow {
  metric: string
  actual: string
  target: string
  deviation: string
  status: string
}

export function buildTargetsComparison(
  daily: Row[],
  targets: Targets,
): TargetComparisonRow[] {
  const withDerived = calculateDerivedMetrics(daily)
  let spend = 0
  let clicks = 0
  let impressions = 0
  let conversions = 0
  for (const row of withDerived) {
    spend += asNumber(row.spend_usd)
    clicks += asNumber(row.clicks)
    impressions += asNumber(row.impressions)
    conversions += asNumber(row.conversions)
  }
  const actuals: Record<keyof Targets, number | null> = {
    ctr: impressions > 0 ? clicks / impressions : null,
    cpc: clicks > 0 ? spend / clicks : null,
    cpa: conversions > 0 ? spend / conversions : null,
    conversion_rate: clicks > 0 ? conversions / clicks : null,
  }
  const labels: Record<keyof Targets, string> = {
    ctr: 'CTR',
    cpc: 'CPC (USD)',
    cpa: 'CPA (USD)',
    conversion_rate: 'Tasa de conversión',
  }
  const lowerIsBetter = new Set(['cpc', 'cpa'])
  const rows: TargetComparisonRow[] = []
  for (const metric of Object.keys(targets) as (keyof Targets)[]) {
    const target = targets[metric]
    if (target == null) continue
    const actual = actuals[metric]
    const isRate = metric === 'ctr' || metric === 'conversion_rate'
    const deviation =
      actual != null && target !== 0 ? (actual - target) / target : null
    let status: string
    if (deviation == null) status = '—'
    else if (Math.abs(deviation) <= 0.1) status = '🟢 En objetivo'
    else if (
      lowerIsBetter.has(metric) ? deviation < 0 : deviation > 0
    ) {
      status = '🟢 Mejor que objetivo'
    } else {
      status = '🔴 Fuera de objetivo'
    }
    rows.push({
      metric: labels[metric],
      actual:
        actual == null
          ? '—'
          : isRate
            ? formatPct(actual)
            : formatNumber(actual),
      target: isRate ? formatPct(target) : formatNumber(target),
      deviation: deviation == null ? '—' : `${(deviation * 100).toFixed(1)}%`,
      status,
    })
  }
  return rows
}

function asNumber(value: unknown): number {
  return typeof value === 'number' ? value : 0
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(2)}%`
}

function formatNumber(value: number): string {
  return value.toLocaleString('es-AR', { maximumFractionDigits: 2 })
}

export type { DailyPerformancePoint }
