const ICONS = {
  home:'<path d="m3 10 9-7 9 7v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M9 21v-7h6v7"/>',
  budget:'<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M3 9h18m-5 5h2"/>',
  bag:'<path d="M5 8h14l2 12H3L5 8Z"/><path d="M9 9V6a3 3 0 1 1 6 0v3"/>',
  catalog:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  calendar:'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4m10-4v4M3 10h18m-14 4h3m4 0h3m-10 4h3"/>',
  repeat:'<path d="m17 2 4 4-4 4m4-4H7a4 4 0 0 0-4 4v1m4 11-4-4 4-4m-4 4h14a4 4 0 0 0 4-4v-1"/>',
  actual:'<path d="M6 3h12l2 2v16l-4-2-4 2-4-2-4 2V5zM8 8h8m-8 4h8m-8 4h5"/>',
  compare:'<path d="M12 3v17m-7 1h14M4 7h16M6 7l-4 7h8L6 7Zm12 0-4 7h8l-4-7Z"/>',
  chart:'<path d="M3 3v18h18M8 16v-5m5 5V6m5 10V9"/>',
  shield:'<path d="M12 22S5 19 5 13V5l7-2 7 2v8c0 6-7 9-7 9Z"/><path d="m9 12 2 2 4-4"/>',
  download:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
  settings:'<circle cx="12" cy="12" r="3"/><path d="m9 3-1 3-3 1-2 4 2 2v4l4 2 3-1 3 1 4-2v-4l2-2-2-4-3-1-1-3Z"/>',
  more:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  x:'<path d="m6 6 12 12M18 6 6 18"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  arrow:'<path d="M5 12h14m-5-5 5 5-5 5"/>',
  external:'<path d="M14 4h6v6m0-6-10 10m7-2v7H5V7h7"/>',
  search:'<circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/>',
  filter:'<path d="M4 7h16M8 12h8m-6 5h4"/>',
  sliders:'<path d="M4 7h4m4 0h8M4 12h10m4 0h2M4 17h3m4 0h9"/><circle cx="10" cy="7" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="9" cy="17" r="2"/>',
  trash:'<path d="M4 6h16M9 6V3h6v3m3 0-1 15H7L6 6m4 4v7m4-7v7"/>',
  edit:'<path d="M4 20h4L20 8l-4-4L4 16zM13 7l4 4"/>',
  box:'<path d="M3 7l9-4 9 4v10l-9 4-9-4zm0 0 9 4 9-4m-9 4v10m-5-16 9 4"/>',
  food:'<path d="M6 3v8m4-8v8M4 6h8v3a4 4 0 0 1-4 4v8m10-18c-2 2-3 5-3 8h5V3m0 8v10"/>',
  coffee:'<path d="M5 6h12v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zm12 2h2a2 2 0 1 1 0 4h-2M3 21h18"/>',
  droplet:'<path d="M12 3c-3 4-7 8-7 12a7 7 0 0 0 14 0c0-4-4-8-7-12Z"/>',
  sparkles:'<path d="m12 4 1.7 4.3L18 10l-4.3 1.7L12 16l-1.7-4.3L6 10l4.3-1.7Zm7 10v6m-3-3h6M5 3v5M2.5 5.5h5"/>',
  lamp:'<path d="M8 4h8l3 10H5zM12 14v6m-4 1h8"/>',
  sofa:'<path d="M6 11V8a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v3m-15 1a2 2 0 0 1 4 0v2h10v-2a2 2 0 1 1 4 0v6H3zm2 6v2m14-2v2"/>',
  pill:'<path d="M7 20a5 5 0 0 1-3.5-8.5l8-8a5 5 0 0 1 7 7l-8 8A5 5 0 0 1 7 20Zm2-13 8 8"/>',
  wifi:'<path d="M3 9a14 14 0 0 1 18 0M6 13a9 9 0 0 1 12 0m-9 4a4 4 0 0 1 6 0m-3 4h.01"/>',
  train:'<rect x="5" y="3" width="14" height="15" rx="3"/><path d="M5 10h14m-9 4h.01m4 0h.01m-6 4-3 3m11-3 3 3"/>',
  shirt:'<path d="m9 3-6 4 3 5 2-1v10h8V11l2 1 3-5-6-4c0 4-6 4-6 0Z"/>',
  music:'<path d="M9 17V5l11-2v12M9 9l11-2"/><ellipse cx="6" cy="17" rx="3" ry="2"/><ellipse cx="17" cy="15" rx="3" ry="2"/>',
  truck:'<path d="M3 5h11v12H3zM14 9h4l3 4v4h-7"/><circle cx="7" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  tool:'<path d="M14 6 17 3a5 5 0 0 0-6 6l-7 7a2 2 0 0 0 3 3l7-7a5 5 0 0 0 6-6l-3 3Z"/>',
  info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1 1m12 12 1 1M5 19l1-1M18 6l1-1"/>',
  moon:'<path d="M20 15a9 9 0 0 1-11-11 9 9 0 1 0 11 11Z"/>',
  chevron:'<path d="m9 6 6 6-6 6"/>',
  wallet:'<rect x="3" y="5" width="18" height="15" rx="3"/><path d="M3 8h18m-5 6h2"/>',
  slidersHorizontal:'<path d="M3 7h6m4 0h8M3 17h10m4 0h4"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
  list:'<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
};

const ALIASES = {'shopping-bag':'bag', 'shopping-cart':'bag', 'utensils':'food', 'armchair':'sofa','heart-pulse':'pill',
  'circle-dollar-sign':'wallet','layout-grid':'catalog','calendar-days':'calendar', 'receipt':'actual','chart-no-axes-column':'chart',
  'pie-chart':'chart', 'piggy-bank':'shield', 'circle-check':'check', 'check-circle':'check', 'chevron-right':'chevron',
  'arrow-right':'arrow','external-link':'external', 'rotate-ccw':'repeat', 'ellipsis':'more', 'sliders-horizontal':'sliders',
  'map-pin':'home','link':'external','circle-help':'info','house':'home','package':'box','tag':'budget', 'save':'check'};

export function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
}

const moneyFormat = new Intl.NumberFormat('ru-RU', {minimumFractionDigits:0,maximumFractionDigits:2});
const compactFormat = new Intl.NumberFormat('ru-RU', {notation:'compact',maximumFractionDigits:1});
const humanDate = new Intl.DateTimeFormat('ru-RU',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});

export function rub(value, {compact=false}={}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${(compact ? compactFormat : moneyFormat).format(value)} ₽`;
}

export function number(value) {
  return typeof value === 'number' && Number.isFinite(value) ? moneyFormat.format(value) : '—';
}

export function signed(value) { return !Number.isFinite(value) ? '—' : `${value > 0 ? '+' : ''}${rub(value)}`; }
export function dateLabel(iso) {
  if (!iso) return '—';
  const date = new Date(`${String(iso).slice(0,10)}T12:00:00Z`);
  return Number.isNaN(date.valueOf()) ? '—' : humanDate.format(date).replace(/\sг\.$/,'');
}

export function safeUrl(value) {
  try {
    const url = new URL(String(value));
    return ['https:','http:'].includes(url.protocol) && !url.username && !url.password ? url.href : '';
  } catch { return ''; }
}

export function parseMoney(value) {
  if (value == null || String(value).trim() === '') return null;
  const clean = String(value).replace(/[\s\u00a0\u202f]/g,'').replace(',','.');
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(clean)) return null;
  const amount=Number(clean);
  return Number.isFinite(amount) && amount<=1e9 ? amount : null;
}

export function icon(name, size=20) {
  const graphic=Object.hasOwn(ICONS,name) ? ICONS[name] : ICONS[ALIASES[name]] ?? ICONS.box;
  const px = Number.isFinite(size) ? Math.min(64,Math.max(12,size)) : 20;
  return `<svg width="${px}" height="${px}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${graphic}</svg>`;
}

export function sectionHeader({title,description='',actions=''}) {
  return `<header class="section-header"><div><h1>${escapeHTML(title)}</h1>${description ? `<p>${escapeHTML(description)}</p>` : ''}</div>${actions ? `<div class="action-row">${actions}</div>` : ''}</header>`;
}

export function emptyState(title,description,action='') {
  return `<div class="empty-state"><span class="item-icon">${icon('box')}</span><h3>${escapeHTML(title)}</h3><p>${escapeHTML(description)}</p>${action}</div>`;
}

export function downloadBlob(data, filename, mime) {
  const url=URL.createObjectURL(new Blob([data],{type:mime}));
  const link=document.createElement('a');
  link.href=url;
  link.download=filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url),2000);
}
