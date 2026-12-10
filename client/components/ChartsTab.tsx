import { useState } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { DailyPerformancePoint } from '../lib/metrics'
import type { Row } from '../lib/reportParser'
import { formatDate } from '../lib/presentation'

interface ChartOption {
  key: string
  label: string
  format: (value: number) => string
}

const CHART_OPTIONS: ChartOption[] = [
  { key: 'spend_usd', label: 'Inversión en USD', format: (v) => v.toFixed(2) },
  { key: 'clicks', label: 'Clics', format: (v) => v.toFixed(0) },
  { key: 'conversions', label: 'Conversiones', format: (v) => v.toFixed(2) },
  {
    key: 'ctr',
    label: 'CTR',
    format: (v) => `${(v * 100).toFixed(1)}%`,
  },
  { key: 'cpa', label: 'CPA en USD', format: (v) => v.toFixed(2) },
]

export default function ChartsTab(props: {
  dailyTrend: DailyPerformancePoint[]
  campaign: Row[]
  topCampaigns: Row[]
  paretoData: (Row & {
    campaign_rank: number
    investment_share: number
    cumulative_investment_share: number
    cumulative_conversion_share: number
  })[]
}) {
  const { dailyTrend, campaign, topCampaigns, paretoData } = props
  const [selected, setSelected] = useState(CHART_OPTIONS[0])

  const trendData = dailyTrend.map((point) => ({
    date: formatDate(point.date),
    value:
      selected.key === 'spend_usd'
        ? point.spend_usd
        : selected.key === 'clicks'
          ? point.clicks
          : selected.key === 'conversions'
            ? point.conversions
            : selected.key === 'ctr'
              ? point.ctr
              : point.cpa,
  }))

  const rankData = topCampaigns.map((row) => ({
    campaign: String(row.campaign ?? ''),
    spend_usd: typeof row.spend_usd === 'number' ? row.spend_usd : 0,
  }))

  const scatterData = campaign
    .filter((row) => typeof row.cpa === 'number')
    .map((row) => ({
      campaign: String(row.campaign ?? ''),
      cpa: row.cpa as number,
      conversions: typeof row.conversions === 'number' ? row.conversions : 0,
      spend_usd: typeof row.spend_usd === 'number' ? row.spend_usd : 0,
      ctr: typeof row.ctr === 'number' ? row.ctr : 0,
    }))

  const paretoLineData = paretoData.map((row) => ({
    rank: row.campaign_rank,
    campaign: String(row.campaign ?? ''),
    'Inversión acumulada': row.cumulative_investment_share,
    'Conversiones acumuladas': row.cumulative_conversion_share,
    'Participación de inversión': row.investment_share,
  }))

  return (
    <div>
      <div className="chart-block">
        <h3>Evolución de performance</h3>
        <select
          className="select"
          style={{ maxWidth: 260, marginBottom: 12 }}
          value={selected.key}
          onChange={(event) => {
            const option = CHART_OPTIONS.find((item) => item.key === event.target.value)
            if (option) setSelected(option)
          }}
        >
          {CHART_OPTIONS.map((option) => (
            <option key={option.key} value={option.key}>
              {option.label}
            </option>
          ))}
        </select>
        <ResponsiveContainer width="100%" height={320}>
          <LineWithPoints data={trendData} label={selected.label} format={selected.format} />
        </ResponsiveContainer>
      </div>

      <div className="chart-row">
        <div className="chart-block">
          <h3>Top 10 campañas por inversión</h3>
          <ResponsiveContainer width="100%" height={360}>
            <BarChart data={rankData} layout="vertical" margin={{ left: 40, right: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" />
              <XAxis
                type="number"
                tickFormatter={(value: number) => value.toLocaleString('es-AR')}
              />
              <YAxis type="category" dataKey="campaign" width={140} tick={{ fontSize: 11 }} />
              <Tooltip
                formatter={(value) => `USD ${Number(value).toLocaleString('es-AR')}`}
              />
              <Bar dataKey="spend_usd" fill="#1c7ed6" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="chart-block">
          <h3>CPA vs. conversiones</h3>
          <ResponsiveContainer width="100%" height={360}>
            <ScatterChart margin={{ left: 10, right: 20, bottom: 20 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" />
              <XAxis
                type="number"
                dataKey="cpa"
                name="CPA"
                tickFormatter={(value: number) => value.toLocaleString('es-AR')}
              />
              <YAxis type="number" dataKey="conversions" name="Conversiones" />
              <Tooltip
                formatter={(value, name) => [Number(value).toLocaleString('es-AR'), String(name)]}
                labelFormatter={() => ''}
              />
              <Scatter data={scatterData} fill="#1c7ed6" fillOpacity={0.7} />
            </ScatterChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="chart-block">
        <h3>Concentración de inversión y conversiones (Pareto)</h3>
        <ResponsiveContainer width="100%" height={360}>
          <ComposedChart data={paretoLineData} margin={{ left: 10, right: 10, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" />
            <XAxis
              dataKey="rank"
              label={{
                value: 'Campañas ordenadas por inversión en USD',
                position: 'insideBottom',
                offset: -10,
              }}
            />
            <YAxis
              tickFormatter={(value: number) => `${(value * 100).toFixed(0)}%`}
            />
            <Tooltip
              formatter={(value: number | string, name: string) => [
                `${(Number(value) * 100).toFixed(1)}%`,
                name,
              ]}
              labelFormatter={(rank) => {
                const row = paretoLineData.find((item) => item.rank === rank)
                return row ? `${rank}. ${row.campaign}` : String(rank)
              }}
            />
            <Legend />
            <Bar dataKey="Participación de inversión" fill="#1c7ed6" fillOpacity={0.35} />
            <Line type="monotone" dataKey="Inversión acumulada" stroke="#f08c00" dot />
            <Line type="monotone" dataKey="Conversiones acumuladas" stroke="#2f9e44" dot />
          </ComposedChart>
        </ResponsiveContainer>
      </div>

      <div className="chart-block">
        <h3>Eficiencia: CTR vs. CPA</h3>
        <ResponsiveContainer width="100%" height={420}>
          <ScatterChart margin={{ left: 10, right: 20, bottom: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" />
            <XAxis
              type="number"
              dataKey="cpa"
              name="CPA en USD"
              tickFormatter={(value: number) => value.toLocaleString('es-AR')}
            />
            <YAxis
              type="number"
              dataKey="ctr"
              name="CTR"
              tickFormatter={(value: number) => `${(value * 100).toFixed(0)}%`}
            />
            <Tooltip
              formatter={(value: number | string, name: string) => {
                if (name === 'CTR') return [`${(Number(value) * 100).toFixed(1)}%`, name]
                return [Number(value).toLocaleString('es-AR'), name]
              }}
            />
            <Scatter data={scatterData} fill="#2f9e44" fillOpacity={0.7} />
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    </div>
  )
}

function LineWithPoints(props: {
  data: { date: string; value: number | null }[]
  label: string
  format: (value: number) => string
}) {
  const data = props.data.map((item) => ({ ...item, value: item.value ?? 0 }))
  return (
    <LineChartAuto data={data} label={props.label} format={props.format} />
  )
}

import {
  LineChart,
} from 'recharts'

function LineChartAuto(props: {
  data: { date: string; value: number }[]
  label: string
  format: (value: number) => string
}) {
  return (
    <LineChart data={props.data} margin={{ left: 10, right: 20, bottom: 10 }}>
      <CartesianGrid strokeDasharray="3 3" stroke="#e9ecef" />
      <XAxis dataKey="date" tick={{ fontSize: 11 }} />
      <YAxis tickFormatter={props.format} />
      <Tooltip formatter={(value) => props.format(Number(value))} />
      <Line type="monotone" dataKey="value" name={props.label} stroke="#1c7ed6" dot={{ r: 3 }} />
    </LineChart>
  )
}
