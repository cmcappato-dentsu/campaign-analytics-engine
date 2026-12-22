import type { Row } from './reportParser'

export function isBlank(value: unknown): boolean {
  return value == null || (typeof value === 'string' && value.trim() === '')
}

export function textOf(value: unknown): string {
  return value == null ? '' : value.toString().trim()
}

export function removeSummaryRows(rows: Row[]): Row[] {
  return rows.filter((row) => {
    for (const [column, value] of Object.entries(row)) {
      if (NUMERIC_COLUMNS.includes(column)) continue
      const text = textOf(value).toLowerCase()
      if (text.startsWith('total:')) return false
    }
    return true
  })
}

export function removeInvalidCampaigns(rows: Row[]): Row[] {
  return rows.filter((row) => {
    const campaign = textOf(row.campaign)
    return campaign !== '' && campaign !== '--'
  })
}

export function cleanDate(value: unknown): Date | null {
  const text = textOf(value)
  if (text === '') return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    return parseIsoDate(text)
  }
  return parseDayFirstDate(text)
}

function parseIsoDate(text: string): Date | null {
  const [year, month, day] = text.split('-').map(Number)
  return buildDate(year, month, day)
}

function parseDayFirstDate(text: string): Date | null {
  const match = text.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/)
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  let year = Number(match[3])
  if (year < 100) year += year < 50 ? 2000 : 1900
  return buildDate(year, month, day)
}

function buildDate(year: number, month: number, day: number): Date | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(Date.UTC(year, month - 1, day))
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null
  }
  return date
}

export const NUMERIC_COLUMNS = [
  'budget',
  'clicks',
  'impressions',
  'conversions',
  'conversion_value',
  'spend',
  'impression_share',
  'top_impression_share',
  'lost_is_rank',
  'lost_is_budget',
]

const RATIO_COLUMNS = new Set([
  'impression_share',
  'top_impression_share',
  'lost_is_rank',
  'lost_is_budget',
])

const NULL_TOKENS = new Set(['--', '—', '', 'nan', 'none'])

export function parseNumeric(value: unknown): number | null {
  let text = textOf(value)
  if (NULL_TOKENS.has(text.toLowerCase())) return null
  text = text.replace(/,/g, '').replace(/%/g, '').trim()
  if (text === '') return null
  const parsed = Number(text)
  return Number.isFinite(parsed) ? parsed : null
}

export function cleanNumericColumns(rows: Row[]): Row[] {
  for (const column of NUMERIC_COLUMNS) {
    if (!rows.some((row) => column in row)) continue
    const values = rows.map((row) => parseNumeric(row[column]))
    if (RATIO_COLUMNS.has(column)) {
      const hadPercent = rows.some((row) => textOf(row[column]).includes('%'))
      const maxValue = Math.max(0, ...values.map((v) => v ?? 0))
      if (hadPercent || maxValue > 1) {
        for (let i = 0; i < rows.length; i++) {
          rows[i][column] = values[i] == null ? null : values[i]! / 100
        }
        continue
      }
    }
    for (let i = 0; i < rows.length; i++) {
      rows[i][column] = values[i]
    }
  }
  return rows
}

export function deriveImpressionShare(rows: Row[]): void {
  const hasShare = rows.some((row) => 'impression_share' in row && row.impression_share != null)
  if (hasShare) return
  const hasLost = rows.some(
    (row) => 'lost_is_budget' in row && 'lost_is_rank' in row,
  )
  if (!hasLost) return
  for (const row of rows) {
    const budget = row.lost_is_budget
    const rank = row.lost_is_rank
    if (typeof budget === 'number' && typeof rank === 'number') {
      row.impression_share = Math.min(1, Math.max(0, 1 - budget - rank))
    }
  }
}

export function cleanReport(rows: Row[]): Row[] {
  let result = removeSummaryRows(rows)
  result = removeInvalidCampaigns(result)
  for (const row of result) {
    row.date = cleanDate(row.date)
  }
  cleanNumericColumns(result)
  deriveImpressionShare(result)
  return result
}
