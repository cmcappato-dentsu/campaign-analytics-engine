export function downloadTextFile(
  content: string,
  fileName: string,
  mime: string,
): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  document.body.appendChild(anchor)
  anchor.click()
  document.body.removeChild(anchor)
  URL.revokeObjectURL(url)
}

export function toCsv(rows: Record<string, string>[], columns: { key: string; label: string }[]): string {
  const escape = (value: string) => `"${value.replace(/"/g, '""')}"`
  const header = columns.map((column) => escape(column.label)).join(';')
  const lines = rows.map((row) =>
    columns.map((column) => escape(row[column.key] ?? '')).join(';'),
  )
  return '\ufeff' + [header, ...lines].join('\n')
}
