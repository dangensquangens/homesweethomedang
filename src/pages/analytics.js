import { calculate, createScenario, moneyRound } from '../finance.js';
import { dateLabel, emptyState, escapeHTML, number, rub, sectionHeader } from '../ui.js';

const colors = ['#b7788f', '#7d9677', '#9c87ae', '#c18e73', '#789caa', '#b6a36b'];
const filter = { month: '', category: '' };
const comparison = { scenarioId: '', query: '', limit: 12, additions: false };
const formatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const monthFormatter = new Intl.DateTimeFormat('ru-RU', { month: 'short', timeZone: 'UTC' });

const esc = (value) => escapeHTML(value ?? '');
const cash = (value) => value == null ? '—' : esc(rub(value));
const shortCash = (value) => esc(rub(value, { compact: true }));
const pct = (value) => `${formatter.format(value * 100)}%`;
const total = (list) => moneyRound(list.reduce((sum, value) => sum + (value || 0), 0));
const monthlyNames = (months) => months.map(({ start, label, index }) => {
  const date = start ? new Date(`${start}T12:00:00Z`) : null;
  const short = date && !Number.isNaN(date.valueOf()) ? monthFormatter.format(date).replace('.', '') : `${index + 1}`;
  return { short, full: label || `Месяц ${index + 1}` };
});

function color(value, index = 0) {
  return /^#[0-9a-f]{6}$/i.test(value || '') ? value : colors[index % colors.length];
}

function sign(value, format = cash) {
  if (!value) return format(0);
  return `${value > 0 ? '+' : '−'}${format(Math.abs(value))}`;
}

function chartCard(title, contents, opts = {}) {
  const summary = opts.summary == null ? '' : `<strong class="ml-chart-value money">${cash(opts.summary)}</strong>`;
  const label = opts.label ? `<p class="ml-chart-note">${esc(opts.label)}</p>` : '';
  return `<article class="card ml-chart ${opts.className || ''}" ${opts.interactive ? 'data-ml-chart' : ''}>
    <div class="ml-chart-heading"><h2>${esc(title)}</h2>${summary}</div>${label}${contents}</article>`;
}

function noChart(title, description = 'Выберите покупки, чтобы увидеть расчёт.', action = '') {
  return chartCard(title, `<div class="ml-chart-empty">${emptyState('Пока нет данных', description, action)}</div>`);
}

function chartMessage(text, attrs = '') {
  return `<p class="ml-chart-message" data-ml-message aria-live="polite" ${attrs}>${esc(text)}</p>`;
}

function legendItems(entries) {
  return `<div class="ml-chart-legend">${entries.map((entry, i) => `
    <button class="ml-legend-item" type="button" data-ml-point="${i}" data-ml-label="${esc(entry.detail)}" aria-pressed="false"
      style="--segment:${entry.color}">
      <span class="ml-legend-dot" aria-hidden="true"></span><span>${esc(entry.name)}</span><strong class="money">${cash(entry.value)}</strong>
    </button>`).join('')}</div>`;
}

export function chartDonut(model) {
  const categories = model.categories.filter((cat) => cat.plan > 0).sort((a, b) => b.plan - a.plan);
  const sum = total(categories.map((cat) => cat.plan));
  if (!sum) return noChart('Структура расходов');

  const top = categories.slice(0, 5);
  if (categories.length > 5) top.push({ name: 'Остальные статьи', plan: total(categories.slice(5).map((cat) => cat.plan)) });
  const entries = top.map((cat, i) => ({
    name: cat.name, value: cat.plan, color: color(cat.color, i), detail: `${cat.name} · ${rub(cat.plan)} · ${pct(cat.plan / sum)}`,
  }));
  const circumference = 2 * Math.PI * 44;
  let offset = 0;
  const paths = entries.map((entry, i) => {
    const length = entry.value / sum * circumference;
    const path = `<circle data-ml-mark="${i}" cx="61" cy="61" r="44" fill="none" stroke="${entry.color}"
      stroke-width="15" stroke-dasharray="${length.toFixed(5)} ${(circumference - length).toFixed(5)}"
      stroke-dashoffset="${(-offset).toFixed(5)}" transform="rotate(-90 61 61)"/>`;
    offset += length;
    return path;
  }).join('');

  return chartCard('Структура расходов', `<div class="ml-donut-layout">
    <div class="ml-donut" aria-hidden="true">
      <svg viewBox="0 0 122 122"><circle cx="61" cy="61" r="44" fill="none" stroke="var(--line)" stroke-width="15"/>${paths}</svg>
      <div class="ml-donut-caption"><strong>${shortCash(sum)}</strong><span>план</span></div>
    </div>${legendItems(entries)}</div>${chartMessage('Выберите статью, чтобы увидеть её долю.')}`,
  { interactive: true });
}

function barChart(title, labels, series, opts = {}) {
  const values = series.flatMap(({ values }) => values);
  if (!labels.length || !values.some((value) => value > 0)) {
    return noChart(title, opts.empty || 'Суммы появятся после добавления расходов.');
  }

  const max = Math.max(...values);
  const steps = max <= 5 ? 1 : Math.pow(10, Math.floor(Math.log10(max)) - 1);
  const ceiling = Math.ceil(max / (steps * 2)) * steps * 2;
  const group = labels.map(({ short, full }, i) => {
    const detail = `${full} · ${series.map(({ name, values }) => `${name} ${rub(values[i] || 0)}`).join(' · ')}`;
    const columns = series.map(({ color: fill, values }) => `<span class="ml-bar" style="--bar-size:${((values[i] || 0) / ceiling * 100).toFixed(4)}%;--segment:${fill}" aria-hidden="true"></span>`).join('');
    return `<button type="button" class="ml-bar-group" data-ml-point="${i}" data-ml-mark="${i}"
      data-ml-label="${esc(detail)}" aria-label="${esc(detail)}" aria-pressed="false">
      <span class="ml-bar-pair">${columns}</span><span class="ml-x-label" aria-hidden="true">${esc(short)}</span></button>`;
  }).join('');
  const legend = series.length > 1 ? `<ul class="ml-series-legend">${series.map(({ color: fill, name }) =>
    `<li style="--segment:${fill}"><span class="ml-legend-dot" aria-hidden="true"></span>${esc(name)}</li>`).join('')}</ul>` : '';

  return chartCard(title, `<div class="ml-bar-chart" aria-label="${esc(title)}">
    <div class="ml-y-labels" aria-hidden="true"><span>${shortCash(ceiling)}</span><span>${shortCash(ceiling / 2)}</span><span>0</span></div>
    <div class="ml-bars-scroll"><div class="ml-bar-groups" style="--groups:${labels.length}">${group}</div></div></div>
    ${legend}${chartMessage(opts.hint || 'Выберите столбец для просмотра суммы.')}`,
  { interactive: true, summary: opts.summary, label: opts.label });
}

export function chartMonths(model) {
  return barChart('Расходы по месяцам', monthlyNames(model.months), [
    { name: 'План', color: colors[0], values: model.months.map((month) => month.plan) },
  ]);
}

export function chartPlanFact(model) {
  const hasActual = model.months.some((month) => month.actual > 0);
  return barChart('План и факт', monthlyNames(model.months), [
    { name: 'План', color: colors[2], values: model.months.map((month) => month.plan) },
    { name: 'Факт', color: colors[1], values: model.months.map((month) => month.actual) },
  ], { label: hasActual ? undefined : 'В этом периоде пока нет записанных покупок.' });
}

function horizontal(title, rows, { empty, label } = {}) {
  if (!rows.length || !rows.some(({ value }) => value > 0)) return noChart(title, empty);
  const max = Math.max(...rows.map(({ value }) => value));
  return chartCard(title, `<ol class="ml-rank">${rows.map(({ name, value, note, color: fill }, i) => `
    <li><div class="ml-rank-label"><span>${esc(name)}${note ? `<small>${esc(note)}</small>` : ''}</span><strong class="money">${cash(value)}</strong></div>
      <span class="ml-meter" aria-hidden="true"><span style="--segment:${color(fill, i)};--bar-size:${(value / max * 100).toFixed(4)}%"></span></span>
    </li>`).join('')}</ol>`, { label });
}

export function chartExpenseTypes(model) {
  const regular = total(model.months.map((month) => month.regular));
  const setup = total(model.months.map((month) => month.setup));
  return horizontal('Разовые и регулярные расходы', [
    { name: 'Регулярные', value: regular, color: colors[1] },
    { name: 'Разовые', value: setup, color: colors[3] },
  ]);
}

function lineChart(title, labels, values, opts = {}) {
  if (!labels.length || values.some((value) => value == null)) {
    return noChart(title, opts.empty || 'Укажите начальную сумму и доход в настройках.', '<a class="btn secondary" href="#/settings">Настройки бюджета</a>');
  }

  const low = Math.min(0, ...values);
  const high = Math.max(0, ...values);
  const scale = Math.max(high - low, 1);
  const points = values.map((value, i) => [
    values.length === 1 ? 250 : 26 + 448 * i / (values.length - 1),
    21 + 101 * (high - value) / scale,
  ]);
  const zero = 21 + 101 * high / scale;
  const coordinates = points.map((point) => point.map((n) => n.toFixed(3)).join(',')).join(' ');
  const dots = points.map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="4.6" data-ml-mark="${i}"/>`).join('');
  const buttons = labels.map(({ short, full }, i) => {
    const detail = `${full} · ${rub(values[i])}`;
    return `<button class="ml-line-point" type="button" data-ml-point="${i}" data-ml-label="${esc(detail)}"
      aria-pressed="false" aria-label="${esc(detail)}">${esc(short)}</button>`;
  }).join('');
  return chartCard(title, `<div class="ml-line-scroll"><div class="ml-line-content" style="--groups:${labels.length}">
    <svg viewBox="0 0 500 144" class="ml-line-graphic" aria-hidden="true" focusable="false">
      <line x1="26" y1="21" x2="474" y2="21" class="ml-line-grid"/><line x1="26" y1="122" x2="474" y2="122" class="ml-line-grid"/>
      <line x1="26" y1="${zero}" x2="474" y2="${zero}" class="ml-line-zero"/>
      <polyline points="${coordinates}" class="ml-line-stroke"/>${dots}</svg>
    <div class="ml-line-labels">${buttons}</div></div></div>${chartMessage(opts.hint || 'Выберите месяц для просмотра суммы.')}`,
  { interactive: true, summary: opts.summary ?? values.at(-1), label: opts.label });
}

function progressCard(title, value, label, description) {
  const ratio = Math.max(0, Math.min(1, value || 0));
  return chartCard(title, `<strong class="ml-progress-value money">${pct(ratio)}</strong>
    <div class="ml-meter ml-meter-large" role="progressbar" aria-label="${esc(title)}" aria-valuemin="0" aria-valuemax="100"
      aria-valuenow="${Math.round(ratio * 100)}" aria-valuetext="${esc(label)}"><span style="--bar-size:${ratio * 100}%"></span></div>
    <p class="ml-progress-note">${esc(label)}</p><p class="ml-chart-note">${esc(description)}</p>`);
}

export function bindAnalyticsCharts(root) {
  if (root.dataset.mlChartsBound) return;
  root.dataset.mlChartsBound = 'true';
  const present = (point) => {
    const chart = point.closest('[data-ml-chart]');
    if (!chart) return;
    if (chart.dataset.mlSelected === point.dataset.mlPoint && chart.querySelector('[data-ml-message]')?.textContent === point.dataset.mlLabel) return;
    chart.dataset.mlSelected = point.dataset.mlPoint;
    chart.querySelectorAll('[data-ml-point]').forEach((item) => item.setAttribute('aria-pressed', String(item === point)));
    chart.querySelectorAll('[data-ml-mark]').forEach((item) => item.classList.toggle('is-current', item.dataset.mlMark === point.dataset.mlPoint));
    const message = chart.querySelector('[data-ml-message]');
    if (message) message.textContent = point.dataset.mlLabel;
  };
  for (const event of ['click', 'focusin', 'pointerover']) {
    root.addEventListener(event, (e) => {
      const point = e.target.closest?.('[data-ml-point]');
      if (point) present(point);
    });
  }
}

function filteredModel(model) {
  const category = model.categories.find((entry) => entry.id === filter.category);
  const period = model.months.find((month) => String(month.index) === filter.month);
  if (!category && !period) return model;

  const monthIndices = new Set((period ? [period] : model.months).map((month) => month.index));
  const inPeriod = (entry) => monthIndices.has(entry.periodMonth ?? entry.month);
  const inCategory = (entry) => !category || entry.categoryId === category.id;
  const included = (entry) => entry.role !== 'deposit' && entry.role !== 'refundable' && !entry.refundable;
  const occurrences = model.occurrences.filter((entry) => inPeriod(entry) && inCategory(entry) && included(entry));
  const actuals = model.actuals.filter((entry) => inPeriod(entry) && inCategory(entry) && included(entry));
  const planned = (entries) => total(entries.map((entry) => entry.planned));
  const spent = (entries) => total(entries.map((entry) => entry.amount));
  const relevantCategories = category ? [category] : model.categories;
  const categories = relevantCategories.map((entry) => ({
    ...entry,
    plan: planned(occurrences.filter(({ categoryId }) => categoryId === entry.id)),
    actual: spent(actuals.filter(({ categoryId }) => categoryId === entry.id)),
  }));
  const months = model.months.filter((month) => monthIndices.has(month.index)).map((month) => {
    const events = occurrences.filter((event) => event.month === month.index);
    if (!category) return month;
    return {
      ...month,
      plan: planned(events),
      actual: spent(actuals.filter((event) => (event.periodMonth ?? event.month) === month.index)),
      rent: planned(events.filter((event) => event.role === 'rent')),
      regular: planned(events.filter((event) => event.type === 'fixed' || event.type === 'variable')),
      setup: planned(events.filter((event) => event.type === 'oneTime' || event.type === 'conditional')),
    };
  });
  const rows = model.rows.filter(inCategory).map((row) => ({
    ...row, planned: planned(row.occurrences.filter((entry) => inPeriod(entry) && included(entry))),
  }));
  return { ...model, categories, rows, occurrences, actuals, months };
}

function limitList(model) {
  const monitored = model.categories.filter((category) => category.limit != null);
  const monthLimit = model.settings.budgetLimit;
  const monthLabel = monthLimit == null ? '' : `<li><span>Лимит на месяц</span><strong class="money">${cash(monthLimit)}</strong></li>`;
  if (!monitored.length && !monthLabel) return '';
  return chartCard('Лимиты расходов', `<ul class="ml-finance-list">${monthLabel}${monitored.map((category) => {
    const monthly = model.months.map((month) => month.byCategory?.[category.id] || 0);
    const max = Math.max(0, ...monthly);
    const exceeded = max > category.limit;
    return `<li><span>${esc(category.name)}<small class="${exceeded ? 'status-warning' : ''}">${exceeded ? `План выше лимита на ${cash(max - category.limit)}` : `До ${cash(max)} в месяц по плану`}</small></span><strong class="money">${cash(category.limit)}</strong></li>`;
  }).join('')}</ul>`);
}

function sourceModels(ctx) {
  const inherited = { startDate: ctx.scenario.settings.startDate, months: ctx.scenario.settings.months };
  const a = createScenario('research-a', 'Бюджетно-средний', 'a', ctx.data.checkedAt);
  const b = createScenario('research-b', 'Комфортный', 'b', ctx.data.checkedAt);
  return [a, b].map((scenario) => calculate(ctx.data, { ...scenario, settings: { ...scenario.settings, ...inherited } }));
}

function validChoice(ctx) {
  if (comparison.scenarioId && ctx.state.scenarios[comparison.scenarioId] && !['a', 'b'].includes(comparison.scenarioId)) return comparison.scenarioId;
  if (!['a', 'b'].includes(ctx.scenario.id)) return ctx.scenario.id;
  return Object.values(ctx.state.scenarios).find((sc) => !['a', 'b'].includes(sc.id))?.id || '';
}

function compareModels(ctx) {
  const models = sourceModels(ctx);
  const id = validChoice(ctx);
  const custom = id === ctx.scenario.id ? ctx.model : id ? calculate(ctx.data, ctx.state.scenarios[id]) : null;
  return custom ? [...models, custom] : models;
}

function scenarioChart(models) {
  return horizontal('Бюджеты сценариев', models.map((model, index) => ({
    name: model.scenario.name, value: model.totals.plan, color: colors[index],
  })));
}

function analyticsPage(ctx) {
  const { model } = ctx;
  const filtered = filteredModel(model);
  const balance = model.months.map((month) => month.balance);
  const labels = monthlyNames(model.months);
  const savings = balance.map((value) => value == null || model.settings.capital == null ? null : moneyRound(value - model.settings.capital));
  const cumulative = filtered.months.map((_, i) => total(filtered.months.slice(0, i + 1).map((month) => month.plan)));
  const rent = total(filtered.months.map((month) => month.rent));
  const plan = total(filtered.months.map((month) => month.plan));
  const largest = filtered.categories.filter((cat) => cat.plan > 0).sort((a, b) => b.plan - a.plan).slice(0, 5);
  const expensive = filtered.rows.filter((row) => row.role !== 'rent' && row.role !== 'deposit' && row.role !== 'refundable' && row.planned > 0)
    .sort((a, b) => b.planned - a.planned).slice(0, 5);
  const byCategory = new Map(model.categories.map((cat) => [cat.id, cat.name]));
  const models = compareModels(ctx);
  const charts = [
    chartDonut(filtered), chartMonths(filtered), chartPlanFact(filtered), chartExpenseTypes(filtered),
    horizontal('Самые затратные статьи', largest.map((cat) => ({ name: cat.name, value: cat.plan, color: cat.color }))),
    horizontal('Самые дорогие покупки и услуги', expensive.map((row) => ({ name: row.name, value: row.planned, note: byCategory.get(row.categoryId) }))),
    progressCard('Доля аренды', plan ? rent / plan : 0, `${rub(rent)} из ${rub(plan)}`, 'Аренда вместе с ЖКУ в выбранном периоде.'),
    lineChart('Расходы нарастающим итогом', monthlyNames(filtered.months), cumulative, { label: 'Плановые расходы с начала выбранного периода.' }),
    lineChart('Прогноз остатка денег', labels, balance, { label: 'Поступления и оттоки по всему сценарию.' }),
    lineChart('Прогноз накоплений', labels, savings, { summary: model.totals.savingsForecast, label: 'Изменение денег относительно суммы на старте за весь сценарий.' }),
    scenarioChart(models),
    progressCard('Прогресс обустройства', model.totals.progress, `Куплено ${number(model.totals.completed)} из ${number(model.totals.selected)}`, 'Прогресс по покупкам для всего сценария.'),
  ].join('');

  return {
    html: `${sectionHeader({ title: 'Аналитика', description: 'Посмотрите, на что уйдут деньги и где может не хватить средств.', actions: '<a class="btn secondary" href="#/compare">Сравнить сценарии</a>' })}
      <div class="card ml-analysis-filters" aria-label="Фильтры графиков">
        <label class="field">Период<select data-ml-period><option value="">Весь период</option>${model.months.map((month) =>
          `<option value="${month.index}" ${String(month.index) === filter.month ? 'selected' : ''}>${esc(month.label)}</option>`).join('')}</select></label>
        <label class="field">Статья<select data-ml-category><option value="">Все статьи</option>${model.categories.map((cat) =>
          `<option value="${esc(cat.id)}" ${cat.id === filter.category ? 'selected' : ''}>${esc(cat.name)}</option>`).join('')}</select></label>
        ${(filter.month || filter.category) ? '<button class="btn ghost" type="button" data-ml-reset>Сбросить фильтры</button>' : ''}
      </div>
      <div class="ml-analysis-grid">${charts}${limitList(model)}</div>`,
    bind(root) {
      bindAnalyticsCharts(root);
      const update = (key, value, selector) => {
        filter[key] = value;
        ctx.render();
        queueMicrotask(() => root.querySelector(selector)?.focus());
      };
      root.querySelector('[data-ml-period]')?.addEventListener('change', (event) => update('month', event.currentTarget.value, '[data-ml-period]'));
      root.querySelector('[data-ml-category]')?.addEventListener('change', (event) => update('category', event.currentTarget.value, '[data-ml-category]'));
      root.querySelector('[data-ml-reset]')?.addEventListener('click', () => {
        filter.month = '';
        update('category', '', '[data-ml-category]');
      });
    },
  };
}

function compareTable(labels, rows, caption) {
  return `<div class="table-wrap ml-compare-table" tabindex="0" role="region" aria-label="${esc(caption)}">
    <table role="table"><caption class="ml-sr-only">${esc(caption)}</caption><thead role="rowgroup"><tr role="row">${labels.map((label) => `<th role="columnheader" scope="col">${esc(label)}</th>`).join('')}</tr></thead>
    <tbody role="rowgroup">${rows.map((entry) => `<tr role="row"><th role="rowheader" scope="row">${entry[0]}</th>${entry.slice(1).map((value, index) =>
      `<td role="cell" data-column-label="${esc(labels[index + 1])}">${value}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
}

function compareDelta(a, b) {
  const difference = moneyRound(b - a);
  if (!difference) return `${cash(0)}`;
  return `${sign(difference)}${a > 0 ? `<small>${difference > 0 ? '+' : '−'}${pct(Math.abs(difference / a))}</small>` : ''}`;
}

function combinedMonths(models) {
  const count = Math.max(...models.map((model) => model.months.length));
  const labels = Array.from({ length: count }, (_, i) => `Месяц ${i + 1}`);
  return labels.map((label, index) => [esc(label), ...models.map((model) => cash(model.months[index]?.plan))]);
}

function modelLines(models) {
  return [
    ['За весь период', 'plan'], ['Обустройство', 'setup'], ['Средние регулярные расходы в месяц', 'monthlyRegular'],
    ['Необходимый чистый доход', 'minimumIncome'], ['Резерв', 'reserve'], ['Всего денег без будущего дохода', 'need'],
  ].map(([label, key]) => [esc(label), ...models.map(({ totals }) => cash(totals[key])), compareDelta(models[0].totals[key] || 0, models[1].totals[key] || 0)]);
}

function categoryLines(models) {
  const combined = new Map(models.flatMap((model) => model.categories).map(({ id, name }) => [id, name]));
  const lookups = models.map((model) => new Map(model.categories.map(({ id, plan }) => [id, plan])));
  return [...combined].map(([id, name]) => [esc(name), ...lookups.map((lookup) => cash(lookup.get(id) || 0)),
    compareDelta(lookups[0].get(id) || 0, lookups[1].get(id) || 0)]);
}

function drawItemDiff(models, target) {
  const lookups = models.map((model) => new Map(model.rows.map((row) => [row.id, row])));
  const allRows = new Map(models.flatMap((model) => model.rows).map((row) => [row.id, row]));
  const needle = comparison.query.trim().toLocaleLowerCase('ru-RU');
  const matches = [...allRows.values()].map((row) => {
    const entries = lookups.map((lookup) => lookup.get(row.id));
    const values = entries.map((entry) => entry?.planned || 0);
    return { row, values, priority: Math.max(...values) - Math.min(...values), canCopy: values[1] > 0 && !row.role };
  }).filter(({ row, priority, values }) => priority > 0 && (!comparison.additions || (!values[0] && values[1] > 0)) &&
      (!needle || `${row.name} ${row.subcategory}`.toLocaleLowerCase('ru-RU').includes(needle)))
    .sort((a, b) => b.priority - a.priority || a.row.name.localeCompare(b.row.name, 'ru-RU'));
  if (!matches.length) return emptyState('Нет позиций для сравнения', 'Попробуйте другой запрос или снимите фильтр.');
  const tableRows = matches.slice(0, comparison.limit).map(({ row, values, canCopy }) => [
    esc(row.name), ...values.map(cash), compareDelta(...values.slice(0, 2)),
    canCopy && target ? `<button type="button" class="btn secondary ml-copy-item" data-copy-item="${esc(row.id)}" aria-label="${esc(`Взять вариант Б для ${row.name}`)}">Вариант Б</button>` : '—',
  ]);
  return `${compareTable(['Позиция', ...models.map((model) => model.scenario.name), 'Б к А', 'Заменить'], tableRows, 'Разница по позициям')}
    ${matches.length > comparison.limit ? `<button type="button" class="btn secondary ml-load-more" data-ml-more>Показать ещё · ${number(matches.length - comparison.limit)}</button>` : ''}`;
}

function cloneDialog(ctx, base) {
  const label = base === 'a' ? 'бюджетно-среднего' : 'комфортного';
  ctx.openDialog({
    title: 'Новый сценарий',
    html: `<form data-ml-clone><p>Возьмём цены и покупки из ${label} сценария. Персональные платежи останутся в прежнем плане.</p>
      <label class="field">Название<input name="name" type="text" autocomplete="off" required maxlength="80" value="Мой бюджет"></label>
      <p class="status-warning" role="alert" data-ml-clone-error hidden></p>
      <div class="action-row"><button type="submit" class="btn primary">Создать сценарий</button></div></form>`,
    bind(root) {
      root.querySelector('[data-ml-clone]')?.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = new FormData(event.currentTarget).get('name')?.trim();
        const error = root.querySelector('[data-ml-clone-error]');
        if (!name) {
          error.hidden = false;
          error.textContent = 'Укажите название сценария.';
          return;
        }
        try {
          const id = ctx.store.addScenario({ name, base });
          if (!id) throw new Error('Scenario was not created');
          comparison.scenarioId = id;
          ctx.store.setActive(id);
          ctx.store.patchSettings({ startDate: ctx.scenario.settings.startDate, months: ctx.scenario.settings.months });
          ctx.closeDialog();
          ctx.notify('Сценарий создан.');
        } catch {
          error.hidden = false;
          error.textContent = 'Не удалось создать сценарий. Проверьте настройки хранения.';
        }
      });
    },
  });
}

function copyComfortItem(ctx, comfort, id, target) {
  const row = comfort.rows.find((entry) => entry.id === id);
  if (!row || row.price == null || !row.occurrences.length || !target) return;
  ctx.store.setActive(target);
  ctx.store.patchItem(id, {
    enabled: true, owned: false, price: row.price, periodicity: 'research',
    schedule: row.occurrences.map((entry, i) => ({ id: `comfort-${i}`, month: entry.month, quantity: entry.quantity })),
  });
  ctx.notify(`${row.name} перенесена в выбранный сценарий по цене Б.`, () => ctx.store.undo());
}

function comparisonPage(ctx) {
  const models = compareModels(ctx);
  const target = validChoice(ctx);
  const targetName = ctx.state.scenarios[target]?.name;
  const scenarioLabels = models.map((model) => model.scenario.name);
  const personal = Object.values(ctx.state.scenarios).filter((sc) => !['a', 'b'].includes(sc.id));
  return {
    html: `${sectionHeader({ title: 'Сравнение сценариев', description: 'Сопоставьте исходные сценарии со своим планом. А и Б сохранены из исследования переезда.' })}
      <p><a href="#/markets">Пять сценариев потребления и сравнение цен в Москве</a></p>
      <div class="ml-comparison-top">
        ${scenarioChart(models)}
        <article class="card ml-compare-controls"><h2>Свой сценарий</h2>
          ${personal.length ? `<label class="field">Сценарий для сравнения<select data-ml-select>${personal.map((sc) =>
            `<option value="${esc(sc.id)}" ${sc.id === target ? 'selected' : ''}>${esc(sc.name)}</option>`).join('')}</select></label>` : '<p class="muted">Создайте свой сценарий на основе А или Б.</p>'}
          <div class="action-row"><button type="button" class="btn secondary" data-ml-clone-base="a">Взять за основу А</button>
          <button type="button" class="btn secondary" data-ml-clone-base="b">Взять за основу Б</button></div>
        </article>
      </div>
      <article class="card ml-compare-section"><h2>Бюджет и доход</h2>${compareTable(['Показатель', ...scenarioLabels, 'Б к А'], modelLines(models), 'Сводные показатели по сценариям')}</article>
      <article class="card ml-compare-section"><h2>Расходы по месяцам</h2>${compareTable(['Период', ...scenarioLabels], combinedMonths(models), 'Расходы по месяцам')}</article>
      <article class="card ml-compare-section"><h2>Разница по статьям</h2>${compareTable(['Статья', ...scenarioLabels, 'Б к А'], categoryLines(models), 'Разница по статьям')}</article>
      <article class="card ml-compare-section"><h2>Разница по покупкам</h2>
        ${targetName ? `<p class="muted">Кнопка «Вариант Б» перенесёт цену и количества в сценарий «${esc(targetName)}».</p>` : ''}
        <div class="ml-compare-filter"><label class="field">Найти позицию<input data-ml-query type="search" value="${esc(comparison.query)}" placeholder="Например, чайник"></label>
          <label class="ml-analysis-check"><input data-ml-additions type="checkbox" ${comparison.additions ? 'checked' : ''}> Только дополнительные покупки Б</label></div>
        <div data-ml-diff>${drawItemDiff(models, target)}</div></article>`,
    bind(root) {
      root.querySelector('[data-ml-select]')?.addEventListener('change', (event) => {
        comparison.scenarioId = event.currentTarget.value;
        ctx.render();
        queueMicrotask(() => root.querySelector('[data-ml-select]')?.focus());
      });
      root.querySelectorAll('[data-ml-clone-base]').forEach((btn) => btn.addEventListener('click', () => cloneDialog(ctx, btn.dataset.mlCloneBase)));
      const refreshDiff = () => { root.querySelector('[data-ml-diff]').innerHTML = drawItemDiff(models, target); };
      root.querySelector('[data-ml-query]')?.addEventListener('input', (event) => {
        comparison.query = event.currentTarget.value;
        comparison.limit = 12;
        refreshDiff();
      });
      root.querySelector('[data-ml-additions]')?.addEventListener('change', (event) => {
        comparison.additions = event.currentTarget.checked;
        comparison.limit = 12;
        refreshDiff();
      });
      root.querySelector('[data-ml-diff]')?.addEventListener('click', (event) => {
        const item = event.target.closest('[data-copy-item]');
        if (item) copyComfortItem(ctx, models[1], item.dataset.copyItem, target);
        if (event.target.closest('[data-ml-more]')) {
          const index = comparison.limit;
          comparison.limit += 12;
          refreshDiff();
          const row = root.querySelectorAll('[data-ml-diff] tbody tr')[index];
          if (row) { row.tabIndex = -1; row.focus(); }
        }
      });
    },
  };
}

function financeList(entries) {
  return `<ul class="ml-finance-list">${entries.map(({ name, value, note }) => `<li>
    <span>${esc(name)}${note ? `<small>${esc(note)}</small>` : ''}</span><strong class="money">${cash(value)}</strong>
    </li>`).join('')}</ul>`;
}

function cushionMetric(title, value, description) {
  return `<article class="card ml-cushion-metric"><h2>${esc(title)}</h2><strong class="money">${cash(value)}</strong><p>${esc(description)}</p></article>`;
}

function cushionPage(ctx) {
  const { model } = ctx;
  const { totals, settings } = model;
  const conditionals = total(model.rows.filter((row) => row.type === 'conditional' && !['refundable','deposit','commission'].includes(row.role))
    .map((row) => row.forecast));
  const known = settings.income != null && settings.capital != null;
  const alert = !known ? `<div class="ml-cushion-callout card"><div><strong>Уточните поступления</strong><p>Укажите ${settings.income == null && settings.capital == null ? 'доход и сумму на старте' : settings.income == null ? 'доход' : 'сумму на старте'}, чтобы увидеть прогноз дефицита. Если поступлений не будет, введите 0.</p></div><a class="btn secondary" href="#/settings">Заполнить в настройках</a></div>`
    : totals.deficitDate ? `<div class="ml-cushion-callout card ml-deficit"><div><strong>Возможен дефицит</strong><p>По датам покупок и поступлений денег может не хватить начиная с ${esc(dateLabel(totals.deficitDate))}.</p></div><a class="btn secondary" href="#/calendar">Открыть календарь</a></div>`
      : `<div class="ml-cushion-callout card ml-no-deficit"><div><strong>Дефицит по текущему плану не ожидается</strong><p>Прогноз на конец периода · ${cash(totals.balance)}.</p></div></div>`;

  return {
    html: `${sectionHeader({ title: 'Финансовая подушка', description: 'Проверьте, сколько денег понадобится на старте и какой доход покрывает обычный месяц.' })}
      <div class="ml-cushion-top">
        ${cushionMetric('Минимум на старте', totals.minimumStart, 'Расходы первых семи дней с учётом дат поступлений.')}
        ${cushionMetric('Рекомендуемая сумма', totals.recommendedStart, 'Потребность первого месяца и резерв на весь период.')}
        ${cushionMetric('На весь период', totals.need, 'Включая возвратные платежи и резерв. До учёта будущего дохода.')}
      </div>${alert}
      <div class="ml-analysis-grid">
        <article class="card ml-compare-section"><h2>Сколько нужно подготовить</h2>${financeList([
          { name: 'Прогноз расходов', value: totals.forecast, note: 'Факт и оставшиеся покупки' },
          { name: 'Возвратный залог', value: totals.deposit, note: 'Деньги на время договора' },
          { name: 'Комиссия риелтора', value: totals.commission, note: 'Уже учтена в расходах' },
          { name: 'Выбранные условные покупки', value: conditionals, note: 'Уже учтены в расходах' },
          { name: `Финансовый резерв · ${number(settings.reserveRate)}%`, value: totals.reserve, note: 'Без аренды, возвратного залога и комиссии' },
          { name: 'С резервом, до учёта будущего дохода', value: totals.need },
          { name: 'На старте с учётом поступлений', value: totals.requiredCapital, note: totals.requiredCapital == null ? 'Требуется указать ежемесячный доход' : 'Наибольший ожидаемый разрыв по датам с резервом' },
        ])}</article>
        <article class="card ml-compare-section"><h2>Доход и накопления</h2>${financeList([
          { name: 'Регулярные расходы в месяц', value: totals.monthlyRegular },
          { name: 'Минимальный чистый доход', value: totals.minimumIncome },
          { name: 'Доход с накоплениями 10%', value: totals.income10 },
          { name: 'Доход с накоплениями 20%', value: totals.income20 },
          { name: 'Доход с накоплениями 30%', value: totals.income30 },
          { name: 'Подушка на три месяца', value: totals.buffer3 },
          { name: 'Подушка на шесть месяцев', value: totals.buffer6 },
          { name: 'Прогноз накоплений за период', value: totals.savingsForecast, note: `Цель · ${number(settings.savingRate)}% дохода` },
        ])}</article>
        ${lineChart('Прогноз остатка денег', monthlyNames(model.months), model.months.map((month) => month.balance))}
        <article class="card ml-compare-section"><h2>Как читать расчёт</h2>
          <p>Прогноз складывается из записанных покупок и ещё не оплаченных количеств. Поступления учитываются на указанные даты. Резерв отложен в день начала плана.</p>
          <p>Долгосрочная подушка покрывает обычные регулярные расходы. Доход с накоплениями равен месячным расходам, делённым на долю дохода, которую можно потратить.</p>
          <a class="btn secondary" href="#/settings">Настроить бюджет</a></article>
      </div>`,
    bind: bindAnalyticsCharts,
  };
}

export function renderAnalytics(ctx, route = 'analytics') {
  if (route === 'compare') return comparisonPage(ctx);
  if (route === 'cushion') return cushionPage(ctx);
  return analyticsPage(ctx);
}
