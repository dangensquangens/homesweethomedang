import { MAX_BACKUP_BYTES, exportSnapshot, validateSnapshot } from '../state.js';
import { dateLabel, escapeHTML, icon, rub, sectionHeader } from '../ui.js';

const MODES = [
  ['system', 'monitor', 'Как в системе'], ['light', 'sun', 'Светлая'], ['dark', 'moon', 'Тёмная'],
];
const PRESETS = [1, 3, 6, 12];
const AMOUNT_OPTIONS = { min: 0, max: 100_000_000, step: 0.01 };

function numericField(name, label, value, options = {}) {
  const { min = 0, max = 100_000_000, step = 0.01, required = false, hint = '', placeholder = 'Не задано' } = options;
  const fieldId = `settings-${name}`;
  return `<label class="field settings-field" for="${escapeHTML(fieldId)}">
    <span>${escapeHTML(label)}</span>
    <input id="${escapeHTML(fieldId)}" name="${escapeHTML(name)}" type="number" inputmode="${step === 1 ? 'numeric' : 'decimal'}"
      value="${escapeHTML(value ?? '')}" min="${min}" max="${max}" step="${step}" placeholder="${escapeHTML(placeholder)}"
      ${required ? 'required' : ''} ${hint ? `aria-describedby="${escapeHTML(fieldId)}-hint"` : ''}>
    ${hint ? `<small id="${escapeHTML(fieldId)}-hint">${escapeHTML(hint)}</small>` : ''}
  </label>`;
}

function dateField(name, label, value) {
  return `<label class="field settings-field"><span>${escapeHTML(label)}</span>
    <input name="${escapeHTML(name)}" type="date" min="1900-01-01" max="2199-12-31" value="${escapeHTML(value)}" required>
  </label>`;
}

const formError = '<p class="settings-form-error" data-form-error role="alert" hidden></p>';

function describeError(element, error, fallback = 'Проверьте введённые значения и попробуйте ещё раз.') {
  const feedback = element.querySelector('[data-form-error]');
  feedback.textContent = error instanceof Error ? error.message : fallback;
  feedback.hidden = false;
}

function readNumber(form, name) {
  const field = form.elements.namedItem(name);
  return field.value === '' ? null : field.valueAsNumber;
}

function savedToast(ctx, msg) {
  ctx.notify(ctx.store.getError() || msg);
}

function incomeList(scenario) {
  if (!scenario.incomes.length) return '<p class="muted settings-empty">Дополнительных поступлений пока нет.</p>';
  return `<ul class="settings-income-list">${[...scenario.incomes].sort((a, b) => a.date.localeCompare(b.date)).map(income => `
    <li class="settings-income-row">
      <div><strong>${escapeHTML(income.name)}</strong><small>${escapeHTML(dateLabel(income.date))}</small></div>
      <span class="money">${escapeHTML(rub(income.amount))}</span>
      <button type="button" class="btn ghost settings-icon-button" data-edit-income="${escapeHTML(income.id)}"
        aria-label="Изменить сумму: ${escapeHTML(income.name)}" title="Изменить">${icon('pencil', 17)}</button>
      <button type="button" class="btn ghost settings-icon-button" data-delete-income="${escapeHTML(income.id)}"
        aria-label="Удалить запись: ${escapeHTML(income.name)}" title="Удалить">${icon('trash', 17)}</button>
    </li>`).join('')}</ul>`;
}

function finances(scenario) {
  const s = scenario.settings;
  return `<section class="card settings-card settings-finances" aria-labelledby="settings-plan-title">
    <h2 id="settings-plan-title">Планирование</h2>
    <form data-settings-main class="stack">
      <fieldset><legend>Период и жильё</legend><div class="settings-field-grid">
        ${dateField('startDate', 'Начало планирования', s.startDate)}
        <div>
          ${numericField('months', 'Количество месяцев', s.months, { min: 1, max: 120, step: 1, required: true })}
          <div class="settings-presets" aria-label="Готовые периоды">${PRESETS.map(month => `
            <button type="button" class="btn ghost settings-preset" data-months="${month}" aria-pressed="${s.months === month}">${month} мес.</button>`).join('')}
          </div>
        </div>
        ${numericField('rent', 'Аренда, ₽/мес.', s.rent, { required: true })}
        ${numericField('utilities', 'ЖКУ отдельно, ₽/мес.', s.utilities, { required: true, hint: 'Укажите 0, если коммунальные платежи входят в аренду.' })}
        ${numericField('deposit', 'Возвратный залог, ₽', s.deposit, AMOUNT_OPTIONS)}
        ${numericField('commission', 'Комиссия риелтора, ₽', s.commission, AMOUNT_OPTIONS)}
      </div></fieldset>
      <fieldset><legend>Деньги и поступления</legend><div class="settings-field-grid">
        ${numericField('capital', 'Деньги на начало периода, ₽', s.capital, AMOUNT_OPTIONS)}
        ${numericField('income', 'Ежемесячный доход, ₽', s.income, { ...AMOUNT_OPTIONS, hint: 'Запишите сумму после налогов. Если дохода точно не будет, укажите 0.' })}
        ${numericField('incomeDay', 'День поступления дохода', s.incomeDay, { min: 1, max: 31, step: 1, required: true })}
        ${numericField('budgetLimit', 'Лимит расходов на месяц, ₽', s.budgetLimit, AMOUNT_OPTIONS)}
        ${numericField('reserveRate', 'Доля резерва, %', s.reserveRate, { max: 100, required: true, hint: 'Процент от подходящих расходов. Аренда, залог и комиссия исключаются.' })}
        ${numericField('savingRate', 'Доля дохода на накопления, %', s.savingRate, { max: 100, required: true })}
      </div></fieldset>
      <p class="muted settings-note">Аренда начисляется раз в месяц с даты начала плана. В коротком месяце платёж сдвигается на последний день. Для прогноза остатка укажите начальный капитал и ежемесячный доход.</p>
      ${formError}<div><button class="btn primary" type="submit">Сохранить настройки</button></div>
    </form>
  </section>`;
}

function scenarioManager(ctx) {
  const { state, scenario } = ctx;
  const canDelete = !['a', 'b', 'mine'].includes(scenario.id);
  return `<section class="card settings-card" aria-labelledby="settings-scenarios-title">
    <h2 id="settings-scenarios-title">Сценарии</h2>
    <p class="muted">У каждого сценария свои покупки, доходы и лимиты.</p>
    <label class="field settings-field"><span>Текущий сценарий</span>
      <select data-scenario-switch aria-label="Текущий сценарий">${Object.values(state.scenarios).map(item =>
        `<option value="${escapeHTML(item.id)}" ${item.id === state.activeId ? 'selected' : ''}>${escapeHTML(item.name)}</option>`).join('')}</select>
    </label>
    <div class="settings-actions">
      <button type="button" class="btn secondary" data-settings-action="new-scenario">${icon('plus', 17)} Новый сценарий</button>
      ${canDelete ? '<button type="button" class="btn ghost settings-danger" data-settings-action="delete-scenario">Удалить сценарий</button>' : ''}
    </div>
  </section>`;
}

function extraIncomes(scenario) {
  return `<section class="card settings-card" aria-labelledby="settings-extra-title">
    <h2 id="settings-extra-title">Дополнительные доходы</h2>
    <p class="muted">Укажите дату премии, подработки или перевода. Поступление появится в прогнозе на эту дату.</p>
    ${incomeList(scenario)}
    <div class="settings-actions"><button type="button" class="btn secondary" data-settings-action="new-income">${icon('plus', 17)} Добавить поступление</button></div>
  </section>`;
}

function limits(ctx) {
  const categories = ctx.model.categories;
  return `<section class="card settings-card" aria-labelledby="settings-limits-title">
    <h2 id="settings-limits-title">Лимиты по категориям</h2>
    <p class="muted">Лимит сравнивается с планом на весь выбранный период. Пустое поле оставляет категорию без лимита.</p>
    <details class="settings-limits">
      <summary>Настроить лимиты</summary>
      <form class="stack" data-settings-limits>
        <div class="settings-field-grid">${categories.map(category => numericField(`limit-${category.id}`,
          `${category.name}, ₽`, ctx.scenario.settings.limits[category.id])).join('')}</div>
        ${formError}<div><button class="btn primary" type="submit">Сохранить лимиты</button></div>
      </form>
    </details>
  </section>`;
}

function appearance(ctx) {
  return `<section class="card settings-card" aria-labelledby="settings-theme-title">
    <h2 id="settings-theme-title">Оформление</h2>
    <fieldset class="settings-themes"><legend class="settings-visually-hidden">Цветовая тема</legend>
      ${MODES.map(([key, symbol, label]) => `<label><input type="radio" name="settings-theme" value="${key}" ${ctx.state.theme === key ? 'checked' : ''}>
        <span>${icon(symbol, 18)} ${label}</span></label>`).join('')}
    </fieldset>
  </section>`;
}

function backups(ctx) {
  const error = ctx.store.getError();
  return `<section class="card settings-card" aria-labelledby="settings-data-title">
    <h2 id="settings-data-title">Мои данные</h2>
    <p class="muted">Бюджет хранится в этом браузере. Чтобы перенести его на другое устройство или не потерять при очистке данных сайта, скачайте копию JSON. В копии могут быть личные суммы и комментарии.</p>
    ${error ? `<p class="settings-form-error" role="status">${escapeHTML(error)}</p>` : ''}
    <p class="settings-form-error" data-import-status role="alert" hidden></p>
    <input type="file" accept=".json,application/json" data-import-file hidden>
    <div class="settings-actions">
      <button type="button" class="btn secondary" data-settings-action="export">${icon('download', 17)} Скачать копию JSON</button>
      <button type="button" class="btn secondary" data-settings-action="import">${icon('upload', 17)} Восстановить из копии</button>
    </div>
    <div class="settings-management">
      <button type="button" class="btn ghost" data-settings-action="restore">Вернуть исходные покупки</button>
      <button type="button" class="btn ghost settings-danger" data-settings-action="reset">Удалить мои данные</button>
    </div>
  </section>`;
}

function help() {
  return `<section class="card settings-card" aria-labelledby="settings-help-title">
    <h2 id="settings-help-title">Как вести бюджет</h2>
    <ol class="settings-help muted">
      <li>Выберите сценарий. Сверьте аренду, дату заселения и доступные деньги.</li>
      <li>В <a href="#/budget">конструкторе</a> отметьте уже имеющиеся вещи, оставьте нужные позиции и добавьте свои.</li>
      <li>После покупки внесите чек в <a href="#/actual">«План и факт»</a>. Несколько чеков можно связать с одной строкой плана.</li>
      <li>В <a href="#/analytics">аналитике</a> проверьте расходы. Сохраните копию JSON или скачайте отчёт в <a href="#/export">Excel</a>.</li>
    </ol>
  </section>`;
}

function openIncome(ctx, income) {
  ctx.openDialog({
    title: income ? 'Изменить поступление' : 'Дополнительное поступление',
    html: `<form class="stack" data-income-editor>
      <label class="field settings-field"><span>Название</span><input name="name" maxlength="120" placeholder="Например, премия"
        value="${escapeHTML(income?.name ?? '')}" required></label>
      ${numericField('amount', 'Сумма, ₽', income?.amount, { required: true })}
      ${dateField('date', 'Дата поступления', income?.date ?? ctx.scenario.settings.startDate)}
      ${formError}
      <button class="btn primary" type="submit">Сохранить поступление</button>
    </form>`,
    bind(root) {
      const form = root.querySelector('[data-income-editor]');
      form.addEventListener('submit', event => {
        event.preventDefault();
        try {
          ctx.store.saveIncome({ id: income?.id, name: form.elements.name.value, date: form.elements.date.value, amount: readNumber(form, 'amount') });
          ctx.closeDialog();
          savedToast(ctx, 'Поступление сохранено.');
        } catch (error) { describeError(form, error); }
      });
    },
  });
}

function createScenarioDialog(ctx) {
  ctx.openDialog({
    title: 'Новый сценарий',
    html: `<form class="stack" data-new-scenario>
      <label class="field settings-field"><span>Название</span><input name="name" maxlength="80" placeholder="Например, мой переезд" required></label>
      <label class="field settings-field"><span>На основе</span><select name="base">
        <option value="a">Бюджетно-средняя смета</option><option value="b">Комфортная смета</option>
        <option value="copy">Копия текущего бюджета</option></select></label>
      <p class="muted settings-note">Копия текущего бюджета включает покупки, фактические расходы и поступления. Чистая смета берёт цены и количества из исследования.</p>
      ${formError}<button type="submit" class="btn primary">Создать сценарий</button>
    </form>`,
    bind(root) {
      const form = root.querySelector('[data-new-scenario]');
      form.addEventListener('submit', event => {
        event.preventDefault();
        const base = form.elements.base.value;
        try {
          ctx.store.addScenario({ name: form.elements.name.value, base, copyFrom: base === 'copy' ? ctx.scenario.id : undefined });
          ctx.closeDialog();
          savedToast(ctx, 'Сценарий создан.');
        } catch (error) { describeError(form, error); }
      });
    },
  });
}

function downloadBackup(ctx) {
  const retained = exportSnapshot(ctx.store.get());
  const url = URL.createObjectURL(new Blob([retained], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `my-little-home-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  ctx.notify('Копия готова к скачиванию.');
}

function bindFinancialForms(root, ctx) {
  const main = root.querySelector('[data-settings-main]');
  const monthInput = main.elements.months;
  const presets = main.querySelectorAll('[data-months]');
  const syncPressed = () => presets.forEach(button => button.setAttribute('aria-pressed', Number(button.dataset.months) === monthInput.valueAsNumber));
  presets.forEach(button => button.addEventListener('click', () => { monthInput.value = button.dataset.months; syncPressed(); }));
  monthInput.addEventListener('input', syncPressed);
  main.addEventListener('submit', event => {
    event.preventDefault();
    try {
      const numericNames = ['rent', 'utilities', 'months', 'capital', 'income', 'incomeDay', 'reserveRate', 'savingRate', 'deposit', 'commission', 'budgetLimit'];
      const entries = numericNames.map(name => [name, readNumber(main, name)]);
      ctx.store.patchSettings({ startDate: main.elements.startDate.value, ...Object.fromEntries(entries) });
      savedToast(ctx, 'Настройки бюджета сохранены.');
    } catch (error) { describeError(main, error); }
  });

  const limitForm = root.querySelector('[data-settings-limits]');
  limitForm.addEventListener('submit', event => {
    event.preventDefault();
    try {
      const changed = { ...ctx.scenario.settings.limits };
      for (const category of ctx.model.categories) {
        const val = readNumber(limitForm, `limit-${category.id}`);
        if (val === null) delete changed[category.id];
        else changed[category.id] = val;
      }
      ctx.store.patchSettings({ limits: changed });
      savedToast(ctx, 'Лимиты сохранены.');
    } catch (error) { describeError(limitForm, error); }
  });
}

function bindSettings(root, ctx) {
  bindFinancialForms(root, ctx);
  root.querySelector('[data-scenario-switch]').addEventListener('change', event => ctx.store.setActive(event.target.value));
  root.querySelectorAll('[name="settings-theme"]').forEach(radio => radio.addEventListener('change', () => {
    if (radio.checked) { ctx.store.setTheme(radio.value); savedToast(ctx, 'Тема сохранена.'); }
  }));

  const fileInput = root.querySelector('[data-import-file]');
  const importStatus = root.querySelector('[data-import-status]');
  let latestRead = 0;
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files?.[0];
    fileInput.value = '';
    if (!file) return;
    const readId = ++latestRead;
    importStatus.hidden = true;
    try {
      if (file.size > MAX_BACKUP_BYTES) throw new Error('Файл резервной копии больше 3 МБ.');
      const candidate = validateSnapshot(await file.text(), ctx.data);
      if (readId !== latestRead || !root.isConnected) return;
      if (!await ctx.confirm({ title: 'Восстановить бюджет?', message: 'Эта копия заменит сценарии, покупки, поступления и настройки в браузере.', actionLabel: 'Восстановить' })) return;
      if (readId !== latestRead) return;
      ctx.store.replaceState(candidate);
      savedToast(ctx, 'Бюджет восстановлен из копии.');
    } catch (error) {
      if (readId !== latestRead || !root.isConnected) return;
      importStatus.textContent = error instanceof Error ? error.message : 'Не удалось прочитать файл.';
      importStatus.hidden = false;
    }
  });

  const actions = {
    'new-scenario': () => createScenarioDialog(ctx),
    'new-income': () => openIncome(ctx, null),
    'export': () => downloadBackup(ctx),
    'import': () => fileInput.click(),
    async 'delete-scenario'() {
      if (!await ctx.confirm({ title: 'Удалить сценарий?', message: `«${ctx.scenario.name}» и его записи будут удалены.`, actionLabel: 'Удалить' })) return;
      ctx.store.deleteScenario(ctx.scenario.id);
      savedToast(ctx, 'Сценарий удалён.');
    },
    async restore() {
      if (!await ctx.confirm({ title: 'Вернуть исходные покупки?', message: 'Изменённые и добавленные позиции текущего плана будут удалены. Оплаченные покупки, доходы и финансовые настройки сохранятся.', actionLabel: 'Вернуть' })) return;
      ctx.store.resetScenario();
      savedToast(ctx, 'Исходные покупки восстановлены.');
    },
    async reset() {
      if (!await ctx.confirm({ title: 'Удалить все мои данные?', message: 'Сценарии, покупки, поступления и настройки этого браузера будут удалены. Скачайте резервную копию заранее, если эти данные ещё нужны.', actionLabel: 'Удалить данные' })) return;
      ctx.store.resetAll();
      savedToast(ctx, 'Исходные настройки восстановлены.');
    },
  };

  root.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button || !root.contains(button)) return;
    if (Object.hasOwn(actions, button.dataset.settingsAction)) {
      try { await actions[button.dataset.settingsAction](); }
      catch (error) { ctx.notify(error instanceof Error ? error.message : 'Действие не выполнено.'); }
      return;
    }
    const incomeId = button.dataset.editIncome || button.dataset.deleteIncome;
    if (!incomeId) return;
    const income = ctx.scenario.incomes.find(row => row.id === incomeId);
    if (!income) return;
    if (button.dataset.editIncome) { openIncome(ctx, income); return; }
    if (!await ctx.confirm({ title: 'Удалить поступление?', message: `«${income.name}» будет исключено из прогноза.`, actionLabel: 'Удалить' })) return;
    ctx.store.deleteIncome(income.id);
    savedToast(ctx, 'Поступление удалено.');
  });
}

export function renderSettings(ctx) {
  return {
    html: `<div class="settings-page">
      ${sectionHeader({ title: 'Настройки', description: `Сценарий «${ctx.scenario.name}»` })}
      <div class="settings-layout">
        <div class="settings-column">${finances(ctx.scenario)}${limits(ctx)}</div>
        <div class="settings-column">${scenarioManager(ctx)}${extraIncomes(ctx.scenario)}${appearance(ctx)}${backups(ctx)}${help()}</div>
      </div>
    </div>`,
    bind(root) { bindSettings(root.querySelector('.settings-page') ?? root, ctx); },
  };
}
