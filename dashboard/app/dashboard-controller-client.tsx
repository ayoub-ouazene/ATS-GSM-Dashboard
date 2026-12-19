"use client";

import { useEffect } from "react";

let started = false;

function loadScript(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = src;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error(`Could not load ${src}`));
    document.head.appendChild(script);
  });
}

export default function DashboardController() {
  useEffect(() => {
    if (started) return;
    started = true;
    void (async () => {
      await loadScript("/static/vendor/leaflet.js");
      await loadScript("/static/vendor/lucide.js");
      const { startDashboard } = await import("./dashboard-controller");
      startDashboard();
    })().catch((error: Error) => {
      const notice = document.getElementById("global-error");
      if (notice) {
        notice.textContent = error.message;
        notice.hidden = false;
      }
    });
  }, []);
  return null;
}
