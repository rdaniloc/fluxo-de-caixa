import {
  categories, currentDate, dateLabel, demoEntries, filterEntries, formatMoney, parseCents,
  projectBalance, statusOf, validDate, validLedger
} from "./cash-model.js";
import { drawForecast, drawWeekly } from "./charts.js";

const storageKey = "fluxo-de-caixa.lancamentos.v1";
const unavailableStorage = "Neste navegador, os lançamentos de teste duram até recarregar a página.";
const statusLabels = { pending: "Pendente", overdue: "Vencido", received: "Recebido", paid: "Pago" };
const byId = (id) => document.getElementById(id);
const loginScreen = byId("login-screen");
const dashboardScreen = byId("dashboard-screen");
const transactionDialog = byId("transaction-dialog");
const transactionForm = byId("transaction-form");
const confirmDialog = byId("confirm-dialog");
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
let feedbackTimer;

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
  const apply = () => {
    const latest = storageSynced ? readSavedEntries() ?? entries : entries;
    const next = change(latest);

    if (next === null) {
      entries = latest;
      renderDashboard();
      return "changed";
    }
    if (!validLedger(next)) return "invalid";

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
  byId("editor-message").hidden = true;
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

function reportEditorError(message) {
  const element = byId("editor-message");
  element.textContent = message;
  element.hidden = false;
}

function openConfirmation(action, entry = null) {
  pendingConfirmation = { action, entry };
  const deleting = action === "delete";
  byId("confirm-title").textContent = deleting ? "Excluir lançamento?" : "Restaurar dados de exemplo?";
  byId("confirm-description").textContent = deleting
    ? "O lançamento “" + entry.title + "” será removido do extrato e dos cálculos."
    : "Os dados de exemplo vão substituir os lançamentos de teste deste navegador.";
  byId("confirm-action").textContent = deleting ? "Excluir lançamento" : "Restaurar dados";
  byId("confirm-action").classList.toggle("button-danger", deleting);
  confirmDialog.showModal();
}

async function settleEntry(entry, button) {
  button.disabled = true;
  try {
    const result = await updateEntries((latest) => {
      const pending = latest.find((item) => item.id === entry.id && !item.settledOn);
      if (!pending) return null;
      const date = currentDate();
      return latest.map((item) => item.id === entry.id ? { ...item, settledOn: date } : item);
    });
    if (result !== "saved") {
      notify("O lançamento já foi atualizado.");
    } else {
      const action = entry.kind === "out" ? "Pagamento" : "Recebimento";
      notify(action + " confirmado. Saldo atual de " + formatMoney(projection.current) + ".");
    }
    if (!focusRow(entry.id)) filters.elements.namedItem("status").focus({ preventScroll: true });
  } finally {
    button.disabled = false;
  }
}

for (const select of [editorCategory, byId("filter-category")]) {
  for (const [value, label] of Object.entries(categories)) select.add(new Option(label, value));
}

byId("login-form").addEventListener("submit", (event) => {
  event.preventDefault();
  showScreen(true);
});

byId("logout").addEventListener("click", () => {
  feedback.textContent = "";
  clearTimeout(feedbackTimer);
  showScreen(false);
});

byId("new-transaction").addEventListener("click", () => openEditor());
byId("restore").addEventListener("click", () => openConfirmation("restore"));
for (const dialog of [transactionDialog, confirmDialog]) {
  dialog.querySelectorAll("[data-close]").forEach((button) => {
    button.addEventListener("click", () => dialog.close());
  });
}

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
  if (button.dataset.action === "settle") void settleEntry(entry, button);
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
  submit.disabled = true;
  try {
    const result = await updateEntries((latest) => {
      if (!previous) return [...latest, entry];
      const current = latest.find(({ id }) => id === previous.id);
      if (!current || Object.keys(previous).some((key) => previous[key] !== current[key])) return null;
      return latest.map((item) => item.id === entry.id ? entry : item);
    });

    if (result === "invalid") {
      reportEditorError("O valor total excede o limite da simulação.");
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

byId("confirm-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const { action, entry } = pendingConfirmation;
  const button = byId("confirm-action");
  button.disabled = true;
  try {
    if (action === "restore") {
      await updateEntries(() => demoEntries(currentDate()));
      filters.reset();
      renderLedger();
      tableScroll.scrollTop = 0;
      setHorizon(7);
      setChartView("forecast");
      notify("Dados de exemplo restaurados.");
    } else {
      await updateEntries((latest) => latest.filter(({ id }) => id !== entry.id));
      notify("Lançamento excluído.");
    }
    confirmDialog.close();
    const focus = action === "restore" ? byId("restore") : filters.elements.namedItem("status");
    focus.focus({ preventScroll: true });
  } finally {
    button.disabled = false;
  }
});

window.addEventListener("storage", (event) => {
  if (event.key !== storageKey || !storageSynced) return;
  entries = readSavedEntries() ?? entries;
  renderDashboard();
});

new ResizeObserver(() => {
  if (projection) drawForecast(forecastCanvas, projection);
}).observe(forecastCanvas);
