export default function DashboardMarkup() {
  return (
    <>
      <svg width="0" height="0" aria-hidden="true" className="brand-filter">
        <defs>
          <filter id="ats-logo-transparency" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            {/* Use the contrast between the logo ink and the white paper as opacity. */}
            <feColorMatrix type="matrix" values="
              1 0 0 0 0
              0 1 0 0 0
              0 0 1 0 0
              -2.4 -0.45 -0.15 0 2.85
            " />
            <feComposite in2="SourceAlpha" operator="in" result="ink" />
            <feFlood floodColor="#fff" result="white" />
            <feComposite in="white" in2="ink" operator="in" />
          </filter>
        </defs>
      </svg>
      <header className={"topbar"}>
        <div className={"topbar-inner"}>
          <a className="brand" href="#overview" aria-label="ATS GSM Observatory overview">
            <span className="brand-logo"><img src="/ats-logo.jpg" alt="Algérie Télécom Satellite" width="960" height="165" /></span>
            <span className="brand-copy"><strong id="site-name">ATS GSM Observatory</strong><small>HAICK 2026</small></span>
          </a>
          <nav aria-label={"Workspace"}>
            <a href={"#overview"} data-view={"overview"} aria-current={"page"}>
              <i data-lucide={"map"} />
              <span>
                {"Overview"}
              </span>
            </a>
            <a href={"#events"} data-view={"events"}>
              <i data-lucide={"list-filter"} />
              <span>
                {"Events"}
              </span>
            </a>
            <a href={"#forecast"} data-view={"forecast"}>
              <i data-lucide={"chart-no-axes-combined"} />
              <span>
                {"Forecasts"}
              </span>
            </a>
            <a href={"#quality"} data-view={"quality"}>
              <i data-lucide={"scan-eye"} />
              <span>
                {"Data quality"}
              </span>
            </a>
          </nav>
          <div className="header-actions">
            <button id="language-toggle" className="header-toggle" type="button" aria-label="Switch to French">FR</button>
            <button id="theme-toggle" className="header-toggle" type="button" aria-label="Switch color theme"><i data-lucide="sun-moon" /><span>Light mode</span></button>
          </div>
        </div>
      </header>
      <main className={"workspace"}>
        <header className={"page-header"}>
          <div>
            <h1 id={"page-title"}>
              {"GSM signal drops"}
            </h1>
            <p id={"page-description"}>
              {"Events recorded below 30% signal across the fleet."}
            </p>
          </div>
          <div className={"header-status"}>
            <i data-lucide={"database"} />
            <span>
              <b>
                {"Source archive"}
              </b>
              <span id={"dataset-name"} role={"status"}>
                {"Loading archive…"}
              </span>
            </span>
          </div>
        </header>
        <div id={"global-error"} className={"notice danger"} role={"alert"} hidden={true} />
        <section id={"filters"} className={"filter-panel"} aria-label={"Date and comparison controls"}>
          <button id={"return-window"} type={"button"} className={"secondary"} hidden={true} />
          <div className={"period-control"}>
            <span className={"field-label"}>
              {"Viewing period"}
            </span>
            <strong id={"period-label"}>
              {"Loading dates…"}
            </strong>
          </div>
          <div className={"quick-filters"} role={"group"} aria-label={"Historical periods"}>
            <button data-range={"1"} aria-pressed={"false"}>
              {"Last hour"}
            </button>
            <button data-range={"7"} aria-pressed={"false"}>
              {"7 days"}
            </button>
            <button data-range={"30"} className={"active"} aria-pressed={"true"}>
              {"\n            30 days\n          "}
            </button>
            <button data-range={"all"} aria-pressed={"false"}>
              {"All time"}
            </button>
          </div>
          <div className={"filter-actions"}>
            <button id={"custom-toggle"} className={"secondary"} type={"button"} aria-controls={"date-form"} aria-expanded={"false"}>
              <i data-lucide={"calendar-range"} />
              {" Custom\n          "}
            </button>
          </div>
          <form id={"date-form"} className={"filter-form"} hidden={true}>
            <label>
              <span>
                {"FROM"}
              </span>
              <input name={"from"} id={"from"} type={"datetime-local"} required={true} />
            </label>
            <label>
              <span>
                {"TO "}
                <span className={"exclusive"}>
                  {"(exclusive)"}
                </span>
              </span>
              <input name={"to"} id={"to"} type={"datetime-local"} required={true} />
            </label>
            <button className={"primary"} type={"submit"}>
              <i data-lucide={"sliders-horizontal"} />
              {" Apply\n          "}
            </button>
          </form>
        </section>
        <section id={"view-overview"} className={"view"} aria-label={"Map and historical overview"}>
          <div className={"map-grid overview-grid"}>
            <article className={"panel map-panel"}>
              <div className={"panel-heading"}>
                <div>
                  <h2>
                    {"Signal drop map"}
                  </h2>
                </div>
                <span id={"resolution"} className={"soft-label"}>
                  {"Event start locations"}
                </span>
              </div>
              <div className={"map-shell"}>
                <div id={"map"} className={"map"} aria-label={"Interactive H3 map of GSM events"} />
                <span className={"north-arrow"} aria-label={"North is up"}>
                  {"N"}
                </span>
                <div className={"map-controls"}>
                  <button id={"fit-map"} title={"Reset map extent"} aria-label={"Reset map extent"}>
                    <i data-lucide={"locate-fixed"} />
                  </button>
                </div>
                <div id={"map-notice"} className={"map-notice"} role={"status"} data-loading={"true"}>
                  {"\n                Loading map…\n              "}
                </div>
              </div>
              <div className={"map-key"}>
                <span>
                  <i className={"legend-shades"} />
                  {" Event count\n                "}
                  <b id={"count-scale"}>
                    {"Log scale"}
                  </b>
                </span>
                <span>
                  <i className={"legend-stroke"} />
                  {" Mean event time\n                "}
                  <b>
                    {"thicker = longer"}
                  </b>
                </span>
                <span>
                  <i className={"legend-dotted"} />
                  {" Fewer than 5 events"}
                </span>
                <span id={"map-compare-key"} hidden={true}>
                  <i className={"legend-compare"} />
                  {" Comparison only"}
                </span>
              </div>
              <div className={"map-footer"}>
                <i data-lucide={"info"} />
                <span>
                  {"Blank areas have no recorded drops. Signal and fleet activity\n                there are unknown."}
                </span>
              </div>
            </article>
            <article className={"panel hotspot-panel"}>
              <div className={"panel-heading"}>
                <h2>Ranked areas</h2>
                <p id="area-instruction" className="area-status" hidden />
                <select id={"hotspot-sort"} aria-label={"Rank hotspots by"}>
                  <option value={"count"}>
                    {"Most events first"}
                  </option>
                  <option value={"mean"}>
                    {"Longest average"}
                  </option>
                </select>
              </div>
              <div id={"hotspots"} className={"hotspot-list"} aria-live={"polite"}>
                <p className={"empty"}>
                  {"Loading hotspots…"}
                </p>
              </div>
              <div id={"selected-cell"} className={"selection"} hidden={true} />
            </article>
          </div>
          <div className={"metrics-strip"} aria-label={"Selected period summary"} aria-busy={"true"} id={"overview-metrics"}>
            <div className={"metric"}>
              <div className={"metric-label"}>
                <i data-lucide={"activity"} />
                {"Recorded events\n            "}
              </div>
              <strong id={"kpi-count"}>
                {"—"}
              </strong>
              <span id={"kpi-count-note"} hidden={true} />
            </div>
            <div className={"metric"}>
              <div className={"metric-label"}>
                <i data-lucide={"clock-3"} />
                {"Mean event duration\n            "}
              </div>
              <strong id={"kpi-time"}>
                {"—"}
              </strong>
            </div>
            <div className={"metric"}>
              <div className={"metric-label"}>
                <i data-lucide={"map-pin"} />
                {"Mappable events\n            "}
              </div>
              <strong id={"kpi-mapped"}>
                {"—"}
              </strong>
              <span id={"kpi-mapped-note"} className={"sr-only"} />
            </div>
            <div className={"metric"}>
              <div className={"metric-label"}>
                <i data-lucide={"calendar-days"} />
                {"Reported days\n            "}
              </div>
              <strong id={"kpi-days"}>
                {"—"}
              </strong>
            </div>
          </div>
          <article className={"panel timeline-panel"} data-scroll-reveal={true}>
            <div className={"panel-heading"}>
              <div>
                <h2>
                  {"Activity over time"}
                </h2>
                <p id={"timeline-caption"}>
                  {"Event starts by time bucket"}
                </p>
              </div>
              <button id="compare-toggle" className="secondary compare-btn" type="button" aria-controls="compare-form" aria-expanded="false">
                <i data-lucide="columns-2" /><span id="compare-label">Compare periods</span>
              </button>
            </div>
            <form id="compare-form" className="compare-form" hidden>
              <div className="compare-windows">
                <fieldset className="compare-window">
                  <legend>Period A · Selected period</legend>
                  <label><span>Start date and time</span><input id="compare-primary-from" type="datetime-local" required /></label>
                  <label><span>End date and time (exclusive)</span><input id="compare-primary-to" type="datetime-local" required /></label>
                </fieldset>
                <fieldset className="compare-window">
                  <legend>Period B · Comparison period</legend>
                  <label><span>Start date and time</span><input id="compare-from" type="datetime-local" required /></label>
                  <label><span>End date and time (exclusive)</span><input id="compare-to" type="datetime-local" required /></label>
                </fieldset>
              </div>
              <div className="compare-actions">
                <label className="compare-mode">
                  <span>Period B mode</span>
                  <select id="comparison-mode">
                    <option value="previous">Previous period</option>
                    <option value="custom">Custom dates</option>
                  </select>
                </label>
                <button id="compare-swap" type="button" className="secondary"><i data-lucide="arrow-left-right" />Swap periods</button>
                <button className="primary" type="submit">Apply comparison</button>
              </div>
              <p id="comparison-error" className="control-note" role="alert" hidden />
            </form>
            <div className="chart-legend timeline-legend">
              <span>
                <i />
                {" Missing or partial report days"}
              </span>
            </div>
            <div className="timeline-plots" id="timeline-plots">
              <div className="timeline-plot">
                <div className="plot-heading" id="selected-plot-label">Selected period</div>
                <div className="chart-wrap">
                  <canvas id="timeline" role="img" aria-label="Historical activity chart. Date inputs provide keyboard access to time filtering." />
                  <div id="chart-tip" className="chart-tip" hidden />
                </div>
              </div>
              <div id="compare-plot" className="timeline-plot comparison-plot" hidden>
                <div className="plot-heading" id="comparison-plot-label">Comparison period</div>
                <div className="chart-wrap">
                  <canvas id="compare-timeline" role="img" aria-label="Comparison period activity chart" />
                  <div id="compare-chart-tip" className="chart-tip" hidden />
                </div>
              </div>
            </div>
            <section id="period-comparison" className="period-results" aria-label="Period comparison" aria-live="polite" hidden />
          </article>
          <details className={"panel disclosure rhythm-panel"} data-scroll-reveal={true}>
            <summary>
              {"\n            Day-of-week patterns"}
              <i data-lucide={"chevron-down"} />
            </summary>
            <p className={"disclosure-note"}>
              {"Average event starts per reported day."}
            </p>
            <div id={"weekly-profile"} className={"weekly-profile"} />
          </details>
        </section>
        <section id={"view-events"} className={"view"} aria-label={"Event explorer"} hidden={true}>
          <article className={"panel event-panel"}>
            <div className={"panel-heading"}>
              <div>
                <h2>
                  {"Recorded intervals"}
                </h2>
                <p id={"event-caption"}>
                  {"\n                Inspect endpoints, event duration and data-quality flags.\n              "}
                </p>
              </div>
              <button id={"clear-event-cell"} className={"secondary"} hidden={true}>
                <i data-lucide={"x"} />
                {" Clear area\n            "}
              </button>
            </div>
            <div className={"event-tools"}>
              <label>
                {"Type\n              "}
                <select id={"event-kind"}>
                  <option value={"all"}>
                    {"All recorded events"}
                  </option>
                  <option value={"moving"}>
                    {"Moving signal drops"}
                  </option>
                  <option value={"nearby"}>
                    {"Nearby endpoints"}
                  </option>
                  <option value={"gps"}>
                    {"GPS flags"}
                  </option>
                  <option value={"duration"}>
                    {"Duration mismatches"}
                  </option>
                </select>
              </label>
              <label>
                {"Sort\n              "}
                <select id={"event-sort"}>
                  <option value={"longest"}>
                    {"Longest in window"}
                  </option>
                  <option value={"newest"}>
                    {"Most recent start"}
                  </option>
                </select>
              </label>
            </div>
            <div className={"table-scroll"}>
              <table>
                <thead>
                  <tr>
                    <th>
                      {"Event"}
                    </th>
                    <th>
                      {"Start → End"}
                    </th>
                    <th>
                      {"Full duration"}
                    </th>
                    <th>
                      {"In window"}
                    </th>
                    <th>
                      {"Endpoint gap"}
                    </th>
                    <th>
                      {"Interpretation"}
                    </th>
                    <th>
                      <span className={"sr-only"}>
                        {"Details"}
                      </span>
                    </th>
                  </tr>
                </thead>
                <tbody id={"events-body"} />
              </table>
            </div>
            <div className={"pagination"}>
              <span id={"event-page"}>
                {"Page 1"}
              </span>
              <button id={"prev-events"} className={"secondary"}>
                {"Previous"}
              </button>
              <button id={"next-events"} className={"secondary"}>
                {"Next"}
              </button>
            </div>
          </article>
        </section>
        <section id={"view-forecast"} className={"view"} aria-label={"Forecasts and anomaly detection"} hidden={true}>
          <div id={"forecast-status"} className={"notice"}>
            <i data-lucide={"brain-circuit"} />
            <span>
              {"Loading model results…"}
            </span>
          </div>
          <div id={"forecast-content"} hidden={true}>

            <div className={"map-grid forecast-grid"}>
              <article className={"panel map-panel"}>
                <div className={"panel-heading"}>
                  <div>
                    <h2>
                      {"Next-day hotspot forecast"}
                    </h2>
                    <p id={"forecast-caption"} />
                  </div>
                  <select id={"forecast-metric"} aria-label={"Forecast metric"}>
                    <option value={"events"}>
                      {"Event starts"}
                    </option>
                    <option value={"minutes"}>
                      {"Event minutes"}
                    </option>
                  </select>
                </div>
                <div id={"forecast-map"} className={"map forecast-map"} aria-label={"Map of forecasted events by area"} />
              </article>
              <article className={"panel hotspot-panel"}>
                <div className={"panel-heading"}>
                  <div>
                    <h2>
                      {"Forecast by area"}
                    </h2>
                  </div>
                  <i data-lucide={"chart-no-axes-combined"} className={"panel-icon"} />
                </div>
                <label className={"forecast-area-picker"}>
                  {"Choose a modeled area\n                "}
                  <select id={"forecast-area"} />
                </label>
                <div id={"prediction-detail"} className={"selection"} aria-live={"polite"} hidden={true} />
                <div id={"forecast-list"} className={"hotspot-list"} />
              </article>
            </div>
            <details className={"panel disclosure timeline-panel"} id={"model-disclosure"}>
              <summary>
                {"\n              How accurate was the forecast?"}
                <i data-lucide={"chevron-down"} />
              </summary>
              <p id={"backtest-caption"} className={"disclosure-note"} />
              <div id={"model-scorecards"} className={"scorecard-grid"} />
              <div className={"chart-legend"}>
                <span>
                  <i />
                  {" Observed starts"}
                </span>
                <span>
                  <i />
                  {" Predicted starts"}
                </span>
              </div>
              <div className={"chart-wrap"}>
                <canvas id={"backtest"} role={"img"} aria-label={"Observed and predicted event starts in the held-out period"} />
                <div id={"backtest-tip"} className={"chart-tip"} hidden={true} />
              </div>
            </details>
            <details className={"panel disclosure anomalies"}>
              <summary>
                {"\n              Unusual increases in the archive"}
                <i data-lucide={"chevron-down"} />
              </summary>
              <p className={"disclosure-note"}>
                {"\n              Select an area to inspect the events behind the increase.\n            "}
              </p>
              <div className={"table-scroll"}>
                <table>
                  <thead>
                    <tr>
                      <th>
                        {"Report date"}
                      </th>
                      <th>
                        {"Area"}
                      </th>
                      <th>
                        {"Metric"}
                      </th>
                      <th>
                        {"Observed"}
                      </th>
                      <th>
                        {"Reference"}
                      </th>
                      <th>
                        {"Deviation"}
                      </th>
                    </tr>
                  </thead>
                  <tbody id={"anomaly-body"} />
                </table>
              </div>
            </details>
          </div>
        </section>
        <section id={"view-quality"} className={"view"} aria-label={"Data quality and report availability"} hidden={true}>
          <div id={"quality-metrics"} className={"metrics-strip"} aria-label={"Archive quality summary"} />
          <section className="panel json-preview" aria-labelledby="json-preview-title">
            <div className="json-preview-heading">
              <div>
                <h2 id="json-preview-title">Open JSON on map</h2>
                <p>Select a GSM event file to plot its start locations. The file stays in your browser.</p>
              </div>
              <div className="json-preview-actions">
                <button id="json-preview-pick" type="button" className="primary">Choose JSON file</button>
                <input id="json-preview-file" type="file" accept=".json,application/json" aria-label="JSON event file" hidden />
                <button id="json-preview-clear" type="button" className="secondary" hidden>Clear preview</button>
              </div>
            </div>
            <p id="json-preview-status" role="status" />
            <div id="json-preview-results" hidden>
              <dl id="json-preview-metrics" />
              <div id="json-preview-map" className="map" aria-label="Uploaded event start locations" />
            </div>
          </section>
          <details id="archive-import" className="panel disclosure archive-import">
            <summary>Import reports<i data-lucide="chevron-down" /></summary>
            <p id="archive-import-disabled" className="disclosure-note">Imports are disabled for this session.</p>
            <form id="archive-import-form" hidden>
              <p>Choose a dated CSV, a ZIP of dated reports, or a JSON array of events with the same field names as the CSV. Verify the file before adding new report days.</p>
              <div className="archive-import-controls">
                <label htmlFor="archive-file">Report file</label>
                <input id="archive-file" type="file" accept=".csv,.zip,.json" required />
                <button id="archive-verify" type="submit" className="secondary">Verify file</button>
              </div>
              <p id="archive-import-status" role="status" />
              <div id="archive-import-preview" hidden>
                <dl id="archive-import-metrics" />
                <button id="archive-append" type="button" className="primary">Append reports</button>
              </div>
            </form>
          </details>
          <article className={"panel calendar-panel"}>
            <div className={"panel-heading"}>
              <div>
                <h2>Report coverage</h2>
                <p id="coverage-summary">Every month in the archive, including months without a report.</p>
              </div>
            </div>
            <div className="coverage-layout">
              <div id="quality-months" className="quality-months" aria-label="All archive months" />
              <div className="coverage-detail">
                <div className="month-toolbar">
                  <h3 id="selected-month-title">Month detail</h3>
                  <div className="month-navigation">
                    <button id="prev-month" type="button" className="secondary" aria-label="Previous month">‹</button>
                    <select id="quality-month" aria-label="Choose month" />
                    <button id="next-month" type="button" className="secondary" aria-label="Next month">›</button>
                  </div>
                </div>
                <div id="calendar-grid" className="calendar-grid" />
                <div className="coverage-key">
                  <span><i className="reported-day" />Report supplied</span>
                  <span><i className="missing-day" />No report</span>
                  <span><i className="outside" />Outside archive dates</span>
                </div>
              </div>
            </div>
          </article>
          <details className={"panel disclosure definitions"}>
            <summary>
              {"\n            Cleaning rules and counts"}
              <i data-lucide={"chevron-down"} />
            </summary>
            <div id={"quality-diagnostics"} className={"metrics-strip"} aria-label={"Additional archive checks"} />
            <div className={"definition-grid"}>
              <div>
                <h3>
                  {"Missing or invalid coordinates"}
                </h3>
                <p>
                  {"\n                Coordinates must be finite, within geographic bounds and away\n                from the 0,0 placeholder. Events with a missing start stay in\n                the timeline and stay off the map.\n              "}
                </p>
              </div>
              <div>
                <h3>
                  {"Possible GPS drift"}
                </h3>
                <p>
                  {"\n                A gap of at least 500 m that implies more than 140 km/h, or zero\n                elapsed time, is flagged. Review these endpoints before drawing\n                a mobility conclusion.\n              "}
                </p>
              </div>
              <div>
                <h3>
                  {"Durations"}
                </h3>
                <p>
                  {"\n                Elapsed time uses the start and end timestamps. A difference\n                from the supplied duration greater than 60 seconds and 10% is\n                flagged.\n              "}
                </p>
              </div>
              <div>
                <h3>
                  {"Sampling uncertainty"}
                </h3>
                <p>
                  {"\n                Only signal below 30% is recorded. An unobserved cell and a cell\n                without weak-signal events can look identical. The map outlines\n                sparse cells with fewer than five events.\n              "}
                </p>
              </div>
            </div>
          </details>
        </section>
        <footer className={"page-footer"}>
          <span>
            {"ATS GSM Observatory · HAICK 2026"}
          </span>
          <span>
            {"Source clock · dates as recorded"}
          </span>
        </footer>
      </main>
      <dialog id={"detail-dialog"} aria-labelledby={"detail-title"}>
        <div className={"dialog-head"}>
          <div>
            <span className={"eyebrow"}>
              {"EVENT INSPECTION"}
            </span>
            <h2 id={"detail-title"}>
              {"Recorded interval"}
            </h2>
          </div>
          <button className={"close-dialog icon-button"} aria-label={"Close event details"}>
            <i data-lucide={"x"} />
          </button>
        </div>
        <div id={"detail-info"} />
        <div id={"detail-map"} className={"map detail-map"} aria-label={"Start and end locations of selected event"} />
        <p className={"dialog-foot"}>
          {"\n        The connection joins the recorded endpoints. Actual travel between them\n        is unknown.\n      "}
        </p>
      </dialog>

    </>
  );
}
