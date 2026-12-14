import { textOf } from './cleaner'
import type { Row } from './reportParser'
import type { Num } from './metrics'
import type { BenchmarkRow, PersistenceRow } from './benchmark'

export type Severity = 'critical' | 'high' | 'medium' | 'low'

export interface DiagnosticFinding {
  campaign: string
  rule_id: string
  rule_name: string
  severity: Severity
  message: string
  metric_value?: Num
  benchmark_value?: Num
  variation_pct?: Num
  persistence_count: number
}

export interface OutlierFinding {
  campaign: string
  outlier_type: string
  severity: Severity
  message: string
  metric_value?: Num
  threshold_value?: Num
  zscore?: number
}

export type Finding = DiagnosticFinding | OutlierFinding

function isOutlier(finding: Finding): finding is OutlierFinding {
  return 'outlier_type' in finding
}

function num(row: Row, column: string): Num {
  const value = row[column]
  return typeof value === 'number' ? value : null
}

function variation(current: number, benchmark: number): number {
  return (current - benchmark) / benchmark
}

const BASE_THRESHOLDS_UNUSED: Record<string, number> = {
  ctr: 0.1,
  cpc: 0.25,
  cpa: 0.3,
  impression_share: 0.1,
  conversions: 0.3,
  conversion_rate: 0.3,
  lost_is_budget: 0.1,
  top_impression_share: 0.15,
}
void BASE_THRESHOLDS_UNUSED

export function checkDisplayInSearch(campaign: Row[]): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = []
  const seen = new Set<string>()
  for (const row of campaign) {
    const name = textOf(row.campaign)
    const network = textOf(row.network).toLowerCase()
    if (seen.has(name)) continue
    if (['display', 'content', 'contenido'].some((word) => network.includes(word))) {
      seen.add(name)
      findings.push({
        campaign: name,
        rule_id: 'config_display_in_search',
        rule_name: 'Red de Display en campaña de Búsqueda',
        severity: 'critical',
        message: `La campaña "${name}" está entregando en la Red de Display. Revisá la configuración de redes.`,
        persistence_count: 1,
      })
    }
  }
  return findings
}

interface BenchmarkContext {
  benchmark: BenchmarkRow[] | null
  persistence: PersistenceRow[] | null
}

function persistenceCount(
  persistence: PersistenceRow[] | null,
  campaign: string,
  metric: string,
): number {
  if (!persistence) return 1
  return persistence.filter(
    (row) =>
      row.campaign === campaign && row.metric === metric && row.condition_met,
  ).length
}

function shouldAddFinding(
  persistenceCount: number,
  absVariation: number,
  threshold: number,
): boolean {
  return persistenceCount >= 2 || absVariation > 2 * threshold
}

function addBenchmarkFinding(
  findings: DiagnosticFinding[],
  context: BenchmarkContext,
  campaign: string,
  metric: string,
  ruleBase: string,
  ruleName: string,
  current: number,
  benchValue: number,
  threshold: number,
  buildMessage: (varPct: number, bench: number, current: number) => string,
): void {
  const count = persistenceCount(context.persistence, campaign, metric)
  const varPct = variation(current, benchValue)
  if (!shouldAddFinding(count, Math.abs(varPct), threshold)) return
  const isExtreme = Math.abs(varPct) > 2 * threshold
  findings.push({
    campaign,
    rule_id: metric.startsWith(ruleBase) ? metric : ruleBase,
    rule_name: ruleName,
    severity: isExtreme ? 'high' : 'medium',
    message: buildMessage(varPct, benchValue, current),
    metric_value: current,
    benchmark_value: benchValue,
    variation_pct: varPct,
    persistence_count: count,
  })
}

export function runDiagnostics(
  campaign: Row[],
  benchmark: BenchmarkRow[] | null,
  persistence: PersistenceRow[] | null,
): DiagnosticFinding[] {
  const findings: DiagnosticFinding[] = checkDisplayInSearch(campaign)
  if (!benchmark || benchmark.length === 0) return findings

  const benchByKey = new Map<string, number>()
  for (const row of benchmark) {
    benchByKey.set(`${row.campaign}::${row.metric}`, row.benchmark_value)
  }

  for (const row of campaign) {
    const name = textOf(row.campaign)

    const ctr = num(row, 'ctr')
    const ctrBench = benchByKey.get(`${name}::ctr`)
    if (ctr != null && ctrBench != null && ctrBench !== 0) {
      const varPct = variation(ctr, ctrBench)
      const count = persistenceCount(persistence, name, 'ctr')
      if (shouldAddFinding(count, Math.abs(varPct), 0.10)) {
        const up = varPct > 0
        findings.push({
          campaign: name,
          rule_id: up ? 'benchmark_ctr_high' : 'benchmark_ctr_low',
          rule_name: up
            ? 'CTR sobre el benchmark'
            : 'CTR por debajo del benchmark',
          severity: Math.abs(varPct) > 0.2 ? 'high' : 'medium',
          message: `El CTR ${up ? 'subió' : 'bajó'} ${formatPct(Math.abs(varPct))} en ${name} (${ctrBench.toFixed(2)} → ${ctr.toFixed(2)}). ${up ? 'Buen desempeño, aunque conviene revisar si el volumen de impresiones se mantiene.' : 'Revisá la relevancia de los anuncios y las palabras clave.'}`,
          metric_value: ctr,
          benchmark_value: ctrBench,
          variation_pct: varPct,
          persistence_count: count,
        })
      }
    }

    const cpc = num(row, 'cpc')
    const cpcBench = benchByKey.get(`${name}::cpc`)
    if (cpc != null && cpcBench != null && cpcBench !== 0) {
      addBenchmarkFinding(
        findings, { benchmark, persistence }, name, 'cpc', 'benchmark_cpc_high',
        'CPC sobre el benchmark', cpc, cpcBench, 0.25,
        (varPct, bench, current) =>
          `El CPC subió ${formatPct(varPct)} sobre el benchmark (${bench.toFixed(2)} → ${current.toFixed(2)}). Revisá pujas y calidad de anuncios.`,
      )
    }

    const cpa = num(row, 'cpa')
    const cpaBench = benchByKey.get(`${name}::cpa`)
    if (cpa != null && cpaBench != null && cpaBench !== 0) {
      addBenchmarkFinding(
        findings, { benchmark, persistence }, name, 'cpa', 'benchmark_cpa_high',
        'CPA sobre el benchmark', cpa, cpaBench, 0.30,
        (varPct, bench, current) =>
          `El CPA subió ${formatPct(varPct)} sobre el benchmark (${bench.toFixed(2)} → ${current.toFixed(2)}). Revisá páginas de destino y proceso de conversión.`,
      )
    }

    const imprShare = num(row, 'impression_share')
    const isBench = benchByKey.get(`${name}::impression_share`)
    if (imprShare != null && isBench != null && isBench - imprShare > 0.10) {
      const count = persistenceCount(persistence, name, 'impression_share')
      if (shouldAddFinding(count, isBench - imprShare, 0.10)) {
        findings.push({
          campaign: name,
          rule_id: 'benchmark_impr_share_drop',
          rule_name: 'Pérdida de impression share',
          severity: Math.abs(isBench - imprShare) > 0.2 ? 'high' : 'medium',
          message: `La cuota de impresiones cayó ${(isBench - imprShare).toFixed(1)}pp vs benchmark (${(isBench * 100).toFixed(1)}% → ${(imprShare * 100).toFixed(1)}%). Revisá presupuesto y pujas.`,
          metric_value: imprShare,
          benchmark_value: isBench,
          variation_pct: imprShare > 0 ? variation(imprShare, isBench) : null,
          persistence_count: count,
        })
      }
    }

    const topShare = num(row, 'top_impression_share')
    if (topShare != null && topShare < 0.30) {
      findings.push({
        campaign: name,
        rule_id: 'benchmark_top_impr_share_low',
        rule_name: 'Baja Top Impression Share',
        severity: 'medium',
        message: `Top Impression Share bajo (${(topShare * 100).toFixed(0)}%). Los anuncios aparecen poco en posiciones superiores.`,
        metric_value: topShare,
        persistence_count: 1,
      })
    }

    const lostBudget = num(row, 'lost_is_budget')
    if (lostBudget != null && lostBudget > 0.20) {
      findings.push({
        campaign: name,
        rule_id: 'benchmark_lost_is_budget_high',
        rule_name: 'Lost IS Budget alto',
        severity: 'medium',
        message: `Lost IS Budget ${(lostBudget * 100).toFixed(0)}%. Presupuesto insuficiente: la campaña pierde impresiones por falta de inversión.`,
        metric_value: lostBudget,
        persistence_count: 1,
      })
    }

    const conversions = num(row, 'conversions')
    const convBench = benchByKey.get(`${name}::conversions`)
    if (conversions != null && convBench != null && convBench !== 0) {
      const varPct = variation(conversions, convBench)
      const clicksBench = benchByKey.get(`${name}::clicks`)
      const clicks = num(row, 'clicks')
      const clicksStable =
        clicksBench == null || clicks == null || variation(clicks, clicksBench) >= -0.10
      if (varPct < -0.30 && clicksStable) {
        const count = persistenceCount(persistence, name, 'conversions')
        if (shouldAddFinding(count, Math.abs(varPct), 0.30)) {
          findings.push({
            campaign: name,
            rule_id: 'benchmark_conversions_drop',
            rule_name: 'Caída de conversiones',
            severity: Math.abs(varPct) > 0.6 ? 'high' : 'medium',
            message: `Las conversiones cayeron ${formatPct(Math.abs(varPct))} vs benchmark (${convBench.toFixed(0)} → ${conversions.toFixed(0)}) con clics estables. Revisá el proceso de conversión.`,
            metric_value: conversions,
            benchmark_value: convBench,
            variation_pct: varPct,
            persistence_count: count,
          })
        }
      }
    }

    const convRate = num(row, 'conversion_rate')
    const cvrBench = benchByKey.get(`${name}::conversion_rate`)
    if (convRate != null && cvrBench != null && cvrBench !== 0) {
      const varPct = variation(convRate, cvrBench)
      if (varPct < -0.30) {
        const count = persistenceCount(persistence, name, 'conversion_rate')
        if (shouldAddFinding(count, Math.abs(varPct), 0.30)) {
          findings.push({
            campaign: name,
            rule_id: 'benchmark_conv_rate_drop',
            rule_name: 'Caída de tasa de conversión',
            severity: Math.abs(varPct) > 0.6 ? 'high' : 'medium',
            message: `La tasa de conversión cayó ${formatPct(Math.abs(varPct))} vs benchmark (${(cvrBench * 100).toFixed(2)}% → ${(convRate * 100).toFixed(2)}%). Revisá páginas de destino y targeting.`,
            metric_value: convRate,
            benchmark_value: cvrBench,
            variation_pct: varPct,
            persistence_count: count,
          })
        }
      }
    }
  }

  return findings
}

function formatPct(value: number): string {
  return `${(value * 100).toFixed(0)}%`
}

export function runOutlierDetection(
  campaign: Row[],
  daily: Row[],
  benchmark: BenchmarkRow[] | null,
  eligibleCampaigns: string[],
): OutlierFinding[] {
  const findings: OutlierFinding[] = []
  const totalSpend = campaign.reduce((sum, row) => sum + (num(row, 'spend_usd') ?? 0), 0)
  const distinctDays = new Set(
    daily
      .map((row) => (row.date instanceof Date ? row.date.getTime() : null))
      .filter((value): value is number => value != null),
  ).size
  const spendThreshold = distinctDays > 0 ? totalSpend / distinctDays : 0
  const eligibleSet = new Set(eligibleCampaigns)

  for (const row of campaign) {
    const name = textOf(row.campaign)
    const spend = num(row, 'spend_usd') ?? 0
    if (spend > spendThreshold) {
      const clicks = num(row, 'clicks') ?? 0
      const conversions = num(row, 'conversions') ?? 0
      if (clicks === 0) {
        findings.push({
          campaign: name,
          outlier_type: 'spend_no_clicks',
          severity: 'critical',
          message: `"${name}" invirtió ${spend.toFixed(2)} USD sin obtener clics.`,
          metric_value: spend,
          threshold_value: spendThreshold,
        })
      } else if (conversions === 0) {
        findings.push({
          campaign: name,
          outlier_type: 'spend_no_conversions',
          severity: 'critical',
          message: `"${name}" invirtió ${spend.toFixed(2)} USD con clics pero 0 conversiones.`,
          metric_value: spend,
          threshold_value: spendThreshold,
        })
      }
    }
  }

  if (benchmark && benchmark.length > 0) {
    const benchByKey = new Map<string, number>()
    for (const row of benchmark) {
      benchByKey.set(`${row.campaign}::${row.metric}`, row.benchmark_value)
    }
    const outlierThresholds: Record<string, number> = {
      ctr: 0.25,
      cpc: 0.25,
      cpa: 0.3,
      impression_share: 0.1,
      conversions: 0.3,
      conversion_rate: 0.3,
    }
    for (const row of campaign) {
      const name = textOf(row.campaign)
      if (!eligibleSet.has(name)) continue
      for (const [metric, base] of Object.entries(outlierThresholds)) {
        const current = num(row, metric)
        const bench = benchByKey.get(`${name}::${metric}`)
        if (current == null || bench == null || bench === 0) continue
        const varPct = variation(current, bench)
        let fired = false
        if (metric === 'ctr') fired = Math.abs(varPct) > 2 * base
        else if (metric === 'cpc' || metric === 'cpa') fired = varPct > 2 * base
        else if (metric === 'impression_share') fired = bench - current > 2 * base
        else fired = varPct < -2 * base
        if (fired) {
          findings.push({
            campaign: name,
            outlier_type: `${metric}_extreme`,
            severity: 'high',
            message: `"${name}" muestra una desviación extrema en ${metric} (${(varPct * 100).toFixed(0)}% vs benchmark).`,
            metric_value: current,
            zscore: Math.abs(varPct) / base,
          })
        }
      }
    }
  }

  const statisticalMetrics = ['ctr', 'cpc', 'cpa', 'spend_usd', 'conversions', 'conversion_rate']
  for (const metric of statisticalMetrics) {
    const values = campaign
      .map((row) => num(row, metric))
      .filter((value): value is number => value != null)
    if (values.length < 3) continue
    const mean = values.reduce((sum, v) => sum + v, 0) / values.length
    const variance =
      values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length
    const std = Math.sqrt(variance)
    if (std === 0) continue
    for (const row of campaign) {
      const value = num(row, metric)
      if (value == null) continue
      const z = (value - mean) / std
      if (Math.abs(z) > 2.0) {
        findings.push({
          campaign: textOf(row.campaign),
          outlier_type: `${metric}_statistical_outlier`,
          severity: 'low',
          message: `"${textOf(row.campaign)}" es un valor atípico en ${metric} (z=${z.toFixed(2)}).`,
          metric_value: value,
          threshold_value: mean,
          zscore: z,
        })
      }
    }
  }

  return findings
}

export function analyzeParetoConcentration(campaign: Row[], paretoThreshold = 0.8) {
  const totalSpend = campaign.reduce((sum, row) => sum + (num(row, 'spend_usd') ?? 0), 0)
  const totalConversions = campaign.reduce((sum, row) => sum + (num(row, 'conversions') ?? 0), 0)

  interface ParetoItem {
    campaign: string
    spend_usd: number
    conversions: number
    spend_rank?: number
    spend_share?: number
    cumulative_spend_share?: number
    in_spend_pareto?: boolean
    conversion_rank?: number
    conversion_share?: number
    cumulative_conversion_share?: number
    in_conversion_pareto?: boolean
  }

  const bySpend: ParetoItem[] = [...campaign]
    .map((row) => ({
      campaign: textOf(row.campaign),
      spend_usd: num(row, 'spend_usd') ?? 0,
      conversions: num(row, 'conversions') ?? 0,
    }))
    .sort((a, b) => b.spend_usd - a.spend_usd)

  const byConversions = [...bySpend].sort((a, b) => b.conversions - a.conversions)

  let cumSpend = 0
  bySpend.forEach((item, index) => {
    cumSpend += item.spend_usd
    item.spend_rank = index + 1
    item.spend_share = totalSpend > 0 ? item.spend_usd / totalSpend : 0
    item.cumulative_spend_share = totalSpend > 0 ? cumSpend / totalSpend : 0
    item.in_spend_pareto = item.cumulative_spend_share <= paretoThreshold
  })

  let cumConv = 0
  byConversions.forEach((item, index) => {
    cumConv += item.conversions
    item.conversion_rank = index + 1
    item.conversion_share = totalConversions > 0 ? item.conversions / totalConversions : 0
    item.cumulative_conversion_share = totalConversions > 0 ? cumConv / totalConversions : 0
    item.in_conversion_pareto = item.cumulative_conversion_share <= paretoThreshold
  })

  const spendPareto = bySpend.filter((item) => item.in_spend_pareto).map((item) => item.campaign)
  const conversionPareto = bySpend
    .filter((item) => item.in_conversion_pareto)
    .map((item) => item.campaign)
  const spendSet = new Set(spendPareto)
  const convSet = new Set(conversionPareto)
  const misaligned = spendPareto.filter((name) => !convSet.has(name))
  const opportunity = conversionPareto.filter((name) => !spendSet.has(name))

  const topCount = Math.max(1, Math.floor(bySpend.length * 0.2))
  const topBySpend = bySpend.slice(0, topCount)
  const spendConcentration =
    totalSpend > 0
      ? (topBySpend.reduce((sum, item) => sum + item.spend_usd, 0) / totalSpend) * 100
      : 0
  const topByConversions = [...bySpend]
    .sort((a, b) => b.conversions - a.conversions)
    .slice(0, topCount)
  const conversionConcentration =
    totalConversions > 0
      ? (topByConversions.reduce((sum, item) => sum + item.conversions, 0) / totalConversions) * 100
      : 0

  return {
    rows: bySpend,
    spend_pareto_campaigns: spendPareto,
    conversion_pareto_campaigns: conversionPareto,
    misaligned_campaigns: misaligned,
    opportunity_campaigns: opportunity,
    spend_concentration_pct: spendConcentration,
    conversion_concentration_pct: conversionConcentration,
    total_campaigns: bySpend.length,
  }
}

export type ParetoAnalysis = ReturnType<typeof analyzeParetoConcentration>

export interface ScoredFinding {
  finding: Finding
  total_score: number
  is_outlier: boolean
  metric_values: {
    variation_pct?: Num
    benchmark_value?: Num
    current_value?: Num
  }
}

const IMPROVEMENT_METRICS = ['ctr', 'conversion_rate', 'conversions', 'clicks', 'impression_share']

function metricFromRuleId(ruleId: string): string {
  if (ruleId.includes('ctr')) return 'ctr'
  if (ruleId.includes('cpc')) return 'cpc'
  if (ruleId.includes('cpa')) return 'cpa'
  if (ruleId.includes('impr') || ruleId.includes('impression')) return 'impression_share'
  if (ruleId.includes('conv')) return 'conversions'
  if (ruleId.includes('display')) return 'config'
  if (ruleId.includes('spend_no')) return 'spend_no'
  if (ruleId.includes('pareto')) return 'pareto'
  return 'other'
}

function isPositiveFinding(finding: Finding): boolean {
  if (isOutlier(finding)) return false
  const ruleId = finding.rule_id
  const message = finding.message.toLowerCase()
  if (ruleId.includes('ctr_high')) return true
  const positiveWords = ['subió', 'por encima', 'aumentó', 'mejoró']
  const negativeWords = ['drop', 'low', 'bajó', 'cayó']
  const metric = metricFromRuleId(ruleId)
  const isImprovementMetric = IMPROVEMENT_METRICS.includes(metric)
  if (
    isImprovementMetric &&
    positiveWords.some((word) => message.includes(word)) &&
    !ruleId.includes('drop') &&
    !ruleId.includes('low')
  ) {
    return true
  }
  if (
    (metric === 'cpc' || metric === 'cpa') &&
    negativeWords.some((word) => message.includes(word))
  ) {
    return true
  }
  return false
}

const SEVERITY_SCORES: Record<Severity, number> = {
  critical: 100,
  high: 50,
  medium: 20,
  low: 10,
}

export function prioritizeFindings(
  findings: Finding[],
  campaign: Row[],
  maxFindings = 5,
): ScoredFinding[] {
  const actionable = findings.filter((finding) => !isPositiveFinding(finding))
  if (actionable.length === 0) return []

  const totalSpend = campaign.reduce((sum, row) => sum + (num(row, 'spend_usd') ?? 0), 0)
  const spendByCampaign = new Map<string, number>()
  for (const row of campaign) {
    spendByCampaign.set(textOf(row.campaign), num(row, 'spend_usd') ?? 0)
  }

  const metricsByCampaign = new Map<string, Set<string>>()
  for (const finding of actionable) {
    const set = metricsByCampaign.get(finding.campaign) ?? new Set<string>()
    set.add(metricFromRuleId(isOutlier(finding) ? finding.outlier_type : finding.rule_id))
    metricsByCampaign.set(finding.campaign, set)
  }

  const scored = actionable.map((finding) => {
    const spend = spendByCampaign.get(finding.campaign) ?? 0
    const impact = totalSpend > 0 ? spend / totalSpend : 0

    let varPct: Num = null
    let benchValue: Num = null
    let currentValue: Num = null
    if (isOutlier(finding)) {
      currentValue = finding.metric_value ?? null
      benchValue = finding.threshold_value ?? null
      if (currentValue != null && benchValue != null && benchValue !== 0) {
        varPct = variation(currentValue, benchValue)
      }
    } else {
      varPct = finding.variation_pct ?? null
      currentValue = finding.metric_value ?? null
      benchValue = finding.benchmark_value ?? null
      if (varPct == null && currentValue != null && benchValue == null) {
        benchValue = finding.benchmark_value ?? null
      }
      if (varPct == null && currentValue != null && benchValue != null && benchValue !== 0) {
        varPct = variation(currentValue, benchValue)
      }
    }

    const magnitude = varPct != null && varPct !== 0 ? Math.min(Math.abs(varPct) * 100, 100) : 0
    const otherMetrics = metricsByCampaign.get(finding.campaign) ?? new Set<string>()
    const distinctMetrics = Math.max(0, otherMetrics.size - 1)
    const multiMetricBonus = Math.min(distinctMetrics * 10, 30)
    const persistenceBonus =
      'persistence_count' in finding
        ? Math.min(Math.max(0, finding.persistence_count - 1), 3) * 5
        : 0
    const severityScore = SEVERITY_SCORES[finding.severity]

    let total = impact * magnitude + severityScore + multiMetricBonus + persistenceBonus
    const outlier = isOutlier(finding)
    if (outlier) total += finding.severity === 'critical' ? 200 : 80

    return {
      finding,
      total_score: total,
      is_outlier: outlier,
      metric_values: {
        variation_pct: varPct,
        benchmark_value: benchValue,
        current_value: currentValue,
      },
    }
  })

  const outliers = scored.filter((item) => item.is_outlier)
  const regular = scored.filter((item) => !item.is_outlier)
  const byScore = (a: ScoredFinding, b: ScoredFinding) => b.total_score - a.total_score
  outliers.sort(byScore)
  regular.sort(byScore)

  const result = outliers.slice(0, maxFindings)
  for (const item of regular) {
    if (result.length >= maxFindings) break
    result.push(item)
  }
  return result
}
