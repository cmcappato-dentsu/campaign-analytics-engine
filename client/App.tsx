import { useMemo, useState } from 'react'
import type { CellValue } from './lib/reportParser'
import { parseReportToGrid, rewrapSingleFieldRows } from './lib/reportParser'
import { canonicalizeGrid } from './lib/headerDetection'
import { cleanReport } from './lib/cleaner'
import {
  addUsdConversionColumns,
  currencyInfo,
  fetchUsdExchangeRates,
  type CurrencyInfo,
} from './lib/currency'
import {
  aggregateByCampaign,
  buildCampaignPareto,
  buildDailyPerformance,
  calculateDerivedMetrics,
  topCampaignsBySpend,
} from './lib/metrics'
import {
  evaluateEligibility,
  getEligibleCampaignNames,
  type EligibilityRow,
} from './lib/eligibility'
import {
  calculateBenchmark,
  buildPersistenceTracker,
  type BenchmarkRow,
} from './lib/benchmark'
import {
  analyzeParetoConcentration,
  prioritizeFindings,
  runDiagnostics,
  runOutlierDetection,
} from './lib/diagnostics'
import {
  buildInsights,
  buildTemplateCsv,
  formatReportMarkdown,
  INEFFICIENCY_TABLE_LIMIT,
  type CampaignInsight,
} from './lib/reporting'
import {
  displayColumns,
  formatCurrency,
  formatInteger,
  formatPercentage,
  toDisplayRows,
} from './lib/presentation'
import { buildTargets, buildTargetsComparison, type TargetsInput } from './lib/targets'
import { availableSources } from './lib/sources'
import Landing from './components/Landing'
import KpiCards from './components/KpiCards'
import InsightsTab from './components/InsightsTab'
import ChartsTab from './components/ChartsTab'
import DataTableTab from './components/DataTableTab'
import { downloadTextFile } from './lib/download'

interface AnalysisState {
  daily: Record<string, CellValue>[]
  campaign: Record<string, CellValue>[]
  currency: CurrencyInfo
  fileName: string
  sourceLabel: string
  eligibility: EligibilityRow[]
  eligibilitySummary: ReturnType<typeof evaluateEligibility>['summary']
  eligibleCampaigns: string[]
  insights: CampaignInsight[]
  insightsVersion: number
}

type TabId = 'insights' | 'charts' | 'campaigns' | 'daily'

const TABS: { id: TabId; label: string }[] = [
  { id: 'insights', label: '🎯 Insights' },
  { id: 'charts', label: '📊 Gráficos' },
  { id: 'campaigns', label: '📋 Por campaña' },
  { id: 'daily', label: '📅 Detalle diario' },
]

export default function App() {
  const [sourceId, setSourceId] = useState(availableSources[0].id)
  const [targetsInput, setTargetsInput] = useState<TargetsInput>({
    target_ctr_pct: 2,
    target_cpc: 0.5,
    target_cpa: 10,
    target_cvr_pct: 5,
  })
  const [analysis, setAnalysis] = useState<AnalysisState | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [isProcessing, setIsProcessing] = useState(false)
  const [activeTab, setActiveTab] = useState<TabId>('insights')
  const [fileKey, setFileKey] = useState(0)

  const source = availableSources.find((s) => s.id === sourceId) ?? availableSources[0]

  async function handleFile(file: File) {
    setIsProcessing(true)
    setError(null)
    try {
      const buffer = await file.arrayBuffer()
      const grid = rewrapSingleFieldRows(parseReportToGrid(buffer, file.name))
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
      const { rows: eligibilityRows, summary } = evaluateEligibility(campaign, daily)
      const eligibleCampaigns = getEligibleCampaignNames(eligibilityRows)
      const benchmark: BenchmarkRow[] | null =
        hasActiveTargets(targetsInput) || daily.length > 1
          ? calculateBenchmark(daily)
          : null
      const persistence = buildPersistenceTracker(daily, benchmark)
      const diagnosticsFindings = runDiagnostics(campaign, benchmark, persistence)
      const outlierFindings = runOutlierDetection(
        campaign,
        daily,
        benchmark,
        eligibleCampaigns,
      )
      const pareto = analyzeParetoConcentration(campaign)
      const allFindings = [...diagnosticsFindings, ...outlierFindings]
      const scored = prioritizeFindings(allFindings, campaign)
      const insights = buildInsights(
        daily,
        campaign,
        eligibilityRows,
        summary,
        eligibleCampaigns,
        diagnosticsFindings,
        outlierFindings,
        pareto,
        scored,
      )

      setAnalysis({
        daily,
        campaign,
        currency: currencyInfo(snapshot),
        fileName: file.name,
        sourceLabel: source.label,
        eligibility: eligibilityRows,
        eligibilitySummary: summary,
        eligibleCampaigns,
        insights,
        insightsVersion: 0,
      })
      setActiveTab('insights')
      setFileKey((key) => key + 1)
    } catch (err) {
      setAnalysis(null)
      setError(
        err instanceof Error
          ? err.message
          : 'Ocurrió un error inesperado al procesar el archivo.',
      )
    } finally {
      setIsProcessing(false)
    }
  }

  const targets = useMemo(() => buildTargets(targetsInput), [targetsInput])
  const hasTargets =
    targets.ctr != null || targets.cpc != null || targets.cpa != null || targets.conversion_rate != null

  const targetsComparison = useMemo(() => {
    if (!analysis || !hasTargets) return []
    return buildTargetsComparison(analysis.daily, targets)
  }, [analysis, targets, hasTargets])

  function handleTargetsChange(input: TargetsInput) {
    setTargetsInput(input)
    setAnalysis((prev) =>
      prev ? { ...prev, insightsVersion: prev.insightsVersion + 1 } : prev,
    )
  }

  return (
    <div className="app">
      <aside className="sidebar">
        <img src="/logo.png" alt="Logo de Miau" className="sidebar-logo" />
        <h2>Plataforma</h2>
        <label className="field-label" htmlFor="platform-select">Plataforma</label>
        <select
          id="platform-select"
          className="select"
          value={sourceId}
          onChange={(event) => setSourceId(event.target.value)}
        >
          {availableSources.map((item) => (
            <option key={item.id} value={item.id}>
              {item.label}
            </option>
          ))}
        </select>

        <h2>Cargar reporte</h2>
        <input
          key={fileKey}
          type="file"
          className="file-input"
          accept={source.extensions.join(',')}
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void handleFile(file)
          }}
        />
        <p className="caption">
          El formato y las columnas se interpretan según la fuente seleccionada.
        </p>

        {analysis == null ? (
          <>
            <hr className="divider" />
            <p className="caption">
              Los objetivos y opciones avanzadas se habilitan al cargar un archivo.
            </p>
          </>
        ) : (
          <>
            <hr className="divider" />
            <h2>🎯 Objetivos de performance</h2>
            <p className="caption">
              ✍️ Registrar aquí las metas definidas por el supervisor o acordadas con
              el cliente. La app las usa para avisar cuando algo se sale del plan. Si
              una métrica no tiene objetivo, dejar en 0.
            </p>
            <div className="targets">
              <NumberField
                label="CTR objetivo (%)"
                value={targetsInput.target_ctr_pct}
                step={0.1}
                onChange={(value) =>
                  handleTargetsChange({ ...targetsInput, target_ctr_pct: value })
                }
              />
              <NumberField
                label="CPC objetivo (USD)"
                value={targetsInput.target_cpc}
                step={0.01}
                onChange={(value) =>
                  handleTargetsChange({ ...targetsInput, target_cpc: value })
                }
              />
              <NumberField
                label="CPA objetivo (USD)"
                value={targetsInput.target_cpa}
                step={0.01}
                onChange={(value) =>
                  handleTargetsChange({ ...targetsInput, target_cpa: value })
                }
              />
              <NumberField
                label="Tasa de conversión objetivo (%)"
                value={targetsInput.target_cvr_pct}
                step={0.1}
                onChange={(value) =>
                  handleTargetsChange({ ...targetsInput, target_cvr_pct: value })
                }
              />
            </div>
            <div className="info-box" style={{ marginTop: 12 }}>
              ℹ️ Los objetivos cargados son el <strong>norte</strong>: la app compara lo
              real contra lo propuesto. Si el CPC o el CPA superan el objetivo, se
              genera una alerta. Si el CTR o la tasa de conversión caen, también.
            </div>
          </>
        )}

        <div className="template-footer">
          <h2 style={{ marginTop: 0 }}>Plantilla de ejemplo</h2>
          <button
            type="button"
            className="download-btn"
            onClick={() =>
              downloadTextFile(
                buildTemplateCsv(),
                'plantilla_miau_google_ads.csv',
                'text/csv',
              )
            }
          >
            ⬇️ Descargar plantilla CSV
          </button>
        </div>
      </aside>

      <main className="main">
        <div className="title-row">
          <img src="/logo.png" alt="" className="app-logo" aria-hidden="true" />
          <h1 className="title">Miau</h1>
        </div>
        <p className="subtitle">
          <strong>M</strong>arketing <strong>I</strong>ntelligence &amp;{' '}
          <strong>A</strong>utomated <strong>U</strong>nderstanding
        </p>

        {error != null && <div className="error-banner">{error}</div>}
        {isProcessing && (
          <p className="loading">Procesando el reporte y consultando cotizaciones…</p>
        )}

        {analysis == null && !isProcessing ? (
          <Landing />
        ) : analysis != null ? (
          <AnalysisView
            state={analysis}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            targetsComparison={targetsComparison}
          />
        ) : null}
      </main>
    </div>
  )
}

function hasActiveTargets(input: TargetsInput): boolean {
  return (
    input.target_ctr_pct > 0 ||
    input.target_cpc > 0 ||
    input.target_cpa > 0 ||
    input.target_cvr_pct > 0
  )
}

function NumberField(props: {
  label: string
  value: number
  step: number
  onChange: (value: number) => void
}) {
  return (
    <div>
      <label className="field-label">{props.label}</label>
      <input
        className="select"
        type="number"
        min={0}
        step={props.step}
        value={props.value}
        onChange={(event) => {
          const value = Number(event.target.value)
          if (!Number.isNaN(value)) props.onChange(value)
        }}
      />
    </div>
  )
}

function AnalysisView(props: {
  state: AnalysisState
  activeTab: TabId
  onTabChange: (tab: TabId) => void
  targetsComparison: ReturnType<typeof buildTargetsComparison>
}) {
  const { state, activeTab, onTabChange, targetsComparison } = props
  const { daily, campaign, currency } = state

  const totalSpend = sumOf(daily, 'spend_usd')
  const totalClicks = sumOf(daily, 'clicks')
  const totalImpressions = sumOf(daily, 'impressions')
  const totalConversions = sumOf(daily, 'conversions')
  const ctr = totalImpressions > 0 ? totalClicks / totalImpressions : null
  const cpa = totalConversions > 0 ? totalSpend / totalConversions : null

  const dailyTrend = useMemo(() => buildDailyPerformance(daily), [daily])
  const topCampaigns = useMemo(() => topCampaignsBySpend(campaign), [campaign])
  const paretoData = useMemo(() => buildCampaignPareto(campaign), [campaign])

  const campaignColumns = useMemo(() => {
    const keys = new Set<string>()
    for (const row of campaign) {
      for (const key of Object.keys(row)) keys.add(key)
    }
    const priority = [
      'date',
      'campaign',
      'clicks',
      'impressions',
      'conversions',
      'spend',
      'spend_usd',
      'conversion_value',
      'conversion_value_usd',
      'ctr',
      'cpc',
      'cpa',
      'roas',
      'conversion_rate',
      'currency',
      'network',
      'bid_strategy',
      'campaign_status',
    ]
    return [...priority.filter((key) => keys.has(key)), ...[...keys].filter((key) => !priority.includes(key))]
  }, [campaign])

  const dailyColumns = useMemo(() => {
    const keys = new Set<string>()
    for (const row of daily) {
      for (const key of Object.keys(row)) keys.add(key)
    }
    const priority = [
      'date',
      'campaign',
      'network',
      'clicks',
      'impressions',
      'conversions',
      'spend',
      'spend_usd',
      'ctr',
      'cpc',
      'cpa',
      'conversion_rate',
      'currency',
      'impression_share',
      'lost_is_budget',
      'lost_is_rank',
    ]
    return [...priority.filter((key) => keys.has(key)), ...[...keys].filter((key) => !priority.includes(key))]
  }, [daily])

  const campaignDisplay = useMemo(
    () => toDisplayRows(campaign, campaignColumns),
    [campaign, campaignColumns],
  )
  const dailyDisplay = useMemo(
    () => toDisplayRows(daily, dailyColumns),
    [daily, dailyColumns],
  )

  const summaryInsights = state.insights.filter((insight) => insight.question_number > 0)

  return (
    <div>
      <p className="meta-caption">
        {state.sourceLabel} · {state.fileName} · {formatInteger(daily.length)} filas
        diarias · {formatInteger(campaign.length)} campañas · Valores unificados a USD
      </p>
      <p className="meta-caption">
        Cotización de referencia: {currency.provider} · actualizada{' '}
        {currency.updated_at ?? 'sin fecha disponible'} · las cotizaciones se consultan
        en cada análisis.
      </p>

      <KpiCards
        spend={totalSpend}
        impressions={totalImpressions}
        clicks={totalClicks}
        ctr={ctr}
        cpa={cpa}
      />

      <div className="tabs" role="tablist">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            className={`tab-btn ${activeTab === tab.id ? 'active' : ''}`}
            aria-selected={activeTab === tab.id}
            onClick={() => onTabChange(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="tab-panel">
        {activeTab === 'insights' && (
          <InsightsTab
            insights={state.insights}
            summaryInsights={summaryInsights}
            eligibility={state.eligibility}
            eligibilitySummary={state.eligibilitySummary}
            targetsComparison={targetsComparison}
          />
        )}
        {activeTab === 'charts' && (
          <ChartsTab
            dailyTrend={dailyTrend}
            campaign={campaign}
            topCampaigns={topCampaigns}
            paretoData={paretoData}
          />
        )}
        {activeTab === 'campaigns' && (
          <DataTableTab
            title="Performance por campaña"
            columns={displayColumns(campaignColumns)}
            rows={campaignDisplay}
            downloadName="campaign_performance.csv"
          />
        )}
        {activeTab === 'daily' && (
          <DataTableTab
            title="Detalle diario"
            columns={displayColumns(dailyColumns)}
            rows={dailyDisplay}
            downloadName="daily_performance.csv"
          />
        )}
      </div>
    </div>
  )
}

function sumOf(rows: Record<string, CellValue>[], column: string): number {
  let total = 0
  for (const row of rows) {
    const value = row[column]
    if (typeof value === 'number') total += value
  }
  return total
}

export { INEFFICIENCY_TABLE_LIMIT, formatCurrency, formatPercentage, formatReportMarkdown }
