# ATS GSM Observatory

ATS GSM Observatory is a local, interactive Next.js dashboard for the HAICK 2026 Spatio-Temporal GSM Data Visualization Challenge. It maps reported signal drops below 30%, compares historical periods, exposes sampling and GPS limitations, and includes a next-day forecasting and anomaly-detection workbench. A Flask API reads the prepared DuckDB database.

The complete application is in [dashboard/](dashboard/). Next.js serves the frontend and bundled map assets locally. Flask serves the data API on port 8050 in read-only mode by default. The original reports, generated database, and model artifacts live under `dashboard/data/`, which Git ignores. The [unified report](REPORT.md) covers the archive audit, implementation, model evaluation, and jury walkthrough.

[Setup and run](#setup-and-run) · [Import reports](#append-new-reports-locally) · [Ports and production mode](#custom-ports-and-production-mode) · [Troubleshooting](#troubleshooting)

## Setup and run

From the repository root, enter the application folder in each terminal before running the commands below. The examples use Windows PowerShell.

```powershell
Set-Location .\dashboard
```

On macOS or Linux, use `cd dashboard`, `python3` to create the virtual environment, `.venv/bin/python` and `.venv/bin/kaggle` for the Python tools, and `npm` in place of `npm.cmd`.

### 1. Install dependencies

Use **Python 3.13** for the pinned Python dependencies and **Node.js 20.9 or newer** with npm. Keep several GB of free disk space available when processing the full competition archive.

```powershell
python --version
node --version
npm.cmd --version

python -m venv .venv
.\.venv\Scripts\python.exe -m pip install --upgrade pip
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
npm.cmd ci
```

The explicit Python path uses the virtual environment without requiring PowerShell script activation. Internet access is needed to install dependencies and download the official archive. The map, icons, and fonts are bundled, so the running dashboard can work offline once the data and dependencies are in place.

### 2. Prepare one dataset

| Dataset | Choose this for | Prepared database |
| --- | --- | --- |
| Synthetic demo | First setup, feature testing, or sharing a preview | `data/demo.duckdb` |
| Official competition archive | Analysis of the actual competition data | `data/gsm.duckdb` |

#### Synthetic demo

This path requires no Kaggle account. The generator creates fictional signal events, missing report days, and GPS flags.

```powershell
.\.venv\Scripts\python.exe -m scripts.make_demo
.\.venv\Scripts\python.exe -m backend.prepare data/demo.zip --dataset demo --output data/demo.duckdb
```

#### Official competition archive

Use a Kaggle account that has access to the [HAICK 2026 competition](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview). Join the competition and accept its rules if prompted. The CLI must be authenticated as that same account.

Install the Kaggle CLI if it is missing. If `kaggle` already works on your machine, use it in place of the explicit executable path below.

```powershell
.\.venv\Scripts\python.exe -m pip install kaggle
.\.venv\Scripts\kaggle.exe --version
```

If you are not already signed in, authenticate with the CLI and follow the browser prompt. Keep credentials outside the repository.

```powershell
.\.venv\Scripts\kaggle.exe auth login
```

Then list the competition files to check access and download the archive.

```powershell
New-Item -ItemType Directory -Force -Path data/raw | Out-Null
.\.venv\Scripts\kaggle.exe competitions files haick-2026-spatio-temporal-gsm-visualization
.\.venv\Scripts\kaggle.exe competitions download haick-2026-spatio-temporal-gsm-visualization -p data/raw
.\.venv\Scripts\python.exe -m backend.prepare data/raw/haick-2026-spatio-temporal-gsm-visualization.zip
```

If you already have the ZIP, pass its path directly to `python -m backend.prepare`. The command also accepts an extracted folder or a single CSV. Keep the daily filenames and dated folder structure when extracting so the pipeline can count report days, including reports with no GSM events.

Preparation validates event timestamps, flags GPS issues, builds the map index, and writes the DuckDB file. The [preprocessing report](REPORT.md#4-data-cleaning-preprocessing-and-aggregation) lists every cleaning rule, exclusion, and aggregation step. Reuse the prepared file for subsequent sessions. Running the preparation command again with the same output path replaces the prepared archive, including anything appended through the dashboard. Stop Flask before rebuilding that file.

### 3. Train forecasts (optional)

Overview, Events, and Data Quality work as soon as the database is ready. Run the command that matches your database to enable Forecasts and anomaly results.

```powershell
# Synthetic demo
.\.venv\Scripts\python.exe -m backend.forecast --db data/demo.duckdb

# Official competition archive
.\.venv\Scripts\python.exe -m backend.forecast --db data/gsm.duckdb
```

The forecast module writes `<database-name>.forecast.json` and `<database-name>.forecast.joblib` next to the database by default. Flask looks for the JSON next to the database it opens. If you specify another JSON path with the forecast command's `--output` option, pass that same path to the server with `--forecast`. Training needs enough reported days with consecutive history, so a small sample CSV may support the dashboard without supporting a forecast.

### 4. Start Flask and Next.js

**Terminal 1 — Flask API.** Run one of these commands, then leave that terminal open.

```powershell
# Synthetic demo
.\.venv\Scripts\python.exe -m backend.server --db data/demo.duckdb

# Official competition archive
.\.venv\Scripts\python.exe -m backend.server --db data/gsm.duckdb
```

**Terminal 2 — Next.js.** Open another PowerShell window in `dashboard/`.

```powershell
npm.cmd run dev -- --hostname 127.0.0.1
```

Open [ATS GSM Observatory](http://127.0.0.1:3000). Flask listens at `http://127.0.0.1:8050` by default. Next.js serves the UI and forwards its API requests to Flask. Check the source label at the top of the dashboard to confirm you opened the intended archive.

On later runs, start both processes again. You only need to prepare the database and train forecasts when the input or archive changes. Stop either process with **Ctrl+C** in its terminal.

### 5. Check the connection

From a third PowerShell window, compare the direct API response with the response through Next.js. Both should report the same dataset and counts.

```powershell
Invoke-RestMethod http://127.0.0.1:8050/api/meta |
  Select-Object dataset, reports, event_rows, first_event, last_event, imports_enabled

Invoke-RestMethod http://127.0.0.1:3000/api/meta |
  Select-Object dataset, reports, event_rows, first_event, last_event, imports_enabled
```

For the full competition archive prepared for this project, **Data Quality** spans March 2023 through March 2024. It includes months with no supplied reports.

## Append new reports locally

Imports are opt-in. To enable them, stop Flask and restart it with `--enable-imports` against the same database path. The example below uses the official database path. Use `data/demo.duckdb` to rehearse the import with synthetic data.

```powershell
.\.venv\Scripts\python.exe -m backend.server --db data/gsm.duckdb --enable-imports
```

1. Open **Data Quality → Import reports** in the local dashboard.
2. Select a UTF-8 CSV or a ZIP of dated CSV reports. Name a standalone report with a date at the end, such as `Detailed Event Report 02-04-2024.csv`, or keep the original dated archive folders when zipping reports.
3. Select **Verify file**. Review the report dates, input rows, recorded events, GPS flags, and excluded categories. Verification leaves the database untouched.
4. Select **Append reports**. The server verifies the upload again and updates events, map cells, and report coverage in one database transaction. The calendar updates after success.
5. To refresh forecasts, stop Flask, rerun `python -m backend.forecast --db` with the updated database path, and restart Flask. The app withholds the old forecast once the archive changes.

The verifier accepts comma- or semicolon-separated rows and requires these eight columns:

| Columns | Expected values |
| --- | --- |
| `EventDescription` | Event category. The pipeline keeps events described as GSM below 30%. |
| `EventStartDate`, `EventEndDate` | Dates in `DD/MM/YYYY` format. |
| `EventStartTime`, `EventEndTime` | Times in `HH:MM:SS` format. The end must be at or after the start. |
| `TotalDuration` | Reported duration in `HH:MM:SS` format, when supplied. The pipeline uses the timestamps to compute elapsed time. |
| `StartLongLat`, `EndLongLat` | Longitude and latitude separated by a comma. Quote each coordinate pair if the CSV itself uses commas. Missing or invalid coordinates are flagged during processing. |

An upload is limited to 32 MiB. A ZIP can contain at most 1,100 CSV reports and 256 MiB of uncompressed CSV data. Duplicate report dates within the upload, report dates already present in the archive, duplicate events already present, malformed CSV rows, and invalid GSM timestamps cause validation to fail. Keep the source files for successful imports. If you need to replace an existing report, rebuild from all the source files you want in the archive, including previous imports.

## Custom ports and production mode

If the Flask port is in use, start Flask on another port and set `SIGNAL_ATLAS_API_ORIGIN` in the terminal that starts Next.js. If only the Next.js port is in use, change its `--port` without changing the Flask address.

```powershell
# Terminal 1
.\.venv\Scripts\python.exe -m backend.server --db data/demo.duckdb --port 8051

# Terminal 2
$env:SIGNAL_ATLAS_API_ORIGIN = 'http://127.0.0.1:8051'
npm.cmd run dev -- --hostname 127.0.0.1 --port 3001
```

For a local production build, keep Flask running and run the following instead of the Next.js dev server. If you use a custom API origin, set it before both building and starting Next.js. Rebuild when that origin changes.

```powershell
npm.cmd run build
npm.cmd run start -- --hostname 127.0.0.1 --port 3000
```

### Vercel demo

Open the [hosted ATS GSM Observatory](https://ats-gsm-dashboard.vercel.app).

The Vercel project uses the Flask preset with `dashboard/` as its root directory and access to the repository files outside that directory. Its build step exports the Next.js dashboard and generates a fresh synthetic database and forecasts. Flask serves the demo API on the same domain. The public build does not require Kaggle credentials and keeps report imports disabled.

## Troubleshooting

| Symptom | What to check |
| --- | --- |
| Kaggle returns 401 or 403 | Check which account the CLI uses. Confirm that account accepted the competition rules and can list the competition files. |
| Python cannot import DuckDB, Flask, or PyArrow | Use the virtual environment’s Python and rerun the dependency installation from step 1. |
| The UI opens but says the archive is unavailable | Test Flask’s `/api/meta` endpoint directly. If it works, check the frontend API origin. If Flask reports missing data, check the path passed to `--db` and prepare that database first. |
| Only the demo months appear | Check the source label and `dataset` in `/api/meta`. Restart Flask with the competition database and make sure Next.js points to that Flask port. |
| DuckDB reports a file lock | Stop any Flask process holding that database open before rebuilding it or running training that needs a different access mode. |
| Forecasts are missing or stale | Run `python -m backend.forecast --db` against the same database Flask serves. Check that Flask can read the matching forecast JSON. |
| Imports are disabled | Restart Flask with `--enable-imports` and open the dashboard from a loopback address such as `127.0.0.1`. |
| The importer says a report already exists | Remove that date from the upload to append the remaining reports. Rebuild from the corrected source if the existing date needs replacement. |

## Walk through the application

1. Open **Overview** and pick a period. The map and timeline update together. Color shows event frequency and border width shows mean event time within the window.
2. Select a map cell or hotspot row to scope the timeline and event list to that area. Open **Compare periods**, choose the start and end date and time for both windows, and select **Apply comparison**. Use **Previous period** to make Period B the window immediately before Period A with the same duration, or **Swap periods** to reverse them. Each end time is exclusive. Choose **View events** on either summary row, then **Back to comparison** to return to those dates.
3. Click or drag on the timeline to zoom in. Use **Custom** for an exact date and hour. Open **Day-of-week patterns** to compare activity across the week.
4. Open **Events** to filter GPS flags, moving drops, nearby endpoints, or duration mismatches. Use the detail button to see the recorded endpoints.
5. Open **Forecasts**, choose any modeled area and switch between starts and event minutes. The estimate names its day and 90% prediction range. **Inspect previous 7 days** opens the historical records for that area. Expand **How accurate was the forecast?** for model and baseline scores, or **Unusual increases in the archive** to open the records behind an alert.
6. Open **Data quality** to see which dates have reports. Selecting a date opens the archive-wide hourly timeline, including dates with no supplied report. Expand **Cleaning rules and counts** to see how flags were assigned.

## Verification

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
npm.cmd run build
npm.cmd run typecheck
```

The regression checks cover both archive delimiters, filename-based report availability, invalid timestamps, midnight allocation, H3-scoped events, forecast features, and import verification and append behavior. For a manual check, open the four dashboard tabs, compare two periods, and try an import on the synthetic database. The [methodology report](REPORT.md) describes the data processing and model evaluation.

## Project files

| Path | Purpose |
| --- | --- |
| [`dashboard/app/`](dashboard/app/) | Next.js dashboard |
| [`dashboard/backend/`](dashboard/backend/) | Flask API, preparation, report imports, and forecasts |
| [`dashboard/scripts/`](dashboard/scripts/) | Generate synthetic reports and rebuild bundled map assets |
| [`dashboard/tests/`](dashboard/tests/) | Data pipeline and API regression checks |
| [`dashboard/public/`](dashboard/public/) | Bundled maps, branding, fonts, and vendor licenses |
| `dashboard/data/` | Local archives, databases, and forecast artifacts, ignored by Git |

## Submission

Make a public repository containing this folder's source and documentation, without `data/` or real-data screenshots and exports. The team lead submits one Kaggle Writeup titled with the official team name under Spatio-Temporal GSM Data Visualization, adds up to three teammates as collaborators, and attaches the public GitHub URL both in Project Links and in the body. The Kaggle form requires a cover image. Prepare a five-minute live demo followed by two to three minutes of Q&A. The jury evaluates the version pushed by the deadline. [Official overview and submission instructions](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview) · [Rules](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/rules)

## Public assets and libraries

The [Algérie Télécom Satellite logo](https://commons.wikimedia.org/wiki/File:Logo_ATS.jpg) is bundled locally. Map labels use the simplified [58-wilaya boundary dataset](https://github.com/namrouche993/algeria-wilayas-geojson/tree/main/v58) under its [MIT license](dashboard/public/WILAYA-LICENSE.txt). Region names are approximate geographic groupings.

The regional map uses Natural Earth country boundaries, with wilaya boundaries drawn separately for Algeria. Leaflet, Lucide icons, and the Newsreader, Manrope and Geist Mono fonts are served locally for offline use. [Vendor licenses](dashboard/public/static/vendor/) · [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) · [Leaflet](https://leafletjs.com/) · [Lucide](https://lucide.dev/) · [Newsreader](https://fontsource.org/fonts/newsreader) · [Manrope](https://fontsource.org/fonts/manrope) · [Geist Mono](https://fontsource.org/fonts/geist-mono)
