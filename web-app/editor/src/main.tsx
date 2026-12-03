import { StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";

import App from "./App";
import "./home.css";

const app = (
  <StrictMode>
    <App />
  </StrictMode>
);
const root = document.getElementById("root")!;
if (root.dataset.prerendered === "home") hydrateRoot(root, app);
else createRoot(root).render(app);

// The service worker receives files shared to the installed app and, in the installed app
// only, keeps the files it needs offline (see web-app/sw.js, web ADR 0026).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Sharing to the app needs it; every tool still works without it.
    });
    if (window.matchMedia("(display-mode: standalone)").matches) {
      const keepOffline = () =>
        navigator.serviceWorker.ready.then((registration) => registration.active?.postMessage({ type: "keep-offline" }));
      void keepOffline();
      // After a deploy the new worker takes over; it keeps the new build's files.
      navigator.serviceWorker.addEventListener("controllerchange", () => void keepOffline());
      void navigator.storage?.persist?.().catch(() => false);
    }
  });
}
