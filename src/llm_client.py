"""Cliente LLM para generación de narrativas - Groq (cloud) y fallback sin IA."""

import hashlib
import os
from typing import Optional, Literal
from abc import ABC, abstractmethod


LLMProvider = Literal["groq"]


# Modelo que respondió en la última detección, indexado por un hash de la
# API key (la key en claro no se guarda). Evita repetir las pruebas de
# detección en cada análisis, porque cada cliente se crea de nuevo.
_WORKING_MODEL_CACHE: dict[str, str] = {}


def _cache_key(api_key: str | None) -> str | None:
    if not api_key:
        return None
    return hashlib.sha256(api_key.encode("utf-8")).hexdigest()


def _recall_working_model(api_key: str | None) -> str | None:
    key = _cache_key(api_key)
    return _WORKING_MODEL_CACHE.get(key) if key else None


def _remember_working_model(api_key: str | None, model: str) -> None:
    key = _cache_key(api_key)
    if key:
        _WORKING_MODEL_CACHE[key] = model


def _forget_working_model(api_key: str | None) -> None:
    key = _cache_key(api_key)
    if key:
        _WORKING_MODEL_CACHE.pop(key, None)


class BaseLLMClient(ABC):
    """Interfaz base para clientes LLM."""
    
    @abstractmethod
    def is_available(self) -> bool:
        pass
    
    @abstractmethod
    def generate(self, prompt: str, system_prompt: str | None = None) -> Optional[str]:
        pass


class GroqClient(BaseLLMClient):
    """Cliente para Groq API (cloud, gratis, ultra-rápido)."""
    
    # Modelos a probar en orden de preferencia (actualizados para Groq 2026)
    # Solo modelos generativos. Los de moderación (prompt-guard) devuelven un
    # score, no texto, así que no sirven para la narrativa.
    MODEL_CANDIDATES = [
        "openai/gpt-oss-20b",      # Rápido, 20B params
        "qwen/qwen3.8-27b",        # Buena calidad, 27B params
        "allam-2-7b",              # Ligero, 7B params
    ]
    
    def __init__(
        self,
        api_key: str | None = None,
        model: str | None = None,
        timeout: int = 30,
    ):
        self.api_key = api_key or os.getenv("GROQ_API_KEY")
        self.model = model
        self.timeout = timeout
        self._client = None
        self._available = None
        self._working_model = None
    
    def _get_client(self):
        if self._client is None and self.api_key:
            try:
                from groq import Groq
                self._client = Groq(api_key=self.api_key, timeout=self.timeout)
            except ImportError:
                self._client = False
        return self._client
    
    def is_available(self) -> bool:
        if self._available is not None:
            return self._available

        cached_model = _recall_working_model(self.api_key)
        if cached_model:
            self._working_model = cached_model
            self._available = True
            return True
        
        if not self.api_key:
            self._available = False
            return False
        
        client = self._get_client()
        if not client:
            self._available = False
            return False
        
        try:
            # Detectar modelo que funcione
            self._working_model = self._detect_working_model(client)
            self._available = self._working_model is not None
            if self._available:
                _remember_working_model(self.api_key, self._working_model)
        except Exception:
            self._available = False
        
        return self._available
    
    def _detect_working_model(self, client) -> str | None:
        """Prueba modelos candidatos hasta encontrar uno que funcione."""
        for model in self.MODEL_CANDIDATES:
            # Saltar modelos de moderación (guard) - no son generativos
            if "prompt-guard" in model or "guard" in model:
                continue
            try:
                client.chat.completions.create(
                    model=model,
                    messages=[{"role": "user", "content": "test"}],
                    max_tokens=5,
                )
                return model
            except Exception:
                continue
        return None
    
    def generate(self, prompt: str, system_prompt: str | None = None) -> Optional[str]:
        if not self.is_available():
            return None
        
        client = self._get_client()
        if not client or not self._working_model:
            return None
        
        try:
            is_guard = "prompt-guard" in self._working_model
            
            # Para guard model: límite estricto de contexto (512 tokens total)
            if is_guard:
                # Estimar tokens (aprox 4 chars = 1 token)
                prompt_tokens = len(prompt) // 4
                system_tokens = len(system_prompt) // 4 if system_prompt else 0
                max_input_tokens = 512 - 100  # dejar 100 tokens para respuesta
                
                if system_prompt and (prompt_tokens + system_tokens) > max_input_tokens:
                    # Truncar system_prompt para que quepa
                    max_system_chars = (max_input_tokens - prompt_tokens) * 4
                    if max_system_chars > 50:
                        system_prompt = system_prompt[:max_system_chars]
                    else:
                        system_prompt = None
                
                # Guard model no soporta system prompt - prepend to user message
                if system_prompt:
                    prompt = f"{system_prompt}\n\n{prompt}"
                    system_prompt = None
            
            messages = []
            if system_prompt:
                messages.append({"role": "system", "content": system_prompt})
            messages.append({"role": "user", "content": prompt})
            
            max_tokens = 100 if "prompt-guard" in self._working_model else 3000
            response = client.chat.completions.create(
                model=self._working_model,
                messages=messages,
                temperature=0.1,
                max_tokens=max_tokens,
            )
            content = response.choices[0].message.content
            if content is None:
                return None
            content = content.strip()
            
            # Detectar si el modelo es guard model (devuelve score numérico)
            if "prompt-guard" in self._working_model:
                try:
                    score = float(content)
                    return f"[Guard model score: {score:.4f} - modelo de moderación, no generativo]"
                except ValueError:
                    pass
            
            return content
        except Exception:
            # Si el modelo cacheado dejó de responder, la próxima vez se vuelve a detectar.
            _forget_working_model(self.api_key)
            return None


def get_llm_client(
    api_key: str | None = None,
) -> BaseLLMClient:
    """Factory para obtener cliente Groq."""
    return GroqClient(api_key=api_key)


class _NullClient(BaseLLMClient):
    """Cliente nulo - siempre retorna None (fallback a templates)."""
    
    def is_available(self) -> bool:
        return False
    
    def generate(self, prompt: str, system_prompt: str | None = None) -> Optional[str]:
        return None


SYSTEM_PROMPT = """Sos un analista senior de Paid Media (Google Search).
Generás un RESUMEN EJECUTIVO del análisis semanal de campañas de Búsqueda.
Estructura obligatoria (máx 350 palabras), siguiendo el razonamiento del analista:

**1. QUÉ PASÓ (Resumen general)**
- Inversión total, impresiones, clics, conversiones, CTR, CPA principales

**2. CONCENTRACIÓN (Pregunta 2)**
- Qué campañas concentran 80% inversión vs 80% resultados
- Si hay desalineación gasto/resultados

**3. PRESUPUESTO DESPERDICIADO (Pregunta 3)**
- Desperdicio confirmado: Red de Display en Búsqueda, gasto sin clics/conversiones, redes sin conversiones
- Ineficiencia: campañas o redes con CPA muy superior a la mediana (exceso de costo, no plata perdida)
- CPA vs objetivo/benchmark (referencia de los objetivos cargados o del histórico)
- Oportunidad no capturada: campañas limitadas por presupuesto (no es desperdicio)
- Campañas con volumen insuficiente pero gasto

**4. PRESUPUESTO Y VISIBILIDAD (Pregunta 4)**
- Campañas que pierden cuota de impresiones por límite de presupuesto
- Cuota perdida (porcentaje de impresiones, no de dinero), inversión actual e inversión adicional estimada
- La inversión adicional es una estimación de lo que falta invertir, no plata perdida ni ya gastada

**5. CLICS VS CONVERSIONES (Pregunta 5)**
- Promedio de conversión de la cuenta (conversiones ÷ clics)
- Campañas por debajo del promedio: atraen clics que no convierten
- Campañas por encima del promedio: convierten mejor de lo esperado para su tráfico
- La referencia es el promedio de la cuenta, no un benchmark externo

**6. DATOS INSUFICIENTES (Pregunta 6)**
- Campañas nuevas (<7 días) o bajo volumen

**7. PLAN DE ACCIÓN (Pregunta 7)**
- Hallazgos priorizados por score (impacto × magnitud), máximo 5
- Outliers críticos siempre incluidos
- Qué pasó y acción sugerida por campaña

Reglas estrictas:
- NO inventes recomendaciones nuevas: usá solo las acciones sugeridas en el plan del reporte
- SOLO reportá patrones detectados: "Campaña X tiene CPA 40% sobre benchmark"
- Usá nombres reales de campañas y métricas con valores
- Tono: profesional, objetivo, analítico
- Formato: Markdown con headers ##"""


def build_report_context(
    insights,
    df_campaign,
    scored_findings: list | None = None,
    top_n: int = 5,
) -> str:
    """
    Construye contexto comprimido para el LLM (~800 tokens).
    Estructurado según las 7 preguntas del roadmap.
    """
    total_spend = df_campaign["spend_usd"].sum()
    total_conv = df_campaign["conversions"].sum()
    total_clicks = int(df_campaign["clicks"].sum())
    total_impr = int(df_campaign["impressions"].sum())
    ctr = total_clicks / total_impr if total_impr > 0 else 0
    cpa = total_spend / total_conv if total_conv > 0 else 0

    # Pregunta 1: KPIs globales
    p1 = f"1. QUÉ PASÓ: Inversión ${total_spend:,.0f} | Impr {total_impr:,} | Clics {total_clicks:,} (CTR {ctr:.1%}) | Conv {total_conv:.1f} (CPA ${cpa:,.0f})"

    # Pregunta 2: Concentración (Pareto)
    pareto = df_campaign.nlargest(5, "spend_usd")[["campaign", "spend_usd", "conversions"]]
    spend_pct = pareto["spend_usd"].sum() / total_spend * 100
    conv_pct = pareto["conversions"].sum() / total_conv * 100 if total_conv > 0 else 0
    pareto_lines = "; ".join(f"{r['campaign']}: ${r['spend_usd']:,.0f} ({r['conversions']:.1f} conv)" for _, r in pareto.iterrows())
    p2 = f"2. CONCENTRACIÓN: Top 5 = {spend_pct:.0f}% gasto, {conv_pct:.0f}% conv | {pareto_lines}"

    # Helper para buscar en insights
    def find_insights(keywords):
        found = []
        for ins in insights:
            ans = getattr(ins, 'answer', '').lower()
            if any(kw.lower() in ans for kw in keywords):
                found.append(ins)
        return found

    def extract_msg(insights_list, max_chars=100):
        return "; ".join([getattr(i, 'answer', '')[:max_chars] for i in insights_list[:3]])

    def insight_by_number(number):
        for ins in insights:
            if getattr(ins, "question_number", None) == number:
                return ins
        return None

    # Pregunta 3: Presupuesto desperdiciado
    disp = find_insights(["display", "red de display"])
    spend_nr = find_insights(["gasto sin", "sin clic", "sin convers"])
    ineff = find_insights(["ineficiencia", "exceso de costo"])
    opp = find_insights(["oportunidad no capturada"])
    p3_parts = []
    if disp:
        p3_parts.append(f"Display en Search: {len(disp)} campaña(s)")
    if spend_nr:
        p3_parts.append(f"Gasto sin resultados: {len(spend_nr)} campaña(s)")
    if ineff:
        p3_parts.append("Ineficiencia: exceso de costo detectado")
    if opp:
        p3_parts.append("Oportunidad no capturada por presupuesto (no es desperdicio)")
    p3 = f"3. DESPERDICIO: {'; '.join(p3_parts) if p3_parts else 'Sin desperdicios detectados'}"

    # Pregunta 4: Presupuesto y visibilidad (fusión de los antiguos 4 y 5)
    budget_vis = insight_by_number(4)
    p4 = (
        "4. PRESUPUESTO Y VISIBILIDAD: "
        f"{extract_msg([budget_vis]) if budget_vis else 'Sin campañas limitadas por presupuesto'}"
    )

    # Pregunta 5: Clics vs conversiones
    p5_insight = insight_by_number(5)
    if p5_insight:
        data = getattr(p5_insight, "supporting_data", {}) or {}
        sinks = len(data.get("click_sinks") or [])
        efficient = len(data.get("efficient_low_traffic") or [])
        account_cvr = data.get("account_cvr")
        p5_parts = []
        if account_cvr is not None:
            cvr_pct = account_cvr * 100
            decimals = 2 if cvr_pct < 1 else 1
            p5_parts.append(
                "Promedio de la cuenta "
                + f"{cvr_pct:.{decimals}f}".replace(".", ",")
                + "%"
            )
        if sinks:
            p5_parts.append(
                f"{sinks} {'campaña' if sinks == 1 else 'campañas'} "
                "por debajo del promedio"
            )
        if efficient:
            p5_parts.append(
                f"{efficient} {'campaña' if efficient == 1 else 'campañas'} "
                "por encima del promedio"
            )
        p5_detail = "; ".join(p5_parts) or "Sin desbalances claros"
    else:
        p5_detail = "Sin datos suficientes"
    p5 = f"5. CLICS VS CONV: {p5_detail}"

    # Pregunta 6: Datos insuficientes
    insuff = insight_by_number(6)
    p6 = f"6. DATOS INSUFICIENTES: {extract_msg([insuff]) if insuff else 'Todas con datos suficientes'}"

    # Pregunta 7: Plan de acción
    if scored_findings:
        findings_text = []
        for i, f in enumerate(scored_findings[:top_n], 1):
            outlier = " ⚡" if getattr(f, 'is_outlier', False) else ""
            findings_text.append(f"{i}. {f.rule_name} ({f.campaign}){outlier}: {f.message[:120]}")
        p7 = "7. PLAN DE ACCIÓN:\n" + "\n".join(findings_text)
    else:
        top_h = find_insights(["plan de acción", "hallazg", "relevant"])
        p7 = f"7. PLAN DE ACCIÓN: {extract_msg(top_h) if top_h else 'Ver lista completa'}"

    return "\n\n".join([p1, p2, p3, p4, p5, p6, p7])


def generate_llm_narrative(
    insights,
    df_campaign,
    scored_findings: list | None = None,
    api_key: str | None = None,
) -> Optional[str]:
    """
    Genera narrativa ejecutiva con Groq.
    Retorna None si no disponible (fallback a templates).
    """
    client = get_llm_client(api_key=api_key)
    if not client.is_available():
        return None

    context = build_report_context(insights, df_campaign, scored_findings=scored_findings)
    prompt = f"Datos de la semana:\n{context}\n\nGenerá el resumen ejecutivo."
    return client.generate(prompt, SYSTEM_PROMPT)