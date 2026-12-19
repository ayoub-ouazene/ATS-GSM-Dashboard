export type DemoScene = "comparison" | "events" | "quality" | "forecast";
export type Visual = "cover" | "archive" | "pipeline" | "cleaning" | "midnight" |
  "mapping" | "model" | "results" | "closing" | DemoScene;

type Slide = {
  chapter: string;
  label: string;
  title: string;
  text: string;
  visual: Visual;
  notes: string;
};

export const slides: Slide[] = [
  {
    chapter: "01 / SOURCE",
    label: "Introduction",
    title: "ATS GSM Observatory",
    text: "An investigation dashboard for recorded GSM signal drops across Algeria.",
    visual: "cover",
    notes: "Introduce the use case. An operator has millions of low-signal intervals and needs to find where they were recorded, what changed, and which events deserve a closer look. The official figures in this presentation come from the competition archive. The public dashboard uses fictional example reports.",
  },
  {
    chapter: "01 / SOURCE",
    label: "What the archive measures",
    title: "The log begins below 30%.",
    text: "Each row records a low-signal interval with a start, an end, a reported duration, and two endpoint coordinates.",
    visual: "archive",
    notes: "The source provides no routine healthy-signal readings, device identifier, or traffic denominator. A blank map could mean no trip, no report, or no recorded drop. The official archive supplied 334 of 396 report dates. The other 62 include all of October and November 2023 and 15 December 2023. March 2024 counts 30 supplied reports; the last interval ends on 31 March.",
  },
  {
    chapter: "01 / SOURCE",
    label: "Pipeline",
    title: "From daily files to queryable events.",
    text: "The processing pipeline keeps source availability, cleaned intervals, and spatial indexes in separate tables.",
    visual: "pipeline",
    notes: "The build reads ZIPs, extracted folders, or CSVs. Each file is decoded as UTF-8, the delimiter is detected from the header, and eight required columns are verified. Optional EventValue and EventType are excluded from the visual metrics. Arrow transfers up to 70,000 rows at a time to DuckDB. The report calendar comes from filenames; when no dated file is available, the preparation falls back to retained event start dates. The completed database replaces the output only after a successful build.",
  },
  {
    chapter: "01 / SOURCE",
    label: "Cleaning decisions",
    title: "Exclude invalid intervals. Keep uncertainty visible.",
    text: "Invalid timestamps prevent interval analysis. Coordinate and duration flags stay attached to usable records for review.",
    visual: "cleaning",
    notes: "Normalize the GSM description and keep below-30% rows. Combine source dates and times without inferring a timezone. Exclude an unparseable endpoint time or an end before the start. Retain zero-length and multi-day intervals. Validate each longitude and latitude separately, including the 0,0 placeholder. Compare supplied and computed duration using both 60 seconds and 10%. The endpoint rules use straight-line distance: a gap of at least 500 metres triggers a speed flag at zero duration or above 140 km/h; an unflagged gap of at least 300 metres is classified as moving. Identical original rows remain because no stable device or event ID is available.",
  },
  {
    chapter: "01 / SOURCE",
    label: "Midnight accounting",
    title: "One event. Two time buckets.",
    text: "Starts are counted in the bucket where they occur. Elapsed seconds are split across every bucket the interval overlaps.",
    visual: "midnight",
    notes: "Move the slider through the example. The event starts at 23:55 and ends at 00:10, so five minutes belong to the first day and ten to the next. A zero-duration interval adds one start and zero seconds. The same clipping rule applies across hours and multi-day intervals. A missing report day can still contain duration carried over from an earlier report.",
  },
  {
    chapter: "01 / SOURCE",
    label: "Mappable events",
    title: "Location availability sets the map’s scope.",
    text: "An interval enters the map when its start coordinates can be assigned to an H3 cell. An unusable end coordinate can still be flagged on that record.",
    visual: "mapping",
    notes: "The official archive retained 16,113,726 intervals. Of these, 12,710,487, or 78.88%, have a usable start. The other 3,403,239, or 21.12%, remain available for archive-wide time analysis and event review. This share measures coordinate availability. The map does not have enough information to measure coverage or infer fleet exposure.",
  },
  {
    chapter: "02 / DASHBOARD",
    label: "Explore and compare",
    title: "Go from a national view to two precise periods.",
    text: "The live sequence selects an H3 area, opens comparison, and changes the reference window in the actual dashboard.",
    visual: "comparison",
    notes: "Color shows recorded count on a log scale; outline width shows mean visible duration. The map chooses H3 resolution 3–8 from zoom and marks fewer than five observations with dashes. An area selection scopes the charts and event records. Each comparison period has its own start and end. The longer window determines the common bucket size, and the charts share a count scale. The report-day counts make differences in reporting visible.",
  },
  {
    chapter: "02 / DASHBOARD",
    label: "Event inspection",
    title: "Open the record behind the pattern.",
    text: "The live sequence filters GPS flags and opens an interval to inspect its endpoints and elapsed time.",
    visual: "events",
    notes: "The event list keeps the full duration and the visible duration inside the chosen window. GPS flags are heuristics for triage. The straight link between the two recorded endpoints cannot establish a route or the underlying cause of the signal drop. The detail map opens at a regional scale so the operator can orient themselves.",
  },
  {
    chapter: "02 / DASHBOARD",
    label: "Report availability",
    title: "Expose reporting gaps before comparing totals.",
    text: "The live sequence opens the coverage calendar and selects a month with missing reports.",
    visual: "quality",
    notes: "The official calendar covers 13 months and preserves both the October and November 2023 gaps. The live synthetic demonstration mirrors that report calendar while all event records remain fictional. A day without a file stays visible in the calendar; timeline hatching carries that warning into historical analysis. The local importer separately previews schema and overlap checks before appending reports in one transaction.",
  },
  {
    chapter: "03 / MODEL",
    label: "Forecast design",
    title: "Predict the next day’s recorded activity.",
    text: "Two pooled Poisson gradient-boosted models estimate daily event starts and summed event minutes in 48 H3 areas.",
    visual: "model",
    notes: "Select modeled resolution-5 cells using activity before the training cutoff. Build a daily panel that marks unsupplied report dates as missing, while a reported date with no logged starts can contain a zero. Require seven consecutive preceding reports for eligibility. The 19 inputs include calendar, location, lags of 1, 2, 3 and 7 days, lagged rolling means and a seven-day standard deviation. Chronological splits separate fitting, method selection, interval calibration and the final test.",
  },
  {
    chapter: "03 / MODEL",
    label: "Held-out evaluation",
    title: "Last week was the strongest test baseline.",
    text: "Boosting was selected on validation. The same-day-last-week baseline led both targets in the later held-out test.",
    visual: "results",
    notes: "Switch the target to compare the results. The test covers 47 eligible dates and 2,256 cell-days. Mean absolute error is reported per cell-day. The nominal 90% intervals covered 97.16% of held-out starts and 96.76% of held-out minutes. Temporal and spatial dependence limits how broadly those percentages generalize. The official forecast is a historical replay for 31 March 2024.",
  },
  {
    chapter: "03 / MODEL",
    label: "Forecast workflow",
    title: "Use the estimate to decide what to review.",
    text: "The live sequence selects a modeled area, switches the target, and opens the recent records behind the forecast.",
    visual: "forecast",
    notes: "A forecast is tied to a specific date, area, target and range. The separate anomaly scan examines the last 14 supplied dates against earlier reports, with a weekday-matched robust reference when possible. It yielded 19 alerts in the official archive. Both workflows help prioritize review; the data do not identify incident causes.",
  },
  {
    chapter: "03 / MODEL",
    label: "Closing",
    title: "Every result can be traced back to a record.",
    text: "The dashboard connects where events started, when they occurred, how well the archive was reported, and what the forecast can support.",
    visual: "closing",
    notes: "Close with the public demo, reproduction instructions, and the detailed methodology. Invite questions about the event-triggered sampling, interval accounting, location eligibility, or the weekly baseline. The published audit uses the official archive; the interactive demo uses synthetic data.",
  },
];

export const demoScenes: DemoScene[] = ["comparison", "events", "quality", "forecast"];
