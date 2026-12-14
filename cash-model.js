import { validReceipt } from "./receipts.js";

export const categories = {
  sales: "Vendas",
  services: "Serviços",
  suppliers: "Fornecedores",
  rent: "Aluguel",
  marketing: "Marketing",
  operations: "Operacional",
  other: "Outros"
};

const moneyOptions = { style: "currency", currency: "BRL" };
const money = new Intl.NumberFormat("pt-BR", moneyOptions);
const signedMoney = new Intl.NumberFormat("pt-BR", { ...moneyOptions, signDisplay: "always" });
const compactMoney = new Intl.NumberFormat("pt-BR", {
  ...moneyOptions, notation: "compact", maximumFractionDigits: 1
});
const dateOptions = { day: "numeric", month: "short", timeZone: "UTC" };
const shortDate = new Intl.DateTimeFormat("pt-BR", dateOptions);
const longDate = new Intl.DateTimeFormat("pt-BR", { ...dateOptions, year: "numeric" });
const numericDate = new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "UTC" });

// Leave room for cent-accurate BRL formatting and aggregation across all records.
const maxLedgerCents = Math.floor(Number.MAX_SAFE_INTEGER / 16);

export function formatMoney(cents, signed = false) {
  return (signed ? signedMoney : money).format(cents / 100);
}

export function formatShortMoney(cents) {
  return compactMoney.format(cents / 100);
}

export function dateLabel(key, style = "short") {
  const formatter = { short: shortDate, long: longDate, numeric: numericDate }[style];
  return formatter.format(new Date(key + "T12:00:00Z"));
}

export function currentDate() {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return date.getFullYear() + "-" + month + "-" + day;
}

export function addDays(key, offset) {
  const date = new Date(key + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function validDate(key) {
  if (typeof key !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(key) || key.startsWith("0000")) {
    return false;
  }
  const date = new Date(key + "T12:00:00Z");
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === key;
}

export function parseCents(value) {
  const text = value.trim().replace(/^R\$\s*/i, "");
  const brNumber = /^(?:(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?|,\d{1,2})$/;
  const decimalPoint = /^\d*\.\d{1,2}$/;
  let normalized = text;

  if (brNumber.test(text)) {
    normalized = text.replaceAll(".", "").replace(",", ".");
  } else if (!decimalPoint.test(text)) {
    return null;
  }

  const [reais, centavos = ""] = normalized.split(".");
  const cents = Number(reais) * 100 + Number(centavos.padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents > 0 && cents <= maxLedgerCents ? cents : null;
}

export function demoEntries(today) {
  const realized = [
    [-24, "in", "Venda de produtos", "sales", 465000],
    [-22, "out", "Aluguel", "rent", 260000],
    [-18, "in", "Recebimento de cliente", "services", 692000],
    [-15, "out", "Pagamento de fornecedores", "suppliers", 372000],
    [-12, "in", "Vendas no cartão", "sales", 548000],
    [-9, "out", "Reposição de estoque", "suppliers", 285000],
    [-5, "in", "Recebimento por Pix", "sales", 828000],
    [-2, "out", "Fretes e entregas", "operations", 327000],
    [-1, "in", "Venda de balcão", "sales", 160000]
  ].map(([offset, kind, title, category, cents], index) => ({
    id: "demo-realized-" + index, kind, title, category, cents,
    settledOn: addDays(today, offset), dueOn: null
  }));

  const pending = [
    [-2, "out", "Assinatura de software", "operations", 19000],
    [2, "out", "Internet e telefonia", "operations", 35000],
    [3, "in", "Parcela de cliente", "services", 390000],
    [4, "out", "Fornecedor de embalagens", "suppliers", 280000],
    [14, "in", "Recebimento de pedido", "sales", 640000],
    [18, "out", "Aluguel do mês", "rent", 280000]
  ].map(([offset, kind, title, category, cents], index) => ({
    id: "demo-pending-" + index, kind, title, category, cents,
    settledOn: null, dueOn: addDays(today, offset)
  }));

  return [...realized, ...pending];
}

function validEntry(entry) {
  return entry && typeof entry.id === "string" && /^[a-z0-9-]+$/.test(entry.id) &&
    (entry.kind === "in" || entry.kind === "out") &&
    typeof entry.title === "string" && entry.title.trim().length > 0 && entry.title.length <= 80 &&
    Object.hasOwn(categories, entry.category) &&
    Number.isSafeInteger(entry.cents) && entry.cents > 0 &&
    (entry.settledOn === null ? validDate(entry.dueOn) : validDate(entry.settledOn)) &&
    (entry.dueOn === null || validDate(entry.dueOn)) &&
    (entry.receipt == null || validReceipt(entry.receipt));
}

export function validLedger(entries) {
  if (!Array.isArray(entries)) return false;
  let total = 0;
  const ids = new Set();
  for (const entry of entries) {
    if (!validEntry(entry) || ids.has(entry.id)) return false;
    total += entry.cents;
    if (total > maxLedgerCents) return false;
    ids.add(entry.id);
  }
  return true;
}

export function statusOf(entry, today) {
  if (entry.settledOn) return entry.kind === "in" ? "received" : "paid";
  return entry.dueOn < today ? "overdue" : "pending";
}

function sumByKind(entries) {
  const totals = { in: 0, out: 0 };
  for (const entry of entries) {
    totals[entry.kind] += entry.cents;
  }
  return totals;
}

export function projectBalance(entries, today, days) {
  const end = addDays(today, days);
  const realized = sumByKind(entries.filter((entry) => entry.settledOn && entry.settledOn <= today));
  const current = realized.in - realized.out;
  const dueTotals = { in: 0, out: 0 };
  const byDate = new Map();
  let overdueCount = 0;

  for (const entry of entries) {
    if (entry.settledOn || entry.dueOn > end) continue;
    const due = entry.dueOn < today ? today : entry.dueOn;
    const signed = entry.kind === "in" ? entry.cents : -entry.cents;
    dueTotals[entry.kind] += entry.cents;
    byDate.set(due, (byDate.get(due) ?? 0) + signed);
    if (entry.dueOn < today) overdueCount += 1;
  }

  let balance = current;
  const points = Array.from({ length: days + 1 }, (_, index) => {
    const date = addDays(today, index);
    balance += byDate.get(date) ?? 0;
    return { date, balance };
  });

  const lowest = points.reduce((minimum, point) => point.balance < minimum.balance ? point : minimum);
  return {
    current, projected: balance, dueTotals, end, points, lowest, overdueCount,
    firstNegative: points.find((point) => point.balance < 0) ?? null
  };
}

export function realizedWeeks(entries, today) {
  return Array.from({ length: 4 }, (_, index) => {
    const start = addDays(today, -27 + index * 7);
    const end = addDays(start, 6);
    const included = entries.filter((entry) => entry.settledOn && entry.settledOn >= start && entry.settledOn <= end);
    return { start, end, ...sumByKind(included) };
  });
}

function withinPeriod(date, period, today) {
  switch (period) {
    case "month": return date.startsWith(today.slice(0, 7));
    case "past-30": return date >= addDays(today, -29) && date <= today;
    case "next-7": return date >= today && date <= addDays(today, 7);
    case "next-30": return date >= today && date <= addDays(today, 30);
    default: return true;
  }
}

export function filterEntries(entries, filters, today) {
  return entries.filter((entry) => {
    const status = statusOf(entry, today);
    const statusMatches = !filters.status || status === filters.status ||
      (filters.status === "pending" && status === "overdue");
    return statusMatches && (!filters.kind || entry.kind === filters.kind) &&
      (!filters.category || entry.category === filters.category) &&
      withinPeriod(entry.settledOn ?? entry.dueOn, filters.period, today);
  }).reverse().sort((a, b) => {
    if (!a.settledOn && !b.settledOn) return a.dueOn.localeCompare(b.dueOn);
    if (!a.settledOn || !b.settledOn) return a.settledOn ? 1 : -1;
    return b.settledOn.localeCompare(a.settledOn);
  });
}
