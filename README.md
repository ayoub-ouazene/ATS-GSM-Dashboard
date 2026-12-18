# Signal Atlas

Signal Atlas is a local, interactive dashboard for the HAICK 2026 Spatio-Temporal GSM Data Visualization Challenge. It maps reported signal drops below 30%, compares historical periods, exposes sampling and GPS limitations, and includes a next-day forecasting and anomaly-detection workbench.

The application serves its frontend and maps locally. The original reports, generated database, fitted models and per-cell predictions live under `data/`, which Git ignores. The repository contains public software and basemap assets. The [methodology report](REPORT.md) documents how the application and models work.

## Run with the official archive

From this folder in PowerShell, use Python 3.13 or a compatible recent Python environment. Access to the official archive must already be enabled on the Kaggle account used by the CLI. You can also download the ZIP in Kaggle and pass its local path to `prepare.py`.

```powershell
python -m venv .venv
.venv/Scripts/python.exe -m pip install -r requirements.txt
kaggle competitions download haick-2026-spatio-temporal-gsm-visualization -p data/raw
.venv/Scripts/python.exe prepare.py data/raw/haick-2026-spatio-temporal-gsm-visualization.zip
.venv/Scripts/python.exe forecast.py
.venv/Scripts/python.exe server.py
```

Open [Signal Atlas on localhost](http://127.0.0.1:8050). Reuse the prepared database and forecast artifacts on subsequent starts. The default server binds to localhost. The app supports running the dashboard before model training finishes. `prepare.py` also accepts an extracted report directory or a single CSV. Close a running server before replacing its database on Windows.

## Run with synthetic data

The synthetic generator produces entirely fictional events, including a calendar gap, cross-midnight intervals and GPS flags. The app labels the source as synthetic. This route supports an offline jury rehearsal or a public code preview with no competition data.

```powershell
.venv/Scripts/python.exe make_demo.py
.venv/Scripts/python.exe prepare.py data/demo.zip --dataset demo --output data/demo.duckdb
.venv/Scripts/python.exe forecast.py --db data/demo.duckdb
.venv/Scripts/python.exe server.py --db data/demo.duckdb
```

Use `--port` to change the local port. Use `--cells` on `forecast.py` to change the training-period selection of H3 forecast areas. Public map assets and license files are included. `python fetch_assets.py` rebuilds them if needed and requires internet access and Pillow. Full preprocessing may require several GB of free space for temporary spill files.

## Walk through the application

1. Open **Overview** and pick a period. The map and timeline update together. Color shows event frequency and border width shows mean event time within the window.
2. Select a map cell or hotspot row. The timeline and event list narrow to that area. Use **Compare periods** to see both windows and their report coverage side by side. Choose **View events** on either row, then **Back to comparison** to return to those dates.
3. Click or drag on the timeline to zoom in. Use **Custom** for an exact date and hour. Open **Day-of-week patterns** to compare activity across the week.
4. Open **Events** to filter GPS flags, moving drops, nearby endpoints, or duration mismatches. Use the detail button to see the recorded endpoints.
5. Open **Forecasts**, choose any modeled area and switch between starts and event minutes. The estimate names its day and 90% prediction range. **Inspect previous 7 days** opens the historical records for that area. Expand **How accurate was the forecast?** for model and baseline scores, or **Unusual increases in the archive** to open the records behind an alert.
6. Open **Data quality** to see which dates have reports. Selecting a date opens the archive-wide hourly timeline, including dates with no supplied report. Expand **Cleaning rules and counts** to see how flags were assigned.

## Verification

```powershell
.venv/Scripts/python.exe -m unittest -v test_pipeline
```

The regression checks exercise both archive delimiters, filename-based report availability, timestamp rejection, midnight allocation, zero-duration starts, H3-scoped events, GPS flags and forecasting features that use only prior values. The [report](REPORT.md) records checks against the full official archive and the held-out model results.

## Submission

Make a public repository containing this folder's source and documentation, without `data/` or real-data screenshots and exports. The team lead submits one Kaggle Writeup titled with the official team name under Spatio-Temporal GSM Data Visualization, adds up to three teammates as collaborators, and attaches the public GitHub URL both in Project Links and in the body. The Kaggle form requires a cover image. Prepare a five-minute live demo followed by two to three minutes of Q&A. The jury evaluates the version pushed by the deadline. [Official overview and submission instructions](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview) · [Rules](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/rules)

## Public assets and libraries

The regional map uses Natural Earth boundaries with local relief shading from [Mapzen Terrain Tiles](https://registry.opendata.aws/terrain-tiles/); [terrain credits](static/vendor/TERRAIN-ATTRIBUTION.md) are available from the map. Leaflet, Lucide icons, and the Newsreader, Manrope and Geist Mono fonts are served locally for offline use. Vendor licenses are under `static/vendor/`. [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) · [Leaflet](https://leafletjs.com/) · [Lucide](https://lucide.dev/) · [Newsreader](https://fontsource.org/fonts/newsreader) ? [Manrope](https://fontsource.org/fonts/manrope) · [Geist Mono](https://fontsource.org/fonts/geist-mono)
