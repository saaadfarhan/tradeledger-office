import type { OfficeConnection } from "@/types";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";

export function AppStatusBar({
  connection,
  username,
  busy,
}: {
  connection: OfficeConnection;
  username: string;
  busy: boolean;
}) {
  const remote = connection.mode === "remote";
  const connectionLabel = remote
    ? "Shared office"
    : "Local office data";
  const connectionDetail =
    remote && connection.url
      ? `Using shared office at ${connection.url}`
      : connectionLabel;

  return (
    <footer
      aria-label="Application status"
      className="flex min-h-8 shrink-0 items-center justify-between gap-3 border-t border-border bg-card px-3 py-1 text-xs text-muted-foreground"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-foreground" aria-live="polite">
          <span
            aria-hidden="true"
            className={`size-2 shrink-0 rounded-full ring-2 forced-colors:bg-[CanvasText] ${busy ? "animate-pulse bg-chart-4 ring-chart-4/20" : "bg-chart-3 ring-chart-3/20"}`}
          />
          {busy ? "Refreshing…" : "Up to date"}
        </span>
        <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
        <span
          className="inline-flex min-w-0 items-center gap-1.5"
          title={connectionDetail}
        >
          <Mdl2Icon
            name={remote ? "wifi" : "desktop"}
            className="size-4"
          />
          <span className="truncate">{connectionLabel}</span>
        </span>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        <span
          className="hidden max-w-40 items-center gap-1.5 sm:inline-flex"
          title={`Signed in as ${username}`}
        >
          <span className="truncate">{username}</span>
        </span>
      </div>
    </footer>
  );
}
