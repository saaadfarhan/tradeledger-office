import { officeBridge } from "@/api/officeBridge";
import { useEffect, useState } from "react";
import { Mdl2Icon } from "@/components/ui/mdl2-icon";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldGroup, FieldLegend, FieldSet } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type {
  AuditEvent,
  DataDependency,
  AuthorizedDevice,
  OfficeUser,
  UserPermissionPreset,
} from "@/types";
import { ConfirmActionDialog } from "@/components/feedback/ConfirmActionDialog";
import { FormSectionHeading } from "@/components/forms/FormSectionHeading";
import { pageNames, permissionPageNames, permissionPages, type Page } from "@/app/navigation";
import { Field, FormSelect } from "@/components/forms/Fields";
import { PageHeader } from "@/components/layout/PageHeader";
import { formatDate, formatDateTime } from "@/lib/formatters";
import { BulkDeleteDialog, TableSelectionToolbar, toggleRowSelectionFromClick, useRowSelection, useTableActionShortcuts } from "@/components/tables/RowSelection";

type PermissionPageGroup = {
  permission: string;
  pages: typeof permissionPages;
};

function groupPermissionPages(
  pages: typeof permissionPages,
): PermissionPageGroup[] {
  const groups: PermissionPageGroup[] = [];
  for (const page of pages) {
    const permission = permissionPageNames[page];
    const group = groups.find((entry) => entry.permission === permission);
    if (group) group.pages.push(page);
    else groups.push({ permission, pages: [page] });
  }
  return groups;
}

const userPermissionGroups = groupPermissionPages(
  permissionPages.filter((page) => page !== "database"),
);
const adminOnlyPermissionPages = new Set<Page>(["company", "users", "database"]);
const adminOnlyPresetPermissions = new Set(
  [...adminOnlyPermissionPages].map((page) => permissionPageNames[page]),
);
const presetPermissionGroups = groupPermissionPages(
  permissionPages.filter((page) => !adminOnlyPermissionPages.has(page)),
);
const defaultPresetPermissions = presetPermissionGroups.map(({ permission }) => permission);
const filterPresetPermissions = (permissions: string[]) =>
  permissions.filter((permission) => !adminOnlyPresetPermissions.has(permission));

export function UserRightsPage({
  currentUsername,
  isAdministrator,
  users,
  onRefresh,
  onSave,
  onDelete,
}: {
  currentUsername: string;
  isAdministrator: boolean;
  users: OfficeUser[];
  onRefresh: () => void;
  onSave: (value: {
    username: string;
    password: string;
    permissions: string[];
    macAddress: string;
  }) => Promise<void>;
  onDelete: (username: string) => Promise<void>;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [macAddress, setMacAddress] = useState("");
  const [permissions, setPermissions] = useState<string[]>([]);
  const [activePreset, setActivePreset] = useState("");
  const [editing, setEditing] = useState(false);
  const [sheetOpen, setDialogOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deleteUserOpen, setDeleteUserOpen] = useState(false);
  const [deleteUserNames, setDeleteUserNames] = useState<string[]>([]);
  const [devices, setDevices] = useState<AuthorizedDevice[]>([]);
  const [deviceUser, setDeviceUser] = useState("");
  const [deviceName, setDeviceName] = useState("");
  const [issuingDevice, setIssuingDevice] = useState(false);
  const [issuedPassphrase, setIssuedPassphrase] = useState("");
  const [presets, setPresets] = useState<UserPermissionPreset[]>([]);
  const [activeTab, setActiveTab] = useState("users");
  const [presetDialogOpen, setPresetDialogOpen] = useState(false);
  const [presetEditingName, setPresetEditingName] = useState("");
  const [presetName, setPresetName] = useState("");
  const [presetDescription, setPresetDescription] = useState("");
  const [presetPermissions, setPresetPermissions] = useState<string[]>([]);
  const [presetToDelete, setPresetToDelete] = useState("");
  useEffect(() => {
    if (isAdministrator)
      void officeBridge.devices
        .list()
        .then(setDevices)
        .catch((error) =>
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not load authorized devices",
          ),
        );
  }, [isAdministrator]);
  useEffect(() => {
    if (isAdministrator)
      void officeBridge.presets
        .list()
        .then(setPresets)
        .catch((error) =>
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not load permission presets",
          ),
        );
  }, [isAdministrator]);
  useEffect(() => {
    if (!isAdministrator) return;
    return officeBridge.sync.onDataChanged(() => {
      void officeBridge.devices
        .list()
        .then(setDevices)
        .catch((error) =>
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not refresh authorized devices",
          ),
        );
      void officeBridge.presets
        .list()
        .then(setPresets)
        .catch((error) =>
          toast.error(
            error instanceof Error
              ? error.message
              : "Could not refresh permission presets",
          ),
        );
    });
  }, [isAdministrator]);
  const selectUser = (user: OfficeUser) => {
    if (!isAdministrator) return;
    setUsername(user.username);
    setPassword("");
    setMacAddress(user.macAddress || "");
    setPermissions(user.permissions);
    setActivePreset("");
    setEditing(true);
    setDialogOpen(true);
  };
  const selectableUserNames = users.filter((user) => user.username !== currentUsername).map((user) => user.username);
  const { selectedIds: selectedUserNames, setSelectedIds: setSelectedUserNames, toggle: toggleUser, toggleAll: toggleAllUsers } = useRowSelection(selectableUserNames);
  useTableActionShortcuts(selectedUserNames, (selected) => {
    const user = users.find((entry) => entry.username === selected);
    if (user) selectUser(user);
  }, setDeleteUserNames);
  const newUser = () => {
    if (!isAdministrator) return;
    setUsername("");
    setPassword("");
    setMacAddress("");
    setPermissions([]);
    setActivePreset("");
    setEditing(false);
    setDialogOpen(true);
  };
  async function save(event: React.SubmitEvent) {
    event.preventDefault();
    if (!isAdministrator) return;
    setSaving(true);
    try {
      await onSave({ username, password, permissions, macAddress });
      setDialogOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not save user",
      );
    } finally {
      setSaving(false);
    }
  }
  async function remove() {
    if (!isAdministrator) return;
    try {
      await onDelete(username);
      setDialogOpen(false);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not delete user",
      );
    }
  }
  async function issueDevice(event: React.FormEvent) {
    event.preventDefault();
    if (!isAdministrator) return;
    if (!deviceUser) {
      toast.error("Select a user account");
      document.getElementById("device-user")?.focus();
      return;
    }
    if (!deviceName.trim()) return;
    setIssuingDevice(true);
    let credentialIssued = false;
    try {
      const issued = await officeBridge.devices.create({
        username: deviceUser,
        name: deviceName.trim(),
      });
      credentialIssued = true;
      setIssuedPassphrase(issued.passphrase);
      const file = new Blob([JSON.stringify(issued.bundle, null, 2)], {
        type: "application/json",
      });
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = `tradeledger-device-${issued.device.deviceId}.json`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      setDeviceName("");
      toast.success(
        "Device credential issued. Give its file and one-time passphrase to the user through separate trusted channels.",
      );
      try {
        setDevices(await officeBridge.devices.list());
      } catch (error) {
        toast.error(
          error instanceof Error
            ? `Credential issued, but device list could not refresh: ${error.message}`
            : "Credential issued, but device list could not refresh",
        );
      }
    } catch (error) {
      toast.error(
        credentialIssued
          ? error instanceof Error
            ? `Credential issued, but its file could not be downloaded: ${error.message}`
            : "Credential issued, but its file could not be downloaded"
          : error instanceof Error
            ? error.message
            : "Could not issue device credential",
      );
    } finally {
      setIssuingDevice(false);
    }
  }
  async function revokeDevice(deviceId: string) {
    try {
      await officeBridge.devices.revoke(deviceId);
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not revoke device",
      );
      return;
    }
    toast.success("Device access revoked");
    try {
      setDevices(await officeBridge.devices.list());
    } catch (error) {
      toast.error(
        error instanceof Error
          ? `Device access revoked, but device list could not refresh: ${error.message}`
          : "Device access revoked, but device list could not refresh",
      );
    }
  }
  function editPreset(preset?: UserPermissionPreset) {
    setPresetEditingName(preset?.name || "");
    setPresetName(preset?.name || "");
    setPresetDescription(preset?.description || "");
    setPresetPermissions(
      preset
        ? filterPresetPermissions(preset.permissions)
        : [...defaultPresetPermissions],
    );
    setPresetDialogOpen(true);
  }
  async function savePreset(event: React.FormEvent) {
    event.preventDefault();
    try {
      setPresets(
        await officeBridge.presets.save({
          name: presetName,
          originalName: presetEditingName || undefined,
          description: presetDescription,
          permissions: filterPresetPermissions(presetPermissions),
        }),
      );
      setPresetDialogOpen(false);
      toast.success("Permission preset saved");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not save permission preset",
      );
    }
  }
  async function deletePreset() {
    try {
      setPresets(await officeBridge.presets.remove(presetToDelete));
      setPresetToDelete("");
      toast.success("Permission preset removed");
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : "Could not remove permission preset",
      );
    }
  }
  if (!isAdministrator)
    return (
      <section className="rounded-md border bg-card p-6">
        <h1 className="text-xl font-semibold">Administrator access required</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Only an administrator can manage office users.
        </p>
      </section>
    );
  return (
    <section className="flex min-w-0 flex-col gap-4 sm:gap-4">
      <PageHeader
        title="User Rights"
        description="Manage office accounts and the pages each account may open."
        commandBar={{
          showLabels: true,
          primary: [
            {
              id: "refresh",
              label: "Refresh",
              icon: "refresh",
              onSelect: onRefresh,
            },
          ],
        }}
      />
      <Tabs value={activeTab} onValueChange={setActiveTab} className="min-w-0">
        <TabsList className="grid w-full grid-cols-3 sm:inline-flex sm:w-fit">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="presets">Permission presets</TabsTrigger>
          <TabsTrigger value="devices">Devices</TabsTrigger>
        </TabsList>
        <TabsContent value="users" className="mt-2 min-w-0">
          <Card className="min-w-0">
            <CardHeader className="flex flex-col gap-3 p-4 pb-3 sm:flex-row sm:items-center sm:justify-between sm:p-6 sm:pb-3">
              <div>
                <CardTitle className="text-base">Office users</CardTitle>
                <CardDescription>
                  Select a user to edit their account and page access.
                </CardDescription>
              </div>
              <Button data-operator-new title="New user (Ctrl+N)" size="sm" onClick={newUser}>
                <Mdl2Icon name="add" data-icon="inline-start" />
                New user
              </Button>
            </CardHeader>
            <CardContent className="p-4 pt-0 sm:p-6 sm:pt-0">
              <div className="grid gap-2 md:hidden">
                {users.map((user) => (
                  <div
                    key={user.username}
                    className="flex min-w-0 items-center justify-between gap-3 rounded-md border p-3"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {user.username}
                        {user.username === currentUsername && (
                          <Badge
                            className="ml-2 align-middle"
                            variant="secondary"
                          >
                            You
                          </Badge>
                        )}
                        {user.isAdministrator && (
                          <Badge
                            className="ml-2 align-middle"
                            variant="outline"
                          >
                            Administrator
                          </Badge>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-muted-foreground">
                        {user.permissions.length} accessible pages
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => selectUser(user)}
                    >
                      Edit
                    </Button>
                  </div>
                ))}
                {!users.length && (
                  <p className="rounded-md border p-4 text-center text-sm text-muted-foreground">
                    No users.
                  </p>
                )}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <TableSelectionToolbar count={selectedUserNames.length} onClear={() => setSelectedUserNames([])} onDelete={() => setDeleteUserNames(selectedUserNames)} />
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10"><Checkbox aria-label="Select all other users" checked={selectableUserNames.length > 0 && selectableUserNames.every((name) => selectedUserNames.includes(name))} indeterminate={selectableUserNames.some((name) => selectedUserNames.includes(name)) && !selectableUserNames.every((name) => selectedUserNames.includes(name))} onCheckedChange={(checked) => toggleAllUsers(checked)} /></TableHead>
                      <TableHead>User name</TableHead>
                      <TableHead>Accessible pages</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {users.map((user) => (
                      <TableRow key={user.username} onClick={(event) => { if (user.username !== currentUsername) toggleRowSelectionFromClick(event, () => toggleUser(user.username)); }} className={user.username !== currentUsername ? "cursor-pointer" : undefined} data-state={selectedUserNames.includes(user.username) ? "selected" : undefined}>
                        <TableCell><Checkbox aria-label={`Select user ${user.username}`} disabled={user.username === currentUsername} checked={selectedUserNames.includes(user.username)} onCheckedChange={() => toggleUser(user.username)} /></TableCell>
                        <TableCell className="font-medium">
                          {user.username}
                          {user.username === currentUsername && (
                            <Badge className="ml-2" variant="secondary">
                              You
                            </Badge>
                          )}
                          {user.isAdministrator && (
                            <Badge className="ml-2" variant="outline">
                              Administrator
                            </Badge>
                          )}
                        </TableCell>
                        <TableCell>{user.permissions.length}</TableCell>
                        <TableCell className="text-right">
                          <Button
                            size="icon-sm"
                            variant="ghost"
                            title={`Edit rights for ${user.username}`}
                            aria-label={`Edit rights for ${user.username}`}
                            onClick={() => selectUser(user)}
                          >
                            <Mdl2Icon name="edit" />
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                    {!users.length && (
                      <TableRow>
                        <TableCell
                          colSpan={4}
                          className="h-20 text-center text-muted-foreground"
                        >
                          No users.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="presets" className="mt-2 min-w-0">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between gap-3 p-4 sm:p-6">
              <div>
                <CardTitle className="text-base">Permission presets</CardTitle>
                <CardDescription>
                  Presets are shared with everyone connecting to this office.
                </CardDescription>
              </div>
              <Button data-operator-new={activeTab === "presets" ? "" : undefined} title="Add preset (Ctrl+N)" size="sm" variant="outline" onClick={() => editPreset()}>
                <Mdl2Icon name="add" data-icon="inline-start" />
                Add preset
              </Button>
            </CardHeader>
            <CardContent className="grid gap-2 p-4 pt-0 sm:grid-cols-2 sm:p-6 sm:pt-0">
              {presets.map((preset) => (
                <div
                  key={preset.name}
                  className="flex min-w-0 items-center justify-between gap-3 rounded-md border p-3"
                >
                  <div className="min-w-0">
                    <p className="font-medium">{preset.name}</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {preset.description || "No description"} ·{" "}
                      {preset.permissions.length} pages
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1 self-center">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => editPreset(preset)}
                    >
                      Edit
                    </Button>
                    <Button
                      size="icon"
                      variant="ghost"
                      aria-label={`Remove ${preset.name}`}
                      onClick={() => setPresetToDelete(preset.name)}
                    >
                      <Mdl2Icon name="delete" className="size-4" />
                    </Button>
                  </div>
                </div>
              ))}
              {!presets.length && (
                <p className="text-sm text-muted-foreground">No presets yet.</p>
              )}
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="devices" className="mt-2 min-w-0">
          <Card className="min-w-0">
            <CardHeader className="p-4 pb-3 sm:p-6 sm:pb-3">
              <CardTitle className="flex items-center gap-2 text-base">
                <Mdl2Icon name="shield" className="size-4 text-primary" />
                Authorized devices
              </CardTitle>
              <CardDescription>
                Issue a device certificate tied to one user. Revoking it blocks
                future requests immediately.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid min-w-0 gap-4 p-4 pt-0 sm:p-6 sm:pt-0">
              <form
                onSubmit={(event) => void issueDevice(event)}
                className="grid min-w-0 gap-3 rounded-md border p-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end"
              >
                <Field label="User account" id="device-user" required>
                  <FormSelect
                    id="device-user"
                    value={deviceUser}
                    onChange={setDeviceUser}
                    options={users.map((user) => ({
                      value: user.username,
                      label: user.username,
                    }))}
                    placeholder="Select user…"
                    emptyHint="No matching user accounts."
                    searchable
                    clearable={false}
                  />
                </Field>
                <Field label="Device name" id="device-name">
                  <Input
                    id="device-name"
                    required
                    maxLength={80}
                    placeholder="Saad’s laptop"
                    value={deviceName}
                    onChange={(event) => setDeviceName(event.target.value)}
                  />
                </Field>
                <Button
                  className="w-full sm:w-auto"
                  type="submit"
                  disabled={
                    issuingDevice || !users.length || Boolean(issuedPassphrase)
                  }
                >
                  <Mdl2Icon name="download" data-icon="inline-start" />
                  {issuingDevice ? "Issuing…" : "Issue credential"}
                </Button>
              </form>
              {issuedPassphrase && (
                <div className="rounded-md border border-primary/30 bg-primary/5 p-3 text-sm">
                  <p className="font-medium">
                    One-time passphrase for the downloaded file
                  </p>
                  <code className="mt-1 block select-all break-all">
                    {issuedPassphrase}
                  </code>
                  <p className="mt-1 text-xs text-muted-foreground">
                    Share the file and this passphrase through separate trusted
                    channels. Dismiss this passphrase before issuing another
                    credential. It will not be shown again.
                  </p>
                  <Button
                    className="mt-2"
                    size="sm"
                    variant="outline"
                    onClick={() => setIssuedPassphrase("")}
                  >
                    Dismiss
                  </Button>
                </div>
              )}
              <div className="grid gap-2 md:hidden">
                {devices.map((device) => (
                  <article
                    key={device.deviceId}
                    className="grid min-w-0 gap-3 rounded-md border p-3"
                  >
                    <div className="flex min-w-0 items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="wrap-break-word font-medium">
                          {device.name}
                        </p>
                        <p className="mt-1 text-sm text-muted-foreground">
                          For {device.username} · issued{" "}
                          {formatDate(device.createdAt)}
                        </p>
                      </div>
                      <Badge
                        className="shrink-0"
                        variant={device.revokedAt ? "destructive" : "secondary"}
                      >
                        {device.revokedAt ? "Revoked" : "Active"}
                      </Badge>
                    </div>
                    <code className="break-all text-xs text-muted-foreground">
                      {device.fingerprint}
                    </code>
                    {!device.revokedAt && (
                      <Button
                        className="w-full"
                        size="sm"
                        variant="outline"
                        onClick={() => void revokeDevice(device.deviceId)}
                      >
                        Revoke device
                      </Button>
                    )}
                  </article>
                ))}
                {!devices.length && (
                  <p className="rounded-md border p-4 text-center text-sm text-muted-foreground">
                    No device credentials have been issued.
                  </p>
                )}
              </div>
              <div className="hidden overflow-x-auto md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Device</TableHead>
                      <TableHead>User</TableHead>
                      <TableHead>Issued</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Action</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {devices.map((device) => (
                      <TableRow key={device.deviceId}>
                        <TableCell>
                          <span className="font-medium">{device.name}</span>
                          <code className="mt-1 block break-all text-xs text-muted-foreground">
                            {device.fingerprint.slice(0, 20)}…
                          </code>
                        </TableCell>
                        <TableCell>{device.username}</TableCell>
                        <TableCell className="whitespace-nowrap">
                          {formatDate(device.createdAt)}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              device.revokedAt ? "destructive" : "secondary"
                            }
                          >
                            {device.revokedAt ? "Revoked" : "Active"}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          {!device.revokedAt && (
                            <Button
                              size="icon-sm"
                              variant="ghost"
                              title={`Revoke device ${device.name}`}
                              aria-label={`Revoke device ${device.name}`}
                              onClick={() => void revokeDevice(device.deviceId)}
                            >
                              <Mdl2Icon name="shieldAlert" />
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                    {!devices.length && (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="h-16 text-center text-muted-foreground"
                        >
                          No device credentials have been issued.
                        </TableCell>
                      </TableRow>
                    )}
                  </TableBody>
                </Table>
              </div>
              <p className="text-xs text-muted-foreground">
                Device private keys are encrypted with the recipient’s one-time
                passphrase in transit and protected by this computer’s OS after
                import.
              </p>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
      <p className="text-xs text-muted-foreground">
        Passwords are stored as salted PBKDF2 hashes. Page access is checked by
        the Tauri backend as well as navigation.
      </p>
      <Dialog
        open={isAdministrator && sheetOpen}
        onOpenChange={(open) => {
          if (!isAdministrator) return;
          setDialogOpen(open);
        }}
      >
        <DialogContent
          className="flex max-h-[90vh] w-[min(96vw,48rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
        >
          <DialogHeader className="border-b px-4 py-4 sm:px-6 sm:py-5">
            <DialogTitle>
              {editing ? `Edit ${username}` : "Create office user"}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? "Update this account’s page access. Leave password blank to keep the current password."
                : "Create a local sign-in account and choose the pages it may access."}
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => void save(event)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
              <FieldGroup>
                <FormSectionHeading
                  title="Account details"
                  className="w-full"
                />
                <Field label="User name" id="user-rights-name">
                  <Input
                    id="user-rights-name"
                    autoComplete="username"
                    required
                    maxLength={80}
                    value={username}
                    disabled={editing}
                    onChange={(event) => setUsername(event.target.value)}
                  />
                </Field>
                <Field
                  label={editing ? "New password (optional)" : "Password"}
                  id="user-rights-password"
                >
                  <Input
                    id="user-rights-password"
                    type="password"
                    autoComplete="new-password"
                    minLength={editing && !password ? undefined : 8}
                    required={!editing}
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Passwords must contain at least 8 characters.
                  </p>
                </Field>
                <Field
                  label="Allowed device MAC (optional)"
                  id="user-rights-mac"
                >
                  <Input
                    id="user-rights-mac"
                    placeholder="AA:BB:CC:DD:EE:FF"
                    value={macAddress}
                    onChange={(event) => setMacAddress(event.target.value)}
                  />
                  <p className="text-xs text-muted-foreground">
                    Leave blank to allow sign-in from any device. Shared-office
                    sign-in can identify devices on the same local network.
                  </p>
                </Field>
                <FormSectionHeading title="Page access" className="w-full" />
                {!editing && (
                  <FieldSet className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <FieldLegend className="col-span-full" variant="label">
                      Start with a preset (optional)
                    </FieldLegend>
                    {presets.map((preset) => (
                      <Button
                        key={preset.name}
                        type="button"
                        variant={
                          activePreset === preset.name ? "secondary" : "outline"
                        }
                        className="h-auto min-h-16 justify-start whitespace-normal px-3 py-2 text-left"
                        onClick={() => {
                          setActivePreset(preset.name);
                          setPermissions(preset.permissions);
                        }}
                      >
                        <span className="flex flex-col items-start gap-1">
                          <span className="font-medium">{preset.name}</span>
                          <span className="text-xs font-normal text-muted-foreground">
                            {preset.description}
                          </span>
                        </span>
                      </Button>
                    ))}
                    <p className="col-span-full text-xs text-muted-foreground">
                      Presets grant access to pages and their available actions.
                      Review the page checkboxes below.{" "}
                      <Button
                        type="button"
                        variant="link"
                        className="h-auto p-0 text-xs"
                        onClick={() => {
                          setDialogOpen(false);
                          setActiveTab("presets");
                        }}
                      >
                        Edit permission presets
                      </Button>
                    </p>
                  </FieldSet>
                )}
                <FieldSet className="grid grid-cols-1 gap-x-4 gap-y-2 sm:grid-cols-2">
                  <FieldLegend className="col-span-full" variant="label">
                    Choose accessible pages{" "}
                    <span aria-hidden="true" className="text-destructive">
                      *
                    </span>
                  </FieldLegend>
                  {userPermissionGroups.map(({ permission, pages }) => (
                    <label
                      key={permission}
                      className="flex min-h-9 items-center gap-2 rounded-md border px-3 text-sm"
                    >
                      <input
                        className="size-4 accent-primary"
                        type="checkbox"
                        checked={permissions.includes(permission)}
                        disabled={
                          editing &&
                          username === currentUsername &&
                          !isAdministrator
                        }
                        onChange={(event) => {
                          setActivePreset("");
                          setPermissions((current) =>
                            event.target.checked
                              ? [...current, permission]
                              : current.filter(
                                  (entry) => entry !== permission,
                                ),
                          );
                        }}
                      />
                      {pages.map((page) => pageNames[page]).join(" / ")}
                    </label>
                  ))}
                </FieldSet>
                {editing &&
                  username === currentUsername &&
                  !isAdministrator && (
                    <p className="text-sm text-muted-foreground">
                      Only an administrator can change your page permissions.
                      You can still update your password here.
                    </p>
                  )}
              </FieldGroup>
            </div>
            <DialogFooter className="mt-0 flex-col-reverse items-stretch gap-2 border-t px-4 py-3 pb-6 sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-4 sm:pb-6">
              {editing && username !== currentUsername ? (
                <Button
                  className="w-full sm:w-auto"
                  type="button"
                  variant="destructive"
                  onClick={() => setDeleteUserOpen(true)}
                >
                  Delete user
                </Button>
              ) : (
                <span className="hidden sm:block" />
              )}
              <div className="grid w-full grid-cols-2 gap-2 sm:w-auto">
                <Button
                  className="w-full"
                  type="button"
                  variant="outline"
                  onClick={() => setDialogOpen(false)}
                >
                  Cancel
                </Button>
                <Button
                  data-operator-save
                  title={editing ? "Save changes (Ctrl+S)" : "Create user (Ctrl+S)"}
                  className="w-full"
                  type="submit"
                  disabled={
                    saving ||
                    !username ||
                    !permissions.some(
                      (permission) =>
                        !["Overview", "Manual"].includes(permission),
                    ) ||
                    (!editing && password.length < 8)
                  }
                >
                  {saving
                    ? "Saving…"
                    : editing
                      ? "Save changes"
                      : "Create user"}
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <Dialog open={presetDialogOpen} onOpenChange={setPresetDialogOpen}>
        <DialogContent
          className="flex max-h-[90vh] w-[min(96vw,48rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none"
        >
          <DialogHeader className="border-b px-4 py-4 sm:px-6">
            <DialogTitle>
              {presetEditingName
                ? `Edit ${presetEditingName}`
                : "Create permission preset"}
            </DialogTitle>
            <DialogDescription>
              Choose the pages this preset will grant when creating an office
              user.
            </DialogDescription>
          </DialogHeader>
          <form
            onSubmit={(event) => void savePreset(event)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 sm:px-6">
              <Field label="Preset name" id="preset-name">
                <Input
                  id="preset-name"
                  required
                  maxLength={60}
                  value={presetName}
                  onChange={(event) => setPresetName(event.target.value)}
                />
              </Field>
              <Field label="Description" id="preset-description">
                <Input
                  id="preset-description"
                  maxLength={180}
                  value={presetDescription}
                  onChange={(event) => setPresetDescription(event.target.value)}
                />
              </Field>
              <FieldSet className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <FieldLegend variant="label">
                  Included pages{" "}
                  <span aria-hidden="true" className="text-destructive">
                    *
                  </span>
                </FieldLegend>
                {presetPermissionGroups.map(({ permission, pages }) => (
                  <label
                    key={permission}
                    className="flex min-h-9 items-center gap-2 rounded-md border px-3 text-sm"
                  >
                    <input
                      className="size-4 accent-primary"
                      type="checkbox"
                      checked={presetPermissions.includes(permission)}
                      onChange={(event) =>
                        setPresetPermissions((current) =>
                          event.target.checked
                            ? [...current, permission]
                            : current.filter(
                                (value) => value !== permission,
                              ),
                        )
                      }
                    />
                    {pages.map((page) => pageNames[page]).join(" / ")}
                  </label>
                ))}
              </FieldSet>
              <p className="text-xs text-muted-foreground">
                Administrator pages are controlled separately and cannot be
                included in presets.
              </p>
            </div>
            <DialogFooter className="mt-0 flex-col-reverse items-stretch gap-2 border-t px-4 py-3 pb-6 sm:flex-row sm:justify-end sm:px-6 sm:pb-6">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPresetDialogOpen(false)}
              >
                Cancel
              </Button>
              <Button data-operator-save title="Save preset (Ctrl+S)"
                type="submit"
                disabled={!presetName.trim() || !presetPermissions.length}
              >
                Save preset
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
      <ConfirmActionDialog
        open={Boolean(presetToDelete)}
        onOpenChange={(open) => {
          if (!open) setPresetToDelete("");
        }}
        title={`Remove ${presetToDelete}?`}
        description="Users can still keep the permissions they already have. This preset will no longer be available for new users."
        confirmLabel="Remove preset"
        onConfirm={() => void deletePreset()}
      />
      <BulkDeleteDialog ids={deleteUserNames} label="user" pluralLabel="users" onOpenChange={(open) => { if (!open) setDeleteUserNames([]); }} onDelete={onDelete} onDeleted={(deleted) => setSelectedUserNames((current) => current.filter((name) => !deleted.includes(name)))}/>
      <ConfirmActionDialog
        open={deleteUserOpen}
        onOpenChange={setDeleteUserOpen}
        title={`Delete user ${username}?`}
        description="This user will no longer be able to sign in to this office."
        confirmLabel="Delete user"
        onConfirm={() => {
          setDeleteUserOpen(false);
          void remove();
        }}
      />
    </section>
  );
}

export function AuditLogPage({
  events,
  onRefresh,
}: {
  events: AuditEvent[];
  onRefresh: () => void;
}) {
  const [dependencies, setDependencies] = useState<DataDependency[]>([]);
  const refreshDependencies = () => void officeBridge.audit.dependencies().then(setDependencies).catch((error) => toast.error(error instanceof Error ? error.message : "Could not load data dependencies"));
  useEffect(() => {
    refreshDependencies();
  }, []);
  return (
    <section className="space-y-5">
      <PageHeader
        title="Audit Log"
        description="Recent sign-ins and data changes recorded in this office database."
        commandBar={{
          showLabels: true,
          primary: [
            {
              id: "refresh",
              label: "Refresh",
              icon: "refresh",
              onSelect: () => {
                onRefresh();
                refreshDependencies();
              },
            },
          ],
        }}
      />
      <Tabs defaultValue="changes" className="gap-4">
      <TabsList className="grid w-full grid-cols-2 sm:inline-flex sm:w-fit">
        <TabsTrigger value="changes">Change log</TabsTrigger>
        <TabsTrigger value="dependencies">Data dependencies</TabsTrigger>
      </TabsList>
      <TabsContent value="changes" className="mt-0">
      <Card>
        <CardContent className="p-4 sm:p-5">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Time</TableHead>
                  <TableHead>User</TableHead>
                  <TableHead>Action</TableHead>
                  <TableHead>Details</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {events.map((event, index) => (
                  <TableRow key={`${event.eventTime}-${event.action}-${index}`}>
                    <TableCell className="whitespace-nowrap tabular-nums">
                      {formatDateTime(event.eventTime)}
                    </TableCell>
                    <TableCell>{event.username}</TableCell>
                    <TableCell>
                      <Badge variant="secondary">{event.action}</Badge>
                    </TableCell>
                    <TableCell>{event.details || "—"}</TableCell>
                  </TableRow>
                ))}
                {!events.length && (
                  <TableRow>
                    <TableCell
                      colSpan={4}
                      className="h-24 text-center text-muted-foreground"
                    >
                      No audit events have been recorded.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
      </TabsContent>
      <TabsContent value="dependencies" className="mt-0">
        <Card>
          <CardHeader>
            <CardTitle>Data dependency audit</CardTitle>
            <CardDescription>Current links across database tables, including enforced foreign keys and important app-level references. Rows counts stored references; resolved shows how many currently match a saved target. Live references can reflect edits to their target; saved snapshots and assignments remain as entered.</CardDescription>
          </CardHeader>
          <CardContent className="p-4 sm:p-5">
            <div className="overflow-x-auto">
              <Table>
                <TableHeader><TableRow><TableHead>Dependent data</TableHead><TableHead>References</TableHead><TableHead>Relationship</TableHead><TableHead>Current behavior</TableHead><TableHead className="text-right">Rows</TableHead><TableHead className="text-right">Resolved</TableHead></TableRow></TableHeader>
                <TableBody>
                  {dependencies.map((dependency, index) => <TableRow key={`${dependency.sourceTable}.${dependency.sourceField}-${dependency.targetTable}-${index}`}>
                    <TableCell className="font-medium">{dependency.sourceTable}.{dependency.sourceField}</TableCell>
                    <TableCell>{dependency.targetTable}.{dependency.targetField}</TableCell>
                    <TableCell><Badge variant="secondary">{dependency.kind}</Badge></TableCell>
                    <TableCell className="min-w-72 text-muted-foreground">{dependency.behavior}</TableCell>
                    <TableCell className="text-right tabular-nums">{dependency.count}</TableCell>
                    <TableCell className="text-right tabular-nums">{dependency.resolvedCount}</TableCell>
                  </TableRow>)}
                  {!dependencies.length && <TableRow><TableCell colSpan={6} className="h-24 text-center text-muted-foreground">No data relationships found.</TableCell></TableRow>}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      </TabsContent>
      </Tabs>
      <p className="text-xs text-muted-foreground">
        Showing up to the latest 1,000 events. The log is read-only from this
        screen.
      </p>
    </section>
  );
}
