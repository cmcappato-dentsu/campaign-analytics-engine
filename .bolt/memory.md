# Project memory

## Product intent & audience

- "Miau": web port of an existing Spanish-language Streamlit app for analyzing Google Ads campaign reports (CSV/XLSX exports).
- Audience: Spanish-speaking marketers/analysts uploading Google Ads Report Editor exports to audit campaign performance.

## Brand personality & voice

- All UI copy in Spanish; tone mirrors the original Streamlit app (instructional, guide-like).
- Named "Miau".

## Visual design & UX direction

- Vite + React SPA.
- Layout: left side panel (platform selector — only Google Ads for now; file upload accepting .csv/.xlsx/.xls; editable performance targets CTR, CPC, CPA, conversion rate with explainer text; downloadable CSV template) + main content area.
- Empty state: onboarding guide — how to export from Google Ads Report Editor, required/optional columns table, warnings, step-by-step instructions.
- Loaded state: 5 KPI cards (investment, impressions, clicks, CTR, CPA; USD via live exchange rates from the same public API the Python app used) + 4 tabs:
  - **Insights**: campaign eligibility, targets-vs-actuals table, 7-question traffic-light summary with clickable cards, per-question detail with "see remaining campaigns" expander, Markdown report download.
  - **Charts**: daily trend with metric selector, top-10 campaigns by spend, CPA vs conversions, Pareto concentration, CTR vs CPA efficiency.
  - **By campaign** / **Daily detail**: tables with descriptive column names + CSV downloads.
- Reuse Streamlit-like patterns: expanders, tabs, traffic-light cards, editable target inputs.

## Decisions, constraints & rationale

- Analysis logic reimplemented 1:1 from Python: Spanish/English header detection, cleaning, "--" handling, Total-row removal, currency conversion, eligibility rules, benchmarks, diagnostics, outlier detection, Pareto, prioritization.
- Groq AI executive summary feature intentionally excluded; everything else works without it.
- Build passes (fixed TS errors in lib files: metrics, eligibility, presentation, reporting, diagnostics Pareto typing, import paths).
- Not yet verified in browser — needs user click-through.

## Open questions & assumptions

- Does the browser render/interact correctly (only build verified)?
- Should the Groq AI summary be added later?
- Are additional platforms (beyond Google Ads) planned, or is the selector vestigial from the original app?