import { textOf } from './cleaner'
import type { Row } from './reportParser'
import type { Num } from './metrics'

export interface BenchmarkRow {
  campaign: string
  metric: string
  benchmark_value: number
  periods_used: number
}

export interface PersistenceRow {
  campaign: string
  date: Date | null
  metric: string
  condition_met: boolean
  variation: number
}

const BENCHMARK_METRICS = ['ctr', 'cpc', 'cpa', 'impression_share', 'conversions', 'conversion_rate']
const PERSISTENCE_METRICS = [
  'ctr',
  'cpc',
  'cpa',
  'impression_share',
  'conversions',
  'conversion_rate',
  'lost_is_budget',
  'top_impression_share',
]

function num(row: Row, column: string): Num {
  const value = row[column]
  return typeof value === 'number' ? value : null
}

export function calculateBenchmark(daily: Row[], window = 4): BenchmarkRow[] {
  const byCampaign = new Map<string, Row[]>()
  for (const row of daily) {
    const key = textOf(row.campaign)
    const bucket = byCampaign.get(key) ?? []
    bucket.push(row)
    byCampaign.set(key, bucket)
  }

  const benchmark: BenchmarkRow[] = []
  for (const [campaign, rows] of byCampaign) {
    const sorted = [...rows].sort((a, b) => {
      const da = a.date instanceof Date ? a.date.getTime() : 0
      const db = b.date instanceof Date ? b.date.getTime() : 0
      return da - db
    })
    for (const metric of BENCHMARK_METRICS) {
      const values = sorted
        .map((row) => num(row, metric))
        .filter((value): value is number => value != null)
      if (values.length === 0) continue
      const last = values.slice(-window)
      benchmark.push({
        campaign,
        metric,
        benchmark_value: last.reduce((sum, v) => sum + v, 0) / last.length,
        periods_used: last.length,
      })
    }
  }
  return benchmark
}

function conditionFor(metric: string, variation: number, bench: number, current: number): boolean {
  switch (metric) {
    case 'ctr':
      return Math.abs(variation) > 0.10
    case 'cpc':
    case 'cpa':
      return variation > (metric === 'cpc' ? 0.25 : 0.30)
    case 'conversions':
    case 'conversion_rate':
      return variation < -0.30
    case 'impression_share':
      return bench - current > 0.10
    default:
      return false
  }
}

export function buildPersistenceTracker(
  daily: Row[],
  benchmark: BenchmarkRow[] | null,
): PersistenceRow[] | null {
  if (!benchmark || benchmark.length === 0) return null
  const benchByKey = new Map<string, number>()
  for (const row of benchmark) {
    benchByKey.set(`${row.campaign}::${row.metric}`, row.benchmark_value)
  }

  const persistence: PersistenceRow[] = []
  for (const row of daily) {
    const campaign = textOf(row.campaign)
    const date = row.date instanceof Date ? row.date : null
    for (const metric of PERSISTENCE_METRICS) {
      const current = num(row, metric)
      const bench = benchByKey.get(`${campaign}::${metric}`)
      if (current == null || bench == null || bench === 0) continue
      const variation = (current - bench) / bench
      persistence.push({
        campaign,
        date,
        metric,
        condition_met: conditionFor(metric, variation, bench, current),
        variation,
      })
    }
  }
  return persistence
}
