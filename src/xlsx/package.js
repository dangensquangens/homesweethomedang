import { DECLARATION, REL_NS, SHEET_NS, relationships, sheetXml, styleXml, tableXml, xml } from './parts.js';
import { chartDrawing, chartXml } from './charts.js';
import { zipParts } from './zip.js';

const CONTENT = 'application/vnd.openxmlformats-officedocument';
const CP = 'http://schemas.openxmlformats.org/package/2006/metadata/core-properties';

function metaParts() {
  return new Map([
    ['_rels/.rels', relationships([
      { id: 'rId1', type: 'officeDocument', target: 'xl/workbook.xml' },
      { id: 'rId2', type: 'http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties', target: 'docProps/core.xml' },
    ])],
    ['docProps/core.xml', `${DECLARATION}<cp:coreProperties xmlns:cp="${CP}" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Мой бюджет · My Little Home</dc:title><dc:language>ru-RU</dc:language></cp:coreProperties>`],
  ]);
}

export async function makePackage(sheets, charts = [], names = [], progress) {
  const parts = metaParts();
  const overrides = [{ path: 'docProps/core.xml', type: 'application/vnd.openxmlformats-package.core-properties+xml' }];
  const add = (path, body, type) => {
    parts.set(path, body);
    if (type) overrides.push({ path, type: `${CONTENT}.${type}` });
  };
  const sheetNodes = [];
  const workbookRelationships = [];
  let tableId = 0;
  for (const [index, sheet] of sheets.entries()) {
    const id = index + 1;
    const tables = (sheet.tables ?? []).map((table) => ({ ...table, id: ++tableId }));
    for (const table of tables) add(`xl/tables/table${table.id}.xml`, tableXml(table), 'spreadsheetml.table+xml');
    const { body, rels } = sheetXml({ ...sheet, drawing: index === 0 && charts.length ? 1 : 0 }, tables, index === 0);
    add(`xl/worksheets/sheet${id}.xml`, body, 'spreadsheetml.worksheet+xml');
    if (rels.length) add(`xl/worksheets/_rels/sheet${id}.xml.rels`, relationships(rels));
    workbookRelationships.push({ id: `rId${id}`, type: 'worksheet', target: `worksheets/sheet${id}.xml` });
    sheetNodes.push(`<sheet name="${xml(sheet.name)}" sheetId="${id}" r:id="rId${id}"/>`);
  }
  const define = names.length ? `<definedNames>${names.map(([name, expression]) => `<definedName name="${name}">${xml(expression)}</definedName>`).join('')}</definedNames>` : '';
  add('xl/workbook.xml', `${DECLARATION}<workbook xmlns="${SHEET_NS}" xmlns:r="${REL_NS}"><workbookPr date1904="0"/><bookViews><workbookView activeTab="0"/></bookViews><sheets>${sheetNodes.join('')}</sheets>${define}<calcPr calcId="191029" calcMode="auto" fullCalcOnLoad="1" forceFullCalc="1"/></workbook>`, 'spreadsheetml.sheet.main+xml');
  workbookRelationships.push({ id: `rId${sheets.length + 1}`, type: 'styles', target: 'styles.xml' });
  add('xl/_rels/workbook.xml.rels', relationships(workbookRelationships));
  add('xl/styles.xml', styleXml(), 'spreadsheetml.styles+xml');
  if (charts.length) {
    const drawing = chartDrawing(charts);
    add('xl/drawings/drawing1.xml', drawing.body, 'drawing+xml');
    add('xl/drawings/_rels/drawing1.xml.rels', drawing.relations);
    charts.forEach((chart, i) => add(`xl/charts/chart${i + 1}.xml`, chartXml(chart), 'drawingml.chart+xml'));
  }
  add('[Content_Types].xml', `${DECLARATION}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${overrides.map(({ path, type }) => `<Override PartName="/${path}" ContentType="${type}"/>`).join('')}</Types>`);
  return zipParts(parts, progress);
}
