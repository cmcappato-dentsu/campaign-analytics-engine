import { textOf } from './cleaner'
import type { Row } from './reportParser'
import type { Num } from './metrics'

export interface EligibilityRow {
  campaign: string
  eligibility_status: string
  eligibility_reason: string
  is_eligible: boolean
  active_days: number
}

export interface EligibilitySummary {
  total_campaigns: number
  eligible: number
  insufficient_volume: number
  insufficient_history: number
  spend_no_results: number
}

const MIN_CLICKS_FOR_ANALYSIS = 100
const MIN_INVESTMENT_SHARE = 0.01
const MIN_ACTIVE_DAYS = 7

function num(value: unknown): number {
  return typeof value === 'number' ? value : 0
}

export function evaluateEligibility(
  campaign: Row[],
  daily: Row[],
): { rows: EligibilityRow[]; summary: EligibilitySummary } {
  const activeDaysByCampaign = new Map<string, Set<number>>()
  for (const row of daily) {
    const date = row.date
    const key = textOf(row.campaign)
    if (!(date instanceof Date) || key === '') continue
    const bucket = activeDaysByCampaign.get(key) ?? new Set<number>()
    bucket.add(date.getTime())
    activeDaysByCampaign.set(key, bucket)
  }

  const totalSpend = campaign.reduce((sum, row) => sum + num(row.spend_usd), 0)
  const distinctDays = new Set(
    daily
      .map((row) => (row.date instanceof Date ? row.date.getTime() : null))
      .filter((value): value is number => value != null),
  ).size
  const spendThreshold = distinctDays > 0 ? totalSpend / distinctDays : 0

  const rows: EligibilityRow[] = campaign.map((row) => {
    const name = textOf(row.campaign)
    const spend = num(row.spend_usd)
    const clicks = num(row.clicks)
    const conversions = num(row.conversions)
    const activeDays = activeDaysByCampaign.get(name)?.size ?? 0
    const investmentShare = totalSpend > 0 ? spend / totalSpend : 0

    let status: string
    let reason: string
    let isEligible: boolean

    if (activeDays < MIN_ACTIVE_DAYS) {
      status = 'insufficient_history'
      reason = `Campaña con ${activeDays} días activa (mínimo ${MIN_ACTIVE_DAYS})`
      isEligible = false
    } else if (
      spend > spendThreshold &&
      (clicks === 0 || conversions === 0)
    ) {
      status = 'spend_no_results'
      reason = `Gasto ${spend.toFixed(2)} > umbral ${spendThreshold.toFixed(2)} con ${clicks === 0 ? '0 clics' : '0 conversiones'}`
      isEligible = true
    } else if (
      clicks >= MIN_CLICKS_FOR_ANALYSIS ||
      investmentShare >= MIN_INVESTMENT_SHARE
    ) {
      const parts: string[] = []
      if (clicks >= MIN_CLICKS_FOR_ANALYSIS) {
        parts.push(`Clics: ${clicks} (≥${MIN_CLICKS_FOR_ANALYSIS})`)
      }
      if (investmentShare >= MIN_INVESTMENT_SHARE) {
        parts.push(
          `Part. inversión: ${(investmentShare * 100).toFixed(1)}% (≥1%)`,
        )
      }
      status = 'eligible'
      reason = parts.join(' | ')
      isEligible = true
    } else {
      status = 'insufficient_volume'
      reason = `Clics: ${clicks} (<${MIN_CLICKS_FOR_ANALYSIS}) | Part. inversión: ${(investmentShare * 100).toFixed(1)}% (<1%)`
      isEligible = false
    }

    return {
      campaign: name,
      eligibility_status: status,
      eligibility_reason: reason,
      is_eligible: isEligible,
      active_days: activeDays,
    }
  })

  const summary: EligibilitySummary = {
    total_campaigns: rows.length,
    eligible: 0,
    insufficient_volume: 0,
    insufficient_history: 0,
    spend_no_results: 0,
  }
  for (const row of rows) {
    if (row.eligibility_status === 'eligible') summary.eligible++
    else if (row.eligibility_status === 'insufficient_volume')
      summary.insufficient_volume++
    else if (row.eligibility_status === 'insufficient_history')
      summary.insufficient_history++
    else if (row.eligibility_status === 'spend_no_results')
      summary.spend_no_results++
  }
  return { rows, summary }
}

export function getEligibleCampaignNames(eligibility: EligibilityRow[]): string[] {
  return eligibility.filter((row) => row.is_eligible).map((row) => row.campaign)
}
