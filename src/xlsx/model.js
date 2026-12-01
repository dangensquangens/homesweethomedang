import { ST, column, date, excelDate, formula, hyperlink, input, money, origin, percentage } from './parts.js';

export const NAMES = Object.freeze({
  dashboard: '01 Дашборд', settings: '02 Настройки', summary: '03 Сводный бюджет', plan: '04 Список покупок',
  calendar: '05 Календарь покупок', regular: '06 Регулярные расходы', setup: '07 Разовые расходы', food: '08 Продуктовая корзина',
  fact: '09 План и факт', a: '10 Бюджетно-средний', b: '11 Комфортный', comparison: '12 Сравнение',
  cushion: '13 Финансовая подушка', conditional: '14 Условные расходы', source: '15 Источники цен',
  charts: '16 Данные для графиков', reference: '17 Справочники', instructions: '18 Инструкция',
});

export const TYPES = { fixed: 'Постоянные', variable: 'Переменные', oneTime: 'Единовременные', conditional: 'Условные' };
export const ROLES = { rent: 'Аренда', deposit: 'Залог', refundable: 'Возвратный', commission: 'Комиссия', transit: 'Проездной' };
export const STATUS = { required: 'Обязательная', recommended: 'Рекомендуемая', comfort: 'Для комфорта', conditional: 'Требует уточнения', owned: 'Уже имеется' };
export const SETTINGS = Object.freeze({ start: 4, months: 5, rent: 6, utilities: 7, capital: 8, income: 9, payday: 10, reserve: 11, savings: 12, deposit: 13, commission: 14, limit: 15 });
export const set = (key) => `${origin(NAMES.settings)}$B$${SETTINGS[key]}`;
export const ref = (sheet, cell) => `${origin(sheet)}${cell}`;

const DEFAULTS = Object.freeze({ disabled: false, owned: false, actual: true, income: false, cushion: true, sources: true, charts: true });

export function config(input = {}) {
  const mode = ['personal', 'comparison', 'full'].includes(input.mode) ? input.mode : 'personal';
  return {
    ...DEFAULTS,
    disabled: mode === 'full',
    owned: mode === 'full',
    comparison: mode !== 'personal',
    ...input,
    mode,
  };
}

export function top(name, caption, headers, rows, { table, widths, freeze = [0, 3], validations, conditions, merge } = {}) {
  const contents = [
    { cells: [name.slice(3)], style: ST.title, height: 34 },
    { cells: [caption], style: ST.caption, height: 28 },
    { cells: headers, style: ST.header, height: 29 },
    ...(rows.length ? rows : [Array(headers.length).fill(null)]),
  ];
  return {
    name, rows: contents, widths: widths ?? headers.map((_, i) => i ? 18 : 32), freeze, validations, conditions,
    merge: merge ?? (headers.length > 1 ? [`A1:${column(Math.min(headers.length - 1, 7))}1`, `A2:${column(Math.min(headers.length - 1, 7))}2`] : []),
    tables: table ? [{ name: table, start: 3, end: contents.length, headers }] : [],
  };
}

function calculatedColumns(sheet, table, columnIndexes) {
  const { headers, start } = table;
  const sheetRow = start + 1;
  const addresses = new Map(headers.map((header, i) => [column(i), header]));
  const cellPattern = new RegExp(`(?<![A-Z$])([A-Z]+)${sheetRow}(?!\\d)`, 'g');
  table.calculated = Object.fromEntries(columnIndexes.flatMap((index) => {
    const expression = sheet.rows[sheetRow - 1]?.[index]?.formula;
    if (!expression) return [];
    const structured = expression.split(/("(?:[^"]|"")*")/).map((part, i) => i % 2 ? part :
      part.replace(cellPattern, (match, address) => addresses.has(address) ? `[@[${addresses.get(address)}]]` : match)).join('');
    return [[index, structured]];
  }));
}

export function rangeDateMonth(address) {
  const base = set('start');
  const horizon = set('months');
  const monthByCalendar = `12*(YEAR(${address})-YEAR(${base}))+MONTH(${address})-MONTH(${base})`;
  return `IF(OR(${address}="",${address}<${base},${address}>=EDATE(${base},${horizon})),0,1+${monthByCalendar}-IF(${address}<EDATE(${base},${monthByCalendar}),1,0))`;
}

function monthOf(months, day) {
  return months.findIndex((month) => day && day >= month.start && day <= month.end) + 1;
}

function alternativePeriod(item, base, index, months) {
  return {
    id: `${item.id}:catalog:${index}`, itemId: item.id, name: item.name, categoryId: item.categoryId, type: item.type, role: item.role,
    month: index, date: months[index]?.start ?? months[0]?.start, quantity: item.quantities?.[base]?.[index] ?? 0,
    price: item.price ?? item.prices?.[base], planned: 0, actualQuantity: 0, actual: 0, remaining: 0,
  };
}

function planRecords(model, options) {
  const records = [];
  const months = model.months;
  const base = model.scenario.base;
  const allOccurrences = new Map();
  for (const occurrence of model.occurrences ?? []) {
    const bucket = allOccurrences.get(occurrence.itemId) ?? [];
    bucket.push(occurrence);
    allOccurrences.set(occurrence.itemId, bucket);
  }
  for (const item of model.rows) {
    const editableHousing = ['deposit', 'commission'].includes(item.role);
    if (item.owned && !options.owned) continue;
    if (!item.enabled && !options.disabled && !editableHousing) continue;
    let occurrences = item.occurrences?.length ? item.occurrences : allOccurrences.get(item.id);
    if (!occurrences?.length) {
      const candidates = item.quantities?.[base] ?? [];
      occurrences = candidates.flatMap((quantity, index) => quantity && index < months.length ? [alternativePeriod(item, base, index, months)] : []);
      if (!occurrences.length) occurrences = [alternativePeriod(item, base, 0, months)];
    }
    for (const occurrence of occurrences) {
      if (occurrence.inPeriod !== false || options.disabled) records.push({ item, occurrence });
    }
  }
  const selectedIds = new Set(records.map(({ occurrence }) => occurrence.id));
  for (const occurrence of model.occurrences ?? []) {
    if (selectedIds.has(occurrence.id)) continue;
    if (model.rows.some((row) => row.id === occurrence.itemId)) continue;
    records.push({ item: { ...occurrence, id: occurrence.itemId, enabled: true }, occurrence });
  }
  return records.sort((a, b) => (a.occurrence.month ?? 0) - (b.occurrence.month ?? 0)
    || (a.occurrence.date ?? '').localeCompare(b.occurrence.date ?? '')
    || a.item.id.localeCompare(b.item.id));
}

const headings = ['Ключ покупки', 'ID позиции', 'Наименование', 'Категория', 'Подкатегория', 'Вид', 'Назначение', 'Дата', 'Месяц', 'Количество', 'Цена', 'Включено', 'Уже имеется', 'План', 'Куплено', 'К покупке', 'Приоритет', 'Единица', 'Статус', 'Срок использования', 'Комментарий', 'Доступно для зачёта', 'Назначено к ключу', 'Зачтённый план', 'Отслеживается', 'Покупка завершена'];

export function planSheet(model, options, categoryNames) {
  const records = planRecords(model, options);
  const exactTotals = new Map();
  for (const fact of model.actuals ?? []) {
    if (fact.inPeriod && fact.occurrenceId) exactTotals.set(fact.occurrenceId, (exactTotals.get(fact.occurrenceId) ?? 0) + fact.quantity);
  }
  const headers = options.sources ? [...headings, 'Магазин', 'Карточка товара', 'Проверено', 'Источники'] : headings;
  const seen = new Set();
  const rows = records.map(({ item, occurrence }, i) => {
    const row = i + 4;
    const itemId = item.id;
    const firstItem = !seen.has(itemId);
    seen.add(itemId);
    const role = occurrence.role ?? item.role;
    const enabled = item.enabled ? 1 : 0;
    const owned = item.owned ? 1 : 0;
    const suppliedDate = occurrence.date ?? model.months[occurrence.month]?.start;
    const scheduleMonth = monthOf(model.months, suppliedDate);
    const inPlan = `AND(L${row}=1,M${row}<>1,I${row}>0,J${row}>0)`;
    const exactQuantity = `SUMIFS(FactLog[Количество],FactLog[Зачёт к ключу],A${row},FactLog[Месяц],">0")`;
    const generalQuantity = `SUMIFS(FactLog[Количество],FactLog[ID позиции],B${row},FactLog[Месяц],">0")-SUMIF(BuyPlan[ID позиции],B${row},BuyPlan[Назначено к ключу])`;
    const earlierCapacity = `SUMIF($B$3:INDEX(B:B,ROW()-1),B${row},$V$3:INDEX(V:V,ROW()-1))`;
    const planned = occurrence.planned ?? 0;
    const actualQuantity = options.actual && scheduleMonth ? Math.min(occurrence.quantity ?? 0, occurrence.actualQuantity ?? 0) : 0;
    const cachedExact = scheduleMonth ? Math.min(occurrence.quantity ?? 0, exactTotals.get(occurrence.id) ?? 0) : 0;
    const remaining = options.actual ? occurrence.remaining ?? planned : planned;
    const quantity = occurrence.quantity ?? 0;
    const price = occurrence.price === undefined ? item.price ?? null : occurrence.price;
    const editableHousing = ['deposit', 'commission'].includes(role);
    const explicitDate = item.schedule?.some((entry) => entry.id === occurrence.scheduleId && entry.date);
    const startSerial = excelDate(model.months[occurrence.month]?.start);
    const dayOffset = excelDate(suppliedDate) - startSerial;
    const scheduledDate = occurrence.inPeriod !== false && !explicitDate && startSerial && suppliedDate
      ? formula(`MIN(EDATE(${set('start')},${occurrence.month})+${dayOffset},EDATE(${set('start')},${occurrence.month + 1})-1)`, excelDate(suppliedDate), ST.inputDate)
      : date(suppliedDate, true);
    const cellPrice = role === 'rent' ? formula(`${set('rent')}+${set('utilities')}`, price, ST.money)
      : editableHousing ? formula(`IF(ISNUMBER(${set(role)}),${set(role)},"")`, price ?? '', ST.money) : money(price, true);
    const enabledCell = editableHousing && model.scenario.overrides?.[itemId]?.enabled === undefined
      ? formula(`IF(${set(role)}>0,1,0)`, enabled, ST.count) : input(enabled, ST.inputNumber);
    const trackQty = (field) => ['Единовременные','Условные'].map((type) =>
      `SUMIFS(BuyPlan[${field}],BuyPlan[ID позиции],B${row},BuyPlan[Вид],"${type}",BuyPlan[Назначение],"",BuyPlan[Включено],1,BuyPlan[Уже имеется],0,BuyPlan[Месяц],">0")`).join('+');
    const trackedQty = trackQty('Количество');
    const tracked = firstItem && enabled && !owned && !role && ['oneTime','conditional'].includes(item.type) && item.plannedQuantity > 0;
    const earlierItemCount = `COUNTIF($B$3:INDEX(B:B,ROW()-1),B${row})`;
    return [
      occurrence.id, itemId, input(occurrence.name ?? item.name), input(categoryNames.get(item.categoryId) ?? item.categoryId), input(item.subcategory ?? ''),
      input(TYPES[item.type] ?? TYPES.variable), ROLES[role] ?? '', scheduledDate, formula(rangeDateMonth(`H${row}`), scheduleMonth, ST.count),
      input(quantity, ST.inputNumber), cellPrice, enabledCell, input(owned, ST.inputNumber),
      formula(`IF(AND(${inPlan},ISNUMBER(K${row})),ROUND(J${row}*K${row},2),0)`, planned),
      options.actual ? formula(`IF(I${row}>0,MIN(J${row},${exactQuantity}+MAX(0,${generalQuantity}-${earlierCapacity})),0)`, actualQuantity, ST.count) : 0,
      formula(`IF(${inPlan},IF(ISNUMBER(K${row}),ROUND(MAX(0,J${row}-O${row})*K${row},2),0),0)`, remaining),
      input(`P${item.priority ?? 4}`), item.unit, input(STATUS[item.status] ?? ''), item.lifetime ?? '', input(item.note ?? ''),
      options.actual ? formula(`IF(AND(I${row}>0,J${row}>0),MAX(0,J${row}-${exactQuantity}),0)`, scheduleMonth ? Math.max(0, quantity - cachedExact) : 0, ST.count) : 0,
      options.actual ? formula(`IF(I${row}>0,MIN(J${row},${exactQuantity}),0)`, cachedExact, ST.count) : 0,
      options.actual ? formula(`IF(ISNUMBER(K${row}),ROUND(J${row}*K${row},2)-ROUND(MAX(0,J${row}-O${row})*K${row},2),0)`,
        Math.round(((occurrence.basePlan ?? 0) - Math.round((occurrence.quantity - actualQuantity) * (price ?? 0) * 100) / 100) * 100) / 100) : 0,
      formula(`IF(AND(B${row}<>"",${earlierItemCount}=0,${trackedQty}>0),1,0)`,Number(tracked),ST.count),
      options.actual ? formula(`IF(AND(Y${row}=1,(${trackQty('Куплено')})>=(${trackedQty})),1,0)`,Number(tracked && item.complete),ST.count) : 0,
      ...(options.sources ? [input(item.store ?? ''), hyperlink(item.url ? 'Открыть товар' : '', item.url), date(item.checkedAt), item.sourceIds?.join(', ') ?? ''] : []),
    ];
  });
  const end = rows.length + 3;
  const maxRange = Math.max(end, 5000);
  const measurements = [18, 19, 34, 30, 25, 20, 19, 15, 11, 14, 17, 12, 14, 18, 13, 18, 12, 20, 19, 21, 65, 16, 16, 19, 16, 18];
  if (options.sources) measurements.push(28, 22, 16, 24);
  const result = {
    records,
    sheet: top(NAMES.plan, 'Редактируйте розовые ячейки. 1 означает «да», 0 означает «нет». Закреплённые поля видны при прокрутке.', headers, rows, {
      table: 'BuyPlan', widths: measurements, freeze: [3, 3], validations: [
        { range: `F4:F${maxRange}`, a: '"Постоянные,Переменные,Единовременные,Условные"' },
        { range: `L4:M${maxRange}`, a: '"0,1"' },
        { range: `J4:J${maxRange}`, type: 'decimal', a: 0, b: 1000000000 },
        { range: `K4:K${maxRange}`, type: 'decimal', a: 0, b: 1000000000 },
        { range: `Q4:Q${maxRange}`, a: '"P0,P1,P2,P3,P4"' },
        { range: `S4:S${maxRange}`, a: '"Обязательная,Рекомендуемая,Для комфорта,Требует уточнения,Уже имеется"' },
      ],
    }),
  };
  calculatedColumns(result.sheet, result.sheet.tables[0], [8, 13, 14, 15, 21, 22, 23, 24, 25]);
  return result;
}

export function settingsSheet(model, options) {
  const s = model.settings;
  const [income, capital] = options.income ? [s.income, s.capital] : [null, null];
  const rows = [
    ['Первый день', date(s.startDate, true), 'Месяцы начнутся с этой даты. Даты в списке покупок можно изменить отдельно.'],
    ['Период (месяцев)', input(s.months, ST.inputNumber), 'В расчёт попадают даты в указанном периоде. Для нового графика выгрузите бюджет на нужный срок.'],
    ['Аренда, ₽/мес.', money(s.rent, true), 'Если аренда уже включает ЖКУ, внесите всю сумму сюда.'],
    ['ЖКУ, ₽/мес.', money(s.utilities, true), 'Заполняйте при отдельном платеже за коммунальные услуги.'],
    ['Начальный капитал', money(capital, true), options.income ? 'Пустое поле означает, что сумма не известна.' : 'Личные денежные данные выключены при выгрузке.'],
    ['Чистый доход, ₽/мес.', money(income, true), '0 означает отсутствие регулярного дохода, пустая ячейка означает неизвестный доход.'],
    ['День получения дохода', input(options.income ? s.incomeDay : null, ST.inputNumber), 'В феврале или коротком месяце используется последний день.'],
    ['Доля финансового резерва', percentage((s.reserveRate ?? 15) / 100, true), 'Считается с покупок и услуг за вычетом аренды, залогов и комиссии.'],
    ['Доля накоплений', percentage((s.savingRate ?? 20) / 100, true), 'Часть чистого ежемесячного дохода.'],
    ['Возвратный залог', money(s.deposit, true), 'Уменьшает остаток денег при въезде.'],
    ['Комиссия посредника', money(s.commission, true), 'Входит в расходы в первом месяце.'],
    ['Месячный лимит', money(s.budgetLimit, true), 'План сверх лимита подсвечивается на сводном листе.'],
  ];
  const settings = top(NAMES.settings, `Сценарий «${model.scenario.name}». Параметры применяются ко всем связанным листам.`, ['Параметр', 'Значение', 'Пояснение'], rows, {
    widths: [36, 20, 75, 12], validations: [
      { range: 'B5', type: 'whole', a: 1, b: model.months.length }, { range: 'B10', type: 'whole', a: 1, b: 31 },
      { range: 'B11:B12', type: 'decimal', a: 0, b: 1 },
      { range: 'B6:B9 B13:B15', type: 'decimal', a: 0, b: 1000000000 },
    ],
  });
  if (options.income) {
    const headers = ['Поступление', 'Сумма', 'Дата', 'Месяц'];
    const first = settings.rows.length + 3;
    settings.rows.push(null, { style: ST.header, cells: headers });
    const extras = model.scenario.incomes ?? [];
    const extraRows = extras.map((income, i) => [input(income.name), money(income.amount, true), date(income.date, true), formula(rangeDateMonth(`C${first + i}`), monthOf(model.months, income.date), ST.count)]);
    settings.rows.push(...(extraRows.length ? extraRows : [[null, null, null, formula(rangeDateMonth(`C${first}`),0,ST.count)]]));
    settings.tables.push({ name: 'ExtraIncome', start: first - 1, end: settings.rows.length, headers });
    calculatedColumns(settings, settings.tables.at(-1), [3]);
  }
  return settings;
}

export function factSheet(model, categoryNames, records) {
  const byId = new Map(model.rows.map((row) => [row.id, row]));
  const recordsById = new Set(records.map(({ occurrence }) => occurrence.id));
  const entries = model.actuals?.length ? model.actuals : [{}];
  const sheet = top(NAMES.fact, 'Сюда можно добавить платёж. ID позиции связывает оплату с планом, ключ связывает её с конкретной покупкой.',
    ['Дата', 'Платёж', 'ID позиции', 'Ключ покупки', 'Категория', 'Количество', 'Сумма', 'Магазин', 'Комментарий', 'Месяц', 'Зачёт к ключу', 'Назначение'],
    entries.map((item, i) => {
      const n = i + 4;
      const role = byId.get(item.itemId)?.role;
      return [date(item.date, true), input(item.name), input(item.itemId ?? ''), input(item.occurrenceId ?? ''), input(categoryNames.get(item.categoryId) ?? item.categoryId),
        input(item.quantity, ST.inputNumber), money(item.amount, true), input(item.store), input(item.note),
        formula(rangeDateMonth(`A${n}`), monthOf(model.months, item.date), ST.count),
        formula(`IF(AND(D${n}<>"",COUNTIF(BuyPlan[Ключ покупки],D${n})>0),D${n},"")`, recordsById.has(item.occurrenceId) ? item.occurrenceId : '', ST.text),
        formula(`IFERROR(INDEX(BuyPlan[Назначение],MATCH(C${n},BuyPlan[ID позиции],0))&"","")`, ROLES[role] ?? '', ST.text)];
    }), { table: 'FactLog', widths: [17, 32, 21, 20, 30, 16, 19, 25, 47, 13, 22, 19], freeze: [2, 3],
      validations: [{ range: 'F4:G5000', type: 'decimal', a: 0, b: 1000000000 }] });
  calculatedColumns(sheet, sheet.tables[0], [9, 10, 11]);
  return sheet;
}

export function subsetSheet(name, note, records, keep) {
  const data = records.flatMap(({ item, occurrence }, i) => {
    if (!keep(item, occurrence)) return [];
    const n = i + 4;
    return [[formula(ref(NAMES.plan, `C${n}`), item.name, ST.text), formula(ref(NAMES.plan, `D${n}`), item.categoryLabel ?? item.categoryId, ST.text),
      formula(ref(NAMES.plan, `H${n}`), excelDate(occurrence.date), ST.date), formula(ref(NAMES.plan, `I${n}`), occurrence.month + 1, ST.count),
      formula(ref(NAMES.plan, `J${n}`), occurrence.quantity, ST.count), formula(`IF(ISNUMBER(${ref(NAMES.plan, `K${n}`)}),${ref(NAMES.plan, `K${n}`)},"")`, occurrence.price ?? ''),
      formula(ref(NAMES.plan, `N${n}`), occurrence.planned), formula(ref(NAMES.plan, `P${n}`), occurrence.remaining)]];
  });
  const dynamicIds = { [NAMES.calendar]: 'Calendar', [NAMES.regular]: 'Regular', [NAMES.setup]: 'OneTime', [NAMES.food]: 'Groceries' };
  return top(name, note, ['Наименование', 'Категория', 'Дата', 'Месяц', 'Количество', 'Цена', 'План', 'К покупке'], data,
    { table: dynamicIds[name], widths: [35, 29, 17, 12, 15, 17, 19, 19] });
}
