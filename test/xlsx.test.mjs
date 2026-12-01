import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import test from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { makePackage } from '../src/xlsx/package.js';
import { ST, formula, input, origin } from '../src/xlsx/parts.js';

export function unzipTest(bytes) {
  const buffer = Buffer.from(bytes);
  const result = new Map();
  for (let offset = 0; buffer.readUInt32LE(offset) === 0x04034b50;) {
    const method = buffer.readUInt16LE(offset + 8);
    const length = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const name = buffer.toString('utf8', offset + 30, offset + 30 + nameLength);
    const dataStart = offset + 30 + nameLength + extraLength;
    const compressed = buffer.subarray(dataStart, dataStart + length);
    result.set(name, (method === 8 ? inflateRawSync(compressed) : compressed).toString());
    offset = dataStart + length;
  }
  assert.ok(result.size > 0);
  return result;
}

const headers = ['Расход', 'Цена', 'Количество', 'План'];
const spike = () => makePackage([{ name: 'Проба', widths: [23, 18, 18, 18], freeze: [0, 3], rows: [
  { style: ST.title, cells: ['Проверка'] },
  ['Формула должна ссылаться на редактируемые ячейки'],
  { style: ST.header, cells: headers },
  ['Свет', input(2000, ST.inputMoney), input(3, ST.inputNumber), formula('B4*C4', 6000)],
], tables: [{ name: 'Smoke', start: 3, end: 4, headers }] }], [{
  type: 'bar', title: 'План покупок', categories: { ref: `${origin('Проба')}$A$4:$A$4`, values: ['Свет'] },
  series: [{ label: 'План', labelRef: `${origin('Проба')}$D$3`, ref: `${origin('Проба')}$D$4:$D$4`, values: [6000] }],
}]);

test('minimal XLSX attaches a native chart and a table to a worksheet', async () => {
  const bytes = await spike();
  const parts = unzipTest(bytes);
  assert.match(parts.get('xl/worksheets/sheet1.xml'), /<f>B4\*C4<\/f><v>6000<\/v>/);
  assert.match(parts.get('xl/worksheets/_rels/sheet1.xml.rels'), /drawing1.xml/);
  assert.match(parts.get('xl/drawings/_rels/drawing1.xml.rels'), /chart1.xml/);
  assert.match(parts.get('xl/charts/chart1.xml'), /<c:barChart>/);
  assert.match(parts.get('xl/tables/table1.xml'), /displayName="Smoke"/);
});

if (process.env.XLSX_SMOKE_FILE) writeFileSync(process.env.XLSX_SMOKE_FILE, await spike());

import { readFileSync } from 'node:fs';
import { calculate, createScenario } from '../src/finance.js';
import { makeWorkbook } from '../src/xlsx/export.js';
import { NAMES } from '../src/xlsx/model.js';

const research = JSON.parse(readFileSync(new URL('../src/data/research.json', import.meta.url), 'utf8'));

function controlFixture() {
  const item = {
    id: 'control', name: 'Покупка 2000 × 3', categoryId: 'other', type: 'oneTime', status: 'required', priority: 1,
    prices: { a: 2000, b: 2000 }, quantities: { a: [3,0,0], b: [3,0,0] }, firstDay: { a: 0,b: 0 }, firstWeek: { a: 0,b: 0 },
  };
  const data = { ...research, items: research.items.concat(item) };
  const scenario = createScenario('sample','Учебный пример','a', research.checkedAt);
  scenario.settings = { ...scenario.settings, capital: 120000, income: 100000 };
  scenario.overrides.control = { schedule: [{ id: 'move', month: 1, date: '2027-01-03', quantity: 3 }] };
  scenario.actuals = [{ id: 'private-test-row', itemId: 'control', occurrenceId: 'control:move', categoryId: 'other',
    name: 'Факт контрольной покупки', amount: 5500, quantity: 3, date: '2027-01-03', note: 'PRIVATE_TEST_FACT' }];
  scenario.incomes = [{ id:'extra',name:'PRIVATE_TEST_INCOME',date:'2027-01-07',amount:5000 }];
  return { data, scenario, model: calculate(data,scenario) };
}

test('full workbook connects eighteen sheets, charts, formulas and source links', async () => {
  const { data, scenario } = controlFixture();
  const base = (key) => calculate(data,createScenario(key,key,key,data.checkedAt));
  const parts = unzipTest(await makeWorkbook({ data, scenario, compare: [base('a'),base('b')],options:{mode:'full',income:true} }));
  const workbook = parts.get('xl/workbook.xml');
  for (const name of Object.values(NAMES)) assert.ok(workbook.includes(name),name);
  assert.equal([...parts.keys()].filter((path) => /^xl\/charts\/chart\d+\.xml$/.test(path)).length,7);
  assert.match(parts.get('xl/worksheets/sheet4.xml'), /<f>IF\(AND\(AND\(L\d+=1,[^<]*ROUND\(J\d+\*K\d+,2\)/);
  assert.match(parts.get('xl/worksheets/sheet9.xml'), /<f>IF\(R\d+&gt;0,MAX\(0,-S\d+\),0\)<\/f><v>500<\/v>/);
  assert.match(parts.get('xl/worksheets/sheet3.xml'), /SUMIFS\(BuyPlan\[План\]/);
  assert.match(parts.get('xl/worksheets/sheet2.xml'), /PRIVATE_TEST_INCOME/);
  assert.match(parts.get('xl/worksheets/sheet9.xml'), /PRIVATE_TEST_FACT/);
  assert.match(parts.get('xl/worksheets/_rels/sheet15.xml.rels'), /TargetMode="External"/);
  assert.match(parts.get('xl/charts/chart1.xml'), /<c:doughnutChart>/);
  assert.match(parts.get('xl/charts/chart7.xml'), /<c:lineChart>/);
});

test('privacy options omit personal ledgers, sources, comparison, and chart XML', async () => {
  const fixture = controlFixture();
  const parts = unzipTest(await makeWorkbook({ ...fixture, options: {mode:'full',actual:false,income:false,sources:false,comparison:false,charts:false,cushion:false} }));
  const xml = [...parts.values()].join('');
  for (const excluded of ['PRIVATE_TEST_FACT','PRIVATE_TEST_INCOME','FactLog', 'ExtraIncome', 'ScenarioComparison','PriceSources','DailyCash']) {
    assert.ok(!xml.includes(excluded),excluded);
  }
  assert.ok(![...parts.keys()].some((path) => path.startsWith('xl/charts/')));
});

if (process.env.XLSX_EXAMPLE_FILE) {
  const scenario = createScenario('sample','Пример персонального бюджета','a',research.checkedAt);
  writeFileSync(process.env.XLSX_EXAMPLE_FILE, await makeWorkbook({ data: research, scenario,options:{mode:'full'} }));
}
if (process.env.XLSX_CONTROL_FILE) {
  writeFileSync(process.env.XLSX_CONTROL_FILE, await makeWorkbook({ ...controlFixture(),options:{mode:'full',income:true} }));
}
