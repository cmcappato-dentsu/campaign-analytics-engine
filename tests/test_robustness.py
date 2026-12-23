"""Casos de borde detectados en revisión: no deben lanzar excepciones ni alterar números en silencio."""

import types

import pandas as pd
import pytest

from src import llm_client
from src.cleaner import remove_summary_rows
from src.currency import (
    CurrencyConversionError,
    ExchangeRateSnapshot,
    add_usd_conversion_columns,
    fetch_usd_exchange_rates,
)
from src.diagnostics import (
    DiagnosticRules,
    _assign_quartile,
    calculate_benchmark,
    check_benchmark_variations,
)
from src.llm_client import GroqClient
from src.scoring import calculate_impact_score
from src.sources import google_search
from src.sources.google_search import (
    build_alias_lookup,
    load_report,
    rename_columns_to_canonical,
)


# --- diagnostics -----------------------------------------------------------

def _volume_history():
    """Cuatro campañas con volumen decreciente y el mismo CTR."""
    return pd.DataFrame({
        "campaign": ["Grande"] * 4 + ["Mediana"] * 4 + ["Chica"] * 4 + ["Mínima"] * 4,
        "date": list(pd.date_range("2024-01-01", periods=4)) * 4,
        "ctr": [0.03] * 16,
        "spend_usd": [1000] * 4 + [500] * 4 + [200] * 4 + [50] * 4,
    })


def test_quartile_segment_is_derived_when_history_has_no_quartile_column():
    bench = calculate_benchmark(_volume_history(), quartile_segment="Q1")

    assert list(bench["campaign"].unique()) == ["Grande"]
    assert set(bench["quartile_segment"]) == {"Q1"}


def test_unknown_quartile_segment_is_rejected_with_clear_message():
    with pytest.raises(ValueError, match="Segmento de cuartil inválido"):
        calculate_benchmark(_volume_history(), quartile_segment="Q9")


def test_quartile_segment_without_volume_column_explains_the_problem():
    history = pd.DataFrame({
        "campaign": ["A", "A"],
        "date": pd.date_range("2024-01-01", periods=2),
        "ctr": [0.03, 0.04],
    })

    with pytest.raises(ValueError, match="cuartil"):
        calculate_benchmark(history, quartile_segment="Q1")


def test_ctr_message_survives_braces_in_campaign_name():
    name = "Marca {promo} {0}"
    df_history = pd.DataFrame({
        "campaign": [name] * 4,
        "date": pd.date_range("2024-01-01", periods=4),
        "ctr": [0.03, 0.04, 0.035, 0.05],
        "spend_usd": [1500, 1400, 1600, 1550],
    })
    df_history["quartile"] = _assign_quartile(df_history, "spend_usd")
    df_benchmark = calculate_benchmark(df_history)
    df_campaign = pd.DataFrame({
        "campaign": [name],
        "ctr": [0.05],
        "cpc": [1.8],
        "cpa": [55],
        "conversions": [15],
        "conversion_rate": [0.03],
        "spend_usd": [1500],
    })

    findings = check_benchmark_variations(df_campaign, df_benchmark, persistence_df=None)
    ctr = [f for f in findings if f.rule_id == DiagnosticRules.CTR_HIGH]

    assert ctr, "Debería haber hallazgo de CTR alto"
    assert name in ctr[0].message


# --- scoring ---------------------------------------------------------------

def test_impact_score_is_zero_when_requested_metric_is_missing():
    df = pd.DataFrame({"campaign": ["A", "B"], "spend": [10.0, 30.0]})

    assert calculate_impact_score("A", df, "spend_usd") == 0.0


def test_impact_score_uses_requested_metric():
    df = pd.DataFrame({"campaign": ["A", "B"], "spend_usd": [10.0, 30.0]})

    assert calculate_impact_score("B", df) == pytest.approx(0.75)


# --- currency --------------------------------------------------------------

@pytest.mark.parametrize("bad_rate", [0.0, -1.0, float("nan"), float("inf")])
def test_invalid_rate_is_reported_instead_of_inverted(bad_rate):
    snapshot = ExchangeRateSnapshot(
        rates={"USD": 1.0, "EUR": bad_rate}, updated_at=None, provider="test"
    )
    df = pd.DataFrame({"currency": ["EUR"], "spend": [100.0]})

    with pytest.raises(CurrencyConversionError, match="EUR"):
        add_usd_conversion_columns(df, snapshot)


def test_fetch_discards_rates_that_cannot_be_used(monkeypatch):
    payload = {
        "result": "success",
        "base_code": "USD",
        "time_last_update_utc": "fecha",
        "rates": {"EUR": 0, "ARS": "abc", "BRL": 5.0, "MXN": None},
    }
    response = types.SimpleNamespace(
        raise_for_status=lambda: None, json=lambda: payload
    )
    monkeypatch.setattr("src.currency.requests.get", lambda *a, **k: response)

    snapshot = fetch_usd_exchange_rates()

    assert dict(snapshot.rates) == {"BRL": 5.0, "USD": 1.0}


# --- cleaner ---------------------------------------------------------------

def test_summary_label_variants_are_removed_without_dropping_real_campaigns():
    df = pd.DataFrame({
        "campaign": ["Total Brand", "Total", "Total: Cuenta", "Total : Búsqueda", "Campaña A"],
        "clicks": [10, 20, 30, 40, 50],
    })

    result = remove_summary_rows(df)

    assert result["campaign"].tolist() == ["Total Brand", "Campaña A"]


# --- google search source --------------------------------------------------

def test_duplicate_headers_for_same_metric_are_coalesced():
    df = pd.DataFrame({
        "Día": ["2024-01-01", "2024-01-02"],
        "Campaña": ["A", "B"],
        "Clics": [None, 4],
        "Clicks": [3, None],
        "Impr.": [10, 20],
        "Conversiones": [1, 2],
        "Costo": [1.0, 2.0],
    })

    result = rename_columns_to_canonical(df)

    assert result.columns.tolist().count("clicks") == 1
    assert result["clicks"].tolist() == [3, 4]


def test_ambiguous_alias_is_reported(monkeypatch):
    aliases = dict(google_search.COLUMN_ALIASES)
    aliases["clicks"] = ["Clics", "Impr."]  # "Impr." ya pertenece a impressions
    monkeypatch.setattr(google_search, "COLUMN_ALIASES", aliases)

    with pytest.raises(ValueError, match="Alias ambiguo"):
        build_alias_lookup()


def test_wrapped_row_with_semicolon_separator_is_unwrapped(tmp_path):
    # Filas completas citadas con ";" como separador interno. La coma del
    # decimal no debe partir la fila: gana el separador con más columnas.
    report = tmp_path / "wrapped_semicolon.csv"
    report.write_text(
        '"Día;Campaña;Clics;Impr.;Conversiones;Costo"\n'
        '"2024-01-01;Campaña A;10;100;1;5,5"\n'
        '"2024-01-02;Campaña B;20;200;2;7,25"\n',
        encoding="utf-8",
    )

    df = load_report(str(report))

    assert df["campaign"].tolist() == ["Campaña A", "Campaña B"]
    assert df["spend"].tolist() == ["5,5", "7,25"]


# --- llm client ------------------------------------------------------------

class _FakeCompletions:
    def __init__(self, failing_models=()):
        self.failing = set(failing_models)
        self.calls = []

    def create(self, model, messages, **kwargs):
        self.calls.append(model)
        if model in self.failing:
            raise RuntimeError("modelo no disponible")
        return types.SimpleNamespace(
            choices=[types.SimpleNamespace(message=types.SimpleNamespace(content="ok"))]
        )


class _FakeGroq:
    def __init__(self, failing_models=()):
        self.completions = _FakeCompletions(failing_models)
        self.chat = types.SimpleNamespace(completions=self.completions)


@pytest.fixture
def clean_model_cache():
    llm_client._WORKING_MODEL_CACHE.clear()
    yield
    llm_client._WORKING_MODEL_CACHE.clear()


def test_detection_skips_failing_models_and_result_is_reused(clean_model_cache):
    first_fake = _FakeGroq(failing_models={"openai/gpt-oss-20b"})
    first = GroqClient(api_key="clave-de-prueba")
    first._client = first_fake

    assert first.is_available() is True
    assert first._working_model == "qwen/qwen3.8-27b"

    second_fake = _FakeGroq()
    second = GroqClient(api_key="clave-de-prueba")
    second._client = second_fake

    assert second.is_available() is True
    assert second._working_model == "qwen/qwen3.8-27b"
    assert second_fake.completions.calls == [], "No debería volver a sondear modelos"


def test_cache_does_not_store_raw_api_key(clean_model_cache):
    client = GroqClient(api_key="clave-secreta-123")
    client._client = _FakeGroq()

    client.is_available()

    assert llm_client._WORKING_MODEL_CACHE, "Debería haber quedado un modelo cacheado"
    assert not any("clave-secreta" in key for key in llm_client._WORKING_MODEL_CACHE)


def test_failed_generation_forgets_cached_model(clean_model_cache):
    fake = _FakeGroq()
    client = GroqClient(api_key="clave-de-prueba")
    client._client = fake
    client.is_available()
    assert llm_client._recall_working_model("clave-de-prueba") is not None

    def _boom(**kwargs):
        raise RuntimeError("caída")

    fake.completions.create = _boom

    assert client.generate("hola") is None
    assert llm_client._recall_working_model("clave-de-prueba") is None


def test_guard_models_are_not_generation_candidates():
    assert not any("guard" in model for model in GroqClient.MODEL_CANDIDATES)
