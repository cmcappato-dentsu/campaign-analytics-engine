# Columnas obligatorias para analizar un reporte
REQUIRED_COLUMNS = [
    "date",
    "campaign",
    "clicks",
    "impressions",
    "conversions",
    "spend",
]


# Columnas opcionales
OPTIONAL_COLUMNS = [
    "campaign_status",
    "budget",
    "budget_name",
    "budget_type",
    "currency",
    "status",
    "status_reasons",
    "conversion_value",
    "network",
    "bid_strategy",
    "impression_share",
    "top_impression_share",
    "lost_is_rank",
    "lost_is_budget",
]


# Schema canónico completo: obligatorias + opcionales (sin duplicados).
CANONICAL_COLUMNS = REQUIRED_COLUMNS + [
    column for column in OPTIONAL_COLUMNS if column not in REQUIRED_COLUMNS
]


INTEGER_COLUMNS = [
    "clicks",
    "impressions",
]


DECIMAL_COLUMNS = [
    "budget",
    "conversions",
    "conversion_value",
    "spend",
    "impression_share",
    "top_impression_share",
    "lost_is_rank",
    "lost_is_budget",
]


