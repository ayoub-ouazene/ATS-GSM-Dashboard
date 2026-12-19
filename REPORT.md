# ATS GSM Observatory

**HAICK 2026 Spatio-Temporal GSM Data Visualization Challenge**

Unified data audit, methodology, interface design, model evaluation, and demonstration guide.

[Setup and run commands](README.md) · [Implementation](dashboard/)

## Executive summary

ATS GSM Observatory is a local investigation tool for fleet reports of GSM signal below 30%. It maps where logged drops **started**, compares their frequency and duration across periods, and lets an operator inspect individual intervals. It also shows report gaps, GPS flags, a historical next-day forecast, and unusual increases. The files lack normal-signal observations, a device identifier, and a measure of fleet exposure. A blank map area cannot establish good coverage.

The processed archive contains 334 daily files, 16,113,835 input rows, and 16,113,726 retained event intervals. Reports cover dates from 1 March 2023 through 30 March 2024, with 62 dates lacking a daily file. The longest gap spans all 61 days of October and November 2023. Of the retained events, 3,403,239 (21.12%) have no usable starting coordinate. The map therefore represents a smaller spatial subset than the archive-wide timeline. The median interval lasts 110 seconds. Recorded starts and report availability vary markedly over the week. These observations led to H3 aggregation, separate frequency and time encodings, explicit report coverage, a data-quality page, and cautious comparison language.

Two gradient-boosted tree models estimate the next day's recorded event starts and event minutes in 48 historically active H3 areas. They were selected on a chronological validation split and evaluated on a later untouched test split. The same-day-last-week baseline achieved lower mean absolute error for both targets on the test split. The dashboard displays the selected model and the baseline scores. The official forecast is a historical replay for 31 March 2024 using reports through 30 March 2024.

## 1. Challenge interpretation and research questions

The [official challenge description](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview) calls for a multi-scale map of events below 30%, historical exploration down to an hour, inspection of start and end positions and interval duration, management of missingness and GPS uncertainty, and an optional predictive component. The [jury rubric](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview/evaluation) assigns 35 points to visual encoding, 30 to history, 20 to event bias, 15 to interactivity, and up to 10 bonus points to modeling. The [rules](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/rules) require a public repository with processing code and a methodology report, one team Kaggle Writeup, a live demonstration, and confidentiality of the original dataset.

We used five working questions to shape the implementation.

1. Where do recorded drops cluster when individual points are too dense to inspect?
2. Are frequent short drops and fewer long drops different operational patterns?
3. Do apparent changes remain interpretable after accounting for supplied report days?
4. Can the two recorded endpoints suggest movement, and which cases need GPS review?
5. Can prior daily counts and durations predict the next day's *logged* activity in observed areas?

The resulting dashboard is a triage tool. It helps identify records and areas to investigate. It does not assign a causal network diagnosis.

## 2. Source data and unit of analysis

The official schema supplies `EventDescription`, start and end dates and times, `TotalDuration`, and `StartLongLat` and `EndLongLat` as `lon, lat` strings. `EventValue` is optional. The archive also contains a variant with `EventType`. Both optional fields are excluded from the core event definition and visual measures. A row is an interval during which a tracking terminal reported GSM below 30%. It is not a periodic sample of all signal states. [Official data description](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/data)

The basic analysis unit is one retained interval. A map cell groups intervals by their **valid starting position**. A time bucket counts **starts in that bucket** and receives the seconds of every interval that overlaps it. The headline's event count counts all intervals that overlap the selected window, including intervals that started earlier. This distinction matters at narrow date ranges. Distinct intervals may overlap in real time, so summed event minutes are an accumulation across records rather than elapsed wall-clock time.

The archive has no stable device or event ID. We retain identical rows because there is no defensible way to decide that two matching records are duplicates rather than separate devices. The source clock has no established timezone, so we keep its recorded local date and time and do not infer a UTC offset.

## 3. Archive audit and observations

These results describe the prepared competition archive at `dashboard/data/gsm.duckdb`. They reflect the original archive audit, before any subsequent imports.

| Audit item | Result | Consequence for the dashboard |
| --- | ---: | --- |
| Daily source files | 334 | A report calendar can distinguish supplied dates from gaps. |
| Raw rows | 16,113,835 | Batch ingestion and database queries are needed for responsive exploration. |
| Retained below-30% intervals | 16,113,726 | This is the archive-wide event denominator. |
| Invalid or reversed timestamp pairs | 109 | Count and exclude these from interval analysis. |
| Unmappable starting coordinates | 3,403,239 (21.12%) | Keep them in time views and show the mapped share separately. |
| Valid mapped starts | 12,710,487 | Map totals have this smaller scope. |
| Invalid endpoint or GPS speed flag | 3,446,448 | Make suspect records inspectable instead of silently deleting them. |
| Intervals crossing midnight | 2,500 | Split their seconds across time buckets. |
| Zero-duration starts | 4,076 | Keep the start count, with zero event-time contribution. |
| Supplied-duration mismatch above the chosen tolerance | 0 | The rule is still implemented and documented. |

### 3.1 Report coverage and seasonality

The inclusive reporting span contains 396 calendar dates. The 334 supplied dates leave 62 without a daily file. There are two missing runs, 1 October–30 November 2023 (61 dates) and 15 December 2023 (one date). A quiet or empty bucket during a missing-report period carries a different meaning from a supplied date with no events. The calendar displays all 13 months and includes 31 March 2024, when the last retained interval ended, as a day without a report.

| Month | Supplied days | Recorded starts | Starts per supplied day |
| --- | ---: | ---: | ---: |
| Mar 2023 | 31 | 1,656,193 | 53,425.6 |
| Apr 2023 | 30 | 1,376,050 | 45,868.3 |
| May 2023 | 31 | 1,624,353 | 52,398.5 |
| Jun 2023 | 30 | 1,390,721 | 46,357.4 |
| Jul 2023 | 31 | 1,389,007 | 44,806.7 |
| Aug 2023 | 31 | 1,417,946 | 45,740.2 |
| Sep 2023 | 30 | 1,371,392 | 45,713.1 |
| Oct 2023 | 0 | 0 | Undefined |
| Nov 2023 | 0 | 0 | Undefined |
| Dec 2023 | 30 | 1,165,583 | 38,852.8 |
| Jan 2024 | 31 | 1,640,771 | 52,928.1 |
| Feb 2024 | 29 | 1,634,153 | 56,350.1 |
| Mar 2024 | 30 | 1,447,557 | 48,251.9 |

Monthly raw totals should be read alongside report counts. Even starts per supplied day remain sensitive to fleet activity and the mix of vehicles in service. We therefore do not label a high month as degraded network performance solely from these counts.

The mean starts per supplied report day vary by weekday. Monday through Friday range from about 60,665 to 63,745, Saturday is about 8,145, and Sunday about 22,596. This strong pattern motivated the day-of-week view and the seven-day lag and baseline in forecasting. It also makes weekday-matched comparison important. The data cannot separate a change in network quality from a change in fleet exposure or logging behavior.

### 3.2 Duration and segment shape

The median interval is 110 seconds. The 25th, 75th, 90th, 95th, and 99th percentiles are 44, 254, 498, 727, and 1,410 seconds. The mean is 211.81 seconds. About 4,887,408 intervals (30.33%) last under one minute, while 6,551 last at least one hour. The longest retained interval lasts about 31.91 days. Summing all interval durations gives about 39,503 event-days across records. That sum can exceed the actual calendar span because intervals from different terminals overlap.

This skewed distribution argues against one linear scale that treats count and duration as interchangeable. The map uses count for fill and mean visible event duration for stroke width. The event list exposes full and window-clipped duration, so an extreme case remains inspectable without controlling the entire map's visual range.

The endpoint heuristic assigns 6,346,062 intervals (39.38%) to “Nearby endpoints”, 6,321,216 (39.23%) to “Moving signal drop”, 3,403,575 (21.12%) to “Invalid endpoint”, and 42,873 (0.27%) to “GPS speed flag”. “Nearby” indicates endpoints within the chosen gap threshold. It does not establish that the vehicle stayed still. “Moving” describes endpoint separation, not the actual path or a verified tunnel or dead-zone cause. The invalid-endpoint category includes cases with an unmappable start, which explains why it is slightly larger than the unmappable-start total.

### 3.3 Spatial concentration

The processed data contain 66,240 occupied H3 resolution-8 cells and 2,037 occupied resolution-5 parent cells. At resolution 5, the ten busiest cells hold about 3.81 million starts, or 29.99% of all mappable starts. The 48 busiest hold about 7.54 million, or 59.34% of mappable starts. This concentration supports a ranked area index and makes a limited 48-cell forecasting workbench useful for an operator demonstration. The other areas remain on the historical map. Selecting cells for modeling from the **training period only** avoids choosing them based on later test activity.

Counts alone cannot determine a signal failure rate. Such a rate would require, for each area and period, the number of fleet traversals or another measured exposure denominator. The H3 map manages visual overplotting and discloses sparse observations. It does not mathematically remove event-triggered sampling bias.

## 4. Data cleaning, preprocessing, and aggregation

The competition asks teams to publish the preprocessing code and document how they clean the source, split midnight and multi-day intervals, handle GPS anomalies, and choose map aggregations. The steps below match the implementation and distinguish source fields, rejected rows, retained flags, and values calculated for the dashboard. [Kaggle competition overview and submission requirements](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview)

### 4.1 Read the source and establish report availability

1. **Read the ZIP, extracted directory, or individual CSV.** The [preparation module](dashboard/backend/prepare.py) reads CSVs directly from the ZIP in filename order. It accepts UTF-8 with or without a byte order mark. It detects the CSV delimiter from the header and transfers up to 70,000 rows per batch through Arrow into DuckDB.
2. **Verify the required headers.** The eight columns are `EventDescription`, `EventStartDate`, `EventStartTime`, `EventEndDate`, `EventEndTime`, `TotalDuration`, `StartLongLat`, and `EndLongLat`. A file missing any of these columns stops the build. The optional `EventValue` and extra `EventType` are ignored. The source values are staged as strings so the pipeline can parse them consistently. [Kaggle data schema](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/data)
3. **Build the report calendar from filenames.** The parser takes the day, month, and year from dated filenames or uses the year in the parent folder when the filename provides only day and month. It records the date even if the file contains no usable events. It counts each supplied date once for coverage. When no filenames provide dates, it falls back to the start dates of retained events. The calendar does not fill missing reports with zero events.

### 4.2 Normalize, filter, and flag each row

| Step | Rule | Result in the prepared archive |
| --- | --- | --- |
| Filter the event category | Trim and case-normalize `EventDescription`. Keep rows matching GSM below 30%, allowing whitespace around the threshold. | Count other categories in the audit and exclude them from GSM views. |
| Parse the interval | Combine each date and time using `DD/MM/YYYY HH:MM:SS`. Preserve the source clock because no timezone is specified. | Exclude GSM rows with an invalid or missing start or end, or an end before the start. Retain zero-length intervals and valid intervals crossing midnight or several days. |
| Check reported duration | Convert `TotalDuration` into reported seconds when its parts can be parsed. Compute elapsed seconds from the timestamps. Flag an absolute difference greater than both 60 seconds and 10% of elapsed time. | Keep both values when available. The timestamps determine the plotted durations. An unparseable supplied duration does not discard a valid interval. |
| Validate each endpoint separately | Parse the first number as longitude and the second as latitude. Require longitude in −180° to 180° and latitude in −90° to 90°. Treat the pair `0,0` as a placeholder. | Set invalid endpoints to null. Keep the interval for time analysis and record review. Map it whenever its start is valid, including when the end is invalid. |
| Measure the endpoint gap | For two valid endpoints, compute a Haversine distance using Earth radius 6,371 km. Store the straight-line distance rounded to three decimals. | The gap measures separation between the recorded points. The dashboard has no data for the route between them. |
| Flag GPS problems and classify movement | Apply rules in order. Either invalid endpoint gives **Invalid endpoint**. A gap of at least 500 m gives a **GPS speed flag** if elapsed time is zero or implied speed exceeds 140 km/h. An unflagged gap of at least 300 m gives **Moving signal drop**. Smaller gaps give **Nearby endpoints**. | Retain flagged intervals and make the flags available as filters. The thresholds are review heuristics. Nearby endpoints alone cannot establish that a vehicle stayed still. |
| Assign record IDs | Sort by timestamps, endpoints, and reported duration before assigning generated row numbers. The source provides no stable device or event ID. | Keep identical rows during the original build so separate devices with matching observations are not silently collapsed. |

### 4.3 Aggregate events over time and space

1. **Use half-open time windows.** Include the start of the selected range and exclude its end. For interval \([s,e]\) and selected bucket \([a,b)\), count its visible duration as \(\max(0,\min(e,b)-\max(s,a))\). For example, a 23:55–00:10 interval contributes 300 seconds to the first day and 600 to the next. Multi-day intervals use the same rule in every affected bucket.
2. **Keep frequency and duration distinct.** The timeline counts each start in its own hour, day, or week. The period summary counts every intersecting interval and computes mean duration from the summed in-window seconds divided by that count. A zero-length row contributes a start and zero seconds. Overlapping events can occur at the same time, so the total represents accumulated time across records.
3. **Index valid start locations with H3.** Assign each valid start to a resolution-8 hexagon. Precompute parent cells at resolutions 3 through 7 and store the resolution-8 cell centers. The display starts at H3 resolution 3 below Leaflet zoom 4.5 and increases one resolution at each threshold of 4.5, 6.5, 8.5, 10.5, and 12.5. The viewport selects cells, and each displayed cell counts its full set of matching events. The map returns up to 1,000 cells and discloses truncation. Count controls color intensity, mean duration controls outline width, and a dashed outline marks fewer than five events.
4. **Carry coverage into the results.** The calendar spans report and event dates, including months without a daily file. Timeline hatching identifies buckets with missing or partial report coverage. A blank map can reflect no logged events, no sampled vehicle traffic, or a report gap. The source has no evidence to assign healthy coverage to such areas.
5. **Compare periods on the same basis.** Periods A and B can each have independent start and end dates and times. The longer period determines the common hour, day, or week bucket size, and both charts share a count scale. The summary shows each period's mean duration and report-day count so differences in duration or report coverage stay visible.

### 4.4 Write and verify the prepared database

The pipeline writes cleaned intervals and flags to `events`, H3 lookup data to `cells`, report dates to `available`, ingestion counts to `pipeline`, and quality statistics to `stats`. Temporary raw and parsed tables are released. The completed build replaces the target DuckDB file only after processing succeeds. The [archive audit](#3-archive-audit-and-observations) records the source-row and retention counts, and `/api/meta` exposes report dates and quality totals for verification against the calendar.

From `dashboard/`, reproduce the preparation and run the checks using your project's Python environment.

```powershell
python -m backend.prepare data/raw/haick-2026-spatio-temporal-gsm-visualization.zip --dataset competition --output data/gsm.duckdb
python -m unittest discover -s tests -v
```

The [README](README.md#setup-and-run) covers Kaggle access and dependencies. Model-specific preprocessing, including the daily H3 panel, seven consecutive prior report days, and features computed only from earlier dates, is documented in [Section 7](#7-forecasting-design-validation-and-results).

### 4.5 Adding reports to the prepared archive

Local operators can enable imports through Flask. The uploader uses strict UTF-8 and rejects duplicate column names, malformed CSV rows, invalid file dates, repeated report dates within a batch, and invalid GSM timestamps. It also rejects a report day already in the archive and an event that matches a stored interval, supplied duration, and normalized endpoints. The preview lists the report dates, input rows, retained events, unmapped starts, GPS flags, and excluded categories before any write.

An append updates event rows, the H3 index, report dates, and quality counts in one DuckDB transaction. Existing event IDs remain stable. Forecast artifacts carry the archive revision used for training. Flask withholds an outdated artifact until a model is trained against the updated database. See the [import steps and schema](README.md#append-new-reports-locally).

## 5. From observations to dashboard structure

| Evidence or constraint | Decision | Where a user sees it |
| --- | --- | --- |
| Millions of dense points | Group starts into H3 hexagons, with resolution 3–8 chosen from map zoom. | Map and area index. |
| Frequency and time answer different questions | Fill shows count, outline width shows mean event duration, and the area index ranks by count or mean duration. | Map legend, tooltip, ranking menu. |
| Durations have a long tail | Use a log count scale capped near the visible cells' 95th percentile and a bounded width scale. | Map fill and outline. |
| 21.12% lack mapped starts | Display mapped percentage apart from all-event totals. | Overview and Data quality. |
| 62 report dates are missing | Hatch missing or partial time buckets and show a report calendar. | Timeline and Data quality. |
| Strong weekday variation | Average starts per *supplied day* by weekday. | Day-of-week patterns. |
| Intervals cross midnight | Clip duration to each affected time bucket and selected window. | Time aggregation, summary, and event details. |
| Start and end may differ or be invalid | Inspect both endpoints with a visual connector and flags. | Events detail dialog. |
| Forecasting needs trustworthy context | Show forecast date, area, range, selected method, baseline scores, and prior records. | Forecasts and model accuracy disclosure. |

The interface uses four views.

- **Overview** links the period controls, map, rankings, mean event duration, report-day count, activity timeline, and weekday profile. A selected H3 cell scopes the timeline and event list to the same area. Comparison rows link to each period's records and restore the original window and area on return.
- **Events** pages through records and filters for moving drops, nearby endpoints, GPS flags, or duration mismatches. The detail map opens at a regional scale and fits both endpoints as needed. The connector joins recorded endpoints with a straight line.
- **Forecasts** shows next-day estimates by modeled area, prediction intervals, held-out scores, and anomaly links. Selecting an area marks it on the map. Switching forecast units preserves the selection, and a seven-day history action opens the records leading up to the forecast date.
- **Data Quality** lists the archive months, daily report availability, cleaning counts, and the report importer when enabled.

The map starts at a national extent and uses a subdued basemap with Natural Earth country borders and a separate wilaya boundary layer. Event cells use a sequential blue-to-teal scale. Numeric tooltips and the ranking list show counts and mean durations. Stroke width represents mean duration, and dashed outlines identify fewer than five events. Area names identify wilayas and approximate geographic regions. The header uses the white ATS mark on navy in both themes. The interface supports English and French, light and dark themes, bundled fonts, and reduced motion.

## 6. Time and map query semantics

The Next.js frontend proxies data requests to Flask, which opens DuckDB in read-only mode by default. `/api/meta` lists pipeline and quality counts plus report dates. `/api/summary` returns overlapping intervals, starts, clipped seconds, flags, coverage, and a weekday profile. `/api/timeline` uses hourly buckets for windows up to 72 hours, daily buckets for windows up to 110 days, and weekly buckets thereafter. `/api/map` returns H3 aggregations for the visible region, including comparison counts when requested. `/api/events` pages through individual intervals. `/api/forecast` reads the local forecast artifact.

The viewport determines **which cells to display**. Once a cell is selected, the map query counts all intervals assigned to that complete H3 cell. This keeps the number on a hexagon consistent with the selected-area summary. The map returns at most 1,000 cells and discloses when it truncates the view, prompting closer zoom. Its fill scale is recalculated for the visible cells and is logarithmic, so colors communicate relative intensity at the current extent. A color at one zoom or time window should not be compared as an absolute value against a different view without checking the legend and numeric counts.

The comparison displays two bar charts of event starts with a shared count scale. The longer period sets the time bucket size for both charts. Users can edit both time windows, link the second to the preceding period of equal length, or swap the windows. The summary shows event counts, mean duration, and supplied report days. It displays the count difference when the windows have equal duration and the same nonzero report-day count. The report calendar can open a missing date as an archive-wide hourly view, where intervals carried over from prior days can still contribute duration.

## 7. Forecasting design, validation, and results

The modeling target is daily **recorded starts** and daily **summed event minutes** in each selected resolution-5 H3 area. The model cannot estimate a physical coverage probability because the source has no healthy-signal samples or fleet exposure. A cell with a supplied report but no event is represented as zero recorded starts or minutes for that day. An unsupplied date is missing, not zero. A modeled date requires seven consecutive preceding report dates, so every lag and rolling input is available from earlier observations.

The feature vector has 19 inputs. It includes weekday, sine and cosine of calendar month, area center latitude and longitude, and for each target, lags at 1, 2, 3, and 7 days, trailing means over 3 and 7 preceding days, and trailing standard deviation over 7 preceding days. Every rolling calculation shifts by one day before aggregation. The [pipeline tests](dashboard/tests/test_pipeline.py) check that changing a target on date \(t\) does not change that date's features.

For each target, the [forecasting module](dashboard/backend/forecast.py) trains a pooled `HistGradientBoostingRegressor` with Poisson loss, learning rate 0.07, 150 boosting iterations, 23 maximum leaf nodes, minimum leaf size 30, L2 regularization 2, and fixed random seed 2026. It evaluates the candidate against the previous day, the same day last week, and the trailing seven-day mean. Validation MAE chooses the displayed method. The boosted candidate is refit on training plus validation after selection. The final test period stays outside method selection and fitting.

| Split | Eligible dates | Cell-days | Calendar range |
| --- | ---: | ---: | --- |
| Initial training | 187 | 8,976 | 8 Mar–10 Sep 2023 |
| Method selection | 38 | 1,824 | 11 Sep 2023–2 Jan 2024 |
| Interval calibration | 41 | 1,968 | 3 Jan–12 Feb 2024 |
| Final test | 47 | 2,256 | 13 Feb–30 Mar 2024 |

The ranges include calendar gaps. “Eligible dates” counts only dates with the necessary preceding report history. Test predictions are one day ahead and may use earlier test dates once those dates would already have been observed. This is a historical replay, not a recursively generated multi-day forecast.

| Method | Event-start MAE per cell-day | Event-minute MAE per cell-day |
| --- | ---: | ---: |
| Gradient boosting, selected on validation | 92.26 | 256.13 |
| Previous day | 192.74 | 512.54 |
| Same day last week | **78.11** | **228.38** |
| Trailing seven-day mean | 193.93 | 506.20 |

Validation selected boosting for both targets, at 137.46 event starts MAE and 364.02 event minutes MAE. On the untouched test split, the weekly baseline beat boosting for both. The dashboard keeps the validation-selected boosting result and shows the stronger held-out reference rather than using test outcomes to revise the selection. The boosted model's held-out WAPE is 18.01% for starts and 18.53% for minutes. WAPE is total absolute error divided by total observed value over the evaluated cell-days. Neither metric measures the correctness of a network dead-zone diagnosis.

The prediction band uses the 90% finite-sample quantile of calibration absolute errors scaled by \(\sqrt{\max(1,\hat y)}\). For a new prediction \(\hat y\), the band radius is that calibrated quantile times the same square-root scale, and the lower end is clipped at zero. Observed test coverage was 97.16% for starts and 96.76% for minutes, which was conservative relative to the nominal 90% level. Nearby cells and neighboring days are dependent, so this empirical split result should not be read as a universal future coverage guarantee. The saved artifact forecasts 31 March 2024 for 48 areas using reports through 30 March.

## 8. Anomaly review

The anomaly scan considers the last 14 supplied report dates for each modeled cell and both targets. For each date it looks back 42 calendar days of available reports, requiring at least 14 historical observations. If at least four observations match the same weekday, it uses those for the reference. Otherwise it uses the available history. It calculates a median and a median absolute deviation. A candidate must exceed the reference by at least 3.5 robust scale units and also by at least 5 starts or 30 event minutes. The official run produced 19 alert rows under these rules.

An alert is a review prompt. There are no labeled incident causes or measured false-positive rates. Selecting one opens its date and area in the event explorer, so a user can check the contributing intervals and GPS flags. The algorithm is deliberately separate from the next-day forecast, because an unusual observed increase and a model prediction answer different questions.

## 9. Verification and practical limits

Six pipeline regression checks cover archive formats and filename dates, invalid timestamps, midnight allocation, zero-length starts, H3 and GPS filtering, whole-cell counts at viewport edges, prior-only forecast features, and import validation and append behavior. Browser checks have covered the official and synthetic datasets on desktop and phone, including date presets, custom ranges, comparison, map selection, timeline drill-down, event filtering, report-calendar navigation, forecast unit switching, area selection, and anomaly links. A synthetic upload verified the preview and append steps. The original official archive check reconciled starts and event seconds with the full timeline and all 334 supplied dates. In that local benchmark, the interval query returned all 57 weekly buckets in about nine seconds.

The data cannot distinguish an unvisited location from a visited location with healthy signal. A report day gives no fleet traversal count per H3 cell, and the two coordinates do not establish the actual route. The duration and movement flags depend on selected thresholds and source timestamps. Forecast results apply to the 48 modeled cells and the archive's reporting process. The model uses no weather, traffic, maintenance, or tower data. The archive lacks receipt timestamps, so the historical replay assumes records would have been available according to their recorded dates. The weekly baseline outperformed the selected boosted model on the final test.

## 10. Jury walkthrough and evaluation

1. Open **Overview**. Explain the 30% threshold, show the map at national scale, then compare event count, mean duration, and report-day coverage for two periods.
2. Select an area and narrow the timeline to a day or hour. Open an event and review both recorded endpoints, interval duration, and quality flags.
3. Show the dates without reports in **Data Quality**, including October and November 2023. Explain how unmapped events still appear in the time summaries.
4. Select a modeled area in **Forecasts**. Show the prediction interval, compare the held-out scores with the weekly baseline, and open an anomaly's underlying records.
5. Close with the reproduction guide and explain which input data and model artifacts stay private. Use synthetic data for a public rehearsal.

| Jury criterion | What to inspect |
| --- | --- |
| Visual encoding (35) | Compare count, mean duration, and sparse outlines with numerical values in the rankings and tooltips. Zoom to change the H3 aggregation. |
| Historical exploration (30) | Inspect weekly, daily, and hourly buckets, compare periods on a shared scale, and open weekday patterns. |
| Event bias (20) | Check the blank-map caveat, missing-report hatching, mapped share, report calendar, and GPS flags. |
| Operator interaction (15) | Select a cell, open its records, and review endpoints, duration, and quality flags. |
| Predictive bonus (up to 10) | Inspect next-day estimates, prediction intervals, holdout scores, baselines, and the anomaly-to-event interaction. |

## 11. Reproduction and submission boundary

The [README](README.md) covers installation, the official and synthetic archives, forecasts, local report imports, and the two-server startup. Application source is under [dashboard/](dashboard/). The [demo generator](dashboard/scripts/make_demo.py) creates fictional reports, and the [asset utility](dashboard/scripts/fetch_assets.py) rebuilds the bundled basemap and supported vendor files.

The public source package excludes original reports, prepared databases, fitted models, per-cell forecast outputs, and screenshots of private data. The Kaggle Writeup, collaborator settings, cover image, eligible GitHub commit, and live demonstration are separate submission steps. The jury assigns the competition score.

## Source and calculation notes

- The challenge interpretation and submission checklist were checked against the official [overview](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview), [data description](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/data), [evaluation](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/overview/evaluation), and [rules](https://www.kaggle.com/competitions/haick-2026-spatio-temporal-gsm-visualization/rules) through the authenticated Kaggle CLI on 19 December 2026.
- To inspect the competition pages, including **Submission Requirements**, run `kaggle competitions pages list -c haick-2026-spatio-temporal-gsm-visualization --content --format json` from an authenticated CLI.
- Audit counts, quantiles, weekday and monthly summaries, and H3 concentration came from the prepared competition archive in DuckDB.
- Split dates, error scores, empirical coverage, and alert counts came from the local forecast artifact for the competition archive.
- Spatial indexing uses [H3](https://h3geo.org/docs/api/indexing/). The basemap uses [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) and [wilaya boundaries](https://github.com/namrouche993/algeria-wilayas-geojson/tree/main/v58). The ATS logo is sourced from [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Logo_ATS.jpg). Vendor licenses are in [dashboard/public/static/vendor/](dashboard/public/static/vendor/).
