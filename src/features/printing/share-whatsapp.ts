import { officeBridge } from "@/api/officeBridge";
import { shareFile } from "@choochmeque/tauri-plugin-sharekit-api";
import { toast } from "sonner";
import {
  buildShareFileUrl,
  buildWhatsAppShareMessage,
  buildWhatsAppWebUrl,
  type WhatsAppShareContent,
} from "@/lib/whatsapp-share";

export async function shareNativePdf(filePath: string, title: string) {
  const fileUrl = buildShareFileUrl(filePath);
  if (!fileUrl) throw new Error("Could not create a PDF share URL");
  await shareFile(fileUrl, {
    mimeType: "application/pdf",
    title,
  });
}

export async function shareToWhatsAppWeb(content: WhatsAppShareContent) {
  try {
    const url = buildWhatsAppWebUrl(buildWhatsAppShareMessage(content));
    if ("__TAURI_INTERNALS__" in window) {
      await officeBridge.app.openExternalUrl(url);
      return;
    }
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (!opened) {
      throw new Error(
        "Could not open WhatsApp Web. Allow pop-ups and try again.",
      );
    }
  } catch (error) {
    toast.error(
      error instanceof Error ? error.message : "Could not open WhatsApp Web",
    );
  }
}

export async function shareWhatsAppDocument(content: WhatsAppShareContent) {
  if (!("__TAURI_INTERNALS__" in window)) {
    await shareToWhatsAppWeb(content);
    return;
  }

  const title = content.title.trim() || "Document";
  const rows = (content.rows ?? []).map((row) => row.join(" | "));
  const text = [
    content.company?.name?.trim(),
    title,
    content.subtitle?.trim(),
    ...(content.reportFilters ?? []),
    ...(content.summaryFigures ?? []).map(({ label, value }) => `${label}: ${value}`),
    ...(content.totalDetails ?? []).map(({ label, value }) => `${label}: ${value}`),
    ...(content.total ? [`Total: ${content.total}`] : []),
    content.columns?.join(" | "),
    ...rows,
  ].filter(Boolean).join("\n");
  const fileName = title.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-");

  try {
    const result = await officeBridge.reports.exportPdf(fileName, false, text, true);
    if (!result.canceled && result.path) {
      await shareNativePdf(result.path, title);
    }
  } catch (error) {
    await shareToWhatsAppWeb(content).catch(() => undefined);
    toast.error(error instanceof Error ? error.message : "Could not share PDF");
  }
}
