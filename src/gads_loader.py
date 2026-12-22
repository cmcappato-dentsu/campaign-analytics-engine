"""Compatibilidad para el cargador histórico de Google Search."""

from .sources.google_search import DEFAULT_HEADER_SKIPROWS, load_report


def load_google_search_report(file_path: str, skiprows: int | None = DEFAULT_HEADER_SKIPROWS):
    """Carga un reporte de Google Search mediante su adaptador."""

    return load_report(file_path, skiprows=skiprows)
