"use client";

import { useEffect, useRef, useState } from "react";
import type { Visual } from "./story";

const algeria = "M407 54L401 63L403 66L401 77L404 89L401 98L389 111L389 116L403 142L415 152L423 188L419 191L428 209L429 260L421 270L431 286L435 301L457 307L464 323L388 376L360 403L316 413L314 410L316 405L314 396L291 386L281 377L280 371L184 297L113 247L113 219L120 213L140 201L148 202L151 197L168 194L177 184L199 174L196 169L197 159L210 156L212 152L240 151L243 144L236 137L232 127L230 98L223 91L233 89L254 76L260 76L266 70L282 63L305 61L325 55L342 55L351 60L371 51L379 55L384 54L383 51L395 56L407 54Z";
const points = [[250, 79], [313, 58], [373, 66], [346, 100], [324, 143], [351, 154], [256, 236], [354, 337]];

function CoverMap() {
  return (
    <div className="jury-cover-map">
      <div className="jury-visual-label"><span>ALGERIA</span><span>GSM · H3</span></div>
      <svg viewBox="83 34 410 402" role="img" aria-label="Outline of Algeria with illustrative event locations">
        <defs>
          <pattern id="jury-coordinate-grid" width="26" height="26" patternUnits="userSpaceOnUse">
            <path d="M26 0H0V26" fill="none" stroke="#54717e" opacity=".32" />
          </pattern>
          <clipPath id="jury-algeria-outline"><path d={algeria} /></clipPath>
        </defs>
        <rect x="83" y="34" width="410" height="402" fill="url(#jury-coordinate-grid)" opacity=".56" />
        <path d={algeria} fill="#112c3a" stroke="#5b8492" strokeWidth="1.6" />
        <g clipPath="url(#jury-algeria-outline)">
          <rect x="83" y="34" width="410" height="402" fill="url(#jury-coordinate-grid)" />
          {points.map(([x, y], i) => (
            <g key={i} className="jury-map-dot" style={{ animationDelay: `${i * 90}ms` }}>
              <circle cx={x} cy={y} r={i < 3 ? 16 : 10} fill="#60e2c5" opacity=".15" />
              <circle cx={x} cy={y} r={i < 3 ? 4 : 3} fill="#91f7df" />
            </g>
          ))}
        </g>
      </svg>
      <div className="jury-cover-caption">Illustrative event locations</div>
    </div>
  );
}

const months = [
  ["Mar 23", 31], ["Apr", 30], ["May", 31], ["Jun", 30], ["Jul", 31],
  ["Aug", 31], ["Sep", 30], ["Oct", 0], ["Nov", 0], ["Dec", 30],
  ["Jan 24", 31], ["Feb", 29], ["Mar", 30],
] as const;

function Archive() {
  return (
    <div className="jury-graphic">
      <div className="jury-visual-label">OFFICIAL ARCHIVE · REPORT AVAILABILITY</div>
      <div className="jury-metric-row">
        <div><strong>334</strong><span>supplied report days</span></div>
        <div><strong>62</strong><span>dates without a report</span></div>
      </div>
      <div className="jury-coverage-bars" aria-label="Reports supplied by month">
        {months.map(([month, days]) => (
          <div key={month} className={days ? "" : "missing"}>
            <b>{days}</b>
            <i style={{ height: `${Math.max(8, (days / 31) * 100)}%` }} />
            <span>{month}</span>
          </div>
        ))}
      </div>
      <p className="jury-chart-note">October and November 2023 have no daily reports.</p>
    </div>
  );
}

function Pipeline() {
  const stages = [
    ["01", "Dated CSV reports", "Check the eight required columns and identify supplied days."],
    ["02", "Arrow batches", "Read up to 70,000 rows at a time. Parse and standardize the source fields."],
    ["03", "DuckDB archive", "Store cleaned intervals, quality counts, report availability, and H3 cells."],
    ["04", "Dashboard and models", "Query the archive for maps, timelines, records, and training features."],
  ];
  return (
    <div className="jury-graphic jury-pipeline">
      <div className="jury-visual-label">REPRODUCIBLE PROCESSING</div>
      {stages.map(([index, title, text], i) => (
        <div className="jury-pipeline-step" key={index} style={{ animationDelay: `${i * 105}ms` }}>
          <span>{index}</span><div><strong>{title}</strong><p>{text}</p></div>
        </div>
      ))}
    </div>
  );
}

function Cleaning() {
  return (
    <div className="jury-graphic">
      <div className="jury-visual-label">OFFICIAL ARCHIVE · ROW VALIDATION</div>
      <div className="jury-cleaning-total"><strong>16,113,835</strong><span>input rows</span></div>
      <dl className="jury-validation">
        <div><dt>Exclude invalid or reversed timestamps</dt><dd>109</dd></div>
        <div><dt>Retain valid intervals</dt><dd>16,113,726</dd></div>
        <div><dt>Retain and flag invalid endpoints or possible GPS drift</dt><dd>3,446,448</dd></div>
        <div><dt>Retain starts with zero elapsed time</dt><dd>4,076</dd></div>
      </dl>
      <p className="jury-chart-note">GPS flags and zero-length events are subsets of the retained intervals.</p>
    </div>
  );
}

function Midnight() {
  const [elapsed, setElapsed] = useState(900);
  const animation = useRef<number | null>(null);
  useEffect(() => () => {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
  }, []);
  function replay() {
    if (animation.current !== null) cancelAnimationFrame(animation.current);
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setElapsed(900);
      return;
    }
    const started = performance.now();
    setElapsed(0);
    const frame = (now: number) => {
      const amount = Math.min(1, (now - started) / 2200);
      setElapsed(Math.round(amount * 900));
      animation.current = amount < 1 ? requestAnimationFrame(frame) : null;
    };
    animation.current = requestAnimationFrame(frame);
  }
  const first = Math.min(elapsed, 300);
  const second = Math.max(0, elapsed - 300);
  return (
    <div className="jury-graphic">
      <div className="jury-visual-label">ILLUSTRATIVE INTERVAL · 23:55—00:10</div>
      <div className="jury-midnight-chart">
        <div><span>DAY 1</span><strong>{first}<small> s</small></strong><i style={{ transform: `scaleX(${first / 300})` }} /></div>
        <div><span>DAY 2</span><strong>{second}<small> s</small></strong><i style={{ transform: `scaleX(${second / 600})` }} /></div>
      </div>
      <div className="jury-midnight-ticks"><span>23:55</span><span>00:00</span><span>00:10</span></div>
      <label className="jury-scrubber">
        <span>Move through the interval</span>
        <input type="range" min="0" max="900" step="1" value={elapsed} onChange={event => {
          if (animation.current !== null) cancelAnimationFrame(animation.current);
          animation.current = null;
          setElapsed(Number(event.target.value));
        }} />
      </label>
      <button className="jury-button secondary" type="button" onClick={replay}>Replay the split</button>
    </div>
  );
}

function Mapping() {
  return (
    <div className="jury-graphic">
      <div className="jury-visual-label">OFFICIAL ARCHIVE · START LOCATION</div>
      <div className="jury-mapping">
        <div className="jury-donut" role="img" aria-label="78.88 percent of retained events have a usable start">
          <div><strong>78.88%</strong><span>mappable</span></div>
        </div>
        <dl className="jury-map-legend">
          <div><dt>Usable start</dt><dd>12,710,487</dd><small>Map, timeline and records</small></div>
          <div><dt>Unusable start</dt><dd>3,403,239</dd><small>Timeline and records</small></div>
        </dl>
      </div>
    </div>
  );
}

function Model() {
  const groups = [["Train", 187], ["Select", 38], ["Calibrate", 41], ["Test", 47]] as const;
  return (
    <div className="jury-graphic">
      <div className="jury-visual-label">OFFICIAL MODEL · CHRONOLOGICAL SPLITS</div>
      <div className="jury-metric-row">
        <div><strong>48</strong><span>modeled H3 areas</span></div>
        <div><strong>19</strong><span>input features</span></div>
      </div>
      <div className="jury-model-track" aria-label="187 training dates, 38 selection dates, 41 calibration dates, 47 test dates">
        {groups.map(([label, value]) => <span key={label} style={{ flexGrow: value }} />)}
      </div>
      <div className="jury-model-legend">
        {groups.map(([label, value]) => <div key={label}><strong>{value}</strong><span>{label}</span></div>)}
      </div>
      <p className="jury-chart-note">Only prior observations enter the features for a predicted date.</p>
    </div>
  );
}

function Results() {
  const [target, setTarget] = useState<"starts" | "minutes">("starts");
  const results = [
    ["Gradient boosting", 92.26, 256.13],
    ["Previous day", 192.74, 512.54],
    ["Same day last week", 78.11, 228.38],
    ["Trailing seven-day mean", 193.93, 506.20],
  ] as const;
  return (
    <div className="jury-graphic">
      <div className="jury-visual-label">FINAL TEST · MEAN ABSOLUTE ERROR</div>
      <div className="jury-target-toggle" aria-label="Forecast target">
        <button type="button" aria-pressed={target === "starts"} onClick={() => setTarget("starts")}>Event starts</button>
        <button type="button" aria-pressed={target === "minutes"} onClick={() => setTarget("minutes")}>Event minutes</button>
      </div>
      <div className="jury-results" key={target}>
        {results.map(([name, starts, minutes], i) => {
          const value = target === "starts" ? starts : minutes;
          return (
            <div className={i === 2 ? "best" : ""} key={name}>
              <span>{name}</span><strong>{value.toFixed(2)}</strong>
              <i style={{ width: `${value / (target === "starts" ? 205 : 540) * 100}%` }} />
            </div>
          );
        })}
      </div>
      <p className="jury-chart-note">Per cell-day · Lower is better · 2,256 held-out cell-days</p>
    </div>
  );
}

function Closing() {
  return (
    <div className="jury-graphic jury-closing">
      <div className="jury-visual-label">ATS GSM OBSERVATORY</div>
      <p>Review the data.<br />Explore the dashboard.<br />Reproduce the results.</p>
      <div className="jury-closing-links">
        <a className="jury-button" href="/" target="_blank" rel="noreferrer">Open the dashboard ↗</a>
        <a className="jury-button secondary" href="/methodology" target="_blank" rel="noreferrer">Methodology report ↗</a>
      </div>
    </div>
  );
}

export default function StoryVisual({ visual }: { visual: Visual }) {
  switch (visual) {
    case "cover": return <CoverMap />;
    case "archive": return <Archive />;
    case "pipeline": return <Pipeline />;
    case "cleaning": return <Cleaning />;
    case "midnight": return <Midnight />;
    case "mapping": return <Mapping />;
    case "model": return <Model />;
    case "results": return <Results />;
    case "closing": return <Closing />;
    default: return null;
  }
}
