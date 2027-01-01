import type { OfficeConnection } from "@/types";

export function autoLoginConnectionScope(connection: OfficeConnection): string {
  if (connection.mode === "local") return "local";
  const fingerprint = connection.fingerprint?.replace(/[^a-f0-9]/gi, "").toLowerCase();
  const identity = fingerprint || connection.url?.trim();
  if (!identity) throw new Error("The shared office connection is incomplete");
  return `remote:${identity}`;
}
