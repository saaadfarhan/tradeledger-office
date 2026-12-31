const DISPLAY_DATE_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
});

const DISPLAY_DATE_TIME_FORMAT = new Intl.DateTimeFormat("en-GB", {
  day: "2-digit",
  month: "2-digit",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

export const formatDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
  if (match) return `${match[3]}-${match[2]}-${match[1]}`;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : DISPLAY_DATE_FORMAT.format(parsed).replaceAll("/", "-");
};

export const formatDateTime = (value: string) => {
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? value
    : DISPLAY_DATE_TIME_FORMAT.format(parsed).replaceAll("/", "-");
};

const PAKISTANI_NUMBER_LOCALE = "en-US";

export const formatMoney = (value: number) => {
  const formatted = new Intl.NumberFormat(PAKISTANI_NUMBER_LOCALE, {
    maximumFractionDigits: 0,
  }).format(Math.abs(value));
  return value < 0 ? `(${formatted})` : formatted;
};

export const formatQuantity = (value: number) =>
  Number.isFinite(value) && value === 0
    ? "—"
    : new Intl.NumberFormat(PAKISTANI_NUMBER_LOCALE, { maximumFractionDigits: 0 }).format(value);

export const formatPakistaniNumber = (value: string | number) => {
  if (value === "") return "";
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number)) return String(value);
  return new Intl.NumberFormat(PAKISTANI_NUMBER_LOCALE, {
    useGrouping: true,
    maximumFractionDigits: 0,
  }).format(number);
};

export const formatPakistaniNumberInput = (value: string) => {
  const negative = value.startsWith("-");
  const unsigned = negative ? value.slice(1) : value;
  const decimalIndex = unsigned.indexOf(".");
  const integerPart = decimalIndex < 0 ? unsigned : unsigned.slice(0, decimalIndex);
  const fractionPart = decimalIndex < 0 ? "" : unsigned.slice(decimalIndex + 1);
  if (!integerPart && !fractionPart && decimalIndex < 0) return negative ? "-" : "";

  const groupedInteger = integerPart
    ? new Intl.NumberFormat(PAKISTANI_NUMBER_LOCALE, { maximumFractionDigits: 0 }).format(BigInt(integerPart))
    : "0";
  return `${negative ? "-" : ""}${groupedInteger}${decimalIndex < 0 ? "" : `.${fractionPart}`}`;
};

export const todayIsoDate = () => new Date().toISOString().slice(0, 10);
