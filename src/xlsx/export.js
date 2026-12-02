import { calculate, createScenario } from '../finance.js';
import { makePackage } from './package.js';
import { ST, date, excelDate, formula, hyperlink, input, money } from './parts.js';
import { NAMES, ROLES, STATUS, TYPES, config, factSheet, planSheet, ref, set, settingsSheet, subsetSheet, top } from './model.js';

const OPTIONAL = { a: 'comparison', b: 'comparison', comparison: 'comparison', fact: 'actual', cushion: 'cushion', source: 'sources', charts: 'charts' };
const excluded = ['Залог', 'Возвратный'];
const textFormula = (expression, cached) => formula(expression, cached ?? '', ST.text);
const count = (expression, cached) => formula(expression, cached, ST.count);
const sum = (table, field, ...criteria) => {
  const values = criteria.map(([key, value]) => `${table}[${key}],${value}`).join(',');
  return values ? `SUMIFS(${table}[${field}],${values})` : `SUM(${table}[${field}])`;
};
const plan = (field, ...criteria) => sum('BuyPlan', field, ...criteria);
const fact = (field, ...criteria) => sum('FactLog', field, ...criteria);
const nonrefundable = excluded.map((role) => ['Назначение', `"<>${role}"`]);
const active = ['Месяц', '">0"'];
const recurring = (field, ...criteria) => ['Постоянные', 'Переменные'].map((type) =>
  plan(field, ...nonrefundable, ['Назначение', '"<>Комиссия"'], ['Вид', `"${type}"`], ...criteria)).join('+');
const setup = (field, ...criteria) => ['Единовременные', 'Условные'].map((type) =>
  plan(field, ...nonrefundable, ['Назначение', '"<>Комиссия"'], ['Вид', `"${type}"`], ...criteria)).join('+');
const roleAmount = (field, ...criteria) => excluded.map((role) => plan(field, ['Назначение', `"${role}"`], ...criteria)).join('+');
const paidDeposit = (...criteria) => excluded.map((role) => fact('Сумма', ['Назначение', `"${role}"`], ...criteria)).join('+');

function summarySheet(model, o) {
  const headers = ['Месяц', 'Начало', 'Конец', 'План', 'Факт', 'К покупке', 'Прогноз', 'Аренда', 'Регулярные', 'Разовые', 'Залог (план)', 'Доход', 'Баланс', 'Расходы нарастающим итогом', 'Денежный отток', 'Лимит'];
  const months = model.months;
  const rows = months.map((month, i) => {
    const n = i + 4;
    const match = ['Месяц', `A${n}`];
    const start = `EDATE(${set('start')},A${n}-1)`;
    const monthlyIncomeDate = `DATE(YEAR(B${n}),MONTH(B${n}),MIN(IF(ISNUMBER(${set('payday')}),${set('payday')},10),DAY(EOMONTH(B${n},0))))`;
    const income = `IF(OR(A${n}>${set('months')},NOT(ISNUMBER(${set('income')}))),"",IF(AND(${monthlyIncomeDate}>=B${n},${monthlyIncomeDate}<=C${n}),${set('income')},0)+IF(AND(MONTH(C${n})<>MONTH(B${n}),DAY(C${n})>=MIN(IF(ISNUMBER(${set('payday')}),${set('payday')},10),DAY(EOMONTH(C${n},0)))),${set('income')},0)${o.income ? `+${sum('ExtraIncome', 'Сумма', match)}` : ''})`;
    const balance = `IF(OR(A${n}>${set('months')},NOT(ISNUMBER(${set('capital')})),NOT(ISNUMBER(${set('income')}))),"",${set('capital')}+SUM($L$4:L${n})-SUM($O$4:O${n}))`;
    return [i + 1, formula(start, excelDate(month.start), ST.date), formula(`EDATE(${set('start')},A${n})-1`, excelDate(month.end), ST.date),
      formula(plan('План', ...nonrefundable, match), month.plan),
      formula(o.actual ? fact('Сумма', ...nonrefundable, match) : '0', month.actual),
      formula(plan('К покупке', ...nonrefundable, match), month.remaining),
      formula(`E${n}+F${n}`, month.forecast),
      formula(plan('План', ['Назначение', '"Аренда"'], match), month.rent),
      formula(recurring('План', match), month.regular), formula(setup('План', match), month.setup),
      formula(roleAmount('План', match), month.deposit),
      formula(income, month.income ?? ''), formula(balance, month.balance ?? ''),
      formula(`IF(A${n}>${set('months')},"",SUM($G$4:G${n}))`, month.cumulative),
      formula(`G${n}+${roleAmount('К покупке', match)}${o.actual ? `+${paidDeposit(match)}` : ''}`, month.cashOutflow),
      formula(`IF(ISNUMBER(${set('limit')}),${set('limit')},"")`, model.settings.budgetLimit ?? '')];
  });
  const last = rows.length + 3;
  const summary = top(NAMES.summary, 'Помесячный бюджет и разбивка по категориям. Возвратные залоги показаны отдельно.', headers, rows, {
    table: 'MonthBudget', widths: [13, 16, 16, 17, 17, 17, 17, 17, 17, 17, 17, 17, 17, 21, 21, 17],
    conditions: [{ range: `D4:D${last}`, operator: 'greaterThan', value: 'IF(ISNUMBER($P4),$P4,1E+99)' }, { range: `M4:M${last}`, operator: 'lessThan', value: '0' }],
  });
  summary.rows.push(['Итого', null, null, ...['D','E','F','G','H','I','J','K','L','M','N','O'].map((field) => {
    const cached = { D: model.totals.plan, E: model.totals.actual, F: model.totals.remaining, G: model.totals.forecast, H: model.totals.rent,
      I: model.totals.regular, J: model.totals.setup, K: model.totals.deposit, L: model.totals.incomeTotal, M: model.totals.balance,
      N: model.totals.forecast, O: model.totals.cashOutflow }[field];
    if (field === 'M') return formula(`INDEX(MonthBudget[Баланс],MIN(${set('months')},ROWS(MonthBudget[Баланс])))`, cached ?? '');
    if (field === 'N') return formula('SUM(MonthBudget[Прогноз])', cached);
    const aggregate = `SUM(${field}4:${field}${last})`;
    return formula(field === 'L' ? `IF(ISNUMBER(${set('income')}),${aggregate},"")` : aggregate, cached ?? '');
  })], null);
  const categoryHeaders = ['Категория', 'План', 'Факт', 'К покупке', 'Лимит категории', ...months.map((m) => `Месяц ${m.index + 1}`)];
  const catHead = summary.rows.length + 1;
  summary.rows.push({ style: ST.header, cells: categoryHeaders });
  model.categories.forEach((category, i) => {
    const n = catHead + i + 1;
    const criterion = ['Категория', `A${n}`];
    summary.rows.push([category.name,
      formula(plan('План', ...nonrefundable, criterion), category.plan),
      formula(o.actual ? fact('Сумма', ...nonrefundable, active, criterion) : '0', category.actual),
      formula(plan('К покупке', ...nonrefundable, criterion), category.remaining), money(category.limit, true),
      ...months.map((month) => formula(plan('План', ...nonrefundable, criterion, ['Месяц', month.index + 1]), month.byCategory[category.id] ?? 0))]);
  });
  summary.tables.push({ name: 'CategoryBudget', start: catHead, end: summary.rows.length, headers: categoryHeaders });
  summary.conditions.push({ range: `B${catHead + 1}:B${summary.rows.length}`, operator: 'greaterThan', value: `IF(ISNUMBER($E${catHead + 1}),$E${catHead + 1},1E+99)` });
  return { summary, catHead };
}

function itemReconciliation(fact, records) {
  const first = 13;
  const headers = ['ID позиции', 'Наименование', 'План', 'Факт', 'План купленного', 'Отклонение', 'Экономия', 'Перерасход'];
  const items = [...new Map(records.map(({ item }) => [item.id, item])).values()];
  const rows = items.map((item, i) => {
    const n = i + 4;
    const key = ['ID позиции', `N${n}`];
    const actualByItem = sum('FactLog', 'Сумма', active, key);
    return [item.id, item.name, formula(plan('План', key), item.planned), formula(actualByItem, item.actual),
      formula(plan('Зачтённый план', key), item.comparablePlan), formula(`Q${n}-R${n}`, item.delta),
      formula(`IF(R${n}>0,MAX(0,-S${n}),0)`, item.comparablePlan > 0 ? Math.max(0, -item.delta) : 0), formula(`MAX(0,S${n})`, Math.max(0, item.delta))];
  });
  fact.rows[2] = { ...fact.rows[2], cells: [...fact.rows[2].cells, null, ...headers] };
  rows.forEach((row, i) => {
    const current = fact.rows[i + 3] ?? [];
    fact.rows[i + 3] = [...Array.from({ length: first }, (_, c) => current[c] ?? null), ...row];
  });
  fact.widths.push(3, 21, 40, 18, 18, 20, 19, 19, 19);
  fact.tables.push({ name: 'ItemReconciliation', col: first, start: 3, end: rows.length + 3, headers });
  fact.conditions ??= [];
  fact.conditions.push({ range: `S4:S${rows.length + 3}`, operator: 'greaterThan', value: '0' }, { range: `S4:S${rows.length + 3}`, operator: 'lessThan', value: '0', style: 1 });
}

const reserveExpr = `ROUND(${plan('План', ...nonrefundable, ['Назначение', '"<>Аренда"'], ['Назначение', '"<>Комиссия"'])}*${set('reserve')},2)`;
const progressExpr = 'IFERROR(SUM(BuyPlan[Покупка завершена])/SUM(BuyPlan[Отслеживается]),0)';
const balanceExpr = `IF(AND(ISNUMBER(${set('income')}),ISNUMBER(${set('capital')})),${set('capital')}+SUM(MonthBudget[Доход])-SUM(MonthBudget[Денежный отток]),"")`;

function dashboard(model, o) {
  const t = model.totals;
  const kpi = (expression, cached, style = ST.kpi) => formula(expression, cached ?? '', style);
  const rows = [
    { style: ST.key, cells: ['План расходов', null, null, null, 'Прогноз расходов', null, null, null, 'Финансовый остаток', null, null, null, 'К покупке'] },
    [kpi('SUM(MonthBudget[План])', t.plan), null, null, null, kpi('SUM(MonthBudget[Прогноз])', t.forecast), null, null, null, kpi(balanceExpr, t.balance), null, null, null, kpi('SUM(MonthBudget[К покупке])', t.remaining)],
    null,
    { style: ST.key, cells: ['Разовые расходы', null, null, null, 'Регулярные расходы', null, null, null, 'Прогресс покупок', null, null, null, o.cushion ? 'Финансовый резерв' : 'Возвратные залоги'] },
    [kpi('SUM(MonthBudget[Разовые])', t.setup), null, null, null, kpi('SUM(MonthBudget[Регулярные])', t.regular), null, null, null, kpi(progressExpr, t.progress, ST.pct), null, null, null,
      o.cushion ? kpi(reserveExpr, t.reserve) : kpi('SUM(MonthBudget[Залог (план)])', t.deposit)],
    null,
    ['Факт', null, null, null, 'План без аренды', null, null, null, 'Аренда', null, null, null, 'Выбрано покупок'],
    [kpi('SUM(MonthBudget[Факт])', t.actual), null, null, null, kpi('SUM(MonthBudget[План])-SUM(MonthBudget[Аренда])', t.withoutRent), null, null, null,
      kpi('SUM(MonthBudget[Аренда])', t.rent), null, null, null, kpi('SUM(BuyPlan[Отслеживается])', t.selected, ST.count)],
  ];
  const sheet = top(NAMES.dashboard, `My Little Home · ${model.scenario.name} · ${model.months.length} мес.`, ['Мой бюджет'], [], {
    widths: Array(16).fill(10), merge: ['A1:O1', 'A2:O2', 'A3:O3', ...[4,5,7,8,10,11].flatMap((n) => ['A:D','E:H','I:L','M:P'].map((span) => span.replace(':', `${n}:`) + n))],
  });
  sheet.rows.splice(3, 1, ...rows);
  return sheet;
}

function referenceSheet(model, records, data, o) {
  const headers = ['Категория', 'Статус', 'Приоритет', 'Вид расходов', 'Код категории'];
  const values = Array.from({ length: Math.max(model.categories.length, 5) }, (_, i) =>
    [model.categories[i]?.name, Object.values(STATUS)[i], i < 5 ? `P${i}` : null, Object.values(TYPES)[i], model.categories[i]?.id]);
  const sheet = top(NAMES.reference, 'Списки для ввода и расчётные таблицы для покупок и движения денег.', headers, values,
    { table: 'BudgetReference', widths: [33, 24, 14, 21, 21, 4, 23, 36, 16, 16, 21, 22, 4, 16, 19, 19, 19] });
  const items = [...new Map(records.map(({ item }) => [item.id, item])).values()];
  const progressHeaders = ['ID позиции', 'Наименование', 'Выбрано', 'Куплено', 'Регулярно в месяц', 'Необходимый доход'];
  const dates = [];
  if (o.cushion) {
    const start = excelDate(model.settings.startDate);
    const activeEnd = excelDate(model.months.at(-1).end);
    const end = start + model.months.length * 31 - 1;
    const inflows = new Map();
    const outflows = new Map();
    const register = (ledger, date, amount) => ledger.set(excelDate(date), (ledger.get(excelDate(date)) ?? 0) + amount);
    model.occurrences.forEach((entry) => register(outflows,entry.date,entry.remaining));
    model.actuals?.filter((entry) => entry.inPeriod).forEach((entry) => register(outflows,entry.date,entry.amount));
    model.incomes?.filter((entry) => entry.inPeriod).forEach((entry) => register(inflows,entry.date,entry.amount));
    let need = 0;
    for (let serial = start; serial <= end; serial++) {
      const n = serial - start + 4;
      const isActive = `ISNUMBER(N${n})`;
      const dateRef = `N${n}`;
      const payday = `MIN(IF(ISNUMBER(${set('payday')}),${set('payday')},10),DAY(EOMONTH(${dateRef},0)))`;
      const outflow = outflows.get(serial) ?? 0;
      const inflow = inflows.get(serial) ?? 0;
      need = Math.round((need + outflow - inflow) * 100) / 100;
      dates.push([
        formula(`IF(${set('start')}+ROW()-4<EDATE(${set('start')},${set('months')}),${set('start')}+ROW()-4,"")`, serial <= activeEnd ? serial : '', ST.date),
        formula(`IF(${isActive},${plan('К покупке', ['Дата',dateRef])}${o.actual ? `+${fact('Сумма',['Дата',dateRef])}` : ''},0)`, outflow),
        formula(`IF(${isActive},IF(AND(ISNUMBER(${set('income')}),DAY(${dateRef})=${payday}),${set('income')},0)${o.income ? `+${sum('ExtraIncome','Сумма',['Дата',dateRef])}` : ''},0)`, inflow),
        formula(`SUM($O$4:O${n})-SUM($P$4:P${n})`, need),
      ]);
    }
  }
  const last = Math.max(values.length, items.length, dates.length);
  const dailyHeaders = ['Дата', 'Денежный отток', 'Денежный приток', 'Потребность в деньгах'];
  sheet.rows[2] = { ...sheet.rows[2], cells: [...headers, null, ...progressHeaders, ...(o.cushion ? [null, ...dailyHeaders] : [])] };
  const tracked = ['Единовременные', 'Условные'];
  const minimum = model.totals.minimumIncome;
  const monthly = model.totals.monthlyRegular;
  for (let i = 0; i < last; i++) {
    const n = i + 4;
    const item = items[i];
    let detail = Array(progressHeaders.length).fill(null);
    if (item) {
      const key = ['ID позиции', `G${n}`];
      const selection = [['Назначение','""'], ['Включено',1], ['Уже имеется',0], active, key];
      const slotQty = tracked.map((type) => plan('Количество', ...selection, ['Вид', `"${type}"`])).join('+');
      const boughtQty = tracked.map((type) => plan('Куплено', ...selection, ['Вид', `"${type}"`])).join('+');
      const selected = item.enabled && !item.owned && !item.role && ['oneTime','conditional'].includes(item.type) && item.plannedQuantity > 0;
      const base = model.scenario.base;
      const initialQty = item.quantities?.[base] ?? [];
      const recurringActual = recurring('План', key);
      const price = `IFERROR(INDEX(BuyPlan[Цена],MATCH(G${n},BuyPlan[ID позиции],0)),0)`;
      const flags = `IFERROR(AND(INDEX(BuyPlan[Включено],MATCH(G${n},BuyPlan[ID позиции],0))=1,INDEX(BuyPlan[Уже имеется],MATCH(G${n},BuyPlan[ID позиции],0))<>1,OR(INDEX(BuyPlan[Вид],MATCH(G${n},BuyPlan[ID позиции],0))="Постоянные",INDEX(BuyPlan[Вид],MATCH(G${n},BuyPlan[ID позиции],0))="Переменные")),FALSE)`;
      const specialTransit = item.role === 'transit' && !item.schedule && !item.periodicity && data.transportTariff && !Object.hasOwn(model.scenario.overrides?.[item.id] ?? {}, 'price');
      const cleaning = item.name === 'Поддерживающий клининг';
      const average = item.basketSpec ? item.demand / 12 : initialQty.slice(cleaning ? 1 : 0).reduce((a, b) => a + b, 0) / (cleaning ? 2 : 3);
      const currentQty = plan('Количество', ['Включено',1], ['Уже имеется',0], active, key);
      let rate = `${price}*MAX(0,${average}+(${currentQty}-${item.plannedQuantity ?? 0})/${set('months')})`;
      let monthlyCache = (item.price ?? 0) * average;
      if (item.role === 'rent') {
        rate = `${set('rent')}+${set('utilities')}`;
        monthlyCache = model.settings.rent + model.settings.utilities;
      } else if (item.role === 'transit' && !item.schedule && !item.periodicity) {
        rate = specialTransit ? `(${price}+${data.transportTariff.after - (item.price ?? 0)})/3` : `${price}/3`;
        monthlyCache = (specialTransit ? data.transportTariff.after : item.price ?? 0) / 3;
      } else if (item.user || item.schedule || (item.periodicity && item.periodicity !== 'research')) {
        rate = `(${recurringActual})/${set('months')}`;
        monthlyCache = item.planned / model.settings.months;
      }
      if (item.basketSpec && (item.schedule || (item.periodicity && item.periodicity !== 'research'))) {
        const cadence = {monthly:1, quarterly:3, yearly:12}[item.periodicity];
        if (cadence) {
          const seeds = item.schedule ?? item.configuredSchedule.slice(0, 1);
          rate = `${price}*${seeds.reduce((sum, slot) => sum + slot.quantity, 0) / cadence}`;
        } else if (item.periodicity === 'once') rate = '0';
        monthlyCache = item.monthlyEquivalent;
      }
      const liveRegular = item.enabled && !item.owned && ['fixed','variable'].includes(item.type) && !['deposit','refundable','commission'].includes(item.role);
      if (!liveRegular) monthlyCache = 0;
      if (['deposit','refundable','commission'].includes(item.role)) rate = '0';
      monthlyCache = Math.round(monthlyCache * 100) / 100;
      const monthlyExpr = `IF(${flags},ROUND(${rate},2),0)`;
      const status = `IFERROR(INDEX(BuyPlan[Статус],MATCH(G${n},BuyPlan[ID позиции],0)),"")`;
      const category = `IFERROR(INDEX(BuyPlan[Категория],MATCH(G${n},BuyPlan[ID позиции],0)),"")`;
      const mealQty = item.user || item.schedule ? `${currentQty}/${set('months')}` : average;
      const mealCache = item.user || item.schedule ? item.plannedQuantity / model.settings.months : average;
      const foodOut = model.categories.find((entry) => entry.id === 'eating')?.name;
      const foodHome = model.categories.find((entry) => entry.id === 'groceries')?.name;
      const mealsPrice = base === 'a' ? 130 : 170;
      const minimumExpr = model.scenario.profile ? `IF(${status}="Обязательная",K${n},0)` : `IF(${category}="${foodOut}",IF(${flags},ROUND(${mealQty}*${mealsPrice},2),0),IF(OR(${category}="${foodHome}",${status}="Обязательная"),K${n},0))`;
      const minimumCache = model.scenario.profile ? (item.status === 'required' ? monthlyCache : 0) : item.categoryId === 'eating' ? (liveRegular ? Math.round(mealCache * mealsPrice * 100) / 100 : 0) :
        (item.categoryId === 'groceries' || item.status === 'required') ? monthlyCache : 0;
      detail = [item.id, item.name, count(`IF(${slotQty}>0,1,0)`, Number(selected)), count(`IF(AND(I${n}=1,${boughtQty}>=${slotQty}),1,0)`, Number(selected && item.complete)),
        formula(monthlyExpr, monthlyCache), formula(minimumExpr, minimumCache)];
    }
    sheet.rows[i + 3] = [...(values[i] ?? Array(headers.length).fill(null)), null, ...detail,
      ...(o.cushion ? [null, ...(dates[i] ?? [])] : [])];
  }
  sheet.tables.push({ name: 'ProgressItems', col: 6, start: 3, end: items.length + 3, headers: progressHeaders });
  if (o.cushion) {
    sheet.tables.push({ name: 'DailyCash', col: 13, start: 3, end: dates.length + 3, headers: dailyHeaders });
    sheet.rows.push([null, 'Итого', null, null, null, null, null, null, count('SUM(ProgressItems[Выбрано])',model.totals.selected), count('SUM(ProgressItems[Куплено])',model.totals.completed),
      formula('SUM(ProgressItems[Регулярно в месяц])', monthly), formula('SUM(ProgressItems[Необходимый доход])', minimum)]);
  }
  return sheet;
}

function cushionSheet(model) {
  const t = model.totals;
  const reserve = ref(NAMES.cushion, 'B4');
  const runRate = ref(NAMES.cushion, 'B8');
  const endBalance = balanceExpr;
  const rows = [
    ['Резерв', formula(reserveExpr, t.reserve), 'Доля расходов без аренды, залогов и комиссии.'],
    ['Минимум на первую неделю', formula('MAX(0,MAX(QualifiedWeek))', t.minimumStart), 'Максимальный дефицит за первые семь дней.'],
    ['На первый месяц с резервом', formula(`INDEX(MonthBudget[Денежный отток],1)+${reserve}`, t.recommendedStart), 'Сумма расходов первого месяца, включая залог и финансовый резерв.'],
    ['Потребность на весь период', formula(`SUM(MonthBudget[Денежный отток])+${reserve}`, t.need), 'Учитывает выбранные, запланированные и уже оплаченные позиции.'],
    ['Регулярная нагрузка в месяц', formula('SUM(ProgressItems[Регулярно в месяц])', t.monthlyRegular), 'Оценка регулярных расходов на месяц.'],
    ['Необходимый ежемесячный доход', formula('SUM(ProgressItems[Необходимый доход])', t.minimumIncome), 'Базовые регулярные расходы.'],
    ['Доход для цели накоплений', formula(`IFERROR(ROUND(${runRate}/(1-${set('savings')}),2),"")`, t.incomeGoal ?? ''), 'Регулярные расходы с учётом цели накоплений.'],
    ['Доход для накоплений 10%', formula(`ROUNDUP(${runRate}/0.9,2)`, t.income10), 'Регулярные расходы составляют 90% дохода.'],
    ['Доход для накоплений 20%', formula(`ROUNDUP(${runRate}/0.8,2)`, t.income20), 'Регулярные расходы составляют 80% дохода.'],
    ['Доход для накоплений 30%', formula(`ROUNDUP(${runRate}/0.7,2)`, t.income30), 'Регулярные расходы составляют 70% дохода.'],
    ['Подушка на три месяца', formula(`${runRate}*3`, t.buffer3), 'Три месяца регулярных расходов.'],
    ['Подушка на шесть месяцев', formula(`${runRate}*6`, t.buffer6), 'Шесть месяцев регулярных расходов.'],
    ['Минимальный начальный капитал с резервом', formula(`IF(ISNUMBER(${set('income')}),MAX(0,MAX(DailyCash[Потребность в деньгах]))+${reserve},"")`, t.requiredCapital ?? ''), 'Наибольший накопленный дефицит по дням плюс резерв.'],
    ['Прогноз накоплений после резерва', formula(`IF(ISNUMBER(${endBalance}),${endBalance}-${set('capital')}-${reserve},"")`, t.savingsForecast ?? ''), 'Остаток без начального капитала за вычетом резерва.'],
  ];
  return top(NAMES.cushion, 'Размер резерва и потребность в деньгах при выбранном плане.', ['Показатель', 'Сумма', 'Как считается'], rows,
    { widths: [51, 22, 82], conditions: [{ range: 'B17:B17', operator: 'lessThan', value: '0' }] });
}

function baselines(data, models) {
  return ['a', 'b'].map((base) => {
    const candidate = models?.find((other) => other.scenario.id === base);
    if (candidate) {
      return calculate(data, { ...candidate.scenario, actuals: [], incomes: [], settings: { ...candidate.settings, income: null, capital: null } });
    }
    return calculate(data, createScenario(base, NAMES[base].slice(3), base, data.checkedAt));
  });
}

function baselineSheet(model, key, categories) {
  const headers = ['ID позиции', 'Наименование', 'Категория', 'Месяц', 'Дата', 'Количество', 'Цена', 'План', 'Назначение', 'Вид'];
  const rows = model.occurrences.map((entry, i) => {
    const n = i + 4;
    return [entry.itemId, entry.name, categories.get(entry.categoryId) ?? entry.categoryId, entry.month + 1, date(entry.date), input(entry.quantity, ST.inputNumber),
      money(entry.price, true), formula(`IF(ISNUMBER(G${n}),ROUND(F${n}*G${n},2),0)`, entry.planned), ROLES[entry.role] ?? '', TYPES[entry.type]];
  });
  const table = key === 'a' ? 'BudgetA' : 'BudgetB';
  const sheet = top(NAMES[key], `${model.scenario.name}. Редактируйте розовые ячейки; на листе сравнения будут пересчитаны итоги.`, headers, rows,
    { table, freeze: [2,3], widths: [21, 39, 29, 11, 16, 14, 19, 19, 18, 19] });
  sheet.rows.push(['Итого расходов', null, null, null, null, null, null, formula(sum(table, 'План', ...nonrefundable), model.totals.plan)]);
  return sheet;
}

function comparisonSheet(model, refs) {
  const scenarios = ['Бюджетно-средний A', 'Комфортный B', model.scenario.name];
  const headers = ['Сценарий', 'План', 'Аренда', 'Без аренды', 'Разовые', 'Регулярные', 'Резерв', 'Залог'];
  const rows = [...refs, model].map((current, i) => {
    const table = ['BudgetA','BudgetB','BuyPlan'][i];
    const n = i + 4;
    const t = current.totals;
    const budget = (...filters) => sum(table,'План',...nonrefundable,...filters);
    const allBudget = budget();
    const rent = budget(['Назначение','"Аренда"']);
    const commission = budget(['Назначение','"Комиссия"']);
    const sumType = (types) => types.map((type) => budget(['Вид',`"${type}"`],['Назначение','"<>Комиссия"'])).join('+');
    return [scenarios[i], formula(allBudget,t.plan), formula(rent,t.rent), formula(`B${n}-C${n}`,t.withoutRent),
      formula(sumType(['Единовременные','Условные']),t.setup), formula(sumType(['Постоянные','Переменные']),t.regular),
      formula(`ROUND((B${n}-C${n}-${commission})*${i === 2 ? set('reserve') : (current.settings.reserveRate / 100)},2)`,t.reserve),
      formula(excluded.map((role) => sum(table,'План',['Назначение',`"${role}"`])).join('+'),t.deposit)];
  });
  return top(NAMES.comparison, 'Разбивка трёх сценариев по единым определениям расходов.', headers, rows,
    { table: 'ScenarioComparison', widths: [35, 18, 18, 18, 18, 18, 18, 18] });
}

function conditionalSheet(records, categories, o) {
  const criteria = (item) => item.type === 'conditional' || excluded.includes(ROLES[item.role]) || item.role === 'commission';
  const headers = ['ID позиции', 'Наименование', 'Категория', 'Назначение', 'Дата', 'Количество', 'Цена', 'Включено', 'План', 'Факт позиции', 'Комментарий'];
  let detailRow = 3;
  const values = records.flatMap(({ item, occurrence }, i) => {
    if (!criteria(item)) return [];
    detailRow++;
    const key = i + 4;
    return [[item.id, textFormula(ref(NAMES.plan,`C${key}`), item.name), textFormula(ref(NAMES.plan,`D${key}`),categories.get(item.categoryId)),
      ROLES[item.role] ?? '', formula(ref(NAMES.plan,`H${key}`),excelDate(occurrence.date), ST.date), count(ref(NAMES.plan,`J${key}`),occurrence.quantity),
      formula(`IF(ISNUMBER(${ref(NAMES.plan,`K${key}`)}),${ref(NAMES.plan,`K${key}`)},"")`,occurrence.price ?? ''),
      count(ref(NAMES.plan,`L${key}`), Number(item.enabled)), formula(ref(NAMES.plan,`N${key}`),occurrence.planned),
      formula(o.actual ? fact('Сумма', active, ['ID позиции',`A${detailRow}`]) : '0', item.actual ?? 0), item.note ?? '']];
  });
  const sheet = top(NAMES.conditional, 'Залоги, комиссия и расходы, которые нужно подтвердить. Параметры въезда находятся в настройках.',
    headers, values, { table: 'ConditionalBudget', widths: [23, 36, 27, 19, 17, 15, 17, 12, 17, 17, 63] });
  sheet.rows.push(['Итого', null, null, null, null, null, null, null, formula('SUBTOTAL(109,ConditionalBudget[План])', values.reduce((total,row) => total + row[8].value, 0))]);
  return sheet;
}

function sourceSheet(data, model, records, o) {
  const headers = ['ID источника', 'Магазин или сервис', 'Ссылка', 'Проверено', 'Комментарий'];
  const relevantIds = new Set(records.flatMap(({item}) => item.sourceIds ?? []));
  const sources = (data.sources ?? []).filter((source) => o.mode === 'full' || relevantIds.has(source.id));
  const widths = [19, 33, 24, 17, 68, 3, 25, 45, 28, 19, 19, 17, 17, 18, 19, 16, 16, 16, 16, 16, 16, 66];
  const list = sources.map((source) => [source.id, source.store, hyperlink(source.url ? 'Перейти к источнику' : '',source.url),date(source.checkedAt),source.note]);
  const sheet = top(NAMES.source, 'Проверенные источники и исходные цены исследования. Пустая цена означает, что требуется уточнение.',
    headers, list, { table: 'PriceSources', widths });
  if (o.mode === 'full' || o.disabled) {
    const raw = o.mode === 'full' ? (model.scenario.profile ? model.rows : data.items) : model.rows.filter((item) => item.enabled || relevantIds.has(item.id));
    const details = ['ID позиции', 'Наименование', 'Категория', 'Подкатегория', 'Статус', 'Цена А', 'Цена Б', 'Источники', 'Карточка товара',
      'М1 А', 'М2 А', 'М3 А', 'М1 Б', 'М2 Б', 'М3 Б', 'Комментарий'];
    const names = new Map(model.categories.map((cat) => [cat.id, cat.name]));
    sheet.rows[2] = { ...sheet.rows[2], cells: [...headers,null,...details] };
    raw.forEach((item, i) => {
      const current = sheet.rows[i + 3] ?? [];
      sheet.rows[i + 3] = [...Array.from({ length: 5 }, (_, c) => current[c] ?? null), null,
        item.id, item.name, names.get(item.categoryId) ?? item.categoryId, item.subcategory, STATUS[item.status], money(item.prices?.a), money(item.prices?.b),
        item.sourceIds?.join(', '), hyperlink(item.url ? 'Открыть товар' : '',item.url), ...(item.quantities?.a ?? [0,0,0]), ...(item.quantities?.b ?? [0,0,0]), item.note];
    });
    sheet.tables.push({ name: 'ResearchCatalog', col: 6, start: 3, end: raw.length + 3, headers: details });
  }
  return sheet;
}

function chartData(model, o, catHead, alternatives) {
  const monthHeaders = ['Период','План','Факт','Прогноз','Баланс','Разовые','Регулярные','Нарастающим итогом'];
  const categoryHeaders = ['Категория','План категории'];
  const scenarios = ['Бюджетно-средний A','Комфортный B',model.scenario.name];
  const chartModels = o.comparison ? [...alternatives, model] : [];
  const scenarioHeaders = ['Сценарий','Общий план'];
  const rows = Array.from({length: Math.max(model.months.length,model.categories.length,chartModels.length)}, (_, i) => {
    const month = model.months[i];
    const cat = model.categories[i];
    const n = i + 4;
    const label = `Месяц ${i+1}`;
    const monthData = month ? [label,
      ...[['D','plan'],['E','actual'],['G','forecast'],['M','balance'],['J','setup'],['I','regular'],['N','cumulative']].map(([col,key]) => formula(ref(NAMES.summary,`${col}${n}`),month[key] ?? ''))] : Array(8).fill(null);
    const categoryData = cat ? [textFormula(ref(NAMES.summary,`A${catHead+i+1}`),cat.name), formula(ref(NAMES.summary,`B${catHead+i+1}`),cat.plan)] : [null,null];
    const caseData = o.comparison && chartModels[i] ? [textFormula(ref(NAMES.comparison,`A${n}`),scenarios[i]),formula(ref(NAMES.comparison,`B${n}`),chartModels[i].totals.plan)] : [null,null];
    return [...monthData,null,...categoryData,null,...(o.comparison ? caseData : [])];
  });
  const sheet = top(NAMES.charts, 'Диаграммы дашборда используют формулы и диапазоны этого листа.', [...monthHeaders,null,...categoryHeaders,null,...(o.comparison ? scenarioHeaders : [])],
    rows, { widths: [19,18,18,18,19,18,18,22,3,33,19,3,32,21] });
  const series = (label, col, values) => ({ label, labelRef: ref(NAMES.charts,`$${col}$3`), ref: ref(NAMES.charts,`$${col}$4:$${col}$${values.length + 3}`), values });
  const category = (col, values) => ({ ref: ref(NAMES.charts,`$${col}$4:$${col}$${values.length + 3}`), values });
  const m = (key) => model.months.map((month) => month[key]);
  const eachMonth = category('A',model.months.map((_,i) => `Месяц ${i+1}`));
  const chart = (type,title,categories,...series) => ({ type,title,categories,series });
  const charts = [
    chart('doughnut','Распределение расходов',category('J',model.categories.map((cat) => cat.name)),series('План категории','K',model.categories.map((cat) => cat.plan))),
    chart('bar','Расходы по месяцам',eachMonth,series('План','B',m('plan'))),
    chart('line','Остаток денежных средств',eachMonth,series('Баланс','E',m('balance'))),
    chart('bar', 'План и факт',eachMonth,series('План','B',m('plan')),series('Факт','C',m('actual'))),
    chart('bar','Разовые и регулярные расходы',eachMonth,series('Разовые','F',m('setup')),series('Регулярные','G',m('regular'))),
    chart('line','Расходы нарастающим итогом',eachMonth,series('Нарастающим итогом','H',m('cumulative'))),
  ];
  if (o.comparison) charts.splice(2,0,chart('bar','Сравнение сценариев',category('M',scenarios),series('Общий план','N',chartModels.map((entry) => entry.totals.plan))));
  return { sheet, charts };
}

function instructionsSheet(visible) {
  const rows = [
    ['Редактирование', 'Розовые ячейки — исходные данные для правок. Белые расчётные поля связаны с настройками и таблицами.'],
    ['Бюджет', 'В списке покупок проверьте дату, цену, количество и флаги «Включено» и «Уже имеется»: 1 означает «да», 0 — «нет».'],
    ['Новые записи', 'В Excel вставьте строку внизу нужной структурированной таблицы. Для новой покупки используйте уникальный ключ и ID позиции.'],
    ['Фактические покупки', 'При наличии листа «План и факт» выберите дату и сумму. Впишите ID позиции из плана, а для конкретной покупки укажите её ключ. Несвязанные покупки учитываются по своей категории.'],
    ['Срок планирования', 'В Excel можно сократить период. Для более длинного календаря выберите нужный период на сайте и повторите выгрузку.'],
    ['Личные сведения', 'Параметры выгрузки управляют включением факта, доходов, источников, аналитики и диаграмм.'],
    ['Диаграммы', 'Диаграммы редактируются в Excel через «Конструктор диаграмм». Их источники собраны на листе «Данные для графиков».'],
    ['Отдельный файл', 'Правки XLSX сохраняются в Excel. Чтобы изменить бюджет на сайте, обновите сценарий в веб-приложении.'],
    ...visible.filter((name) => name !== NAMES.instructions).map((name) => [textFormula(`HYPERLINK("#${ref(name,'A1')}","${name}")`,name), 'Перейти к листу']),
  ];
  return top(NAMES.instructions,'Финансовая модель My Little Home.', ['Раздел','Как пользоваться'],rows,{widths:[39,107]});
}

export async function makeWorkbook({ data, scenario, model, compare = [], options, onProgress }) {
  const o = config(options);
  const original = scenario ?? model?.scenario ?? createScenario('a','Бюджетно-средний','a',data.checkedAt);
  const protectedScenario = { ...original, actuals: o.actual ? original.actuals : [], incomes: o.income ? original.incomes : [],
    settings: { ...original.settings, ...(!o.income ? { capital: null, income: null } : {}) } };
  const effective = o.actual && o.income && model?.scenario === original ? model : calculate(data,protectedScenario);
  onProgress?.(8,'Готовим данные бюджета');
  const categories = new Map(effective.categories.map((category) => [category.id,category.name]));
  const { records, sheet: purchases } = planSheet(effective,o,categories);
  const { summary, catHead } = summarySheet(effective,o);
  const reference = referenceSheet(effective,records,data,o);
  purchases.validations.push({ range: 'D4:D5000', a: 'BudgetCategories' });
  const alternatives = o.comparison ? baselines(data,compare) : [];
  const plot = o.charts ? chartData(effective,o,catHead,alternatives) : null;
  const factLedger = o.actual ? factSheet(effective,categories,records) : null;
  if (factLedger) {
    itemReconciliation(factLedger,records);
    factLedger.validations.push({ range: 'E4:E5000', a: 'BudgetCategories' });
  }
  const planRecords = records.map((entry) => ({ ...entry,item:{ ...entry.item,categoryLabel:categories.get(entry.item.categoryId) } }));
  const selected = (item) => item.enabled && !item.owned;
  const names = [['BudgetCategories',ref(NAMES.reference,`$A$4:$A$${Math.max(4,effective.categories.length+3)}`)]];
  if (o.cushion) names.push(['QualifiedWeek',ref(NAMES.reference,`$Q$4:$Q$${Math.min(10,excelDate(effective.months.at(-1).end)-excelDate(effective.settings.startDate)+4)}`)]);
  const sections = {
    dashboard: dashboard(effective,o),
    settings: settingsSheet(effective,o), summary, plan: purchases,
    calendar: subsetSheet(NAMES.calendar,'Даты и значения связаны со списком покупок.',planRecords,selected),
    regular: subsetSheet(NAMES.regular,'Периодические платежи и закупки.',planRecords,(item) => selected(item) && ['fixed','variable'].includes(item.type) && !['deposit','refundable','commission'].includes(item.role)),
    setup: subsetSheet(NAMES.setup,'Обустройство и другие единовременные покупки.',planRecords,(item) => selected(item) && item.type === 'oneTime'),
    food: subsetSheet(NAMES.food,'Продукты питания с количеством закупок по датам.',planRecords,(item) => selected(item) && item.categoryId === 'groceries'),
    fact: factLedger,
    a: o.comparison ? baselineSheet(alternatives[0],'a',categories) : null,
    b: o.comparison ? baselineSheet(alternatives[1],'b',categories) : null,
    comparison: o.comparison ? comparisonSheet(effective,alternatives) : null,
    cushion: o.cushion ? cushionSheet(effective) : null,
    conditional: conditionalSheet(records,categories,o),
    source: o.sources ? sourceSheet(data,effective,records,o) : null,
    charts: plot?.sheet, reference,
  };
  const ordered = Object.keys(NAMES).filter((key) => !OPTIONAL[key] || o[OPTIONAL[key]]);
  sections.instructions = instructionsSheet(ordered.map((key) => NAMES[key]));
  onProgress?.(31,'Собираем листы и диаграммы');
  return makePackage(ordered.map((key) => sections[key]),plot?.charts,names,
    (value) => onProgress?.(31+Math.round(value*69),'Упаковываем XLSX'));
}
