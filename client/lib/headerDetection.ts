import type { CellValue, Row } from './reportParser'
import { ALIAS_TO_CANONICAL, REQUIRED_COLUMNS } from './sources'

export function normalizeHeaderCell(value: CellValue): string {
  if (value == null) return ''
  return value
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
}

export interface IdentifiedHeader {
  headerIndex: number
  canonical: string[]
}

export function identifyHeaderRow(rows: CellValue[][]): IdentifiedHeader {
  let best: { index: number; score: number; canonical: string[] } | null = null
  for (let i = 0; i < rows.length; i++) {
    const canonical: string[] = []
    const seen = new Set<string>()
    let datePresent = false
    let campaignPresent = false
    for (const cell of rows[i]) {
      const normalized = normalizeHeaderCell(cell)
      const match = ALIAS_TO_CANONICAL[normalized]
      if (match && !seen.has(match)) {
        seen.add(match)
        canonical.push(match)
        if (match === 'date') datePresent = true
        if (match === 'campaign') campaignPresent = true
      } else {
        canonical.push('')
      }
    }
    const score = seen.size
    if (datePresent && campaignPresent) {
      return { headerIndex: i, canonical }
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { index: i, score, canonical }
    }
  }
  if (!best || best.score < 2) {
    throw new Error(
      'No se pudo identificar la fila de encabezados del reporte. Verificá que el archivo tenga una fila con los nombres de columna (por ejemplo "Día", "Campaña", "Clics"...).',
    )
  }
  return { headerIndex: best.index, canonical: best.canonical }
}

export function canonicalizeGrid(rows: CellValue[][]): Row[] {
  const { headerIndex, canonical } = identifyHeaderRow(rows)
  const missing = REQUIRED_COLUMNS.filter(
    (column) => !canonical.includes(column),
  )
  if (missing.length > 0) {
    throw new Error(`Faltan columnas obligatorias: ${missing.join(', ')}`)
  }

  const canonicalNames = canonical.map((name, index) =>
    name || `columna_${index}`,
  )

  const result: Row[] = []
  for (let i = headerIndex + 1; i < rows.length; i++) {
    const raw = rows[i]
    if (raw.every((cell) => cell == null || cell.toString().trim() === '')) {
      continue
    }
    const row: Row = {}
    for (let c = 0; c < canonicalNames.length; c++) {
      row[canonicalNames[c]] = raw[c] == null ? null : raw[c]
    }
    result.push(row)
  }
  return result
}
