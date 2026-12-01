import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { calculate, createScenario, moneyRound, monthDate } from '../src/finance.js';

const research = JSON.parse(readFileSync(new URL('../src/data/research.json', import.meta.url), 'utf8'));
const scenarioFor = (base = 'a') => createScenario(base, base, base, research.checkedAt);

function customFixture(schedule = [{ id: 'purchase', month: 0, quantity: 3 }]) {
  const scenario = scenarioFor();
  const item = {
    id: 'test-chair', categoryId: research.categories[0].id, name: 'Chair', type: 'oneTime',
    priority: 2, status: 'required', prices: { a: 2000, b: 2000 },
    quantities: { a: [3, 0, 0], b: [3, 0, 0] },
  };
  scenario.customItems.push(item);
  scenario.overrides[item.id] = { schedule };
  const model = () => calculate(research, scenario);
  const itemRow = (result = model()) => result.rows.find((row) => row.id === item.id);
  const buy = (id, amount, quantity, occurrenceId) => scenario.actuals.push({
    id, itemId: item.id, occurrenceId, categoryId: item.categoryId, name: item.name, amount, quantity,
    date: '2027-01-15',
  });
  return { scenario, model, itemRow, buy, item };
}

test('import preserves the full research catalog and its source relationships', () => {
  assert.equal(research.items.length, 321);
  assert.equal(research.sources.length, 272);
  const sourceIds = new Set(research.sources.map((source) => source.id));
  const categoryIds = new Set(research.categories.map((category) => category.id));
  assert.equal(sourceIds.size, research.sources.length);
  assert.equal(new Set(research.items.map((item) => item.id)).size, research.items.length);
  for (const item of research.items) {
    assert.ok(categoryIds.has(item.categoryId), item.id);
    for (const sourceId of item.sourceIds) assert.ok(sourceIds.has(sourceId), `${item.id} references ${sourceId}`);
    for (const base of ['a', 'b']) assert.equal(item.quantities[base].length, 3, item.id);
  }
});

for (const [base, plan, reserve, monthlyPlan] of [
  ['a', 326388.50, 20608.28, [133177.50, 98940.50, 94270.50]],
  ['b', 504933, 47389.95, [216123, 140843, 147967]],
]) {
  test(`research ${base.toUpperCase()} matches the three-month budget, rent, and reserve`, () => {
    const model = calculate(research, scenarioFor(base));
    assert.equal(model.rows.length, 321);
    assert.equal(model.settings.reserveRate, 15);
    assert.equal(model.totals.plan, plan);
    assert.equal(model.totals.rent, 189000);
    assert.equal(model.totals.withoutRent, plan - 189000);
    assert.equal(model.totals.reserve, reserve);
    assert.equal(model.totals.need, moneyRound(plan + reserve));
    assert.equal(model.totals.actual, 0);
    assert.equal(model.totals.forecast, plan);
    assert.deepEqual(model.months.map((month) => month.plan), monthlyPlan);
    assert.equal(moneyRound(model.categories.reduce((total, category) => total + category.plan, 0)), plan);
  });
}

test('unknown recurring income differs from explicit zero and dated income respects the horizon', () => {
  const scenario = scenarioFor();
  scenario.settings.capital = 0;
  scenario.incomes.push(
    { id: 'before', name: 'Before', date: '2026-11-30', amount: 80 },
    { id: 'first', name: 'Startup', date: '2026-12-01', amount: 63000 },
    { id: 'end', name: 'Final day', date: '2027-02-28', amount: 50 },
    { id: 'after', name: 'After', date: '2027-03-01', amount: 90 },
  );
  const unknown = calculate(research, scenario);
  assert.equal(unknown.totals.balance, null);
  assert.equal(unknown.totals.requiredCapital, null);
  assert.deepEqual(unknown.months.map((month) => month.income), [null, null, null]);
  assert.deepEqual(unknown.incomes.map((income) => income.inPeriod), [false, true, true, false]);

  scenario.settings.income = 0;
  const known = calculate(research, scenario);
  assert.deepEqual(known.months.map((month) => month.income), [63000, 0, 50]);
  assert.equal(known.totals.incomeTotal, 63050);
  assert.equal(known.totals.balance, -263338.50);
  assert.equal(known.totals.deficitDate, '2026-12-01');
  assert.ok(known.totals.requiredCapital >= -known.totals.balance);
});

test('calendar periods clamp at month end and renew transit once per quarter at the applicable tariff', () => {
  assert.equal(monthDate('2028-01-31', 1), '2028-02-29');
  assert.equal(monthDate('2028-01-31', 2), '2028-03-31');
  assert.equal(monthDate('2027-01-31', -1), '2026-12-31');
  const scenario = scenarioFor();
  scenario.settings.startDate = '2026-12-28';
  scenario.settings.months = 7;
  scenario.settings.income = 100;
  scenario.settings.incomeDay = 10;
  const model = calculate(research, scenario);
  assert.deepEqual(model.months.slice(0, 3).map(({ start, end }) => [start, end]), [
    ['2026-12-28', '2027-01-27'], ['2027-01-28', '2027-02-27'], ['2027-02-28', '2027-03-27'],
  ]);
  assert.deepEqual(model.incomes.map(({ date, periodMonth }) => [date, periodMonth]), [
    ['2027-01-10', 0], ['2027-02-10', 1], ['2027-03-10', 2], ['2027-04-10', 3],
    ['2027-05-10', 4], ['2027-06-10', 5], ['2027-07-10', 6],
  ]);
  assert.deepEqual(model.occurrences.filter((item) => item.role === 'transit').map(({ month, date, price }) => [month, date, price]), [
    [0, '2027-01-03', 9450], [3, '2027-04-03', 9450], [6, '2027-07-04', 9450],
  ]);
  assert.equal(model.totals.rent, 7 * 63000);
  const original = scenarioFor();
  original.settings.months = 4;
  assert.deepEqual(calculate(research, original).occurrences.filter((item) => item.role === 'transit').map((item) => item.price), [8450, 9450]);
});

test('moving an occurrence and paying 5500 against a 6000 plan preserves its identity and shows 500 savings', () => {
  const { scenario, model, itemRow, buy, item } = customFixture();
  const initial = model();
  const [original] = itemRow(initial).occurrences;
  assert.equal(original.planned, 6000);
  assert.equal(original.month, 0);
  scenario.overrides[item.id].schedule[0] = { id: 'purchase', month: 2, date: '2027-01-15', quantity: 3 };
  const moved = model();
  const [occurrence] = itemRow(moved).occurrences;
  assert.equal(occurrence.id, original.id);
  assert.equal(occurrence.month, 1);
  assert.equal(moved.months[0].plan, initial.months[0].plan - 6000);
  assert.equal(moved.months[1].plan, initial.months[1].plan + 6000);
  assert.equal(moved.totals.plan, initial.totals.plan);
  buy('full', 5500, 3, occurrence.id);
  const result = model();
  const row = itemRow(result);
  assert.deepEqual([row.planned, row.actual, row.remaining, row.forecast, row.delta], [6000, 5500, 0, 5500, -500]);
  assert.equal(result.totals.plan, initial.totals.plan);
  assert.equal(result.totals.forecast, initial.totals.plan - 500);
  assert.equal(result.totals.savings, 500);
  assert.equal(result.totals.completed, 1);
  scenario.overrides[item.id].enabled = false;
  const disabled = model();
  const disabledRow = itemRow(disabled);
  assert.deepEqual([disabledRow.planned, disabledRow.actual, disabledRow.remaining, disabledRow.delta], [0, 5500, 0, -500]);
  assert.equal(disabled.totals.plan, initial.totals.plan - 6000);
  assert.equal(disabled.totals.actual, 5500);
  assert.equal(disabled.totals.forecast, disabled.totals.plan + 5500);
});

test('partial purchases prefer the linked occurrence and then fill the earliest open planned units', () => {
  const { model, itemRow, buy } = customFixture([
    { id: 'early', month: 0, quantity: 2 }, { id: 'late', month: 1, quantity: 1 },
  ]);
  const [early, late] = itemRow().occurrences;
  buy('linked', 1800, 1, late.id);
  buy('unlinked', 2100, 1);
  const row = itemRow(model());
  assert.deepEqual(row.occurrences.map((slot) => [slot.id, slot.actualQuantity, slot.actual, slot.remaining]), [
    [early.id, 1, 2100, 2000], [late.id, 1, 1800, 0],
  ]);
  assert.deepEqual([row.actualQuantity, row.actual, row.remaining, row.forecast, row.delta], [2, 3900, 2000, 5900, -100]);
  assert.equal(row.complete, false);
});

test('a recurring custom occurrence keeps its anchor date and excludes actuals outside the plan', () => {
  const { scenario, model, item, itemRow } = customFixture([
    { id: 'renewal', month: 0, date: '2026-12-31', quantity: 1 },
  ]);
  scenario.settings.months = 4;
  scenario.overrides[item.id].periodicity = 'monthly';
  for (const [id, date] of [['before', '2026-11-30'], ['after', '2027-04-01']]) {
    scenario.actuals.push({ id, itemId: item.id, categoryId: item.categoryId, name: item.name, amount: 2000, quantity: 1, date });
  }
  const result = model();
  const row = itemRow(result);
  assert.deepEqual(row.occurrences.map(({ date, month }) => [date, month]), [
    ['2026-12-31', 0], ['2027-01-31', 1], ['2027-02-28', 2], ['2027-03-31', 3],
  ]);
  assert.equal(new Set(row.occurrences.map((slot) => slot.id)).size, 4);
  assert.equal(row.planned, 8000);
  assert.equal(row.actual, 0);
  assert.equal(result.totals.actual, 0);
  assert.deepEqual(result.actuals.map((actual) => actual.inPeriod), [false, false]);
});

test('a refundable deposit paid without a plan affects cash flow without inflating expenses or reserve', () => {
  const scenario = scenarioFor();
  const deposit = research.items.find((item) => item.role === 'deposit');
  const baseline = calculate(research, scenario);
  scenario.actuals.push({
    id: 'held-deposit', itemId: deposit.id, categoryId: deposit.categoryId,
    name: deposit.name, amount: 63000, quantity: 1, date: '2026-12-01',
  });
  const model = calculate(research, scenario);
  const row = model.rows.find((item) => item.id === deposit.id);
  assert.deepEqual([row.planned, row.actual, row.remaining], [0, 63000, 0]);
  assert.deepEqual([model.totals.plan, model.totals.actual, model.totals.reserve], [baseline.totals.plan, 0, baseline.totals.reserve]);
  assert.equal(model.actuals[0].refundable, true);
  assert.equal(model.totals.refundableActual, 63000);
  assert.equal(model.totals.cashOutflow, baseline.totals.cashOutflow + 63000);
  assert.equal(model.months[0].cashOutflow, baseline.months[0].cashOutflow + 63000);
  assert.equal(model.totals.need, baseline.totals.need + 63000);
});

test('planned rent, deposit and commission are exempt from the expense reserve', () => {
  const scenario = scenarioFor();
  const baseline = calculate(research, scenario).totals;
  Object.assign(scenario.settings, { rent: 65000, utilities: 1000, deposit: 40000, commission: 15000 });
  const adjusted = calculate(research, scenario).totals;
  assert.equal(adjusted.rent, 198000);
  assert.equal(adjusted.deposit, 40000);
  assert.equal(adjusted.commission, 15000);
  assert.equal(adjusted.plan, baseline.plan + 9000 + 15000);
  assert.equal(adjusted.reserve, baseline.reserve);
  assert.equal(adjusted.need, baseline.need + 9000 + 15000 + 40000);
});
