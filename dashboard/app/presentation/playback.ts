import type { DemoScene } from "./story";

export const sceneViews: Record<DemoScene, string> = {
  comparison: "overview",
  events: "events",
  quality: "quality",
  forecast: "forecast",
};

const labels: Record<DemoScene, string[]> = {
  comparison: ["Select a ranked area", "Open period comparison", "Edit the reference dates", "Apply both periods"],
  events: ["Filter GPS flags", "Inspect a recorded interval"],
  quality: ["Find a month with missing reports", "Open its daily coverage calendar"],
  forecast: ["Select a modeled area", "Switch to event minutes", "Open the area’s recent history"],
};

export function sceneLabels(scene: DemoScene) {
  return labels[scene];
}

function pause(milliseconds: number, signal: AbortSignal) {
  signal.throwIfAborted();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export async function playDashboard(
  frame: HTMLIFrameElement,
  scene: DemoScene,
  signal: AbortSignal,
  announce: (step: number) => void,
) {
  const doc = frame.contentDocument;
  const view = frame.contentWindow;
  if (!doc || !view || view.location.origin !== window.location.origin) {
    throw new Error("The live dashboard is unavailable.");
  }
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pointer = doc.createElement("div");
  pointer.className = "jury-demo-pointer";
  pointer.setAttribute("aria-hidden", "true");
  doc.body.append(pointer);

  async function find<T extends HTMLElement = HTMLElement>(selector: string): Promise<T> {
    for (let attempt = 0; attempt < 100; attempt++) {
      signal.throwIfAborted();
      const node = doc!.querySelector<T>(selector);
      if (node?.getClientRects().length && !node.closest("[hidden]")) return node;
      await pause(150, signal);
    }
    throw new Error("The live dashboard did not finish loading this view.");
  }

  async function point(element: HTMLElement) {
    element.scrollIntoView({ block: "center", behavior: reduceMotion ? "instant" : "smooth" });
    await pause(reduceMotion ? 0 : 360, signal);
    const bounds = element.getBoundingClientRect();
    const x = bounds.x + Math.min(30, bounds.width / 2);
    const y = bounds.y + bounds.height / 2;
    pointer.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    pointer.classList.add("visible");
    await pause(reduceMotion ? 0 : 520, signal);
    pointer.classList.add("pressed");
    await pause(reduceMotion ? 0 : 125, signal);
    pointer.classList.remove("pressed");
  }

  async function click(selector: string) {
    const element = await find(selector);
    await point(element);
    element.click();
  }

  async function setValue(selector: string, value: string) {
    const element = await find<HTMLInputElement | HTMLSelectElement>(selector);
    await point(element);
    element.value = value;
    element.dispatchEvent(new Event("input", { bubbles: true }));
    element.dispatchEvent(new Event("change", { bubbles: true }));
  }

  const settle = () => pause(reduceMotion ? 180 : 780, signal);

  try {
    if (scene === "comparison") {
      announce(0);
      await click("#hotspots button[data-cell]");
      await find("#selected-cell");
      await settle();
      announce(1);
      await click("#compare-toggle");
      const end = await find<HTMLInputElement>("#compare-to");
      await settle();
      announce(2);
      const shortStart = new Date(Date.parse(end.value + "Z") - 7 * 86_400_000)
        .toISOString().slice(0, 16);
      await setValue("#compare-from", shortStart);
      await settle();
      announce(3);
      await click('#compare-form button[type="submit"]');
      const results = await find("#period-comparison table");
      results.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "instant" : "smooth" });
      await settle();
    } else if (scene === "events") {
      announce(0);
      await find("#events-body button[data-event]");
      await setValue("#event-kind", "gps");
      await settle();
      announce(1);
      await click("#events-body button[data-event]");
      await find("#detail-dialog[open]");
    } else if (scene === "quality") {
      announce(0);
      await find("#quality-months button[data-month]");
      const buttons = [...doc.querySelectorAll<HTMLButtonElement>("#quality-months button[data-month]")];
      const gap = buttons.find((button) => {
        const counts = button.querySelector("strong")?.textContent?.match(/(\d+)\s*\/\s*(\d+)/);
        return counts && Number(counts[1]) < Number(counts[2]);
      }) ?? buttons[0];
      await point(gap);
      announce(1);
      gap.click();
      const calendar = await find("#calendar-grid .month-days");
      calendar.scrollIntoView({ block: "nearest", behavior: reduceMotion ? "instant" : "smooth" });
      await settle();
    } else {
      announce(0);
      await find("#forecast-list button[data-prediction]");
      const picker = await find<HTMLSelectElement>("#forecast-area");
      await setValue("#forecast-area", picker.options[1]?.value ?? picker.options[0].value);
      await settle();
      announce(1);
      await setValue("#forecast-metric", "minutes");
      await settle();
      announce(2);
      await click("#prediction-detail button");
      await find("#view-events");
    }
  } finally {
    pointer.remove();
  }
}
