import { officeBridge } from "@/api/officeBridge";
import { useEffect, useState } from "react";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/layout/PageHeader";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import type {
  DatabaseVerification,
  OfficeConnection,
  OfficeServerInfo,
  OfficeSyncStatus,
} from "@/types";
import { formatDateTime, formatMoney } from "@/lib/formatters";

const readableSize = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${Math.round(bytes / 1024 / 1024)} MB`;
const readableMoney = formatMoney;

export function DatabaseToolsPage({
  connection,
  isAdministrator,
}: {
  connection: OfficeConnection;
  isAdministrator: boolean;
}) {
  const [working, setWorking] = useState<"backup" | "export" | "verify" | "restore" | null>(
    null,
  );
  const [verification, setVerification] = useState<DatabaseVerification | null>(
    null,
  );
  const [server, setServer] = useState<OfficeServerInfo | null>(null);
  const [serverWorking, setServerWorking] = useState(false);
  const [firewallWorking, setFirewallWorking] = useState(false);
  const [autoStart, setAutoStart] = useState(false);
  const [backupDirectory, setBackupDirectory] = useState("");
  const [syncStatus, setSyncStatus] = useState<OfficeSyncStatus | null>(null);
  const isRemoteConnection = connection.mode === "remote";
  const isWindows = /Windows/i.test(navigator.userAgent);

  useEffect(() => {
    let active = true;
    const load = () => {
      void officeBridge.sync
        .status()
        .then((status) => {
          if (active) setSyncStatus(status);
        })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 3000);
    const unsubscribe = officeBridge.sync.onStatusChanged((status) => {
      if (active) setSyncStatus(status);
    });
    return () => {
      active = false;
      window.clearInterval(timer);
      unsubscribe();
    };
  }, [connection.mode]);

  useEffect(() => {
    void officeBridge.database
      .backupDirectory()
      .then((result) => setBackupDirectory(result.directory))
      .catch((error) => {
        setBackupDirectory("Backup folder unavailable");
        toast.error(
          error instanceof Error ? error.message : "Could not load backup folder",
        );
      });
    if (connection.mode === "local" && isAdministrator) {
      void officeBridge.server
        .status()
        .then(setServer)
        .catch(() => setServer(null));
      void officeBridge.server
        .getAutostart()
        .then(setAutoStart)
        .catch(() => setAutoStart(false));
    } else {
      setServer(null);
      setAutoStart(false);
    }
  }, [connection.mode, isAdministrator]);

  async function changeAutoStart(enabled: boolean) {
    setServerWorking(true);
    try {
      setAutoStart(await officeBridge.server.setAutostart(enabled));
      if (enabled) setServer(await officeBridge.server.status());
      toast.success(
        enabled
          ? "Host will start when this Windows user signs in"
          : "Automatic host startup disabled; current sharing remains active",
      );
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not update host startup setting",
      );
    } finally {
      setServerWorking(false);
    }
  }

  async function run<T>(
    action: "backup" | "export" | "verify" | "restore",
    task: () => Promise<T>,
    done: (result: T) => void,
  ) {
    setWorking(action);
    try {
      done(await task());
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : `Could not ${action} database`,
      );
    } finally {
      setWorking(null);
    }
  }

  return (
    <section className="flex flex-col gap-4">
      <PageHeader title="Database Tools" description="Back up, verify, and manage the office database." />
      <Card>
        <CardHeader>
          <Mdl2Icon name="sync" className="mb-1 size-5 text-primary" />
          <CardTitle className="text-base">Live synchronization</CardTitle>
          <CardDescription>
            {isRemoteConnection
              ? "Changes from the office host arrive automatically. This connection also reconciles periodically."
              : "Connected client windows receive database change notifications automatically."}
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">Status:</span>
            <Badge variant={syncStatus?.connected ? "default" : "secondary"}>
              {syncStatus?.state === "hosting"
                ? "Hosting shared office"
                : syncStatus?.state === "connected"
                  ? "Connected and synced"
                  : syncStatus?.state === "reconnecting"
                    ? "Reconnecting"
                    : syncStatus?.state === "connecting"
                      ? "Connecting"
                      : syncStatus?.state === "offline"
                        ? "Offline · using retained copy"
                        : syncStatus?.state === "auth_required"
                          ? "Sign-in expired · using retained copy"
                          : syncStatus?.state === "signed_out"
                            ? "Signed out"
                            : syncStatus?.state === "local"
                              ? "Local office data"
                              : "Checking…"}
            </Badge>
          </div>
          <p>
            Last synchronization:{" "}
            {syncStatus?.lastSyncedAt
              ? new Date(syncStatus.lastSyncedAt).toLocaleString()
              : "No changes synchronized yet"}
          </p>
          <p>Revision: {syncStatus?.revision ?? 0}</p>
          {syncStatus?.usingCachedData && (
            <p className="text-muted-foreground">
              You are viewing the client’s retained data copy. Changes are
              paused until the live connection returns.
            </p>
          )}
          {isRemoteConnection ? (
            <p>
              Host connection:{" "}
              {syncStatus?.connected
                ? "Live updates connected"
                : syncStatus?.retryInMs
                  ? `Retrying in ${Math.max(1, Math.round(syncStatus.retryInMs / 1000))} seconds`
                  : "Waiting for live updates"}
            </p>
          ) : (
            <>
              <p>
                Connected clients:{" "}
                {syncStatus?.host?.connectedClients ?? 0}
              </p>
              <p>
                Last change source:{" "}
                {syncStatus?.host?.lastChangeChannel ?? "None yet"}
              </p>
            </>
          )}
          {syncStatus?.lastError && (
            <p role="status" className="text-destructive">
              Sync issue: {syncStatus.lastError}
            </p>
          )}
        </CardContent>
      </Card>
      {connection.mode === "remote" ? (
        <Card>
          <CardHeader>
            <Mdl2Icon name="wifi" className="mb-1 size-5 text-primary" />
            <CardTitle className="text-base">
              Connected to shared office
            </CardTitle>
            <CardDescription>
              Records and permissions are served by the office host.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <p>
              Server:{" "}
              <code className="rounded bg-muted px-1">{connection.url}</code>
            </p>
            <p className="text-muted-foreground">
              Backups and verification run on the office host computer and use
              the signed-in operator’s audit name. Backup files are saved on
              the host. Changing or opening the host backup folder, exporting
              data, and restoring the database remain host administrator
              actions.
            </p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <Mdl2Icon name="server" className="mb-1 size-5 text-primary" />
            <CardTitle className="text-base">
              Share this office database
            </CardTitle>
            <CardDescription>
              This computer remains the one authoritative database host.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <p className="text-sm text-muted-foreground">
              Keep this PC running while other operators use the app. Closing
              its window now minimizes it to the notification area while sharing
              is active. Start the server only on a trusted office network;
              outside-office access needs a private VPN.
            </p>
            {server ? (
              <div className="grid gap-3 rounded-md border bg-muted/30 p-4 text-sm">
                <div>
                  <p className="font-medium">
                    Give one HTTPS address to each client
                  </p>
                  {server.urls.length ? (
                    server.urls.map((url) => (
                      <p key={url}>
                        <code className="break-all">{url}</code>
                      </p>
                    ))
                  ) : (
                    <p className="text-muted-foreground">
                      No LAN address was detected. Check this PC’s network
                      connection.
                    </p>
                  )}
                </div>
                <div>
                  <p className="font-medium">
                    Trusted certificate fingerprint (SHA-256)
                  </p>
                  <code className="break-all text-xs">
                    {server.fingerprint}
                  </code>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Share this fingerprint through a separate trusted channel so
                    clients can verify they reached this PC.
                  </p>
                </div>
                <p className="text-xs text-muted-foreground">
                  For each operator device, first issue a credential from User
                  Rights and share the JSON file and one-time passphrase
                  separately. On the client, import the credential before
                  entering this address and fingerprint. Then the operator signs
                  in with their own account.
                </p>
                <div>
                  <Button
                    variant="outline"
                    disabled={serverWorking || !isAdministrator}
                    onClick={() => {
                      setServerWorking(true);
                      void officeBridge.server
                        .stop()
                        .then(() => setServer(null))
                        .catch((error) =>
                          toast.error(
                            error instanceof Error
                              ? error.message
                              : "Could not stop office server",
                          ),
                        )
                        .finally(() => setServerWorking(false));
                    }}
                  >
                    <Mdl2Icon name="stop" data-icon="inline-start" />
                    Stop shared access
                  </Button>
                </div>
              </div>
            ) : (
              <Button
                disabled={!isAdministrator || serverWorking}
                onClick={() => {
                  setServerWorking(true);
                  void officeBridge.server
                    .start()
                    .then(setServer)
                    .catch((error) =>
                      toast.error(
                        error instanceof Error
                          ? error.message
                          : "Could not start office server",
                      ),
                    )
                    .finally(() => setServerWorking(false));
                }}
              >
                <Mdl2Icon name="wifi" data-icon="inline-start" />
                {serverWorking ? "Starting…" : "Start shared office server"}
              </Button>
            )}
            {isAdministrator && (
              <label className="flex items-start gap-3 rounded-md border p-3 text-sm">
                <input
                  className="mt-1 size-4 accent-primary"
                  type="checkbox"
                  checked={autoStart}
                  disabled={serverWorking || (!server && !autoStart)}
                  onChange={(event) =>
                    void changeAutoStart(event.target.checked)
                  }
                />
                <span>
                  <span className="font-medium">
                    Start host when I sign in to Windows
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    Keeps sharing available after reboot, but only while this PC
                    is on, this Windows account is signed in, and the app can
                    reach the network. Disabling this does not stop an already
                    running server.
                  </span>
                </span>
              </label>
            )}
            {!isAdministrator && (
              <p className="text-xs text-muted-foreground">
                An administrator must start or stop shared access.
              </p>
            )}
            {isWindows && isAdministrator && (
              <div className="grid gap-2 rounded-md border p-3 text-xs text-muted-foreground">
                <p>
                  Other computers cannot connect and see{" "}
                  <q>connection timed out</q>? Confirm the server is running,
                  the client uses the LAN address shown above, and inbound TCP
                  port 48391 is allowed in Windows Firewall.
                </p>
                <Button
                  variant="outline"
                  size="sm"
                  className="w-fit"
                  disabled={firewallWorking}
                  onClick={() => {
                    setFirewallWorking(true);
                    void officeBridge.server
                      .allowFirewall()
                      .then((message) => toast.success(message))
                      .catch((error) =>
                        toast.error(
                          error instanceof Error
                            ? error.message
                            : "Could not add the Windows Firewall rule",
                        ),
                      )
                      .finally(() => setFirewallWorking(false));
                  }}
                >
                  <Mdl2Icon name="shield" data-icon="inline-start" />
                  {firewallWorking
                    ? "Waiting for permission…"
                    : "Allow through Windows Firewall"}
                </Button>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      <div>
        <div className="mb-3">
          <h2 className="text-sm font-semibold">Database actions</h2>
          <p className="text-sm text-muted-foreground">
            Back up, restore, export, or check the database.
          </p>
        </div>
        <div className="grid items-stretch gap-4 lg:grid-cols-2">
        <Card className="order-1">
          <CardHeader>
            <Mdl2Icon name="archive" className="mb-1 size-5 text-primary" />
            <CardTitle className="text-base">Create a backup</CardTitle>
            <CardDescription>
              Writes a consistent SQLite snapshot while the app is open.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex h-full flex-col gap-3">
            <p className="break-all rounded-md bg-muted px-3 py-2 text-sm text-muted-foreground">
              {backupDirectory || "Loading backup folder…"}
            </p>
            <p className="text-xs text-muted-foreground">
              Choose a folder on a drive with enough free space. For recovery,
              keep another copy on a separate drive.
            </p>
            <div className="mt-auto flex flex-wrap gap-2">
              <Button
                disabled={working !== null}
                onClick={() =>
                  void run(
                    "backup",
                    () => officeBridge.database.backup(),
                    (result) =>
                      toast.success(
                        `Backup created · ${readableSize(result.bytes)} · ${result.path}`,
                      ),
                  )
                }
              >
                <Mdl2Icon name="archive" data-icon="inline-start" />
                {working === "backup"
                  ? "Creating backup…"
                  : "Create backup now"}
              </Button>
              <Button
                variant="outline"
                disabled={
                  working !== null || isRemoteConnection || !isAdministrator
                }
                onClick={() =>
                  void officeBridge.database
                    .chooseBackupDirectory()
                    .then((result) => {
                      if (!result.canceled) {
                        setBackupDirectory(result.directory);
                        toast.success("Backup folder updated");
                      }
                    })
                    .catch((error) =>
                      toast.error(
                        error instanceof Error
                          ? error.message
                          : "Could not choose backup folder",
                      ),
                    )
                }
              >
                <Mdl2Icon name="folder" data-icon="inline-start" />
                Choose folder
              </Button>
              <Button
                variant="outline"
                disabled={
                  working !== null || isRemoteConnection || !isAdministrator
                }
                onClick={() =>
                  void officeBridge.database
                    .openBackups()
                    .catch((error) =>
                      toast.error(
                        error instanceof Error
                          ? error.message
                          : "Could not open backup folder",
                      ),
                    )
                }
              >
                <Mdl2Icon name="folder" data-icon="inline-start" />
                Open folder
              </Button>
            </div>
          </CardContent>
        </Card>
        <Card className="order-3 lg:order-2">
          <CardHeader>
            <Mdl2Icon name="download" className="mb-1 size-5 text-primary" />
            <CardTitle className="text-base">Data export, not a full backup</CardTitle>
            <CardDescription>
              Save portable JSON records to a location you choose.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex h-full flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              Includes company, accounts, inventory, transactions, and audit
              records. Password hashes and user credentials are excluded. This
              export is not a restorable database backup.
            </p>
            <Button
              className="mt-auto self-start"
              variant="outline"
              disabled={
                working !== null || isRemoteConnection || !isAdministrator
              }
              onClick={() =>
                void run(
                  "export",
                  () => officeBridge.database.exportData(),
                  (result) => {
                    if (!result.canceled)
                      toast.success(`Data export saved · ${result.path}`);
                  },
                )
              }
            >
              <Mdl2Icon name="download" data-icon="inline-start" />
              {working === "export" ? "Exporting…" : "Export data as JSON"}
            </Button>
          </CardContent>
        </Card>
        {connection.mode === "local" && isAdministrator && (
          <Card className="order-2 lg:order-3">
            <CardHeader>
              <Mdl2Icon name="archive" className="mb-1 size-5 text-primary" />
              <CardTitle className="text-base">Restore database</CardTitle>
              <CardDescription>
                Replace this host’s database from a validated SQLite backup.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex h-full flex-col gap-3">
              <p className="text-sm text-muted-foreground">
                Restore pauses shared access and creates a safety backup of the
                current database first. Only run this on the office host.
              </p>
              <p className="rounded-md border border-destructive/20 bg-destructive/5 p-3 text-xs text-muted-foreground">
                The selected file replaces the current database. A safety backup is created before replacement.
              </p>
              <Button
                className="mt-auto self-start"
                variant="destructive"
                disabled={working !== null}
                onClick={() =>
                  void run(
                    "restore",
                    () => officeBridge.database.restore(),
                    (result) => {
                      if (!result.canceled) toast.success(`Database restored · safety backup saved at ${result.safetyBackupPath}`);
                    },
                  )
                }
              >
                <Mdl2Icon name="refresh" data-icon="inline-start" className={working === "restore" ? "animate-spin" : ""} />
                {working === "restore" ? "Restoring database…" : "Choose backup and restore"}
              </Button>
            </CardContent>
          </Card>
        )}
        <Card className="order-4">
          <CardHeader>
            <Mdl2Icon name="shield" className="mb-1 size-5 text-primary" />
            <CardTitle className="text-base">Verify database</CardTitle>
            <CardDescription>
              Checks SQLite integrity and foreign-key references.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex h-full flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              This is a diagnostic check, not a repair operation. Make a backup
              first if you suspect damage.
            </p>
            <Button
              className="mt-auto self-start"
              variant="outline"
              disabled={working !== null}
              onClick={() =>
                void run(
                  "verify",
                  () => officeBridge.database.verify(),
                  (result) => {
                    setVerification(result);
                    toast[result.ok ? "success" : "error"](
                      result.ok
                        ? "Database checks passed"
                        : "Database verification found issues",
                    );
                  },
                )
              }
            >
              <Mdl2Icon
                name="refresh"
                data-icon="inline-start"
                className={working === "verify" ? "animate-spin" : ""}
              />
              {working === "verify" ? "Checking…" : "Verify database now"}
            </Button>
          </CardContent>
        </Card>
        </div>
      </div>
      {verification && (
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle className="text-base">Latest verification</CardTitle>
              <Badge variant={verification.ok ? "secondary" : "destructive"}>
                {verification.ok ? "Passed" : "Issues found"}
              </Badge>
            </div>
            <CardDescription>
              Checked {formatDateTime(verification.checkedAt)}. No
              data is changed by verification.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-2 text-sm font-medium">SQLite integrity</p>
              {verification.integrity.map((line, index) => (
                <p
                  key={index}
                  className="flex items-center gap-2 text-sm text-muted-foreground"
                >
                  <Mdl2Icon name="checkCircle" className="size-4" />
                  {line}
                </p>
              ))}
              <p className="mt-3 text-sm text-muted-foreground">
                {verification.openingBalanceCheck ? (
                  <>
                    Opening balances: {Math.abs(verification.openingBalanceCheck.difference) <= 1e-8 ? "debits equal credits" : `difference ${verification.openingBalanceCheck.difference > 0 ? "Dr" : "Cr"} ${readableMoney(Math.abs(verification.openingBalanceCheck.difference))}`} · Debits {readableMoney(verification.openingBalanceCheck.debits)} · Credits {readableMoney(verification.openingBalanceCheck.credits)}
                  </>
                ) : (
                  "Opening balance check is unavailable from this database host version."
                )}
              </p>
            </div>
            <div>
              <p className="mb-2 text-sm font-medium">Tables and records</p>
              <div className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm text-muted-foreground">
                {Object.entries(verification.tableCounts).map(
                  ([table, count]) => (
                    <div key={table} className="contents">
                      <span>{table.replaceAll("_", " ")}</span>
                      <span className="text-right tabular-nums">{count}</span>
                    </div>
                  ),
                )}
              </div>
            </div>
            {verification.foreignKeyViolations.length > 0 && (
              <div className="sm:col-span-2">
                <p className="mb-2 text-sm font-medium text-destructive">
                  Foreign-key violations
                </p>
                <pre className="overflow-x-auto rounded-md bg-muted p-3 text-xs">
                  {JSON.stringify(verification.foreignKeyViolations, null, 2)}
                </pre>
              </div>
            )}
          </CardContent>
        </Card>
      )}
      <p className="text-xs text-muted-foreground">
        The database remains on the host PC. Remote operators connect through
        encrypted HTTPS and the host checks their permissions for each
        operation. This is not a cloud service and does not provide conflict
        merging. Keep regular backups and do not expose the host directly to the
        public internet.
      </p>
    </section>
  );
}
