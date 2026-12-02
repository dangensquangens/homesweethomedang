import {benchmark, compareMarkets, comparePublished, firstMonthRetail} from '../markets.js';
import {profileKeys, profiles, surveyDate} from '../consumption.js';
import {calculate, createScenario} from '../finance.js';
import {escapeHTML as h, number, rub, safeUrl} from '../ui.js';

function table(headers, rows, label) {
  return `<div class="table-wrap" role="region" tabindex="0" aria-label="${h(label)}"><table><thead><tr>${headers.map(s=>'<th scope="col">'+h(s)+'</th>').join('')}</tr></thead><tbody>${rows.map(row=>'<tr>'+row.map(s=>'<td>'+s+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
}
const cost = n => n == null ? '—' : rub(n);
const sourceLink = (url, title) => safeUrl(url) ? `<a href="${h(url)}" target="_blank" rel="noopener noreferrer">${h(title)}</a>` : h(title);

export function renderMarkets(ctx) {
  const {data,params} = ctx;
  const cards = params.has('card') ? ['Карта №1'] : [];
  const localOnly = params.get('area') !== 'all';
  const scope = params.get('scope') || 'common';
  const full = scope === 'retail';
  const index = Math.max(0,profileKeys.indexOf(ctx.scenario.profile || 'everyday'));
  const retail = data.basket.filter(spec => spec.kind !== 'event' && spec.annual[index] > 0).map(spec => {
    const o = data.offers.find(o => o.id === spec.offer);
    return {item:spec.id, label:o.name, amount:o.pack, unit:o.unit};
  });
  const key = profileKeys[index];
  const baseline = {...createScenario(key,profiles[key],'a',surveyDate),profile:key};
  const lines = scope === 'month' ? firstMonthRetail(calculate(data,baseline)) : full ? retail : benchmark;
  const result = compareMarkets(data.offers,lines,{cards,localOnly});
  const summary = [...result.rows,{...result.multi,store:'Несколько магазинов',channel:'минимум'}].map(r =>
    [h(r.store),h(r.channel),r.coverage+' / '+r.size,cost(r.regular),cost(r.available),cost(r.saving)]);
  const published = comparePublished(data.offers);
  const scenarios = profileKeys.map(key => {
    const saved = ctx.state.scenarios['profile-' + key];
    const s = saved?.profile === key ? saved : {...createScenario(key,profiles[key],'a',surveyDate),profile:key};
    const {groups} = calculate(data,s);
    return [`<button type="button" class="btn ghost" data-profile="${key}">${profiles[key]}</button>`,
      cost(groups.consumer.monthly),cost(groups.consumer.annual),cost(groups.mandatory.monthly),cost(groups.housing.monthly),cost(groups.savings.monthly)];
  });
  const quotes = data.offers.map(o => [sourceLink(o.url,o.name),h(o.store),h(o.brand || '—'),o.manufacturerUrl ? sourceLink(o.manufacturerUrl,o.manufacturer) : h(o.manufacturer || '—'),
    h(o.pack+' '+o.unit),cost(o.regular),cost(o.promo),cost(o.listed),cost((o.regular ?? o.listed ?? o.promo) != null ? (o.regular ?? o.listed ?? o.promo)/o.pack : null),
    h(o.card),String(o.minPacks),h(o.checked + (o.observedAt ? ' · наблюдение ' + o.observedAt : '')),h(o.availability),sourceLink(o.evidence,'Источник')]);
  return {html:`<section class="stack">
    <h1>Корзина и цены Москвы</h1>
    <article class="card stack"><h2>Пять сценариев</h2><p>Среднемесячное потребление и его стоимость за год в ценах исследования. Для сохранённых профилей учтены личные настройки. Нажмите название, чтобы открыть план.</p>
    ${table(['Сценарий','Потребление / мес.','Потребление / год','Обязательные / мес.','Жильё / мес.','Цель накоплений / мес.'],scenarios,'Расходы по профилям')}</article>
    <article class="card stack"><h2>Сравнение магазинов</h2>
    <label class="field">Набор<select data-scope><option value="common">Три сопоставимых продукта</option><option value="retail" ${full?'selected':''}>По упаковке каждого товара · ${h(profiles[profileKeys[index]])}</option><option value="month" ${scope==='month'?'selected':''}>Покупки первого месяца · ${h(profiles[key])}</option></select></label>
    <label class="check-option"><input type="checkbox" data-all ${localOnly?'':'checked'}> Включить витрины без подтверждённого города</label>
    <label class="check-option"><input type="checkbox" data-card ${cards.length?'checked':''}> У меня есть Карта №1 Ленты</label>
    <p>${scope==='month'?'Закупка по графику первого месяца исходного профиля при нулевом запасе. Весовые товары считаются с шагом 10 г.':full?'Контрольная закупка содержит по одной упаковке каждого товара исходного профиля.':'Для одного чека взяты 900 г спагетти Makfa, 930 мл молока Простоквашино 2,5% и 900 г ядрицы Мистраль.'} Снимок на 02.12.2026. Учтены целые упаковки и пороги акций. Стоимость доставки и дороги зависит от заказа. Прочерк означает, что для полного итога недостаточно цен.</p>
    ${table(['Сеть','Канал','Позиции с ценой','Без акций','С доступными акциями','Экономия'],summary,'Сопоставимая закупка')}
    <details><summary>Медианы обычных цен за единицу</summary>${table(['Продукт','Единица','Медиана','Число сетей'],result.medians.map(v=>[h(v.label),h(v.unit),cost(v.unitPrice),String(v.stores)]),'Медианы цен')}</details></article>
    <article class="card stack"><h2>Московские цены по данным мониторинга</h2><p>Те же три продукта. Цены Shopoclick за 30 ноября приведены с округлением источника. Условия акции и карты в этих наблюдениях неизвестны. Минимум по нескольким магазинам · ${cost(published.minimum)}.</p>
    ${table(['Сеть','Формат','Покрытие','Чек по опубликованным ценам'],published.rows.map(r=>[h(r.store),h(r.format),r.coverage+' / '+r.size,cost(r.displayed)]),'Московский мониторинг 30 ноября')}</article>
    <article class="card"><details><summary>Проверенные предложения (${quotes.length})</summary>${table(['Товар или услуга','Сеть / источник','Марка','Изготовитель','Количество','Базовая, ₽','Акционная, ₽','Только цена витрины, ₽','За ед. (база, витрина или акция)','Карта для скидки','Порог, уп.','Проверено','Наличие / регион','Подтверждение'],quotes,'История цен')}</details></article>
    <article class="card"><details><summary>Источники о потреблении (${data.behavior.length})</summary>${table(['Материал','Публикация','Наблюдение'],data.behavior.map(s=>[sourceLink(s.url,s.title),h(s.published || 'Дата не установлена'),h(s.note)]),'Дневники и исследования')}</details></article>
  </section>`,bind(root){
    const refresh = () => {
      const search = new URLSearchParams();
      if(root.querySelector('[data-card]').checked) search.set('card','1');
      if(root.querySelector('[data-all]').checked) search.set('area','all');
      const scope = root.querySelector('[data-scope]').value;
      if(scope !== 'common') search.set('scope',scope);
      ctx.navigate('markets?' + search);
    };
    root.querySelectorAll('[data-card],[data-all],[data-scope]').forEach(el=>el.addEventListener('change',refresh));
    root.querySelectorAll('[data-profile]').forEach(el=>el.addEventListener('click',()=>{ctx.store.useProfile(el.dataset.profile);ctx.navigate('home');}));
  }};
}
