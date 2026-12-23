import numpy as np
import pandas as pd


# "total:" con o sin espacio antes de los dos puntos, o "total" solo.
# No se usa un prefijo "total" libre: eso eliminaría campañas reales como
# "Total Brand".
SUMMARY_LABEL_PATTERN = r"^total\s*(?::|$)"


def remove_summary_rows(df):
    """Elimina las filas de totales que agrega Google Search al final del reporte.

    La etiqueta ("Total: Cuenta", "Total: Búsqueda", "Total: Account", "Total", etc.)
    puede aparecer en la columna de campaña o en la primera columna del
    reporte (por ejemplo, Día), dejando la campaña vacía.
    """

    df = df.copy()

    text_columns = [
        column for column in df.columns
        if not pd.api.types.is_numeric_dtype(df[column])
    ]
    if not text_columns:
        return df

    is_summary = pd.Series(False, index=df.index)
    for column in text_columns:
        is_summary |= (
            df[column]
            .astype("string")
            .str.strip()
            .str.lower()
            .str.match(SUMMARY_LABEL_PATTERN, na=False)
        )

    return df[~is_summary]


def remove_invalid_campaigns(df):

    df = df.copy()

    campaign = df["campaign"].astype("string").str.strip()

    df = df[
        campaign.notna() &
        (campaign != "") &
        (campaign != "--")
    ]

    return df


def clean_dates(df):

    df = df.copy()

    values = df["date"].astype("string").str.strip()
    iso_mask = values.str.match(r"^\d{4}-\d{2}-\d{2}$", na=False)

    parsed_dates = pd.Series(pd.NaT, index=df.index, dtype="datetime64[ns]")
    parsed_dates.loc[iso_mask] = pd.to_datetime(
        values.loc[iso_mask],
        format="%Y-%m-%d",
        errors="coerce",
    )
    parsed_dates.loc[~iso_mask] = pd.to_datetime(
        values.loc[~iso_mask],
        errors="coerce",
        dayfirst=True,
    )

    df["date"] = parsed_dates

    return df


RATIO_COLUMNS = {
    "impression_share",
    "top_impression_share",
    "lost_is_rank",
    "lost_is_budget",
}


def clean_numeric_columns(df):

    df = df.copy()

    numeric_columns = [
        "budget",
        "clicks",
        "impressions",
        "conversions",
        "conversion_value",
        "spend",
        "impression_share",
        "top_impression_share",
        "lost_is_rank",
        "lost_is_budget",
    ]

    for column in numeric_columns:

        if column not in df.columns:
            continue

        values = df[column].astype("string").str.strip()
        values = values.replace(["--", "—", "", "nan", "None"], np.nan)

        # Los reportes de performance pueden exportar cantidades con
        # separadores de miles (por ejemplo, "2,877" o "181,709.52").
        values = values.str.replace(",", "", regex=False)
        has_percent_sign = values.str.contains("%", regex=False, na=False).any()
        values = values.str.replace("%", "", regex=False)

        numeric = pd.to_numeric(
            values,
            errors="coerce"
        )

        # Las columnas de cuota se exportan como porcentaje (ej. "70.97%").
        # Se normalizan a fracción 0-1 para que el resto del análisis sea
        # consistente, incluso si el archivo no trae el signo "%".
        if column in RATIO_COLUMNS and not numeric.dropna().empty:
            if has_percent_sign or numeric.max() > 1:
                numeric = numeric / 100

        df[column] = numeric

    return df


def derive_impression_share(df):
    """Estima la cuota de impresiones cuando el reporte no la incluye."""

    df = df.copy()

    if "impression_share" in df.columns:
        return df

    if "lost_is_budget" not in df.columns or "lost_is_rank" not in df.columns:
        return df

    df["impression_share"] = (
        1 - df["lost_is_budget"] - df["lost_is_rank"]
    ).clip(lower=0, upper=1)

    return df


def clean_report(df):

    df = df.copy()

    df = remove_summary_rows(df)

    df = remove_invalid_campaigns(df)

    df = clean_dates(df)

    df = clean_numeric_columns(df)

    df = derive_impression_share(df)

    return df.reset_index(drop=True)


def clean_google_search_report(df):
    """Compatibilidad para el nombre histórico del limpiador."""

    return clean_report(df)
