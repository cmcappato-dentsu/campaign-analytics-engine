import type { Row } from './reportParser'

export type Num = number | null

export interface DerivedRow extends Row {
  ctr?: Num
  cpc?: Num
  cpm?: Num
  conversion_rate?: Num
  cpa?: Num
  roas?: Num
}

function spendColumn(row: Row): string {
  return 'spend_usd' in row ? 'spend_usd' : 'spend'
}

function valueColumn(row: Row): string | null {
  if ('conversion_value_usd' in row) return 'conversion_value_usd'
  if ('conversion_value' in row) return 'conversion_value'
  return null
}

function num(row: Row, column: string): number | null {
  const value = row[column]
  return typeof value === 'number' ? value : null
}

export function calculateDerivedMetrics<T extends Row>(rows: T[]): T[] {
  for (const row of rows) {
    const spend = num(row, spendColumn(row))
    const clicks = num(row, 'clicks')
    const impressions = num(row, 'impressions')
    const conversions = num(row, 'conversions')
    const valueColumn_ = valueColumn(row)
    const convValue = valueColumn_ ? num(row, valueColumn_) : null

    const derived = row as DerivedRow
    derived.ctr = impressions && impressions > 0 && clicks != null ? clicks / impressions : null
    derived.cpc = clicks && clicks > 0 && spend != null ? spend / clicks : null
    derived.cpm = impressions && impressions > 0 && spend != null ? (spend / impressions) * 1000 : null
    derived.conversion_rate = clicks && clicks > 0 && conversions != null ? conversions / clicks : null
    derived.cpa = conversions && conversions > 0 && spend != null ? spend / conversions : null
    derived.roas = spend && spend > 0 && convValue != null ? convValue / spend : null
  }
  return rows
}

const SUM_COLUMNS = ['clicks', 'impressions', 'conversions'] as const

export function aggregateByCampaign(daily: Row[]): Row[] {
  const groups = new Map<string, Row[]>()
  for (const row of daily) {
    const key = String(row.campaign ?? '')
    const bucket = groups.get(key)
    if (bucket) bucket.push(row)
    else groups.set(key, [row])
  }

  const aggregated: Row[] = []
  for (const [campaign, rows] of groups) {
    const row: Row = { campaign }
    for (const column of SUM_COLUMNS) {
      row[column] = rows.reduce((sum, r) => sum + (num(r, column) ?? 0), 0)
    }
    for (const column of ['spend_usd', 'conversion_value_usd', 'spend', 'conversion_value']) {
      if (rows.some((r) => column in r)) {
        row[column] = rows.reduce((sum, r) => sum + (num(r, column) ?? 0), 0)
      }
    }
    const first = rows[0]
    for (const column of ['currency', 'campaign_status', 'network', 'bid_strategy']) {
      if (column in first) row[column] = first[column]
    }
    aggregated.push(row)
  }
  return calculateDerivedMetrics(aggregated)
}

export interface DailyPerformancePoint {
  date: Date
  spend_usd: number
  clicks: number
  impressions: number
  conversions: number
  ctr: number | null
  cpa: number | null
}

export function buildDailyPerformance(daily: Row[]): DailyPerformancePoint[] {
  const groups = new Map<number, Row[]>()
  for (const row of daily) {
    const date = row.date
    if (!(date instanceof Date)) continue
    const key = date.getTime()
    const bucket = groups.get(key)
    if (bucket) bucket.push(row)
    else groups.set(key, [row])
  }
  const points: DailyPerformancePoint[] = []
  for (const [key, rows] of [...groups.entries()].sort((a, b) => a[0] - b[0])) {
    const spend = rows.reduce((sum, r) => sum + (num(r, 'spend_usd') ?? 0), 0)
    const clicks = rows.reduce((sum, r) => sum + (num(r, 'clicks') ?? 0), 0)
    const impressions = rows.reduce((sum, r) => sum + (num(r, 'impressions') ?? 0), 0)
    const conversions = rows.reduce((sum, r) => sum + (num(r, 'conversions') ?? 0), 0)
    points.push({
      date: new Date(key),
      spend_usd: spend,
      clicks,
      impressions,
      conversions,
      ctr: impressions > 0 ? clicks / impressions : null,
      cpa: conversions > 0 ? spend / conversions : null,
    })
  }
  return points
}

export function topCampaignsBySpend(campaign: Row[], limit = 10): Row[] {
  return [...campaign]
    .sort((a, b) => (num(b, 'spend_usd') ?? 0) - (num(a, 'spend_usd') ?? 0))
    .slice(0, limit)
}

export function buildCampaignPareto(campaign: Row[]): (Row & {
  campaign_rank: number
  investment_share: number
  cumulative_investment_share: number
  cumulative_conversion_share: number
})[] {
  const sorted = [...campaign].sort(
    (a, b) => (num(b, 'spend_usd') ?? 0) - (num(a, 'spend_usd') ?? 0),
  )
  const totalSpend = sorted.reduce((sum, r) => sum + (num(r, 'spend_usd') ?? 0), 0)
  const totalConversions = sorted.reduce((sum, r) => sum + (num(r, 'conversions') ?? 0), 0)
  let cumSpend = 0
  let cumConversions = 0
  return sorted.map((row, index) => {
    const spend = num(row, 'spend_usd') ?? 0
    const conversions = num(row, 'conversions') ?? 0
    cumSpend += spend
    cumConversions += conversions
    return {
      ...row,
      campaign_rank: index + 1,
      investment_share: totalSpend > 0 ? spend / totalSpend : 0,
      cumulative_investment_share: totalSpend > 0 ? cumSpend / totalSpend : 0,
      cumulative_conversion_share: totalConversions > 0 ? cumConversions / totalConversions : 0,
    }
  })
}
