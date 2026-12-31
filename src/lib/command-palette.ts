export type PaletteMode = "all" | "actions" | "accounts" | "items" | "pages" | "calc";

export interface ParsedPaletteInput {
  mode: PaletteMode;
  query: string;
}

export interface PaletteMathResult {
  result: number;
  formatted: string;
  compact: string;
}

/**
 * Parse optional VS Code-style prefix modes (`>`, `@`, `#`, `/`, `=`) from
 * the command palette query.
 */
export function parsePaletteInput(raw: string): ParsedPaletteInput {
  const trimmed = raw.trimStart();
  if (trimmed.startsWith(">")) {
    return { mode: "actions", query: trimmed.slice(1).trimStart() };
  }
  if (trimmed.startsWith("@")) {
    return { mode: "accounts", query: trimmed.slice(1).trimStart() };
  }
  if (trimmed.startsWith("#")) {
    return { mode: "items", query: trimmed.slice(1).trimStart() };
  }
  if (trimmed.startsWith("/")) {
    return { mode: "pages", query: trimmed.slice(1).trimStart() };
  }
  if (trimmed.startsWith("=")) {
    return { mode: "calc", query: trimmed.slice(1).trimStart() };
  }
  return { mode: "all", query: trimmed };
}

/**
 * Score `target` against `query` using exact prefix, word-prefix, substring,
 * and ordered subsequence matching. Lower score is a better match; `null`
 * means no match.
 */
export function fuzzyScoreText(target: string, query: string): number | null {
  const needle = query.trim().toLowerCase();
  if (!needle) return 0;
  const haystack = target.toLowerCase();

  if (haystack === needle) return 0;
  if (haystack.startsWith(needle)) return 1 + (haystack.length - needle.length) * 0.001;

  // Multi-word AND matching: every space-separated term must match somewhere.
  const terms = needle.split(/\s+/).filter(Boolean);
  if (terms.length > 1) {
    let total = 0;
    for (const term of terms) {
      const score = fuzzyScoreText(haystack, term);
      if (score === null) return null;
      total += score;
    }
    return 10 + total;
  }

  const wordBoundaryIdx = haystack.search(
    new RegExp(`(?:^|[\\s/\\-_—·])${needle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`),
  );
  if (wordBoundaryIdx >= 0) {
    return 20 + wordBoundaryIdx * 0.01;
  }

  const substrIdx = haystack.indexOf(needle);
  if (substrIdx >= 0) {
    return 40 + substrIdx * 0.01;
  }

  // Ordered subsequence match (e.g. "pch" -> "Purchase Challan").
  let hIdx = 0;
  let gaps = 0;
  let firstMatch = -1;
  for (let nIdx = 0; nIdx < needle.length; nIdx++) {
    const ch = needle[nIdx];
    const found = haystack.indexOf(ch, hIdx);
    if (found < 0) return null;
    if (firstMatch < 0) firstMatch = found;
    else gaps += found - hIdx;
    hIdx = found + 1;
  }
  return 80 + gaps * 0.5 + firstMatch * 0.1;
}

/**
 * Safely evaluate a basic arithmetic expression (supports +, -, *, /, %,
 * parentheses, commas in numbers, and `X% of Y`) without `eval`.
 */
export function evaluatePaletteMath(raw: string): PaletteMathResult | null {
  let expr = raw.trim();
  if (!expr) return null;

  // Support "15% of 84000" or "15 % of 84,000"
  expr = expr.replace(
    /(\d[\d,]*(?:\.\d+)?)\s*%\s*of\s*(\d[\d,]*(?:\.\d+)?)/gi,
    "($1 / 100 * $2)",
  );
  // Strip thousands commas
  expr = expr.replace(/(\d),(?=\d{3}(?:\D|$))/g, "$1");

  // Must contain at least one operator so plain numbers like "1042" (record IDs) don't trigger math.
  if (!/[+\-*/%()]/.test(expr)) return null;
  if (/[^0-9+\-*/%().\s]/.test(expr)) return null;

  let pos = 0;
  const skipWs = () => {
    while (pos < expr.length && /\s/.test(expr[pos])) pos++;
  };

  const parseExpr = (): number | null => {
    let left = parseTerm();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = expr[pos];
      if (op !== "+" && op !== "-") break;
      pos++;
      const right = parseTerm();
      if (right === null) return null;
      left = op === "+" ? left + right : left - right;
    }
    return left;
  };

  const parseTerm = (): number | null => {
    let left = parseFactor();
    if (left === null) return null;
    while (true) {
      skipWs();
      const op = expr[pos];
      if (op !== "*" && op !== "/" && op !== "%") break;
      pos++;
      const right = parseFactor();
      if (right === null) return null;
      if (op === "*") left *= right;
      else if (op === "/") {
        if (right === 0) return null;
        left /= right;
      } else {
        if (right === 0) return null;
        left %= right;
      }
    }
    return left;
  };

  const parseFactor = (): number | null => {
    skipWs();
    if (expr[pos] === "+") {
      pos++;
      return parseFactor();
    }
    if (expr[pos] === "-") {
      pos++;
      const val = parseFactor();
      return val === null ? null : -val;
    }
    if (expr[pos] === "(") {
      pos++;
      const val = parseExpr();
      skipWs();
      if (expr[pos] !== ")") return null;
      pos++;
      return val;
    }
    const start = pos;
    let hasDigit = false;
    let hasDot = false;
    while (pos < expr.length) {
      const ch = expr[pos];
      if (ch >= "0" && ch <= "9") {
        hasDigit = true;
        pos++;
      } else if (ch === "." && !hasDot) {
        hasDot = true;
        pos++;
      } else {
        break;
      }
    }
    if (!hasDigit) return null;
    const num = Number(expr.slice(start, pos));
    if (!Number.isFinite(num)) return null;

    // Support trailing % like "17%" -> 0.17
    skipWs();
    if (expr[pos] === "%") {
      const next = expr[pos + 1];
      if (next === undefined || !/[0-9.(]/.test(next)) {
        pos++;
        return num / 100;
      }
    }
    return num;
  };

  const result = parseExpr();
  skipWs();
  if (result === null || pos !== expr.length || !Number.isFinite(result)) {
    return null;
  }

  const rounded = Math.round(result * 10000) / 10000;
  const formatted = new Intl.NumberFormat("en-US", {
    maximumFractionDigits: 4,
  }).format(rounded);
  const compact = String(rounded);
  return { result: rounded, formatted, compact };
}
