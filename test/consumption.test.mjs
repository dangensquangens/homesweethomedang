import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { attachConsumption, profileKeys } from '../src/consumption.js';
import { calculate, createScenario } from '../src/finance.js';
import { benchmark, compareMarkets, comparePublished } from '../src/markets.js';
import { createStore, exportSnapshot, validateSnapshot } from '../src/state.js';
import { makeWorkbook } from '../src/xlsx/export.js';

const read = name => JSON.parse(readFileSync(new URL('../src/data/' + name + '.json', import.meta.url)));
const data = attachConsumption(...['research','consumption','offers','behavior'].map(read));
const scenario = (key = 'everyday', months = 12) => {
  const s = createScenario('profile-' + key,key,'a','2026-12-02');
  s.settings.months = months;
  return {...s,profile:key};
};
const item = (m,key) => m.rows.find(r => r.id === 'basket-' + key);
const store = 'Тест';
const line = [{item:'pasta',unit:'кг',amount:0.9}];
const quote = (pack,regular,extra={}) => ({store,item:'pasta',unit:'кг',pack,regular,promo:null,minPacks:1,card:'—',area:'moscow',...extra});

test('each line resolves a product, category and observation, with five independent quantities', () => {
  const ids = list => new Set(list.map(o=>o.id));
  const sources = ids(data.behavior), categories = ids(data.categories);
  assert.equal(ids(data.basket).size,data.basket.length);
  assert.equal(ids(data.offers).size,data.offers.length);
  const offers = new Map(data.offers.map(o=>[o.id,o]));
  for (const s of data.basket) {
    assert.ok(categories.has(s.category),s.category);
    assert.ok(s.source.length > 0 && s.source.every(r=>sources.has(r)),s.id);
    assert.equal(s.annual.length,5,s.id);
    assert.ok(s.annual.every(n=>Number.isFinite(n) && n>=0),s.id);
    assert.equal(offers.get(s.offer)?.item,s.id);
    assert.ok(s.lifetime && s.group && s.status,s.id);
  }
  for(const o of data.offers) {
    assert.ok(o.pack>0 && o.minPacks>=1 && o.checked && o.availability,o.id);
    assert.ok(/^https?:\/\//.test(o.url) && /^https?:\/\//.test(o.evidence),o.id);
  }
});
test('cash purchases, yearly consumption, the household share and opening stock use separate bases', () => {
  const s = scenario();
  const base = item(calculate(data,s),'shampoo');
  assert.equal(base.annual,4);
  assert.equal(base.annualEquivalent,Number((4*base.fullPrice).toFixed(2)));
  assert.deepEqual(base.occurrences.map(o=>o.month),[0,3,6,9]);
  s.overrides[base.id]={price:240,stock:1,loss:20,share:50};
  const r = item(calculate(data,s),'shampoo');
  assert.equal(r.demand,5);
  assert.equal(r.plannedQuantity,4);
  assert.equal(r.planned,480);
  assert.equal(r.annualEquivalent,600);
  assert.equal(r.monthlyEquivalent,50);
});
test('seasonal clothing needs a full cash purchase and lasts into later years', () => {
  const s = scenario('minimum',60);
  const r = item(calculate(data,s),'coat');
  assert.equal(r.plannedQuantity,1);
  assert.ok(r.occurrences.every(o=>r.basketSpec.months.includes(Number(o.date.slice(5,7)))));
  assert.equal(r.annualEquivalent,Number((r.fullPrice/5).toFixed(2)));
  s.overrides[r.id]={stock:1};
  assert.equal(item(calculate(data,s),'coat').planned,0);
});
test('budget separates housing, deposits, consumption and income-based savings, exposing missing prices', () => {
  const s = scenario();
  s.settings.deposit=25000;
  s.settings.commission=10000;
  s.settings.income=100000;
  const m=calculate(data,s);
  assert.equal(m.groups.housing.monthly,63000);
  assert.equal(m.groups.housing.cash,766000);
  assert.equal(m.groups.deposit.cash,25000);
  assert.equal(m.groups.savings.monthly,20000);
  assert.equal(m.groups.setup.cash,0);
  assert.equal(m.groups.consumer.missing,0);
  assert.equal(m.totals.plan,Math.round((m.groups.consumer.cash+m.groups.housing.cash+m.groups.mandatory.cash)*100)/100);
  s.overrides['basket-shampoo']={price:null};
  assert.equal(calculate(data,s).groups.consumer.monthly,null);
});
test('all profiles have increasing annual consumption and different quantities, with no legacy duplicate', () => {
  let previous=0;
  for (const key of profileKeys) {
    const m=calculate(data,scenario(key));
    assert.ok(m.groups.consumer.annual>previous);
    previous=m.groups.consumer.annual;
    assert.equal(m.groups.savings.annual,null);
    assert.equal(m.rows.filter(r=>r.role==='rent' && r.enabled).length,1);
    assert.equal(m.rows.filter(r=>r.enabled && !r.basketSpec && !r.role).length,0);
  }
});
test('comparable checkout uses integer packs, card ownership, channel, promo thresholds and validity dates', () => {
  const offers=[quote(.4,55),quote(.45,75,{promo:52,card:'Карта №1',minPacks:2}),quote(.45,1,{validUntil:'2026-12-01'}),quote(.9,10,{area:'catalog'})];
  const noCard=compareMarkets(offers,line,{localOnly:true}).multi;
  assert.equal(noCard.regular,150);
  assert.equal(noCard.available,150);
  const withCard=compareMarkets(offers,line,{localOnly:true,cards:['Карта №1']});
  assert.equal(withCard.multi.available,104);
  assert.equal(withCard.multi.saving,46);
  const small=compareMarkets([quote(.4,55),quote(.45,75,{promo:52,minPacks:2})],[{...line[0],amount:.4}]);
  assert.equal(small.multi.available,55);
  const partial=compareMarkets([quote(.45,75),quote(.93,115,{item:'milk',unit:'л',channel:'доставка'})],benchmark.slice(0,2));
  assert.equal(partial.multi.regular,265);
  assert.ok(partial.rows.filter(r=>r.store===store).every(r=>r.regular===null && r.coverage===1));
});
test('unit median weights each shop once and partial baskets do not produce a zero or an apparent saving', () => {
  const offers=[quote(.45,45),quote(.45,180,{channel:'доставка'}),quote(.45,90,{store:'Другой'})];
  const m=compareMarkets(offers);
  assert.equal(m.medians[0].unitPrice,150);
  assert.equal(m.medians[0].stores,2);
  assert.equal(m.multi.available,null);
  assert.equal(m.multi.saving,null);
});
test('new profiles, substitutions and annual edits survive a backup, archived scenarios stay readable', () => {
  const records = new Map();
  const storage = {getItem:k=>records.get(k)??null,setItem:(k,v)=>records.set(k,v)};
  const state=createStore(data,{storage});
  assert.equal(state.get().activeId,'profile-everyday');
  state.patchItem('basket-milk',{offerId:'q-Магнит-milk',annual:12,share:50});
  const saved=validateSnapshot(JSON.parse(exportSnapshot(state.get())),data);
  const r=item(calculate(data,saved.scenarios[saved.activeId]),'milk');
  assert.equal(r.offer.store,'Магнит');
  assert.equal(r.fullPrice,99.99);
  assert.equal(r.annual,12);
  for (const k of profileKeys) delete saved.scenarios['profile-'+k];
  saved.activeId='a';
  const restored=validateSnapshot(saved,data);
  assert.equal(calculate(data,restored.scenarios.a).totals.plan,326388.5);
});
test('full workbook for a consumption profile can be generated with price evidence', async () => {
  const s=scenario('everyday',3);
  const bytes=await makeWorkbook({data,scenario:s,model:calculate(data,s),options:{mode:'full',sources:true,charts:true}});
  const file=Buffer.from(bytes);
  assert.equal(file.readUInt32LE(0),0x04034b50);
  assert.ok(file.includes(Buffer.from('xl/charts/chart1.xml')));
});


test('a dated published quote cannot lower the verified regular checkout', () => {
  const panel=quote(.45,null,{listed:64,format:'Тест',observedAt:'2026-11-30',channel:'Shopoclick · Тест'});
  assert.equal(compareMarkets([panel],line).multi.regular,null);
  assert.equal(comparePublished([panel],line).minimum,128);
  assert.equal(comparePublished([panel],line,'2026-12-01').minimum,null);
});
test('weighed demand can be combined with whole packs while a short catalogue remains incomplete', () => {
  const lines=[{item:'carrot',amount:1.04,unit:'кг',weighed:true}];
  const offers=[{...quote(1,100),item:'carrot'},{...quote(1,80),whole:true,item:'carrot'}];
  assert.equal(compareMarkets(offers,lines).multi.regular,84);
  assert.equal(compareMarkets([offers[1]],lines).multi.regular,160);
});
