import { readFile, writeFile } from 'node:fs/promises';
import { attachConsumption, profileKeys, profiles, surveyDate } from '../src/consumption.js';
import { calculate, createScenario } from '../src/finance.js';
import { benchmark, compareMarkets, comparePublished, firstMonthRetail, stores } from '../src/markets.js';

const read = async name => JSON.parse(await readFile(new URL('../src/data/' + name + '.json', import.meta.url)));
const data = attachConsumption(...await Promise.all(['research','consumption','offers','behavior'].map(read)));
const names = new Map(data.categories.map(c => [c.id, c.name]));
const rub = n => n == null ? '—' : new Intl.NumberFormat('ru-RU', {minimumFractionDigits:2, maximumFractionDigits:2}).format(n);
const number = n => new Intl.NumberFormat('ru-RU', {maximumFractionDigits:3}).format(n);
const lines = [];
function table(headers, rows) {
  function line(cells) { return '| ' + cells.map(c => String(c).replaceAll('|','&#124;').replaceAll('\n',' ')).join(' | ') + ' |'; }
  lines.push('', line(headers), line(headers.map(() => '---')), ...rows.map(line), '');
}
const link = (url, title) => url ? '[' + title.replaceAll('[','(').replaceAll(']',')') + '](<' + url + '>)' : title;
function model(key, months, legacy = false) {
  const scenario = createScenario(key, profiles[key] || key, legacy ? key : 'a', surveyDate);
  scenario.settings.months = months;
  if (!legacy) scenario.profile = key;
  return calculate(data, scenario);
}
const models = profileKeys.map(k => model(k,12));
const labels = Object.values(profiles);
lines.push('# Расчётные таблицы исследования Москвы', '', 'Состояние источников на 02.12.2026. Денежные значения в рублях. Прочерк означает отсутствие данных. [Методология, выводы и ограничения](consumption-research.md).', '', '## Стоимость пяти сценариев', '', 'Эквиваленты рассчитаны из годовой потребности. Кассовый план охватывает 12 месяцев со 2 декабря 2026 года при нулевом запасе. Залог, комиссия и обустройство по умолчанию не заданы. Цель накоплений появляется после ввода дохода.');
table(['Сценарий','Потребление / мес.','Потребление / год','Покупки потребительские за первые 12 мес.','Обязательные / мес.','Жильё / мес.','Все регулярные / мес.','Все регулярные / год','Все платежи за первые 12 мес.'], models.map((m,i)=>{
  const {consumer:c,mandatory:o,housing:h} = m.groups;
  return [labels[i],rub(c.monthly),rub(c.annual),rub(c.cash),rub(o.monthly),rub(h.monthly),rub((c.annual+o.annual+h.annual)/12),rub(c.annual+o.annual+h.annual),rub(m.totals.cashOutflow)];
}));
lines.push('## Категории потребления', '', 'Среднемесячный эквивалент по каждой категории. Из-за округления отдельных строк их сумма может отличаться на копейку.');
const categories = [...new Set(data.basket.map(s=>s.category))];
table(['Категория',...labels],categories.map(k => [names.get(k), ...models.map(m => rub(m.rows.filter(r=>r.basketSpec && r.categoryId === k).reduce((s,r)=>s+r.annualEquivalent,0)/12))]));
lines.push('## Сопоставление с прежней моделью', '', 'Одинаковая дата старта, аренда и горизонт. Обычный месяц рассчитан отдельно от трёхмесячного плана переезда. Колонка обустройства показывает траты за первые три месяца.');
table(['Модель','Потребление / мес.','Обязательные / мес.','Жильё / мес.','Обустройство за 3 мес.','План за 3 мес.'], [
  ...['a','b'].map(k=>['Исходный '+k.toUpperCase(),model(k,3,true)]),
  ...profileKeys.map(k=>[profiles[k],model(k,3)])].map(([label,m])=>[label,rub(m.groups.consumer.monthly),rub(m.groups.mandatory.monthly),rub(m.groups.housing.monthly),rub(m.totals.setup),rub(m.totals.plan)]));
lines.push('## Магазины и акции', '', 'Контрольный чек содержит 900 г спагетти Makfa, 930 мл пастеризованного молока Простоквашино 2,5% и 900 г ядрицы Мистраль. Цена включает целое число пачек, условия карты и необходимое для акции количество. Ниже карта Ленты выключена. При неизвестных условиях скидка исключена. Условия доставки, наличие конкретной точки и стоимость времени в чеке отсутствуют.');
for (const localOnly of [true,false]) {
  const result = compareMarkets(data.offers,benchmark,{localOnly});
  lines.push('### '+(localOnly?'Московская точка или московская витрина':'Все найденные витрины, включая предложения без установленного города'));
  table(['Сеть','Канал','Покрытие','Без акций','Доступная цена','Экономия'], [...result.rows,{store:'Несколько магазинов',channel:'нижняя граница',...result.multi}].map(r=>[r.store,r.channel,r.coverage+'/'+r.size,rub(r.regular),rub(r.available),rub(r.saving)]));
  table(['Товар','Единица','Медианная обычная цена за единицу','Число сетей'],result.medians.map(r=>[r.label,r.unit,rub(r.unitPrice),r.stores]));
}
const panel = comparePublished(data.offers);
lines.push('### Опубликованные цены московских магазинов 30 ноября', '', 'Shopoclick показывает целые рубли за упаковку. Отобраны только классические спагетти Makfa 450 г, ядрица Мистраль 900 г и пастеризованное молоко 2,5% объёмом 930 мл. Форма макарон, вид гречки, жирность и обработка молока проверены у каждой строки. Разные форматы одной сети показаны отдельно. Условия скидок и карт у этих наблюдений неизвестны. Нижняя граница при покупке в нескольких магазинах — ' + rub(panel.minimum) + ' ₽.');
table(['Сеть','Формат магазина','Покрытие','Чек по опубликованным ценам'],panel.rows.map(r=>[r.store,r.format,r.coverage+'/'+r.size,rub(r.displayed)]));
table(['Товар','Единица','Медиана опубликованных цен за единицу','Число сетей'],panel.medians.map(r=>[r.label,r.unit,rub(r.unitPrice),r.stores]));
lines.push('### Полнота розничной части повседневного сценария', '', 'По одной упаковке или весовой единице каждой включённой товарной строки. Услуги исключены. Покрытие показывает строки с проверяемой обычной ценой или доступной акцией. «Только витрина» в этот строгий расчёт не входит. Один и тот же товар в нескольких каналах одной сети считается один раз.');
const retail = data.basket.filter(s=>s.kind!=='event' && s.annual[2]>0).map(s=>{
  const o = data.offers.find(o=>o.id===s.offer);
  return {item:s.id,amount:o.pack,unit:o.unit};
});
function coverage(store, localOnly) {
  const subset = data.offers.filter(o=>o.store===store);
  return compareMarkets(subset,retail,{localOnly}).multi;
}
table(['Сеть','В московских источниках','Во всех витринах','Полный чек в Москве','Полный чек по всем витринам'],stores.map(s=>{
  const m=coverage(s,true), all=coverage(s,false);
  return [s,m.coverage+'/'+m.size,all.coverage+'/'+all.size,rub(m.available),rub(all.available)];
}));
lines.push('### Фактические количества в плане первого месяца', '', 'Сводка использует график включённых товаров с нулевым стартовым запасом и без занятий и услуг. Московские обычные либо акционные цены из разных магазинов. За пределами подтверждённого покрытия сумму вычислить нельзя.');
table(['Исходная корзина','Товаров с ценой / нужно','Без акций','С доступными акциями'],models.map((m,i)=>{
  const result=compareMarkets(data.offers,firstMonthRetail(m),{localOnly:true}).multi;
  return [labels[i],result.coverage+'/'+result.size,rub(result.regular),rub(result.available)];
}));
lines.push('## Состав и частота покупок', '', 'В каждой сценарной ячейке указаны **число упаковок / услуг / весовых единиц за год** и **среднемесячный эквивалент в рублях**, разделённые знаком «·». Например, 4 · 76,66 означает четыре покупки за год. Интервал одной единицы в месяцах равен 12, делённым на количество за год. Для одежды это плановый цикл замены, для шампуня — время расходования флакона. Срок годности конкретной партии определяется маркировкой. Нулевую строку можно включить, задав личную частоту.');
const necessity = {required:'базовая',recommended:'по потребности',comfort:'по выбору',conditional:'при условии'};
table(['Позиция и цена-источник','Категория / подкатегория','Покупка','Цена покупки','Значимость','Срок / сезон (месяцы)','Интервал, мес. (повседн.)',...labels,'Основание поведения'],data.basket.map(s=>{
  const o=data.offers.find(v=>v.id===s.offer);
  return [link(o.evidence,o.name),names.get(s.category)+' / '+s.group,number(o.pack)+' '+o.unit,rub(o.regular??o.listed),necessity[s.status],s.lifetime+(s.months?' · '+s.months.join(', '):''),s.annual[2]?number(12/s.annual[2]):'—',...models.map((m,i)=>number(s.annual[i])+' · '+rub(m.rows.find(r=>r.id==='basket-'+s.id).monthlyEquivalent)),s.source.join(', ')];
}));
lines.push('## Наблюдения о поведении', '', 'Обозначения B соответствуют ссылкам в составе корзины. Дата относится к публикации, даже если автор описывает более ранний период.');
table(['Код','Публикация','Материал','Что учитывает модель'],data.behavior.map(s=>[s.id,s.published||'Не установлена',link(s.url,s.title),s.note]));
lines.push('## Реестр цен', '', '«Показана» означает единственную опубликованную цену с неразделёнными условиями. База для тарифа — цена одной услуги, для личного бюджета — сумма участника. Увиденная в карточке цена и исторический платёж имеют разную силу. В колонке удельной цены используется базовая, при её отсутствии — показанная или акционная с явной пометкой. «—» в графе изготовителя означает, что сведения не установлены. Марка и изготовитель приведены отдельно.');
table(['Сеть / канал','Товар','Марка / изготовитель','Упаковка','База','Акция','Показана','₽ за ед.','Карта / порог','Проверка / даты действия','Регион и наличие','Вид / подтверждение'],data.offers.map(o=>{
  const price=o.regular??o.listed??o.promo;
  const kind={reported:'личный платёж',tariff:'прайс / тариф',listed:'цена карточки'}[o.kind] || 'розница';
  return [[o.store,o.channel].filter(Boolean).join(' · '),link(o.url,o.name),(o.brand||'—')+' / '+link(o.manufacturerUrl,o.manufacturer||'—'),number(o.pack)+' '+o.unit,rub(o.regular),rub(o.promo),rub(o.listed),price==null?'—':rub(price/o.pack)+' / '+o.unit+(o.regular==null?(o.listed!=null?' (витрина)':' (акция)'):''),o.card+' / '+o.minPacks,o.checked+(o.observedAt?' · наблюдение '+o.observedAt:'')+([o.validFrom,o.validUntil].filter(Boolean).length?' · '+[o.validFrom,o.validUntil].filter(Boolean).join(' — '):''),o.availability+(o.note?' · '+o.note:''),link(o.evidence,kind)];
}));
await writeFile(new URL('../docs/consumption-tables.md',import.meta.url),lines.join('\n').trimEnd()+'\n');
console.log(models.map((m,i)=>[labels[i],m.groups.consumer.monthly,m.groups.consumer.annual,m.groups.consumer.cash,m.groups.mandatory.monthly,m.groups.housing.monthly].join('\t')).join('\n'));
