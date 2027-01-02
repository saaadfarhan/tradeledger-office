import type { OfficeBridge } from "@/types";
import { invoke as invokeNative } from "@tauri-apps/api/core";
import { emit, listen } from "@tauri-apps/api/event";
import { recordAppZoomAction } from "@/lib/app-zoom";

type BridgeMethod = (...args: unknown[]) => unknown;

let connectionMode: "local" | "remote" | undefined;
const LOCAL_TAURI_COMMANDS = new Set([
  "connection:get", "connection:configure-remote", "connection:use-local",
  "connection:invoke-remote", "device:import-credential", "company:path-for-file",
  "app:quit", "app:can-open-devtools", "app:open-external-url", "app:menu-action",
  "auth:download-bootstrap-request", "auth:authorize-bootstrap",
  "reports:export-pdf", "reports:export-excel",
  "reports:export-csv", "theme:wallpaper",
  "database:choose-backup-directory", "database:export", "database:open-backups", "database:restore",
  "sync:status", "sync:broadcast",
]);

function rpcArguments(command: string, args?: Record<string, unknown>) {
  if (!args) return [];
  const keys: Record<string, string[]> = {
    "stock:quantity": ["itemCode", "location"],
    "reports:export-pdf": ["fileName", "landscape", "content"],
    "reports:export-excel": ["fileName", "title", "subtitle", "columns", "rows"],
    "reports:export-csv": ["fileName", "title", "subtitle", "columns", "rows"],
    "reports:run": ["name", "criteria"],
    "ids:next": ["entity"],
    "security:unlock": ["password"],
    "server:set-autostart": ["enabled"],
    "stock:opening:remove": ["id"],
    "stock:transfer:update": ["value"],
    "stock:transfer:remove": ["transferId"],
    "items:brand:usage": ["name"],
    "items:brand:rename": ["oldName", "newName"],
    "items:brand:delete": ["name"],
    "items:category:delete": ["name"],
    "items:category:rename": ["oldName", "newName"],
    "locations:remove": ["name"],
    "accounts:remove": ["code"],
    "items:remove": ["code"],
    "pendingGoods:remove": ["id"],
    "challans:remove": ["number"],
    "cheques:remove": ["number"],
    "vouchers:remove": ["number"],
    "users:remove": ["username"],
    "devices:revoke": ["deviceId"],
    "presets:remove": ["name"],
  };
  const orderedKeys = keys[command];
  if (orderedKeys) return orderedKeys.map((key) => args[key]);
  if (Object.hasOwn(args, "value")) return [args.value];
  if (command === "challans:list") return [args.kind];
  if (Object.keys(args).length === 0) return [];
  return [Object.values(args)[0]];
}

function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!isTauriRuntime()) return invokeNative<T>(command, args);
  if (LOCAL_TAURI_COMMANDS.has(command)) {
    return invokeNative<T>(command, args).then((result) => {
      if (command === "connection:get") connectionMode = (result as { mode?: "local" | "remote" }).mode ?? "local";
      if (command === "connection:configure-remote") connectionMode = "remote";
      if (command === "connection:use-local") connectionMode = "local";
      return result;
    });
  }
  const route = (mode: "local" | "remote") => mode === "remote"
    ? invokeNative<T>("connection:invoke-remote", { request: { channel: command, args: rpcArguments(command, args) } })
    : invokeNative<T>(command, args);
  if (connectionMode) return route(connectionMode);
  return invokeNative<{ mode?: "local" | "remote" }>("connection:get").then((connection) => {
    connectionMode = connection.mode ?? "local";
    return route(connectionMode);
  });
}

async function resolveConnectionMode() {
  if (!connectionMode) {
    const connection = await invokeNative<{ mode?: "local" | "remote" }>("connection:get");
    connectionMode = connection.mode ?? "local";
  }
  return connectionMode;
}

async function invokeMutation<T>(command: string, args?: Record<string, unknown>) {
  const result = await invoke<T>(command, args);
  if ((await resolveConnectionMode()) !== "remote") {
    try {
      await invokeNative("sync:broadcast");
    } catch {
      /* The local refresh below still updates this window. */
    }
  }
  await emit("sync:data-changed");
  return result;
}

function isTauriRuntime() {
  return "__TAURI_INTERNALS__" in window;
}

function makeForwarder(methodName: string): BridgeMethod {
  return (...args) => {
    if (!isTauriRuntime()) throw new Error("Tauri runtime is unavailable");
    {
      if (methodName === "app.quit") {
        return invoke<void>("app:quit");
      }
      if (methodName === "app.canOpenDevTools") {
        return invoke<boolean>("app:can-open-devtools");
      }
      if (methodName === "app.openExternalUrl") {
        return invoke<void>("app:open-external-url", { url: args[0] });
      }
      if (methodName === "app.wallpaperTheme") {
        return invoke("theme:wallpaper", {
          knownSignature: args[0] ?? null,
        });
      }
      if (methodName === "app.menuAction") {
        return invoke<void>("app:menu-action", { action: args[0] }).then(
          (result) => {
            recordAppZoomAction(args[0]);
            return result;
          },
        );
      }
      if (methodName === "company.pathForFile") {
        return invoke<string | null>("company:path-for-file");
      }
      if (methodName === "reports.exportPdf") return invoke("reports:export-pdf", { fileName: args[0], landscape: args[1], content: args[2], share: args[3] ?? false });
      if (methodName === "reports.run") return invoke("reports:run", { name: args[0], criteria: args[1] });
      if (methodName === "reports.exportCsv") return invoke("reports:export-csv", { fileName: args[0], title: args[1], subtitle: args[2], columns: args[3], rows: args[4] });
      if (methodName === "reports.exportExcel") return invoke("reports:export-excel", { fileName: args[0], title: args[1], subtitle: args[2], columns: args[3], rows: args[4] });
      if (methodName === "auth.login") return invoke("auth:login", { value: args[0] });
      if (methodName === "auth.status") return invoke("auth:status");
      if (methodName === "auth.downloadBootstrapRequest") return invoke("auth:download-bootstrap-request", { value: args[0] });
      if (methodName === "auth.authorizeBootstrap") return invoke("auth:authorize-bootstrap", { value: args[0] });
      if (methodName === "auth.setup") return invoke("auth:setup", { value: args[0] });
      if (methodName === "auth.logout") return invoke<void>("auth:logout");
      if (methodName === "security.unlockAdminTools") return invoke("security:unlock", { password: args[0] });
      if (methodName === "security.lockAdminTools") return invoke<void>("security:lock-admin-tools");
      if (methodName === "security.configureAdminToolsPassword") return invokeMutation<void>("security:configure-admin-tools-password", { value: args[0] });
      if (methodName === "device.importCredential") return invoke("device:import-credential", { value: args[0] });
      if (methodName === "connection.get") return invoke("connection:get");
      if (methodName === "connection.configureRemote") return invoke("connection:configure-remote", { value: args[0] });
      if (methodName === "connection.useLocal") return invoke("connection:use-local");
      if (methodName === "server.start") return invoke("server:start");
      if (methodName === "server.stop") return invoke<void>("server:stop");
      if (methodName === "server.status") return invoke("server:status");
      if (methodName === "server.getAutostart") return invoke<boolean>("server:get-autostart");
      if (methodName === "server.setAutostart") return invoke<boolean>("server:set-autostart", { enabled: args[0] });
      if (methodName === "server.allowFirewall") return invoke<string>("server:allow-firewall");
      if (methodName === "sync.status") return invoke("sync:status");
      if (methodName === "presets.list") {
        return invoke("presets:list");
      }
      if (methodName === "audit.list") {
        return invoke("audit:list");
      }
      if (methodName === "audit.dependencies") {
        return invoke("audit:dependencies");
      }
      if (methodName === "stock.locations") {
        return invoke<string[]>("stock:locations");
      }
      if (methodName === "stock.quantity") {
        return invoke<number>("stock:quantity", { itemCode: args[0], location: args[1] });
      }
      if (methodName === "stock.movements") {
        return invoke("stock:movements");
      }
      if (methodName === "stock.openings") {
        return invoke("stock:openings");
      }
      if (methodName === "items.attributes") {
        return invoke("items:attributes");
      }
      if (methodName === "items.categories") {
        return invoke("items:categories");
      }
      if (methodName === "items.brandUsage") {
        return invoke("items:brand:usage", { name: args[0] });
      }
      if (methodName === "users.list") {
        return invoke("users:list");
      }
      if (methodName === "users.save") return invokeMutation("users:save", { value: args[0] });
      if (methodName === "users.remove") return invokeMutation<void>("users:remove", { username: args[0] });
      if (methodName === "presets.save") return invokeMutation("presets:save", { value: args[0] });
      if (methodName === "presets.remove") return invokeMutation("presets:remove", { name: args[0] });
      if (methodName === "devices.list") {
        return invoke("devices:list");
      }
      if (methodName === "devices.create") return invokeMutation("devices:create", { value: args[0] });
      if (methodName === "devices.revoke") return invokeMutation<void>("devices:revoke", { deviceId: args[0] });
      if (methodName === "dashboard") {
        return invoke("dashboard:get");
      }
      if (methodName === "dashboard.preferences.get") return invoke("dashboard:preferences:get");
      if (methodName === "dashboard.preferences.save") return invokeMutation("dashboard:preferences:save", { value: args[0] });
      if (methodName === "company.get") {
        return invoke("company:get");
      }
      if (methodName === "ids.next") return invoke<string>("ids:next", { entity: args[0] });
      if (methodName === "company.save") return invokeMutation("company:save", { value: args[0] });
      if (methodName === "locations.save") return invoke<string>("locations:save", { value: args[0] });
      if (methodName === "locations.remove") return invokeMutation<void>("locations:remove", { name: args[0] });
      if (methodName === "stock.addOpening") return invokeMutation("stock:opening:add", { value: args[0] });
      if (methodName === "stock.updateOpening") return invokeMutation<void>("stock:opening:update", { value: args[0] });
      if (methodName === "stock.removeOpening") return invokeMutation<void>("stock:opening:remove", { id: args[0] });
      if (methodName === "stock.transfer") return invokeMutation("stock:transfer", { value: args[0] });
      if (methodName === "stock.updateTransfer") return invokeMutation<void>("stock:transfer:update", { value: args[0] });
      if (methodName === "stock.removeTransfer") return invokeMutation<void>("stock:transfer:remove", { transferId: args[0] });
      if (methodName === "company.logo") {
        return invoke("company:logo");
      }
      if (methodName === "accounts.list") return invoke("accounts:list");
      if (methodName === "accounts.save") return invokeMutation("accounts:save", { value: args[0] });
      if (methodName === "accounts.remove") return invokeMutation<void>("accounts:remove", { code: args[0] });
      if (methodName === "items.list") return invoke("items:list");
      if (methodName === "items.saveCategory") return invokeMutation("items:category:save", { value: args[0] });
      if (methodName === "items.addAttribute") return invokeMutation("items:attribute:add", { value: args[0] });
      if (methodName === "items.renameBrand") return invokeMutation("items:brand:rename", { oldName: args[0], newName: args[1] });
      if (methodName === "items.deleteBrand") return invokeMutation("items:brand:delete", { name: args[0] });
      if (methodName === "items.renameCategory") return invokeMutation("items:category:rename", { oldName: args[0], newName: args[1] });
      if (methodName === "items.deleteCategory") return invokeMutation("items:category:delete", { name: args[0] });
      if (methodName === "items.renameUnit") return invokeMutation("items:unit:rename", { oldName: args[0], newName: args[1] });
      if (methodName === "items.deleteUnit") return invokeMutation("items:unit:delete", { name: args[0] });
      if (methodName === "items.save") return invokeMutation("items:save", { value: args[0] });
      if (methodName === "items.remove") return invokeMutation<void>("items:remove", { code: args[0] });
      if (methodName === "pendingGoods.list") return invoke("pendingGoods:list");
      if (methodName === "pendingGoods.save") return invokeMutation("pendingGoods:save", { value: args[0] });
      if (methodName === "pendingGoods.remove") return invokeMutation<void>("pendingGoods:remove", { id: args[0] });
      if (methodName === "challans.list") return invoke("challans:list", { kind: args[0] });
      if (methodName === "challans.post") return invokeMutation("challans:post", { value: args[0] });
      if (methodName === "challans.update") return invokeMutation("challans:update", { value: args[0] });
      if (methodName === "challans.remove") return invokeMutation<void>("challans:remove", { number: args[0] });
      if (methodName === "cheques.list") return invoke("cheques:list");
      if (methodName === "cheques.save") return invokeMutation("cheques:save", { value: args[0] });
      if (methodName === "cheques.remove") return invokeMutation<void>("cheques:remove", { number: args[0] });
      if (methodName === "vouchers.list") return invoke("vouchers:list");
      if (methodName === "vouchers.save") return invokeMutation("vouchers:save", { value: args[0] });
      if (methodName === "vouchers.remove") return invokeMutation<void>("vouchers:remove", { number: args[0] });
      if (methodName === "database.backup") return invoke("database:backup");
      if (methodName === "database.chooseBackupDirectory") return invoke("database:choose-backup-directory");
      if (methodName === "database.exportData") return invoke("database:export");
      if (methodName === "database.openBackups") return invoke<void>("database:open-backups");
      if (methodName === "database.restore") return invoke("database:restore");
      if (methodName === "database.backupDirectory") return invoke("database:backup-directory");
      if (methodName === "database.verify") return invoke("database:verify");
      throw new Error(`Tauri handler not yet implemented: ${methodName}`);
    }
  };
}

const namespaces = [
  "auth",
  "sync",
  "app",
  "connection",
  "device",
  "security",
  "server",
  "users",
  "presets",
  "devices",
  "audit",
  "database",
  "reports",
  "ids",
  "company",
  "accounts",
  "items",
  "pendingGoods",
  "challans",
  "cheques",
  "vouchers",
  "stock",
  "locations",
] as const;

const namespaceSet = new Set<string>(namespaces);

function makeDashboardBridge() {
  return new Proxy(makeForwarder("dashboard"), {
    get(target, property, receiver) {
      if (property === "preferences") return makeNamespace("dashboard.preferences");
      return Reflect.get(target, property, receiver);
    },
  });
}

function makeNamespace(namespace: string) {
  return new Proxy(
    {} as Record<string, BridgeMethod>,
    {
      get(_target, property) {
        if (typeof property !== "string") return undefined;
        const eventMethod = `${namespace}.${property}`;
        const eventNames: Record<string, string> = {
          "auth.onSessionExpired": "auth:session-expired",
          "sync.onDataChanged": "sync:data-changed",
          "sync.onStatusChanged": "sync:status-changed",
          "app.onScreenshotDownloadComplete": "app:screenshot-download-complete",
        };
        if (isTauriRuntime() && Object.hasOwn(eventNames, eventMethod)) {
          return (callback: (event?: any) => void) => {
            let active = true;
            let unlisten: (() => void) | undefined;
            const eventName = eventNames[eventMethod];
            void listen(eventName, (event) => { if (active) callback(event.payload); }).then((dispose) => { if (active) unlisten = dispose; else dispose(); });
            return () => { active = false; unlisten?.(); };
          };
        }
        return makeForwarder(`${namespace}.${property}`);
      },
    },
  );
}

/**
 * Typed command bridge for the Tauri runtime.
 */
export const officeBridge = new Proxy({} as OfficeBridge, {
  get(_target, property) {
    if (typeof property !== "string") return undefined;
    if (property === "dashboard") return makeDashboardBridge();
    if (namespaceSet.has(property)) return makeNamespace(property);
    return makeForwarder(property);
  },
});
