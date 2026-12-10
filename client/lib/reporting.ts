import { textOf } from './cleaner'
import type { Row } from './reportParser'
import type { Num } from './metrics'
import type {
  DiagnosticFinding,
  OutlierFinding,
  ParetoAnalysis,
  ScoredFinding,
  Severity,
} from './diagnostics'
import type { EligibilityRow, EligibilitySummary } from './eligibility'

export type InsightStatus = 'critical' | 'warning' | 'ok' | 'info'

export interface CampaignInsight {
  question_number: number
  question: string
  answer: string
  title: string
  status: InsightStatus
  supporting_data: Record<string, unknown>
  chart_type: string | null
}

export const INEFFICIENCY_TABLE_LIMIT = 10

export const QUESTIONS = [
  '¿Cuánto se invirtió y qué resultado se obtuvo en total?',
  '¿Qué campañas concentran la mayor parte de la inversión y los resultados?',
  '¿Hay presupuesto que se está desperdiciando (ej. Display en Búsqueda)?',
  '¿Qué campañas pierden visibilidad por límite de presupuesto?',
  '¿Qué campañas atraen clics pero no logran conversiones (o al revés)?',
  '¿Qué campañas tienen tan pocos datos que conviene esperar antes de sacar conclusiones?',
  '¿Qué acciones conviene priorizar esta semana?',
]

function num(row: Row, column: string): Num {
  const value = row[column]
  return typeof value === 'number' ? value : null
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

export function buildInsights(
  daily: Row[],
  campaign: Row[],
  eligibility: EligibilityRow[],
  eligibilitySummary: EligibilitySummary,
  eligibleCampaigns: string[],
  diagnosticsFindings: DiagnosticFinding[],
  outlierFindings: OutlierFinding[],
  pareto: ParetoAnalysis,
  scoredFindings: ScoredFinding[],
  currency: string,
): CampaignInsight[] {
  const eligibleSet = new Set(eligibleCampaigns)
  const totalSpend = daily.reduce((sum, row) => sum + (num(row, 'spend_usd') ?? 0), 0)
  const totalClicks = daily.reduce((sum, row) => sum + (num(row, 'clicks') ?? 0), 0)
  const totalImpressions = daily.reduce((sum, row) => sum + (num(row, 'impressions') ?? 0), 0)
  const totalConversions = daily.reduce((sum, row) => sum + (num(row, 'conversions') ?? 0), 0)

  const displayFindings = diagnosticsFindings.filter(
    (f) => f.rule_id === 'config_display_in_search',
  )
  const spendNoResults = outlierFindings.filter(
    (f) => f.outlier_type === 'spend_no_clicks' || f.outlier_type === 'spend_no_conversions',
  )

  const insights: CampaignInsight[] = []

  insights.push({
    question_number: 1,
    question: QUESTIONS[0],
    title: 'Performance de las campañas en el período',
    answer: [
      `La cuenta invirtió **${fmtUsd(totalSpend)}** y logró **${fmtInt(totalConversions)} conversiones** con **${fmtInt(totalClicks)} clics** y **${fmtInt(totalImpressions)} impresiones**.`,
      totalConversions > 0
        ? `El costo por conversión promedio fue de **${fmtUsd(totalSpend / totalConversions)}**.`
        : 'No se registraron conversiones en el período.',
    ].join(' '),
    status: 'info',
    supporting_data: {
      total_spend: totalSpend,
      total_clicks: totalClicks,
      total_impressions: totalImpressions,
      total_conversions: totalConversions,
    },
    chart_type: 'kpi_cards',
  })

  const topShare = pareto.spend_concentration_pct
  insights.push({
    question_number: 2,
    question: QUESTIONS[1],
    title: 'Dónde está concentrada la plata y los resultados',
    answer: [
      `El **${topShare.toFixed(0)}%** de la inversión se concentra en las campañas principales (${pareto.spend_pareto_campaigns.length} de ${pareto.total_campaigns} cubren el 80% del gasto).`,
      pareto.misaligned_campaigns.length > 0
        ? `Ojo: ${pareto.misaligned_campaigns.length} campaña(s) de alta inversión no están entre las que generan conversiones: ${pareto.misaligned_campaigns.slice(0, 3).join(', ')}.`
        : 'Las campañas de mayor inversión también son las que generan resultados, buena alineación.',
      pareto.opportunity_campaigns.length > 0
        ? `Hay ${pareto.opportunity_campaigns.length} campaña(s) con resultados que hoy reciben poca inversión: ${pareto.opportunity_campaigns.slice(0, 3).join(', ')}.`
        : '',
    ]
      .filter(Boolean)
      .join(' '),
    status: 'info',
    supporting_data: { pareto_analysis: true },
    chart_type: 'pareto_chart',
  })

  const medianCpa = medianCpaOf(campaign, eligibleSet)
  const cpaInefficient = campaign
    .filter((row) => {
      const name = textOf(row.campaign)
      if (!eligibleSet.has(name)) return false
      const conversions = num(row, 'conversions') ?? 0
      const spend = num(row, 'spend_usd') ?? 0
      const cpa = num(row, 'cpa')
      return (
        conversions > 0 &&
        spend > 0 &&
        cpa != null &&
        medianCpa != null &&
        cpa > medianCpa * 1.5
      )
    })
    .map((row) => {
      const conversions = num(row, 'conversions') ?? 0
      const spend = num(row, 'spend_usd') ?? 0
      const cpa = num(row, 'cpa') ?? 0
      return {
        campaign: textOf(row.campaign),
        spend,
        conversions,
        cpa,
        median_cpa: medianCpa ?? 0,
        ratio: medianCpa ? cpa / medianCpa : 0,
        excess_cost: Math.max(0, spend - conversions * (medianCpa ?? 0)),
      }
    })
    .sort((a, b) => b.excess_cost - a.excess_cost)

  const networkZeroConversion: { campaign: string; network: string; spend: number; share: number }[] = []
  const networkGroups = new Map<string, Row[]>()
  for (const row of daily) {
    const key = `${textOf(row.campaign)}||${textOf(row.network) || 'sin red'}`
    const bucket = networkGroups.get(key) ?? []
    bucket.push(row)
    networkGroups.set(key, bucket)
  }
  for (const [key, rows] of networkGroups) {
    const [campaignName, network] = key.split('||')
    const spend = rows.reduce((sum, r) => sum + (num(r, 'spend_usd') ?? 0), 0)
    const conversions = rows.reduce((sum, r) => sum + (num(r, 'conversions') ?? 0), 0)
    const share = totalSpend > 0 ? spend / totalSpend : 0
    if (spend / (totalSpend || 1) >= 0.01 && conversions === 0) {
      const isDisplayInSearch = displayFindings.some((f) => f.campaign === campaignName)
      if (!isDisplayInSearch || network === '') {
        networkZeroConversion.push({ campaign: campaignName, network, spend, share })
      }
    }
  }
  networkZeroConversion.sort((a, b) => b.spend - a.spend)

  const spendNoResultsNames = new Set(spendNoResults.map((f) => f.campaign))
  const hasInsufficientVolume = eligibility.some((row) => row.eligibility_status === 'insufficient_volume')

  const wasteStatus: InsightStatus = (() => {
    if (
      displayFindings.length > 0 ||
      spendNoResults.length > 0 ||
      networkZeroConversion.length > 0
    ) {
      return 'critical'
    }
    if (cpaInefficient.length > 0 || hasInsufficientVolume) return 'warning'
    return 'ok'
  })()

  const displayPart = displayFindings
    .map((f) => `- 🔴 ${f.message}`)
    .join('\n')
  const spendNoResultsPart = spendNoResults
    .map((f) => `- 🔴 ${f.message}`)
    .join('\n')
  const zeroConvPart = networkZeroConversion
    .slice(0, INEFFICIENCY_TABLE_LIMIT)
    .map((row) => `- \`${row.campaign}\` en red \`${row.network}\`: ${fmtUsd(row.spend)} sin conversiones`)
    .join('\n')
  const cpaPart = cpaInefficient
    .slice(0, INEFFICIENCY_TABLE_LIMIT)
    .map(
      (row) =>
        `- \`${row.campaign}\`: CPA ${fmtUsd(row.cpa)} (${row.ratio.toFixed(1)}× la mediana de ${fmtUsd(row.median_cpa)}), exceso estimado ${fmtUsd(row.excess_cost)}`,
    )
    .join('\n')
  const remainingCpa = cpaInefficient.slice(INEFFICIENCY_TABLE_LIMIT)

  insights.push({
    question_number: 3,
    question: QUESTIONS[2],
    title: 'Plata que puede estar desperdiciándose',
    answer: [
      displayPart,
      spendNoResultsPart,
      zeroConvPart,
      cpaPart,
      remainingCpa.length > 0
        ? `_Hay ${remainingCpa.length} campañas adicionales con CPA ineficiente._`
        : '',
      displayPart === '' &&
      spendNoResultsPart === '' &&
      zeroConvPart === '' &&
      cpaPart === ''
        ? 'No se detectan señales claras de desperdicio con los criterios actuales.'
        : '',
    ]
      .filter(Boolean)
      .join('\n'),
    status: wasteStatus,
    supporting_data: {
      display_findings: displayFindings,
      spend_no_results: spendNoResults,
      network_zero_conversion: networkZeroConversion,
      cpa_inefficient: cpaInefficient,
      median_cpa: medianCpa,
    },
    chart_type: 'network_breakdown',
  })

  const budgetOpportunities = campaign
    .map((row) => {
      const name = textOf(row.campaign)
      if (!eligibleSet.has(name)) return null
      const dailyRows = daily.filter((r) => textOf(r.campaign) === name)
      const lostValues = dailyRows
        .map((r) => num(r, 'lost_is_budget'))
        .filter((v): v is number => v != null)
      if (lostValues.length === 0) return null
      const spend = num(row, 'spend_usd') ?? 0
      if (spend <= 0) return null
      let lostShare =
        lostValues.reduce((sum, v) => sum + v, 0) / lostValues.length
      if (lostShare > 1) lostShare /= 100
      lostShare = Math.min(lostShare, 0.9)
      if (lostShare < 0.20) return null
      const conversions = num(row, 'conversions') ?? 0
      const cpa = num(row, 'cpa')
      const estimatedUpside = spend * (lostShare / (1 - lostShare))
      return {
        campaign: name,
        lost_share: lostShare,
        spend,
        conversions,
        cpa,
        efficient: medianCpa != null ? cpa != null && cpa <= medianCpa : true,
        estimated_upside: estimatedUpside,
      }
    })
    .filter((row): row is NonNullable<typeof row> => row != null)
    .sort((a, b) => b.lost_share - a.lost_share)

  insights.push({
    question_number: 4,
    question: QUESTIONS[3],
    title: 'Cuota de impresiones perdida por presupuesto',
    answer:
      budgetOpportunities.length > 0
        ? [
            'Estas campañas pierden impresiones por presupuesto limitado. Si son eficientes, sumar presupuesto puede capturar más volumen:',
            ...budgetOpportunities
              .slice(0, INEFFICIENCY_TABLE_LIMIT)
              .map(
                (row) =>
                  `- \`${row.campaign}\`: pierde **${(row.lost_share * 100).toFixed(0)}%** de impresiones · inversión ${fmtUsd(row.spend)} · ${row.efficient ? 'CPA eficiente' : 'revisar CPA antes de escalar'}`,
              ),
          ].join('\n')
        : 'Ninguna campaña elegible pierde una proporción relevante de impresiones por presupuesto.',
    status: budgetOpportunities.length > 0 ? 'ok' : 'info',
    supporting_data: { budget_opportunities: budgetOpportunities },
    chart_type: null,
  })

  const analyzed = campaign.filter(
    (row) =>
      (num(row, 'clicks') ?? 0) >= 100 && eligibleSet.has(textOf(row.campaign)),
  )
  const analyzedClicks = analyzed.reduce((sum, row) => sum + (num(row, 'clicks') ?? 0), 0)
  const analyzedConversions = analyzed.reduce((sum, row) => sum + (num(row, 'conversions') ?? 0), 0)
  const accountCvr = analyzedClicks > 0 ? analyzedConversions / analyzedClicks : null
  const withCvr = analyzed.map((row) => {
    const clicks = num(row, 'clicks') ?? 0
    const conversions = num(row, 'conversions') ?? 0
    return {
      campaign: textOf(row.campaign),
      clicks,
      conversions,
      cvr: clicks > 0 ? conversions / clicks : 0,
    }
  })
  const clickSinks = withCvr
    .filter((row) => accountCvr != null && row.cvr < accountCvr)
    .sort((a, b) => b.clicks - a.clicks)
  const efficientLowTraffic = withCvr
    .filter((row) => accountCvr != null && row.cvr > accountCvr)
    .sort((a, b) => b.cvr - a.cvr)
  const MAX_ROWS = 3

  insights.push({
    question_number: 5,
    question: QUESTIONS[4],
    title: 'Clics que no se convierten (y viceversa)',
    answer: accountCvr == null
      ? 'No hay campañas con suficiente volumen de clics para este análisis.'
      : [
          `La tasa de conversión de referencia de la cuenta es **${(accountCvr * 100).toFixed(2)}%**.`,
          clickSinks.length > 0
            ? `Atención en estas campañas con muchos clics y conversión baja:\n${clickSinks
                .slice(0, MAX_ROWS)
                .map((row) => `- \`${row.campaign}\`: ${(row.cvr * 100).toFixed(2)}% con ${fmtInt(row.clicks)} clics`)
                .join('\n')}`
            : 'Ninguna campaña con volumen muestra conversión por debajo de la cuenta.',
          efficientLowTraffic.length > 0
            ? `Estas convierten bien y podrían recibir más inversión:\n${efficientLowTraffic
                .slice(0, MAX_ROWS)
                .map((row) => `- \`${row.campaign}\`: ${(row.cvr * 100).toFixed(2)}% con ${fmtInt(row.conversions)} conversiones`)
                .join('\n')}`
            : '',
        ]
          .filter(Boolean)
          .join('\n\n'),
    status: clickSinks.length > 0 ? 'warning' : efficientLowTraffic.length > 0 ? 'info' : 'ok',
    supporting_data: {
      account_cvr: accountCvr,
      click_sinks: clickSinks,
      efficient_low_traffic: efficientLowTraffic,
    },
    chart_type: 'ctr_vs_cvr_matrix',
  })

  const lowData = eligibility.filter(
    (row) =>
      row.eligibility_status === 'insufficient_volume' ||
      row.eligibility_status === 'insufficient_history',
  )

  insights.push({
    question_number: 6,
    question: QUESTIONS[5],
    title: 'Campañas con pocos datos: esperar antes de decidir',
    answer:
      lowData.length > 0
        ? [
            `${lowData.length} campaña(s) todavía no tienen volumen suficiente para conclusions sólidas:`,
            ...lowData
              .slice(0, INEFFICIENCY_TABLE_LIMIT)
              .map((row) => `- \`${row.campaign}\`: ${row.eligibility_reason}`),
            'Conviene dejarlas correr y revisarlas cuando acumulen datos.',
          ].join('\n')
        : 'Todas las campañas tienen volumen suficiente para analizar.',
    status: lowData.length > 0 ? 'warning' : 'ok',
    supporting_data: { eligibility_summary: eligibilitySummary },
    chart_type: null,
  })

  insights.push({
    question_number: 7,
    question: QUESTIONS[6],
    title: 'Plan de acción priorizado',
    answer:
      scoredFindings.length > 0
        ? [
            'Acciones ordenadas por impacto esperado:',
            ...scoredFindings.map((item, index) => {
              const finding = item.finding
              const icon =
                finding.severity === 'critical'
                  ? '🔴'
                  : finding.severity === 'high'
                    ? '🟠'
                    : '🟡'
              return `${index + 1}. ${icon} **${finding.campaign}**: ${finding.message}`
            }),
          ].join('\n')
        : 'No hay hallazgos prioritarios esta semana. Buen momento para explorar nuevas oportunidades.',
    status: scoredFindings.some((item) => item.is_outlier) ? 'critical' : 'info',
    supporting_data: { scored_findings: scoredFindings.length },
    chart_type: null,
  })

  return insights
}

function medianCpaOf(campaign: Row[], eligibleSet: Set<string>): Num {
  const cpas = campaign
    .filter((row) => eligibleSet.has(textOf(row.campaign)))
    .map((row) => num(row, 'cpa'))
    .filter((v): v is number => v != null)
  if (cpas.length < 3) return null
  return median(cpas)
}

function fmtUsd(value: number): string {
  return `USD ${value.toLocaleString('es-AR', { maximumFractionDigits: 2 })}`
}

function fmtInt(value: number): string {
  return value.toLocaleString('es-AR', { maximumFractionDigits: 0 })
}

export function formatReportMarkdown(insights: CampaignInsight[]): string {
  const lines: string[] = [
    '# 📊 Reporte de Análisis de Campañas - Miau',
    '',
    '*Generado automáticamente - Análisis general (Search)*',
    '',
    '---',
    '',
  ]
  for (const insight of insights) {
    lines.push(`## ${insight.question_number}. ${insight.title || insight.question}`)
    lines.push('')
    lines.push(insight.answer)
    lines.push('')
    lines.push('---')
    lines.push('')
  }
  return lines.join('\n')
}

export function severityColor(status: Severity | InsightStatus): string {
  switch (status) {
    case 'critical':
      return '#e03131'
    case 'high':
      return '#f08c00'
    case 'warning':
      return '#f08c00'
    case 'ok':
      return '#2f9e44'
    case 'medium':
      return '#f08c00'
    case 'low':
      return '#1c7ed6'
    default:
      return '#1c7ed6'
  }
}

export function buildTemplateCsv(): string {
  const headers = [
    'Día',
    'Campaña',
    'Clics',
    'Impr.',
    'Conversiones',
    'Costo',
    'Código de moneda',
    'Estado de la campaña',
    'Red',
    'Estrategia de puja',
    'Valor de conv.',
  ]
  const example = [
    '2026-08-01',
    'Campaña de ejemplo',
    '100',
    '1000',
    '10',
    '50.00',
    'USD',
    'Habilitada',
    'Búsqueda de Google',
    'Maximizar conversiones',
    '500.00',
  ]
  return '\ufeffPlantilla Miau - Google Ads\nRango de fechas\n' + headers.join(',') + '\n' + example.join(',')
}
