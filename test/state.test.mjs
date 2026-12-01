import assert from 'node:assert/strict';
import test from 'node:test';
import { createStore, exportSnapshot, MAX_BACKUP_BYTES, STORAGE_KEY, validateSnapshot } from '../src/state.js';

const data = {
  checkedAt: '2026-12-01',
  items: [{ id: 'mug' }, { id: 'pan' }],
  categories: [{ id: 'kitchen', name: 'Кухня', icon: 'tag', color: '#b28fa4' }],
};

function memoryStorage(initial) {
  const contents = new Map(initial === undefined ? [] : [[STORAGE_KEY, initial]]);
  return {
    getItem: key => contents.get(key) ?? null,
    setItem: (key, value) => contents.set(key, value),
  };
}

function active(store) {
  const state = store.get();
  return state.scenarios[state.activeId];
}

test('budget changes, theme and active scenario survive a reload', () => {
  const storage = memoryStorage();
  const store = createStore(data, { storage });
  assert.equal(active(store).settings.income, null);
  store.patchSettings({ rent: 65000, income: 0 });
  store.patchItem('mug', { price: 115.01 });
  store.setActive('b');
  store.setTheme('dark');
  const restored = createStore(data, { storage });
  assert.equal(restored.get().activeId, 'b');
  assert.equal(restored.get().theme, 'dark');
  assert.equal(active(restored).settings.rent, 63000);
  assert.equal(restored.get().scenarios.a.settings.income, 0);
  assert.equal(restored.get().scenarios.a.settings.rent, 65000);
  assert.equal(restored.get().scenarios.a.overrides.mug.price, 115.01);
});

test('array updates are one undoable change and leave original data intact', () => {
  const store = createStore(data, { storage: memoryStorage() });
  let notifications = 0;
  const unbind = store.subscribe(() => notifications++);
  store.patchItems(['mug', 'pan', 'mug'], key => ({ enabled: false, note: key }));
  assert.equal(active(store).overrides.mug.enabled, false);
  assert.equal(active(store).overrides.pan.note, 'pan');
  assert.equal(notifications, 1);
  assert.equal(store.undo(), true);
  assert.deepEqual(active(store).overrides, {});
  assert.equal(notifications, 2);
  assert.deepEqual(data.items, [{ id: 'mug' }, { id: 'pan' }]);
  unbind();
  store.setTheme('dark');
  assert.equal(notifications, 2);
});

test('a custom scenario can be copied without linking future edits', () => {
  const store = createStore(data, { storage: memoryStorage() });
  store.patchSettings({ capital: 90_000, reserveRate: 17.5, limits: { kitchen: 21_500 } });
  const itemId = store.addItem({ name: 'Светильник', categoryId: 'kitchen', price: 2000, quantity: 3 });
  const copied = store.addScenario({ name: 'Мой вариант', copyFrom: 'a' });
  assert.equal(active(store).settings.capital, 90_000);
  assert.equal(active(store).settings.limits.kitchen, 21_500);
  store.patchItem(itemId, { price: 2150, schedule: [{ id: 'move', month: 1, quantity: 3 }] });
  assert.equal(store.get().scenarios.a.overrides[itemId].price, 2000);
  assert.equal(active(store).overrides[itemId].price, 2150);
  assert.equal(active(store).overrides[itemId].schedule[0].month, 1);
  store.deleteScenario(copied);
  assert.equal(store.get().activeId, 'mine');
  assert.equal(store.get().scenarios[copied], undefined);
});

test('removing a purchase and resetting its plan preserve paid history', () => {
  const store = createStore(data, { storage: memoryStorage() });
  const key = store.addItem({ name: 'Кресло', categoryId: 'kitchen', price: 2000, quantity: 3 });
  const receipt = store.saveActual({ itemId: key, categoryId: 'kitchen', name: 'Кресло', amount: 5500, quantity: 3, date: '2026-12-02' });
  store.patchItem(key, { enabled: false });
  store.removeItem(key);
  assert.equal(active(store).actuals[0].id, receipt);
  assert.equal(active(store).actuals[0].amount, 5500);
  store.saveIncome({ name: 'Премия', amount: 3500, date: '2026-12-04' });
  store.patchItem('mug', { enabled: false });
  store.resetScenario();
  assert.deepEqual(active(store).overrides, {});
  assert.equal(active(store).actuals.length, 1);
  assert.equal(active(store).incomes.length, 1);
  store.resetAll();
  assert.equal(active(store).actuals.length, 0);
  assert.equal(active(store).incomes.length, 0);
  assert.equal(store.undo(), false);
});

test('a backup roundtrips without the research corpus', () => {
  const store = createStore(data, { storage: memoryStorage() });
  store.saveIncome({ name: 'Премия', amount: 3500.15, date: '2026-12-04' });
  store.addCategory({ name: 'Переезд' });
  const backup = exportSnapshot(store.get());
  assert.ok(!backup.includes('"items"'));
  assert.deepEqual(validateSnapshot(`\uFEFF${backup}`, data), store.get());
  const restored = createStore(data, { storage: memoryStorage() });
  restored.replaceState(backup);
  assert.deepEqual(restored.get(), store.get());
});

test('v0 backups migrate optional fields and legacy active scenario', () => {
  const prev = { version: 0, activeScenario: 'b', theme: 'auto', scenarios: { b: { settings: { rent: 66000, income: 0 } } } };
  const migrated = validateSnapshot(prev, data);
  assert.equal(migrated.version, 1);
  assert.equal(migrated.activeId, 'b');
  assert.equal(migrated.theme, 'system');
  assert.equal(migrated.scenarios.b.settings.rent, 66000);
  assert.equal(migrated.scenarios.b.settings.income, 0);
  assert.equal(migrated.scenarios.b.settings.capital, null);
  assert.deepEqual(migrated.scenarios.b.actuals, []);
});

test('unsafe imports are rejected without overwriting the saved budget', () => {
  const storage = memoryStorage();
  const store = createStore(data, { storage });
  store.patchSettings({ rent: 64500 });
  const saved = storage.getItem(STORAGE_KEY);
  assert.throws(() => store.replaceState('{bad JSON'), /JSON/u);
  assert.throws(() => store.replaceState(' '.repeat(MAX_BACKUP_BYTES + 1)), /3 МБ/u);
  assert.throws(() => store.replaceState({ version: 7 }), /не поддерживается/u);
  const malicious = JSON.parse(saved);
  malicious.scenarios.a.overrides = JSON.parse('{"__proto__":{"enabled":true}}');
  assert.throws(() => store.replaceState(malicious));
  assert.equal(storage.getItem(STORAGE_KEY), saved);
  assert.equal(active(store).settings.rent, 64500);
  assert.throws(() => store.patchItem('mug', { url: 'javascript:alert(1)' }));
  assert.throws(() => store.patchSettings({ startDate: '2026-02-31' }));
  assert.throws(() => store.patchSettings({ income: 1 / 0 }));
});

test('a damaged stored budget is preserved until an explicit restore or reset', () => {
  const storage = memoryStorage('{damaged');
  const store = createStore(data, { storage });
  assert.match(store.getError(), /не удалось прочитать/u);
  store.patchSettings({ rent: 66000 });
  assert.equal(active(store).settings.rent, 66000);
  assert.equal(storage.getItem(STORAGE_KEY), '{damaged');
  store.resetAll();
  assert.equal(store.getError(), '');
  assert.notEqual(storage.getItem(STORAGE_KEY), '{damaged');
});

test('storage quota failures leave changes available for a manual backup', () => {
  const storage = { getItem: () => null, setItem() { throw new Error('quota'); } };
  const store = createStore(data, { storage });
  store.patchSettings({ rent: 67000 });
  assert.match(store.getError(), /не удалось записать/u);
  assert.equal(validateSnapshot(exportSnapshot(store.get()), data).scenarios.a.settings.rent, 67000);
});
