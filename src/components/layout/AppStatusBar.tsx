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
      className="flex min-h-8 shrink-0 items-center justify-between gap-3 border-t border-border/60 bg-canvas px-3 py-1 text-xs text-muted-foreground"
    >
      <div className="flex min-w-0 items-center gap-3">
        <span className="inline-flex shrink-0 items-center gap-1.5" aria-live="polite">
          <span
            aria-hidden="true"
            className={`size-1.5 shrink-0 rounded-full forced-colors:bg-[CanvasText] ${busy ? "bg-chart-4/75" : "bg-muted-foreground/50"}`}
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
