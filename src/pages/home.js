import {dateLabel, emptyState, escapeHTML as esc, icon, number, rub} from '../ui.js';
import {bindAnalyticsCharts, chartDonut, chartExpenseTypes, chartMonths, chartPlanFact} from './analytics.js';

import {profiles} from '../consumption.js';

const scenarioLabels={a:'Бюджетно-средний',b:'Комфортный',mine:'Мой бюджет'};

function metric({label,value,detail,mark,hue,field}) {
  return `<article class="card metric"${field ? ` data-metric="${esc(field)}"` : ''}>
    <span class="item-icon ${hue ?? ''}">${icon(mark,17)}</span>
    <strong class="money"${Number.isFinite(value) ? ` data-value="${value}"` : ''}>${rub(value)}</strong>
    <span class="metric-label">${esc(label)}</span>${detail ? `<small class="muted">${esc(detail)}</small>` : ''}</article>`;
}

function upcoming(model) {
  const rows=new Map(model.rows.map(row => [row.id,row]));
  const categories=new Map(model.categories.map(category => [category.id,category]));
  const pending=model.occurrences.filter(item=>item.remaining>0&&!['rent','deposit','commission','refundable'].includes(item.role))
    .sort((a,b)=>a.date.localeCompare(b.date)||(rows.get(a.itemId)?.priority ?? 4)-(rows.get(b.itemId)?.priority ?? 4));
  return pending.slice(0,5).map(item=>{
    const row=rows.get(item.itemId);
    const cat=categories.get(item.categoryId);
    return `<div class="list-row">
      <span class="item-icon lilac">${icon(cat?.icon ?? 'bag',17)}</span>
      <div><span class="row-title">${esc(row?.name ?? item.name)}</span><small class="row-meta">${esc(dateLabel(item.date))} · P${row?.priority ?? 4}</small></div>
      <strong class="row-price money">${rub(item.remaining)}</strong>
    </div>`;
  }).join('');
}

export function renderHome(ctx) {
  const {model,scenario,state,store}=ctx;
  const t=model.totals;
  const completed=Math.max(0,Math.round((t.progress ?? 0)*100));
  const scenarioIds=[...['a','b','mine'].filter(id=>state.scenarios[id]),...Object.keys(state.scenarios).filter(id=>!['a','b','mine'].includes(id))];
  const customActive=!['a','b','mine'].includes(scenario.id);
  const whole=[
    {label:'Весь бюджет', value:t.plan,mark:'wallet',field:'plan'},
    {label:'Первый месяц',value:t.firstMonth,mark:'calendar',hue:'peach',field:'firstMonth'},
    {label:'Финансовый резерв',value:t.reserve,mark:'shield',hue:'sage',field:'reserve'},
    {label:'Фактически потрачено',value:t.actual,mark:'actual',hue:'lilac',field:'actual'},
  ];
  const details=[
    {label:'Без аренды',value:t.withoutRent,mark:'home'},
    {label:'Разовое обустройство',value:t.setup,mark:'box',hue:'peach'},
    {label:'Обычный месяц',value:t.monthlyRegular,mark:'repeat',hue:'sage'},
    {label:'Осталось купить',value:t.remaining,mark:'bag',hue:'lilac'},
    {label:'Прогноз остатка денег',value:t.balance,mark:'wallet',hue:'sage',detail:t.balance==null?'Укажите доход и стартовый капитал':''},
  ];
  if (scenario.profile) {
    details.unshift(
      {label:'Потребление за обычный месяц',value:model.groups.consumer.monthly,mark:'bag',detail:model.groups.consumer.missing ? 'Уточните цены позиций: ' + model.groups.consumer.missing : ''},
      {label:'Обязательные платежи за месяц',value:model.groups.mandatory.monthly,mark:'wallet'},
      {label:'Жильё за месяц',value:model.groups.housing.monthly,mark:'home'},
      {label:'Цель накоплений за месяц',value:model.groups.savings.monthly,mark:'shield',detail:'По доходу и ставке из настроек'}
    );
  }
  const next=upcoming(model);
  const html=`<section class="hero" aria-labelledby="hero-title">
    <img class="hero-image" src="./assets/hero.webp" alt="" decoding="async" fetchpriority="high">
    <div class="hero-copy">
      <span class="hero-context">${icon('home',16)} Москва · ${number(model.settings.months)} мес.</span>
      <h1 id="hero-title">Мой новый дом</h1>
      <p>Большие перемены начинаются с маленьких шагов.</p>
      <div class="hero-actions"><a href="#/budget" class="btn primary hero-button">${icon('sliders',17)} Настроить бюджет</a></div>
    </div>
  </section>
  ${ctx.data.basket ? `<section class="card stack home-block"><h2>Потребительская корзина</h2><label class="field">Профиль потребления<select data-home-profile><option value="">Выберите профиль</option>${Object.entries(profiles).map(([id,name])=>`<option value="${id}" ${scenario.profile===id?'selected':''}>${name}</option>`).join('')}</select></label><a href="#/markets">Сравнить пять корзин и цены магазинов</a></section>`:''}
  <div class="home-scenario"><h2>Сценарии переезда</h2><div class="tabs" aria-label="Сценарий бюджета">
    ${scenarioIds.slice(0,3).map(id=>`<button type="button" data-home-scenario="${esc(id)}" aria-pressed="${scenario.id===id}">${esc(scenarioLabels[id] ?? state.scenarios[id].name)}</button>`).join('')}
    ${customActive ? `<button type="button" aria-pressed="true" data-home-scenario="${esc(scenario.id)}">${esc(scenario.name)}</button>`:''}
  </div></div>
  <div class="metric-grid">${whole.map(metric).join('')}</div>
  <section class="grid cols-2 home-main" aria-label="Структура и график расходов">${chartDonut(model)}${chartMonths(model)}</section>
  <section class="grid home-lower" aria-label="Ближайшие покупки и прогресс">
    <article class="card upcoming"><div class="card-title"><h2>Ближайшие покупки</h2><a href="#/calendar">Все даты</a></div>
      ${next || emptyState('Покупок в очереди нет','Включите нужные позиции или добавьте свою покупку.','<a class="btn secondary" href="#/budget">Открыть бюджет</a>')}
    </article>
    <div class="stack"><article class="card progress-panel">
      <div class="split"><h2>Обустройство</h2><strong>${number(completed)}%</strong></div>
      <progress value="${completed}" max="100" aria-label="Прогресс покупок"></progress>
      <p class="muted">${number(t.completed ?? 0)} из ${number(t.selected ?? 0)} позиций куплено</p><a href="#/shopping">Список покупок</a>
    </article><article class="card stack"><h2>Первые шаги</h2><a href="#/shopping?priority=0">Что нужно в день заселения</a><a href="#/settings">Указать доход и накопления</a><a href="#/cushion">Проверить запас денег</a></article></div>
  </section>
  <section class="home-block"><h2>Детали бюджета</h2><div class="metric-grid">${details.map(metric).join('')}</div></section>
  <section class="grid cols-2 home-main" aria-label="План и фактические расходы">${chartPlanFact(model)}${chartExpenseTypes(model)}</section>`;
  return {html,bind(root){
    root.querySelectorAll('[data-home-scenario]').forEach(button=>button.addEventListener('click',()=>store.setActive(button.dataset.homeScenario)));
    root.querySelector('[data-home-profile]')?.addEventListener('change',e=>{if(e.target.value) store.useProfile(e.target.value);});
    bindAnalyticsCharts(root);
  }};
}
