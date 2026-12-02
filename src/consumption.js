// Moscow consumption profiles. Annual quantities are editable planning assumptions.
export const profiles = {
  minimum: 'Минимальный', economy: 'Экономный', everyday: 'Повседневный',
  comfort: 'Комфортный', premium: 'Премиальный',
};
export const profileKeys = Object.keys(profiles);
export const surveyDate = '2026-12-02';

const newCategories = [
  ['prepared', 'Готовая еда', 'utensils'], ['wardrobe', 'Гардероб', 'shirt'],
  ['careServices', 'Услуги ухода', 'heart'], ['sport', 'Спорт и оздоровление', 'heart'],
  ['unplanned', 'Спонтанные покупки', 'bag'], ['mobility', 'Такси и личные поездки', 'bag'],
];

export function attachConsumption(legacy, basket, offers, behavior) {
  const categories = newCategories.map(([id, name, icon]) => ({ id, name, icon, color: '#8786a0' }));
  const observations = behavior.map(s => ({
    id: s.id, store: s.title, url: s.url, checkedAt: surveyDate,
    note: [s.published || 'Дата публикации не установлена', s.note].join(' · '),
  }));
  const prices = offers.map(o => ({
    id: o.id, store: o.store, url: o.evidence, checkedAt: o.checked,
    note: [o.name, o.availability, o.note].filter(Boolean).join(' · '),
  }));
  return { ...legacy, basket, offers, behavior, categories: [...legacy.categories, ...categories],
    sources: [...legacy.sources, ...observations, ...prices] };
}

export function consumerItems(data, scenario) {
  const index = profileKeys.indexOf(scenario.profile);
  if (index < 0 || !data.basket) return data.items;
  const quotes = new Map(data.offers.map(o => [o.id, o]));
  const items = data.basket.map(spec => {
    const baseOffer = quotes.get(spec.offer);
    const patch = scenario.overrides?.['basket-' + spec.id] || {};
    const selected = quotes.get(patch.offerId);
    const offer = selected && selected.item === spec.id && selected.pack === baseOffer.pack &&
      selected.unit === baseOffer.unit && (selected.regular ?? selected.listed) != null ? selected : baseOffer;
    const annual = patch.annual ?? spec.annual[index];
    const loss = spec.kind === 'event' ? 0 : patch.loss ?? 0;
    const demand = annual / (1 - loss / 100);
    const fullPrice = Object.hasOwn(patch, 'price') ? patch.price : offer.regular ?? offer.listed ?? null;
    return {
      id: 'basket-' + spec.id, name: offer.name, categoryId: spec.category, subcategory: spec.group,
      type: ['communications', 'transport'].includes(spec.category) ? 'fixed' : 'variable',
      status: spec.status, priority: spec.status === 'required' ? 1 : 2, unit: offer.pack + ' ' + offer.unit,
      lifetime: spec.lifetime, sourceIds: [offer.id, ...spec.source], store: offer.store, url: offer.url,
      checkedAt: offer.checked, note: offer.note || '', prices: {a:fullPrice,b:fullPrice},
      basketSpec: offer.whole ? { ...spec, kind: 'pack' } : spec, offer, annual, demand, fullPrice, loss, share: patch.share ?? 100,
      stock: spec.kind === 'event' ? 0 : patch.stock ?? 0,
    };
  });
  // Moving-in inventory is available in the planner. Only contract payments start enabled.
  const setup = data.items.filter(i => ['rent','commission','deposit'].includes(i.role) ||
    i.type === 'oneTime' || i.type === 'conditional').map(i =>
      i.role === 'rent' || i.role === 'commission' || i.role === 'deposit' ? i : { ...i, optIn: true });
  return [...items, ...setup];
}

// Accumulate household demand across periods. Subtract opening stock once.
// A 900 g pack is paid in full when opened. Weighed goods use 10 g increments.
export function purchaseSchedule(row, periods) {
  const {basketSpec: spec, demand, stock} = row;
  const season = spec.months;
  const scale = spec.kind === 'weight' ? 100 : 1;
  let used = 0;
  let bought = 0;
  const slots = [];
  for (const period of periods) {
    const calendarMonth = Number(period.start.slice(5, 7));
    if (season && !season.includes(calendarMonth)) continue;
    const portions = demand >= 24 && ['groceries','prepared','eating','transport','unplanned'].includes(row.categoryId) ? 4 : 1;
    const perPortion = demand / ((season?.length ?? 12) * portions);
    for (let n = 0; n < portions; n++) {
      used += perPortion;
      const net = Math.max(0, used - stock) * scale;
      const required = spec.kind === 'event' ? Math.floor(net + 1e-8) : Math.ceil(net - 1e-8);
      if (required <= bought) continue;
      const date = new Date(period.start + 'T00:00:00Z');
      date.setUTCDate(date.getUTCDate() + n * 7);
      slots.push({ id: 'm' + period.index + '-w' + n, month: period.index,
        date: date.toISOString().slice(0, 10), quantity: (required - bought) / scale });
      bought = required;
    }
  }
  return slots;
}

export function budgetGroup(row) {
  if (row.role === 'rent' || row.role === 'commission') return 'housing';
  if (row.role === 'deposit' || row.role === 'refundable') return 'deposit';
  if (['communications','transport'].includes(row.categoryId)) return 'mandatory';
  if (row.optIn || row.type === 'oneTime') return 'setup';
  return 'consumer';
}
