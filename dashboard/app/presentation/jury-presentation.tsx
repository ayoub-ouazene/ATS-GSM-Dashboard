"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { demoScenes, slides, type DemoScene, type Visual } from "./story";
import { playDashboard, sceneLabels, sceneViews } from "./playback";
import StoryVisual from "./story-visuals";

function isDemo(visual: Visual): visual is DemoScene {
  return demoScenes.some(scene => scene === visual);
}

function AtsMark() {
  return (
    <span className="jury-brand">
      <svg width="0" height="0" className="jury-logo-def" aria-hidden="true">
        <defs>
          <filter id="jury-white-mark" x="0%" y="0%" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  -2.4 -0.45 -0.15 0 2.85" />
            <feComposite in2="SourceAlpha" operator="in" result="ink" />
            <feFlood floodColor="#fff" result="white" />
            <feComposite in="white" in2="ink" operator="in" />
          </filter>
        </defs>
      </svg>
      {/* The official mark is served locally with a white treatment for the presentation. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/ats-logo.jpg" width="960" height="165" alt="Algérie Télécom Satellite" />
    </span>
  );
}

function LiveDemo({ scene, synthetic }: { scene: DemoScene; synthetic: boolean }) {
  const [revision, setRevision] = useState(0);
  const [step, setStep] = useState(-1);
  const [status, setStatus] = useState<"manual" | "playing" | "done" | "error">("manual");
  const [message, setMessage] = useState("");
  const pending = useRef<number | null>(null);
  const controller = useRef<AbortController | null>(null);
  const cues = sceneLabels(scene);

  useEffect(() => () => controller.current?.abort(), []);

  function start() {
    controller.current?.abort();
    const next = revision + 1;
    pending.current = next;
    setStep(-1);
    setMessage("");
    setStatus("playing");
    setRevision(next);
  }

  function onLoad(frame: HTMLIFrameElement) {
    if (pending.current !== revision) return;
    pending.current = null;
    const playback = new AbortController();
    controller.current = playback;
    void playDashboard(frame, scene, playback.signal, setStep).then(() => {
      if (!playback.signal.aborted) setStatus("done");
    }).catch((error: unknown) => {
      if (playback.signal.aborted) return;
      setMessage(error instanceof Error ? error.message : "The guided demo could not complete.");
      setStatus("error");
    });
  }

  function takeControl() {
    pending.current = null;
    controller.current?.abort();
    setStatus("manual");
    setMessage("");
  }

  return (
    <section className="jury-live" aria-label="Interactive dashboard demonstration">
      <header className="jury-live-bar">
        <div className="jury-live-source">
          <span className="jury-live-badge"><i aria-hidden="true" /> Live dashboard</span>
          {synthetic && <span className="jury-live-dataset">Synthetic data</span>}
        </div>
        <div>
          {status === "playing" ? (
            <button type="button" className="jury-button secondary" onClick={takeControl}>Take control</button>
          ) : (
            <button type="button" className="jury-button" onClick={start}>{status === "done" ? "Replay demo" : "Play demo"}</button>
          )}
          <a className="jury-plain-link" href={`/#${sceneViews[scene]}`} target="_blank" rel="noreferrer">
            Open separately ↗
          </a>
        </div>
      </header>
      <iframe
        key={revision}
        title={`Live dashboard: ${scene}`}
        src={`/#${sceneViews[scene]}`}
        onLoad={event => onLoad(event.currentTarget)}
        tabIndex={status === "playing" ? -1 : 0}
        className={status === "playing" ? "jury-frame guided" : "jury-frame"}
      />
      <footer className="jury-live-caption" aria-live="polite">
        {status === "playing" ? (
          <>
            <span className="jury-cue-index">{step < 0 ? "…" : `${step + 1} / ${cues.length}`}</span>
            {step < 0 ? "Loading the live dashboard" : cues[step]}
          </>
        ) : status === "error" ? (
          <span>{message} The dashboard is available for manual use.</span>
        ) : status === "done" ? (
          <span>Demo complete. The dashboard controls are active.</span>
        ) : (
          <span>Play the guided sequence or use the dashboard directly.</span>
        )}
      </footer>
    </section>
  );
}

function initialSlide() {
  const raw = window.location.hash.match(/^#slide-(\d+)$/)?.[1];
  const index = Number(raw) - 1;
  return Number.isInteger(index) && index >= 0 && index < slides.length ? index : 0;
}

export default function JuryPresentation() {
  const [index, setIndex] = useState(0);
  const [panel, setPanel] = useState<"chapters" | "notes" | null>(null);
  const [full, setFull] = useState(false);
  const [synthetic, setSynthetic] = useState(false);
  const slide = slides[index];
  const demo = isDemo(slide.visual);
  const goTo = useCallback((next: number) => {
    const selected = Math.max(0, Math.min(slides.length - 1, next));
    setIndex(selected);
    setPanel(null);
    window.history.replaceState(null, "", `#slide-${selected + 1}`);
    window.scrollTo({ top: 0, behavior: "instant" });
  }, []);
  const fullscreen = useCallback(() => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  }, []);

  useEffect(() => {
    setIndex(initialSlide());
    const sync = () => setFull(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", sync);
    return () => document.removeEventListener("fullscreenchange", sync);
  }, []);

  useEffect(() => {
    const request = new AbortController();
    void fetch("/api/meta", { signal: request.signal })
      .then(response => response.ok ? response.json() : null)
      .then(metadata => { if (metadata?.dataset === "demo") setSynthetic(true); })
      .catch(() => {});
    return () => request.abort();
  }, []);

  useEffect(() => {
    function keydown(event: KeyboardEvent) {
      if (event.key === "Escape") setPanel(null);
      if (event.altKey || event.metaKey || event.ctrlKey ||
          (event.target instanceof HTMLElement && event.target.matches("input,select,textarea,[contenteditable]"))) return;
      if (event.key === "ArrowRight" || event.key === "PageDown") {
        event.preventDefault(); goTo(index + 1);
      } else if (event.key === "ArrowLeft" || event.key === "PageUp") {
        event.preventDefault(); goTo(index - 1);
      } else if (event.key === "Home" || event.key === "End") {
        event.preventDefault(); goTo(event.key === "Home" ? 0 : slides.length - 1);
      } else if (event.key.toLowerCase() === "f") {
        fullscreen();
      }
    }
    document.addEventListener("keydown", keydown);
    return () => document.removeEventListener("keydown", keydown);
  }, [fullscreen, goTo, index]);

  return (
    <main className="jury">
      <header className="jury-top">
        <div className="jury-identity">
          <AtsMark />
          <span>HAICK 2026</span>
        </div>
        <nav aria-label="Presentation controls" className="jury-top-actions">
          <button type="button" aria-expanded={panel === "chapters"} aria-controls="jury-chapters" onClick={() => setPanel(panel === "chapters" ? null : "chapters")}>Chapters</button>
          <button type="button" aria-expanded={panel === "notes"} aria-controls="jury-notes" onClick={() => setPanel(panel === "notes" ? null : "notes")}>Notes</button>
          <button type="button" onClick={fullscreen}>{full ? "Exit fullscreen" : "Fullscreen"}</button>
        </nav>
      </header>

      <div className="jury-stage">
        <section key={index} className={`jury-slide ${demo ? "has-demo" : ""} ${index === 0 ? "is-cover" : ""}`} aria-labelledby="jury-title">
          <div className="jury-slide-copy">
            <div className="jury-kicker">{slide.chapter}</div>
            <h1 id="jury-title">{slide.title}</h1>
            <p>{slide.text}</p>
            {index === 0 && <button className="jury-button" type="button" onClick={() => goTo(1)}>Start presentation <span aria-hidden="true">→</span></button>}
          </div>
          <div className="jury-slide-visual">
            {isDemo(slide.visual) ? <LiveDemo scene={slide.visual} synthetic={synthetic} /> : <StoryVisual visual={slide.visual} />}
          </div>
        </section>
      </div>

      <footer className="jury-footer">
        <div className="jury-page-status" aria-live="polite">
          <b>{String(index + 1).padStart(2, "0")}</b><span>/ {slides.length}</span>
          <span className="jury-page-title">{slide.label}</span>
        </div>
        <nav aria-label="Slide progress" className="jury-progress">
          {slides.map((item, i) => (
            <button key={item.label} type="button" className={i <= index ? "visited" : ""}
              aria-current={i === index ? "step" : undefined} aria-label={`${i + 1}. ${item.label}`}
              title={item.label} onClick={() => goTo(i)} />
          ))}
        </nav>
        <div className="jury-step-buttons">
          <button className="jury-button secondary" type="button" onClick={() => goTo(index - 1)} disabled={index === 0}>
            <span aria-hidden="true">←</span> <span>Back</span>
          </button>
          <button className="jury-button" type="button" onClick={() => goTo(index + 1)} disabled={index === slides.length - 1}>
            <span>Next</span> <span aria-hidden="true">→</span>
          </button>
        </div>
      </footer>

      {panel && (
        <aside className="jury-drawer" id={panel === "chapters" ? "jury-chapters" : "jury-notes"} aria-label={panel === "chapters" ? "Presentation chapters" : "Presenter notes"}>
          <header><h2>{panel === "chapters" ? "Chapters" : "Presenter notes"}</h2><button type="button" onClick={() => setPanel(null)} aria-label="Close panel">×</button></header>
          {panel === "chapters" ? (
            <ol className="jury-chapters">
              {slides.map((entry, i) => (
                <li key={entry.label}>
                  <button type="button" onClick={() => goTo(i)} aria-current={i === index ? "step" : undefined}>
                    <span>{String(i + 1).padStart(2, "0")}</span>{entry.label}
                  </button>
                </li>
              ))}
            </ol>
          ) : (
            <div className="jury-notes"><b>{slide.label}</b><p>{slide.notes}</p></div>
          )}
        </aside>
      )}
    </main>
  );
}
