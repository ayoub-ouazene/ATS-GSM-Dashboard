"use strict";

import { observeTranslations, setLocale, tr, translateDom } from "./i18n";

const $ = (id) => document.getElementById(id);
let nf = new Intl.NumberFormat("en", { maximumFractionDigits: 1 });
let compact = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
});
let dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "UTC",
});
let shortDate = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});
const dayLength = 86_400_000;
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
const state = {
  view: "overview",
  page: 0,
  activeRange: "30",
  selected: null,
  mapRows: [],
  comparisonRows: [],
  buses: {},
  locale: localStorage.getItem("ats-locale") === "fr" ? "fr" : "en",
  theme: localStorage.getItem("ats-theme") === "light" ? "light" : "dark",
};
function updateFormatters() {
  const locale = state.locale === "fr" ? "fr-FR" : "en-GB";
  nf = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
  compact = new Intl.NumberFormat(locale, { notation: "compact", maximumFractionDigits: 1 });
  dateFormat = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  shortDate = new Intl.DateTimeFormat(locale, { day: "numeric", month: "short", timeZone: "UTC" });
}
const sections = {
  overview: [
    "GSM signal drops",
    "Events recorded below 30% signal across the fleet.",
  ],
  events: [
    "Event explorer",
    "Check when it started, how long it lasted, and where it ended.",
  ],
  forecast: [
    "Forecasts & anomalies",
    "See next-day estimates and review unusual spikes in the archive.",
  ],
  quality: [
    "Data quality",
    "See which days have reports and which records have GPS flags.",
  ],
};
const modelNames = {
  model: "Gradient boosting",
  previous_day: "Previous day",
  previous_week: "Same day last week",
  trailing_week_mean: "Trailing 7-day mean",
};
const palette = [
  "#145b86",
  "#117699",
  "#0c95aa",
  "#20b3bd",
  "#58d0d0",
  "#a4e7e4",
];

function iso(ms) {
  return new Date(ms).toISOString().slice(0, 16);
}
function time(value) {
  return Date.parse(value + (value.endsWith("Z") ? "" : "Z"));
}
function day(value) {
  return dateFormat.format(new Date(`${value.slice(0, 10)}T00:00:00Z`));
}
function dayText(value) {
  return shortDate.format(new Date(value));
}
function number(value) {
  return nf.format(value);
}
function duration(seconds) {
  if (seconds < 60) return `${number(seconds)} s`;
  if (seconds < 3600) return `${number(seconds / 60)} min`;
  if (seconds < 86400 * 2) return `${number(seconds / 3600)} h`;
  return `${number(seconds / 86400)} ${state.locale === "fr" ? "j" : "d"}`;
}
function esc(value) {
  return String(value ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
}
function icons() {
  window.lucide?.createIcons();
}
function showError(message) {
  $("global-error").textContent = message || "";
  $("global-error").hidden = !message;
}

async function api(path, params = {}, signal) {
  const response = await fetch(`/api/${path}?${new URLSearchParams(params)}`, {
    signal,
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(data.error || "Unable to read the local archive.");
  return data;
}

async function requestLatest(key, work) {
  state.buses[key]?.abort();
  const controller = new AbortController();
  state.buses[key] = controller;
  try {
    await work(controller.signal);
  } catch (error) {
    if (controller.signal.aborted) return;
    if (key === "map") {
      $("map-notice").dataset.loading = "false";
      $("map-notice").textContent = "Map unavailable";
    }
    if (key === "summary")
      $("overview-metrics").setAttribute("aria-busy", "false");
    if (key === "events") $("events-body").innerHTML = '<tr><td colspan="7" class="empty">The event list could not be loaded. Select the filter again to retry.</td></tr>';
    if (key === "summary" && state.compare) $("period-comparison").textContent = "Comparison unavailable. Apply the dates again to retry.";
    showError(error.message);
  }
}

function pageParams(withCell = false) {
  const params = { start: state.start, end: state.end };
  if (state.compare) {
    params.compare_start = state.compare.start;
    params.compare_end = state.compare.end;
  }
  if (withCell && state.selected) params.cell = state.selected.cell;
  return params;
}

function setRange(start, end, active = "", refresh = true) {
  if (time(start) >= time(end))
    return showError("The end of the period must come after the start.");
  state.start = start;
  state.end = end;
  state.activeRange = active;
  state.page = 0;
  $("from").value = start;
  $("to").value = end;
  updatePeriodLabel();
  document.querySelectorAll("[data-range]").forEach((button) => {
    const pressed = button.dataset.range === active;
    button.classList.toggle("active", pressed);
    button.setAttribute("aria-pressed", String(pressed));
  });
  if (state.autoCompare && state.compare) {
    state.compare = previousPeriod();
  }
  if (state.compare) updateComparisonInputs();
  if (refresh) refreshActive();
}

function updatePeriodLabel() {
  const { start, end } = state;
  const startTime = start.slice(11, 16);
  const endTime = end.slice(11, 16);
  const wholeDays = startTime === "00:00" && endTime === "00:00";
  const endDate = wholeDays ? iso(time(end) - dayLength) : end;
  $("period-label").textContent = wholeDays
    ? start.slice(0, 10) === endDate.slice(0, 10)
      ? day(start)
      : `${dayText(time(start))} – ${day(endDate)}`
    : start.slice(0, 10) === end.slice(0, 10)
      ? `${day(start)} · ${startTime}–${endTime}`
      : `${dayText(time(start))}, ${startTime} – ${dayText(time(end))}, ${endTime}`;
  $("period-label").title =
    `${day(start)} ${startTime} to ${day(end)} ${endTime} (exclusive)`;
}

function archiveEnd() {
  return time(state.meta.days.at(-1) + "T00:00:00") + dayLength;
}
function preset(value) {
  const end =
    value === "1"
      ? Math.ceil(time(state.meta.last_event) / 3_600_000) * 3_600_000
      : archiveEnd();
  if (value === "all") {
    const lastEvent =
      Math.ceil((time(state.meta.last_event) + 1000) / 60_000) * 60_000;
    const firstEvent =
      Math.floor(time(state.meta.first_event) / 60_000) * 60_000;
    return [
      iso(Math.min(time(state.meta.days[0] + "T00:00"), firstEvent)),
      iso(Math.max(end, lastEvent)),
    ];
  }
  return [
    iso(end - (value === "1" ? 3_600_000 : +value * dayLength)),
    iso(end),
  ];
}
function previousPeriod(start = state.start, end = state.end) {
  return { start: iso(2 * time(start) - time(end)), end: start };
}
function writeComparisonPeriod(period) {
  $("compare-from").value = period.start;
  $("compare-to").value = period.end;
}
function readComparisonPeriods() {
  return {
    primary: { start: $("compare-primary-from").value, end: $("compare-primary-to").value },
    comparison: { start: $("compare-from").value, end: $("compare-to").value },
  };
}
function updateComparisonInputs() {
  $("compare-primary-from").value = state.start;
  $("compare-primary-to").value = state.end;
  writeComparisonPeriod(state.compare);
  $("comparison-mode").value = state.autoCompare ? "previous" : "custom";
  $("comparison-error").hidden = true;
}

function syncComparison() {
  const on = Boolean(state.compare);
  $("compare-label").textContent = on ? "Close comparison" : "Compare periods";
  $("compare-toggle").setAttribute("aria-expanded", String(on));
  $("compare-form").hidden = !on || state.view !== "overview";
  $("comparison-error").hidden = true;
  if (on) updateComparisonInputs();
}

function wireComparison() {
  const form = $("compare-form");
  const mode = $("comparison-mode");
  const error = $("comparison-error");
  const durationMs = ({ start, end }) => start && end ? time(end) - time(start) : NaN;
  const startValid = (period) => durationMs(period) > 0;
  const showComparisonError = (message) => {
    error.textContent = message;
    error.hidden = false;
  };
  const syncPreviousDraft = () => {
    const { primary } = readComparisonPeriods();
    if (mode.value === "previous" && startValid(primary)) {
      writeComparisonPeriod(previousPeriod(primary.start, primary.end));
    }
  };

  form.addEventListener("input", (event) => {
    error.hidden = true;
    if (event.target.matches("#compare-from, #compare-to")) mode.value = "custom";
    else if (event.target.matches("#compare-primary-from, #compare-primary-to")) syncPreviousDraft();
  });
  mode.onchange = () => {
    error.hidden = true;
    syncPreviousDraft();
  };
  $("compare-swap").onclick = () => {
    const { primary, comparison } = readComparisonPeriods();
    if (!startValid(primary) || !startValid(comparison)) {
      return showComparisonError("Enter valid start and end dates in both periods before swapping.");
    }
    mode.value = "custom";
    $("compare-primary-from").value = comparison.start;
    $("compare-primary-to").value = comparison.end;
    writeComparisonPeriod(primary);
    error.hidden = true;
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const { primary, comparison } = readComparisonPeriods();
    if (!startValid(primary)) return showComparisonError("Period A must end after it starts.");
    if (!startValid(comparison)) return showComparisonError("Period B must end after it starts.");
    if (Math.max(durationMs(primary), durationMs(comparison)) > 1100 * dayLength)
      return showComparisonError("Choose periods of 1,100 days or fewer.");

    const samePrimary = primary.start === state.start && primary.end === state.end;
    state.autoCompare = mode.value === "previous";
    state.compare = comparison;
    setRange(primary.start, primary.end, samePrimary ? state.activeRange : "");
  };
}

function windowSnapshot() {
  return {
    start: state.start,
    end: state.end,
    active: state.activeRange,
    selected: state.selected,
    compare: state.compare,
    autoCompare: state.autoCompare,
    eventKind: $("event-kind").value,
  };
}

function restoreWindow(snapshot) {
  state.selected = snapshot.selected;
  state.compare = snapshot.compare;
  state.autoCompare = snapshot.autoCompare;
  $("event-kind").value = snapshot.eventKind;
  setRange(snapshot.start, snapshot.end, snapshot.active, false);
  syncComparison();
}

function openArchiveWindow(view, start, end, cell) {
  const origin =
    state.view === "overview" && state.compare
      ? "comparison"
      : sections[state.view][0];
  history.replaceState(
    { ...history.state, archiveWindow: windowSnapshot() },
    "",
  );
  state.selected = cell;
  state.compare = null;
  state.autoCompare = false;
  $("event-kind").value = "all";
  setRange(start, end, "", false);
  history.pushState(
    { archiveWindow: windowSnapshot(), returnLabel: origin },
    "",
    "#" + view,
  );
  navigate(view);
}
function windowText(start, end) {
  const separator = state.locale === "fr" ? " au " : " to ";
  if (start.endsWith("T00:00") && end.endsWith("T00:00")) {
    const last = iso(time(end) - dayLength);
    return last === start ? day(start) : day(start) + separator + day(last);
  }
  return (
    day(start) +
    " " +
    start.slice(11, 16) +
    separator +
    day(end) +
    " " +
    end.slice(11, 16) +
    ` ${tr("(exclusive)")}`
  );
}

function refreshActive() {
  if (!state.meta) return;
  showError("");
  if (state.view === "overview") {
    loadSummary();
    if (!state.needsFit) loadMap();
  }
  if (state.view === "events") loadEvents();
}

function navigate(view) {
  state.view = Object.hasOwn(sections, view) ? view : "overview";
  for (const name in sections) $("view-" + name).hidden = name !== state.view;
  document.querySelectorAll("[data-view]").forEach((link) => {
    if (link.dataset.view === state.view)
      link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  });
  const [title, description] = sections[state.view];
  if (window.scrollY) window.scrollTo(0, 0);
  $("page-title").textContent = title;
  $("page-description").textContent = description;
  $("filters").hidden = !["overview", "events"].includes(state.view);
  syncComparison();
  $("return-window").hidden = !history.state?.returnLabel;
  $("return-window").textContent = history.state?.returnLabel
    ? "Back to " + history.state.returnLabel
    : "";
  $("compare-toggle").hidden = state.view === "events";
  $("compare-form").hidden = state.view === "events" || !state.compare;
  if (state.view === "quality" && state.meta) renderQuality();
  if (state.view === "forecast" && state.meta) loadForecast();
  if (state.view === "overview" && state.map)
    requestAnimationFrame(() => {
      state.map.invalidateSize();
      if (state.needsFit) {
        resetExtent(state.map);
        state.needsFit = false;
        loadMap();
      }
      drawTimeline();
    });
  refreshActive();
}

const earth = fetch("/static/basemap.json")
  .then((response) => response.json())
  .catch(() => null);
const wilayaData = fetch("/wilayas.json")
  .then((response) => response.json())
  .catch(() => null);

function mapObject(id, options = {}) {
  const map = L.map(id, {
    minZoom: 3,
    maxZoom: 14,
    preferCanvas: true,
    zoomSnap: 0.5,
    fadeAnimation: !reducedMotion.matches,
    zoomAnimation: !reducedMotion.matches,
    attributionControl: true,
    ...options,
  }).setView([31, 2.5], 5);
  map.attributionControl.setPrefix(false);
  map.attributionControl.addAttribution("Natural Earth");
  const texturePane = map.createPane("land");
  texturePane.style.zIndex = 230;
  const boundaryPane = map.createPane("wilaya-boundaries");
  boundaryPane.style.zIndex = 235;
  boundaryPane.style.pointerEvents = "none";
  wilayaData.then((data) => {
    if (!data) return;
    L.geoJSON(data, {
      pane: "wilaya-boundaries",
      interactive: false,
      attribution: '<a href="https://github.com/namrouche993/algeria-wilayas-geojson" target="_blank" rel="noopener">Wilaya boundaries</a>',
      style: { color: "#6e8994", weight: 0.7, opacity: 0.57, fill: false },
    }).addTo(map);
  });
  const labels = L.layerGroup().addTo(map);
  earth.then((data) => {
    if (!data) return;
    L.geoJSON(data.countries, {
      pane: "land",
      interactive: false,
      style: (feature) => {
        const algeria = feature.properties.name === "Algeria";
        return {
          color: algeria ? "#819da9" : "#506a7b",
          weight: algeria ? 1.1 : 0.75,
          fillColor: algeria ? "#304c59" : "#233847",
          fillOpacity: 1,
        };
      },
    }).addTo(map);
    if (id !== "detail-map") {
      const graticule = L.layerGroup().addTo(map);
      const lineStyle = {
        pane: "land",
        interactive: false,
        color: "#83a0ad",
        opacity: 0.18,
        weight: 0.6,
        dashArray: "2 4",
      };
      for (let latitude = 15; latitude <= 50; latitude += 5)
        L.polyline(
          [
            [latitude, -35],
            [latitude, 36],
          ],
          lineStyle,
        ).addTo(graticule);
      for (let longitude = -35; longitude <= 35; longitude += 5)
        L.polyline(
          [
            [13, longitude],
            [52, longitude],
          ],
          lineStyle,
        ).addTo(graticule);
      const syncGraticule = () => {
        if (map.getZoom() < 8 && !map.hasLayer(graticule)) graticule.addTo(map);
        if (map.getZoom() >= 8) graticule.remove();
      };
      map.on("zoomend", syncGraticule);
      syncGraticule();
    }
    const countryPositions = [
      [29.8, 2.5, "Algeria"],
      [31.1, -6.7, "Morocco"],
      [34.1, 9.8, "Tunisia"],
      [30.4, 16.6, "Libya"],
      [23.1, 9.0, "Niger"],
      [22.8, -7.5, "Mali"],
      [37.9, -4.1, "Spain"],
    ];
    function paintLabels() {
      labels.clearLayers();
      const zoom = map.getZoom(),
        bounds = map.getBounds().pad(0.1);
      const cities = data.places
        .filter(
          (place) =>
            zoom >= 8 || place.population >= (zoom >= 6 ? 110_000 : 310_000),
        )
        .sort((a, b) => b.population - a.population);
      const countries =
        zoom <= 7
          ? countryPositions.map(([lat, lon, name]) => ({
              lat,
              lon,
              name,
              country: true,
            }))
          : [];
      const occupied = [];
      const limit = zoom >= 8 ? 60 : 30;
      for (const { lat, lon, name, country } of [...countries, ...cities]) {
        if (occupied.length >= limit) break;
        if (!bounds.contains([lat, lon])) continue;
        const point = map.latLngToContainerPoint([lat, lon]);
        const anchor = country ? [21, 0] : [1, 2];
        const left = point.x - anchor[0] - 3;
        const top = point.y - anchor[1] - 2;
        const right = left + name.length * (country ? 8 : 6) + 12;
        const bottom = top + 15;
        if (
          occupied.some(
            (box) =>
              left < box.right &&
              right > box.left &&
              top < box.bottom &&
              bottom > box.top,
          )
        )
          continue;
        occupied.push({ left, top, right, bottom });
        const icon = L.divIcon({
          className: country ? `country-label${name === "Algeria" ? " map-home-country" : ""}` : "place-label",
          html: country ? esc(tr(name)) : `<i></i>${esc(name)}`,
          iconSize: [0, 0],
          iconAnchor: anchor,
        });
        L.marker([lat, lon], {
          icon,
          interactive: false,
          keyboard: false,
          zIndexOffset: -400,
        }).addTo(labels);
      }
    }
    map.on("moveend", paintLabels);
    paintLabels();
  });
  L.control
    .scale({ position: "bottomright", imperial: false, maxWidth: 95 })
    .addTo(map);
  return map;
}

function resetExtent(map) {
  // Keep a national overview even when the selected period has only one point.
  map.fitBounds([[18, -9.5], [38.5, 12.5]], {
    maxZoom: 5,
    padding: [20, 18],
    animate: false,
  });
}
function zoomResolution(zoom) {
  return zoom < 4.5
    ? 3
    : zoom < 6.5
      ? 4
      : zoom < 8.5
        ? 5
        : zoom < 10.5
          ? 6
          : zoom < 12.5
            ? 7
            : 8;
}
function fillColor(value) {
  const scaled = Math.log(Math.max(1, value)) / Math.log(state.mapScale || 10);
  return palette[
    Math.min(palette.length - 1, Math.floor(scaled * (palette.length - 1)))
  ];
}
function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > lat) !== (b[1] > lat) &&
        lon < ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
function pointInWilaya(lon, lat, polygons) {
  return polygons.some((rings) => pointInRing(lon, lat, rings[0]) &&
    !rings.slice(1).some((hole) => pointInRing(lon, lat, hole)));
}
function ringDistance(lat, lon, ring) {
  const scale = Math.cos(lat * Math.PI / 180);
  let nearest = Infinity;
  for (let index = 1; index < ring.length; index++) {
    const [a, b] = [ring[index - 1], ring[index]];
    const x = (a[0] - lon) * scale, y = a[1] - lat;
    const dx = (b[0] - a[0]) * scale, dy = b[1] - a[1];
    const length = dx * dx + dy * dy;
    const fraction = length ? Math.max(0, Math.min(1, -(x * dx + y * dy) / length)) : 0;
    nearest = Math.min(nearest, Math.hypot(x + fraction * dx, y + fraction * dy));
  }
  return nearest;
}
function regionName(lat, lon) {
  if (lat >= 32) return lon < 0.5 ? "Northwest" : lon > 4.5 ? "Northeast" : "North Central";
  return lon < 0 ? "Southwest" : lon > 5 ? "Southeast" : "South Central";
}
function areaName(cell) {
  const key = cell.cell || `${cell.lat.toFixed(4)},${cell.lon.toFixed(4)}`;
  if (!state.areaNames) state.areaNames = new Map();
  if (state.areaNames.has(key)) return state.areaNames.get(key);
  let found = state.wilayas?.find((entry) =>
    cell.lon >= entry.bbox[0] && cell.lon <= entry.bbox[2] &&
    cell.lat >= entry.bbox[1] && cell.lat <= entry.bbox[3] &&
    pointInWilaya(cell.lon, cell.lat, entry.polygons));
  let prefix = "";
  if (!found && cell.boundary?.length) {
    // A coastal hexagon can contain land while its center is offshore.
    const scale = Math.cos(cell.lat * Math.PI / 180);
    let nearest = Math.max(...cell.boundary.map(([lat, lon]) =>
      Math.hypot(lat - cell.lat, (lon - cell.lon) * scale)));
    for (const entry of state.wilayas || []) {
      const [west, south, east, north] = entry.bbox;
      const dx = Math.max(west - cell.lon, cell.lon - east, 0) * scale;
      const dy = Math.max(south - cell.lat, cell.lat - north, 0);
      if (Math.hypot(dx, dy) > nearest) continue;
      for (const [ring] of entry.polygons) {
        const distance = ringDistance(cell.lat, cell.lon, ring);
        if (distance >= nearest) continue;
        nearest = distance;
        found = entry;
      }
    }
    if (found) prefix = tr("Near") + " ";
  }
  const label = found
    ? `${prefix}${found.name} · ${tr(regionName(cell.lat, cell.lon))}`
    : tr("Outside mapped wilayas");
  state.areaNames.set(key, label);
  return label;
}

function loadMap() {
  if (!state.map || !state.start) return;
  const box = state.map.getBounds().pad(0.25);
  const resolution = zoomResolution(state.map.getZoom());
  const bounds = [
    Math.max(-90, box.getSouth()),
    Math.max(-180, box.getWest()),
    Math.min(90, box.getNorth()),
    Math.min(180, box.getEast()),
  ];
  if (bounds[0] >= bounds[2] || bounds[1] >= bounds[3]) return;
  const center = state.map.getCenter();
  $("resolution").textContent = `${areaName({ lat: center.lat, lon: center.lng })} · H3 ${resolution}`;
  $("resolution").title =
    `Map center, events grouped by start location at H3 resolution ${resolution}`;
  $("map-notice").dataset.loading = "true";
  $("map-notice").textContent = "Updating map…";
  requestLatest("map", async (signal) => {
    const data = await api(
      "map",
      { ...pageParams(), resolution, bounds: bounds.join(",") },
      signal,
    );
    if (signal.aborted) return;
    $("map-notice").dataset.loading = "false";
    state.mapRows = data.cells;
    state.comparisonRows = data.comparison;
    state.mapLimited = data.limited || data.comparison_limited;
    const scale = data.cells[Math.floor(data.cells.length * 0.05)]?.count || 0;
    state.mapScale = Math.max(5, scale);
    $("count-scale").textContent = data.cells.length
      ? `1 → ${compact.format(state.mapScale)}+`
      : "Log scale";
    $("map-notice").textContent = state.mapLimited
      ? "Showing the 1,000 busiest cells. Zoom in for more detail."
      : data.cells.length
        ? ""
        : data.comparison.length
          ? "Only the comparison period has mapped events here."
          : "No mapped events in the selected view.";
    drawMap();
    renderHotspots();
  });
}

function drawMap() {
  state.mapLayer.clearLayers();
  state.mapShapes = new Map();
  $("map-compare-key").hidden = !state.compare;
  const current = new Set(state.mapRows.map((cell) => cell.cell));
  const comparison = new Map(
    state.comparisonRows.map((cell) => [cell.cell, cell]),
  );
  for (const cell of state.comparisonRows)
    if (!current.has(cell.cell)) {
      const priorShape = L.polygon(cell.boundary, {
        weight: state.selected?.cell === cell.cell ? 3 : 1.4,
        color: "#ffbb7a",
        fillOpacity: 0.08,
        dashArray: "3 3",
        bubblingMouseEvents: false,
      })
        .bindTooltip(
          `${esc(areaName(cell))}<br>${number(cell.count)} events in comparison only`,
        )
        .on("click", () => selectCell(cell))
        .addTo(state.mapLayer);
      state.mapShapes.set(cell.cell, priorShape);
    }
  for (const cell of [...state.mapRows].reverse()) {
    const mean = cell.seconds / cell.count;
    const active = state.selected?.cell === cell.cell;
    const delta = comparison.get(cell.cell);
    const shape = L.polygon(cell.boundary, {
      color: active ? "#fffbe2" : "#b6cda7",
      fillColor: fillColor(cell.count),
      fillOpacity: active ? 0.92 : 0.82,
      opacity: active ? 1 : 0.76,
      weight: 0.7 + 2.5 * Math.min(1, Math.log1p(mean / 60) / Math.log(31)),
      dashArray: cell.count < 5 ? "2 3" : null,
      bubblingMouseEvents: false,
    });
    const eventLabel = tr("Events").toLocaleLowerCase();
    const reference = delta ? number(delta.count) : state.mapLimited ? tr("Unlisted") : "0";
    shape.bindTooltip(
      `<b>${esc(areaName(cell))}</b><br>${number(cell.count)} ${eventLabel} · ${tr("Mean duration")}: ${duration(mean)}${cell.count < 5 ? "<br>" + tr("Sparse observation") : ""}${state.compare ? `<br>${tr("Comparison")}: ${reference} ${eventLabel}` : ""}`,
    );
    shape.on("click", () => selectCell(cell));
    shape.addTo(state.mapLayer);
    state.mapShapes.set(cell.cell, shape);
  }
  if (state.selected && !state.mapShapes.has(state.selected.cell)) {
    L.polygon(state.selected.boundary, {
      color: "#fffbe2",
      fillOpacity: 0,
      weight: 2,
      dashArray: "4 4",
      interactive: false,
    }).addTo(state.mapLayer);
  }
}

function selectCell(cell) {
  state.selected = cell;
  state.page = 0;
  drawMap();
  renderHotspots();
  loadSummary();
}

function clearCell() {
  state.selected = null;
  state.page = 0;
  if (state.mapLayer) {
    drawMap();
    renderHotspots();
  }
  refreshActive();
}

function renderHotspots() {
  const focused = document.activeElement.closest("#hotspots [data-cell]")
    ?.dataset.cell;
  const mode = $("hotspot-sort").value;
  const values = {
    count: (cell) => cell.count,
    mean: (cell) => cell.seconds / cell.count,
  };
  const comparisonOnly = Boolean(
    state.compare && !state.mapRows.length && state.comparisonRows?.length,
  );
  $("area-instruction").hidden = !comparisonOnly;
  $("area-instruction").textContent = "Comparison areas only";
  const ordered = [...(comparisonOnly ? state.comparisonRows : state.mapRows)]
    .sort((a, b) => values[mode](b) - values[mode](a))
    .slice(0, 5);
  $("hotspots").innerHTML = ordered.length
    ? ordered
        .map(
          (
            cell,
            index,
          ) => `<button class="hotspot" style="--measure:${(100 * values[mode](cell)) / (values[mode](ordered[0]) || 1)}%" data-cell="${cell.cell}" aria-pressed="${state.selected?.cell === cell.cell}">
    <span class="index-rank">${String(index + 1).padStart(2, "0")}</span><span><b>${esc(areaName(cell))}</b><small>${duration(cell.seconds / cell.count)} mean${cell.count < 5 ? " · sparse" : ""}</small></span>
    <span class="rank-value"><b>${mode === "count" ? number(cell.count) : duration(values[mode](cell))}</b><small>${mode === "count" ? "events" : "mean time"}</small></span></button>`,
        )
        .join("")
    : '<p class="empty">No mapped events for this period and view.</p>';
  for (const button of $("hotspots").querySelectorAll("[data-cell]")) {
    const cell = ordered.find((entry) => entry.cell === button.dataset.cell);
    const shape = state.mapShapes.get(cell.cell);
    button.onclick = () => selectCell(cell);
    button.onpointerenter = (event) => {
      if (event.pointerType === "mouse")
        shape.openTooltip([cell.lat, cell.lon]);
    };
    button.onpointerleave = () => shape.closeTooltip();
    button.onfocus = () => shape.openTooltip([cell.lat, cell.lon]);
    button.onblur = () => shape.closeTooltip();
  }
  if (focused) $("hotspots").querySelector(`[data-cell="${focused}"]`)?.focus();
  $("selected-cell").hidden = !state.selected;
  if (state.selected) {
    $("selected-cell").innerHTML =
      `<b>${esc(areaName(state.selected))}</b><div class="selection-actions"><button class="primary" id="inspect">Inspect events</button><button class="secondary" id="zoom-area">Zoom in</button><button class="secondary" id="clear-area">Clear</button></div>`;
    if (state.compare) {
      const prior = document.createElement("button");
      prior.className = "secondary";
      prior.textContent = "Comparison events";
      prior.onclick = () =>
        openArchiveWindow(
          "events",
          state.compare.start,
          state.compare.end,
          state.selected,
        );
      $("inspect").after(prior);
      $("inspect").textContent = "Selected-period events";
    }
    $("inspect").onclick = () => {
      $("event-kind").value = "all";
      location.hash = "events";
    };
    $("zoom-area").onclick = () =>
      state.map.fitBounds(L.latLngBounds(state.selected.boundary), {
        padding: [35, 35],
        maxZoom: 12,
        animate: !reducedMotion.matches,
      });
    $("clear-area").onclick = clearCell;
  }
}

function unitsDay(start, end) {
  return (
    Math.floor((time(end) - 1) / dayLength) -
    Math.floor(time(start) / dayLength) +
    1
  );
}
function loadSummary() {
  if (!state.meta) return;
  const params = pageParams(true);
  $("overview-metrics").setAttribute("aria-busy", "true");
  state.timeline = null;
  state.timePlot = null;
  state.brushStart = undefined;
  state.brush = null;
  $("chart-tip").hidden = true;
  $("timeline-caption").textContent = "Loading historical activity…";
  $("period-comparison").hidden = !state.compare;
  $("compare-plot").hidden = !state.compare;
  if (state.compare)
    $("period-comparison").textContent = "Comparing periods...";
  requestLatest("summary", async (signal) => {
    const [data, timeline] = await Promise.all([
      api("summary", params, signal),
      api("timeline", params, signal),
    ]);
    if (signal.aborted) return;
    $("kpi-count").textContent = number(data.count);
    $("kpi-time").textContent = data.count ? duration(data.seconds / data.count) : "—";
    $("kpi-mapped").textContent = data.count
      ? `${number((100 * (data.count - data.unmapped)) / data.count)}%`
      : "—";
    $("kpi-mapped-note").textContent =
      `${number(data.unmapped)} events without a mapped start`;
    $("kpi-days").textContent =
      `${data.covered_days} / ${unitsDay(state.start, state.end)}`;
    $("kpi-count-note").textContent = state.selected
      ? `Within ${areaName(state.selected)}`
      : "";
    $("kpi-count-note").hidden = !state.selected;
    $("overview-metrics").setAttribute("aria-busy", "false");
    const label = { hour: "Hourly", day: "Daily", week: "Weekly" }[
      timeline.bucket
    ];
    $("timeline-caption").textContent =
      `${state.selected ? `${areaName(state.selected)} · ` : ""}${tr(label)} · ${tr(state.compare ? "Shared count scale" : "Event starts")}`;
    state.timeline = timeline;
    drawTimeline();
    const max = Math.max(
      1,
      ...data.weekly_profile.map((item) => item.mean_starts || 0),
    );
    $("weekly-profile").innerHTML = data.weekly_profile
      .map((item) => {
        const name = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"][
          item.weekday - 1
        ];
        return `<div class="weekday ${item.report_days ? "" : "missing"}" title="${name}: ${number(item.starts)} event starts in ${item.report_days} reports"><b>${name} · ${item.mean_starts === null ? "—" : compact.format(item.mean_starts)}</b><div><i style="width:${(100 * (item.mean_starts || 0)) / max}%"></i></div><small>${item.report_days} reports</small></div>`;
      })
      .join("");
    $("period-comparison").hidden = !data.comparison;
    if (data.comparison) {
      const other = data.comparison;
      const row = (name, start, end, stats, scope) =>
        `<tr><th scope="row">${name}<small>${esc(windowText(start, end))}</small></th><td data-label="Events">${number(stats.count)}</td><td data-label="Mean duration">${stats.count ? duration(stats.seconds / stats.count) : "—"}</td><td data-label="Report days">${stats.covered_days}/${unitsDay(start, end)}</td><td><button class="secondary" data-period="${scope}">View events</button></td></tr>`;
      const change = data.count - other.count;
      const sameLength = time(params.end) - time(params.start) ===
        time(params.compare_end) - time(params.compare_start);
      const comparable = sameLength && data.covered_days > 0 &&
        data.covered_days === other.covered_days;
      const difference = comparable
        ? `${tr("Difference in event count")} · ${change > 0 ? "+" : ""}${number(change)}`
        : tr("Period lengths or report coverage differ.");
      $("period-comparison").innerHTML =
        `<h3>Comparison summary</h3><p>${esc(state.selected ? areaName(state.selected) : "All areas")} &middot; ${difference}</p>
        <div class="table-scroll"><table><thead><tr><th>Period</th><th>Events</th><th>Mean duration</th><th>Report days</th><th>Records</th></tr></thead><tbody>
        ${row("Selected", params.start, params.end, data, "selected")}${row("Comparison", params.compare_start, params.compare_end, other, "prior")}</tbody></table></div>
        ${!other.covered_days ? "<p>No reports for the comparison period.</p>" : ""}`;
      for (const button of $("period-comparison").querySelectorAll(
        "[data-period]",
      )) {
        button.onclick = () => {
          const prior = button.dataset.period === "prior";
          openArchiveWindow(
            "events",
            prior ? params.compare_start : params.start,
            prior ? params.compare_end : params.end,
            state.selected,
          );
        };
      }
    }
  });
}

function chart(canvas, points, comparison, options) {
  const rect = canvas.getBoundingClientRect();
  if (!rect.width || !rect.height || !points.length) return null;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  const width = rect.width,
    height = rect.height,
    ctx = canvas.getContext("2d");
  ctx.scale(dpr, dpr);
  const theme = getComputedStyle(canvas);
  const color = (name) => theme.getPropertyValue(name).trim();
  ctx.font = `10px ${color("--numeric")}`;
  const axisColor = color("--muted");
  const gapColor = color("--chart-gap");
  const gridColor = color("--line");
  const insetColor = color("--inset");
  const barColor = color(options.barColor || "--chart-bar");
  const left = 46,
    top = 10,
    bottom = height - 22,
    length = width - left - 10;
  const values = [
    ...points.map((x) => x.value),
    ...comparison.map((x) => x.value),
  ];
  const upper = Math.max(1, options.maxValue ?? Math.max(...values)) * 1.08;
  const at = (index, size) => left + ((index + 0.5) * length) / size;
  const position = (value) => bottom - (value / upper) * (bottom - top);
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  for (let tick = 0; tick <= 4; tick++) {
    const value = (upper * tick) / 4,
      y = position(value);
    ctx.strokeStyle = gridColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(left, y);
    ctx.lineTo(width - 9, y);
    ctx.stroke();
    ctx.fillStyle = axisColor;
    ctx.fillText(options.axis(value), left - 6, y);
  }
  points.forEach((point, index) => {
    const x0 = left + (index * length) / points.length,
      slot = length / points.length;
    if (point.gap) {
      ctx.fillStyle = insetColor;
      ctx.fillRect(x0, top, slot, bottom - top);
      ctx.save();
      ctx.beginPath();
      ctx.rect(x0, top, slot, bottom - top);
      ctx.clip();
      ctx.strokeStyle = gapColor;
      ctx.lineWidth = 0.65;
      for (let pos = x0; pos <= x0 + slot + (bottom - top); pos += 7) {
        ctx.beginPath();
        ctx.moveTo(pos, top);
        ctx.lineTo(pos - bottom + top, bottom);
        ctx.stroke();
      }
      ctx.restore();
    }
    const y = position(point.value),
      x = at(index, points.length),
      bar = Math.max(1, slot * (points.length < 12 ? 0.55 : 0.72));
    ctx.fillStyle = point.gap ? gapColor : barColor;
    ctx.fillRect(x - bar / 2, y, bar, Math.max(0, bottom - y));
  });
  if (comparison.length) {
    ctx.lineWidth = 1.7;
    ctx.strokeStyle = color("--comparison");
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath();
    let connected = false;
    for (const [index, point] of comparison.entries()) {
      if (point.gap && !point.value) {
        connected = false;
        continue;
      }
      const x = at(index, comparison.length),
        y = position(point.value);
      if (connected) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
      connected = true;
    }
    ctx.stroke();
    if (comparison.length <= 45)
      for (const [index, point] of comparison.entries())
        if (!point.gap || point.value) {
          ctx.beginPath();
          ctx.arc(
            at(index, comparison.length),
            position(point.value),
            2,
            0,
            Math.PI * 2,
          );
          ctx.fill();
        }
  }
  ctx.textAlign = "center";
  ctx.fillStyle = axisColor;
  const labels = Math.min(points.length, Math.max(2, Math.floor(length / 78)));
  for (let index = 0; index < labels; index++) {
    const target =
      labels === 1
        ? 0
        : Math.round((index * (points.length - 1)) / (labels - 1));
    const x = Math.max(
      left + 15,
      Math.min(width - 28, at(target, points.length)),
    );
    ctx.fillText(options.label(points[target]), x, height - 8);
  }
  if (options.selection) {
    const [a, b] = options.selection,
      slot = length / points.length;
    const x = left + a * slot;
    ctx.fillStyle = "#13765f28";
    ctx.fillRect(x, top, (b - a + 1) * slot, bottom - top);
    ctx.strokeStyle = color("--accent");
    ctx.strokeRect(x, top, (b - a + 1) * slot, bottom - top);
  }
  return { left, length, size: points.length };
}

function chartIndex(event, plot) {
  return Math.max(
    0,
    Math.min(
      plot.size - 1,
      Math.floor(
        ((event.clientX -
          event.target.getBoundingClientRect().left -
          plot.left) *
          plot.size) /
          plot.length,
      ),
    ),
  );
}
function tooltip(tip, event, text) {
  const rect = tip.parentElement.getBoundingClientRect();
  tip.textContent = text;
  tip.style.left = `${Math.max(6, Math.min(rect.width - 184, event.clientX - rect.left + 8))}px`;
  tip.style.top = "5px";
  tip.hidden = false;
}

function drawTimeline() {
  if (!state.timeline) return;
  const { points, bucket, comparison } = state.timeline;
  const mapPoint = (p) => ({
    ...p,
    value: p.count,
    gap: p.covered_days < p.expected_days,
  });
  const sharedMax = Math.max(1, ...points.map((p) => p.count), ...comparison.map((p) => p.count));
  const options = {
    axis: (value) => compact.format(Math.round(value)),
    label: (point) => bucket === "hour" ? point.stamp.slice(11, 16) : dayText(time(point.stamp)),
    maxValue: sharedMax,
  };
  $("selected-plot-label").textContent = `${tr("Selected")} · ${windowText(state.start, state.end)}`;
  $("compare-plot").hidden = !state.compare;
  $("timeline-plots").classList.toggle("is-comparing", Boolean(state.compare));
  state.timePlot = chart(
    $("timeline"),
    points.map(mapPoint),
    [],
    { ...options, selection: state.brush },
  );
  if (state.compare && comparison.length) {
    $("comparison-plot-label").textContent = `${tr("Comparison")} · ${windowText(state.compare.start, state.compare.end)}`;
    state.comparePlot = chart($("compare-timeline"), comparison.map(mapPoint), [], {
      ...options, barColor: "--comparison",
    });
  }
  state.timeTooltip = (index, event) => {
    const target = points[index];
    const label = bucket === "hour"
      ? `${day(target.stamp)} · ${target.stamp.slice(11, 16)}` : day(target.stamp);
    tooltip(
      $("chart-tip"),
      event,
      `${label}\n${number(target.count)} ${tr("Event starts").toLocaleLowerCase()}\n${target.covered_days}/${target.expected_days} ${tr("Reported days").toLocaleLowerCase()}`,
    );
  };
  state.compareTooltip = (index, event) => {
    const target = comparison[index];
    if (!target) return;
    tooltip($("compare-chart-tip"), event,
      `${day(target.stamp)}${bucket === "hour" ? " · " + target.stamp.slice(11, 16) : ""}\n${number(target.count)} ${tr("Event starts").toLocaleLowerCase()}\n${target.covered_days}/${target.expected_days} ${tr("Reported days").toLocaleLowerCase()}`);
  };
}

function loadEvents() {
  if (!state.start) return;
  $("clear-event-cell").hidden = !state.selected;
  $("event-caption").textContent = state.selected
    ? `${areaName(state.selected)} · Selected H3 cell ${state.selected.cell}`
    : "Inspect endpoints, event duration and data-quality flags.";
  $("next-events").disabled = true;
  $("prev-events").disabled = true;
  $("events-body").innerHTML =
    '<tr><td colspan="7" class="empty">Loading matching events...</td></tr>';
  requestLatest("events", async (signal) => {
    const data = await api(
      "events",
      {
        ...pageParams(true),
        page: state.page,
        kind: $("event-kind").value,
        sort: $("event-sort").value,
      },
      signal,
    );
    if (signal.aborted) return;
    $("event-page").textContent = `Page ${state.page + 1}`;
    $("prev-events").disabled = state.page === 0;
    $("next-events").disabled = !data.more;
    $("events-body").innerHTML = data.events.length
      ? data.events
          .map(
            (event, index) => `<tr>
      <td>#${event.id}</td><td>${day(event.start_ts)} ${event.start_ts.slice(11, 19)}<small>${day(event.end_ts)} ${event.end_ts.slice(11, 19)}</small></td>
      <td>${duration(event.seconds)}</td><td>${duration(event.visible_seconds)}</td><td>${event.km === null ? "—" : `${number(event.km)} km`}</td>
      <td><span class="table-badge ${event.segment.includes("flag") || event.segment.includes("Invalid") ? "flag" : ""}">${esc(event.segment)}</span>${event.duration_flag ? ' <span class="table-badge flag">Duration</span>' : ""}</td>
      <td><button class="icon-button" data-event="${index}" aria-label="Inspect event ${event.id}"><i data-lucide="scan-line"></i></button></td></tr>`,
          )
          .join("")
      : '<tr><td colspan="7" class="empty">No events match these filters.</td></tr>';
    $("events-body")
      .querySelectorAll("[data-event]")
      .forEach(
        (button) =>
          (button.onclick = () => showEvent(data.events[button.dataset.event])),
      );
    icons();
  });
}

function showEvent(event) {
  const details = [
    ["Start", event.start_ts.replace("T", " ")],
    ["End", event.end_ts.replace("T", " ")],
    ["Elapsed time", duration(event.seconds)],
    [
      "Supplied duration",
      event.reported_seconds === null
        ? "Unavailable"
        : duration(event.reported_seconds),
    ],
    [
      "Start location",
      event.lat === null
        ? "Unavailable"
        : areaName({ lat: event.lat, lon: event.lon }),
    ],
    [
      "End location",
      event.end_lat === null
        ? "Unavailable"
        : areaName({ lat: event.end_lat, lon: event.end_lon }),
    ],
    [
      "Endpoint gap",
      event.km === null ? "Unavailable" : `${number(event.km)} km`,
    ],
    ["Interpretation", event.segment],
  ];
  $("detail-title").textContent = `Recorded interval #${event.id}`;
  $("detail-info").innerHTML =
    `<div class="detail-grid">${details.map(([label, value]) => `<div><b>${esc(label)}</b><span>${esc(value)}</span></div>`).join("")}</div>`;
  $("detail-dialog").showModal();
  const start = event.lat === null ? null : [event.lat, event.lon],
    end = event.end_lat === null ? null : [event.end_lat, event.end_lon];
  if (!state.detailMap) {
    state.detailMap = mapObject("detail-map", { scrollWheelZoom: false });
    state.detailLayer = L.layerGroup().addTo(state.detailMap);
  }
  state.detailLayer.clearLayers();
  state.detailMap.invalidateSize();
  if (start && end)
    L.polyline([start, end], {
      color: "#fff2b5",
      dashArray: "5 5",
      weight: 3,
    }).addTo(state.detailLayer);
  for (const [coords, tag, color] of [
    [start, "Start", "#b5d581"],
    [end, "End", "#ffad77"],
  ])
    if (coords) {
      L.circleMarker(coords, {
        color,
        fillColor: color,
        fillOpacity: 0.8,
        radius: tag === "Start" ? 7 : 4,
      })
        .bindTooltip(tag)
        .addTo(state.detailLayer);
    }
  const bounds = [start, end].filter(Boolean);
  if (bounds.length)
    state.detailMap.fitBounds(bounds, {
      // Start at a regional scale, even when the endpoints overlap.
      maxZoom: 8,
      padding: [40, 40],
      animate: false,
    });
  else resetExtent(state.detailMap);
}

function renderQuality() {
  const meta = state.meta;
  const metrics = [
    [
      "file-spreadsheet",
      "Daily reports",
      meta.reports,
      `${number(meta.raw_rows)} input records`,
    ],
    [
      "map-pin-off",
      "Unmapped start",
      meta.unmapped,
      "Included in time analysis",
    ],
    [
      "triangle-alert",
      "GPS flags",
      meta.gps_flags,
      "Invalid endpoints or possible drift",
    ],
    [
      "moon",
      "Cross-midnight",
      meta.cross_midnight,
      "Allocated across time boundaries",
    ],
    [
      "timer-reset",
      "Duration flags",
      meta.duration_flags,
      "Timestamp and reported duration differ",
    ],
    ["clock", "Invalid intervals", meta.invalid_time, "Excluded from analysis"],
    ["activity", "Zero-duration", meta.zero_duration, "Kept as event starts"],
    [
      "filter",
      "Other categories",
      meta.other_category,
      "Excluded by signal threshold",
    ],
  ];
  const metricMarkup = (items) =>
    items
      .map(
        ([icon, label, value, note]) =>
          `<article class="metric"><div class="metric-label"><i data-lucide="${icon}"></i>${label}</div><strong>${number(value)}</strong><span>${note}</span></article>`,
      )
      .join("");
  $("quality-metrics").innerHTML = metricMarkup(metrics.slice(0, 4));
  $("quality-diagnostics").innerHTML = metricMarkup(metrics.slice(4));
  const days = new Set(meta.days);
  // Event timestamps can extend past the first or last supplied report.
  const first = [meta.days[0], meta.first_event?.slice(0, 10)].filter(Boolean).sort()[0];
  const last = [meta.days.at(-1), meta.last_event?.slice(0, 10)].filter(Boolean).sort().at(-1);
  const reportsByMonth = new Map();
  for (const date of days) {
    const key = date.slice(0, 7);
    reportsByMonth.set(key, (reportsByMonth.get(key) || 0) + 1);
  }
  const firstMonth = first.slice(0, 7);
  const lastMonth = last.slice(0, 7);
  const monthFormat = new Intl.DateTimeFormat(state.locale, {
    month: "long", year: "numeric", timeZone: "UTC",
  });
  const months = [];
  for (const cursor = new Date(firstMonth + "-01T00:00:00Z");
       cursor.toISOString().slice(0, 7) <= lastMonth;
       cursor.setUTCMonth(cursor.getUTCMonth() + 1)) {
    const key = cursor.toISOString().slice(0, 7);
    const count = reportsByMonth.get(key) || 0;
    const length = new Date(Date.UTC(cursor.getUTCFullYear(), cursor.getUTCMonth() + 1, 0)).getUTCDate();
    const firstDay = key === firstMonth ? Number(first.slice(8)) : 1;
    const lastDay = key === lastMonth ? Number(last.slice(8)) : length;
    const archiveDays = lastDay - firstDay + 1;
    months.push({ key, count, length, archiveDays, name: monthFormat.format(cursor) });
  }
  state.qualityMonth = months.some((month) => month.key === state.qualityMonth)
    ? state.qualityMonth : months.at(-1).key;
  const emptyMonths = months.filter((month) => !month.count).length;
  const summary = state.locale === "fr"
    ? `${days.size} jours déclarés sur ${months.length} mois · ${emptyMonths} mois sans rapport`
    : `${days.size} reported days across ${months.length} months · ${emptyMonths} without reports`;
  $("coverage-summary").textContent = `${day(first)} – ${day(last)} · ${summary}`;
  $("quality-months").innerHTML = months.map((month) =>
    `<button type="button" class="quality-month ${month.key === state.qualityMonth ? "active" : ""}" data-month="${month.key}" aria-pressed="${month.key === state.qualityMonth}"><span>${esc(month.name)}</span><strong>${month.count}/${month.archiveDays} ${tr("Days").toLocaleLowerCase()}</strong><i style="--coverage:${(100 * month.count) / month.archiveDays}%"></i></button>`
  ).join("");
  const picker = $("quality-month");
  picker.replaceChildren(...months.map((month) => new Option(`${month.name} · ${month.count}/${month.archiveDays}`, month.key)));
  picker.value = state.qualityMonth;
  const activeIndex = months.findIndex((month) => month.key === state.qualityMonth);
  $("prev-month").disabled = activeIndex === 0;
  $("next-month").disabled = activeIndex === months.length - 1;
  $("prev-month").onclick = () => { state.qualityMonth = months[activeIndex - 1].key; renderQuality(); };
  $("next-month").onclick = () => { state.qualityMonth = months[activeIndex + 1].key; renderQuality(); };
  picker.onchange = () => { state.qualityMonth = picker.value; renderQuality(); };
  $("quality-months").querySelectorAll("[data-month]").forEach((button) => {
    button.onclick = () => {
      state.qualityMonth = button.dataset.month;
      renderQuality();
      $("quality-months").querySelector(".active")?.focus({ preventScroll: true });
    };
  });
  const month = months[activeIndex];
  $("selected-month-title").textContent = state.locale === "fr"
    ? `${month.name} · ${month.count} jours déclarés`
    : `${month.name} · ${month.count} reported days`;
  const cursor = new Date(month.key + "-01T00:00:00Z");
  const offset = (cursor.getUTCDay() + 6) % 7;
  const items = (state.locale === "fr"
    ? ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]
    : ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"])
    .map((name) => `<b>${name}</b>`);
  items.push(...Array(offset).fill('<span class="blank"></span>'));
  for (let date = 1; date <= month.length; date++) {
    const key = `${month.key}-${String(date).padStart(2, "0")}`;
    if (key < first || key > last) items.push(`<span class="outside" title="${tr("Outside archive dates")}">${date}</span>`);
    else items.push(`<button type="button" class="${days.has(key) ? "reported-day" : "missing-day"}" data-day="${key}" aria-label="${days.has(key) ? tr("Reported") : tr("Missing")} ${day(key)}">${date}</button>`);
  }
  $("calendar-grid").innerHTML = `<div class="month-days month-detail">${items.join("")}</div>`;
  $("calendar-grid").querySelectorAll("[data-day]").forEach((button) => {
    button.onclick = () => {
      const start = button.dataset.day + "T00:00";
      openArchiveWindow("overview", start, iso(time(start) + dayLength), null);
    };
  });
  icons();
}

function wireArchiveImport() {
  const form = $("archive-import-form");
  const picker = $("archive-file");
  const verify = $("archive-verify");
  const appendButton = $("archive-append");
  const preview = $("archive-import-preview");
  const status = $("archive-import-status");
  let verifiedFile = null;
  let pending = false;

  function showStatus(message, error = false) {
    status.textContent = message;
    status.dataset.error = String(error);
  }

  picker.onchange = () => {
    verifiedFile = null;
    preview.hidden = true;
    showStatus("");
  };

  async function submit(action) {
    const file = picker.files[0];
    if (pending || !file || (action === "append" && file !== verifiedFile)) return;
    if (file.size > 32 * 1024 * 1024) {
      showStatus("The upload exceeds the 32 MiB limit.", true);
      return;
    }
    pending = true;
    picker.disabled = verify.disabled = appendButton.disabled = true;
    preview.hidden = true;
    showStatus(action === "verify" ? "Verifying the file…" : "Adding reports…");
    const body = new FormData();
    body.set("archive", file);
    try {
      const response = await fetch(`/api/import/${action}`, {
        method: "POST",
        body,
        headers: { "X-Archive-Import": "1" },
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || "The import request failed.");
      if (action === "verify") {
        verifiedFile = file;
        const report = data.preview;
        const metrics = [
          ["Report dates", `${day(report.from)} – ${day(report.to)}`],
          ["Daily reports", number(report.reports)],
          ["Input rows", number(report.rows)],
          ["Recorded events", number(report.events)],
          ["Unmapped start", number(report.unmapped)],
          ["GPS flags", number(report.gps_flags)],
          ["Other categories excluded", number(report.other_category)],
        ];
        $("archive-import-metrics").innerHTML = metrics.map(([label, value]) =>
          `<div><dt>${label}</dt><dd>${esc(value)}</dd></div>`).join("");
        preview.hidden = false;
        showStatus("Schema verified. Review the counts before appending.");
        appendButton.disabled = false;
        appendButton.focus();
      } else {
        verifiedFile = null;
        form.reset();
        state.meta = data.metadata;
        state.forecast = null;
        $("forecast-content").hidden = true;
        setDatasetLabel();
        state.qualityMonth = data.preview.to.slice(0, 7);
        if (state.activeRange) setRange(...preset(state.activeRange), state.activeRange, false);
        if (state.view === "quality") renderQuality();
        else refreshActive();
        showStatus("Reports added. The calendar and archive totals are updated.");
      }
    } catch (error) {
      verifiedFile = null;
      showStatus(error.message, true);
    } finally {
      pending = false;
      picker.disabled = verify.disabled = false;
      appendButton.disabled = !verifiedFile;
    }
  }

  form.onsubmit = (event) => {
    event.preventDefault();
    void submit("verify");
  };
  appendButton.onclick = () => void submit("append");
}

function wireJsonPreview() {
  const picker = $("json-preview-file");
  const choose = $("json-preview-pick");
  const clear = $("json-preview-clear");
  const results = $("json-preview-results");
  const status = $("json-preview-status");
  const fields = ["EventDescription", "EventStartDate", "EventStartTime", "EventEndDate",
    "EventEndTime", "TotalDuration", "StartLongLat", "EndLongLat"];
  let previewMap;
  let pointsLayer;
  let selection = 0;

  function reset() {
    selection++;
    picker.value = "";
    pointsLayer?.clearLayers();
    results.hidden = true;
    clear.hidden = true;
    status.textContent = "";
    status.dataset.error = "false";
  }

  choose.onclick = () => picker.click();
  clear.onclick = reset;
  picker.onchange = async () => {
    const file = picker.files?.[0];
    if (!file) return;
    const current = ++selection;
    pointsLayer?.clearLayers();
    results.hidden = true;
    clear.hidden = false;
    status.dataset.error = "false";
    status.textContent = state.locale === "fr" ? "Lecture du fichier…" : "Reading file…";
    try {
      const payload = JSON.parse((await file.text()).replace(/^\uFEFF/, ""));
      if (current !== selection) return;
      const events = Array.isArray(payload) ? payload : payload?.events;
      if (!Array.isArray(events) || !events.length)
        throw new Error("Choose a nonempty JSON array of GSM events or an object with an events array.");
      const coordinates = [];
      let unmapped = 0;
      for (let index = 0; index < events.length; index++) {
        const event = events[index];
        if (!event || typeof event !== "object" || Array.isArray(event))
          throw new Error(`Event ${index + 1} must be an object.`);
        const missing = fields.filter((field) => !(field in event));
        if (missing.length)
          throw new Error(`Event ${index + 1} is missing: ${missing.join(", ")}.`);
        const value = event.StartLongLat;
        const match = typeof value === "string" &&
          /^\s*([+-]?\d+(?:\.\d+)?)\s*,\s*([+-]?\d+(?:\.\d+)?)\s*$/.exec(value);
        const lon = match ? Number(match[1]) : NaN;
        const lat = match ? Number(match[2]) : NaN;
        if (!Number.isFinite(lon) || !Number.isFinite(lat) ||
            Math.abs(lon) > 180 || Math.abs(lat) > 90 || (lon === 0 && lat === 0)) {
          unmapped++;
          continue;
        }
        coordinates.push([lat, lon]);
      }

      // Group repeated coordinates; widen the grid only when a large file needs it.
      let cellSize = 0;
      let grouped;
      do {
        grouped = new Map();
        for (const [lat, lon] of coordinates) {
          const key = cellSize
            ? `${Math.floor(lat / cellSize)},${Math.floor(lon / cellSize)}`
            : `${lat},${lon}`;
          const group = grouped.get(key) || { lat: 0, lon: 0, count: 0 };
          group.lat += lat;
          group.lon += lon;
          group.count++;
          grouped.set(key, group);
        }
        if (grouped.size > 3000) cellSize = cellSize ? cellSize * 2 : 0.05;
      } while (grouped.size > 3000);

      $("json-preview-metrics").innerHTML = [
        ["File", file.name], ["Events", number(events.length)],
        ["Mapped starts", number(coordinates.length)], ["Unmapped starts", number(unmapped)],
        ["Map points", number(grouped.size)],
      ].map(([label, value]) => `<div><dt>${tr(label)}</dt><dd>${esc(value)}</dd></div>`).join("");
      results.hidden = false;
      if (!previewMap) {
        previewMap = mapObject("json-preview-map", { scrollWheelZoom: false });
        pointsLayer = L.layerGroup().addTo(previewMap);
      }
      const bounds = [];
      for (const group of grouped.values()) {
        const lat = group.lat / group.count;
        const lon = group.lon / group.count;
        bounds.push([lat, lon]);
        L.circleMarker([lat, lon], {
          radius: Math.min(14, 4 + Math.sqrt(group.count) * 1.5),
          color: "#ffffff", weight: 1, fillColor: "#0b9ead", fillOpacity: 0.85,
        }).bindTooltip(`${esc(areaName({ lat, lon }))} · ${number(group.count)} ${tr("events")}`)
          .addTo(pointsLayer);
      }
      requestAnimationFrame(() => {
        previewMap.invalidateSize();
        if (bounds.length) previewMap.fitBounds(bounds, {
          maxZoom: 6, padding: [28, 28], animate: false,
        });
        else resetExtent(previewMap);
      });
      status.textContent = state.locale === "fr"
        ? `${file.name} : ${number(coordinates.length)} départs affichés sur ${number(events.length)} événements.`
        : `${file.name}: showing ${number(coordinates.length)} start locations from ${number(events.length)} events.`;
    } catch (error) {
      if (current !== selection) return;
      status.dataset.error = "true";
      status.textContent = error instanceof SyntaxError ? tr("Invalid JSON file.") : error.message;
    }
  };
}

async function loadForecast() {
  if (state.forecast) {
    requestAnimationFrame(() => {
      state.forecastMap?.invalidateSize();
      renderForecast();
    });
    return;
  }
  try {
    state.forecast = await api("forecast");
    if (state.view === "forecast") renderForecast();
  } catch (error) {
    $("forecast-status").textContent = error.message;
  }
}

function renderForecast() {
  const data = state.forecast;
  if (!data) return;
  $("forecast-content").hidden = false;
  const forecastDate = day(data.forecast_day);
  const lastReport = day(data.last_report);
  $("forecast-status").innerHTML =
    `<i data-lucide="history"></i><span><b>${tr("Historical forecast")}</b> · ${state.locale === "fr"
      ? `Prévision du ${forecastDate} à partir des rapports reçus jusqu’au ${lastReport}.`
      : `Forecast for ${forecastDate} using reports through ${lastReport}.`}</span>`;
  $("forecast-caption").textContent = data.predictions.length
    ? `${day(data.forecast_day)} · ${data.zone_count} areas`
    : "Seven consecutive reports are required before issuing a prediction.";
  if (!state.forecastMap) {
    state.forecastMap = mapObject("forecast-map");
    resetExtent(state.forecastMap);
    state.forecastLayer = L.layerGroup().addTo(state.forecastMap);
    new ResizeObserver(([entry]) => {
      if (entry.contentRect.width && entry.contentRect.height)
        state.forecastMap.invalidateSize({ pan: false, debounceMoveend: true });
    }).observe($("forecast-map"));
  }
  const metric = $("forecast-metric").value;
  const sorted = [...data.predictions].sort(
    (a, b) => b[metric].value - a[metric].value,
  );
  const scale = Math.max(1, sorted[0]?.[metric].value || 0);
  const shade = (value) =>
    palette[
      Math.min(
        palette.length - 1,
        Math.floor(Math.sqrt(value / scale) * palette.length),
      )
    ];
  const unit = metric === "events" ? "starts" : "minutes";
  const displayUnit = tr(unit);
  const picker = $("forecast-area");
  picker.replaceChildren(...sorted.map((cell, index) =>
    new Option(`${index + 1}. ${areaName(cell)}`, cell.cell)
  ));
  picker.disabled = !sorted.length;
  const forecastShapes = new Map();
  const inspect = (cell, pan = true) => {
    if (!cell) return;
    state.forecastCell = cell.cell;
    picker.value = cell.cell;
    const item = cell[metric];
    for (const [id, shape] of forecastShapes)
      shape.setStyle({
        weight: id === cell.cell ? 3 : 1.2,
        color: id === cell.cell ? "#fffbe2" : "#b6cda7",
      });
    $("prediction-detail").hidden = false;
    const estimate = `<strong>${number(item.value)} ${displayUnit}</strong>`;
    const interval = `${number(item.low)}–${number(item.high)} ${displayUnit}`;
    const sentence = state.locale === "fr"
      ? `Le ${day(data.forecast_day)} · ${estimate}. Intervalle de prévision à 90 % : ${interval}.`
      : `${day(data.forecast_day)} · ${estimate}. 90% prediction interval: ${interval}.`;
    $("prediction-detail").innerHTML =
      `<b>${esc(areaName(cell))}</b><p>${sentence}</p><span class="soft-label">${esc(modelNames[data.metrics[metric].deployed])}</span>`;
    const history = document.createElement("button");
    history.className = "secondary";
    history.textContent = "Inspect previous 7 days";
    history.onclick = () => {
      const end = data.forecast_day + "T00:00";
      openArchiveWindow("events", iso(time(end) - 7 * dayLength), end, cell);
    };
    $("prediction-detail").append(history);
    for (const button of $("forecast-list").querySelectorAll(
      "[data-prediction]",
    ))
      button.setAttribute(
        "aria-pressed",
        String(button.dataset.prediction === cell.cell),
      );
    if (state.forecastMarker) state.forecastMap.removeLayer(state.forecastMarker);
    state.forecastMarker = L.marker([cell.lat, cell.lon], {
      icon: L.divIcon({
        className: "forecast-focus-marker",
        html: `<span class="forecast-focus-dot"></span><span class="forecast-focus-label">${tr("Selected area")}</span>`,
        iconSize: [1, 1],
        iconAnchor: [0, 0],
      }),
      zIndexOffset: 1000,
    }).addTo(state.forecastMap);
    if (pan)
      state.forecastMap.fitBounds(cell.boundary, {
        padding: [55, 55], maxZoom: 7, animate: !reducedMotion.matches,
      });
  };
  picker.onchange = () => inspect(sorted.find(cell => cell.cell === picker.value));
  state.forecastLayer.clearLayers();
  for (const cell of sorted) {
    const shape = L.polygon(cell.boundary, {
      fillColor: shade(cell[metric].value),
      color: "#b6cda7",
      weight: 1.2,
      fillOpacity: 0.87,
    })
      .bindTooltip(
        `${esc(areaName(cell))}<br>${tr("Forecast")} · ${number(cell[metric].value)} ${displayUnit}`,
      )
      .on("click", () => inspect(cell))
      .addTo(state.forecastLayer);
    forecastShapes.set(cell.cell, shape);
  }
  $("forecast-list").innerHTML = sorted.length
    ? sorted
        .slice(0, 7)
        .map(
          (cell) =>
            `<button class="hotspot" data-prediction="${cell.cell}"><span class="rank" style="background:${shade(cell[metric].value)}"></span><span><b>${esc(areaName(cell))}</b><small>${tr("90% interval")} · ${number(cell[metric].low)}–${number(cell[metric].high)}</small></span><span class="rank-value"><b>${number(cell[metric].value)}</b><small>${displayUnit}</small></span></button>`,
        )
        .join("")
    : '<p class="empty">A forecast was withheld because the required history was incomplete.</p>';
  $("forecast-list")
    .querySelectorAll("[data-prediction]")
    .forEach(
      (button) =>
        (button.onclick = () =>
          inspect(
            sorted.find((cell) => cell.cell === button.dataset.prediction),
          )),
    );
  const selection =
    sorted.find((cell) => cell.cell === state.forecastCell) || sorted[0];
  if (selection) inspect(selection, false);
  else $("prediction-detail").hidden = true;
  const split = data.splits.test;
  $("backtest-caption").textContent =
    `Checking past forecasts against actual records. The chart shows event starts across all modeled areas. ${day(split.start)} to ${day(split.end)} · ${split.days} eligible days · ${number(split.rows)} cell-days`;
  $("model-scorecards").innerHTML = Object.entries(data.metrics)
    .map(([name, stats]) => {
      const metricTitle = name === "events" ? "Event starts" : "Event minutes";
      const score = stats.test[stats.deployed];
      const [reference, referenceScore] = Object.entries(stats.test)
        .filter(([method]) => method !== "model")
        .sort((left, right) => left[1].mae - right[1].mae)[0];
      return `<div class="scorecard"><h3>${metricTitle}</h3><p><b>${esc(modelNames[stats.deployed])}</b> · ${number(score.mae)} MAE per cell-day · ${number(stats.coverage * 100)}% interval coverage</p><p>Best held-out reference · ${esc(modelNames[reference])} · ${number(referenceScore.mae)} MAE</p><details><summary>Held-out model and baseline scores</summary><table><thead><tr><th>Method</th><th>MAE</th><th>RMSE</th><th>WAPE</th></tr></thead><tbody>${Object.entries(
        stats.test,
      )
        .map(
          ([method, s]) =>
            `<tr><td>${esc(modelNames[method])}</td><td>${number(s.mae)}</td><td>${number(s.rmse)}</td><td>${s.wape === null ? "—" : `${number(s.wape * 100)}%`}</td></tr>`,
        )
        .join("")}</tbody></table></details></div>`;
    })
    .join("");
  $("anomaly-body").innerHTML = data.anomalies.length
    ? data.anomalies
        .map(
          (item, index) =>
            `<tr><td>${day(item.day)}</td><td><button class="cell-link" data-anomaly="${index}">${esc(areaName(item))}</button></td><td>${item.metric === "events" ? "Event starts" : "Event minutes"}</td><td>${number(item.value)}</td><td>${number(item.baseline)} · ${item.reference_days} days</td><td><span class="table-badge flag">${number(item.score)} robust score</span></td></tr>`,
        )
        .join("")
    : '<tr><td colspan="6" class="empty">No increases passed the anomaly rule in the recent history.</td></tr>';
  $("anomaly-body")
    .querySelectorAll("[data-anomaly]")
    .forEach(
      (button) =>
        (button.onclick = () => {
          const item = data.anomalies[button.dataset.anomaly],
            start = item.day + "T00:00";
          openArchiveWindow(
            "events",
            start,
            iso(time(start) + dayLength),
            item,
          );
        }),
    );
  drawBacktest();
  icons();
}

function drawBacktest() {
  if (!state.forecast) return;
  const data = state.forecast.backtest;
  state.backPlot = chart(
    $("backtest"),
    data.map((x) => ({ ...x, value: x.actual })),
    data.map((x) => ({ ...x, value: x.predicted })),
    {
      axis: (value) => compact.format(Math.round(value)),
      label: (point) => dayText(time(point.day + "T00:00:00")),
    },
  );
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  $("theme-toggle").querySelector("span").textContent = state.theme === "dark" ? "Light mode" : "Dark mode";
  $("theme-toggle").setAttribute("aria-pressed", String(state.theme === "dark"));
  drawTimeline();
  drawBacktest();
}

function applyLanguage() {
  updateFormatters();
  setLocale(state.locale);
  $("language-toggle").textContent = state.locale === "fr" ? "EN" : "FR";
  $("language-toggle").setAttribute("aria-label", state.locale === "fr" ? "Switch to English" : "Passer en français");
  document.title = state.locale === "fr" ? "Observatoire GSM ATS — HAICK 2026" : "ATS GSM Observatory — HAICK 2026";
  state.areaNames?.clear();
  if (state.meta) {
    setDatasetLabel();
    updatePeriodLabel();
    if (state.view === "overview") { loadSummary(); loadMap(); }
    if (state.view === "events") loadEvents();
    if (state.view === "quality") renderQuality();
    if (state.view === "forecast") renderForecast();
  }
  translateDom();
}

function setDatasetLabel() {
  const { dataset, days } = state.meta;
  $("dataset-name").textContent = dataset === "demo"
    ? tr("Synthetic demo dataset")
    : `${tr("Private fleet archive")} · ${day(days[0])} – ${day(days.at(-1))}`;
}

function wire() {
  wireArchiveImport();
  wireJsonPreview();
  $("language-toggle").onclick = () => {
    state.locale = state.locale === "fr" ? "en" : "fr";
    localStorage.setItem("ats-locale", state.locale);
    applyLanguage();
  };
  $("theme-toggle").onclick = () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    localStorage.setItem("ats-theme", state.theme);
    applyTheme();
  };
  window.addEventListener("hashchange", () => {
    if (state.meta && history.state?.archiveWindow)
      restoreWindow(history.state.archiveWindow);
    navigate(location.hash.slice(1));
  });
  $("return-window").onclick = () => history.back();

  const topbar = document.querySelector(".topbar");
  let previousScroll = window.scrollY;
  window.addEventListener("scroll", () => {
    const currentScroll = Math.max(0, window.scrollY);
    if (currentScroll < 150 || currentScroll < previousScroll - 6) {
      topbar.classList.remove("is-tucked");
    } else if (currentScroll > previousScroll + 6) {
      topbar.classList.add("is-tucked");
    } else {
      return;
    }
    previousScroll = currentScroll;
  }, { passive: true });

  if (!reducedMotion.matches && "IntersectionObserver" in window) {
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("has-entered");
          reveal.unobserve(entry.target);
        }
      },
      { threshold: 0.12 },
    );
    document.querySelectorAll("[data-scroll-reveal]").forEach((panel) => {
      reveal.observe(panel);
    });
  }
  $("custom-toggle").onclick = () => {
    const form = $("date-form");
    form.hidden = !form.hidden;
    $("custom-toggle").setAttribute("aria-expanded", String(!form.hidden));
    if (!form.hidden) $("from").focus();
  };
  $("date-form").onsubmit = (event) => {
    event.preventDefault();
    if (time($("from").value) >= time($("to").value)) {
      showError("The end of the period must come after the start.");
      return;
    }
    if (time($("to").value) - time($("from").value) > 1100 * dayLength)
      return showError("Choose a period of 1,100 days or fewer.");
    setRange($("from").value, $("to").value);
    $("date-form").hidden = true;
    $("custom-toggle").setAttribute("aria-expanded", "false");
    $("custom-toggle").focus();
  };
  document.querySelectorAll("[data-range]").forEach(
    (button) =>
      (button.onclick = () => {
        if (state.meta)
          setRange(...preset(button.dataset.range), button.dataset.range);
      }),
  );
  $("compare-toggle").onclick = () => {
    if (!state.start) return;
    state.compare = state.compare ? null : previousPeriod();
    state.autoCompare = Boolean(state.compare);
    syncComparison();
    refreshActive();
  };
  wireComparison();
  $("model-disclosure").addEventListener("toggle", drawBacktest);
  document
    .querySelectorAll(".close-dialog")
    .forEach(
      (button) => (button.onclick = () => button.closest("dialog").close()),
    );
  $("fit-map").onclick = () => {
    if (state.map) resetExtent(state.map);
  };
  $("hotspot-sort").onchange = renderHotspots;
  $("clear-event-cell").onclick = clearCell;
  for (const id of ["event-kind", "event-sort"])
    $(id).onchange = () => {
      state.page = 0;
      loadEvents();
    };
  $("prev-events").onclick = () => {
    if (state.page > 0) {
      state.page--;
      loadEvents();
    }
  };
  $("next-events").onclick = () => {
    state.page++;
    loadEvents();
  };
  $("forecast-metric").onchange = renderForecast;
  const timeline = $("timeline");
  timeline.onpointerdown = (event) => {
    if (!state.timePlot || event.button !== 0) return;
    state.brushStart = chartIndex(event, state.timePlot);
    timeline.setPointerCapture(event.pointerId);
  };
  timeline.onpointermove = (event) => {
    if (!state.timePlot) return;
    const index = chartIndex(event, state.timePlot);
    state.timeTooltip(index, event);
    if (state.brushStart !== undefined) {
      state.brush = [
        Math.min(index, state.brushStart),
        Math.max(index, state.brushStart),
      ];
      drawTimeline();
    }
  };
  timeline.onpointerup = (event) => {
    if (state.brushStart === undefined || !state.timePlot) return;
    const index = chartIndex(event, state.timePlot),
      points = state.timeline.points;
    const first = points[Math.min(index, state.brushStart)],
      last = points[Math.max(index, state.brushStart)];
    state.brushStart = undefined;
    state.brush = null;
    $("chart-tip").hidden = true;
    setRange(first.begin.slice(0, 16), last.finish.slice(0, 16));
  };
  timeline.onpointercancel = () => {
    state.brushStart = undefined;
    state.brush = null;
    drawTimeline();
  };
  timeline.onpointerleave = () => ($("chart-tip").hidden = true);
  $("compare-timeline").onpointermove = (event) => {
    if (state.comparePlot) state.compareTooltip(chartIndex(event, state.comparePlot), event);
  };
  $("compare-timeline").onpointerleave = () => ($("compare-chart-tip").hidden = true);
  $("backtest").onpointermove = (event) => {
    if (!state.backPlot) return;
    const item = state.forecast.backtest[chartIndex(event, state.backPlot)];
    tooltip(
      $("backtest-tip"),
      event,
      `${day(item.day)}\nObserved ${number(item.actual)}\nPredicted ${number(item.predicted)}`,
    );
  };
  $("backtest").onpointerleave = () => ($("backtest-tip").hidden = true);
  new ResizeObserver(() => drawTimeline()).observe(timeline.parentElement);
  new ResizeObserver(() => drawTimeline()).observe($("compare-timeline").parentElement);
  new ResizeObserver(() => drawBacktest()).observe($("backtest").parentElement);
}

async function initialize() {
  wire();
  icons();
  applyTheme();
  applyLanguage();
  observeTranslations();
  try {
    state.meta = await api("meta");
    const canImport = state.meta.imports_enabled &&
      ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
    $("archive-import-form").hidden = !canImport;
    $("archive-import-disabled").hidden = canImport;
    $("archive-import").hidden = !canImport;
    setDatasetLabel();
    const [geo, wilayas] = await Promise.all([earth, wilayaData]);
    state.places = geo?.places || [];
    state.wilayas = (wilayas?.features || []).map((feature) => {
      const polygons = feature.geometry.type === "Polygon"
        ? [feature.geometry.coordinates]
        : feature.geometry.coordinates;
      const points = polygons.flat(2);
      return {
        name: feature.properties.name,
        polygons,
        bbox: [Math.min(...points.map((p) => p[0])), Math.min(...points.map((p) => p[1])),
          Math.max(...points.map((p) => p[0])), Math.max(...points.map((p) => p[1]))],
      };
    });
    state.map = mapObject("map");
    state.mapLayer = L.layerGroup().addTo(state.map);
    new ResizeObserver(() => {
      if (
        !state.needsFit &&
        state.view === "overview" &&
        state.map.getContainer().clientWidth
      )
        state.map.invalidateSize({ pan: false, debounceMoveend: true });
    }).observe($("map"));
    state.needsFit = true;
    let mapTimer;
    state.map.on("moveend", () => {
      clearTimeout(mapTimer);
      mapTimer = setTimeout(() => {
        if (state.view === "overview") loadMap();
      }, 180);
    });
    const [start, end] = preset("30");
    state.start = start;
    state.end = end;
    $("from").value = start;
    $("to").value = end;
    updatePeriodLabel();
    if (history.state?.archiveWindow)
      restoreWindow(history.state.archiveWindow);
    navigate(location.hash.slice(1));
  } catch (error) {
    $("dataset-name").textContent = "Archive unavailable";
    $("map-notice").dataset.loading = "false";
    $("map-notice").textContent = "Archive unavailable";
    showError(error.message);
  }
}

export function startDashboard() {
  initialize();
}
