// Inside Shoebox's window the UI talks to the app over Tauri's IPC; in a browser (npm run dev:mock) to the mock
// backend, which is loaded only there.

// The tokens and the base styles come first, so that every screen's own styles follow them.
import "./styles/tokens.css";
import "./styles/base.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import type { Backend } from "./api/backend";
import { tauriBackend } from "./api/tauriBackend";
import { App } from "./App";

async function chooseBackend(): Promise<Backend> {
  if ("__TAURI_INTERNALS__" in window) {
    return tauriBackend;
  }
  const { createMockBackend, mockOptionsFromSearch } = await import("./api/mock");
  return createMockBackend(mockOptionsFromSearch(window.location.search));
}

void chooseBackend().then((backend) => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <App backend={backend} />
    </StrictMode>,
  );
});
