export type CellValue = string | number | null
export type Row = Record<string, CellValue>

export interface ParseResult {
  header: string[]
  rows: CellValue[][]
}

export interface ReportData {
  header: string[]
  rows: CellValue[][]
}

function parseDelimited(text: string, delimiter: string): CellValue[][] {
  const rows: CellValue[][] = []
  let current: CellValue[] = []
  let field = ''
  let inQuotes = false
  for (let i = 0; i < text.length; i++) {
    const char = text[i]
    if (inQuotes) {
      if (char === '"') {
        if (text[i + 1] === '"') {
          field += '"'
          i++
        } else {
          inQuotes = false
        }
      } else {
        field += char
      }
    } else if (char === '"') {
      inQuotes = true
    } else if (char === delimiter) {
      current.push(field)
      field = ''
    } else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++
      current.push(field)
      field = ''
      rows.push(current)
      current = []
    } else {
      field += char
    }
  }
  current.push(field)
  rows.push(current)
  return rows
}

export function parseCsv(text: string): CellValue[][] {
  return parseDelimited(text, ',')
}

export function parseReportToGrid(buffer: ArrayBuffer, fileName: string): CellValue[][] {
  const extension = fileName.slice(fileName.lastIndexOf('.')).toLowerCase()
  if (extension === '.csv') {
    return parseCsv(new TextDecoder('utf-8').decode(buffer))
  }
  const workbook = XLSX.read(buffer, { type: 'array' })
  const sheet = workbook.Sheets[workbook.SheetNames[0]]
  const grid = XLSX.utils.sheet_to_json<CellValue[]>(sheet, {
    header: 1,
    raw: true,
    defval: null,
  })
  return grid.map((row) => row.map((cell) => (cell == null ? null : cell)))
}

export function rewrapSingleFieldRows(grid: CellValue[][]): CellValue[][] {
  let rows = grid
  for (let iteration = 0; iteration < 5; iteration++) {
    const hasSingleFieldWithCommas = rows.some(
      (row) => row.length === 1 && typeof row[0] === 'string' && row[0].includes(','),
    )
    if (!hasSingleFieldWithCommas) break
    rows = rows.map((row) =>
      row.length === 1 && typeof row[0] === 'string' && row[0].includes(',')
        ? parseDelimited(row[0], ',')
        : row,
    )
  }
  return rows
}
