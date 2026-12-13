import React from "react";
import ReactDOM from "react-dom/client";
import { App } from "./app/App";
import { RendererErrorBoundary } from "./app/RendererErrorBoundary";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  applyTheme,
  readContrastMode,
  readThemeMode,
} from "@/lib/theme";
import "./index.css";

applyTheme(readThemeMode(), readContrastMode());

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <RendererErrorBoundary>
      <TooltipProvider delay={500}>
        <App />
      </TooltipProvider>
    </RendererErrorBoundary>
  </React.StrictMode>,
);
