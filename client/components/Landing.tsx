export default function Landing() {
  return (
    <div>
      <p className="landing-intro">
        Motor de análisis automatizado de campañas que orienta y alinea al equipo de
        paid media.
      </p>
      <div className="landing-info">
        👋 <strong>¿Qué ofrece Miau?</strong> A partir del reporte de campañas, la app
        muestra de un vistazo: KPIs generales, performance por campaña, evolución
        diaria, gráficos de inversión y eficiencia, y alertas automáticas contra los
        objetivos definidos.
        <br />
        <br />
        🧭 <strong>¿Para qué sirve?</strong> Miau es una <strong>guía</strong>:
        orienta, prioriza los hallazgos y alinea al equipo sobre dónde poner el foco.
        No reemplaza el criterio del analista: las decisiones finales y la
        implementación en las plataformas quedan en manos del equipo.
      </div>

      <hr className="divider" />
      <section className="landing-section">
        <h3>📤 Cómo subir el archivo</h3>
        <p>
          <strong>1.</strong> Seleccionar la plataforma en el panel lateral izquierdo.
          Actualmente está disponible <strong>Google Ads</strong>.
        </p>
        <p>
          <strong>2.</strong> Cargar el archivo desde el botón de carga. Formatos
          aceptados: <code>.csv</code>, <code>.xlsx</code> y <code>.xls</code>.
        </p>
        <p>
          <strong>3.</strong> Usar la descarga del <strong>Editor de Informes de
          Google Ads</strong>, no la de la pestaña Campañas. El archivo presenta la
          siguiente estructura:
        </p>
        <table className="landing-table">
          <thead>
            <tr>
              <th>Fila</th>
              <th>Contenido</th>
            </tr>
          </thead>
          <tbody>
            <tr><td>1</td><td>Nombre del reporte</td></tr>
            <tr><td>2</td><td>Rango de fechas</td></tr>
            <tr><td>3</td><td>Encabezados de columnas</td></tr>
            <tr><td>4 en adelante</td><td>Una fila por día, campaña y red</td></tr>
          </tbody>
        </table>
      </section>

      <hr className="divider" />
      <section className="landing-section">
        <h3>📦 Qué datos contiene el reporte</h3>
        <p>
          El reporte se compone de columnas obligatorias y opcionales. Los encabezados
          se aceptan en español o inglés.
        </p>
        <table className="landing-table">
          <thead>
            <tr>
              <th>Columna</th>
              <th>¿Obligatoria?</th>
              <th>Contenido</th>
            </tr>
          </thead>
          <tbody>
            <tr><td><code>Día</code></td><td>Sí</td><td>Fecha de cada registro.</td></tr>
            <tr><td><code>Campaña</code></td><td>Sí</td><td>Nombre de la campaña.</td></tr>
            <tr><td><code>Clics</code></td><td>Sí</td><td>Clics del día.</td></tr>
            <tr><td><code>Impr.</code></td><td>Sí</td><td>Impresiones del día.</td></tr>
            <tr><td><code>Conversiones</code></td><td>Sí</td><td>Conversiones atribuidas.</td></tr>
            <tr><td><code>Costo</code></td><td>Sí</td><td>Inversión del día en la moneda de origen.</td></tr>
            <tr><td><code>Código de moneda</code></td><td>Sí</td><td>Moneda del reporte (por ejemplo, <code>ARS</code> o <code>USD</code>).</td></tr>
            <tr><td><code>Valor de conv.</code></td><td>No</td><td>Valor total de las conversiones; habilita el ROAS.</td></tr>
            <tr><td><code>Estado de la campaña</code></td><td>No</td><td>Estado de la campaña (habilitada, pausada, etc.).</td></tr>
            <tr><td><code>Red</code></td><td>No</td><td>Red de entrega (Búsqueda, Display, etc.).</td></tr>
            <tr><td><code>Estrategia de puja</code></td><td>No</td><td>Estrategia de oferta configurada.</td></tr>
            <tr><td><code>Cuota de impresiones de búsqueda</code></td><td>No</td><td>Porcentaje de impresiones obtenidas.</td></tr>
            <tr><td><code>% de impresiones perdidas por ranking</code></td><td>No</td><td>Impresiones perdidas por ranking.</td></tr>
            <tr><td><code>% de impresiones perdidas por presupuesto</code></td><td>No</td><td>Impresiones perdidas por presupuesto.</td></tr>
          </tbody>
        </table>
        <ul>
          <li><strong>Alcance:</strong> campañas de <strong>Búsqueda</strong>, a nivel campaña.</li>
          <li>
            <strong>Análisis general:</strong> aplica los mismos criterios a todas las
            campañas, sin distinguir todavía entre performance y awareness.
          </li>
          <li>
            <strong>Moneda:</strong> se conserva la moneda de origen y se agrega el
            equivalente en <strong>USD</strong> con la cotización del día.
          </li>
        </ul>
        <div className="landing-warning">
          <strong>Antes de cargar el archivo:</strong> no eliminar ni renombrar
          columnas. Los valores <code>"--"</code> se interpretan como "no disponible"
          (no como cero) y las filas que comienzan con <code>Total:</code> se ignoran
          automáticamente.
        </div>
      </section>

      <hr className="divider" />
      <section className="landing-section">
        <h3>🧭 Cómo cargarlo, paso a paso</h3>
        <ol>
          <li>Seleccionar la plataforma en el panel lateral izquierdo.</li>
          <li>Cargar el reporte.</li>
          <li>
            La app valida las columnas, elimina las filas de totales y convierte los
            importes a USD.
          </li>
          <li>
            Opcional: definir los <strong>objetivos</strong> de CTR, CPC, CPA y tasa de
            conversión en el panel lateral.
          </li>
          <li>
            Revisar los <strong>KPIs</strong> y las pestañas <strong>Insights</strong>,{' '}
            <strong>Gráficos</strong>, <strong>Por campaña</strong> y{' '}
            <strong>Detalle diario</strong>.
          </li>
        </ol>
        <div className="landing-info">
          💡 <strong>Si algo no funciona</strong>, la app indica el problema exacto
          antes de procesar: columna faltante, moneda sin cotización o archivo sin
          filas válidas.
        </div>
      </section>

      <div className="landing-info" style={{ marginTop: 20 }}>
        Cargar un archivo CSV o Excel para comenzar el análisis.
      </div>
    </div>
  )
}
