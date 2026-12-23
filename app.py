import streamlit as st
import altair as alt
import html as html_lib
import math
import os
import re
import pandas as pd
from pathlib import Path
from tempfile import NamedTemporaryFile
from dotenv import load_dotenv
from streamlit_shadcn_ui import metric_card

# Cargar variables de entorno desde .env
load_dotenv()

from src.analysis import (
    build_campaign_pareto,
    build_daily_performance,
    top_campaigns_by_spend,
)
from src.sources import available_sources
from src.pipeline import run_ingestion_pipeline
from src.presentation import (
    format_currency,
    format_integer,
    format_percentage,
    to_display_frame,
)
from src.eligibility import evaluate_eligibility, get_eligible_campaigns, get_eligibility_summary
from src.diagnostics import run_diagnostics, calculate_benchmark, build_persistence_tracker
from src.outliers import run_outlier_detection
from src.pareto import analyze_pareto_concentration
from src.scoring import prioritize_findings
from src.reporting import (
    INEFFICIENCY_TABLE_LIMIT,
    build_full_report,
    format_report_markdown,
    build_enhanced_report,
)


TEMPLATE_HEADERS = [
    "Día",
    "Campaña",
    "Clics",
    "Impr.",
    "Conversiones",
    "Costo",
    "Código de moneda",
    "Estado de la campaña",
    "Red",
    "Estrategia de puja",
    "Valor de conv.",
]

TEMPLATE_EXAMPLE = [
    "2026-08-01",
    "Campaña de ejemplo",
    "100",
    "1000",
    "10",
    "50.00",
    "USD",
    "Habilitada",
    "Búsqueda de Google",
    "Maximizar conversiones",
    "500.00",
]


def build_template_csv() -> bytes:
    """Genera una plantilla CSV compatible con el adaptador de Google Search."""

    lines = [
        "Plantilla Miau - Google Search",
        "Rango de fechas",
        ",".join(TEMPLATE_HEADERS),
        ",".join(TEMPLATE_EXAMPLE),
    ]
    return "\n".join(lines).encode("utf-8-sig")


PAGE_SIZES = (10, 25, 50)
SORT_NONE = "Sin orden"
_EMPTY_CELLS = {"", "—", "nan", "None"}
_DATE_CELL = re.compile(r"^\d{2}/\d{2}/\d{4}$")
_NUMBER_CELL = re.compile(r"^(?:USD\s*)?([+-]?\d[\d.,]*)\s*(%|×|x)?$")


def _sort_key(value) -> tuple:
    """Clave de orden para celdas ya formateadas (montos, porcentajes, fechas, texto)."""

    text = "" if pd.isna(value) else str(value).strip()
    if text in _EMPTY_CELLS:
        return (2, 0.0, "")
    if _DATE_CELL.match(text):
        day, month, year = text.split("/")
        return (0, float(int(year) * 10000 + int(month) * 100 + int(day)), "")
    match = _NUMBER_CELL.match(text)
    if match:
        number = match.group(1)
        if "," in number:
            number = number.replace(".", "").replace(",", ".")
        elif re.fullmatch(r"[+-]?\d{1,3}(\.\d{3})+", number):
            number = number.replace(".", "")
        try:
            return (0, float(number), "")
        except ValueError:
            pass
    return (1, 0.0, text.lower())


def _sorted_positions(values: list, descending: bool) -> list[int]:
    """Posiciones ordenadas; las celdas vacías van siempre al final."""

    keyed = [(_sort_key(value), position) for position, value in enumerate(values)]
    filled = [item for item in keyed if item[0][0] != 2]
    empty = [item for item in keyed if item[0][0] == 2]
    filled.sort(key=lambda item: item[0], reverse=descending)
    return [position for _, position in filled + empty]


def _shift_page(page_key: str, delta: int) -> None:
    st.session_state[page_key] = st.session_state.get(page_key, 1) + delta


def render_paginated_table(df: pd.DataFrame, key: str) -> None:
    """Tabla HTML paginada y ordenable: títulos en negrita, cuerpo en peso normal."""

    size_key = f"{key}::size"
    page_key = f"{key}::page"
    sort_key = f"{key}::sort"
    direction_key = f"{key}::direction"

    size_col, sort_col, direction_col = st.columns([1, 2, 1])
    size = size_col.selectbox("Filas por página", PAGE_SIZES, index=0, key=size_key)
    column = sort_col.selectbox("Ordenar por", [SORT_NONE, *df.columns], key=sort_key)
    direction = direction_col.selectbox(
        "Sentido", ["Ascendente", "Descendente"], key=direction_key,
        disabled=column == SORT_NONE,
    )

    if column != SORT_NONE:
        positions = _sorted_positions(
            df[column].tolist(), descending=direction == "Descendente"
        )
        df = df.iloc[positions]

    total = len(df)
    pages = max(1, math.ceil(total / size))
    page = min(max(st.session_state.get(page_key, 1), 1), pages)
    st.session_state[page_key] = page

    start = (page - 1) * size
    chunk = df.iloc[start:start + size]

    head = "".join(f"<th>{html_lib.escape(str(col))}</th>" for col in df.columns)
    body = "".join(
        "<tr>"
        + "".join(
            f"<td>{html_lib.escape('' if pd.isna(value) else str(value))}</td>"
            for value in row
        )
        + "</tr>"
        for row in chunk.itertuples(index=False)
    )
    st.html(
        '<div class="miau-table-wrap"><table class="miau-table">'
        f"<thead><tr>{head}</tr></thead><tbody>{body}</tbody></table></div>"
    )

    if pages > 1:
        prev_col, info_col, next_col = st.columns([1, 2, 1])
        prev_col.button(
            "← Anterior", key=f"{key}::prev", disabled=page <= 1,
            on_click=_shift_page, args=(page_key, -1),
        )
        info_col.markdown(f"Página {page} de {pages} · {total} filas")
        next_col.button(
            "Siguiente →", key=f"{key}::next", disabled=page >= pages,
            on_click=_shift_page, args=(page_key, 1),
        )


ASSETS_DIR = Path(__file__).parent / "assets"
LOGO_PATH = ASSETS_DIR / "logo.png"
FAVICON_PATH = ASSETS_DIR / "favicon.png"

st.set_page_config(
    page_title="Miau",
    page_icon=str(FAVICON_PATH),
    layout="wide"
)

st.logo(str(LOGO_PATH), size="large")


# --- TEMA DE GRÁFICOS (Altair) ---
MIAU_FONT = "Verdana, Geneva, sans-serif"
# Series de datos: solo colores secundarios de la marca (Purple, Light Blue, Teal, Red, Light Green, Pink)
MIAU_PALETTE = ["#646ED2", "#00D2E6", "#008287", "#FF5023", "#AAFF6E", "#F0BEBE"]


@alt.theme.register("miau", enable=True)
def _miau_altair_theme():
    return alt.theme.ThemeConfig({
        "config": {
            "background": "transparent",
            "font": MIAU_FONT,
            "view": {"stroke": None},
            "title": {
                "font": MIAU_FONT,
                "fontSize": 14,
                "fontWeight": 600,
                "color": "#000000",
                "anchor": "start",
            },
            "axis": {
                "labelFont": MIAU_FONT,
                "titleFont": MIAU_FONT,
                "labelColor": "#000000",
                "titleColor": "#000000",
                "titleFontWeight": 500,
                "labelFontSize": 12,
                "titleFontSize": 12,
                "gridColor": "#B4B9C3",
                "domainColor": "#323232",
                "tickColor": "#323232",
            },
            "legend": {
                "labelFont": MIAU_FONT,
                "titleFont": MIAU_FONT,
                "labelColor": "#000000",
                "titleColor": "#000000",
            },
            "range": {"category": MIAU_PALETTE},
            "line": {"color": "#646ED2", "strokeWidth": 2},
            "point": {"color": "#646ED2", "filled": True},
            "bar": {"color": "#646ED2", "cornerRadiusEnd": 3},
            "circle": {"color": "#646ED2"},
        }
    })


# --- SELECCIÓN DE PLATAFORMA Y UPLOAD EN SIDEBAR (colapsible nativo ☰) ---
st.html("""
    <style>
    [data-testid="stSidebarContent"] {
        display: flex;
        flex-direction: column;
        height: 100%;
    }
    [data-testid="stSidebarUserContent"] {
        display: flex;
        flex: 1;
        flex-direction: column;
        min-height: 0;
        padding-bottom: 0;
    }
    [data-testid="stSidebarUserContent"] > div:has(.st-key-template_footer) {
        display: flex;
        flex: 1;
        min-height: 0;
    }
    [data-testid="stSidebarUserContent"] [data-testid="stVerticalBlock"]:has(
        > [data-testid="stLayoutWrapper"] > .st-key-template_footer
    ) {
        flex: 1;
        overflow-y: auto;
    }
    [data-testid="stSidebar"] [data-testid="stLayoutWrapper"]:has(> .st-key-template_footer) {
        position: sticky;
        bottom: 0;
        z-index: 10;
        flex-shrink: 0;
        margin-top: auto;
        padding-block: 0.75rem;
        border-top: 1px solid #323232;
        background: #B4B9C3;
        isolation: isolate;
    }
    /* Chrome de Streamlit: barra superior, menú y decoración */
    [data-testid="stHeader"] { background: transparent; }
    /* Se oculta el menú (Settings incluido) pero no stToolbar: ahí vive el botón para reabrir la barra lateral */
    [data-testid="stMainMenu"],
    [data-testid="stAppDeployButton"],
    [data-testid="stDecoration"],
    [data-testid="stStatusWidget"] { display: none !important; }

    /* Tipografía y jerarquía */
    /* La fuente del tema de Streamlit se aplica a cada elemento, así que la
       tipografía tiene que forzarse en el texto. Se excluyen los íconos de Material. */
    .stApp { color: #000000; }
    .stApp :not([class*="material"]):not([data-testid="stIconMaterial"]):not(svg):not(svg *) {
        font-family: Verdana, Geneva, sans-serif !important;
    }
    .block-container { padding-top: 2.5rem; }
    h1, h2, h3 { text-transform: uppercase; }
    h1 { font-size: 2.5rem !important; font-weight: 750 !important; letter-spacing: -0.025em; line-height: 1.1 !important; }
    h2 { font-size: 1.6rem !important; font-weight: 700 !important; letter-spacing: -0.015em; margin-top: 1rem !important; }
    h3 { font-size: 18px !important; font-weight: 700 !important; letter-spacing: -0.01em; margin-top: 1rem !important; margin-bottom: 0.4rem !important; }
    /* Texto de cuerpo: 12px. El código inline (.csv, .xlsx) toma el mismo tamaño */
    [data-testid="stMarkdownContainer"] code { font-size: 12px; }
    [data-testid="stMarkdownContainer"],
    [data-testid="stWidgetLabel"] p,
    [data-testid="stSelectbox"] div[data-baseweb="select"] { font-size: 12px; }
    /* Subtítulos y captions: gris legible y más pequeños que los títulos */
    [data-testid="stCaptionContainer"],
    [data-testid="stCaptionContainer"] p { color: #000000 !important; font-size: 16px; line-height: 1.5; }
    [data-testid="stCaptionContainer"] strong { color: #000000; font-weight: 600; }
    hr { border-color: #B4B9C3 !important; margin: 0 !important; }
    /* Separadores más compactos que el margen por defecto de st.divider */
    [data-testid="stDivider"] { margin: 0.6rem 0 !important; }

    /* Pestañas: subrayado fino en vez de la barra de Streamlit */
    [data-baseweb="tab-list"] { gap: 4px; border-bottom: 1px solid #B4B9C3; }
    button[data-baseweb="tab"] { font-weight: 500; color: #323232; padding: 0.5rem 0.9rem; }
    button[data-baseweb="tab"][aria-selected="true"] { color: #000000; font-weight: 600; }
    [data-baseweb="tab-highlight"] { background-color: #646ED2 !important; height: 2px !important; }

    /* Tarjetas, alertas, expanders, tablas y botones */
    [data-testid="stVerticalBlockBorderWrapper"]:has(> div > [data-testid="stVerticalBlock"]) {
        border-radius: 12px;
        border: 1px solid #B4B9C3;
    }
    [data-testid="stAlert"] { border-radius: 10px; border: none; }
    [data-testid="stExpander"] { border: 1px solid #B4B9C3; border-radius: 10px; box-shadow: none; }
    [data-testid="stExpander"] summary p { font-weight: 600; }
    [data-testid="stDataFrame"] { border: 1px solid #B4B9C3; border-radius: 10px; overflow: hidden; }
    [data-testid="stBaseButton-secondary"] { border-radius: 8px; border-color: #323232; }

    /* Look de tarjetas: fondo tenue, paneles blancos con borde y sombra suave */
    .stApp { background: #E6E6E6; }
    [data-testid="stSidebar"] { background: #B4B9C3; border-right: 1px solid #323232; }
    [data-testid="stSidebar"], [data-testid="stSidebar"] * { color: #000000; }
    [data-testid="stSidebar"] input, [data-testid="stSidebar"] [data-testid="stFileUploader"] section * { color: #000000; }
    [data-testid="stFileUploader"] section {
        background: #E6E6E6;
        border: 1px dashed #B4B9C3;
        border-radius: 12px;
    }
    [data-testid="stFileUploader"] section:hover { border-color: #323232; }
    /* Archivo cargado: el ícono de tipo tenía fondo negro y, con texto negro, quedaba invisible */
    [data-testid="stFileChip"] > div:first-child { background: #E6E6E6; color: #000000; }
    /* Barra lateral: mismos tamaños que el resto de la app (cuerpo 12px, captions 16px) */
    [data-testid="stSidebar"] [data-testid="stFileChip"] div,
    [data-testid="stSidebar"] button p,
    [data-testid="stSidebar"] [data-testid="stMarkdownContainer"] { font-size: 12px; }
    [data-testid="stSidebar"] [data-testid="stCaptionContainer"] p { font-size: 14px; }

    /* Alertas: un solo borde de la paleta, sin acentos de color */
    [data-testid="stAlertContainer"] {
        background: #FFFFFF;
        border: 1px solid #B4B9C3;
        border-radius: 12px;
    }
    [data-testid="stAlertContainer"] p { color: #000000; }

    /* Botones: primario oscuro y secundarios como tarjetas */
    [data-testid="stBaseButton-primary"] {
        background: #646ED2;
        border: 1px solid #646ED2;
        color: #FFFFFF;
        border-radius: 10px;
        font-weight: 600;
    }
    [data-testid="stBaseButton-secondary"],
    [data-testid="stDownloadButton"] button {
        background: #E6E6E6;
        color: #000000;
        border-radius: 10px;
        border-color: #323232;
        font-weight: 600;
        box-shadow: 0 1px 2px rgba(24, 24, 27, 0.04);
    }
    /* Tablas paginadas: solo el título va en negrita */
    .miau-table-wrap { overflow-x: auto; border: 1px solid #B4B9C3; border-radius: 10px; background: #E6E6E6; }
    .miau-table { width: 100%; border-collapse: collapse; font-size: 0.9rem; color: #000000; }
    .miau-table th { font-weight: 700; text-align: left; padding: 0.5rem 0.7rem; border-bottom: 1px solid #B4B9C3; white-space: nowrap; }
    .miau-table td { font-weight: 400; padding: 0.45rem 0.7rem; border-bottom: 1px solid #B4B9C3; white-space: nowrap; }
    .miau-table tr:last-child td { border-bottom: none; }
    /* Tablas markdown de las respuestas de Insights: mismo estilo que las paginadas */
    [data-testid="stMarkdownContainer"] table {
        width: 100%; border-collapse: collapse;
        font-size: 12px; color: #000000; background: #E6E6E6;
        border: 1px solid #B4B9C3; border-radius: 10px;
    }
    [data-testid="stMarkdownContainer"] th { font-weight: 700; text-align: left; white-space: nowrap; padding: 0.5rem 0.7rem; border-bottom: 1px solid #B4B9C3; }
    [data-testid="stMarkdownContainer"] td { font-weight: 400; white-space: nowrap; padding: 0.45rem 0.7rem; border-bottom: 1px solid #B4B9C3; }
    [data-testid="stMarkdownContainer"] td strong { font-weight: 400; }
    [data-testid="stMarkdownContainer"] tr:last-child td { border-bottom: none; }
    </style>
""")
with st.sidebar:
    sources = available_sources()
    source_id = st.selectbox(
        "Plataforma",
        options=list(sources),
        format_func=lambda value: sources[value].label,
    )
    source = sources[source_id]

    uploaded_file = st.file_uploader(
        "Cargar un reporte",
        type=[extension.lstrip(".") for extension in source.extensions],
        help="El formato y las columnas se interpretan según la fuente seleccionada.",
    )

    if uploaded_file is None:
        st.divider()
        st.caption("Los objetivos y opciones avanzadas se habilitan al cargar un archivo.")
    else:
        st.divider()
        st.subheader("Objetivos de performance")
        st.caption(
            "Registrar aquí las metas definidas por el supervisor o acordadas "
            "con el cliente. La app las usa para avisar cuando algo se sale del "
            "plan. Los valores precargados son **un ejemplo básico**: conviene "
            "editarlos con las metas reales. Si una métrica no tiene objetivo, dejar en 0."
        )
        target_ctr = st.number_input("CTR objetivo (%)", min_value=0.0, value=2.0, step=0.1, format="%.2f", help="Porcentaje de clics sobre impresiones que se busca alcanzar. Ejemplo: 2%.") / 100
        target_cpc = st.number_input("CPC objetivo (USD)", min_value=0.0, value=0.50, step=0.01, format="%.2f", help="Monto máximo que se busca pagar por cada clic. Ejemplo: USD 0,50.")
        target_cpa = st.number_input("CPA objetivo (USD)", min_value=0.0, value=10.0, step=0.01, format="%.2f", help="Monto máximo que se busca pagar por cada conversión. Ejemplo: USD 10.")
        target_cvr = st.number_input("Tasa de conversión objetivo (%)", min_value=0.0, value=5.0, step=0.1, format="%.2f", help="Porcentaje de clics que se busca que terminen en conversión. Ejemplo: 5%.") / 100
        targets = {
            "ctr": target_ctr or None,
            "cpc": target_cpc or None,
            "cpa": target_cpa or None,
            "conversion_rate": target_cvr or None,
        }

        st.info(
            "**¿Para qué sirve esto?**\n\n"
            "- Los objetivos cargados son el **norte**: la app compara lo real contra lo propuesto.\n"
            "- Si el CPC o el CPA superan el objetivo, se genera una alerta. Si el CTR o la tasa de conversión caen, también.\n"
            "- En la pestaña **Insights** hay una tabla que resume: cuánto se viene obteniendo, cuánto se busca y cuánto falta (o sobra).\n\n"
            "**Tip:** si una métrica no tiene objetivo, dejar en 0 y la app la ignora. "
            "Los números se pueden cambiar y todo se actualiza solo, sin recargar."
        )

    with st.container(key="template_footer"):
        st.subheader("Plantilla de ejemplo")
        st.download_button(
            "Descargar plantilla CSV",
            icon=":material/download:",
            data=build_template_csv(),
            file_name="plantilla_miau_google_search.csv",
            mime="text/csv",
        )

suffix = None
if uploaded_file is not None:
    suffix = "." + uploaded_file.name.rsplit(".", 1)[-1].lower()


st.title("MIAU")

st.caption("**M**arketing **I**ntelligence & **A**utomated **U**nderstanding")

if uploaded_file is None:
    st.write(
        "Motor de análisis automatizado de campañas que orienta y alinea al equipo de paid media."
    )
    st.info(
        "**¿Qué ofrece Miau?** A partir del reporte de campañas, la app muestra de un vistazo: KPIs generales, performance por campaña, evolución diaria, gráficos de inversión y eficiencia, y alertas automáticas contra los objetivos definidos.\n\n"
        "**¿Para qué sirve?** Miau es una **guía**: orienta, prioriza los hallazgos y alinea al equipo sobre dónde poner el foco. No reemplaza el criterio del analista: las decisiones finales y la implementación en las plataformas quedan en manos del equipo."
    )

    st.divider()
    st.subheader("Cómo subir el archivo")
    st.markdown(
        "**1. Seleccionar la plataforma** en el panel lateral izquierdo. "
        "Actualmente está disponible **Google Search**."
    )
    st.markdown(
        "**2. Cargar el archivo** desde el botón de carga. Formatos aceptados: "
        "`.csv`, `.xlsx` y `.xls`."
    )
    st.markdown(
        "**3. Usar la descarga del Editor de Informes de Google Search**, no la de "
        "la pestaña Campañas. El archivo presenta la siguiente estructura:"
    )
    st.markdown(
        "| Fila | Contenido |\n"
        "|---|---|\n"
        "| 1 | Nombre del reporte |\n"
        "| 2 | Rango de fechas |\n"
        "| 3 | Encabezados de columnas |\n"
        "| 4 en adelante | Una fila por día, campaña y red |"
    )

    st.divider()
    st.subheader("Qué datos contiene el reporte")
    st.markdown(
        "El reporte se compone de columnas obligatorias y opcionales. "
        "Los encabezados se aceptan en español o inglés."
    )
    st.markdown(
        "| Columna | ¿Obligatoria? | Contenido |\n"
        "|---|---|---|\n"
        "| `Día` | Sí | Fecha de cada registro. |\n"
        "| `Campaña` | Sí | Nombre de la campaña. |\n"
        "| `Clics` | Sí | Clics del día. |\n"
        "| `Impr.` | Sí | Impresiones del día. |\n"
        "| `Conversiones` | Sí | Conversiones atribuidas. |\n"
        "| `Costo` | Sí | Inversión del día en la moneda de origen. |\n"
        "| `Código de moneda` | Sí | Moneda del reporte (por ejemplo, `ARS` o `USD`). |\n"
        "| `Valor de conv.` | No | Valor total de las conversiones; habilita el ROAS. |\n"
        "| `Estado de la campaña` | No | Estado de la campaña (habilitada, pausada, etc.). |\n"
        "| `Red` | No | Red de entrega (Búsqueda, Display, etc.). |\n"
        "| `Estrategia de puja` | No | Estrategia de oferta configurada. |\n"
        "| `Cuota de impresiones de búsqueda` | No | Porcentaje de impresiones obtenidas. |\n"
        "| `% de impresiones perdidas por ranking` | No | Impresiones perdidas por ranking. |\n"
        "| `% de impresiones perdidas por presupuesto` | No | Impresiones perdidas por presupuesto. |"
    )
    st.markdown(
        "- **Alcance:** campañas de **Búsqueda**, a nivel campaña.\n"
        "- **Análisis general:** aplica los mismos criterios a todas las campañas, "
        "sin distinguir todavía entre performance y awareness.\n"
        "- **Moneda:** se conserva la moneda de origen y se agrega el equivalente "
        "en **USD** con la cotización del día."
    )
    st.warning(
        '**Antes de cargar el archivo:** no eliminar ni renombrar columnas. '
        'Los valores `"--"` se interpretan como “no disponible” (no como cero) '
        "y las filas que comienzan con `Total:` se ignoran automáticamente."
    )

    st.divider()
    st.subheader("Cómo cargarlo, paso a paso")
    st.markdown(
        "1. Seleccionar la plataforma en el panel lateral izquierdo.\n"
        "2. Cargar el reporte.\n"
        "3. La app valida las columnas, elimina las filas de totales y convierte "
        "los importes a USD.\n"
        "4. Opcional: definir los **objetivos** de CTR, CPC, CPA y tasa de "
        "conversión en el panel lateral.\n"
        "5. Revisar los **KPIs** y las pestañas **Insights**, **Gráficos**, "
        "**Por campaña** y **Detalle diario**. El **resumen ejecutivo con IA** "
        "es opcional."
    )
    st.info(
        "**Si algo no funciona**, la app indica el problema exacto antes de "
        "procesar: columna faltante, moneda sin cotización o archivo sin filas válidas."
    )

    st.info("Cargar un archivo CSV o Excel para comenzar el análisis.")
    st.stop()

try:
    with NamedTemporaryFile(suffix=suffix, delete=False) as temporary_file:
        temporary_file.write(uploaded_file.getbuffer())
        temporary_path = temporary_file.name

    result = run_ingestion_pipeline(temporary_path, source=source_id)
except (ValueError, FileNotFoundError) as error:
    st.error(str(error))
    st.stop()
finally:
    if "temporary_path" in locals() and os.path.exists(temporary_path):
        os.unlink(temporary_path)

# 🤖 Resumen Ejecutivo con IA (después de carga, antes de KPIs)
st.subheader("Resumen ejecutivo con IA")
use_llm = st.checkbox(
    "Generar resumen ejecutivo con IA (Groq)",
    value=False,
    help="Usa Groq (cloud, gratis, rápido). Requiere GROQ_API_KEY en .env o Secrets."
)
api_key = None
if use_llm:
    # Prioridad: 1) Streamlit Secrets (producción) 2) .env (local)
    secrets_key = ""
    try:
        secrets_key = st.secrets.get("GROQ_API_KEY", "")
    except Exception:
        pass
    env_key = os.getenv("GROQ_API_KEY", "")
    
    if secrets_key:
        api_key = secrets_key
        st.success("API key configurada (Secrets)")
    elif env_key:
        api_key = env_key
        st.success("API key configurada (.env)")
    else:
        st.error("Falta GROQ_API_KEY. Agregala a .env local o Secrets en producción.")
        use_llm = False

st.divider()

daily = result["daily"]
campaign = result["campaign"]

# --- DIAGNOSTIC PIPELINE ---
# 1. Elegibilidad
eligibility_df = evaluate_eligibility(campaign, daily)
eligible_campaigns = get_eligible_campaigns(campaign, daily)["campaign"].tolist()

# 2. Benchmark: los objetivos editados reemplazan al benchmark histórico.
df_benchmark = None
active_targets = {metric: value for metric, value in targets.items() if value is not None}
if active_targets:
    df_benchmark = pd.DataFrame(
        [
            {"campaign": camp, "metric": metric, "benchmark_value": value}
            for camp in campaign["campaign"].unique()
            for metric, value in active_targets.items()
        ]
    )
elif len(daily) > 1:
    df_benchmark = calculate_benchmark(daily)
persistence_df = build_persistence_tracker(daily, df_benchmark) if df_benchmark is not None else None

# 3. Diagnósticos
diagnostics_findings = run_diagnostics(
    campaign, daily, daily, df_benchmark, persistence_df
)

# 4. Outliers
outlier_findings = run_outlier_detection(
    campaign, daily, df_benchmark, eligible_campaigns=eligible_campaigns
)

# 5. Pareto
pareto_analysis = analyze_pareto_concentration(campaign)

# 6. Scoring y priorización
all_findings = diagnostics_findings + outlier_findings
scored_findings = prioritize_findings(all_findings, campaign, max_findings=5)

# 7. Reporte completo (con LLM opcional)
insights, llm_narrative = build_enhanced_report(
    campaign, daily, eligibility_df,
    diagnostics_findings, outlier_findings,
    pareto_analysis, scored_findings, result["currency"],
    use_llm=use_llm,
    api_key=api_key,
    benchmark_source="targets" if active_targets else "history",
    benchmark_targets=active_targets,
)

# --- KPIs GENERALES ---
total_spend = daily["spend_usd"].sum()
total_clicks = daily["clicks"].sum()
total_impressions = daily["impressions"].sum()
total_conversions = daily["conversions"].sum()

ctr = total_clicks / total_impressions if total_impressions else 0
cpa = total_spend / total_conversions if total_conversions else None
currency_info = result["currency"]

st.caption(
    f"{source.label} · {uploaded_file.name} · {format_integer(len(daily))} filas diarias · "
    f"{format_integer(len(campaign))} campañas · Valores unificados a USD"
)
st.caption(
    f"Cotización de referencia: {currency_info['provider']} · "
    f"actualizada {currency_info['updated_at'] or 'sin fecha disponible'} · "
    "las cotizaciones se consultan en cada análisis."
)

kpi_columns = st.columns(5)
kpi_data = [
    ("Inversión", format_currency(total_spend)),
    ("Impresiones", format_integer(total_impressions)),
    ("Clics", format_integer(total_clicks)),
    ("CTR", format_percentage(ctr)),
    ("CPA", format_currency(cpa)),
]
for column, (label, value) in zip(kpi_columns, kpi_data):
    with column:
        metric_card(
            label=label,
            value=value,
            key=f"kpi-{label.lower()}",
        )

# --- TABS ---
tab_insights, tab_charts, tab_campaigns, tab_daily = st.tabs(
    ["Insights", "Gráficos", "Por campaña", "Detalle diario"]
)

with tab_insights:
    status_meta = {
        "critical": ("", "Acción urgente", "#e03131", "#fff5f5"),
        "warning": ("", "Para revisar", "#f08c00", "#fff9db"),
        "ok": ("", "En orden", "#2f9e44", "#ebfbee"),
        "info": ("", "Informativo", "#646ED2", "#FFFFFF"),
    }

    def _insight_card(insight):
        icon, label, color, background = status_meta.get(
            insight.status, status_meta["info"]
        )
        card_title = insight.title or insight.question
        anchor = f"insight-{insight.question_number}"
        return f"""
        <a href="#{anchor}" style="text-decoration: none; color: inherit;">
        <div style="
            border-left: 5px solid {color};
            background-color: {background};
            border-radius: 8px;
            padding: 7px 10px;
            margin-bottom: 6px;
            min-height: 68px;
            cursor: pointer;
            transition: box-shadow 0.15s ease;
        ">
            <div style="font-size: 0.58rem; color: #323232; text-transform: uppercase; letter-spacing: 0.5px;">
                Pregunta {insight.question_number}
            </div>
            <div style="font-weight: 600; color: #000000; font-size: 0.77rem; line-height: 1.2; margin: 1px 0 4px;">
                {card_title}
            </div>
            <div style="font-size: 0.68rem; color: {color}; font-weight: 600;">
                {label}
            </div>
        </div>
        </a>
        """

    def _render_remaining_inefficiency(insight):
        rows = insight.supporting_data.get("cpa_inefficient", [])
        remaining = rows[INEFFICIENCY_TABLE_LIMIT:]
        if not remaining:
            return

        # Clave por carga, no por nombre: dos archivos distintos con el mismo
        # nombre no deben compartir el estado de expandido.
        upload_key = getattr(uploaded_file, "file_id", None) or uploaded_file.name
        state_key = f"ineff_rest::{upload_key}"
        expanded = st.session_state.get(state_key, False)
        label = (
            "Ocultar campañas restantes"
            if expanded
            else f"Ver las {len(remaining)} campañas restantes"
        )

        if st.button(label, key=f"{state_key}::toggle"):
            st.session_state[state_key] = not expanded
            expanded = not expanded

        if expanded:
            render_paginated_table(
                pd.DataFrame({
                    "Campaña": [row["campaign"] for row in remaining],
                    "CPA": [format_currency(row["cpa"]) for row in remaining],
                    "vs. mediana": [f"{row['ratio']:.1f}×" for row in remaining],
                    "Conversiones": [format_integer(row["conversions"]) for row in remaining],
                    "Exceso estimado": [format_currency(row["excess_cost"]) for row in remaining],
                }),
                key=f"{state_key}::remaining",
            )

    st.markdown("## Lectura rápida de la cuenta")
    st.caption(
        "Cada bloque responde una pregunta clave y te marca de un vistazo si hay que actuar."
    )
    # Aclara contra qué se compara el semáforo: los objetivos cargados
    # reemplazan al histórico cuando hay alguno activo.
    if active_targets:
        benchmark_note = "objetivos cargados (reemplazan al histórico)"
    elif df_benchmark is not None:
        benchmark_note = "promedio móvil histórico de cada campaña"
    else:
        benchmark_note = "sin histórico suficiente (hacen falta al menos 2 días)"
    st.caption(f"Referencia de comparación: {benchmark_note}.")

    # Resumen de elegibilidad (primero, contexto de qué campañas entran al análisis)
    elig_summary = get_eligibility_summary(eligibility_df)
    with st.expander("Elegibilidad de campañas para análisis", expanded=False):
        col1, col2, col3, col4 = st.columns(4)
        col1.metric("Total campañas", elig_summary["total_campaigns"])
        col2.metric("Elegibles", elig_summary["eligible"])
        col3.metric("Volumen insuficiente", elig_summary["insufficient_volume"])
        col4.metric("Gasto sin resultados", elig_summary["spend_no_results"])

        render_paginated_table(
            eligibility_df[["campaign", "eligibility_status", "eligibility_reason", "is_eligible"]],
            key="elegibilidad",
        )

    # Tabla Objetivos vs performance actual
    if active_targets:
        total_spend = daily["spend_usd"].sum()
        total_clicks = daily["clicks"].sum()
        total_impressions = daily["impressions"].sum()
        total_conversions = daily["conversions"].sum()
        actuals = {
            "ctr": total_clicks / total_impressions if total_impressions else None,
            "cpc": total_spend / total_clicks if total_clicks else None,
            "cpa": total_spend / total_conversions if total_conversions else None,
            "conversion_rate": total_conversions / total_clicks if total_clicks else None,
        }
        labels = {
            "ctr": "CTR",
            "cpc": "CPC (USD)",
            "cpa": "CPA (USD)",
            "conversion_rate": "Tasa de conversión",
        }
        lower_is_better = {"cpc", "cpa"}
        rows = []
        for metric, target in active_targets.items():
            actual = actuals.get(metric)
            deviation = (actual - target) / target if actual is not None and target else None
            is_rate = metric in ("ctr", "conversion_rate")
            if deviation is None:
                estado = "—"
            elif abs(deviation) <= 0.10:
                estado = "En objetivo"
            elif (metric in lower_is_better and deviation < 0) or (metric not in lower_is_better and deviation > 0):
                estado = "Mejor que objetivo"
            else:
                estado = "Fuera de objetivo"
            rows.append({
                "Métrica": labels[metric],
                "Real": f"{actual:.2%}" if is_rate and actual is not None else (f"{actual:,.2f}" if actual is not None else "—"),
                "Objetivo": f"{target:.2%}" if is_rate else f"{target:,.2f}",
                "Desvío vs objetivo": f"{deviation:+.1%}" if deviation is not None else "—",
                "Estado": estado,
            })
        comparison = pd.DataFrame(rows)
        st.markdown("### Objetivos vs performance")
        st.caption(
            "Compara lo real contra tus metas: \"en objetivo o mejor\" significa que la meta se cumple; "
            "\"fuera de objetivo\" significa que conviene revisarlo."
        )
        render_paginated_table(comparison, key="objetivos")

    summary_insights = [i for i in insights if i.question_number > 0]

    st.markdown("### Resumen de un vistazo")
    st.caption(
        "Semáforo de las 7 preguntas. Hacé clic en cualquier tarjeta para ir al detalle. "
        "Empezá por los bloques de Acción urgente y Para revisar: son los que necesitan decisión."
    )
    summary_columns = st.columns(3)
    for index, insight in enumerate(summary_insights):
        with summary_columns[index % 3]:
            st.markdown(_insight_card(insight), unsafe_allow_html=True)

    # Renderizar insights (7 preguntas) como tarjetas con título amigable
    st.markdown("### Detalle pregunta por pregunta")
    for insight in insights:
        _icon, label, color, _background = status_meta.get(
            insight.status, status_meta["info"]
        )
        card_title = insight.title or insight.question
        anchor = f"insight-{insight.question_number}"
        st.markdown(f'<div id="{anchor}"></div>', unsafe_allow_html=True)
        with st.container(border=True):
            st.markdown(f"**{insight.question_number}. {card_title}**")
            st.markdown(
                f'<span style="display: inline-block; background-color: {color}; color: #FFFFFF; '
                'border-radius: 999px; padding: 2px 12px; font-size: 14px; font-weight: 600;">'
                f"{label}</span>",
                unsafe_allow_html=True,
            )
            st.markdown(insight.answer)
            if insight.question_number == 3:
                _render_remaining_inefficiency(insight)

    # Botón descargar reporte completo (Markdown)
    markdown_report = format_report_markdown(insights)
    st.download_button(
        "Descargar reporte completo (Markdown)",
        markdown_report.encode("utf-8"),
        file_name="reporte_miau.md",
        mime="text/markdown",
    )

with tab_charts:
    st.subheader("Evolución de performance")
    daily_trend = build_daily_performance(daily)

    chart_options = {
        "Inversión en USD": ("spend_usd", ",.2f"),
        "Clics": ("clicks", ",.0f"),
        "Conversiones": ("conversions", ",.2f"),
        "CTR": ("ctr", ".1%"),
        "CPA en USD": ("cpa", ",.2f"),
    }
    selected_chart = st.selectbox(
        "Métrica temporal",
        options=list(chart_options),
        key="daily_chart_metric",
    )
    metric_column, number_format = chart_options[selected_chart]

    trend_chart = (
        alt.Chart(daily_trend)
        .mark_line(point=True)
        .encode(
            x=alt.X("date:T", title="Fecha"),
            y=alt.Y(
                f"{metric_column}:Q",
                title=selected_chart,
                axis=alt.Axis(format=number_format),
            ),
            tooltip=[
                alt.Tooltip("date:T", title="Fecha", format="%d/%m/%Y"),
                alt.Tooltip(
                    f"{metric_column}:Q",
                    title=selected_chart,
                    format=number_format,
                ),
            ],
        )
        .properties(height=320)
    )
    st.altair_chart(trend_chart, width="stretch")

    ranking_column, scatter_column = st.columns(2)
    with ranking_column:
        st.subheader("Top 10 campañas por inversión")
        top_campaigns = top_campaigns_by_spend(campaign)
        ranking_chart = (
            alt.Chart(top_campaigns)
            .mark_bar()
            .encode(
                x=alt.X(
                    "spend_usd:Q",
                    title="Inversión en USD",
                    axis=alt.Axis(format=",.2f"),
                ),
                y=alt.Y(
                    "campaign:N",
                    title=None,
                    sort="-x",
                ),
                tooltip=[
                    alt.Tooltip("campaign:N", title="Campaña"),
                    alt.Tooltip(
                        "spend_usd:Q",
                        title="Inversión en USD",
                        format=",.2f",
                    ),
                ],
            )
            .properties(height=360)
        )
        st.altair_chart(ranking_chart, width="stretch")

    with scatter_column:
        st.subheader("CPA vs. conversiones")
        scatter_chart = (
            alt.Chart(campaign)
            .mark_circle(opacity=0.75)
            .encode(
                x=alt.X(
                    "cpa:Q",
                    title="CPA en USD",
                    axis=alt.Axis(format=",.2f"),
                ),
                y=alt.Y("conversions:Q", title="Conversiones"),
                size=alt.Size("spend_usd:Q", title="Inversión en USD"),
                tooltip=[
                    alt.Tooltip("campaign:N", title="Campaña"),
                    alt.Tooltip("cpa:Q", title="CPA en USD", format=",.2f"),
                    alt.Tooltip("conversions:Q", title="Conversiones", format=",.2f"),
                    alt.Tooltip(
                        "spend_usd:Q",
                        title="Inversión en USD",
                        format=",.2f",
                    ),
                ],
            )
            .properties(height=360)
        )
        st.altair_chart(scatter_chart, width="stretch")

    st.subheader("Concentración de inversión y conversiones (Pareto)")
    pareto = build_campaign_pareto(campaign)
    pareto_lines = pareto.melt(
        id_vars=["campaign_rank", "campaign"],
        value_vars=[
            "cumulative_investment_share",
            "cumulative_conversion_share",
        ],
        var_name="metric",
        value_name="cumulative_share",
    ).replace({
        "metric": {
            "cumulative_investment_share": "Inversión acumulada",
            "cumulative_conversion_share": "Conversiones acumuladas",
        }
    })
    pareto_bars = (
        alt.Chart(pareto)
        .mark_bar(opacity=0.35)
        .encode(
            x=alt.X(
                "campaign_rank:O",
                title="Campañas ordenadas por inversión en USD",
            ),
            y=alt.Y(
                "investment_share:Q",
                title="Participación de inversión",
                axis=alt.Axis(format=".0%"),
            ),
            tooltip=[
                alt.Tooltip("campaign_rank:O", title="Posición"),
                alt.Tooltip("campaign:N", title="Campaña"),
                alt.Tooltip(
                    "investment_share:Q",
                    title="Participación de inversión",
                    format=".1%",
                ),
            ],
        )
    )
    pareto_chart = pareto_bars + (
        alt.Chart(pareto_lines)
        .mark_line(point=True)
        .encode(
            x="campaign_rank:O",
            y=alt.Y(
                "cumulative_share:Q",
                title="Participación acumulada",
                axis=alt.Axis(format=".0%"),
            ),
            color=alt.Color("metric:N", title="Acumulado"),
            tooltip=[
                alt.Tooltip("campaign_rank:O", title="Posición"),
                alt.Tooltip("campaign:N", title="Campaña"),
                alt.Tooltip("metric:N", title="Métrica"),
                alt.Tooltip(
                    "cumulative_share:Q",
                    title="Participación acumulada",
                    format=".1%",
                ),
            ],
        )
        .properties(height=360)
    )
    st.altair_chart(pareto_chart, width="stretch")

    st.subheader("Eficiencia: CTR vs. CPA")
    efficiency_chart = (
        alt.Chart(campaign)
        .mark_circle(opacity=0.75)
        .encode(
            x=alt.X(
                "cpa:Q",
                title="CPA en USD",
                axis=alt.Axis(format=",.2f"),
            ),
            y=alt.Y(
                "ctr:Q",
                title="CTR",
                axis=alt.Axis(format=".1%"),
            ),
            size=alt.Size("spend_usd:Q", title="Inversión en USD"),
            tooltip=[
                alt.Tooltip("campaign:N", title="Campaña"),
                alt.Tooltip("ctr:Q", title="CTR", format=".1%"),
                alt.Tooltip("cpa:Q", title="CPA en USD", format=",.2f"),
                alt.Tooltip(
                    "spend_usd:Q",
                    title="Inversión en USD",
                    format=",.2f",
                ),
            ],
        )
        .properties(height=420)
    )
    st.altair_chart(efficiency_chart, width="stretch")

with tab_campaigns:
    st.subheader("Performance por campaña")
    campaign_display = to_display_frame(
        campaign.sort_values("spend_usd", ascending=False)
    )
    render_paginated_table(campaign_display, key="campanas")
    st.download_button(
        "Descargar campañas CSV",
        campaign_display.to_csv(index=False, sep=";").encode("utf-8-sig"),
        file_name="campaign_performance.csv",
        mime="text/csv",
    )

with tab_daily:
    st.subheader("Detalle diario")
    daily_display = to_display_frame(daily)
    render_paginated_table(daily_display, key="diario")
    st.download_button(
        "Descargar detalle CSV",
        daily_display.to_csv(index=False, sep=";").encode("utf-8-sig"),
        file_name="daily_performance.csv",
        mime="text/csv",
    )
