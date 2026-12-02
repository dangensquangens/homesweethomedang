export const stores = ['О’КЕЙ','Магнит','Пятёрочка','Перекрёсток','Лента','METRO','Ашан','Красное & Белое','Дикси','ВкусВилл','Глобус','Чижик'];
export const benchmark = [
  {item:'pasta', label:'Спагетти Makfa из твёрдой пшеницы', amount:0.9, unit:'кг'},
  {item:'milk', label:'Простоквашино, пастеризованное 2,5%', amount:0.93, unit:'л'},
  {item:'buckwheat', label:'Ядрица Мистраль, классическая', amount:0.9, unit:'кг'},
];
const round = n => Math.round((n + Number.EPSILON) * 100) / 100;
const money = n => Math.round(n * 100);

function eligible(o, options) {
  if (options.localOnly && o.area === 'catalog') return false;
  return (!o.validFrom || o.validFrom <= options.date) && (!o.validUntil || options.date <= o.validUntil);
}

function promoPrice(o, count, cards) {
  if (o.promo == null || count < o.minPacks) return null;
  if (o.card === 'не заявлена' || o.card === '—' || cards.includes(o.card)) return o.promo;
  return null;
}

// Each offer is one pack size and channel. Keep the minimum integer-cent
// cost for each fulfilled quantity, including combinations of different packs.
function checkout(offers, line, withPromos, cards) {
  const target = Math.round(line.amount * 1000);
  let states = new Map([[0, 0]]);
  const weighed = line.weighed ? offers.filter(o => !o.whole && o.pack === 1) : [];
  for (const o of offers.filter(o => !weighed.includes(o))) {
    const pack = Math.round(o.pack * 1000);
    const steps = Math.max(Math.ceil(target / pack), withPromos ? o.minPacks : 1);
    const next = new Map(states);
    for (let count = 1; count <= steps; count++) {
      const prices = [o.regular, withPromos ? promoPrice(o, count, cards) : null].filter(v => v != null);
      if (!prices.length) continue;
      const cost = count * money(Math.min(...prices));
      for (const [amount, subtotal] of states) {
        const filled = Math.min(target, amount + count * pack);
        next.set(filled, Math.min(next.get(filled) ?? Infinity, subtotal + cost));
      }
    }
    states = next;
  }
  // A weighed price is per kg. Fill any remainder in 10 g increments.
  for (const o of weighed) {
    const prices = [o.regular, withPromos && o.minPacks === 1 ? promoPrice(o,1,cards) : null].filter(v => v != null);
    if (!prices.length) continue;
    const perKg = money(Math.min(...prices));
    for (const [amount, subtotal] of states) {
      const grams = Math.ceil((target - amount) / 10) * 10;
      const total = subtotal + Math.round(grams * perKg / 1000);
      states.set(target, Math.min(states.get(target) ?? Infinity, total));
    }
  }
  return states.has(target) ? states.get(target) / 100 : null;
}

function summarize(offers, lines, cards) {
  const values = lines.map(line => {
    const matches = offers.filter(o => o.item === line.item && o.unit === line.unit);
    return { regular:checkout(matches,line,false,cards), available:checkout(matches,line,true,cards) };
  });
  const complete = field => values.every(v => v[field] != null)
    ? round(values.reduce((s, v) => s + v[field], 0)) : null;
  const regular = complete('regular'), available = complete('available');
  return {regular, available, saving: regular != null && available != null ? round(regular - available) : null,
    coverage: values.filter(v => v.available != null).length, size:lines.length};
}

function median(ns) {
  if (!ns.length) return null;
  ns.sort((a,b) => a-b);
  const middle = Math.floor(ns.length / 2);
  return ns.length % 2 ? ns[middle] : (ns[middle-1] + ns[middle]) / 2;
}

export function firstMonthRetail(model) {
  return model.rows.filter(row => row.basketSpec && row.basketSpec.kind !== 'event' && row.enabled && !row.owned)
    .map(row => {
      const quantity = row.occurrences.filter(o => o.month === 0 && o.enabled).reduce((sum,o) => sum + o.quantity,0);
      return { item:row.basketSpec.id, label:row.name, unit:row.offer.unit, amount:round(quantity * row.offer.pack * 1000)/1000,
        weighed:row.basketSpec.kind === 'weight' };
    }).filter(line => line.amount > 0);
}

export function compareMarkets(allOffers, lines = benchmark, options = {}) {
  const settings = {date:'2026-12-02',localOnly:false,cards:[],...options};
  const offers = allOffers.filter(o => (o.regular != null || o.promo != null) && eligible(o, settings) && lines.some(l => l.item === o.item && l.unit === o.unit));
  const names = [...new Set([...stores,...offers.map(o => o.store)])];
  const rows = names.flatMap(store => {
    const group = offers.filter(o => o.store === store);
    const channels = [...new Set(group.map(o => o.channel || 'витрина сети'))];
    if (!channels.length) channels.push('витрина сети');
    return channels.map(channel => ({store, channel, ...summarize(group.filter(o => (o.channel || 'витрина сети') === channel),lines,settings.cards)}));
  });
  // One observation per chain for each median. Select the cheapest regular
  // per-unit quote within that chain so channels do not overweight it.
  const medians = lines.map(line => {
    const byStore = new Map();
    for (const o of offers.filter(o => o.item === line.item && o.unit === line.unit && o.regular != null)) {
      byStore.set(o.store, Math.min(byStore.get(o.store) ?? Infinity, o.regular / o.pack));
    }
    const value = median([...byStore.values()]);
    return {...line, unitPrice:value == null ? null : round(value), stores:byStore.size};
  });
  return {rows, multi:summarize(offers,lines,settings.cards), medians};
}


// A dated monitoring panel reports a single displayed amount. Preserve that
// distinction when using the same pack optimizer for a historical comparison.
export function comparePublished(offers, lines = benchmark, observedAt = '2026-11-30') {
  const panel = offers.filter(o => o.observedAt === observedAt && o.area !== 'catalog' && o.listed != null);
  const comparison = compareMarkets(panel.map(o => ({...o, regular:o.listed, promo:null})),lines,{date:observedAt, localOnly:true});
  return { rows: comparison.rows.map(r => ({store:r.store, format:r.channel.replace('Shopoclick · ',''), coverage:r.coverage, size:r.size, displayed:r.regular})),
    minimum:comparison.multi.regular, medians:comparison.medians };
}
