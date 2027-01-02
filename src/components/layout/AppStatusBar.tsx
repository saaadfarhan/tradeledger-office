import type { OfficeConnection, OfficeSyncStatus } from "@/types";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";

function formatSyncClock(timestamp: number | null | undefined) {
  if (!timestamp) return null;
  return new Date(timestamp).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

export function AppStatusBar({
  connection,
  username,
  busy,
  syncStatus,
  syncError,
  onSyncNow,
}: {
  connection: OfficeConnection;
  username: string;
  busy: boolean;
  syncStatus: OfficeSyncStatus | null;
  syncError: string | null;
  onSyncNow: () => void;
}) {
  const remote = connection.mode === "remote";
  const connectionLabel = remote ? "Shared office" : "Local office data";
  const statusState = syncStatus?.state ?? (remote ? "connecting" : "local");
  const problem = syncError ?? syncStatus?.lastError ?? null;
  const lastSync = formatSyncClock(syncStatus?.lastSyncedAt);
  const clients = syncStatus?.host?.connectedClients ?? 0;
  const revision = syncStatus?.revision ?? 0;
  const hosting = !remote && Boolean(syncStatus?.hosting);

  let indicatorClass = "bg-muted-foreground/50";
  let label = "Up to date";
  let detail = connectionLabel;
  let alertText: string | null = null;

  if (busy) {
    indicatorClass = "bg-chart-4/75";
    label = "Refreshing…";
  } else if (remote && statusState === "offline") {
    indicatorClass = "bg-chart-4/75";
    label = lastSync
      ? `Offline · retained copy ${lastSync}`
      : "Offline · retained copy";
    alertText = problem;
  } else if (remote && statusState === "auth_required") {
    indicatorClass = "bg-destructive";
    label = "Sign-in expired · retained copy";
    alertText = problem;
  } else if (
    problem &&
    (!remote || (statusState !== "reconnecting" && statusState !== "signed_out"))
  ) {
    indicatorClass = "bg-destructive";
    label = remote ? "Sync issue" : "Refresh failed";
    alertText = problem;
  } else if (remote) {
    if (statusState === "connected") {
      indicatorClass = "bg-emerald-500";
      label = lastSync ? `Synced · ${lastSync}` : "Synced";
    } else if (statusState === "reconnecting") {
      indicatorClass = "bg-chart-4/75";
      label = syncStatus?.usingCachedData
        ? "Reconnecting · retained copy"
        : "Reconnecting…";
      alertText = problem;
    } else if (statusState === "connecting") {
      indicatorClass = "bg-chart-4/75";
      label = "Connecting…";
    } else if (statusState === "signed_out") {
      label = "Signed out";
    } else {
      label = "Checking sync…";
    }
  } else if (hosting) {
    indicatorClass = "bg-emerald-500";
    label = `Hosting · ${clients} ${clients === 1 ? "client" : "clients"}`;
  }

  if (remote) {
    const parts = [
      connection.url ? `Shared office at ${connection.url}` : "Shared office",
      lastSync ? `Last sync ${lastSync}` : null,
      syncStatus?.usingCachedData ? "Using retained data copy" : null,
      statusState === "reconnecting" && syncStatus?.retryInMs
        ? `Retrying in ${Math.max(1, Math.round(syncStatus.retryInMs / 1000))}s`
        : null,
      revision ? `Revision ${revision}` : null,
      problem,
      "Click to refresh now",
    ].filter(Boolean);
    detail = parts.join(" · ");
  } else if (hosting) {
    const parts = [
      syncStatus?.host?.urls.length
        ? `Hosting at ${syncStatus.host.urls.join(", ")}`
        : "Hosting shared office",
      `${clients} ${clients === 1 ? "client" : "clients"} connected`,
      `Revision ${revision}`,
      syncStatus?.host?.lastChangeChannel
        ? `Last change ${syncStatus.host.lastChangeChannel}`
        : null,
      problem,
      "Click to refresh now",
    ].filter(Boolean);
    detail = parts.join(" · ");
  } else {
    detail = [connectionLabel, problem, "Click to refresh now"]
      .filter(Boolean)
      .join(" · ");
  }

  return (
    <footer
      aria-label="Application status"
      className="flex min-h-8 shrink-0 items-center justify-between gap-3 border-t border-border/60 bg-canvas px-3 py-1 text-xs text-muted-foreground"
    >
      <div className="flex min-w-0 items-center gap-3">
        <button
          type="button"
          onClick={onSyncNow}
          disabled={busy}
          title={detail}
          aria-label={`${label}. Click to refresh now.`}
          className="inline-flex min-w-0 max-w-72 shrink items-center gap-1.5 rounded-sm text-left hover:text-foreground focus-visible:outline focus-visible:outline-1 focus-visible:outline-ring disabled:cursor-wait"
        >
          <span
            aria-hidden="true"
            className={`size-1.5 shrink-0 rounded-full forced-colors:bg-[CanvasText] ${indicatorClass}`}
          />
          <span className="truncate" aria-live="polite">
            {label}
          </span>
          {alertText && (
            <span className="hidden truncate text-destructive lg:inline">
              · {alertText}
            </span>
          )}
        </button>
        <span aria-hidden="true" className="h-4 w-px shrink-0 bg-border" />
        <span
          className="inline-flex min-w-0 items-center gap-1.5"
          title={
            remote && connection.url
              ? `Using shared office at ${connection.url}`
              : connectionLabel
          }
        >
          <Mdl2Icon name={remote ? "wifi" : "desktop"} className="size-4" />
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
