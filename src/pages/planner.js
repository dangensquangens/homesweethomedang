import { moneyRound } from '../finance.js';
import {
  dateLabel, emptyState, escapeHTML, icon, number, parseMoney, rub, safeUrl, sectionHeader, signed,
} from '../ui.js';

const h = escapeHTML;
const PAGE_SIZE = 18;
const TYPE = { fixed: 'Постоянный', variable: 'Переменный', oneTime: 'Разовый', conditional: 'Условный' };
const STATUS = {
  required: 'Обязательная', recommended: 'Рекомендуемая', comfort: 'Для комфорта',
  conditional: 'Если нет дома', owned: 'Уже есть',
};
const PRIORITY = ['День заселения', 'Первая неделя', 'Первый месяц', 'Второй или третий месяц', 'На будущее'];
const CYCLE = { research: 'По графику', once: 'Разово', monthly: 'Каждый месяц', quarterly: 'Раз в квартал', yearly: 'Раз в год' };
const LOCKED_ROLES = new Set(['rent', 'deposit', 'commission']);
const ROUTES = {
  budget: ['Конструктор бюджета', 'Выберите расходы, настройте цены и распределите покупки по месяцам.'],
  shopping: ['Покупки', 'Отмечайте приобретённое и сохраняйте фактические расходы.'],
  catalog: ['Каталог', 'Исходные цены, фасовки и магазины из исследования.'],
  regular: ['Регулярные расходы', 'Аренда, платежи и повторяющиеся покупки на весь период.'],
  calendar: ['Календарь расходов', 'Что купить в день заселения и какие платежи предстоят дальше.'],
  actual: ['План и факт', 'Журнал покупок и остаток запланированных расходов.'],
};

const views = new Map();
const sortName = new Intl.Collator('ru', { sensitivity: 'base', numeric: true });
const dayTitle = new Intl.DateTimeFormat('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' });
const monthTitle = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function localView(ctx, route) {
  const key = `${ctx.scenario.id}/${route}`;
  if (!views.has(key)) {
    views.set(key, {
      query: '', category: '', state: route === 'catalog' || route === 'budget' ? 'all' : 'active',
      status: '', priority: '', type: '', min: '', max: '', month: '', subcategory: '',
      sort: route === 'catalog' ? 'name' : 'priority', page: 0, mode: 'calendar',
      period: '0', selectedDate: '', ledgerMonth: 'all',
    });
  }
  return views.get(key);
}

function selected(actual, expected) {
  return String(actual) === String(expected) ? ' selected' : '';
}

function check(value) {
  return value ? ' checked' : '';
}

function option(value, title, current) {
  return `<option value="${h(value)}"${selected(value, current)}>${h(title)}</option>`;
}

function categoryName(ctx, id) {
  return ctx.model.categories.find(category => category.id === id)?.name || 'Другое';
}

function categorySelect(ctx, name, current, extra = '') {
  return `<select name="${h(name)}">${extra}${ctx.model.categories.map(category => option(category.id, category.name, current)).join('')}</select>`;
}

function standardButton(action, label, { iconName = '', id = '', extra = '', kind = 'ghost' } = {}) {
  return `<button type="button" class="btn ${kind}" data-pl-action="${h(action)}"${id ? ` data-id="${h(id)}"` : ''} ${extra}>${iconName ? icon(iconName, 17) : ''}<span>${h(label)}</span></button>`;
}

function periodOptions(ctx, month) {
  return ctx.model.months.map((entry, index) => option(index, `${index + 1}. ${entry.label}`, month)).join('');
}

function amountField(name, label, value, { optional = false, hint = '' } = {}) {
  return `<label class="field">${h(label)}<input name="${h(name)}" type="text" inputmode="decimal" value="${h(value ?? '')}" ${optional ? '' : 'required'} autocomplete="off" placeholder="${h(hint)}"></label>`;
}

function todayISO() {
  const parts = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Europe/Moscow',
  }).formatToParts(new Date());
  const part = key => parts.find(entry => entry.type === key).value;
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function dayShift(iso, days) {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getRow(ctx, id) {
  return ctx.model.rows.find(row => row.id === id);
}

function isPurchased(row) {
  return row.actualQuantity > 0 && row.actualQuantity + 0.00001 >= row.quantity;
}

function isRegular(row, ctx) {
  const cycle = ctx.scenario.overrides[row.id]?.periodicity;
  return row.type === 'fixed' || row.type === 'variable' || ['monthly', 'quarterly', 'yearly'].includes(cycle);
}

function canToggle(row) {
  return !LOCKED_ROLES.has(row.role);
}

function accountFieldState(row) {
  if (row.owned) return 'Есть дома';
  if (isPurchased(row)) return 'Куплено';
  if (row.actualQuantity > 0) return 'Частично куплено';
  if (row.enabled) return 'В плане';
  return 'Вне плана';
}

function nextMonth(ctx, row) {
  return Math.min(row?.priority === 3 ? 1 : 0, ctx.model.months.length - 1);
}

function freshId() {
  return globalThis.crypto?.randomUUID?.() || `period-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function scheduleFor(ctx, row) {
  if (row && ctx.scenario.overrides[row.id]?.schedule?.length) {
    return ctx.scenario.overrides[row.id].schedule.map(entry => ({ ...entry }));
  }
  if (row?.occurrences?.length) {
    return row.occurrences.map(entry => ({ id: entry.id, month: entry.month, date: entry.date, quantity: entry.quantity }));
  }
  return [{ id: freshId(), month: nextMonth(ctx, row), quantity: 1 }];
}

function formError(form, message, target) {
  const error = form.querySelector('[data-pl-error]');
  error.textContent = message;
  error.hidden = false;
  target?.focus();
}

function formFoot(label, extra = '') {
  return `<p class="pl-form-error" data-pl-error role="alert" hidden></p><div class="pl-form-actions">${extra}<button type="submit" class="btn primary">${h(label)}</button></div>`;
}

function fieldValue(form, name) {
  return String(form.elements.namedItem(name)?.value ?? '').trim();
}

function fieldCheck(form, name) {
  return !!form.elements.namedItem(name)?.checked;
}

function toAmount(value) {
  if (!/^\d[\d\s]*(?:[.,]\d{1,2})?$/.test(value)) return null;
  const result = parseMoney(value);
  return Number.isFinite(result) && result >= 0 && result <= 1000000000 ? result : null;
}

function toQuantity(raw) {
  if (!/^\d+(?:[.,]\d{1,3})?$/.test(raw)) return null;
  const value = Number(raw.replace(',', '.'));
  return value > 0 && value <= 1000000 ? value : null;
}

function localButton(container, action, callback) {
  container.querySelector(`[data-pl-local="${action}"]`)?.addEventListener('click', callback);
}

function monthOfDate(ctx, iso) {
  return ctx.model.months.findIndex(month => iso >= month.start && iso <= month.end);
}

function scheduleLine(ctx, item, { lastMonth }) {
  const beyond = item.month > lastMonth ? option(item.month, `${item.month + 1}. За пределами периода`, item.month) : '';
  return `<div class="pl-schedule-line" data-entry="${h(item.id)}">
    <label class="field">Месяц<select data-entry-month>${periodOptions(ctx, item.month)}${beyond}</select></label>
    <label class="field">Количество<input type="text" data-entry-qty inputmode="decimal" value="${h(item.quantity)}" required></label>
    <label class="field">Точная дата<input type="date" data-entry-date value="${h(item.date || '')}"></label>
    <button class="pl-icon-btn" type="button" data-pl-local="remove-period" aria-label="Убрать покупку из графика">${icon('x', 17)}</button>
  </div>`;
}

function openEditor(ctx, row, { mode = 'edit', regular = false } = {}) {
  const creating = !row;
  const original = row ? ctx.scenario.overrides[row.id] || {} : {};
  const locked = row && LOCKED_ROLES.has(row.role);
  if (locked) {
    ctx.navigate('settings');
    return;
  }
  const schedule = scheduleFor(ctx, row);
  const lastMonth = ctx.model.months.length - 1;
  const category = row?.categoryId || ctx.model.categories.find(entry => entry.id !== 'rent')?.id;
  const editedPrice = row?.basketSpec ? row.fullPrice : row?.price;
  const alternatives = row?.basketSpec ? ctx.data.offers.filter(o =>
    o.item === row.basketSpec.id && o.unit === row.offer.unit && o.pack === row.offer.pack &&
    (o.regular ?? o.listed) != null) : [];
  const scopedMode = mode === 'schedule';
  const body = `<form class="pl-form" data-pl-editor>
    <div ${scopedMode ? 'hidden' : ''}>
      <label class="field">Название<input name="name" required maxlength="160" value="${h(row?.name ?? '')}" ${scopedMode ? 'disabled' : ''}></label>
      <div class="pl-field-grid">
        <label class="field">Категория${categorySelect(ctx, 'categoryId', category)}</label>
        <label class="field">Подкатегория<input name="subcategory" maxlength="80" value="${h(row?.subcategory || '')}"></label>
        ${alternatives.length > 1 ? `<label class="field">Предложение той же фасовки<select name="offerId">${alternatives.map(o => option(o.id, [o.store, o.channel, rub(o.regular ?? o.listed), o.availability].filter(Boolean).join(' · '), row.offer.id)).join('')}</select></label>` : ''}
        ${amountField('price', 'Цена за единицу, ₽', editedPrice, { optional: true, hint: 'Уточнить' })}
        ${row?.basketSpec ? `<label class="field">Потребность за год, упаковок / весовых единиц / услуг<input name="annual" type="number" min="0" max="100000" step="any" value="${row.annual}"></label>
          <label class="field">Моя доля оплаты, %<input name="share" type="number" min="0" max="100" step=".01" value="${row.share}"></label>
          ${row.basketSpec.kind !== 'event' ? `<label class="field">Запас на старте, уп.<input name="stock" type="number" min="0" max="100000" step="any" value="${row.stock}"></label>
          <label class="field">Доля списаний, %<input name="loss" type="number" min="0" max="99" step=".01" value="${row.loss}"></label>` : ''}` : ''}
        <label class="field">Единица<input name="unit" maxlength="200" value="${h(row?.unit || 'шт.')}"></label>
        <label class="field">Тип расхода<select name="type">${Object.entries(TYPE).map(([v, t]) => option(v, t, row?.type || (regular ? 'fixed' : 'oneTime'))).join('')}</select></label>
        <label class="field">Приоритет<select name="priority">${PRIORITY.map((t, i) => option(i, `P${i} · ${t}`, row?.priority ?? 2)).join('')}</select></label>
      </div>
      <label class="pl-check-field"><input name="enabled" type="checkbox"${check(row?.enabled ?? true)}> Включить в план</label>
      <label class="pl-check-field"><input name="owned" type="checkbox"${check(row?.owned)}> Уже есть дома</label>
    </div>
    <div class="pl-schedule-block">
      <label class="field">Периодичность<select name="periodicity">${Object.entries(CYCLE).map(([value, name]) => option(value, name, original.periodicity || (creating ? (regular ? 'monthly' : 'once') : 'research'))).join('')}</select></label>
      <p class="pl-note muted">Если указана точная дата, она определяет месяц покупки. При повторении обычно достаточно одной строки.</p>
      <div data-pl-schedule>${schedule.map(entry => scheduleLine(ctx, entry, { lastMonth })).join('')}</div>
      <button type="button" class="btn ghost" data-pl-local="add-period">${icon('plus', 17)} Добавить покупку в график</button>
    </div>
    <div ${scopedMode ? 'hidden' : ''}>
      <div class="pl-field-grid">
        <label class="field">Магазин<input name="store" value="${h(row?.store || '')}" maxlength="250"></label>
        <label class="field">Ссылка<input name="url" type="text" inputmode="url" value="${h(row?.url || '')}" maxlength="2000" placeholder="https://…"></label>
      </div>
      <label class="field">Комментарий<textarea name="note" rows="3" maxlength="3000">${h(row?.note || '')}</textarea></label>
    </div>
    ${formFoot(creating ? 'Добавить в список' : 'Сохранить', !creating && !scopedMode ? `<button type="button" class="btn secondary" data-pl-local="cancel-editor">Отмена</button>` : '')}
  </form>`;

  ctx.openDialog({
    title: creating ? 'Новый расход' : scopedMode ? `График · ${row.name}` : `Изменить · ${row.name}`,
    html: body,
    bind(container) {
      const form = container.querySelector('[data-pl-editor]');
      form.elements.offerId?.addEventListener('change', () => {
        const offer = alternatives.find(o => o.id === form.elements.offerId.value);
        form.elements.price.value = offer.regular ?? offer.listed;
        form.elements.store.value = offer.store;
        form.elements.url.value = offer.url;
        form.elements.name.value = offer.name;
        form.elements.note.value = offer.note || '';
      });
      const scheduleRegion = form.querySelector('[data-pl-schedule]');
      let scheduleChanged = creating || scopedMode;
      scheduleRegion.addEventListener('input', event => {
        scheduleChanged = true;
        const line = event.target.closest('[data-entry]');
        if (event.target.matches('[data-entry-month]')) {
          line.querySelector('[data-entry-date]').value = '';
        } else if (event.target.matches('[data-entry-date]') && event.target.value) {
          const month = monthOfDate(ctx, event.target.value);
          if (month >= 0) line.querySelector('[data-entry-month]').value = String(month);
        }
      });
      form.elements.namedItem('periodicity').addEventListener('change', () => { scheduleChanged = true; });
      scheduleRegion.addEventListener('click', event => {
        const button = event.target.closest('[data-pl-local="remove-period"]');
        if (!button) return;
        const line = button.closest('[data-entry]');
        const nearby = line.nextElementSibling || line.previousElementSibling;
        line.remove();
        scheduleChanged = true;
        (nearby?.querySelector('[data-entry-month]') || form.querySelector('[data-pl-local="add-period"]')).focus();
      });
      localButton(form, 'add-period', () => {
        if (scheduleRegion.children.length >= 100) return formError(form, 'Можно добавить до 100 строк графика.');
        const month = Math.min(scheduleRegion.children.length, lastMonth);
        scheduleRegion.insertAdjacentHTML('beforeend', scheduleLine(ctx, { id: freshId(), month, quantity: 1 }, { lastMonth }));
        scheduleChanged = true;
        scheduleRegion.lastElementChild.querySelector('[data-entry-qty]').focus();
      });
      localButton(form, 'cancel-editor', () => ctx.closeDialog());
      form.addEventListener('submit', event => {
        event.preventDefault();
        const patch = scopedMode ? {} : {
          name: fieldValue(form, 'name'), categoryId: fieldValue(form, 'categoryId'), subcategory: fieldValue(form, 'subcategory'),
          price: fieldValue(form, 'price') ? toAmount(fieldValue(form, 'price')) : null,
          unit: fieldValue(form, 'unit'), type: fieldValue(form, 'type'), priority: Number(fieldValue(form, 'priority')),
          enabled: fieldCheck(form, 'enabled'), owned: fieldCheck(form, 'owned'), store: fieldValue(form, 'store'),
          url: fieldValue(form, 'url'), note: fieldValue(form, 'note'),
        };
        if (row?.basketSpec && !scopedMode) {
          if (form.elements.offerId) patch.offerId = fieldValue(form, 'offerId');
          for (const key of ['annual','stock','loss','share']) {
            if (form.elements.namedItem(key)) patch[key] = Number(fieldValue(form,key));
          }
        }
        if (!scopedMode && !patch.name) return formError(form, 'Укажите название расхода.', form.elements.namedItem('name'));
        if (!scopedMode && fieldValue(form, 'price') && patch.price === null) return formError(form, 'Проверьте цену. Введите сумму с точностью до копеек.', form.elements.namedItem('price'));
        if (!scopedMode && patch.url && !safeUrl(patch.url)) return formError(form, 'Введите ссылку, которая начинается с https:// или http://.', form.elements.namedItem('url'));
        if (scheduleChanged || (!row?.basketSpec && !row?.occurrences?.length)) {
          patch.schedule = [];
          patch.periodicity = fieldValue(form, 'periodicity');
          for (const line of scheduleRegion.querySelectorAll('[data-entry]')) {
            const input = line.querySelector('[data-entry-qty]');
            const quantity = toQuantity(input.value.trim());
            const date = line.querySelector('[data-entry-date]').value;
            if (quantity === null) return formError(form, 'Укажите положительное количество с точностью до тысячных.', input);
            const month = date ? monthOfDate(ctx, date) : Number(line.querySelector('[data-entry-month]').value);
            if (date && month < 0) return formError(form, 'Дата выходит за период плана. Измените дату или продлите период в настройках.', line.querySelector('[data-entry-date]'));
            patch.schedule.push({ id: line.dataset.entry, month, quantity, ...(date ? { date } : {}) });
          }
          if (patch.enabled && !patch.owned && !patch.schedule.length) return formError(form, 'Добавьте количество и месяц покупки.');
        }
        if (!creating && !scopedMode && !Object.hasOwn(original, 'price') && patch.price === editedPrice) delete patch.price;
        try {
          if (creating) ctx.store.addItem(patch);
          else ctx.store.patchItem(row.id, patch);
        } catch {
          return formError(form, 'Проверьте поля и длину комментария. Изменения не сохранены.');
        }
        ctx.closeDialog();
        ctx.notify(creating ? 'Расход добавлен.' : 'Изменения сохранены.');
      });
    },
  });
}

function addCategory(ctx) {
  ctx.openDialog({
    title: 'Новая категория',
    html: `<form class="pl-form"><label class="field">Название<input name="name" type="text" required maxlength="80" placeholder="Например, ремонт"></label>${formFoot('Создать категорию')}</form>`,
    bind(container) {
      const form = container.querySelector('form');
      form.addEventListener('submit', event => {
        event.preventDefault();
        const name = fieldValue(form, 'name');
        if (!name) return formError(form, 'Укажите название категории.', form.elements.namedItem('name'));
        if (ctx.model.categories.some(category => sortName.compare(category.name, name) === 0)) return formError(form, 'Категория с таким названием уже есть.');
        try { ctx.store.addCategory({ name }); } catch { return formError(form, 'Проверьте название категории.'); }
        ctx.closeDialog();
        ctx.notify('Категория создана.');
      });
    },
  });
}

function addScenario(ctx) {
  ctx.openDialog({
    title: 'Сохранить новый сценарий',
    html: `<form class="pl-form"><label class="field">Название<input name="name" required maxlength="80" placeholder="Например, переезд летом"></label>
      <label class="field">Взять за основу<select name="base">${Object.values(ctx.state.scenarios).map(scenario => option(scenario.id, scenario.name, ctx.scenario.id)).join('')}</select></label>${formFoot('Создать сценарий')}</form>`,
    bind(container) {
      const form = container.querySelector('form');
      form.addEventListener('submit', event => {
        event.preventDefault();
        const name = fieldValue(form, 'name');
        const source = ctx.state.scenarios[fieldValue(form, 'base')];
        if (!name || !source) return formError(form, 'Укажите название и основу сценария.');
        try {
          const id = ctx.store.addScenario({ name, base: source.base, copyFrom: source.id });
          if (id) ctx.store.setActive(id);
        } catch { return formError(form, 'Сценарий не создан. Проверьте название.'); }
        ctx.closeDialog();
        ctx.notify('Новый сценарий сохранён.');
      });
    },
  });
}

const ITEM_FILTERS = {
  all: 'Все', active: 'В плане', inactive: 'Вне плана', purchased: 'Куплено',
  pending: 'Предстоит', owned: 'Есть дома', custom: 'Мои позиции',
};

const SORTS = {
  name: 'По названию', priority: 'По приоритету', price: 'По цене', total: 'По сумме',
  date: 'По дате покупки', category: 'По категории', schedule: 'По сроку',
};

function fold(value) {
  return String(value || '').toLocaleLowerCase('ru').replaceAll('ё', 'е').trim();
}

function active(row) {
  return row.enabled && !row.owned;
}

function matchState(row, kind) {
  switch (kind) {
    case 'active': return active(row);
    case 'inactive': return !row.enabled;
    case 'purchased': return row.actualQuantity > 0;
    case 'pending': return active(row) && !isPurchased(row);
    case 'owned': return row.owned;
    case 'custom': return row.user;
    default: return true;
  }
}

function rowsFor(ctx, route, state) {
  const search = fold(state.query).split(/\s+/).filter(Boolean);
  const min = toAmount(state.min);
  const max = toAmount(state.max);
  const categories = new Map(ctx.model.categories.map(category => [category.id, category.name]));
  const actualDates = new Map();
  if (state.sort === 'date') {
    for (const payment of ctx.model.actuals) {
      if (payment.itemId && (!actualDates.has(payment.itemId) || actualDates.get(payment.itemId) < payment.date)) actualDates.set(payment.itemId, payment.date);
    }
  }
  const filename = row => categories.get(row.categoryId) || '';
  const filtered = ctx.model.rows.filter(row => {
    if (route === 'regular' && !isRegular(row, ctx)) return false;
    if (state.category && row.categoryId !== state.category) return false;
    if (state.subcategory && row.subcategory !== state.subcategory) return false;
    if (!matchState(row, state.state) || (state.status && row.status !== state.status)) return false;
    if (state.type && row.type !== state.type) return false;
    if (state.priority !== '' && row.priority !== Number(state.priority)) return false;
    if (state.month !== '' && !row.occurrences.some(entry => entry.month === Number(state.month))) return false;
    if ((min !== null || max !== null) && (row.price == null || (min !== null && row.price < min) || (max !== null && row.price > max))) return false;
    const text = search.length ? fold([row.name, filename(row), row.subcategory, row.note, row.store].join(' ')) : '';
    return search.every(term => text.includes(term));
  });
  const byName = (a, b) => sortName.compare(a.name, b.name);
  const byDate = (a, b) => (actualDates.get(b.id) || '').localeCompare(actualDates.get(a.id) || '');
  const bySchedule = (a, b) => (a.occurrences[0]?.date || '9999-12-31').localeCompare(b.occurrences[0]?.date || '9999-12-31');
  const choose = {
    name: byName, priority: (a, b) => a.priority - b.priority,
    price: (a, b) => (a.price ?? Infinity) - (b.price ?? Infinity), total: (a, b) => b.planned - a.planned,
    date: byDate, category: (a, b) => sortName.compare(filename(a), filename(b)), schedule: bySchedule,
  }[state.sort] || byName;
  return filtered.sort((a, b) => choose(a, b) || byName(a, b));
}

function categoryCards(ctx, state) {
  const groups = new Map(ctx.model.categories.map(category => [category.id, { ...category, count: 0, on: 0 }]));
  for (const row of ctx.model.rows) {
    if (!canToggle(row) || row.owned) continue;
    const category = groups.get(row.categoryId);
    if (!category) continue;
    category.count += 1;
    if (row.enabled) category.on += 1;
  }
  return `<details class="card pl-category-card" data-pl-categories ${state.categoryOpen ? 'open' : ''}>
    <summary><span>${icon('layers', 18)} Расходы по категориям</span><span class="muted">Выбрать целиком</span></summary>
    <div class="pl-category-grid">${Array.from(groups.values()).map(category => {
      const partial = category.on > 0 && category.on < category.count;
      return `<div class="pl-category-row">
        <input type="checkbox" data-pl-category="${h(category.id)}" aria-label="Включить категорию ${h(category.name)}"${check(category.count > 0 && category.on === category.count)} ${!category.count ? 'disabled' : ''}${partial ? ' data-mixed="true" aria-checked="mixed"' : ''}>
        <button type="button" class="pl-category-link" data-pl-action="category" data-id="${h(category.id)}">${h(category.name)}</button>
        <span>${rub(category.plan)}</span>
      </div>`;
    }).join('')}</div>
  </details>`;
}

function summaryCards(items) {
  return `<div class="pl-stats">${items.map(([label, value, note = '']) => `<div class="card pl-stat">
    <span>${h(label)}</span><strong class="money">${h(value)}</strong>${note ? `<small>${h(note)}</small>` : ''}
  </div>`).join('')}</div>`;
}

function filterCount(state) {
  return ['status', 'priority', 'type', 'min', 'max', 'month', 'subcategory'].filter(key => state[key] !== '').length;
}

function filterDialog(ctx, state, refresh) {
  const subcategories = [...new Set(ctx.model.rows.map(item => item.subcategory).filter(Boolean))].sort(sortName.compare);
  ctx.openDialog({
    title: 'Фильтры покупок',
    html: `<form class="pl-form" data-pl-filters>
      <div class="pl-field-grid">
        <label class="field">Состояние<select name="state">${Object.entries(ITEM_FILTERS).map(([v, t]) => option(v, t, state.state)).join('')}</select></label>
        <label class="field">Важность<select name="status">${option('', 'Любая', state.status)}${Object.entries(STATUS).map(([v, t]) => option(v, t, state.status)).join('')}</select></label>
        <label class="field">Приоритет<select name="priority">${option('', 'Любой', state.priority)}${PRIORITY.map((t, i) => option(i, `P${i} · ${t}`, state.priority)).join('')}</select></label>
        <label class="field">Тип расхода<select name="type">${option('', 'Любой', state.type)}${Object.entries(TYPE).map(([v, t]) => option(v, t, state.type)).join('')}</select></label>
        <label class="field">Месяц<select name="month">${option('', 'Любой', state.month)}${periodOptions(ctx, state.month)}</select></label>
        <label class="field">Подкатегория<select name="subcategory">${option('', 'Любая', state.subcategory)}${subcategories.map(name => option(name, name, state.subcategory)).join('')}</select></label>
        ${amountField('min', 'Цена от, ₽', state.min, { optional: true })}
        ${amountField('max', 'Цена до, ₽', state.max, { optional: true })}
      </div>${formFoot('Применить', `<button type="button" class="btn secondary" data-pl-local="clear-filters">Сбросить</button>`)}
    </form>`,
    bind(container) {
      const form = container.querySelector('[data-pl-filters]');
      localButton(form, 'clear-filters', () => {
        for (const key of ['status', 'priority', 'type', 'min', 'max', 'month', 'subcategory']) state[key] = '';
        state.state = 'all';
        state.page = 0;
        ctx.closeDialog();
        refresh();
      });
      form.addEventListener('submit', event => {
        event.preventDefault();
        const data = Object.fromEntries(new FormData(form));
        for (const key of ['min', 'max']) {
          data[key] = data[key].trim();
          if (data[key] && toAmount(data[key]) === null) return formError(form, 'Проверьте границы цены.', form.elements.namedItem(key));
        }
        if (data.min && data.max && toAmount(data.min) > toAmount(data.max)) return formError(form, 'Нижняя граница выше верхней.');
        Object.assign(state, data, { page: 0 });
        ctx.closeDialog();
        refresh();
      });
    },
  });
}

function itemRow(ctx, row, route) {
  const locked = !canToggle(row);
  const fact = row.actualQuantity > 0;
  const spending = row.price == null ? 'Уточнить' : rub(row.price);
  const rowTotal = row.price == null && active(row) ? 'Уточнить' : rub(row.planned);
  const cycle = ctx.scenario.overrides[row.id]?.periodicity || 'research';
  const firstSlot = row.occurrences[0];
  const amountLabel = firstSlot ? `${number(row.quantity)} ${row.unit === 'шт.' ? 'шт.' : ''}`.trim() : '—';
  const detail = row.subcategory && row.subcategory !== categoryName(ctx, row.categoryId) ? ` · ${row.subcategory}` : '';
  const action = locked ? 'Настроить' : 'Изменить';
  const currencyIcon = active(row) && !row.owned ? 'wallet' : 'package';
  const buying = route !== 'catalog' && (row.role !== 'deposit' && row.role !== 'refundable') && (fact || active(row));

  return `<article class="pl-item" data-product="${h(row.id)}">
    <div class="pl-item-name">
      ${locked ? `<span class="pl-lock" title="Настраивается в финансовых параметрах">${icon(currencyIcon, 17)}</span>` : `<input data-pl-toggle="${h(row.id)}" type="checkbox" aria-label="Включить ${h(row.name)} в план"${check(row.enabled)}>`}
      <div class="pl-item-title">
        <button class="pl-detail-link" type="button" data-pl-action="detail" data-id="${h(row.id)}">${h(row.name)}</button>
        <span class="pl-meta">${h(categoryName(ctx, row.categoryId) + detail)}</span>
        <span class="pl-meta pl-mobile-only">${h(spending)} за единицу${firstSlot ? ` · ${h(amountLabel)}` : ''}</span>
      </div>
    </div>
    <div class="pl-item-cost"><span class="pl-meta">За единицу</span><span class="money">${h(spending)}</span></div>
    <div class="pl-item-plan"><span class="pl-meta">В плане</span><strong class="money">${h(rowTotal)}</strong></div>
    <div class="pl-item-status">
      <span class="pl-status${isPurchased(row) ? ' is-good' : ''}">${h(accountFieldState(row))}</span>
      <span class="pl-priority" title="${h(PRIORITY[row.priority])}">P${h(row.priority)}</span>
      ${route === 'regular' && cycle !== 'research' ? `<span class="pl-meta">${h(CYCLE[cycle])}</span>` : ''}
    </div>
    <div class="pl-item-actions">
      ${standardButton('edit', action, { id: row.id, extra: `aria-label="${h(action)} · ${h(row.name)}"`, iconName: 'pencil' })}
      ${buying ? standardButton('pay', 'Учесть покупку', { id: row.id, extra: `aria-label="Учесть покупку · ${h(row.name)}"`, iconName: 'check' }) : ''}
    </div>
  </article>`;
}

function resultList(ctx, route, state) {
  const rows = rowsFor(ctx, route, state);
  const last = Math.max(0, Math.ceil(rows.length / PAGE_SIZE) - 1);
  state.page = Math.min(state.page, last);
  const from = state.page * PAGE_SIZE;
  const shown = rows.slice(from, from + PAGE_SIZE);
  if (!shown.length) {
    return emptyState('Покупки не найдены', 'Попробуйте скорректировать поиск или показать все позиции.', standardButton('clear', 'Показать все', { kind: 'secondary' }));
  }
  return `<div class="pl-list-top"><p class="muted" aria-live="polite">${number(from + 1)}–${number(from + shown.length)} из ${number(rows.length)}</p></div>
    <div class="card pl-item-list">${shown.map(row => itemRow(ctx, row, route)).join('')}</div>
    ${last ? `<div class="pl-pager" aria-label="Страницы каталога">
      ${standardButton('prev', 'Назад', { kind: 'secondary', extra: state.page === 0 ? 'disabled' : '' })}
      <span class="muted">${number(state.page + 1)} из ${number(last + 1)}</span>
      ${standardButton('next', 'Дальше', { kind: 'secondary', extra: state.page >= last ? 'disabled' : '' })}</div>` : ''}`;
}

function listMarkup(ctx, route, state) {
  const [title, description] = ROUTES[route];
  const newLabel = route === 'regular' ? 'Добавить платёж' : 'Добавить расход';
  const actions = (route === 'budget' || route === 'shopping' || route === 'regular') ? standardButton('new', newLabel, { kind: 'primary', iconName: 'plus' }) : '';
  const links = `<nav class="pl-view-links" aria-label="Разделы расходов">
    ${Object.entries({ budget: 'Конструктор', shopping: 'Чек-лист', catalog: 'Каталог', regular: 'Регулярные' }).map(([link, label]) => `<a href="#/${link}"${link === route ? ' aria-current="page"' : ''}>${label}</a>`).join('')}
  </nav>`;
  const totals = ctx.model.totals;
  let summary = '';
  if (route === 'budget') {
    summary = summaryCards([['Бюджет на период', rub(totals.plan)], ['Обустройство', rub(totals.setup)], ['Резерв', rub(totals.reserve)]]);
  } else if (route === 'regular') {
    summary = summaryCards([['Регулярные расходы', rub(totals.regular)], ['Среднее за месяц', rub(totals.monthlyRegular)], ['Аренда за период', rub(totals.rent)]]);
  }
  return `<section class="pl-page" data-pl-page="${route}">
    ${sectionHeader({ title, description, actions })}
    ${links}
    ${summary}
    ${route === 'budget' ? `<div class="pl-budget-actions">${standardButton('new-category', 'Новая категория', { iconName: 'plus', kind: 'secondary' })}${standardButton('new-scenario', 'Сохранить сценарий', { kind: 'secondary' })}</div>${categoryCards(ctx, state)}` : ''}
    <div class="pl-toolbar">
      <label class="pl-search"><span class="pl-search-icon">${icon('search', 20)}</span><input type="search" value="${h(state.query)}" data-pl-search placeholder="Найти товар или магазин" aria-label="Поиск по товарам и магазинам"></label>
      <label class="pl-select"><span class="sr-only">Категория</span><select data-pl-select="category" aria-label="Категория">${option('', 'Все категории', state.category)}${ctx.model.categories.map(category => option(category.id, category.name, state.category)).join('')}</select></label>
      <label class="pl-select pl-sort"><span class="sr-only">Сортировка</span><select data-pl-select="sort" aria-label="Сортировка">${Object.entries(SORTS).map(([v, t]) => option(v, t, state.sort)).join('')}</select></label>
      ${standardButton('filter', filterCount(state) ? `Фильтры (${filterCount(state)})` : 'Фильтры', { kind: 'secondary', iconName: 'sliders-horizontal' })}
    </div>
    <div class="pl-pills" data-pl-tabs aria-label="Состояние покупки">${Object.entries(ITEM_FILTERS).map(([value, name]) => standardButton('tab', name, { id: value, extra: `aria-pressed="${value === state.state}"` })).join('')}</div>
    <div data-pl-results>${resultList(ctx, route, state)}</div>
    ${route === 'shopping' ? `<div class="pl-sticky-totals"><span>Осталось по плану</span><strong class="money">${rub(totals.remaining)}</strong><a class="btn secondary" href="#/actual">План и факт</a></div>` : ''}
  </section>`;
}

function sourceMarkup(ctx, row) {
  const links = ctx.data.sources.filter(source => row.sourceIds?.includes(source.id));
  const externalUrl = safeUrl(row.url);
  return `<div class="pl-source-list">
    <h3>Магазины и источники</h3>
    ${row.store ? `<p>${h(row.store)}</p>` : ''}
    ${externalUrl ? `<a href="${h(externalUrl)}" target="_blank" rel="noopener noreferrer">${icon('external-link', 16)} Открыть карточку магазина</a>` : '<p class="muted">Прямой ссылки на товар нет.</p>'}
    ${links.length ? `<ul>${links.map(({ store, note, url, checkedAt }) => {
      const href = safeUrl(url);
      return `<li>${href ? `<a href="${h(href)}" target="_blank" rel="noopener noreferrer">${h(store)}</a>` : `<strong>${h(store)}</strong>`}${checkedAt ? ` <small>${h(dateLabel(checkedAt))}</small>` : ''}${note ? `<span>${h(note)}</span>` : ''}</li>`;
    }).join('')}</ul>` : '<p class="muted">Дополнительных источников нет.</p>'}
  </div>`;
}

function openDetail(ctx, row) {
  const upcoming = row.occurrences.map(entry => `<li><span>${h(dateLabel(entry.date))} · ${h(number(entry.quantity))}</span><strong class="money">${entry.price == null ? 'Уточнить' : rub(entry.planned)}</strong></li>`).join('');
  const adjustment = row.delta ? `${row.delta < 0 ? 'Экономия' : 'Перерасход'} ${rub(Math.abs(row.delta))}` : 'По плану';
  const flags = [[row.owned, 'Есть дома'], [row.enabled, 'Включено в план'], [row.actualQuantity > 0, isPurchased(row) ? 'Куплено' : 'Частично куплено']];
  const extra = row.user ? 'Моя позиция' : (row.offer?.kind === 'reported' ? 'Сумма из личного бюджета' : row.checkedAt ? `Источник проверен ${dateLabel(row.checkedAt)}` : 'Цена требует уточнения');
  const locked = !canToggle(row);
  const canTakeB = !ctx.scenario.profile && ctx.scenario.base === 'a' && !row.user && !locked && row.prices?.b !== null && row.prices?.b !== undefined
    && (row.prices.b !== row.price || !row.enabled) && row.quantities?.b?.some(quantity => quantity > 0);

  ctx.openDialog({
    title: row.name,
    html: `<div class="pl-detail">
      <p class="muted">${h(categoryName(ctx, row.categoryId))}${row.subcategory ? ` · ${h(row.subcategory)}` : ''} · ${h(extra)}</p>
      <div class="pl-detail-badges"><span class="pl-priority">P${h(row.priority)} · ${h(PRIORITY[row.priority])}</span><span class="pl-status">${h(STATUS[row.status])}</span><span class="pl-status">${h(TYPE[row.type])}</span></div>
      ${row.note ? `<p class="pl-detail-note">${h(row.note)}</p>` : ''}
      <dl class="pl-detail-prices">
        ${row.basketSpec ? `<div><dt>Полная цена покупки</dt><dd>${row.fullPrice == null ? 'Уточнить' : rub(row.fullPrice)}</dd></div>
        <div><dt>Потребность за год</dt><dd>${h(number(row.annual))} уп. / услуг</dd></div>
        <div><dt>Средний интервал расходования единицы</dt><dd>${row.annual > 0 ? h(number(12 / row.annual)) + ' мес.' : 'Укажите годовое количество'}</dd></div>
        <div><dt>Место и условия цены</dt><dd>${h(row.offer.availability)}</dd></div>
        <div><dt>Среднемесячный эквивалент с учётом доли</dt><dd>${row.priceMissing ? 'Уточнить' : rub(row.monthlyEquivalent)}</dd></div>` : `<div><dt>Бюджетно-средняя цена</dt><dd>${row.prices?.a == null ? 'Уточнить' : rub(row.prices.a)}</dd></div>
        <div><dt>Комфортная цена</dt><dd>${row.prices?.b == null ? 'Уточнить' : rub(row.prices.b)}</dd></div>`}
        <div><dt>Цена в сценарии</dt><dd>${row.price == null ? 'Уточнить' : rub(row.price)}</dd></div>
        <div><dt>Объём / размер</dt><dd>${h(row.unit || '—')}</dd></div>
        ${row.lifetime ? `<div><dt>Срок использования</dt><dd>${h(row.lifetime)}</dd></div>` : ''}
        <div><dt>В плане</dt><dd>${rub(row.planned)}</dd></div>
        <div><dt>Потрачено</dt><dd>${rub(row.actual)}${row.actualQuantity ? ` · ${h(number(row.actualQuantity))} куплено` : ''}</dd></div>
        <div><dt>Осталось</dt><dd>${rub(row.remaining)}</dd></div>
        ${row.actualQuantity ? `<div><dt>Отклонение</dt><dd>${h(adjustment)}</dd></div>` : ''}
      </dl>
      ${flags.some(([value]) => value) ? `<div class="pl-detail-badges">${flags.filter(([value]) => value).map(([,label]) => `<span class="pl-status">${h(label)}</span>`).join('')}</div>` : ''}
      ${upcoming ? `<div class="pl-detail-plan"><h3>График покупок</h3><ul>${upcoming}</ul></div>` : ''}
      ${sourceMarkup(ctx, row)}
      <div class="pl-form-actions">
        ${row.user ? `<button type="button" class="btn ghost" data-pl-local="delete">Удалить позицию</button>` : !locked && ctx.scenario.overrides[row.id] ? `<button type="button" class="btn ghost" data-pl-local="reset">Вернуть исходные значения</button>` : ''}
        ${canTakeB ? '<button type="button" class="btn secondary" data-pl-local="take-b">Взять вариант Б</button>' : ''}
        ${row.role === 'deposit' || row.role === 'refundable' ? '' : '<button type="button" class="btn secondary" data-pl-local="pay">Учесть покупку</button>'}
        <button type="button" class="btn primary" data-pl-local="edit">${locked ? 'Финансовые настройки' : 'Изменить'}</button>
      </div>
    </div>`,
    bind(container) {
      localButton(container, 'edit', () => { ctx.closeDialog(); openEditor(ctx, row); });
      localButton(container, 'pay', () => { ctx.closeDialog(); openActualEditor(ctx, { row }); });
      localButton(container, 'take-b', () => {
        const patch = { price: row.prices.b, enabled: true };
        if (!row.quantity) {
          patch.periodicity = 'research';
          patch.schedule = row.quantities.b.flatMap((quantity, month) => quantity > 0 ? [{ id: freshId(), month, quantity }] : []);
        }
        ctx.store.patchItem(row.id, patch);
        ctx.closeDialog();
        ctx.notify('Цена из комфортного сценария добавлена.', () => ctx.store.undo());
      });
      localButton(container, 'reset', async () => {
        ctx.closeDialog();
        if (await ctx.confirm({ title: 'Вернуть исходные значения?', message: 'Цена, название и график вернутся к исследованию. Записи о покупках сохранятся.', actionLabel: 'Восстановить' })) {
          ctx.store.resetItem(row.id);
          ctx.notify('Исходные значения восстановлены.');
        }
      });
      localButton(container, 'delete', async () => {
        ctx.closeDialog();
        if (await ctx.confirm({ title: 'Удалить позицию?', message: 'Она исчезнет из плана. Уже внесённые расходы останутся в журнале.', actionLabel: 'Удалить' })) {
          ctx.store.removeItem(row.id);
          ctx.notify('Позиция удалена.');
        }
      });
    },
  });
}

function openActualEditor(ctx, { row, current, occurrence } = {}) {
  const initialRow = row || getRow(ctx, current?.itemId);
  const modelRows = ctx.model.rows;
  const asOf = occurrence?.date || current?.date || todayISO();
  const next = occurrence || initialRow?.occurrences?.find(entry => entry.quantity > entry.actualQuantity);
  const quantity = current?.quantity ?? (next ? Math.max(0, next.quantity - (next.actualQuantity || 0)) : 1);
  const unitPrice = next?.price ?? initialRow?.price;
  const amount = current?.amount ?? (unitPrice == null ? null : moneyRound(unitPrice * quantity));
  const initialLink = occurrence?.id || current?.occurrenceId || '';

  ctx.openDialog({
    title: current ? 'Изменить платёж' : 'Учесть покупку',
    html: `<form class="pl-form" data-pl-actual-editor>
      <label class="field">Позиция в плане<select name="itemId">${option('', 'Без связи с планом', initialRow?.id || '')}${[...modelRows].sort((a,b) => sortName.compare(a.name, b.name)).map(item => option(item.id, item.name, initialRow?.id)).join('')}</select></label>
      <label class="field" data-pl-occurrence-field ${!initialRow?.occurrences?.length ? 'hidden' : ''}>Покупка по графику<select name="occurrenceId"></select></label>
      <label class="field">Название<input name="name" required maxlength="160" value="${h(current?.name || initialRow?.name || '')}"></label>
      <div class="pl-field-grid">
        ${amountField('amount', 'Фактически заплачено, ₽', amount)}
        <label class="field">Количество<input name="quantity" type="text" inputmode="decimal" required value="${h(quantity)}"></label>
        <label class="field">Дата<input name="date" type="date" required value="${h(asOf)}"></label>
        <label class="field">Категория${categorySelect(ctx, 'categoryId', current?.categoryId || initialRow?.categoryId || ctx.model.categories.find(entry => entry.id !== 'rent')?.id)}</label>
      </div>
      <label class="field">Магазин<input name="store" maxlength="250" value="${h(current?.store || initialRow?.store || '')}"></label>
      <label class="field">Комментарий<textarea name="note" rows="3" maxlength="3000">${h(current?.note || '')}</textarea></label>
      ${formFoot('Сохранить платёж')}
    </form>`,
    bind(container) {
      const form = container.querySelector('[data-pl-actual-editor]');
      const occurrenceField = form.querySelector('[data-pl-occurrence-field]');
      const slotInput = form.elements.namedItem('occurrenceId');
      function populateSlots(item, first = '') {
        occurrenceField.hidden = !item?.occurrences.length;
        slotInput.innerHTML = `${option('', 'Распределить по порядку', first)}${item?.occurrences.map(entry => option(entry.id, `${dateLabel(entry.date)} · ${number(entry.quantity)}`, first)).join('') || ''}`;
      }
      function setSuggested(item, slot) {
        const chosen = slot || item.occurrences.find(entry => entry.quantity > entry.actualQuantity);
        const qty = chosen ? Math.max(0.001, chosen.quantity - (chosen.actualQuantity || 0)) : 1;
        form.elements.namedItem('quantity').value = String(qty.toFixed(3).replace(/\.?0+$/, ''));
        const unitPrice = chosen?.price ?? item.price;
        form.elements.namedItem('amount').value = unitPrice == null ? '' : String(moneyRound(unitPrice * qty));
      }
      populateSlots(initialRow, initialLink);
      form.elements.namedItem('itemId').addEventListener('change', () => {
        const item = getRow(ctx, fieldValue(form, 'itemId'));
        populateSlots(item);
        if (!item) return;
        form.elements.namedItem('name').value = item.name;
        form.elements.namedItem('categoryId').value = item.categoryId;
        form.elements.namedItem('store').value = item.store || '';
        setSuggested(item);
      });
      slotInput.addEventListener('change', () => {
        const item = getRow(ctx, fieldValue(form, 'itemId'));
        const slot = item?.occurrences.find(entry => entry.id === slotInput.value);
        if (item) setSuggested(item, slot);
      });
      form.addEventListener('submit', event => {
        event.preventDefault();
        const name = fieldValue(form, 'name');
        const amount = toAmount(fieldValue(form, 'amount'));
        const quantity = toQuantity(fieldValue(form, 'quantity'));
        if (!name) return formError(form, 'Укажите название покупки.', form.elements.namedItem('name'));
        if (amount === null) return formError(form, 'Укажите фактически заплаченную сумму с точностью до копеек.', form.elements.namedItem('amount'));
        if (quantity === null) return formError(form, 'Укажите количество больше нуля с точностью до тысячных.', form.elements.namedItem('quantity'));
        const itemId = fieldValue(form, 'itemId');
        const occurrenceId = fieldValue(form, 'occurrenceId');
        const actual = {
          ...(current ? { id: current.id } : {}), ...(itemId ? { itemId } : {}), ...(occurrenceId && itemId ? { occurrenceId } : {}),
          name, amount, quantity, date: fieldValue(form, 'date'), categoryId: fieldValue(form, 'categoryId'),
          store: fieldValue(form, 'store'), note: fieldValue(form, 'note'),
        };
        try { ctx.store.saveActual(actual); } catch { return formError(form, 'Проверьте поля и дату. Платёж не сохранён.'); }
        ctx.closeDialog();
        ctx.notify('Платёж сохранён.');
      });
    },
  });
}

function sumEvents(events) {
  return moneyRound(events.reduce((total, entry) => total + (entry.planned || 0), 0));
}

function earlyEvents(ctx, firstDayOnly) {
  const first = ctx.model.settings.startDate;
  const end = firstDayOnly ? first : dayShift(first, 6);
  return ctx.model.occurrences.filter(entry => entry.date >= first && entry.date <= end);
}

function calendarSlots(ctx, state) {
  const index = Number(state.period);
  const month = ctx.model.months[index] || ctx.model.months[0];
  let events = ctx.model.occurrences.filter(entry => entry.month === (month.index ?? index));
  if (state.period === 'day' || state.period === 'week') events = earlyEvents(ctx, state.period === 'day');
  return { month, events };
}

function displayDateRange(month) {
  const a = dayTitle.format(new Date(`${month.start}T12:00:00Z`));
  const b = dayTitle.format(new Date(`${month.end}T12:00:00Z`));
  if (month.start === month.end) return a;
  return `${a} – ${b}`;
}

function calendarGrid(ctx, month, events, state) {
  const eventDates = new Map();
  for (const entry of events) {
    if (!eventDates.has(entry.date)) eventDates.set(entry.date, []);
    eventDates.get(entry.date).push(entry);
  }
  const days = [];
  const firstDate = new Date(`${month.start}T12:00:00Z`);
  const position = (firstDate.getUTCDay() + 6) % 7;
  for (let i = 0; i < position; i += 1) days.push('<span class="pl-day-placeholder"></span>');
  for (let iso = month.start; iso <= month.end; iso = dayShift(iso, 1)) {
    const scheduled = eventDates.get(iso) || [];
    const aria = `${dateLabel(iso)}, ${scheduled.length ? `${number(scheduled.length)} позиций, ${rub(sumEvents(scheduled))}` : 'покупок нет'}`;
    const isSelected = state.selectedDate === iso;
    days.push(`<button type="button" data-pl-action="calendar-date" data-date="${h(iso)}" class="pl-calendar-day${scheduled.length ? ' has-items' : ''}" aria-pressed="${isSelected}" aria-label="${h(aria)}">
       <span>${Number(iso.slice(8,10))}</span>${scheduled.length ? `<small>${number(scheduled.length)}<span class="pl-desktop-date-amount"> · ${rub(sumEvents(scheduled), { compact: true })}</span></small>` : ''}</button>`);
  }
  return `<section class="card pl-calendar-card" aria-label="Дни периода">
    <div class="pl-calendar-heading"><h2>${h(monthTitle.format(firstDate))}</h2><span class="muted">${h(displayDateRange(month))}</span></div>
    <div class="pl-calendar-grid">${['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map(label => `<div class="pl-day-label">${label}</div>`).join('')}${days.join('')}</div></section>`;
}

function calendarRows(ctx, events, state) {
  const sorted = [...events].sort((a,b) => a.date.localeCompare(b.date) || sortName.compare(a.name,b.name));
  const expanded = Math.min(state.page, Math.max(0, Math.ceil(sorted.length / PAGE_SIZE)-1));
  state.page = expanded;
  const visible = sorted.slice(expanded*PAGE_SIZE, (expanded+1)*PAGE_SIZE);
  if (!visible.length) return emptyState('Покупок на эти даты нет', state.selectedDate ? 'Выберите другой день или покажите весь месяц.' : 'Добавьте или перенесите покупку из конструктора.', state.selectedDate ? standardButton('calendar-all', 'Показать весь месяц', { kind: 'secondary' }) : '<a class="btn secondary" href="#/budget">Открыть конструктор</a>');
  return `<div class="card pl-calendar-list">${visible.map(entry => {
    const row = getRow(ctx, entry.itemId);
    const bought = entry.actualQuantity >= entry.quantity;
    const cashTransfer = ['deposit','refundable'].includes(row?.role);
    return `<article class="pl-calendar-entry"><span class="pl-event-date">${h(dateLabel(entry.date))}</span>
      <div><button class="pl-detail-link" type="button" data-pl-action="detail" data-id="${h(entry.itemId)}">${h(entry.name)}</button>
      <span class="pl-meta">${h(categoryName(ctx, entry.categoryId))} · ${h(number(entry.quantity))}${cashTransfer ? ' · Возвратный платёж' : ''}${bought ? ' · Куплено' : ''}</span></div>
      <strong class="money">${entry.price == null ? 'Уточнить' : rub(entry.planned)}</strong>
      <div class="pl-item-actions">${row && canToggle(row) ? standardButton('move', 'Перенести', { id: row.id, extra: `data-occur="${h(entry.id)}" aria-label="Перенести · ${h(row.name)}"`, iconName: 'calendar' }) : ''}
      ${cashTransfer ? '' : standardButton('pay', 'Учесть', { id: entry.itemId, extra: `data-occur="${h(entry.id)}" aria-label="Учесть · ${h(entry.name)}"`, iconName: 'check' })}</div></article>`;
  }).join('')}</div>${sorted.length > PAGE_SIZE ? `<div class="pl-pager"><span class="muted">${number(expanded*PAGE_SIZE+1)}–${number(expanded*PAGE_SIZE+visible.length)} из ${number(sorted.length)}</span>${standardButton('prev', 'Назад', { kind: 'secondary', extra: expanded > 0 ? '' : 'disabled' })}${standardButton('next', 'Дальше', { kind: 'secondary', extra: (expanded+1)*PAGE_SIZE < sorted.length ? '' : 'disabled' })}</div>` : ''}`;
}

function calendarContent(ctx, state) {
  if (state.period === 'future') {
    const future = ctx.model.rows.filter(row => row.priority === 4 && !row.owned);
    const page = Math.min(state.page, Math.max(0, Math.ceil(future.length/PAGE_SIZE)-1));
    state.page = page;
    return `<p class="muted">P4 · покупки, с которыми можно подождать.</p>${future.length ? `<div class="card pl-item-list">${future.slice(page*PAGE_SIZE, (page+1)*PAGE_SIZE).map(row => itemRow(ctx, row, 'catalog')).join('')}</div><div class="pl-pager">${standardButton('prev', 'Назад', { kind: 'secondary', extra: page > 0 ? '' : 'disabled' })}${standardButton('next', 'Дальше', { kind: 'secondary', extra: (page+1)*PAGE_SIZE < future.length ? '' : 'disabled' })}</div>` : emptyState('Нет покупок на будущее', 'Позиции с приоритетом P4 появятся здесь.')}`;
  }
  const { month, events } = calendarSlots(ctx, state);
  const monthView = !['day','week'].includes(state.period);
  const listed = monthView && state.selectedDate ? events.filter(event => event.date === state.selectedDate) : events;
  const selectionMode = monthView && state.mode === 'calendar';
  return `${selectionMode ? calendarGrid(ctx, month, events, state) : ''}
    <div class="pl-cal-results-head">
      <div><h2>${state.selectedDate && monthView ? h(dateLabel(state.selectedDate)) : monthView ? 'Покупки месяца' : state.period === 'day' ? 'Первые 24 часа' : 'Первые 7 дней'}</h2><p class="muted">${number(listed.length)} позиций · ${rub(sumEvents(listed))}</p></div>
      ${state.selectedDate && monthView ? standardButton('calendar-all', 'Весь месяц', { kind: 'secondary' }) : ''}
    </div>${!monthView ? '<p class="muted pl-note">Для исходных позиций показано количество к этой дате по исследованию.</p>' : ''}
    ${calendarRows(ctx, listed, state)}`;
}

function calendarMarkup(ctx, state) {
  const [title, description] = ROUTES.calendar;
  const periods = [['day','Первые 24 часа'],['week','Первые 7 дней'],...ctx.model.months.map((month, i) => [String(i),`Месяц ${i+1}`]),['future','Покупки на будущее']];
  if (!periods.some(([value]) => value === state.period)) {
    state.period = '0';
    state.page = 0;
    state.selectedDate = '';
  }
  return `<section class="pl-page" data-pl-page="calendar">${sectionHeader({ title, description, actions: standardButton('new', 'Добавить расход', { kind: 'primary', iconName: 'plus' }) })}
    <div class="pl-calendar-tools">
      <label class="pl-select"><span class="sr-only">Период</span><select data-pl-select="period" aria-label="Период календаря">${periods.map(([v,t]) => option(v,t,state.period)).join('')}</select></label>
      <div class="pl-pills" data-pl-calendar-modes>${[['calendar','Календарь'],['list','Список']].map(([v,t]) => standardButton('calendar-mode', t, { id: v, extra: `aria-pressed="${v === state.mode}"` })).join('')}</div>
    </div>
    <div data-pl-results>${calendarContent(ctx, state)}</div>
  </section>`;
}

function openMove(ctx, row, occurrence) {
  if (!occurrence) return openEditor(ctx, row, { mode: 'schedule' });
  ctx.openDialog({
    title: `Перенести · ${row.name}`,
    html: `<form class="pl-form" data-pl-move><p class="muted">${h(dateLabel(occurrence.date))} · ${number(occurrence.quantity)} · ${rub(occurrence.planned)}</p>
      <label class="field">Месяц<select name="month">${periodOptions(ctx, occurrence.month)}</select></label>
      <label class="field">Точная дата<input type="date" name="date"></label>
      <p class="pl-note muted">Если указать дату, месяц определится по ней. Остальные покупки останутся на своих датах.</p>
      ${formFoot('Перенести')}
    </form>`,
    bind(container) {
      const form = container.querySelector('[data-pl-move]');
      form.addEventListener('submit', event => {
        event.preventDefault();
        const date = fieldValue(form,'date');
        const month = date ? monthOfDate(ctx, date) : Number(fieldValue(form, 'month'));
        if (month < 0) return formError(form, 'Дата выходит за период плана. Можно продлить его в настройках.', form.elements.namedItem('date'));
        if (!date && month === occurrence.month) {
          ctx.closeDialog();
          return;
        }
        const schedule = row.occurrences.map(entry => entry.id === occurrence.id
          ? { id: entry.id, month, quantity: entry.quantity, ...(date ? { date } : {}) }
          : { id: entry.id, month: entry.month, date: entry.date, quantity: entry.quantity });
        try { ctx.store.patchItem(row.id, { periodicity: 'research', schedule }); } catch { return formError(form, 'В графике возникло ограничение. Измените периодичность в карточке.'); }
        ctx.closeDialog();
        ctx.notify('Покупка перенесена.', () => ctx.store.undo());
      });
    },
  });
}

export { ROUTES };

function ledgerResults(ctx, state) {
  const payments = ctx.model.actuals.filter(entry => {
    if (state.ledgerMonth === 'outside') return !entry.inPeriod;
    return state.ledgerMonth === 'all' || (entry.inPeriod && entry.periodMonth === Number(state.ledgerMonth));
  }).sort((a, b) => b.date.localeCompare(a.date) || sortName.compare(a.name, b.name));
  const month = ctx.model.months[Number(state.ledgerMonth)];
  const totals = month || ctx.model.totals;
  const shownTotal = moneyRound(payments.reduce((total, entry) => total + entry.amount, 0));
  const summary = state.ledgerMonth === 'outside'
    ? summaryCards([['Расходы вне периода', rub(shownTotal)], ['Записи', number(payments.length)]])
    : summaryCards([['План', rub(totals.plan)], ['Фактические расходы', rub(totals.actual)], ['Осталось по плану', rub(totals.remaining)], ['Прогноз расходов', rub(totals.forecast), 'Отклонение от плана ' + signed(moneyRound(totals.forecast - totals.plan))]]);
  const last = Math.max(0, Math.ceil(payments.length / PAGE_SIZE) - 1);
  state.page = Math.min(state.page, last);
  const from = state.page * PAGE_SIZE;
  const shown = payments.slice(from, from + PAGE_SIZE);
  return `${summary}
    <div class="pl-cal-results-head"><div><h2>Журнал расходов</h2><p class="muted">${number(payments.length)} записей · ${rub(shownTotal)}</p></div></div>
    ${shown.length ? `<div class="card pl-calendar-list">${shown.map(entry => {
      const row = getRow(ctx, entry.itemId);
      return `<article class="pl-calendar-entry">
        <time class="pl-event-date" datetime="${h(entry.date)}">${h(dateLabel(entry.date))}</time>
        <div><strong>${h(entry.name)}</strong>
          <span class="pl-meta">${h(categoryName(ctx, entry.categoryId))} · ${number(entry.quantity)}${entry.store ? ` · ${h(entry.store)}` : ''}</span>
          <span class="pl-meta">${h(row ? row.name === entry.name ? 'Связано с планом' : row.name : 'Отдельный расход')}${entry.inPeriod ? '' : ' · Вне периода'}${entry.refundable ? ' · Возвратный платёж' : ''}</span>
          ${entry.note ? `<span class="pl-meta pl-ledger-note">${h(entry.note)}</span>` : ''}
        </div>
        <strong class="money">${rub(entry.amount)}</strong>
        <div class="pl-item-actions">
          ${standardButton('fact-edit', 'Изменить', { id: entry.id, extra: `aria-label="Изменить · ${h(entry.name)}"`, iconName: 'pencil' })}
          ${standardButton('fact-delete', 'Удалить', { id: entry.id, extra: `aria-label="Удалить · ${h(entry.name)}"`, iconName: 'trash' })}
        </div>
      </article>`;
    }).join('')}</div>
    ${last ? `<div class="pl-pager" aria-label="Страницы журнала">
      ${standardButton('prev', 'Назад', { kind: 'secondary', extra: state.page === 0 ? 'disabled' : '' })}
      <span class="muted">${number(state.page + 1)} из ${number(last + 1)}</span>
      ${standardButton('next', 'Дальше', { kind: 'secondary', extra: state.page >= last ? 'disabled' : '' })}</div>` : ''}`
    : emptyState('Расходов пока нет', 'Здесь появятся внесённые покупки и отдельные расходы.', standardButton('fact-new', 'Записать расход', { kind: 'secondary' }))}`;
}

function ledgerMarkup(ctx, state) {
  const [title, description] = ROUTES.actual;
  return `<section class="pl-page" data-pl-page="actual">
    ${sectionHeader({ title, description, actions: standardButton('fact-new', 'Записать расход', { kind: 'primary', iconName: 'plus' }) })}
    <div class="pl-calendar-tools">
      <label class="pl-select"><span class="sr-only">Период журнала</span>
      <select data-pl-select="ledgerMonth" aria-label="Период журнала">
        ${option('all', 'Все записи', state.ledgerMonth)}${periodOptions(ctx, state.ledgerMonth)}${option('outside', 'Вне периода плана', state.ledgerMonth)}
      </select></label>
    </div>
    <div data-pl-results>${ledgerResults(ctx, state)}</div>
  </section>`;
}

function bindPlanner(ctx, route, state, root) {
  const page = root.matches('[data-pl-page]') ? root : root.querySelector('[data-pl-page]');
  const results = page.querySelector('[data-pl-results]');
  const search = page.querySelector('[data-pl-search]');
  for (const input of page.querySelectorAll('[data-mixed]')) input.indeterminate = true;
  page.querySelector('[data-pl-categories]')?.addEventListener('toggle', event => {
    state.categoryOpen = event.currentTarget.open;
  });
  const refresh = () => {
    if (route === 'calendar') results.innerHTML = calendarContent(ctx, state);
    else if (route === 'actual') results.innerHTML = ledgerResults(ctx, state);
    else results.innerHTML = resultList(ctx, route, state);
    for (const button of page.querySelectorAll('[data-pl-action="tab"]')) {
      button.setAttribute('aria-pressed', String(button.dataset.id === state.state));
    }
    for (const button of page.querySelectorAll('[data-pl-action="calendar-mode"]')) {
      button.setAttribute('aria-pressed', String(button.dataset.id === state.mode));
    }
    const filterLabel = page.querySelector('[data-pl-action="filter"] span');
    if (filterLabel) filterLabel.textContent = filterCount(state) ? `Фильтры (${filterCount(state)})` : 'Фильтры';
  };
  search?.addEventListener('input', () => {
    state.query = search.value;
    state.page = 0;
    refresh();
  });
  page.addEventListener('change', event => {
    const { plSelect, plToggle, plCategory } = event.target.dataset;
    if (plSelect) {
      state[plSelect] = event.target.value;
      state.page = 0;
      if (plSelect === 'period') state.selectedDate = '';
      refresh();
    }
    if (plToggle) {
      ctx.store.patchItem(plToggle, { enabled: event.target.checked });
      ctx.notify(event.target.checked ? 'Расход включён в план.' : 'Расход исключён из плана.', () => ctx.store.undo());
    }
    if (plCategory) {
      const ids = ctx.model.rows.filter(row => row.categoryId === plCategory && !row.owned && canToggle(row)).map(row => row.id);
      if (!ids.length) return;
      state.categoryOpen = true;
      ctx.store.patchItems(ids, { enabled: event.target.checked });
      ctx.notify(event.target.checked ? 'Категория включена в план.' : 'Категория исключена из плана.', () => ctx.store.undo());
    }
  });
  page.addEventListener('click', async event => {
    const button = event.target.closest('[data-pl-action]');
    if (!button || button.disabled) return;
    const { plAction: action, id, date, occur } = button.dataset;
    const row = id ? getRow(ctx, id) : undefined;
    const occurrence = row?.occurrences.find(entry => entry.id === occur);
    switch (action) {
      case 'new': return openEditor(ctx, undefined, { regular: route === 'regular' });
      case 'new-category': return addCategory(ctx);
      case 'new-scenario': return addScenario(ctx);
      case 'edit': if (row) return openEditor(ctx, row); return;
      case 'detail': if (row) return openDetail(ctx, row); return;
      case 'pay': if (row) return openActualEditor(ctx, { row, occurrence }); return;
      case 'move': if (row) return openMove(ctx, row, occurrence); return;
      case 'filter': return filterDialog(ctx, state, refresh);
      case 'fact-new': return openActualEditor(ctx);
      case 'fact-edit': {
        const current = ctx.model.actuals.find(entry => entry.id === id);
        if (current) openActualEditor(ctx, { current });
        return;
      }
      case 'fact-delete': {
        const current = ctx.model.actuals.find(entry => entry.id === id);
        if (current && await ctx.confirm({ title: 'Удалить расход?', message: current.name, actionLabel: 'Удалить' })) {
          ctx.store.deleteActual(id);
          ctx.notify('Расход удалён.', () => ctx.store.undo());
        }
        return;
      }
      case 'tab': Object.assign(state, { state: id, page: 0 }); break;
      case 'category':
        state.category = state.category === id ? '' : id;
        state.page = 0;
        page.querySelector('[data-pl-select="category"]').value = state.category;
        break;
      case 'clear':
        for (const key of ['query', 'category', 'status', 'priority', 'type', 'min', 'max', 'month', 'subcategory']) state[key] = '';
        Object.assign(state, { state: 'all', page: 0 });
        if (search) search.value = '';
        page.querySelector('[data-pl-select="category"]').value = '';
        break;
      case 'calendar-date': Object.assign(state, { selectedDate: state.selectedDate === date ? '' : date, page: 0 }); break;
      case 'calendar-all': Object.assign(state, { selectedDate: '', page: 0 }); break;
      case 'calendar-mode': Object.assign(state, { mode: id, selectedDate: '', page: 0 }); break;
      case 'prev': state.page = Math.max(0, state.page - 1); break;
      case 'next': state.page += 1; break;
      default: return;
    }
    refresh();
    if (action === 'next' || action === 'prev') {
      const nextTarget = results.querySelector(`[data-pl-action="${action}"]:not(:disabled)`) || results.querySelector('.pl-pager button:not(:disabled)');
      nextTarget?.focus({ preventScroll: true });
    }
    if (action === 'calendar-date') {
      Array.from(results.querySelectorAll('[data-date]')).find(target => target.dataset.date === date)?.focus({ preventScroll: true });
    }
  });
}

export function renderPlanner(ctx, route) {
  const state = localView(ctx, route);
  const html = route === 'calendar' ? calendarMarkup(ctx, state)
    : route === 'actual' ? ledgerMarkup(ctx, state)
      : listMarkup(ctx, route, state);
  return { html, bind(root) { bindPlanner(ctx, route, state, root); } };
}
