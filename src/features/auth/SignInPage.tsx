import { officeBridge } from "@/api/officeBridge";
import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { FieldGroup } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type {
  CompanyProfile,
  InstallationApprovalStatus,
  OfficeConnection,
  OfficeSession,
} from "@/types";
import { FormSectionHeading } from "@/components/forms/FormSectionHeading";
import { Field } from "@/components/forms/Fields";

import { autoLoginConnectionScope } from "@/lib/auto-login";
import {
  readRememberedUsername,
  saveRememberedUsername,
} from "@/lib/preferences";

const bootstrapAdminUsernameKey = "tradeledger-bootstrap-admin-username";

function readInitialSignInUsername() {
  try {
    return (
      window.sessionStorage.getItem(bootstrapAdminUsernameKey) ||
      readRememberedUsername()
    );
  } catch {
    return readRememberedUsername();
  }
}

export function SignInPage({
  setup,
  connection,
  onSuccess,
  onInstallationAuthorized,
}: {
  setup: boolean;
  connection: OfficeConnection;
  onSuccess: (session: OfficeSession) => void;
  onInstallationAuthorized: (status: {
    hasUsers: boolean;
    hasCompanyProfile: boolean;
    hasAdminToolsPassword: boolean;
    companyProfile?: CompanyProfile | null;
  }) => void;
}) {
  const [username, setUsername] = useState(readInitialSignInUsername);
  const [password, setPassword] = useState("");
  const [serverUrl, setServerUrl] = useState(connection.url || "");
  const [fingerprint, setFingerprint] = useState(connection.fingerprint || "");
  const [submitting, setSubmitting] = useState(false);
  const [autoSigningIn, setAutoSigningIn] = useState(false);
  const [error, setError] = useState("");
  const [connectionError, setConnectionError] = useState("");
  const [devicePassphrase, setDevicePassphrase] = useState("");
  const [deviceCredentialFile, setDeviceCredentialFile] =
    useState<File | null>(null);
  const [deviceImporting, setDeviceImporting] = useState(false);
  const [deviceImported, setDeviceImported] = useState(false);
  const [connectionStep, setConnectionStep] = useState<0 | 1 | 2>(0);
  const [company, setCompany] = useState<CompanyProfile | null>(null);
  const [installation, setInstallation] =
    useState<InstallationApprovalStatus | null>(null);
  const [approvalBusy, setApprovalBusy] = useState(false);
  const [approvalDownloadBusy, setApprovalDownloadBusy] = useState(false);
  const [approvalRequestPath, setApprovalRequestPath] = useState("");
  const onSuccessRef = useRef(onSuccess);
  const manualSignInStarted = useRef(false);

  useEffect(() => {
    onSuccessRef.current = onSuccess;
  }, [onSuccess]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const status = await officeBridge.auth.status();
        if (!active) return;
        if (status.hasCompanyProfile) setCompany(status.companyProfile || null);
        if (status.localInstallation) {
          setInstallation(status.localInstallation);
          if (setup && status.localInstallation.authorizedFirstAdminUsername)
            setUsername(status.localInstallation.authorizedFirstAdminUsername);
        }
        if (
          setup ||
          !status.hasUsers ||
          status.session ||
          status.localInstallation?.authorized === false ||
          manualSignInStarted.current
        ) return;

        setAutoSigningIn(true);
        try {
          const connectionScope = autoLoginConnectionScope(connection);
          const credential =
            await officeBridge.auth.getAutoLoginCredential(connectionScope);
          if (!active || !credential) return;
          setUsername(credential.username);
          try {
            const session = await officeBridge.auth.login(credential);
            if (active) onSuccessRef.current(session);
          } catch (cause) {
            const message =
              cause instanceof Error
                ? cause.message
                : "Automatic sign-in failed";
            if (message.includes("User name or password is incorrect")) {
              await officeBridge.auth.clearAutoLoginCredential(connectionScope);
              saveRememberedUsername(credential.username);
            }
            if (active)
              setError(`Automatic sign-in failed. Sign in manually. ${message}`);
          }
        } finally {
          if (active) setAutoSigningIn(false);
        }
      } catch (cause) {
        if (active)
          setError(
            cause instanceof Error
              ? `Could not check automatic sign-in: ${cause.message}`
              : "Could not check automatic sign-in",
          );
      }
    })();
    return () => {
      active = false;
    };
  }, [connection, setup]);

  useEffect(() => {
    if (setup) {
      try {
        window.sessionStorage.setItem(bootstrapAdminUsernameKey, username);
      } catch {
        /* The approval grant still carries the signed administrator name. */
      }
    }
  }, [setup, username]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    manualSignInStarted.current = true;
    setSubmitting(true);
    setError("");
    try {
      const accountUsername = setup
        ? installation?.authorizedFirstAdminUsername || username.trim()
        : username.trim();
      onSuccess(
        setup
          ? await officeBridge.auth.setup({
              username: accountUsername,
              password,
            })
          : await officeBridge.auth.login({
              username: accountUsername,
              password,
            }),
      );
    } catch (cause) {
      const message =
        cause instanceof Error
          ? cause.message
          : typeof cause === "string"
            ? cause
            : cause &&
                typeof cause === "object" &&
                "message" in cause &&
                typeof cause.message === "string"
              ? cause.message
              : "Could not sign in";
      setError(message || "Could not sign in");
    } finally {
      setSubmitting(false);
    }
  }

  async function importDeviceCredential() {
    if (!deviceCredentialFile || !devicePassphrase) return;
    setDeviceImporting(true);
    setConnectionError("");
    setDeviceImported(false);
    try {
      await officeBridge.device.importCredential({
        bundle: await deviceCredentialFile.text(),
        passphrase: devicePassphrase,
      });
      setDevicePassphrase("");
      setDeviceCredentialFile(null);
      setDeviceImported(true);
    } catch (cause) {
      setConnectionError(
        cause instanceof Error
          ? cause.message
          : typeof cause === "string"
            ? cause
            : "Could not import device credential",
      );
    } finally {
      setDeviceImporting(false);
    }
  }

  async function downloadApprovalRequest() {
    if (!installation?.request) return;
    if (setup && !username.trim()) {
      setError(
        "Enter the administrator name as it should appear on the account",
      );
      return;
    }
    setApprovalDownloadBusy(true);
    setError("");
    setApprovalRequestPath("");
    try {
      const result = await officeBridge.auth.downloadBootstrapRequest({
        firstAdminUsername: setup ? username.trim() : null,
      });
      if (!result.canceled && result.path) setApprovalRequestPath(result.path);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not save the approval request",
      );
    } finally {
      setApprovalDownloadBusy(false);
    }
  }

  async function importApproval(file: File) {
    setApprovalBusy(true);
    setError("");
    try {
      if (!installation?.request)
        throw new Error(
          "The installation request is not available yet. Reload the sign-in page and try again.",
        );
      const grantText = await file.text();
      let grant: { firstAdminUsername?: string | null };
      try {
        grant = JSON.parse(grantText) as { firstAdminUsername?: string | null };
      } catch {
        throw new Error("The selected approval file is not valid JSON");
      }
      const approvedUsername =
        typeof grant.firstAdminUsername === "string"
          ? grant.firstAdminUsername.trim()
          : "";
      const firstAdminUsername = setup
        ? username.trim() || approvedUsername
        : null;
      if (setup && !firstAdminUsername)
        throw new Error(
          "Enter the administrator name or choose the approval file from your company owner",
        );
      const request = { ...installation.request, firstAdminUsername };
      await officeBridge.auth.authorizeBootstrap({
        request,
        grant: grantText,
      });
      const status = await officeBridge.auth.status();
      setInstallation(status.localInstallation || null);
      if (status.hasCompanyProfile) setCompany(status.companyProfile || null);
      if (setup && status.localInstallation?.authorizedFirstAdminUsername)
        setUsername(status.localInstallation.authorizedFirstAdminUsername);
      onInstallationAuthorized(status);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not import the approval file",
      );
    } finally {
      setApprovalBusy(false);
    }
  }

  const needsLocalApproval =
    connection.mode === "local" && !installation?.authorized;
  const ownerApprovalPanel = (
    <div className="grid min-w-0 gap-3 rounded-md border p-3 sm:p-4">
      <p className="text-sm font-medium">Company owner approval</p>
      <p className="text-sm text-muted-foreground">
        This computer needs one-time approval before anyone can sign in or
        create the first administrator account.
      </p>
      {installation?.error && (
        <p role="alert" className="text-sm text-destructive">
          {installation.error}
        </p>
      )}
      {installation?.request && (
        <>
          {setup && (
            <Field label="Administrator name" id="bootstrap-admin-username">
              <Input
                id="bootstrap-admin-username"
                autoComplete="username"
                value={username}
                onChange={(event) => {
                  setUsername(event.target.value);
                  setApprovalRequestPath("");
                }}
              />
              <p className="text-xs text-muted-foreground">
                Enter the name that should appear on the first account.
              </p>
            </Field>
          )}
          <Button
            type="button"
            variant="outline"
            disabled={approvalDownloadBusy || (setup && !username.trim())}
            onClick={() => void downloadApprovalRequest()}
          >
            {approvalDownloadBusy ? "Saving…" : "Save approval request"}
          </Button>
          {approvalRequestPath && (
            <p
              role="status"
              className="break-all text-xs text-muted-foreground"
            >
              Request saved to {approvalRequestPath}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Send this file to your company owner, then import the approval file
            they return.
          </p>
          <Field label="Approval file" id="owner-approval-file">
            <Input
              id="owner-approval-file"
              type="file"
              accept=".json,application/json"
              disabled={approvalBusy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void importApproval(file);
                event.target.value = "";
              }}
            />
          </Field>
        </>
      )}
      {error && (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      )}
    </div>
  );

  return (
    <main className={`win10-page grid min-h-0 flex-1 w-full overflow-x-hidden overflow-y-auto bg-canvas px-3 py-4 sm:px-6 sm:py-8 ${connectionStep === 0 ? "place-items-center" : "items-start justify-items-center"}`}>
      <div className="grid w-full max-w-5xl min-w-0 items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(19rem,0.8fr)]">
        <Card className="min-w-0 lg:col-start-1 lg:row-start-1">
          <CardHeader className="p-4 sm:p-6">
            <div className="mb-3 grid size-12 place-items-center overflow-hidden rounded-lg border bg-white p-1 shadow-xs">
              <img
                src="/tradeledger-logo.svg"
                alt="TradeLedger Office logo"
                className="size-full object-contain"
              />
            </div>
            <CardTitle>
              {needsLocalApproval
                ? "Approve this computer"
                : setup
                  ? "Create administrator account"
                  : "Sign in"}
            </CardTitle>
            <CardDescription>
              {needsLocalApproval
                ? "Request approval from your company owner before using this computer."
                : setup
                  ? "The first account will have administrator access."
                  : `Use your office account · ${connection.mode === "remote" ? "Shared office" : "This computer"}.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="grid min-w-0 gap-5 p-4 pt-0 sm:p-6 sm:pt-0">
            {needsLocalApproval ? (
              ownerApprovalPanel
            ) : setup && connection.mode === "remote" ? (
              <p className="text-sm text-muted-foreground">
                Create the first administrator account on the office computer,
                then sign in here with your office account.
              </p>
            ) : (
              <form
                className="min-w-0"
                onSubmit={(event) => void submit(event)}
              >
                <FieldGroup className="grid min-w-0 gap-5">
                  <Field label="User name" id="auth-username">
                    <Input
                      id="auth-username"
                      autoComplete="username"
                      required
                      value={
                        setup
                          ? installation?.authorizedFirstAdminUsername ||
                            username
                          : username
                      }
                      readOnly={Boolean(
                        setup && installation?.authorizedFirstAdminUsername,
                      )}
                      onChange={(event) => setUsername(event.target.value)}
                    />
                  </Field>
                  <Field label="Password" id="auth-password">
                    <Input
                      id="auth-password"
                      type="password"
                      autoComplete={setup ? "new-password" : "current-password"}
                      minLength={setup ? 8 : undefined}
                      required
                      value={password}
                      onChange={(event) => setPassword(event.target.value)}
                    />
                  </Field>
                  {error && (
                    <p role="alert" className="text-sm text-destructive">
                      {error}
                    </p>
                  )}
                  {autoSigningIn && (
                    <p className="text-sm text-muted-foreground" role="status">
                      Checking automatic sign-in…
                    </p>
                  )}
                  <Button
                    type="submit"
                    className="w-full"
                    disabled={submitting || autoSigningIn}
                  >
                    {autoSigningIn
                      ? "Signing in…"
                      : submitting
                      ? "Please wait…"
                      : setup
                        ? "Create administrator"
                        : "Sign in"}
                  </Button>
                </FieldGroup>
              </form>
            )}
          </CardContent>
        </Card>

        <div className="grid w-full min-w-0 content-start gap-4 lg:col-start-2 lg:row-start-1">
          {company && (
            <Card className="min-w-0">
              <CardHeader className="p-4 pb-2 sm:p-5 sm:pb-2">
                <CardTitle className="truncate text-base">
                  {company.name}
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-1 p-4 pt-0 text-sm text-muted-foreground sm:p-5 sm:pt-0">
                {company.address && (
                  <p className="wrap-break-word whitespace-pre-line">
                    {company.address}
                  </p>
                )}
                {company.phone && <p>{company.phone}</p>}
                {company.fiscalYear && (
                  <p className="text-xs">Fiscal year · {company.fiscalYear}</p>
                )}
              </CardContent>
            </Card>
          )}
          <Card className="min-w-0">
            <CardHeader className="p-4 pb-2 sm:p-5 sm:pb-2">
              <CardTitle className="text-base">Office connection</CardTitle>
              <CardDescription>
                {connection.mode === "remote" ? "Connected to a shared office." : "Using this computer’s local company data."}
              </CardDescription>
            </CardHeader>
            {connectionStep === 0 ? (
              <CardContent className="grid gap-3 p-4 pt-0 sm:p-5 sm:pt-0">
                <p className="text-sm text-muted-foreground">Use a company server instead of the local database on this computer.</p>
                <Button type="button" variant="outline" className="h-auto min-h-10 w-full whitespace-normal text-left leading-snug" onClick={() => setConnectionStep(1)}>
                  {connection.mode === "remote" ? "Manage shared office connection" : "Connect to a shared office"}
                </Button>
              </CardContent>
            ) : (
              <CardContent className="grid min-w-0 gap-4 p-4 pt-0 sm:p-5 sm:pt-0">
                <div className="flex items-center justify-between border-b pb-3 text-sm">
                  <span className={connectionStep === 1 ? "font-semibold text-primary" : "text-muted-foreground"}>1 · Device access</span>
                  <span aria-hidden="true" className="mx-2 h-px flex-1 bg-border" />
                  <span className={connectionStep === 2 ? "font-semibold text-primary" : "text-muted-foreground"}>2 · Server</span>
                </div>
                {connectionStep === 1 ? (
                  <div className="grid w-full min-w-0 gap-2 border bg-muted/30 p-3">
                    <p className="text-sm font-medium">Device access</p>
                    <p className="text-xs text-muted-foreground">
                      Your administrator provides a device file and a one-time
                      passphrase. Import them here before connecting. The
                      credential is stored securely on this computer.
                    </p>
                    <Field
                      label="One-time passphrase"
                      id="device-credential-passphrase"
                    >
                      <Input
                        id="device-credential-passphrase"
                        type="password"
                        autoComplete="off"
                        required
                        value={devicePassphrase}
                        onChange={(event) => {
                          setDevicePassphrase(event.target.value);
                          setDeviceImported(false);
                        }}
                      />
                    </Field>
                    <Input
                      className="block w-full min-w-0 max-w-full text-xs"
                      type="file"
                      accept=".json,application/json"
                      aria-label="Device credential file"
                      disabled={deviceImporting}
                      onChange={(event) => {
                        setDeviceCredentialFile(event.target.files?.[0] ?? null);
                        setDeviceImported(false);
                      }}
                    />
                    {deviceCredentialFile && (
                      <p className="break-all text-xs text-muted-foreground">
                        Selected: {deviceCredentialFile.name}
                      </p>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      disabled={
                        deviceImporting ||
                        !deviceCredentialFile ||
                        !devicePassphrase
                      }
                      onClick={() => void importDeviceCredential()}
                    >
                      {deviceImporting ? "Importing…" : "Import device credential"}
                    </Button>
                    <p className="text-xs text-muted-foreground">
                      {deviceImporting
                        ? "Importing device access…"
                        : deviceImported
                          ? "Device credential imported. Continue to server."
                          : "Select the device file, enter its passphrase, then import it."}
                    </p>
                  </div>
                ) : (
                  <div className="grid min-w-0 gap-3">
                    <p className="text-sm text-muted-foreground">Enter the server address and certificate fingerprint provided by your administrator.</p>
                  <FormSectionHeading
                    title="Connection details"
                    className="w-full"
                  />
                  <Field label="Office server address" id="office-server-url">
                    <Input
                      id="office-server-url"
                      placeholder="https://192.168.1.20:48391"
                      value={serverUrl}
                      onChange={(event) => setServerUrl(event.target.value)}
                    />
                  </Field>
                  <Field
                    label="Certificate fingerprint"
                    id="office-server-fingerprint"
                  >
                    <Input
                      id="office-server-fingerprint"
                      placeholder="SHA-256 fingerprint"
                      value={fingerprint}
                      onChange={(event) => setFingerprint(event.target.value)}
                    />
                  </Field>
                  <Button
                    className="w-full"
                    type="button"
                    variant="outline"
                    onClick={async () => {
                      setConnectionError("");
                      try {
                        await officeBridge.connection.configureRemote({
                          url: serverUrl,
                          fingerprint,
                        });
                        window.location.reload();
                      } catch (cause) {
                        setConnectionError(
                          cause instanceof Error
                            ? cause.message
                            : typeof cause === "string"
                              ? cause
                              : "Could not save office server connection",
                        );
                      }
                    }}
                  >
                    Connect to shared office
                  </Button>
                  {connection.mode === "remote" && (
                    <Button
                      className="w-full"
                      type="button"
                      variant="ghost"
                      onClick={async () => {
                        setConnectionError("");
                        try {
                          await officeBridge.connection.useLocal();
                          window.location.reload();
                        } catch (cause) {
                          setConnectionError(
                            cause instanceof Error
                              ? cause.message
                              : typeof cause === "string"
                                ? cause
                                : "Could not switch to the local database",
                          );
                        }
                      }}
                    >
                      Use this computer’s local database
                    </Button>
                  )}
                  </div>
                )}
                {connectionError && (
                  <p role="alert" className="text-sm text-destructive">
                    {connectionError}
                  </p>
                )}
                <div className="flex flex-col-reverse gap-2 border-t pt-3 sm:flex-row sm:justify-between">
                  <Button type="button" variant="ghost" onClick={() => setConnectionStep(connectionStep === 1 ? 0 : 1)}>{connectionStep === 1 ? "Cancel" : "Back"}</Button>
                  {connectionStep === 1 && <Button type="button" onClick={() => setConnectionStep(2)}>Continue to server</Button>}
                </div>
              </CardContent>
            )}
          </Card>
        </div>
      </div>
    </main>
  );
}
