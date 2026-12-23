"""Compatibilidad para el antiguo punto de entrada de aliases."""

from src.sources.google_search import (
    COLUMN_ALIASES,
    build_alias_lookup as _checked_alias_lookup,
    normalize_column_name,
    rename_columns_to_canonical,
)


def build_alias_lookup() -> dict:
    """Construye el lookup de aliases de Google Ads por compatibilidad.

    Usa el mismo constructor validado del adaptador: si dos aliases colisionan,
    falla en lugar de pisar uno al otro.
    """

    return _checked_alias_lookup()
