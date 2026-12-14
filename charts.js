import { dateLabel, formatMoney, formatShortMoney, realizedWeeks } from "./cash-model.js";

function tickStep(rough) {
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(rough, 1)));
  const multiple = [1, 2, 2.5, 5, 10].find((value) => value * magnitude >= rough);
  return multiple * magnitude;
}

export function drawForecast(canvas, projection) {
  const { width, height } = canvas.getBoundingClientRect();
  const context = canvas.getContext("2d");
  if (!context || width < 100 || height === 0) return;

  const density = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * density);
  canvas.height = Math.round(height * density);
  context.scale(density, density);
  context.font = '12px system-ui, sans-serif';

  const { points, firstNegative } = projection;
  const amounts = points.map(({ balance }) => balance);
  const peak = Math.max(...amounts);
  const trough = Math.min(...amounts);
  const span = peak - trough;
  const minimumSpan = Math.max(Math.abs(peak) * .1, 100);
  const padding = Math.max(span * .03, (minimumSpan - span) / 2, 50);
  const lowerBound = trough < 0 ? trough - padding : Math.max(trough - padding, 0);
  const upperBound = Math.max(peak + padding, 0);
  const step = tickStep(Math.max((upperBound - lowerBound) / 4, 100));
  const low = Math.floor(lowerBound / step) * step;
  const high = Math.max(Math.ceil(upperBound / step) * step, low + step);
  const ticks = [];
  for (let tick = low; tick <= high; tick += step) {
    const label = formatShortMoney(tick);
    ticks.push({ tick, label, width: context.measureText(label).width });
  }

  const left = Math.max(...ticks.map((tick) => tick.width)) + 9;
  const right = width - 10;
  const top = 9;
  const bottom = height - 26;
  const last = points.length - 1;
  const x = (index) => left + (right - left) * index / last;
  const y = (amount) => bottom - (amount - low) / (high - low) * (bottom - top);

  const theme = getComputedStyle(canvas);
  const blue = theme.getPropertyValue("--blue").trim();
  const exit = theme.getPropertyValue("--exit").trim();
  const traceForecast = () => {
    context.moveTo(x(0), y(amounts[0]));
    for (let index = 1; index <= last; index += 1) {
      context.lineTo(x(index), y(amounts[index - 1]));
      context.lineTo(x(index), y(amounts[index]));
    }
  };

  if (low < 0) {
    context.fillStyle = theme.getPropertyValue("--exit-wash").trim();
    context.fillRect(left, y(0), right - left, bottom - y(0));
  } else {
    context.beginPath();
    traceForecast();
    context.lineTo(right, bottom);
    context.lineTo(left, bottom);
    context.closePath();
    context.fillStyle = theme.getPropertyValue("--chart-fill").trim();
    context.fill();
  }

  context.textBaseline = "middle";
  context.textAlign = "right";
  context.fillStyle = theme.getPropertyValue("--muted").trim();
  for (const { tick, label } of ticks) {
    const tickY = y(tick);
    context.beginPath();
    context.strokeStyle = theme.getPropertyValue(tick === 0 ? "--chart-zero" : "--line").trim();
    context.moveTo(left, tickY);
    context.lineTo(right, tickY);
    context.stroke();
    context.fillText(label, left - 7, tickY);
  }

  context.textBaseline = "top";
  const labelsFit = width < 450 ? 4 : last === 7 ? 8 : 6;
  for (let index = 0; index < labelsFit; index += 1) {
    const stepIndex = Math.round(index * last / (labelsFit - 1));
    context.textAlign = stepIndex === 0 ? "left" : stepIndex === last ? "right" : "center";
    const label = stepIndex === 0 ? "Hoje" : dateLabel(points[stepIndex].date, "numeric");
    context.fillText(label, x(stepIndex), bottom + 8);
  }

  context.beginPath();
  context.lineWidth = 2.5;
  context.lineJoin = "round";
  context.strokeStyle = blue;
  traceForecast();
  context.stroke();

  const mark = (index, color) => {
    context.beginPath();
    context.fillStyle = color;
    context.arc(x(index), y(amounts[index]), 4, 0, Math.PI * 2);
    context.fill();
  };
  mark(last, blue);
  if (firstNegative) {
    const index = points.indexOf(firstNegative);
    context.save();
    context.beginPath();
    context.setLineDash([4, 3]);
    context.lineWidth = 1;
    context.strokeStyle = exit;
    context.moveTo(x(index), top);
    context.lineTo(x(index), bottom);
    context.stroke();
    context.restore();
    mark(index, exit);
  }
}

export function drawWeekly(entries, today, { axis, bars, periods, chart, label }) {
  const weeks = realizedWeeks(entries, today);
  const peak = Math.max(...weeks.flatMap((week) => [week.in, week.out]));
  const step = tickStep(Math.max(peak / 4, 100));
  const scale = step * 4;
  const ticks = Array.from({ length: 5 }, (_, index) => {
    const tick = document.createElement("span");
    tick.textContent = formatShortMoney(step * (4 - index));
    return tick;
  });
  axis.replaceChildren(...ticks);

  const groups = [];
  const labels = [];
  const readings = [];
  for (const week of weeks) {
    const group = document.createElement("div");
    group.className = "week";
    for (const kind of ["in", "out"]) {
      const bar = document.createElement("span");
      const caption = kind === "in" ? "Entradas " : "Saídas ";
      bar.className = "bar " + kind;
      bar.style.height = (week[kind] / scale * 100) + "%";
      bar.title = caption + formatMoney(week[kind]);
      group.append(bar);
    }
    groups.push(group);

    const dateRange = document.createElement("span");
    dateRange.textContent = dateLabel(week.start, "numeric") + " a " + dateLabel(week.end, "numeric");
    labels.push(dateRange);
    readings.push(dateRange.textContent + ", entradas " + formatMoney(week.in) + ", saídas " + formatMoney(week.out));
  }

  const totals = weeks.reduce((total, week) => ({ in: total.in + week.in, out: total.out + week.out }), { in: 0, out: 0 });
  label.textContent = "Últimos 28 dias · Entradas " + formatMoney(totals.in) + " · Saídas " + formatMoney(totals.out);
  bars.replaceChildren(...groups);
  periods.replaceChildren(...labels);
  chart.setAttribute("aria-label", "Entradas e saídas confirmadas por semana. " + readings.join(". "));
}
