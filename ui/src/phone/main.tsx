// The phone's page: the app's tokens and base styles, in the phone's own light or dark, with the blue accent.

import "../styles/tokens.css";
import "../styles/base.css";
import "./phone.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { PhoneApp } from "./PhoneApp";

const light = window.matchMedia("(prefers-color-scheme: light)");
const paint = () => {
  document.documentElement.dataset.theme = light.matches ? "light" : "graphite";
};
paint();
light.addEventListener("change", paint);
document.documentElement.dataset.accent = "blue";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <PhoneApp />
  </StrictMode>,
);
