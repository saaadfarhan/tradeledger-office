import * as React from "react"

export function tableNodeText(node: React.ReactNode): string {
  if (typeof node === "string" || typeof node === "number") return String(node)
  if (Array.isArray(node)) return node.map(tableNodeText).join(" ")
  if (!React.isValidElement<{ children?: React.ReactNode; text?: unknown }>(node)) return ""
  if (typeof node.props.text === "string" || typeof node.props.text === "number") {
    return String(node.props.text)
  }
  return tableNodeText(node.props.children)
}

export function parseTableDate(value: string): number {
  const trimmed = value.trim()
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T\s](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(trimmed)
  if (iso) {
    return Date.UTC(
      Number(iso[1]),
      Number(iso[2]) - 1,
      Number(iso[3]),
      Number(iso[4] ?? 0),
      Number(iso[5] ?? 0),
      Number(iso[6] ?? 0),
    )
  }
  const display = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[,\s]+(\d{1,2}):(\d{2}))?$/.exec(trimmed)
  if (display) {
    return Date.UTC(
      Number(display[3]),
      Number(display[2]) - 1,
      Number(display[1]),
      Number(display[4] ?? 0),
      Number(display[5] ?? 0),
    )
  }
  return Number.NaN
}

export type TableFilterKind = "date" | "choice"

export function inferTableFilterKind(header: string): TableFilterKind | null {
  if (/\b(date|issued|created|updated|due|received|expiry|expires)\b/i.test(header)) {
    return "date"
  }
  if (/\b(status|state|type|category|brand|customer|supplier|vendor|account|party|warehouse|payment|method)\b/i.test(header)) {
    return "choice"
  }
  return null
}

export function isTableDateWithinRange(
  value: string,
  from: string,
  to: string,
): boolean {
  const timestamp = parseTableDate(value)
  if (!Number.isFinite(timestamp)) return false
  const fromTimestamp = from ? parseTableDate(from) : Number.NEGATIVE_INFINITY
  const toTimestamp = to
    ? parseTableDate(to) + 24 * 60 * 60 * 1000 - 1
    : Number.POSITIVE_INFINITY
  return timestamp >= fromTimestamp && timestamp <= toTimestamp
}

export function parseTableNumber(value: string): number | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  const accounting = /^\((.+)\)$/.exec(trimmed)
  const inner = (accounting ? accounting[1] : trimmed).trim()
  const match = /^(?:(?:Rs\.?|PKR|\$|€|£)\s*)?([+-]?\d[\d,]*(?:\.\d+)?)\s*%?$/i.exec(inner)
  if (!match) return null
  const parsed = Number(match[1].replace(/,/g, ""))
  if (!Number.isFinite(parsed)) return null
  return accounting ? -Math.abs(parsed) : parsed
}

function isPlaceholder(value: string): boolean {
  return value === "" || value === "—" || value === "-"
}

export function compareTableText(
  a: string,
  b: string,
  direction: "asc" | "desc",
): number {
  const av = a.trim()
  const bv = b.trim()
  const aEmpty = isPlaceholder(av)
  const bEmpty = isPlaceholder(bv)
  if (aEmpty && bEmpty) return 0
  if (aEmpty) return 1
  if (bEmpty) return -1
  const ad = parseTableDate(av)
  const bd = parseTableDate(bv)
  let result = 0
  if (Number.isFinite(ad) && Number.isFinite(bd)) {
    result = ad - bd
  } else {
    const an = parseTableNumber(av)
    const bn = parseTableNumber(bv)
    if (an !== null && bn !== null) {
      result = an - bn
    } else {
      result = av.localeCompare(bv, undefined, { numeric: true, sensitivity: "base" })
    }
  }
  return direction === "asc" ? result : -result
}
