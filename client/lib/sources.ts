export interface GoogleAdsAdapter {
  id: string
  label: string
  extensions: string[]
}

export const ALIAS_TO_CANONICAL: Record<string, string> = (() => {
  const table: Record<string, string[]> = {
    date: ['día', 'day', 'date'],
    campaign: ['campaña', 'campaign'],
    campaign_status: ['estado de la campaña', 'campaign state', 'campaign status'],
    budget: ['presupuesto', 'budget'],
    budget_name: ['nombre del presupuesto', 'budget name'],
    budget_type: ['tipo de presupuesto', 'budget type'],
    currency: ['código de moneda', 'currency code'],
    status: ['estado', 'status'],
    status_reasons: ['motivos del estado', 'status reasons'],
    clicks: ['clics', 'clicks'],
    impressions: ['impr.', 'impr', 'impressions'],
    conversions: ['conversiones', 'conversions'],
    conversion_value: ['valor de conv.', 'conv. value', 'conversion value'],
    spend: ['costo', 'cost'],
    network: [
      'red',
      'network',
      'network (with search partners)',
      'red (con asociados de búsqueda)',
    ],
    bid_strategy: [
      'estrategia de puja',
      'bid strategy',
      'campaign bid strategy type',
      'tipo de estrategia de oferta de la campaña',
    ],
    impression_share: [
      'cuota de impresiones de búsqueda',
      'search impression share',
    ],
    top_impression_share: [
      'porcentaje de impr. (absoluto parte sup.)',
      'absolute top impression share',
      '% impr. (absoluto parte sup.)',
    ],
    lost_is_rank: [
      'cuota de impresiones perdida por ranking',
      'search lost is (rank)',
      '% impr. perdidas de la búsqueda (ranking)',
      '% impr. perdidas de la busqueda (ranking)',
    ],
    lost_is_budget: [
      'cuota de impresiones perdida por presupuesto',
      'search lost is (budget)',
      'search budget lost impression share',
      '% impr. perdidas de la búsqueda (presupuesto)',
      '% impr. perdidas de la busqueda (presupuesto)',
    ],
  }
  const result: Record<string, string> = {}
  for (const [canonical, aliases] of Object.entries(table)) {
    for (const alias of aliases) result[alias] = canonical
  }
  return result
})()

export const REQUIRED_COLUMNS = [
  'date',
  'campaign',
  'clicks',
  'impressions',
  'conversions',
  'spend',
]

export const googleAdsAdapter: GoogleAdsAdapter = {
  id: 'google_ads',
  label: 'Google Ads',
  extensions: ['.csv', '.xlsx', '.xls'],
}

export const availableSources: GoogleAdsAdapter[] = [googleAdsAdapter]
