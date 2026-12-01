export const DECLARATION = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
export const SHEET_NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
export const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const PACKAGE_NS = 'http://schemas.openxmlformats.org/package/2006/relationships';
export const DRAWING_NS = 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing';
export const GRAPHICS_NS = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const CHART_NS = 'http://schemas.openxmlformats.org/drawingml/2006/chart';

export function xml(value) {
  return String(value ?? '')
    .replace(/[^\u{9}\u{a}\u{d}\u{20}-\u{d7ff}\u{e000}-\u{fffd}\u{10000}-\u{10ffff}]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

export function column(index) {
  let label = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    label = String.fromCharCode(65 + (n - 1) % 26) + label;
  }
  return label;
}

export const origin = (sheet) => `'${sheet.replaceAll("'", "''")}'!`;

export function excelDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value ?? '')) return null;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) ? Math.round((time - Date.UTC(1899, 11, 30)) / 864e5) : null;
}

export const ST = Object.freeze({ standard: 0, title: 1, caption: 2, header: 3, text: 4, input: 5, inputMoney: 6, money: 7, inputNumber: 8, count: 9, inputDate: 10, date: 11, inputPct: 12, pct: 13, link: 14, kpi: 15, key: 16 });

export const input = (value, style = ST.input) => ({ value, style });
export const formula = (expr, value = 0, style = ST.money) => ({ formula: expr, value, style });
export const date = (value, editable = false) => input(excelDate(value), editable ? ST.inputDate : ST.date);
export const money = (value, editable = false) => input(value, editable ? ST.inputMoney : ST.money);
export const percentage = (value, editable = false) => input(value, editable ? ST.inputPct : ST.pct);

export function safeLink(value) {
  try {
    const link = new URL(value);
    return ['https:', 'http:'].includes(link.protocol) && !link.username && !link.password ? link.href : null;
  } catch { return null; }
}

export function hyperlink(value, href) {
  return { value, href: safeLink(href), style: ST.link };
}

export function relationships(entries) {
  return `${DECLARATION}<Relationships xmlns="${PACKAGE_NS}">${entries.map(({ id, type, target, external }) => `<Relationship Id="${id}" Type="${type.startsWith('http') ? type : `${REL_NS}/${type}`}" Target="${xml(target)}"${external ? ' TargetMode="External"' : ''}/>`).join('')}</Relationships>`;
}

function cellXml(cell, address, defaultStyle) {
  const { value = null, style = defaultStyle, formula: expression = '' } = cell && typeof cell === 'object' ? cell : { value: cell };
  const tag = `<c r="${address}"${style ? ` s="${style}"` : ''}`;
  if (expression) {
    const isNumber = typeof value === 'number' && Number.isFinite(value);
    return `${tag}${isNumber ? '' : ' t="str"'}><f>${xml(expression)}</f><v>${xml(isNumber ? value : value ?? '')}</v></c>`;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return `${tag}><v>${value}</v></c>`;
  if (value === null || value === undefined) return `${tag}/>`;
  return `${tag} t="inlineStr"><is><t xml:space="preserve">${xml(String(value).slice(0, 32767))}</t></is></c>`;
}

function views(freeze, active) {
  const x = freeze?.[0] ?? 0;
  const y = freeze?.[1] ?? 0;
  const pane = x && y ? 'bottomRight' : x ? 'topRight' : 'bottomLeft';
  return `<sheetViews><sheetView showGridLines="0" ${active ? 'tabSelected="1" ' : ''}workbookViewId="0">${x || y ? `<pane xSplit="${x}" ySplit="${y}" topLeftCell="${column(x)}${y + 1}" activePane="${pane}" state="frozen"/><selection pane="${pane}" activeCell="${column(x)}${y + 1}" sqref="${column(x)}${y + 1}"/>` : '<selection activeCell="A1" sqref="A1"/>'}</sheetView></sheetViews>`;
}

function validationXml(validations = []) {
  if (!validations.length) return '';
  return `<dataValidations count="${validations.length}">${validations.map(({ range, type = 'list', a, b }) => `<dataValidation type="${type}"${type === 'list' ? '' : ' operator="between"'} allowBlank="1" showErrorMessage="1" errorTitle="Не подходит" error="Проверьте значение" sqref="${range}"><formula1>${xml(a)}</formula1>${b === undefined ? '' : `<formula2>${xml(b)}</formula2>`}</dataValidation>`).join('')}</dataValidations>`;
}

function conditionalXml(rules = []) {
  return rules.map(({ range, operator, value, style = 0 }, i) => `<conditionalFormatting sqref="${range}"><cfRule type="cellIs" dxfId="${style}" priority="${i + 1}" operator="${operator}"><formula>${xml(value)}</formula></cfRule></conditionalFormatting>`).join('');
}

export function sheetXml(sheet, tableParts, active) {
  const rels = [];
  const links = [];
  const nextId = () => `rId${rels.length + 1}`;
  const tableRids = [];
  let drawingRid = '';
  if (sheet.drawing) {
    drawingRid = nextId();
    rels.push({ id: drawingRid, type: 'drawing', target: `../drawings/drawing${sheet.drawing}.xml` });
  }
  for (const [index, raw] of sheet.rows.entries()) {
    (raw?.cells ?? raw ?? []).forEach((cell, c) => {
      if (typeof cell !== 'object' || !cell?.href) return;
      const id = nextId();
      rels.push({ id, type: 'hyperlink', target: cell.href, external: true });
      links.push(`<hyperlink ref="${column(c)}${index + 1}" r:id="${id}"/>`);
    });
  }
  for (const item of tableParts) {
    const id = nextId();
    rels.push({ id, type: 'table', target: `../tables/table${item.id}.xml` });
    tableRids.push(`<tablePart r:id="${id}"/>`);
  }
  const rows = sheet.rows.map((raw, index) => {
    if (!raw) return '';
    const cells = raw.cells ?? raw;
    const styles = raw.style ?? ST.text;
    const height = raw.height ? ` ht="${raw.height}" customHeight="1"` : '';
    return `<row r="${index + 1}"${height}>${cells.map((cell, c) => cellXml(cell, `${column(c)}${index + 1}`, styles)).join('')}</row>`;
  }).join('');
  const width = Math.max(1, ...sheet.rows.map((r) => (r?.cells ?? r)?.length ?? 0));
  const cols = `<cols>${sheet.widths.map((n, i) => `<col min="${i + 1}" max="${i + 1}" width="${n}" customWidth="1"/>`).join('')}</cols>`;
  const filter = sheet.autoFilter ? `<autoFilter ref="${sheet.autoFilter}"/>` : '';
  const merges = sheet.merge?.length ? `<mergeCells count="${sheet.merge.length}">${sheet.merge.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : '';
  const body = `${DECLARATION}<worksheet xmlns="${SHEET_NS}" xmlns:r="${REL_NS}"><dimension ref="A1:${column(width - 1)}${Math.max(sheet.rows.length, 1)}"/>${views(sheet.freeze, active)}<sheetFormatPr defaultRowHeight="19"/>${cols}<sheetData>${rows}</sheetData>${filter}${merges}${conditionalXml(sheet.conditions)}${validationXml(sheet.validations)}${links.length ? `<hyperlinks>${links.join('')}</hyperlinks>` : ''}${drawingRid ? `<drawing r:id="${drawingRid}"/>` : ''}${tableRids.length ? `<tableParts count="${tableRids.length}">${tableRids.join('')}</tableParts>` : ''}</worksheet>`;
  return { body, rels };
}

export function tableXml(table) {
  const { id, name, headers, start, end, col = 0, calculated = {} } = table;
  const range = `${column(col)}${start}:${column(col + headers.length - 1)}${Math.max(start + 1, end)}`;
  const columns = headers.map((value, i) => {
    const tag = `<tableColumn id="${i + 1}" name="${xml(value)}"`;
    return calculated[i] ? `${tag}><calculatedColumnFormula>${xml(calculated[i])}</calculatedColumnFormula></tableColumn>` : `${tag}/>`;
  }).join('');
  return `${DECLARATION}<table xmlns="${SHEET_NS}" id="${id}" name="${name}" displayName="${name}" ref="${range}" totalsRowShown="0"><autoFilter ref="${range}"/><tableColumns count="${headers.length}">${columns}</tableColumns><tableStyleInfo name="TableStyleLight15" showFirstColumn="0" showLastColumn="0" showRowStripes="1" showColumnStripes="0"/></table>`;
}

export function styleXml() {
  const colors = ['FF382D34', 'FF553748', 'FF6C5664', 'FFFFFFFF', 'FF236971', 'FF583D58', 'FF3E6B55'];
  const fonts = colors.map((color, i) => `<font>${[1, 3, 5].includes(i) ? '<b/>' : ''}${i === 4 ? '<u/>' : ''}<sz val="${i === 1 ? 21 : i === 5 ? 15 : 11}"/><color rgb="${color}"/><name val="${i === 1 ? 'Georgia' : 'Calibri'}"/><family val="${i === 1 ? 1 : 2}"/></font>`).join('');
  const fills = ['FF71586D', 'FFF6ECF4', 'FFEEF4EF', 'FFF1E3EA', 'FFF5EEE5'];
  const solid = (color) => `<fill><patternFill patternType="solid"><fgColor rgb="${color}"/><bgColor indexed="64"/></patternFill></fill>`;
  const format = (font, fill, num, wrap = false) => `<xf numFmtId="${num}" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"${num ? ' applyNumberFormat="1"' : ''}><alignment vertical="center"${wrap ? ' wrapText="1"' : ''}/></xf>`;
  const cellFormats = [
    [0, 0, 0], [1, 5, 0, true], [2, 0, 0, true], [3, 2, 0, true], [0, 0, 0, true], [0, 3, 0, true],
    [0, 3, 164], [0, 0, 164], [0, 3, 165], [0, 0, 165], [0, 3, 166], [0, 0, 166], [0, 3, 167], [0, 0, 167],
    [4, 0, 0, true], [5, 4, 164], [6, 4, 0, true],
  ];
  const cf = (color, background) => `<dxf><font><b/><color rgb="${color}"/></font>${solid(background)}</dxf>`;
  return `${DECLARATION}<styleSheet xmlns="${SHEET_NS}"><numFmts count="4"><numFmt numFmtId="164" formatCode="#,##0.00 &quot;₽&quot;;[Red](#,##0.00 &quot;₽&quot;);–"/><numFmt numFmtId="165" formatCode="0.###"/><numFmt numFmtId="166" formatCode="dd.mm.yyyy"/><numFmt numFmtId="167" formatCode="0.0%"/></numFmts><fonts count="7">${fonts}</fonts><fills count="${fills.length + 2}"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${fills.map(solid).join('')}</fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${cellFormats.length}">${cellFormats.map((params) => format(...params)).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles><dxfs count="2">${cf('FF993A4D', 'FFF8E3E7')}${cf('FF2C694E', 'FFE6F4E8')}</dxfs></styleSheet>`;
}
