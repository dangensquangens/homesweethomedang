import { CHART_NS, DECLARATION, DRAWING_NS, GRAPHICS_NS, REL_NS, relationships, xml } from './parts.js';

const PALETTE = ['92647E', '7B997F', 'C19177', '8C82A7', 'C0828B', '6E8699', 'AD936D', '8D705F'];

const rich = (text) => `<c:rich><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ru-RU"/><a:t>${xml(text)}</a:t></a:r><a:endParaRPr lang="ru-RU"/></a:p></c:rich>`;
const filled = (color) => `<a:solidFill><a:srgbClr val="${color}"/></a:solidFill>`;
const strCache = (values) => `<c:strCache><c:ptCount val="${values.length}"/>${values.map((v, i) => `<c:pt idx="${i}"><c:v>${xml(v)}</c:v></c:pt>`).join('')}</c:strCache>`;
const numCache = (values) => `<c:numCache><c:formatCode>General</c:formatCode><c:ptCount val="${values.length}"/>${values.map((v, i) => v == null ? '' : `<c:pt idx="${i}"><c:v>${v}</c:v></c:pt>`).join('')}</c:numCache>`;
const strRef = (reference, values) => `<c:strRef><c:f>${xml(reference)}</c:f>${strCache(values)}</c:strRef>`;
const numRef = (reference, values) => `<c:numRef><c:f>${xml(reference)}</c:f>${numCache(values)}</c:numRef>`;

function nativeSeries(chart, series, index) {
  const color = series.color ?? PALETTE[index % PALETTE.length];
  const isLine = chart.type === 'line';
  const seriesFill = isLine ? `<a:ln w="38100">${filled(color)}</a:ln>` : `${filled(color)}<a:ln><a:noFill/></a:ln>`;
  const colors = chart.type === 'doughnut' ? chart.categories.values.map((_, i) => `<c:dPt><c:idx val="${i}"/><c:spPr>${filled(PALETTE[i % PALETTE.length])}<a:ln><a:noFill/></a:ln></c:spPr></c:dPt>`).join('') : '';
  const marker = isLine ? `<c:marker><c:symbol val="circle"/><c:size val="5"/><c:spPr>${filled(color)}<a:ln>${filled(color)}</a:ln></c:spPr></c:marker>` : '';
  return `<c:ser><c:idx val="${index}"/><c:order val="${index}"/><c:tx>${strRef(series.labelRef, [series.label])}</c:tx><c:spPr>${seriesFill}</c:spPr>${marker}${colors}<c:cat>${strRef(chart.categories.ref, chart.categories.values)}</c:cat><c:val>${numRef(series.ref, series.values)}</c:val>${isLine ? '<c:smooth val="0"/>' : ''}</c:ser>`;
}

function axes() {
  const line = `<c:spPr><a:ln w="9525">${filled('D5C9D0')}</a:ln></c:spPr>`;
  const ticks = '<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>';
  return `<c:catAx><c:axId val="10"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="b"/>${ticks}${line}<c:crossAx val="20"/><c:crosses val="autoZero"/><c:auto val="1"/><c:lblAlgn val="ctr"/><c:lblOffset val="100"/></c:catAx><c:valAx><c:axId val="20"/><c:scaling><c:orientation val="minMax"/></c:scaling><c:delete val="0"/><c:axPos val="l"/><c:majorGridlines>${line}</c:majorGridlines><c:numFmt formatCode="#,##0 &quot;₽&quot;" sourceLinked="0"/>${ticks}${line}<c:crossAx val="10"/><c:crosses val="autoZero"/><c:crossBetween val="between"/></c:valAx>`;
}

function plot(chart) {
  const series = chart.series.map((s, i) => nativeSeries(chart, s, i)).join('');
  const axisIds = '<c:axId val="10"/><c:axId val="20"/>';
  if (chart.type === 'doughnut') return `<c:doughnutChart><c:varyColors val="1"/>${series}<c:firstSliceAng val="270"/><c:holeSize val="60"/></c:doughnutChart>`;
  if (chart.type === 'line') return `<c:lineChart><c:grouping val="standard"/><c:varyColors val="0"/>${series}<c:marker val="1"/><c:smooth val="0"/>${axisIds}</c:lineChart>${axes()}`;
  return `<c:barChart><c:barDir val="col"/><c:grouping val="clustered"/><c:varyColors val="0"/>${series}<c:gapWidth val="75"/><c:overlap val="0"/>${axisIds}</c:barChart>${axes()}`;
}

export function chartXml(chart) {
  const background = `<c:spPr>${filled('FFFCFE')}<a:ln>${filled('E6DCE5')}</a:ln></c:spPr>`;
  const legend = chart.type === 'doughnut' || chart.series.length > 1 ? '<c:legend><c:legendPos val="b"/><c:layout/><c:overlay val="0"/></c:legend>' : '';
  return `${DECLARATION}<c:chartSpace xmlns:c="${CHART_NS}" xmlns:a="${GRAPHICS_NS}" xmlns:r="${REL_NS}"><c:lang val="ru-RU"/><c:chart><c:title><c:tx>${rich(chart.title)}</c:tx><c:layout/><c:overlay val="0"/></c:title><c:autoTitleDeleted val="0"/><c:plotArea><c:layout/>${plot(chart)}</c:plotArea>${legend}<c:plotVisOnly val="1"/><c:dispBlanksAs val="gap"/></c:chart>${background}</c:chartSpace>`;
}

const point = (name, col, row) => `<xdr:${name}><xdr:col>${col}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${row}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:${name}>`;

export function chartDrawing(charts) {
  const frames = charts.map((chart, index) => {
    const id = index + 1;
    const start = index % 2 ? 8 : 0;
    const top = 17 + Math.floor(index / 2) * 17;
    const to = start + 7;
    return `<xdr:twoCellAnchor editAs="oneCell">${point('from', start, top)}${point('to', to, top + 16)}<xdr:graphicFrame macro=""><xdr:nvGraphicFramePr><xdr:cNvPr id="${id}" name="${xml(chart.title)}"/><xdr:cNvGraphicFramePr/></xdr:nvGraphicFramePr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></xdr:xfrm><a:graphic><a:graphicData uri="${CHART_NS}"><c:chart r:id="rId${id}"/></a:graphicData></a:graphic></xdr:graphicFrame><xdr:clientData/></xdr:twoCellAnchor>`;
  });
  return {
    body: `${DECLARATION}<xdr:wsDr xmlns:xdr="${DRAWING_NS}" xmlns:a="${GRAPHICS_NS}" xmlns:c="${CHART_NS}" xmlns:r="${REL_NS}">${frames.join('')}</xdr:wsDr>`,
    relations: relationships(charts.map((_, i) => ({ id: `rId${i + 1}`, type: 'chart', target: `../charts/chart${i + 1}.xml` }))),
  };
}
