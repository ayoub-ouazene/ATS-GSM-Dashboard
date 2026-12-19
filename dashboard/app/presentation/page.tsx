import type { Metadata } from "next";
import JuryPresentation from "./jury-presentation";
import "./presentation.css";

export const metadata: Metadata = {
  title: "ATS GSM Observatory · Jury Presentation",
  description: "An interactive presentation of the HAICK 2026 GSM dashboard, its data pipeline, and its forecasting results.",
};

export default function PresentationPage() {
  return <JuryPresentation />;
}
