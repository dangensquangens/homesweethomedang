/** Financial calculations for the planner, dashboards and workbook. */

import { budgetGroup, consumerItems, purchaseSchedule } from './consumption.js';

const DAY = 86_400_000;
const UNIT_SCALE = 1_000_000n;
const QUARTER = 3;
const CASES = new Set(['a', 'b']);
const PERIODS = { monthly: 1, quarterly: 3, yearly: 12 };
const EARLY_DAYS = [0, 6, 14, 14, 21];
const FALLBACK_DATE = '2026-12-01';

/** @typedef {'fixed'|'variable'|'oneTime'|'conditional'} ExpenseType */
/** @typedef {{id:string, month:number, quantity:number, date?:string}} ScheduleEntry */
/** @typedef {{id:string, itemId?:string, occurrenceId?:string, categoryId:string, name:string, amount:number, quantity:number, date:string, store?:string, note?:string}} Actual */
/** @typedef {{id:string, name:string, amount:number, date:string}} Income */
/** @typedef {{startDate:string, months:number, rent:number, utilities:number, capital:number|null, income:number|null, incomeDay:number, reserveRate:number, savingRate:number, deposit:number|null, commission:number|null, budgetLimit:number|null, limits:Record<string,number>}} Settings */
/** @typedef {{id:string, name:string, base:'a'|'b', settings:Settings, overrides:Record<string,object>, customItems:object[], categories:object[], actuals:Actual[], incomes:Income[]}} Scenario */

function finite(value, fallback = 0) {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

function scaled(value, decimalPlaces) {
  const numeric = finite(value);
  const sign = numeric < 0 ? -1n : 1n;
  const [representation, exponentPart = '0'] = Math.abs(numeric).toString().toLowerCase().split('e');
  const [whole, fraction = ''] = representation.split('.');
  const exponent = Number(exponentPart);
  const power = decimalPlaces - fraction.length + exponent;
  const mantissa = BigInt(whole + fraction);
  if (power >= 0) return sign * mantissa * 10n ** BigInt(power);
  const divisor = 10n ** BigInt(-power);
  return sign * ((mantissa + divisor / 2n) / divisor);
}

function cents(value) { return scaled(value, 2); }
function units(value) { return scaled(Math.max(0, finite(value)), 6); }
function rubles(value) { return Number(value) / 100; }
function quantity(value) { return Number(value) / Number(UNIT_SCALE); }
function cost(unitPrice, qty) { return (unitPrice * qty + UNIT_SCALE / 2n) / UNIT_SCALE; }
function divide(value, count) { return (value + BigInt(count) / 2n) / BigInt(count); }
function greater(a, b) { return a > b ? a : b; }
function smaller(a, b) { return a < b ? a : b; }
function positive(value) { return greater(0n, value); }

export function moneyRound(value) { return rubles(cents(value)); }

function isoDate(timestamp) { return new Date(timestamp).toISOString().slice(0, 10); }
function monthNumber(date) { return Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1; }
function dateValid(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && isoDate(timestamp) === value;
}

function shifted(date, days) { return isoDate(Date.parse(`${date}T00:00:00Z`) + days * DAY); }

/** Shift by calendar months, keeping the anchor day unless the new month is shorter. */
export function monthDate(startDate, zeroBasedMonth, day = Number(startDate.slice(8, 10))) {
  const date = new Date(`${startDate.slice(0, 7)}-01T00:00:00Z`);
  date.setUTCMonth(date.getUTCMonth() + zeroBasedMonth + 1, 0);
  date.setUTCDate(Math.max(1, Math.min(day, date.getUTCDate())));
  return isoDate(date);
}

/** @returns {Scenario} */
export function createScenario(id, name, base, checkedAt = FALLBACK_DATE) {
  return {
    id, name, base: CASES.has(base) ? base : 'a',
    settings: {
      startDate: dateValid(checkedAt) ? checkedAt : FALLBACK_DATE,
      months: 3, rent: 63_000, utilities: 0, capital: null, income: null,
      incomeDay: 10, reserveRate: 15, savingRate: 20, deposit: null,
      commission: null, budgetLimit: null, limits: {},
    },
    overrides: {}, customItems: [], categories: [], actuals: [], incomes: [],
  };
}

function periodIndex(date, startDate) {
  const difference = monthNumber(date) - monthNumber(startDate);
  return date < monthDate(startDate, difference) ? difference - 1 : difference;
}

function dateInPeriod(period, days) { return shifted(period.start, Math.min(days, period.days - 1)); }

function makePeriods(settings) {
  const monthLabel = new Intl.DateTimeFormat('ru-RU', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  return Array.from({ length: settings.months }, (_, index) => {
    const start = monthDate(settings.startDate, index);
    const next = monthDate(settings.startDate, index + 1);
    return {
      index, label: monthLabel.format(new Date(`${start}T00:00:00Z`)).replace(/\s*г\.$/, ''),
      start, end: shifted(next, -1), days: (Date.parse(next) - Date.parse(start)) / DAY,
      planCents: 0n, actualCents: 0n, remainingCents: 0n, rentCents: 0n, regularCents: 0n,
      setupCents: 0n, depositCents: 0n, commissionCents: 0n, incomeCents: 0n,
      refundableRemainingCents: 0n, refundableActualCents: 0n, byCategoryCents: new Map(),
    };
  });
}

function schedulePrice(item, override, settings, tariff, date, base, renewal = false) {
  if (item.basketSpec) return item.fullPrice === null ? null : moneyRound(item.fullPrice * item.share / 100);
  if (item.role === 'rent') return rubles(cents(settings.rent) + cents(settings.utilities));
  if (item.role === 'deposit') return settings.deposit;
  if (item.role === 'commission') return settings.commission;
  if (Object.hasOwn(override, 'price')) return override.price;
  if (item.role === 'transit' && tariff) return renewal || date >= tariff.until ? tariff.after : tariff.before;
  if (item.priceNeedsClarification?.includes(base)) return null;
  return item.prices?.[base] ?? null;
}

function defaultSchedule(row, base, periods) {
  if (row.basketSpec) return purchaseSchedule(row, periods);
  const [first, second, third] = row.quantities?.[base] ?? [];
  const profile = [first ?? 0, second ?? 0, third ?? 0];
  const housing = row.role === 'rent';
  const onArrival = row.role === 'deposit' || row.role === 'commission' || row.role === 'refundable';
  const extended = row.type === 'fixed' || (row.type === 'variable' && (profile[1] > 0 || profile[2] > 0));
  const slots = [];
  for (const period of periods) {
    const index = period.index;
    const start = period.start;
    if (housing || (onArrival && index === 0)) {
      slots.push({ id: `m${index}`, date: start, month: index, quantity: 1 });
    } else if (row.role === 'transit') {
      if (index % QUARTER === 0) {
        slots.push({ id: `m${index}`, date: dateInPeriod(period, 6), month: index, quantity: 1 });
      }
    } else {
      const desired = index < QUARTER || extended ? profile[index % QUARTER] : 0;
      if (desired <= 0) continue;
      if (index === 0) {
        const total = units(desired);
        const day = smaller(units(row.firstDay?.[base]), total);
        const week = smaller(greater(units(row.firstWeek?.[base]), day), total);
        for (const [phase, days, qty] of [['day', 0, day], ['week', 6, week - day], ['rest', 14, total - week]]) {
          if (qty) slots.push({ id: `m0-${phase}`, date: dateInPeriod(period, days), month: 0, quantity: quantity(qty) });
        }
      } else {
        slots.push({ id: `m${index}`, date: dateInPeriod(period, EARLY_DAYS[row.priority] ?? 14), month: index, quantity: desired });
      }
    }
  }
  if (!slots.length && row.enabled) {
    const index = Math.min(row.priority >= 3 ? 1 : 0, periods.length - 1);
    slots.push({ id: `default-${index}`, date: dateInPeriod(periods[index], EARLY_DAYS[row.priority] ?? 14), month: index, quantity: 1 });
  }
  return slots;
}

function userSchedule(row, override, settings, periods, current, base) {
  const cadence = PERIODS[override.periodicity];
  const explicit = override.schedule;
  if (!Array.isArray(explicit) && !override.periodicity) return current;
  if (!Array.isArray(explicit) && override.periodicity === 'research') return current;
  const firstSlot = current.find((slot) => slot.quantity > 0);
  const firstQty = row.quantities?.[base]?.[0];
  const seeds = Array.isArray(explicit) ? explicit : [{
    ...firstSlot,
    id: 'custom-initial', month: firstSlot?.month ?? 0,
    quantity: firstQty > 0 && firstSlot?.month === 0 ? firstQty : firstSlot?.quantity ?? 1,
  }];
  const slots = [];
  const unique = new Set();
  const history = settings.startDate;
  const horizon = periods.at(-1).end;
  for (const [index, entry] of seeds.entries()) {
    if (entry.quantity <= 0) continue;
    const month = Math.trunc(finite(entry.month));
    const date = dateValid(entry.date) ? entry.date
      : periods[month] ? dateInPeriod(periods[month], EARLY_DAYS[row.priority] ?? 14)
      : monthDate(history, month);
    const id = entry.id || `entry-${index}`;
    slots.push({ id, date, month: periodIndex(date, history), quantity: entry.quantity });
    unique.add(`${date}/${entry.quantity}`);
  }
  if (cadence) {
    for (const entry of [...slots]) {
      const elapsed = monthNumber(history) - monthNumber(entry.date);
      const firstOffset = Math.max(cadence, Math.floor(elapsed / cadence) * cadence);
      for (let offset = firstOffset; ; offset += cadence) {
        const date = monthDate(entry.date, offset);
        if (date > horizon) break;
        if (date < history) continue;
        const key = `${date}/${entry.quantity}`;
        if (unique.has(key)) continue;
        unique.add(key);
        slots.push({ id: `${entry.id}-${offset}`, date, month: periodIndex(date, history), quantity: entry.quantity });
      }
    }
  }
  return slots;
}

function refundable(role) { return role === 'deposit' || role === 'refundable'; }
function recurring(row) { return (row.type === 'fixed' || row.type === 'variable') && !refundable(row.role) && row.role !== 'commission'; }

function buildRow(item, override, settings, periods, tariff, base, user) {
  const quantityProfile = item.quantities?.[base] ?? [];
  const housing = item.role === 'rent';
  const specialPrice = item.role === 'deposit' ? settings.deposit : item.role === 'commission' ? settings.commission : null;
  const defaultEnabled = housing || specialPrice > 0 || (item.type !== 'conditional' && item.status !== 'owned' && quantityProfile.some((qty) => qty > 0));
  const enabled = override.enabled ?? (item.basketSpec ? item.annual > 0 : !item.optIn && defaultEnabled);
  const owned = override.owned ?? (item.status === 'owned');
  const row = { ...item, ...override, id: item.id, role: item.role, enabled, owned, user };
  const defaultSlots = defaultSchedule(row, base, periods);
  const slots = housing || item.role === 'deposit' || item.role === 'commission'
    ? defaultSlots : userSchedule(row, override, settings, periods, defaultSlots, base);
  slots.sort((a, b) => a.date.localeCompare(b.date));
  row.price = schedulePrice(item, override, settings, tariff, slots.find((s) => periods[s.month])?.date ?? settings.startDate, base);
  row.priceMissing = row.price === null;
  row.configuredSchedule = slots.map((slot) => ({ ...slot }));
  row.slots = slots.map((slot, index) => {
    const inPeriod = Boolean(periods[slot.month]);
    const price = schedulePrice(item, override, settings, tariff, slot.date, base);
    const qty = units(slot.quantity);
    const seed = slot.id || `${index}`;
    const id = seed.startsWith(`${item.id}:`) ? seed : `${item.id}:${seed}`;
    const unitCents = cents(price);
    const baseCents = cost(unitCents, qty);
    return {
      ...slot, id, scheduleId: slot.id, itemId: item.id, name: row.name,
      categoryId: row.categoryId, type: row.type, role: row.role, price, inPeriod,
      enabled: enabled && !owned && inPeriod, unitCents, units: qty, completedUnits: 0n,
      actualCents: 0n, baseCents, cents: enabled && !owned && inPeriod ? baseCents : 0n,
    };
  });
  row.allocation = row.slots.filter((slot) => slot.inPeriod);
  row.allocationById = new Map(row.allocation.map((slot) => [slot.id, slot]));
  row.allocationCursor = 0;
  row.actualCents = 0n;
  row.actualUnits = 0n;
  return row;
}

function distribute(actual, row) {
  let rest = units(actual.quantity);
  let paid = cents(actual.amount);
  const preferred = row.allocationById.get(actual.occurrenceId);
  row.actualUnits += rest;
  row.actualCents += paid;
  const allocate = (slot) => {
    const takes = smaller(rest, slot.units - slot.completedUnits);
    if (takes <= 0n) return;
    const part = paid * takes / rest;
    slot.completedUnits += takes;
    slot.actualCents += part;
    rest -= takes;
    paid -= part;
  };
  if (preferred) allocate(preferred);
  while (rest > 0n && row.allocationCursor < row.allocation.length) {
    const slot = row.allocation[row.allocationCursor];
    if (slot !== preferred) allocate(slot);
    if (slot.completedUnits < slot.units) break;
    row.allocationCursor += 1;
  }
  if (!actual.quantity && preferred) preferred.actualCents += paid;
}

function scheduleIncomes(settings, periods, customIncomes) {
  const incomes = [];
  let remaining = 0n;
  if (settings.income !== null) {
    for (let offset = 0; offset <= periods.length; offset += 1) {
      const date = monthDate(settings.startDate, offset, settings.incomeDay);
      const index = periodIndex(date, settings.startDate);
      if (periods[index]) incomes.push({ id: `regular-income-${offset}`, name: 'Ежемесячный доход', amount: settings.income, date, periodMonth: index, recurring: true, inPeriod: true });
    }
  }
  for (const entry of customIncomes) {
    const index = dateValid(entry.date) ? periodIndex(entry.date, settings.startDate) : -1;
    incomes.push({ ...entry, periodMonth: index, inPeriod: Boolean(periods[index]) });
  }
  for (const income of incomes) {
    if (!income.inPeriod) continue;
    const sum = cents(income.amount);
    periods[income.periodMonth].incomeCents += sum;
    remaining += sum;
  }
  return { incomes, total: remaining };
}

function monthlyRunRate(row, settings, periods, tariff, base) {
  if (!row.enabled || row.owned || !recurring(row)) return 0n;
  if (row.basketSpec) {
    if (!row.schedule && (!row.periodicity || row.periodicity === 'research')) {
      return divide(cost(cents(row.price), units(row.demand)), 12);
    }
    const cadence = PERIODS[row.periodicity];
    if (cadence) {
      const seeds = row.schedule ?? row.configuredSchedule.slice(0, 1);
      const amount = seeds.reduce((sum, slot) => sum + units(slot.quantity), 0n);
      return divide(cost(cents(row.price), amount), cadence);
    }
    return row.periodicity === 'once' ? 0n : divide(row.planCents, periods.length);
  }
  if (row.role === 'rent') return cents(settings.rent) + cents(settings.utilities);
  if (row.role === 'transit' && !row.schedule && !row.periodicity) {
    const renewal = schedulePrice(row, row, settings, tariff, settings.startDate, base, true);
    // The resolved `price` property is the first ticket price, so use the source tariff for renewal.
    const next = row.hasPriceOverride ? renewal : tariff?.after ?? renewal;
    return divide(cents(next), QUARTER);
  }
  if (row.schedule || (row.periodicity && row.periodicity !== 'research') || row.user) {
    return divide(row.planCents, periods.length);
  }
  const profile = row.quantities?.[base] ?? [];
  const currentPrice = cents(row.price);
  if (row.name === 'Поддерживающий клининг') {
    return divide(cost(currentPrice, units(profile[1]) + units(profile[2])), 2);
  }
  return divide(cost(currentPrice, profile.reduce((sum, qty) => sum + units(qty), 0n)), QUARTER);
}

function enabledAnnual(row) {
  return row.enabled && !row.owned && recurring(row) ? cost(cents(row.price), units(row.demand)) : 0n;
}

function publicOccurrence(slot, remaining) {
  return {
    id: slot.id, scheduleId: slot.scheduleId, itemId: slot.itemId, name: slot.name, categoryId: slot.categoryId,
    type: slot.type, role: slot.role, month: slot.month, date: slot.date, quantity: slot.quantity, price: slot.price,
    planned: rubles(slot.cents), basePlan: rubles(slot.baseCents), actualQuantity: quantity(slot.completedUnits),
    actual: rubles(slot.actualCents), remaining: rubles(remaining), enabled: slot.enabled, inPeriod: slot.inPeriod,
  };
}

function cashEvent(events, date, change) { events.set(date, (events.get(date) ?? 0n) + change); }

function cashCurve(settings, periods, events, reserve) {
  const hasIncome = settings.income !== null;
  const known = hasIncome && settings.capital !== null;
  let running = 0n;
  let peak = 0n;
  let first = 0n;
  let deficitDate = null;
  const capital = cents(settings.capital);
  const week = shifted(settings.startDate, 6);
  const monthBalances = Array(periods.length).fill(null);
  let cursor = 0;
  for (const [date, change] of [...events].sort((a, b) => a[0].localeCompare(b[0]))) {
    while (cursor < periods.length && date > periods[cursor].end) {
      monthBalances[cursor++] = known ? rubles(capital + running) : null;
    }
    running += change;
    const drawdown = positive(-running);
    peak = greater(peak, drawdown);
    if (date <= week) first = greater(first, drawdown);
    if (known && !deficitDate && capital + running < 0n) deficitDate = date;
  }
  while (cursor < periods.length) monthBalances[cursor++] = known ? rubles(capital + running) : null;
  return {
    requiredCapital: hasIncome ? rubles(positive(peak + reserve)) : null,
    minimumStart: rubles(first), monthBalances,
    balance: known ? rubles(capital + running) : null, deficitDate,
    savingsForecast: known ? rubles(running - reserve) : null,
  };
}

function toSettings(data, scenario) {
  const defaults = createScenario(scenario.id, scenario.name, scenario.base, data.checkedAt).settings;
  const settings = { ...defaults, ...scenario.settings };
  settings.months = Math.max(1, Math.min(120, Math.trunc(finite(settings.months, defaults.months))));
  settings.startDate = dateValid(settings.startDate) ? settings.startDate : defaults.startDate;
  settings.incomeDay = Math.max(1, Math.min(31, Math.trunc(finite(settings.incomeDay, defaults.incomeDay))));
  return settings;
}

/** Produce one read-only view of the current scenario. Every monetary accumulator below uses kopecks. */
export function calculate(data, scenario) {
  const settings = toSettings(data, scenario);
  const periods = makePeriods(settings);
  const base = CASES.has(scenario.base) ? scenario.base : 'a';
  const tariff = data.transportTariff;
  const categories = [...data.categories, ...(scenario.categories ?? [])].map((category) => ({
    ...category, plan: 0, actual: 0, remaining: 0, limit: settings.limits?.[category.id] ?? null,
  }));
  const categoryTotals = new Map(categories.map((c) => [c.id, { plan: 0n, actual: 0n, remaining: 0n }]));
  const overrides = scenario.overrides ?? {};
  const modelRows = [
    ...consumerItems(data, scenario).map((item) => buildRow(item, overrides[item.id] ?? {}, settings, periods, tariff, base, false)),
    ...(scenario.customItems ?? []).map((item) => buildRow(item, overrides[item.id] ?? {}, settings, periods, tariff, base, true)),
  ];
  const byId = new Map(modelRows.map((row) => [row.id, row]));
  const events = new Map();
  const incomeData = scheduleIncomes(settings, periods, scenario.incomes ?? []);
  for (const income of incomeData.incomes) {
    if (income.inPeriod) cashEvent(events, income.date, cents(income.amount));
  }
  const actuals = (scenario.actuals ?? []).map((entry) => {
    const linked = byId.get(entry.itemId);
    const periodMonth = dateValid(entry.date) ? periodIndex(entry.date, settings.startDate) : -1;
    const categoryId = categoryTotals.has(entry.categoryId) ? entry.categoryId : linked?.categoryId ?? 'other';
    return { ...entry, categoryId, periodMonth, inPeriod: Boolean(periods[periodMonth]), refundable: refundable(linked?.role) };
  });
  const booked = actuals.filter((a) => a.inPeriod).sort((a, b) => a.date.localeCompare(b.date));
  for (const entry of booked) {
    const period = periods[entry.periodMonth];
    const linked = byId.get(entry.itemId);
    const bookedCents = cents(entry.amount);
    cashEvent(events, entry.date, -bookedCents);
    if (entry.refundable) period.refundableActualCents += bookedCents;
    else {
      period.actualCents += bookedCents;
      const category = categoryTotals.get(entry.categoryId);
      if (category) category.actual += bookedCents;
    }
    if (linked) distribute(entry, linked);
  }

  const rows = [];
  const occurrences = [];
  let monthlyRegular = 0n;
  let minimumIncome = 0n;
  let eligibleReserve = 0n;
  let plannedProgress = 0;
  let completed = 0;
  let savings = 0n;
  let conditionalCents = 0n;
  let refundableCents = 0n;
  let reconciledCost = 0n;
  for (const row of modelRows) {
    let gross = 0n;
    let outstanding = 0n;
    let comparable = 0n;
    let totalUnits = 0n;
    let plannedUnits = 0n;
    let completedUnits = 0n;
    const resultSlots = [];
    const isRefundable = refundable(row.role);
    const isRecurring = recurring(row);
    const category = categoryTotals.get(row.categoryId);
    for (const slot of row.slots) {
      if (slot.inPeriod) totalUnits += slot.units;
      const fulfilled = slot.baseCents - cost(slot.unitCents, slot.units - slot.completedUnits);
      comparable += fulfilled;
      const remaining = slot.enabled ? positive(slot.cents - fulfilled) : 0n;
      const resultSlot = publicOccurrence(slot, remaining);
      resultSlots.push(resultSlot);
      if (!slot.enabled) continue;
      occurrences.push(resultSlot);
      gross += slot.cents;
      outstanding += remaining;
      plannedUnits += slot.units;
      completedUnits += slot.completedUnits;
      const period = periods[slot.month];
      cashEvent(events, slot.date, -remaining);
      if (isRefundable) {
        period.depositCents += slot.cents;
        period.refundableRemainingCents += remaining;
        refundableCents += slot.cents;
        continue;
      }
      period.planCents += slot.cents;
      period.remainingCents += remaining;
      period.byCategoryCents.set(row.categoryId, (period.byCategoryCents.get(row.categoryId) ?? 0n) + slot.cents);
      if (category) {
        category.plan += slot.cents;
        category.remaining += remaining;
      }
      if (isRecurring) period.regularCents += slot.cents;
      if (row.type === 'oneTime' || (row.type === 'conditional' && row.role !== 'commission')) period.setupCents += slot.cents;
      if (row.role === 'rent') period.rentCents += slot.cents;
      else if (row.role === 'commission') period.commissionCents += slot.cents;
      else eligibleReserve += slot.cents;
      if (row.type === 'conditional' && row.role !== 'commission') conditionalCents += slot.cents;
    }
    const tracksProgress = plannedUnits > 0n && (row.type === 'oneTime' || row.type === 'conditional') && !row.role;
    if (tracksProgress) {
      plannedProgress += 1;
      if (completedUnits >= plannedUnits) completed += 1;
    }
    if (!isRefundable) reconciledCost += comparable;
    const delta = row.actualCents - comparable;
    if (comparable > 0n && delta < 0n && !isRefundable) savings -= delta;
    row.planCents = gross;
    row.hasPriceOverride = Object.hasOwn(overrides[row.id] ?? {}, 'price');
    const monthly = monthlyRunRate(row, settings, periods, tariff, base);
    monthlyRegular += monthly;
    if (scenario.profile) {
      if (row.status === 'required') minimumIncome += monthly;
    } else if ((row.status === 'required' || row.categoryId === 'groceries') && row.categoryId !== 'eating') minimumIncome += monthly;
    if (!scenario.profile && row.categoryId === 'eating' && row.enabled && !row.owned) {
      const normalMeals = row.schedule || row.user ? divide(plannedUnits, periods.length)
        : divide((row.quantities?.[base] ?? []).reduce((sum, q) => sum + units(q), 0n), QUARTER);
      minimumIncome += cost(cents(base === 'a' ? 130 : 170), normalMeals);
    }
    const { slots, allocation, allocationById, allocationCursor, actualCents, actualUnits, planCents, hasPriceOverride, ...sourceRow } = row;
    rows.push({
      ...sourceRow, monthlyEquivalent: rubles(monthly),
      annualEquivalent: row.basketSpec && !row.schedule && (!row.periodicity || row.periodicity === 'research')
        ? rubles(enabledAnnual(row)) : rubles(monthly * 12n),
      quantity: quantity(totalUnits), plannedQuantity: quantity(plannedUnits), planned: rubles(gross),
      actualQuantity: quantity(actualUnits), actual: rubles(actualCents), remaining: rubles(outstanding),
      forecast: rubles(actualCents + outstanding), delta: rubles(delta),
      comparablePlan: rubles(comparable), occurrences: resultSlots, complete: plannedUnits > 0n && completedUnits >= plannedUnits,
    });
  }
  occurrences.sort((a, b) => a.date.localeCompare(b.date));

  const reserve = cost(eligibleReserve, units(Math.max(0, Math.min(100, finite(settings.reserveRate))) / 100));
  const curves = cashCurve(settings, periods, events, reserve);
  let cumulative = 0n;
  const months = periods.map((period) => {
    const forecast = period.actualCents + period.remainingCents;
    const cashOutflow = forecast + period.refundableRemainingCents + period.refundableActualCents;
    cumulative += forecast;
    return {
      index: period.index, label: period.label, start: period.start, end: period.end,
      plan: rubles(period.planCents), actual: rubles(period.actualCents), remaining: rubles(period.remainingCents),
      forecast: rubles(forecast), rent: rubles(period.rentCents), regular: rubles(period.regularCents),
      setup: rubles(period.setupCents), income: settings.income === null ? null : rubles(period.incomeCents),
      balance: curves.monthBalances[period.index], cumulative: rubles(cumulative),
      cumulativePlan: rubles(periods.slice(0, period.index + 1).reduce((sum, p) => sum + p.planCents, 0n)),
      deposit: rubles(period.depositCents), commission: rubles(period.commissionCents), cashOutflow: rubles(cashOutflow),
      byCategory: Object.fromEntries([...period.byCategoryCents].map(([key, value]) => [key, rubles(value)])),
    };
  });
  for (const category of categories) {
    const totals = categoryTotals.get(category.id);
    category.plan = rubles(totals.plan);
    category.actual = rubles(totals.actual);
    category.remaining = rubles(totals.remaining);
  }
  const sumField = (field) => periods.reduce((sum, period) => sum + period[field], 0n);
  const plan = sumField('planCents');
  const actual = sumField('actualCents');
  const remaining = sumField('remainingCents');
  const rent = sumField('rentCents');
  const refundableForecast = sumField('refundableRemainingCents') + sumField('refundableActualCents');
  const forecast = actual + remaining;
  const holding = periods[0].actualCents + periods[0].remainingCents + periods[0].refundableRemainingCents + periods[0].refundableActualCents;
  const targetIncome = (rate) => rubles(monthlyRegular * 100n / BigInt(100 - rate) + (monthlyRegular * 100n % BigInt(100 - rate) > 0n ? 1n : 0n));
  const savingRate = Math.max(0, Math.min(100, finite(settings.savingRate)));
  const incomeGoal = savingRate < 100 ? moneyRound(rubles(monthlyRegular) / (1 - savingRate / 100)) : null;
  const groups = {};
  for (const group of ['consumer','mandatory','housing','setup','deposit']) {
    const members = rows.filter(r => budgetGroup(r) === group);
    const annual = members.reduce((sum, r) => sum + cents(r.annualEquivalent), 0n);
    const missing = members.filter(r => r.enabled && !r.owned && r.priceMissing).length;
    groups[group] = { missing, annual: missing ? null : rubles(annual), monthly: missing ? null : rubles(divide(annual, 12)),
      cash: rubles(members.reduce((sum, r) => sum + cents(r.planned), 0n)) };
  }
  groups.savings = { monthly: settings.income === null ? null : moneyRound(settings.income * savingRate / 100) };
  groups.savings.annual = groups.savings.monthly === null ? null : moneyRound(groups.savings.monthly * 12);
  return {
    groups, scenario, settings, categories, rows, occurrences, actuals, incomes: incomeData.incomes, months,
    totals: {
      plan: rubles(plan), withoutRent: rubles(plan - rent), setup: rubles(sumField('setupCents')),
      regular: rubles(sumField('regularCents')), monthlyRegular: rubles(monthlyRegular), firstMonth: rubles(periods[0].planCents),
      reserve: rubles(reserve), actual: rubles(actual), remaining: rubles(remaining), forecast: rubles(forecast),
      balance: curves.balance, progress: plannedProgress ? completed / plannedProgress : 0,
      rent: rubles(rent), deposit: rubles(refundableCents), commission: rubles(sumField('commissionCents')),
      refundableActual: rubles(sumField('refundableActualCents')), refundableForecast: rubles(refundableForecast),
      conditional: rubles(conditionalCents), minimumStart: curves.minimumStart,
      recommendedStart: rubles(holding + reserve), need: rubles(forecast + refundableForecast + reserve),
      minimumIncome: rubles(minimumIncome), income10: targetIncome(10), income20: targetIncome(20), income30: targetIncome(30),
      incomeGoal, buffer3: rubles(monthlyRegular * 3n), buffer6: rubles(monthlyRegular * 6n),
      delta: rubles(actual - reconciledCost), forecastDelta: rubles(forecast - plan), completed, selected: plannedProgress,
      savings: rubles(savings), savingsForecast: curves.savingsForecast, deficitDate: curves.deficitDate,
      incomeTotal: settings.income === null ? null : rubles(incomeData.total), requiredCapital: curves.requiredCapital,
      cashOutflow: rubles(forecast + refundableForecast), dueFirstMonth: rubles(holding),
    },
  };
}
