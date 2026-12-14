import { downloadTextFile, toCsv } from '../lib/download'
import { displayColumns } from '../lib/presentation'

export default function DataTableTab(props: {
  title: string
  columns: { key: string; label: string }[]
  rows: Record<string, string>[]
  downloadName: string
}) {
  function download() {
    downloadTextFile(
      toCsv(props.rows, props.columns),
      props.downloadName,
      'text/csv',
    )
  }

  return (
    <div>
      <h3>{props.title}</h3>
      <div className="table-wrap" style={{ maxHeight: 520 }}>
        <table className="data-table">
          <thead>
            <tr>
              {props.columns.map((column) => (
                <th key={column.key}>{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {props.rows.map((row, index) => (
              <tr key={index}>
                {props.columns.map((column) => (
                  <td key={column.key}>{row[column.key]}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" className="download-btn" style={{ marginTop: 12, width: 'auto', padding: '8px 16px' }} onClick={download}>
        Descargar CSV
      </button>
    </div>
  )
}

export { displayColumns }
