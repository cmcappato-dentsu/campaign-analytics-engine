import { formatCurrency, formatInteger, formatPercentage } from '../lib/presentation'

export default function KpiCards(props: {
  spend: number
  impressions: number
  clicks: number
  ctr: number | null
  cpa: number | null
}) {
  const items = [
    { label: '💰 Inversión', value: formatCurrency(props.spend) },
    { label: '👁️ Impresiones', value: formatInteger(props.impressions) },
    { label: '👆 Clics', value: formatInteger(props.clicks) },
    { label: '📈 CTR', value: formatPercentage(props.ctr) },
    { label: '🎯 CPA', value: formatCurrency(props.cpa) },
  ]
  return (
    <div className="kpi-grid">
      {items.map((item) => (
        <div key={item.label} className="kpi-card">
          <div className="kpi-label">{item.label}</div>
          <div className="kpi-value">{item.value}</div>
        </div>
      ))}
    </div>
  )
}
