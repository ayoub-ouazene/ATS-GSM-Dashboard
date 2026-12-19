# ATS GSM Observatory

**HAICK 2026 · Spatio-Temporal GSM Data Visualization**

[Interactive jury presentation](https://ats-gsm-dashboard.vercel.app/presentation) · [Live dashboard](https://ats-gsm-dashboard.vercel.app) · [Methodology and results](REPORT.md) · [Competition brief](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview)

ATS GSM Observatory helps operators investigate fleet records of GSM signal dropping below 30%. It combines a national map of recorded drops, historical comparisons, event inspection, report coverage, and next-day forecasts. The source records only low-signal events. An empty map area provides no evidence of healthy coverage.

The **live dashboard uses read-only synthetic data** and requires no sign-in. The figures and model scores in [the report](REPORT.md) come from the official competition archive.

The jury presentation includes interactive data examples, presenter notes, and four guided demonstrations in the live dashboard.

## Evaluation guide

| View | What it demonstrates |
| --- | --- |
| **Overview** | H3 aggregation from national to local scale. Color encodes event count and outline width encodes mean duration. **Compare periods** allows independent start and end times and uses shared time buckets and a shared count scale. |
| **Events** | Inspection of individual intervals, their recorded endpoints, duration, and GPS flags. |
| **Forecasts** | Next-day estimates, 90% prediction intervals, held-out model and baseline scores, and links from anomaly alerts to the underlying records. |
| **Data Quality** | Report availability across the archive, missing months and days, and counts of invalid coordinates or other flagged records. |

**Mappable events** is the percentage of events in the current selection with a valid start location. These events can be assigned to an H3 map cell. An unusable end location does not prevent an event from being mapped if its start is valid. Events without a valid start still contribute to the archive-wide timeline and event list. [Metric definition and official counts](REPORT.md#33-mappable-events-and-spatial-concentration)

## Reproduce locally

Runs with **Python 3.12 or 3.13** and **Node.js 20.9 or later**. The commands below use a POSIX shell. On Windows PowerShell, replace `source .venv/bin/activate` with `.\.venv\Scripts\Activate.ps1`. If script activation is unavailable, invoke `.\.venv\Scripts\python.exe` and `.\.venv\Scripts\kaggle.exe` directly. Use `npm.cmd` if PowerShell blocks the npm script.

### 1. Install dependencies

From the repository root:

```sh
cd dashboard
python -m venv .venv
source .venv/bin/activate
python -m pip install .
npm ci
```

### 2. Prepare an archive

**Synthetic demo.** Generates fictional events and GPS flags across the official archive's 13-month report calendar, including the October–November 2023 gap and the missing report on 15 December 2023. The report dates mirror the source calendar; event counts and model results are synthetic. The forecast step is optional.

```sh
python -m scripts.make_demo
python -m backend.prepare data/demo.zip --dataset demo --output data/demo.duckdb
python -m backend.forecast --db data/demo.duckdb
```

**Official archive.** Requires an authorized Kaggle account. The Kaggle CLI lists and downloads the competition files. Use `kaggle auth login` if authentication is needed.

```sh
python -m pip install kaggle
kaggle competitions files haick-2026-spatio-temporal-gsm-visualization
kaggle competitions download haick-2026-spatio-temporal-gsm-visualization -p data/raw
python -m backend.prepare data/raw/haick-2026-spatio-temporal-gsm-visualization.zip --dataset competition --output data/gsm.duckdb
python -m backend.forecast --db data/gsm.duckdb
```

Preparation retains the dated report filenames to establish availability, then writes a DuckDB archive. The official archive has 334 supplied report days across 13 calendar months. The forecast command writes the local JSON artifact that enables the Forecasts view. [Preprocessing methodology](REPORT.md#4-data-cleaning-preprocessing-and-aggregation)

### 3. Run the dashboard

Run Flask from `dashboard/` with the virtual environment active. Select the database to match the preparation above.

```sh
python -m backend.server --db data/demo.duckdb
# For the official archive, use --db data/gsm.duckdb instead.
```

In a second terminal, from `dashboard/`:

```sh
npm run dev -- --hostname 127.0.0.1
```

The [local dashboard](http://127.0.0.1:3000) forwards requests to Flask on port 8050. The source label identifies the active archive. Both API and dashboard run locally with bundled assets after preparation.

## Source and verification

| Component | Location |
| --- | --- |
| Dashboard, map, and timeline | [dashboard/app/](dashboard/app/) |
| Ingestion, cleaning, and H3 indexing | [dashboard/backend/prepare.py](dashboard/backend/prepare.py) |
| Report verification and append | [dashboard/backend/archive_import.py](dashboard/backend/archive_import.py) |
| Forecast training and evaluation | [dashboard/backend/forecast.py](dashboard/backend/forecast.py) |
| Pipeline and API regression checks | [dashboard/tests/](dashboard/tests/) |

From `dashboard/`:

```sh
python -m unittest discover -s tests -v
npm run build
```

The competition reports, prepared databases, fitted models, and per-cell prediction files are excluded from the public repository. The data audit, cleaning rules, and model comparison are documented in [REPORT.md](REPORT.md). Local report imports are opt-in and are described in the [methodology](REPORT.md#45-adding-reports-to-the-prepared-archive).

## Asset attribution

The map uses [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) country boundaries and [58-wilaya boundaries](https://github.com/namrouche993/algeria-wilayas-geojson/tree/main/v58). The [ATS logo](https://commons.wikimedia.org/wiki/File:Logo_ATS.jpg), basemap, fonts, and icons are bundled with their available [vendor licenses](dashboard/public/static/vendor/) and [wilaya boundary license](dashboard/public/WILAYA-LICENSE.txt).
