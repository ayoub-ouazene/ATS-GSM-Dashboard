# ATS GSM Observatory

## Methodology and design report for HAICK 2026

ATS GSM Observatory helps a telecom operator decide which recorded low-signal clusters deserve investigation. The application combines a map, historical comparison, event inspection, report coverage and a forecast of logged events. It is designed for a local live demonstration and runs from the public code with either the private competition archive or a fictional preview dataset. [Official challenge brief](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview)

### 1. Exploration and hypotheses

The first hypothesis was that frequent short signal drops and a few sustained drops would suggest different investigation priorities. This led to separate measures for event frequency, total event time and mean event time. The second was that isolated peaks could reflect fleet activity, calendar coverage, or a GPS artifact. This led to a report calendar, explicit sparse-cell styling, and interval-level GPS review. The third was that recent and weekly activity might predict next-day recorded counts and accumulated event minutes for well-observed areas. We evaluated that question against simple references and kept the targets tied to what the dataset actually records.

We read the official Kaggle schema and checked the full ZIP manifest. The source contains comma- and semicolon-delimited CSVs, including a schema variant with an extra `EventType` field. The data is an event log with a signal threshold of 30%. It has no fleet exposure denominator. An empty area can represent normal signal, an unvisited area, or a gap in reporting. Two endpoints can suggest movement, while the exact route and device history are unavailable. A segment with nearby endpoints can also come from a vehicle that moved and returned. [Kaggle data schema](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/data)

### 2. Reproducible data pipeline

- **Ingestion.** `prepare.py` reads daily CSVs from the ZIP or an extracted folder, detects the delimiter from each header, processes Arrow batches, and writes a DuckDB database. It determines supplied dates from report filenames. A standalone file with an unrecognized name falls back to recorded start dates.
- **Event definition.** The pipeline keeps records described as GSM signal below 30%. It parses the start and end timestamp in the source clock. Missing or reversed times are counted and excluded. Dates use the original reporting clock because the files do not establish a timezone. Identical rows are retained because the dataset has no device or event ID to establish that identical records describe the same incident.
- **Interval accounting.** A window is start-inclusive and end-exclusive. Event counters in the headline show intervals overlapping the window, while the historical frequency chart counts starts. Durations are clipped to the overlap with each displayed bucket or period. An interval from 23:55 to 00:10 contributes five event-minutes to one day and ten to the next. Distinct events can overlap in time, so totals represent summed event time. A zero-length interval can still contribute a start.
- **Coordinate checks.** We parse longitude before latitude, check geographic bounds, and flag the 0,0 placeholder. A valid start can be mapped even when the end is missing or suspicious. Records with no valid start still appear in temporal counts and the event explorer. A straight-line gap of at least 500 m that implies more than 140 km/h or takes zero seconds triggers a possible drift flag. An unflagged gap of at least 300 m is classified as likely moving. A difference between elapsed and supplied duration is flagged when it exceeds both 60 seconds and 10% of elapsed time. The time and GPS heuristics flag records for review and use author-selected thresholds.
- **Spatial aggregation.** A record belongs to the H3 cell containing its start. Leaflet zoom levels select H3 resolutions 3 through 8. At detailed views queries filter around the visible map with padding so panning shows adjacent areas. The map requests at most 1,000 displayed cells and discloses truncation. Offline Natural Earth boundaries provide public geographic context. [H3 documentation](https://h3geo.org/docs/api/indexing/) · [Natural Earth terms](https://www.naturalearthdata.com/about/terms-of-use/)

### 3. Graphical and operator workflow

The map encodes frequency in a teal-to-citron ramp with increasing lightness. Outline width shows mean event time. The map recalculates its logarithmic count scale from the visible cells, with saturation starting near their 95th percentile. The legend shows the current range. Increasing lightness, numeric tooltips, outline widths and dashes give readers ways to interpret the map with limited color perception. Both metrics are available as numbers in the hotspot list and tooltips. Dashed strokes mark areas with fewer than five events. The basemap uses a muted background, offline geographies and zoom-dependent place labels.

The dashboard links the time window to the map, KPI cards and event explorer. Selecting a hotspot narrows the timeline and event list. The timeline rolls up long periods weekly, medium periods daily, and windows up to 72 hours hourly. Hatching marks buckets with missing or partial report days. Brushing the chart changes the period, and the datetime fields provide a precise keyboard-accessible alternative. A comparison overlays the second period by relative position when both windows have the same bucket size, exposes actual dates in the tooltip, and shows reported-day counts beside changes. A seven-day profile shows average starts per supplied report day for each weekday. When bucket sizes differ, the dashboard shows period totals and explains the difference in scale. Changes in observed counts can reflect changes in fleet activity or report availability.

The event explorer includes paged results, type and quality filters, clipped and full durations, and start and end detail. The drawn connector is a straight visual link between the supplied endpoints. Area names use nearby settlements for orientation; the H3 cell and endpoints define the actual scope. The quality calendar opens archive-wide hourly activity for supplied and missing dates within the reporting span. Comparison totals link to either period's records. Back navigation restores the original dates and area.

The cartographic layout pairs an ivory background with a blue relief map. Regional elevation shading provides geographic context and is hidden at detailed zoom levels. Newsreader sets the headings and summary figures, Manrope the controls, and Geist Mono the map coordinates and chart labels. On desktop the area index sits beside the map. Bars in the index show each value relative to the highest listed value for the selected ranking. The four period totals follow the map. Hovering over or focusing a hotspot in the list opens its map tooltip. Exact dates, weekday patterns, model validation, anomaly records and cleaning diagnostics open on demand. Brief entrance and interaction transitions follow the device’s reduced-motion preference.

### 4. Predictive analytics and anomaly detection

`forecast.py` trains two pooled gradient-boosted tree regressors with Poisson loss, one for daily event starts and one for daily event minutes. The model uses a fixed H3 resolution of 5 and up to 48 cells selected by activity before the training cutoff. Inputs include calendar and cell location, lags of 1, 2, 3 and 7 days, trailing means of 3 and 7 days, and a trailing 7-day standard deviation. Lag and rolling features use information from before the predicted date. A date must have seven consecutive prior reported days to participate. Within a supplied daily report a cell without events gets zero recorded starts. Unreported dates stay missing.

Eligible dates are split chronologically into initial training, model selection, interval calibration and final test. For each target, validation MAE selects between boosting, yesterday, the same day last week and the trailing seven-day mean. The candidate ML model is refit on training plus selection dates. The test period is held out from fitting and model selection. Daily test predictions are one-step-ahead and use previously observed test days once they would have become available. No external weather, road-traffic or coverage inputs are used.

The uncertainty band uses a finite-sample 90% quantile of calibration residuals. We divide each absolute error by the square root of the predicted value, with a minimum denominator of one. The dashboard reverses that scaling for each prediction and clips the lower bound at zero. We report observed holdout coverage because nearby cells and consecutive days are dependent. Parameters, thresholds and cell limits are documented so the same run can be reproduced.

The anomaly view scans the last 14 supplied dates for increases in counts or event minutes. It estimates a robust reference from the previous 42 calendar days of available reports, uses weekday-matched observations when four are available, and flags observations at least 3.5 scale units above the reference median after applying a minimum absolute increase. These alerts identify review candidates without labeled incident causes or a measured false-positive rate. The forecast screen links each anomaly to its underlying records. A separate area selector covers every modeled cell. Switching units preserves the selected area, and the seven-day history action opens the observed records leading up to its forecast date.

### 5. Validation and limitations

#### Official archive audit

| Measure | Count |
| --- | ---: |
| Supplied daily files | 334 |
| Input rows | 16,113,835 |
| Retained event intervals | 16,113,726 |
| Invalid or reversed timestamp pairs excluded | 109 |
| Retained events without a mappable start | 3,403,239 |
| Events with an invalid endpoint or GPS speed flag | 3,446,448 |
| Intervals spanning midnight | 2,500 |
| Zero-duration starts | 4,076 |
| Duration mismatches exceeding the configured tolerance | 0 |

The supplied report dates run from 1 March 2023 through 30 March 2024. The final interval end falls on 31 March 2024. Within the supplied reporting span, 62 calendar days have no daily file. About 21.1% of retained events have no usable start coordinate, so the map and the full-archive counts have different spatial scope. The optional `EventValue` and additional `EventType` column were unnecessary to define or measure these event intervals.

#### Held-out forecasting results

The official run used 48 cells. Training used 187 eligible dates, model selection used 38, and band calibration used 41. The untouched test split covered 47 eligible dates from 13 February through 30 March 2024, totaling 2,256 cell-days. Validation selected gradient boosting for both targets. The archived demonstration forecasts 31 March 2024 from data through 30 March.

| Method | Event starts MAE | Event minutes MAE |
| --- | ---: | ---: |
| Gradient boosting, selected on validation | 92.26 | 256.13 |
| Previous day | 192.74 | 512.54 |
| Same day last week | **78.11** | **228.38** |
| Trailing seven-day mean | 193.93 | 506.20 |

MAE measures mean absolute error per cell-day. The weekly baseline led both metrics on the test split. The deployed boosting models remain the choices made on validation, preserving the separation between evaluation and model selection. Their held-out weighted absolute percentage errors were 18.0% for event starts and 18.5% for event minutes. The nominal 90% intervals covered 97.2% and 96.8% of held-out observations respectively, so the bands were conservative on this split. The official jury rubric can award a modeling bonus, with the live demonstration determining points. [Kaggle evaluation rubric](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview/evaluation)

#### Verification

Five regression checks passed for mixed archive formats and report dates, interval clipping and zero-length starts, H3 and GPS filters, whole-cell counts at viewport edges, and prior-only forecast features. Both the official app and synthetic preview passed desktop and mobile Chromium flows for comparison, event drill-down, calendar navigation, and forecast inspection. The browser recorded no failed requests, page errors, or outside requests in those flows. On the official archive, the weekly timeline reconciled with the summary totals for starts and event seconds, and the reporting calendar reconciled with all 334 source days. The optimized interval query preserved all 57 weekly buckets and took about nine seconds for the full archive in a local benchmark.

The forecast is evaluated as a historical replay from the last available report. Forecast activity estimates depend on continued reporting and comparable fleet behavior. Timestamped archive events stand in for data that would have been available at the historical cutoff; there is no receipt timestamp with which to audit operating delays. The tested results apply to the modeled H3 cells and the supplied archive. Blank regions retain the event-log ambiguity throughout the dashboard.

### 6. Five-minute jury demo

1. Open the archive overview and explain the signal threshold and the meaning of a blank map. Point out frequency, time and reported-day counts.
2. Select a hotspot, switch between starts and event time, compare a prior period, then brush an interesting day or hour.
3. Open an event in the selected cell, inspect both endpoints and the interval, then show the date coverage and GPS flag rules.
4. Present the model and its baseline comparison, forecast interval and anomaly workflow. Open a flagged anomaly's underlying records.
5. Close with the public source, reproducible preprocessing and methodology. Run the demo locally with the private archive, or use the synthetic dataset for a public preview.

The [README](README.md) contains the exact run commands. The implementation lives in `prepare.py`, `forecast.py`, the Flask API in `server.py`, the Next.js dashboard in `app/`, public map assets in `public/static/`, and the optional `make_demo.py` preview generator.

### 7. Competition review

| Jury criterion | Where to verify it in ATS GSM Observatory |
| --- | --- |
| Visual encoding (35) | Zoom the map to change aggregation. Inspect counts, mean durations and sparse outlines against numeric values in the area index and tooltip. |
| Historical exploration (30) | Brush from the full archive to a day or hour, compare periods and open the weekday profile. Event minutes split at time boundaries. |
| Event bias (20) | Read the blank-map explanation, missing-report hatching, GPS rules and report calendar. Counts depend on the routes traveled. |
| Operator interaction (15) | Select a cell, inspect its records and review original endpoints, duration and flags. |
| Predictive bonus (10) | Inspect next-day cell forecasts, empirical intervals, held-out errors and baselines. Open the event list for a historical anomaly. |

The live help dialog includes this rubric and submission instructions. Local verification covered desktop and phone interactions, both datasets, empty results, invalid time ranges, event paging, filtering, timeline zoom, model details and drill-down. Across the full official archive, starts, summed event seconds and report-day counts reconciled with the timeline. The sparse-cell rule and color scale are design choices. The jury assigns all scores.

The public source package contains the dashboard, README, preprocessing, model code, tests, public map assets and this report. Inputs, databases, model outputs and screenshots are excluded. Public GitHub visibility at the deadline, the eligible commit, team registration, the single Kaggle Writeup and the live presentation require external evidence. Local verification does not establish those milestones.
