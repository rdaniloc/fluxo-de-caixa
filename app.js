import {
  categories, currentDate, dateLabel, demoEntries, filterEntries, formatMoney, parseCents,
  projectBalance, statusOf, validDate, validLedger
} from "./cash-model.js";
import { drawForecast, drawWeekly } from "./charts.js";
import { readLedger, updateLedger } from "./ledger-store.js";
import { receiptPicker } from "./receipts.js";

const storageKey = "fluxo-de-caixa.lancamentos.v1";
const unavailableStorage = "Neste navegador, os lançamentos de teste duram até recarregar a página.";
const statusLabels = { pending: "Pendente", overdue: "Vencido", received: "Recebido", paid: "Pago" };
const byId = (id) => document.getElementById(id);
const loginScreen = byId("login-screen");
const dashboardScreen = byId("dashboard-screen");
const transactionDialog = byId("transaction-dialog");
const transactionForm = byId("transaction-form");
const confirmDialog = byId("confirm-dialog");
const settlementDialog = byId("settlement-dialog");
const receiptDialog = byId("receipt-dialog");
const editorReceipt = receiptPicker(byId("editor-receipt"));
const settlementReceipt = receiptPicker(byId("settlement-receipt"));
const editorStatus = byId("entry-status");
const dueDate = byId("entry-due");
const settledDate = byId("entry-settled");
const editorCategory = byId("entry-category");
const description = byId("description");
const amount = byId("amount");
const filters = byId("filters");
const tableScroll = byId("table-scroll");
const tableBody = byId("transactions");
const forecastCanvas = byId("forecast-chart");
const feedback = byId("feedback");

let storageMessage = "";
let storageSynced = true;
let today = currentDate();
let entries = readSavedEntries() ?? demoEntries(today);
let horizon = 7;
let projection;
let editingEntry = null;
let pendingConfirmation = null;
let settlingEntry = null;
let receiptUrl;
let feedbackTimer;
let indexedStorage = false;

const ledgerReady = readLedger().then((saved) => {
  indexedStorage = true;
  if (validLedger(saved)) {
    entries = saved;
    storageMessage = "";
  }
}).catch(() => {
  // The existing ledger remains available on browsers that limit IndexedDB.
});

let ledgerChannel;
try {
  ledgerChannel = new BroadcastChannel(storageKey);
} catch {
  // Single-tab use still works when the browser limits cross-tab updates.
}

function readSavedEntries() {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return null;

    const saved = JSON.parse(raw);
    if (validLedger(saved)) return saved;
    storageMessage = "Os dados salvos estão indisponíveis. Os dados de exemplo foram carregados.";
  } catch (error) {
    if (!(error instanceof SyntaxError)) storageSynced = false;
    storageMessage = error instanceof SyntaxError
      ? "Os dados salvos estão indisponíveis. Os dados de exemplo foram carregados."
      : unavailableStorage;
  }
  return null;
}

function saveEntries(next) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
    storageMessage = "";
    storageSynced = true;
  } catch {
    storageMessage = unavailableStorage;
    storageSynced = false;
  }
}

async function updateEntries(change) {
  if (indexedStorage) {
    let result;
    try {
      result = await updateLedger(entries, change);
    } catch {
      return "storage-error";
    }
    entries = result.entries;
    storageMessage = "";
    renderDashboard();
    if (result.status === "saved") ledgerChannel?.postMessage("changed");
    return result.status;
  }

  const apply = () => {
    const latest = storageSynced ? readSavedEntries() ?? entries : entries;
    const next = change(latest);

    if (next === null) {
      entries = latest;
      renderDashboard();
      return "changed";
    }
    if (!validLedger(next)) return "invalid";
    if (next.some((entry) => entry.receipt)) return "storage-error";

    saveEntries(next);
    entries = next;
    renderDashboard();
    return "saved";
  };

  if (storageSynced && navigator.locks) return navigator.locks.request(storageKey, apply);
  return apply();
}

function showScreen(showDashboard) {
  dashboardScreen.hidden = !showDashboard;
  loginScreen.hidden = showDashboard;
  if (showDashboard) renderDashboard();
  window.scrollTo(0, 0);
  byId(showDashboard ? "dashboard-title" : "login-title").focus({ preventScroll: true });
}

function notify(message) {
  feedback.textContent = message;
  clearTimeout(feedbackTimer);
  feedbackTimer = setTimeout(() => { feedback.textContent = ""; }, 5500);
}

function setMetric(id, cents) {
  const metric = byId(id);
  metric.textContent = formatMoney(cents);
  metric.classList.toggle("negative", cents < 0);
}

function renderProjection() {
  projection = projectBalance(entries, today, horizon);
  const { current, projected, end, dueTotals, firstNegative, lowest, overdueCount } = projection;
  setMetric("balance", current);
  setMetric("projected", projected);
  setMetric("due-in", dueTotals.in);
  setMetric("due-out", dueTotals.out);

  const endLabel = "Até " + dateLabel(end);
  byId("projected-note").textContent = "Em " + horizon + " dias · " + dateLabel(end);
  byId("due-in-note").textContent = endLabel;
  byId("due-out-note").textContent = endLabel;
  byId("forecast-period").textContent = "De hoje até " + dateLabel(end, "long");

  const alert = byId("forecast-status");
  byId("forecast-insight").classList.toggle("warning", Boolean(firstNegative));
  byId("insight-label").textContent = firstNegative ? "Primeiro dia com saldo negativo" : "Menor saldo previsto";
  alert.textContent = firstNegative ? dateLabel(firstNegative.date) : formatMoney(lowest.balance);
  byId("insight-detail").textContent = firstNegative
    ? "Saldo previsto de " + formatMoney(firstNegative.balance)
    : "em " + dateLabel(lowest.date);
  byId("overdue-note").hidden = overdueCount === 0;
  forecastCanvas.setAttribute("aria-label", "Saldo diário projetado. Hoje " + formatMoney(projection.points[0].balance) +
    ". Em " + dateLabel(end) + ", " + formatMoney(projected) + ".");
  drawForecast(forecastCanvas, projection);
}

function rowFor(entry) {
  const row = byId("entry-row").content.firstElementChild.cloneNode(true);
  const date = entry.settledOn ?? entry.dueOn;
  const status = statusOf(entry, today);
  const outgoing = entry.kind === "out";
  row.dataset.entryId = entry.id;
  row.id = "row-" + entry.id;

  const icon = row.querySelector(".movement-icon");
  icon.classList.add(entry.kind);
  icon.textContent = outgoing ? "↓" : "↑";
  row.querySelector(".movement-name").textContent = entry.title;
  row.querySelector(".cell-category").textContent = categories[entry.category];

  const primaryDate = row.querySelector(".primary-date");
  primaryDate.dateTime = date;
  primaryDate.textContent = dateLabel(date, "long");
  if (entry.settledOn && entry.dueOn && entry.dueOn !== entry.settledOn) {
    row.querySelector(".due-date").textContent = "Venc. " + dateLabel(entry.dueOn);
  }
  const chip = row.querySelector(".status-chip");
  chip.classList.add(status);
  chip.textContent = statusLabels[status];

  const value = row.querySelector(".movement-value");
  value.classList.add(entry.kind);
  value.textContent = formatMoney(outgoing ? -entry.cents : entry.cents, true);

  const settle = row.querySelector('[data-action="settle"]');
  settle.hidden = Boolean(entry.settledOn);
  settle.textContent = outgoing ? "Marcar como pago" : "Marcar como recebido";
  row.querySelector('[data-action="receipt"]').hidden = !entry.receipt;
  for (const button of row.querySelectorAll("[data-action]")) {
    button.setAttribute("aria-label", button.textContent + " · " + entry.title);
  }
  return row;
}

function renderLedger() {
  const filterValues = Object.fromEntries(new FormData(filters));
  const visibleEntries = filterEntries(entries, filterValues, today);
  const filtered = Object.values(filterValues).some(Boolean);
  const count = visibleEntries.length;
  byId("movement-count").textContent = filtered
    ? count + " de " + entries.length + " lançamentos"
    : count + (count === 1 ? " lançamento" : " lançamentos");
  tableBody.replaceChildren(...visibleEntries.map(rowFor));
  tableScroll.hidden = count === 0;
  byId("empty-state").hidden = count > 0;
  byId("empty-message").textContent = filtered
    ? "Nenhum lançamento corresponde aos filtros."
    : "Adicione um lançamento para começar.";
  byId("clear-filters").hidden = !filtered;
  const storageNote = byId("storage-note");
  storageNote.hidden = storageMessage.length === 0;
  storageNote.textContent = storageMessage;
}

function renderUpcoming() {
  const pending = filterEntries(entries, { status: "pending" }, today).slice(0, 4);
  const rows = pending.map((entry) => {
    const row = byId("upcoming-row").content.firstElementChild.cloneNode(true);
    const outgoing = entry.kind === "out";
    const overdue = statusOf(entry, today) === "overdue";
    const icon = row.querySelector(".movement-icon");
    icon.classList.toggle("out", outgoing);
    icon.textContent = outgoing ? "↓" : "↑";
    row.querySelector(".movement-name").textContent = entry.title;

    const status = row.querySelector(".upcoming-status");
    status.textContent = overdue ? "Vencido" : outgoing ? "A pagar" : "A receber";
    status.classList.toggle("overdue", overdue);
    const date = row.querySelector("time");
    date.dateTime = entry.dueOn;
    const style = entry.dueOn.slice(0, 4) === today.slice(0, 4) ? "short" : "long";
    date.textContent = dateLabel(entry.dueOn, style);

    const amount = row.querySelector(".movement-value");
    amount.classList.toggle("out", outgoing);
    amount.textContent = formatMoney(entry.cents);
    return row;
  });

  byId("upcoming-list").replaceChildren(...rows);
  byId("upcoming-empty").hidden = rows.length > 0;
}

function renderDashboard() {
  today = currentDate();
  renderProjection();
  renderUpcoming();
  drawWeekly(entries, today, {
    axis: byId("axis"), bars: byId("bars"), periods: byId("periods"),
    chart: byId("weekly-chart"), label: byId("weekly-period")
  });
  renderLedger();
}

function setChartView(view) {
  const forecast = view === "forecast";
  byId("forecast-view").hidden = !forecast;
  byId("weekly-view").hidden = forecast;
  byId("chart-toggle").textContent = forecast ? "Ver movimentação semanal" : "Ver projeção do saldo";
  if (forecast) drawForecast(forecastCanvas, projection);
}

function setHorizon(days) {
  horizon = days;
  for (const button of document.querySelectorAll("[data-days]")) {
    button.setAttribute("aria-pressed", String(Number(button.dataset.days) === horizon));
  }
  renderProjection();
}

function updateEditor() {
  const kind = new FormData(transactionForm).get("kind");
  const pending = editorStatus.value === "pending";
  byId("settled-option").textContent = kind === "in" ? "Recebido" : "Pago";
  byId("settled-date-label").textContent = kind === "in" ? "Data do recebimento" : "Data do pagamento";
  byId("due-field").hidden = !pending;
  byId("settled-field").hidden = pending;
  dueDate.disabled = !pending;
  settledDate.disabled = pending;
  editorReceipt.setKind(kind);
}

function openEditor(entry = null) {
  editingEntry = entry;
  transactionForm.reset();
  const date = currentDate();
  const kind = entry?.kind ?? "in";
  transactionForm.elements.namedItem("kind").value = kind;
  editorCategory.value = entry?.category ?? "sales";
  editorStatus.value = entry && !entry.settledOn ? "pending" : "settled";
  description.value = entry?.title ?? "";
  amount.value = entry ? formatMoney(entry.cents).replace(/^R\$\s*/, "") : "";
  dueDate.value = entry?.dueOn ?? entry?.settledOn ?? date;
  settledDate.value = entry?.settledOn ?? date;
  settledDate.max = date;

  for (const field of [description, amount, dueDate, settledDate]) field.setCustomValidity("");
  reportError("editor-message");
  editorReceipt.reset(kind, entry?.receipt);
  byId("dialog-title").textContent = entry ? "Editar lançamento" : "Novo lançamento";
  byId("save-entry").textContent = entry ? "Salvar alterações" : "Adicionar";
  updateEditor();
  transactionDialog.showModal();
}

function revealRow(row) {
  const tableTop = tableScroll.getBoundingClientRect().top;
  tableScroll.scrollTop += row.getBoundingClientRect().top - tableTop - 42;
}

function focusRow(id) {
  const row = byId("row-" + id);
  if (!row) return false;
  revealRow(row);
  row.querySelector('[data-action="edit"]').focus({ preventScroll: true });
  return true;
}

function reportError(id, message = "") {
  const element = byId(id);
  element.textContent = message;
  element.hidden = !message;
}

function saveError(receipt) {
  return receipt
    ? "Falha ao salvar o comprovante neste navegador. Tente novamente ou limpe a seleção para salvar o lançamento."
    : "Falha ao salvar as alterações neste navegador. Tente novamente.";
}

function sameEntry(current, previous) {
  const fields = ["kind", "title", "cents", "category", "dueOn", "settledOn"];
  return current && fields.every((field) => current[field] === previous[field]) &&
    current.receipt?.id === previous.receipt?.id;
}

function openConfirmation(action, entry = null) {
  pendingConfirmation = { action, entry };
  const deleting = action === "delete";
  byId("confirm-title").textContent = deleting ? "Excluir lançamento?" : "Restaurar dados de exemplo?";
  byId("confirm-description").textContent = deleting
    ? "O lançamento “" + entry.title + "” será removido" + (entry.receipt ? " com seu comprovante." : " do extrato.")
    : "Os exemplos vão substituir os lançamentos de teste e seus comprovantes neste navegador.";
  reportError("confirm-message");
  byId("confirm-action").textContent = deleting ? "Excluir lançamento" : "Restaurar dados";
  byId("confirm-action").classList.toggle("button-danger", deleting);
  confirmDialog.showModal();
}

function openSettlement(entry) {
  settlingEntry = entry;
  const label = entry.kind === "out" ? "Confirmar pagamento" : "Confirmar recebimento";
  byId("settlement-title").textContent = label;
  byId("settlement-action").textContent = label;
  byId("settlement-description").textContent = entry.title + " · " + formatMoney(entry.cents);
  settlementReceipt.reset(entry.kind, entry.receipt);
  reportError("settlement-message");
  settlementDialog.showModal();
}

function openReceipt(entry) {
  const { blob, name } = entry.receipt;
  receiptUrl = URL.createObjectURL(blob);
  byId("receipt-title").textContent = entry.kind === "out" ? "Comprovante de pagamento" : "Comprovante de recebimento";
  byId("receipt-entry").textContent = entry.title + " · " + formatMoney(entry.cents);
  byId("receipt-filename").textContent = name;
  byId("receipt-open").href = receiptUrl;
  const download = byId("receipt-download");
  download.href = receiptUrl;
  download.download = name;

  const preview = byId("receipt-preview");
  preview.hidden = !blob.type.startsWith("image/");
  if (!preview.hidden) preview.src = receiptUrl;
  receiptDialog.showModal();
}

for (const select of [editorCategory, byId("filter-category")]) {
  for (const [value, label] of Object.entries(categories)) select.add(new Option(label, value));
}

byId("login-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const button = event.currentTarget.querySelector('[type="submit"]');
  if (button.disabled) return;
  button.disabled = true;
  try {
    await ledgerReady;
    showScreen(true);
  } finally {
    button.disabled = false;
  }
});

byId("logout").addEventListener("click", () => {
  feedback.textContent = "";
  clearTimeout(feedbackTimer);
  showScreen(false);
});

byId("new-transaction").addEventListener("click", () => openEditor());
byId("restore").addEventListener("click", () => openConfirmation("restore"));
for (const dialog of [transactionDialog, confirmDialog, settlementDialog, receiptDialog]) {
  const isSubmitting = () => dialog.querySelector('button[type="submit"]')?.disabled;
  dialog.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click", () => {
      if (!isSubmitting()) dialog.close();
    });
  });
  dialog.addEventListener("cancel", (event) => {
    if (isSubmitting()) event.preventDefault();
  });
}

receiptDialog.addEventListener("close", () => {
  byId("receipt-preview").removeAttribute("src");
  byId("receipt-open").removeAttribute("href");
  byId("receipt-download").removeAttribute("href");
  URL.revokeObjectURL(receiptUrl);
  receiptUrl = undefined;
});

for (const button of document.querySelectorAll("[data-days]")) {
  button.addEventListener("click", () => setHorizon(Number(button.dataset.days)));
}
byId("chart-toggle").addEventListener("click", () => {
  setChartView(byId("forecast-view").hidden ? "forecast" : "weekly");
});

filters.addEventListener("submit", (event) => event.preventDefault());
filters.addEventListener("change", () => {
  tableScroll.scrollTop = 0;
  renderLedger();
});

byId("clear-filters").addEventListener("click", () => {
  filters.reset();
  renderLedger();
  filters.elements.namedItem("period").focus();
});

tableBody.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const entry = entries.find(({ id }) => id === button.closest("tr").dataset.entryId);
  if (!entry) return;
  if (button.dataset.action === "edit") openEditor(entry);
  if (button.dataset.action === "delete") openConfirmation("delete", entry);
  if (button.dataset.action === "settle") openSettlement(entry);
  if (button.dataset.action === "receipt" && entry.receipt) openReceipt(entry);
});

transactionForm.addEventListener("change", (event) => {
  if (event.target.name === "kind" && !editingEntry && ["sales", "suppliers"].includes(editorCategory.value)) {
    editorCategory.value = event.target.value === "in" ? "sales" : "suppliers";
  }
  if (event.target.name === "kind" || event.target === editorStatus) updateEditor();
});

for (const field of [description, amount, dueDate, settledDate]) {
  field.addEventListener("input", () => field.setCustomValidity(""));
}

transactionForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const title = description.value.trim();
  const cents = parseCents(amount.value);
  const pending = editorStatus.value === "pending";
  const dateInput = pending ? dueDate : settledDate;

  if (!title) {
    description.setCustomValidity("Informe a descrição do lançamento.");
    description.reportValidity();
    return;
  }
  if (cents === null) {
    amount.setCustomValidity("Informe um valor em reais maior que zero, como 150,00.");
    amount.reportValidity();
    return;
  }
  if (!validDate(dateInput.value) || (!pending && dateInput.value > currentDate())) {
    dateInput.setCustomValidity("Informe uma data válida para este lançamento.");
    dateInput.reportValidity();
    return;
  }

  const previous = editingEntry;
  const entry = {
    id: previous?.id ?? crypto.randomUUID(),
    title, cents,
    kind: new FormData(transactionForm).get("kind"),
    category: editorCategory.value,
    dueOn: pending ? dueDate.value : previous?.dueOn ?? null,
    settledOn: pending ? null : settledDate.value
  };

  const submit = byId("save-entry");
  if (submit.disabled) return;
  submit.disabled = true;
  reportError("editor-message");
  try {
    const receipt = await editorReceipt.value();
    if (receipt === undefined) return;
    entry.receipt = receipt;

    const result = await updateEntries((latest) => {
      if (!previous) return [...latest, entry];
      const current = latest.find(({ id }) => id === previous.id);
      if (!sameEntry(current, previous)) return null;
      return latest.map((item) => item.id === entry.id ? entry : item);
    });

    if (result === "invalid") {
      reportError("editor-message", "O valor total excede o limite da simulação.");
      return;
    }
    if (result === "storage-error") {
      reportError("editor-message", saveError(receipt));
      return;
    }
    if (result === "changed") {
      transactionDialog.close();
      notify("O lançamento mudou em outra aba. Abra o item novamente para editar.");
      return;
    }
    transactionDialog.close();

    if (previous) {
      if (!focusRow(entry.id)) filters.elements.namedItem("status").focus({ preventScroll: true });
    } else {
      const row = byId("row-" + entry.id);
      if (row) revealRow(row);
    }
    const message = previous ? "Lançamento atualizado." : pending ? "Lançamento agendado." : "Lançamento adicionado.";
    notify(message);
  } finally {
    submit.disabled = false;
  }
});

byId("settlement-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const entry = settlingEntry;
  const button = byId("settlement-action");
  if (button.disabled) return;
  button.disabled = true;
  reportError("settlement-message");

  try {
    const receipt = await settlementReceipt.value();
    if (receipt === undefined) return;

    const result = await updateEntries((latest) => {
      const current = latest.find((item) => item.id === entry.id);
      if (!sameEntry(current, entry) || current.settledOn) return null;
      const settled = { ...current, settledOn: currentDate(), receipt };
      return latest.map((item) => item.id === entry.id ? settled : item);
    });

    if (result === "storage-error" || result === "invalid") {
      reportError("settlement-message", saveError(receipt));
      return;
    }

    settlementDialog.close();
    if (result === "saved") {
      const action = entry.kind === "out" ? "Pagamento" : "Recebimento";
      notify(action + " confirmado. Saldo atual de " + formatMoney(projection.current) + ".");
    } else {
      notify("O lançamento já foi atualizado.");
    }
    if (!focusRow(entry.id)) filters.elements.namedItem("status").focus({ preventScroll: true });
  } finally {
    button.disabled = false;
  }
});

byId("confirm-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { action, entry } = pendingConfirmation;
  const button = byId("confirm-action");
  if (button.disabled) return;
  button.disabled = true;
  reportError("confirm-message");
  try {
    const result = action === "restore"
      ? await updateEntries(() => demoEntries(currentDate()))
      : await updateEntries((latest) => latest.filter(({ id }) => id !== entry.id));
    if (result !== "saved") {
      reportError("confirm-message", saveError());
      return;
    }

    if (action === "restore") {
      filters.reset();
      renderLedger();
      tableScroll.scrollTop = 0;
      setHorizon(7);
      setChartView("forecast");
      notify("Dados de exemplo restaurados.");
    } else {
      notify("Lançamento excluído.");
    }
    confirmDialog.close();
    const focus = action === "restore" ? byId("restore") : filters.elements.namedItem("status");
    focus.focus({ preventScroll: true });
  } finally {
    button.disabled = false;
  }
});

ledgerChannel?.addEventListener("message", async () => {
  if (!indexedStorage) return;
  const saved = await readLedger().catch(() => null);
  if (validLedger(saved)) {
    entries = saved;
    renderDashboard();
  }
});

window.addEventListener("storage", (event) => {
  if (indexedStorage || event.key !== storageKey || !storageSynced) return;
  entries = readSavedEntries() ?? entries;
  renderDashboard();
});

new ResizeObserver(() => {
  if (projection) drawForecast(forecastCanvas, projection);
}).observe(forecastCanvas);
