import { useState } from 'react'
import type { CampaignInsight, InsightStatus } from '../lib/reporting'
import type { EligibilityRow, EligibilitySummary } from '../lib/eligibility'
import type { TargetComparisonRow } from '../lib/targets'
import { INEFFICIENCY_TABLE_LIMIT, formatReportMarkdown } from '../lib/reporting'
import { downloadTextFile } from '../lib/download'
import { formatCurrency, formatInteger } from '../lib/presentation'

const STATUS_META: Record<InsightStatus, { icon: string; label: string; color: string; background: string }> = {
  critical: { icon: '🔴', label: 'Acción urgente', color: '#e03131', background: '#fff5f5' },
  warning: { icon: '🟡', label: 'Para revisar', color: '#f08c00', background: '#fff9db' },
  ok: { icon: '🟢', label: 'En orden', color: '#2f9e44', background: '#ebfbee' },
  info: { icon: '🔵', label: 'Informativo', color: '#1c7ed6', background: '#e7f5ff' },
}

interface CpaInefficientRow {
  campaign: string
  cpa: number
  ratio: number
  conversions: number
  excess_cost: number
}

export default function InsightsTab(props: {
  insights: CampaignInsight[]
  summaryInsights: CampaignInsight[]
  eligibility: EligibilityRow[]
  eligibilitySummary: EligibilitySummary
  targetsComparison: TargetComparisonRow[]
}) {
  const { insights, summaryInsights, eligibility, eligibilitySummary, targetsComparison } = props
  const [showRemaining, setShowRemaining] = useState(false)

  const question3 = insights.find((insight) => insight.question_number === 3)
  const cpaRows: CpaInefficientRow[] =
    question3 != null
      ? ((question3.supporting_data.cpa_inefficient as CpaInefficientRow[]) ?? [])
      : []
  const remaining = cpaRows.slice(INEFFICIENCY_TABLE_LIMIT)

  function scrollToInsight(questionNumber: number) {
    document
      .getElementById(`insight-${questionNumber}`)
      ?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div>
      <h2 className="section-heading">🎯 Lectura rápida de la cuenta</h2>
      <p className="caption">
        Cada bloque responde una pregunta clave y te marca de un vistazo si hay que
        actuar.
      </p>

      <details className="detail-card">
        <summary style={{ cursor: 'pointer', fontWeight: 600 }}>
          📋 Elegibilidad de campañas para análisis
        </summary>
        <div className="kpi-grid" style={{ gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', marginTop: 12 }}>
          <EligibilityMetric label="Total campañas" value={eligibilitySummary.total_campaigns} />
          <EligibilityMetric label="✅ Elegibles" value={eligibilitySummary.eligible} />
          <EligibilityMetric label="🟡 Volumen insuficiente" value={eligibilitySummary.insufficient_volume} />
          <EligibilityMetric label="🔴 Gasto sin resultados" value={eligibilitySummary.spend_no_results} />
        </div>
        <EligibilityTable rows={eligibility} />
      </details>

      {targetsComparison.length > 0 && (
        <div style={{ marginTop: 20 }}>
          <h3 style={{ marginBottom: 4 }}>🎯 Objetivos vs performance</h3>
          <p className="caption">
            Compara lo real contra tus metas. 🟢 = en objetivo o mejor; 🔴 = te
            alejaste y conviene revisarlo.
          </p>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Métrica</th>
                  <th>Real</th>
                  <th>Objetivo</th>
                  <th>Desvío vs objetivo</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {targetsComparison.map((row) => (
                  <tr key={row.metric}>
                    <td>{row.metric}</td>
                    <td>{row.actual}</td>
                    <td>{row.target}</td>
                    <td>{row.deviation}</td>
                    <td>{row.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <h3 style={{ marginTop: 26, marginBottom: 4 }}>🔎 Resumen de un vistazo</h3>
      <p className="caption">
        Semáforo de las 7 preguntas. Hacé clic en cualquier tarjeta para ir al
        detalle. Empezá por los bloques en 🔴 y 🟡: son los que necesitan decisión.
      </p>
      <div className="summary-grid">
        {summaryInsights.map((insight) => {
          const meta = STATUS_META[insight.status] ?? STATUS_META.info
          const title = insight.title || insight.question
          return (
            <a
              key={insight.question_number}
              className="insight-card"
              href={`#insight-${insight.question_number}`}
              style={{ borderLeftColor: meta.color, backgroundColor: meta.background }}
              onClick={(event) => {
                event.preventDefault()
                scrollToInsight(insight.question_number)
              }}
            >
              <div className="eyebrow">Pregunta {insight.question_number}</div>
              <div className="card-title">{title}</div>
              <div className="status" style={{ color: meta.color }}>
                {meta.icon} {meta.label}
              </div>
            </a>
          )
        })}
      </div>

      <h3 style={{ marginTop: 26, marginBottom: 10 }}>📌 Detalle pregunta por pregunta</h3>
      {insights.map((insight) => {
        const meta = STATUS_META[insight.status] ?? STATUS_META.info
        const title = insight.title || insight.question
        return (
          <div key={insight.question_number} className="detail-card" id={`insight-${insight.question_number}`}>
            <h4>
              {meta.icon} {insight.question_number}. {title}{' '}
              <span className="status-badge" style={{ color: meta.color }}>
                · {meta.label}
              </span>
            </h4>
            <div className="detail-answer">
              {insight.answer.split('\n').map((line, index) => (
                <p key={index} style={{ margin: index === 0 ? 0 : 6 }}>
                  {line.replace(/^\s*-\s/, '• ').replace(/\*\*/g, '').replace(/`/g, '').replace(/_/g, '')}
                </p>
              ))}
            </div>
            {insight.question_number === 3 && remaining.length > 0 && (
              <div style={{ marginTop: 10 }}>
                <button
                  type="button"
                  className="download-btn"
                  style={{ width: 'auto', padding: '6px 14px' }}
                  onClick={() => setShowRemaining((value) => !value)}
                >
                  {showRemaining
                    ? 'Ocultar campañas restantes'
                    : `Ver las ${remaining.length} campañas restantes`}
                </button>
                {showRemaining && (
                  <div className="table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Campaña</th>
                          <th>CPA</th>
                          <th>vs. mediana</th>
                          <th>Conversiones</th>
                          <th>Exceso estimado</th>
                        </tr>
                      </thead>
                      <tbody>
                        {remaining.map((row) => (
                          <tr key={row.campaign}>
                            <td>{row.campaign}</td>
                            <td>{formatCurrency(row.cpa)}</td>
                            <td>{row.ratio.toFixed(1)}×</td>
                            <td>{formatInteger(row.conversions)}</td>
                            <td>{formatCurrency(row.excess_cost)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        )
      })}

      <button
        type="button"
        className="download-btn"
        style={{ width: 'auto', padding: '8px 16px' }}
        onClick={() =>
          downloadTextFile(
            formatReportMarkdown(insights),
            'reporte_miau.md',
            'text/markdown',
          )
        }
      >
        📄 Descargar reporte completo (Markdown)
      </button>
    </div>
  )
}

function EligibilityMetric(props: { label: string; value: number }) {
  return (
    <div className="kpi-card">
      <div className="kpi-label">{props.label}</div>
      <div className="kpi-value">{props.value}</div>
    </div>
  )
}

function EligibilityTable({ rows }: { rows: EligibilityRow[] }) {
  const columns = [
    { key: 'campaign', label: 'Campaña' },
    { key: 'eligibility_status', label: 'Estado' },
    { key: 'eligibility_reason', label: 'Motivo' },
    { key: 'is_eligible', label: '¿Elegible?' },
  ] as const
  const statusLabels: Record<string, string> = {
    eligible: 'Elegible para análisis',
    insufficient_volume: 'Volumen insuficiente',
    insufficient_history: 'Historial insuficiente (< 7 días)',
    spend_no_results: 'Gasto sin resultados',
  }
  return (
    <div className="table-wrap" style={{ maxHeight: 300 }}>
      <table className="data-table">
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key}>{column.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.campaign}>
              <td>{row.campaign}</td>
              <td>{statusLabels[row.eligibility_status] ?? row.eligibility_status}</td>
              <td>{row.eligibility_reason}</td>
              <td>{row.is_eligible ? 'Sí' : 'No'}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
