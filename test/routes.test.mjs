import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import test from 'node:test';
import {calculate} from '../src/finance.js';
import {createStore} from '../src/state.js';
import {renderHome} from '../src/pages/home.js';
import {renderPlanner} from '../src/pages/planner.js';
import {renderAnalytics} from '../src/pages/analytics.js';
import {renderSettings} from '../src/pages/settings.js';
import {renderExport} from '../src/pages/export.js';
import {escapeHTML,safeUrl} from '../src/ui.js';

const data=JSON.parse(readFileSync(new URL('../src/data/research.json',import.meta.url),'utf8'));
const values=new Map();
const storage={getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value)};
const store=createStore(data,{storage});

function html(route, render) {
  const state=store.get();
  const scenario=state.scenarios[state.activeId];
  const model=calculate(data,scenario);
  globalThis.location=new URL(`https://test.invalid/homesweethomedang/#/${route}`);
  const result=render({data,state,scenario,model,store,params:new URLSearchParams(),navigate(){},render(){},openDialog(){},closeDialog(){},notify(){},confirm:async()=>false},route);
  return typeof result==='string'?result:result.html;
}

test('all user-facing routes render from the complete research',()=>{
  const routes=[['home',renderHome,'Мой новый дом'],['budget',renderPlanner,'Конструктор'],['shopping',renderPlanner,'Покупки'],
    ['catalog',renderPlanner,'Каталог'],['calendar',renderPlanner,'Календарь'],['regular',renderPlanner,'Регулярные'],
    ['actual',renderPlanner,'факт'],['analytics',renderAnalytics,'Аналитика'],['compare',renderAnalytics,'Сравнение'],
    ['cushion',renderAnalytics,'подушка'],['settings',renderSettings,'Настройки'],['export',renderExport,'Экспорт Excel']];
  for(const [route,render,label] of routes) {
    const markup=html(route,render);
    assert.match(markup,new RegExp(`<h1[^>]*>[^<]*${label}`,'i'),route);
    assert.ok(!markup.includes('>undefined<')&&!markup.includes('NaN ₽'),route);
  }
});

test('rendered dashboard reflects independent persisted scenario settings',()=>{
  assert.match(html('home',renderHome),/data-value="326388.5"/);
  store.setActive('b');
  assert.match(html('home',renderHome),/data-value="504933"/);
  store.patchSettings({rent:64000});
  assert.match(html('home',renderHome),/data-value="507933"/);
  store.setActive('a');
  assert.match(html('home',renderHome),/data-value="326388.5"/);
});

test('store links and injected markup are handled as data',()=>{
  assert.equal(escapeHTML('<svg onload="alert(1)">&'), '&lt;svg onload=&quot;alert(1)&quot;&gt;&amp;');
  assert.equal(safeUrl('javascr'+'ipt:alert(1)'), '');
  assert.equal(safeUrl('https://account:secret@example.com'), '');
  assert.equal(safeUrl('https://example.com/product'),'https://example.com/product');
});
