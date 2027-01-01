export const WHATSAPP_WEB_SHARE_BASE_URL =
  "https://web.whatsapp.com/send?text=";

export const MAX_WHATSAPP_SHARE_MESSAGE_LENGTH = 3000;

export type WhatsAppShareFigure = {
  label: string;
  value: string;
};

export type WhatsAppShareContent = {
  company?: { name?: string | null } | null;
  title: string;
  subtitle?: string;
  reportFilters?: string[];
  summaryFigures?: WhatsAppShareFigure[];
  totalDetails?: WhatsAppShareFigure[];
  total?: string;
  challan?: {
    number: string;
    date: string;
    party: string;
    partyLabel?: string;
    location: string;
  };
  columns?: string[];
  rows?: string[][];
};

function clean(value: string | null | undefined) {
  return value?.trim() ?? "";
}

function capMessage(message: string) {
  if (message.length <= MAX_WHATSAPP_SHARE_MESSAGE_LENGTH) return message;
  const marker = "\n… (truncated)";
  return `${message
    .slice(0, MAX_WHATSAPP_SHARE_MESSAGE_LENGTH - marker.length)
    .trimEnd()}${marker}`;
}

export function buildWhatsAppShareMessage(content: WhatsAppShareContent) {
  const lines: string[] = [];
  const companyName = clean(content.company?.name);
  if (companyName) lines.push(`*${companyName}*`);
  const title = clean(content.title);
  if (title) lines.push(`*${title}*`);
  const subtitle = clean(content.subtitle);
  if (subtitle) lines.push(subtitle);

  const challan = content.challan;
  if (challan) {
    lines.push(
      `${clean(challan.partyLabel) || "Party"}: ${clean(challan.party)}`,
    );
  }
  for (const filter of content.reportFilters ?? []) {
    const line = clean(filter);
    if (line) lines.push(line);
  }

  const figures = [
    ...(content.summaryFigures ?? []),
    ...(content.totalDetails ?? []),
  ]
    .map(({ label, value }) => ({ label: clean(label), value: clean(value) }))
    .filter(({ label, value }) => label && value);
  if (figures.length) {
    lines.push("");
    for (const figure of figures) {
      lines.push(`${figure.label}: ${figure.value}`);
    }
  }

  const total = clean(content.total);
  if (total) {
    lines.push("");
    lines.push(`*Total:* ${total}`);
  }

  const header = lines.join("\n").trim();
  const columns = (content.columns ?? []).map(clean).filter(Boolean);
  const rows = (content.rows ?? []).map((row) => row.map((cell) => clean(cell)));
  if (!columns.length || !rows.length) return capMessage(header);

  const tableHeader = `*${columns.join(" | ")}*`;
  let message = header ? `${header}\n\n${tableHeader}` : tableHeader;
  const omissionReserve = 48;
  let includedRows = 0;
  for (const row of rows) {
    const candidate = `${message}\n${row.join(" | ")}`;
    if (
      candidate.length >
      MAX_WHATSAPP_SHARE_MESSAGE_LENGTH - omissionReserve
    ) {
      break;
    }
    message = candidate;
    includedRows += 1;
  }
  const omittedRows = rows.length - includedRows;
  if (omittedRows > 0) {
    message += `\n… and ${omittedRows} more row${omittedRows === 1 ? "" : "s"}`;
  }
  return capMessage(message);
}

export function buildWhatsAppWebUrl(message: string) {
  return `${WHATSAPP_WEB_SHARE_BASE_URL}${encodeURIComponent(message)}`;
}

export function buildShareFileUrl(filePath: string) {
  const trimmed = filePath.trim();
  if (!trimmed) return "";
  if (/^https?:\/\//i.test(trimmed) || /^file:/i.test(trimmed)) return trimmed;

  const normalized = trimmed.replace(/\\/g, "/");
  const encodedPath = normalized
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/");

  if (/^[A-Za-z]:\//.test(normalized)) {
    const drive = normalized.slice(0, 2);
    const remainder = normalized.slice(3)
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    return `file:///${drive}/${remainder}`;
  }
  if (normalized.startsWith("//")) {
    return `file:${encodedPath}`;
  }
  return `file://${encodedPath.startsWith("/") ? "" : "/"}${encodedPath}`;
}

export function buildShareFileInput(filePath: string) {
  const trimmed = filePath.trim();
  if (/^[A-Za-z]:[\\/]/.test(trimmed)) return trimmed;
  return buildShareFileUrl(trimmed);
}
