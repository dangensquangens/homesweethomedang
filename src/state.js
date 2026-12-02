import { createScenario } from './finance.js';

import {profiles, profileKeys, surveyDate} from './consumption.js';

export const STORAGE_KEY = 'my-little-home:budget:v1';
export const MAX_BACKUP_BYTES = 3 * 1024 * 1024;

const VERSION = 1;
const MAX_MONEY = 100_000_000;
const MAX_QUANTITY = 100_000;
const MAX_MONTHS = 120;
const THEMES = ['system', 'light', 'dark'];
const TYPES = ['fixed', 'variable', 'oneTime', 'conditional'];
const STATUSES = ['required', 'recommended', 'comfort', 'conditional', 'owned'];
const PERIODS = ['research', 'once', 'monthly', 'quarterly', 'yearly'];
const REQUIRED_SCENARIOS = ['a', 'b', 'mine'];
const OWN = Object.hasOwn;

function invalid(label) {
  throw new Error(`Проверьте поле «${label}».`);
}

function record(value, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) invalid(label);
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) invalid(label);
  return value;
}

function text(value, label, max, required = false) {
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/u.test(value)) invalid(label);
  const cleaned = value.trim();
  if (required && !cleaned) invalid(label);
  return cleaned;
}

function id(value, label = 'идентификатор') {
  if (typeof value !== 'string' || !/^[\p{L}\p{N}][\p{L}\p{N}_.:-]{0,159}$/u.test(value) ||
      ['__proto__', 'prototype', 'constructor'].includes(value)) invalid(label);
  return value;
}

function choice(value, values, label) {
  if (!values.includes(value)) invalid(label);
  return value;
}

function number(value, label, min, max, digits = 0) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) invalid(label);
  const rounded = Number(value.toFixed(digits));
  if (Math.abs(value - rounded) > Number.EPSILON * Math.max(1, Math.abs(value)) * 4) invalid(label);
  return rounded;
}

function price(value, label = 'цена') {
  return value === null ? null : number(value, label, 0, MAX_MONEY, 2);
}

function quantity(value, label = 'количество') {
  return number(value, label, 0, MAX_QUANTITY, 6);
}

function date(value, label) {
  if (typeof value !== 'string' || !/^(?:19\d\d|20\d\d|21\d\d)-\d\d-\d\d$/u.test(value)) invalid(label);
  const parsed = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) invalid(label);
  return value;
}

function url(value) {
  const result = text(value, 'ссылка', 1800);
  if (!result) return '';
  let parsed;
  try { parsed = new URL(result); } catch { invalid('ссылка'); }
  if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password) invalid('ссылка');
  return parsed.href;
}

function list(input, label, limit, normalize, key = null) {
  if (!Array.isArray(input) || input.length > limit) invalid(label);
  const result = input.map(normalize);
  if (key && new Set(result.map(key)).size !== result.length) invalid(label);
  return result;
}

function idMap(input, label, limit, normalize) {
  const entries = Object.entries(record(input, label));
  if (entries.length > limit) invalid(label);
  return Object.fromEntries(entries.map(([key, value]) => [id(key, label), normalize(value)]));
}

function newId(prefix) {
  const suffix = globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  return `${prefix}-${suffix}`;
}

function cleanSettings(input) {
  const obj = record(input, 'настройки бюджета');
  return {
    startDate: date(obj.startDate, 'дата начала'), months: number(obj.months, 'период', 1, MAX_MONTHS),
    rent: number(obj.rent, 'аренда', 0, MAX_MONEY, 2), utilities: number(obj.utilities, 'ЖКУ', 0, MAX_MONEY, 2),
    capital: price(obj.capital, 'начальный капитал'), income: price(obj.income, 'ежемесячный доход'),
    incomeDay: number(obj.incomeDay, 'день поступления дохода', 1, 31),
    reserveRate: number(obj.reserveRate, 'резерв', 0, 100, 2),
    savingRate: number(obj.savingRate, 'цель накоплений', 0, 100, 2),
    deposit: price(obj.deposit, 'залог'), commission: price(obj.commission, 'комиссия'),
    budgetLimit: price(obj.budgetLimit, 'лимит месяца'),
    limits: idMap(obj.limits, 'лимиты категорий', 150, value => price(value, 'лимит категории')),
  };
}

function cleanSchedule(input) {
  return list(input, 'график покупки', 240, value => {
    const obj = record(value, 'строка графика');
    const entry = {
      id: id(obj.id, 'код записи графика'),
      month: number(obj.month, 'месяц покупки', 0, MAX_MONTHS - 1),
      quantity: quantity(obj.quantity),
    };
    if (OWN(obj, 'date') && obj.date !== '') entry.date = date(obj.date, 'дата покупки');
    return entry;
  }, value => value.id);
}

const PATCH_FIELDS = {
  offerId: val => text(val, 'предложение магазина', 180, true),
  stock: val => quantity(val, 'начальный запас'), annual: val => quantity(val, 'годовое количество'),
  share: val => number(val, 'личная доля', 0, 100, 2), loss: val => number(val, 'потери', 0, 99, 2),
  enabled: val => choice(val, [true, false], 'включение в бюджет'),
  owned: val => choice(val, [true, false], 'уже имеется'),
  name: val => text(val, 'название покупки', 180, true),
  categoryId: val => id(val, 'категория'), subcategory: val => text(val, 'подкатегория', 100),
  price, priority: val => number(val, 'приоритет', 0, 4), unit: val => text(val, 'единица', 120, true),
  periodicity: val => choice(val, PERIODS, 'периодичность'), schedule: cleanSchedule, url,
  note: val => text(val, 'комментарий', 1200), store: val => text(val, 'магазин', 160),
  type: val => choice(val, TYPES, 'вид расхода'),
};

function cleanPatch(value) {
  const obj = record(value, 'параметры покупки');
  return Object.fromEntries(Object.entries(PATCH_FIELDS)
    .filter(([key]) => OWN(obj, key) && obj[key] !== undefined)
    .map(([key, normalize]) => [key, normalize(obj[key])]));
}

function cleanCategory(value) {
  const obj = record(value, 'категория');
  const color = text(obj.color, 'цвет категории', 7);
  if (!/^#[a-f\d]{6}$/iu.test(color)) invalid('цвет категории');
  return {
    id: id(obj.id, 'код категории'), name: text(obj.name, 'название категории', 80, true),
    icon: id(obj.icon, 'значок категории'), color,
  };
}

function cleanItem(value) {
  const obj = record(value, 'своя покупка');
  const prices = record(obj.prices, 'цены покупки');
  const quantities = record(obj.quantities, 'исходное количество');
  const firstDay = record(obj.firstDay, 'первые сутки');
  const firstWeek = record(obj.firstWeek, 'первая неделя');
  const start = value => ({ a: quantity(value.a), b: quantity(value.b) });
  const months = value => {
    const arr = list(value, 'исходный график', 3, item => quantity(item));
    if (arr.length !== 3) invalid('исходный график');
    return arr;
  };
  return {
    id: id(obj.id, 'код покупки'), name: text(obj.name, 'название покупки', 180, true),
    categoryId: id(obj.categoryId, 'категория'), subcategory: text(obj.subcategory, 'подкатегория', 100),
    type: choice(obj.type, TYPES, 'вид расхода'), status: choice(obj.status, STATUSES, 'статус'),
    priority: number(obj.priority, 'приоритет', 0, 4), unit: text(obj.unit, 'единица', 120, true),
    lifetime: text(obj.lifetime, 'срок использования', 140), note: text(obj.note, 'комментарий', 1200),
    sourceIds: [], store: text(obj.store, 'магазин', 160), url: url(obj.url), checkedAt: '',
    prices: { a: price(prices.a), b: price(prices.b) },
    quantities: { a: months(quantities.a), b: months(quantities.b) },
    firstDay: start(firstDay), firstWeek: start(firstWeek),
  };
}

function cleanActual(value) {
  const obj = record(value, 'фактическая покупка');
  const entry = {
    id: id(obj.id, 'код покупки'), categoryId: id(obj.categoryId, 'категория'),
    name: text(obj.name, 'название покупки', 180, true),
    amount: number(obj.amount, 'сумма покупки', 0, MAX_MONEY, 2), quantity: quantity(obj.quantity),
    date: date(obj.date, 'дата покупки'), store: text(obj.store ?? '', 'магазин', 160),
    note: text(obj.note ?? '', 'комментарий', 1200),
  };
  if (obj.itemId) entry.itemId = id(obj.itemId, 'связанная покупка');
  if (obj.occurrenceId) entry.occurrenceId = id(obj.occurrenceId, 'связанная запись календаря');
  return entry;
}

function cleanIncome(value) {
  const obj = record(value, 'дополнительный доход');
  return {
    id: id(obj.id, 'код дохода'), name: text(obj.name, 'название дохода', 120, true),
    amount: number(obj.amount, 'сумма дохода', 0, MAX_MONEY, 2), date: date(obj.date, 'дата дохода'),
  };
}

function profileScenario(key) {
  return { ...createScenario('profile-' + key, profiles[key], 'a', surveyDate), profile: key };
}

function defaultState(data) {
  return {
    version: VERSION, activeId: data.basket ? 'profile-everyday' : 'a', theme: 'system',
    scenarios: {
      ...(data.basket ? Object.fromEntries(profileKeys.map(key => ['profile-' + key, profileScenario(key)])) : {}),
      a: createScenario('a', 'Бюджетно-средний', 'a', data.checkedAt),
      b: createScenario('b', 'Комфортный', 'b', data.checkedAt),
      mine: createScenario('mine', 'Мой бюджет', 'a', data.checkedAt),
    },
  };
}

function migrate(input, data) {
  if (input.version === VERSION) return input;
  if (input.version !== 0) throw new Error('Эта версия резервной копии не поддерживается.');
  const defaults = defaultState(data);
  const originals = record(input.scenarios, 'сценарии');
  const migrated = Object.entries(originals).map(([key, value]) => {
    const scenarioId = id(key);
    const old = record(value, 'сценарий');
    const base = old.base ?? (scenarioId === 'b' ? 'b' : 'a');
    const initial = createScenario(scenarioId, old.name ?? defaults.scenarios[scenarioId]?.name ?? scenarioId, base, data.checkedAt);
    return [scenarioId, { ...initial, ...old, id: scenarioId, base, settings: { ...initial.settings, ...old.settings } }];
  });
  return {
    version: VERSION, activeId: input.activeId ?? input.activeScenario ?? 'a',
    theme: !input.theme || input.theme === 'auto' ? 'system' : input.theme,
    scenarios: { ...defaults.scenarios, ...Object.fromEntries(migrated) },
  };
}

export function validateSnapshot(input, data) {
  if (typeof input === 'string') {
    if (input.length > MAX_BACKUP_BYTES || new TextEncoder().encode(input).byteLength > MAX_BACKUP_BYTES) {
      throw new Error('Файл резервной копии больше 3 МБ.');
    }
    try { input = JSON.parse(input.replace(/^\uFEFF/u, '')); }
    catch { throw new Error('Файл не читается как JSON.'); }
  }
  const saved = migrate(record(input, 'резервная копия'), data);
  const researchIds = new Set([...data.items.map(item => item.id), ...(data.basket ?? []).map(item => 'basket-' + item.id)]);
  const categoryIds = new Set(data.categories.map(category => category.id));
  const scenarios = idMap(saved.scenarios, 'сценарии', 40, value => {
    const obj = record(value, 'сценарий');
    const customItems = list(obj.customItems, 'свои покупки', 4000, cleanItem, item => item.id);
    const categories = list(obj.categories, 'свои категории', 100, cleanCategory, category => category.id);
    if (customItems.some(item => researchIds.has(item.id))) invalid('код своей покупки');
    if (categories.some(category => categoryIds.has(category.id))) invalid('код своей категории');
    return {
      id: id(obj.id, 'код сценария'), name: text(obj.name, 'название сценария', 80, true),
      ...(obj.profile ? {profile: choice(obj.profile, profileKeys, 'профиль потребления')} : {}),
      base: choice(obj.base, ['a', 'b'], 'исходный сценарий'), settings: cleanSettings(obj.settings),
      overrides: idMap(obj.overrides, 'изменения покупок', 8500, cleanPatch), customItems, categories,
      actuals: list(obj.actuals, 'фактические покупки', 20000, cleanActual, item => item.id),
      incomes: list(obj.incomes, 'дополнительные доходы', 5000, cleanIncome, item => item.id),
    };
  });
  if (REQUIRED_SCENARIOS.some(key => !OWN(scenarios, key)) || Object.entries(scenarios).some(([key, value]) => key !== value.id) ||
      scenarios.a.base !== 'a' || scenarios.b.base !== 'b') invalid('сценарии');
  const activeId = id(saved.activeId, 'выбранный сценарий');
  if (!OWN(scenarios, activeId)) invalid('выбранный сценарий');
  return { version: VERSION, activeId, theme: choice(saved.theme, THEMES, 'тема'), scenarios };
}

export function exportSnapshot(state) {
  // The downloaded backup contains only user state. Research is distributed with the app.
  return JSON.stringify(state);
}

function freeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
  return value;
}

function without(obj, property) {
  return Object.fromEntries(Object.entries(obj).filter(([key]) => key !== property));
}

function upsert(entries, entry) {
  return entries.some(row => row.id === entry.id)
    ? entries.map(row => row.id === entry.id ? entry : row)
    : [...entries, entry];
}

export function createStore(data, options = {}) {
  const baseItems = new Set([...data.items.map(item => item.id), ...(data.basket ?? []).map(item => 'basket-' + item.id)]);
  const listeners = new Set();
  const history = [];
  let state = defaultState(data);
  let writeBlocked = false;
  let error = '';
  let storage;
  try {
    storage = OWN(options, 'storage') ? options.storage : globalThis.localStorage;
    const cached = storage?.getItem(STORAGE_KEY);
    if (cached !== null && cached !== undefined) {
      try { state = validateSnapshot(cached, data); }
      catch {
        writeBlocked = true;
        error = 'Сохранённый бюджет не удалось прочитать. Импортируйте копию или подтвердите сброс в настройках.';
      }
    }
  } catch { error = 'Браузер ограничил доступ к хранилищу. Скачайте резервную копию перед закрытием страницы.'; }
  state = freeze(state);

  function persist(payload) {
    if (writeBlocked) return;
    try {
      if (!storage) throw new Error('storage');
      storage.setItem(STORAGE_KEY, payload);
      error = '';
    } catch { error = 'Изменения не удалось записать в браузер. Скачайте резервную копию перед закрытием страницы.'; }
  }

  function commit(next, remember = true) {
    if (next === state) return;
    const payload = exportSnapshot(next);
    if (new TextEncoder().encode(payload).byteLength > MAX_BACKUP_BYTES) {
      throw new Error('В бюджете больше 3 МБ данных. Сохраните копию и удалите несколько старых записей.');
    }
    if (remember) {
      history.push(state);
      if (history.length > 12) history.shift();
    }
    state = freeze(next);
    persist(payload);
    for (const listener of listeners) listener(state);
  }

  function change(transform) {
    const active = state.scenarios[state.activeId];
    const next = transform(active);
    if (next !== active) commit({ ...state, scenarios: { ...state.scenarios, [active.id]: next } });
  }

  function hasItem(active, key) {
    return baseItems.has(key) || active.customItems.some(item => item.id === key);
  }

  function patchItems(keys, patch) {
    change(active => {
      let updated = false;
      const overrides = { ...active.overrides };
      for (const key of new Set(keys)) {
        id(key);
        if (!hasItem(active, key)) continue;
        const values = cleanPatch(typeof patch === 'function' ? patch(key) : patch);
        overrides[key] = { ...overrides[key], ...values };
        updated = true;
      }
      return updated ? { ...active, overrides } : active;
    });
  }

  return {
    get: () => state,
    getError: () => error,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    useProfile(key) {
      choice(key, profileKeys, 'профиль');
      const existing = Object.values(state.scenarios).find(s => s.id === 'profile-' + key && s.profile === key);
      if (existing) return this.setActive(existing.id);
      if (Object.keys(state.scenarios).length >= 40) invalid('число сценариев');
      let next = profileScenario(key);
      if (OWN(state.scenarios, next.id)) next = { ...next, id: newId('scenario') };
      commit({ ...state, activeId: next.id, scenarios: {...state.scenarios, [next.id]:next} });
    },
    setActive(key) {
      if (key !== state.activeId && OWN(state.scenarios, key)) commit({ ...state, activeId: key }, false);
    },
    setTheme(theme) {
      choice(theme, THEMES, 'тема');
      if (theme !== state.theme) commit({ ...state, theme }, false);
    },
    patchSettings(patch) {
      change(active => ({ ...active, settings: cleanSettings({ ...active.settings, ...patch }) }));
    },
    patchItem(key, patch) { patchItems([key], patch); },
    patchItems,
    addItem(input) {
      const key = newId('own');
      const fallbackPrice = input.price ?? null;
      const plannedQuantity = input.quantity ?? 1;
      const defaults = {
        subcategory: '', type: 'oneTime', status: 'recommended', priority: 2, unit: 'шт.', lifetime: '',
        note: '', store: '', url: '', prices: { a: fallbackPrice, b: fallbackPrice },
        quantities: { a: [plannedQuantity, 0, 0], b: [plannedQuantity, 0, 0] },
        firstDay: { a: 0, b: 0 }, firstWeek: { a: 0, b: 0 },
      };
      const item = cleanItem({ ...defaults, ...input, id: key });
      const patch = cleanPatch({ enabled: true, ...input });
      change(active => {
        if (active.customItems.length >= 4000) invalid('число своих покупок');
        return { ...active, customItems: [...active.customItems, item], overrides: { ...active.overrides, [key]: patch } };
      });
      return key;
    },
    removeItem(key) {
      change(active => {
        if (!active.customItems.some(item => item.id === key)) return active;
        return { ...active, customItems: active.customItems.filter(item => item.id !== key), overrides: without(active.overrides, key) };
      });
    },
    resetItem(key) {
      change(active => OWN(active.overrides, key) ? { ...active, overrides: without(active.overrides, key) } : active);
    },
    addCategory(input) {
      const category = cleanCategory({ icon: 'tag', color: '#b28fa4', ...input, id: newId('category') });
      change(active => {
        if (active.categories.length >= 100) invalid('число своих категорий');
        return { ...active, categories: [...active.categories, category] };
      });
      return category.id;
    },
    saveActual(input) {
      const entry = cleanActual({ ...input, id: input.id || newId('expense') });
      change(active => ({ ...active, actuals: list(upsert(active.actuals, entry), 'фактические покупки', 20000, value => value) }));
      return entry.id;
    },
    deleteActual(key) { change(active => ({ ...active, actuals: active.actuals.filter(item => item.id !== key) })); },
    saveIncome(input) {
      const entry = cleanIncome({ ...input, id: input.id || newId('income') });
      change(active => ({ ...active, incomes: list(upsert(active.incomes, entry), 'дополнительные доходы', 5000, value => value) }));
      return entry.id;
    },
    deleteIncome(key) { change(active => ({ ...active, incomes: active.incomes.filter(item => item.id !== key) })); },
    addScenario({ name, base, copyFrom }) {
      if (Object.keys(state.scenarios).length >= 40) invalid('число сценариев');
      const key = newId('scenario');
      const from = copyFrom && OWN(state.scenarios, copyFrom) ? state.scenarios[copyFrom] : null;
      const label = text(name, 'название сценария', 80, true);
      const scenario = from ? { ...from, id: key, name: label } : createScenario(key, label, choice(base, ['a', 'b'], 'основа'), data.checkedAt);
      commit({ ...state, scenarios: { ...state.scenarios, [key]: scenario }, activeId: key });
      return key;
    },
    deleteScenario(key) {
      if (REQUIRED_SCENARIOS.includes(key) || !OWN(state.scenarios, key)) return;
      commit({ ...state, scenarios: without(state.scenarios, key), activeId: state.activeId === key ? 'mine' : state.activeId });
    },
    replaceState(input) {
      const next = validateSnapshot(input, data);
      writeBlocked = false;
      commit(next);
    },
    resetScenario() {
      change(active => ({ ...active, overrides: {}, customItems: [] }));
    },
    resetAll() {
      writeBlocked = false;
      commit(defaultState(data), false);
      history.length = 0;
    },
    undo() {
      if (!history.length) return false;
      const previous = history.pop();
      // Navigation and theme changes are independent of budget undo.
      const activeId = OWN(previous.scenarios, state.activeId) ? state.activeId : previous.activeId;
      commit({ ...previous, activeId, theme: state.theme }, false);
      return true;
    },
  };
}
