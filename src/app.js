import {attachConsumption} from './consumption.js';
import {calculate} from './finance.js';
import {createStore} from './state.js';
import {renderMarkets} from './pages/markets.js';
import {renderHome} from './pages/home.js';
import {renderPlanner} from './pages/planner.js';
import {renderAnalytics} from './pages/analytics.js';
import {renderExport} from './pages/export.js';
import {renderSettings} from './pages/settings.js';
import {emptyState, escapeHTML as esc, icon} from './ui.js';

const pages={
  markets:{title:'Корзина и цены',icon:'catalog',view:renderMarkets},
  home:{title:'Главная',icon:'home',view:renderHome},
  budget:{title:'Конструктор бюджета',icon:'budget',view:renderPlanner},
  shopping:{title:'Покупки',icon:'bag',view:renderPlanner},
  catalog:{title:'Каталог',icon:'catalog',view:renderPlanner},
  calendar:{title:'Календарь',icon:'calendar',view:renderPlanner},
  regular:{title:'Регулярные расходы',icon:'repeat',view:renderPlanner},
  actual:{title:'План и факт',icon:'actual',view:renderPlanner},
  compare:{title:'Сценарии',icon:'compare',view:renderAnalytics},
  analytics:{title:'Аналитика',icon:'chart',view:renderAnalytics},
  cushion:{title:'Финансовая подушка',icon:'shield',view:renderAnalytics},
  export:{title:'Экспорт Excel',icon:'download',view:renderExport},
  settings:{title:'Настройки',icon:'settings',view:renderSettings},
};
const mobile=['home','shopping','calendar','analytics'];
const primary=['home','budget','shopping','catalog','calendar','regular','actual'];
const secondary=['markets','analytics','compare','cushion','export','settings'];
const shell=document.querySelector('#shell');
const modal=document.querySelector('#modal');
const confirmBox=document.querySelector('#confirm');
const toast=document.querySelector('#toast');
const systemTheme=matchMedia('(prefers-color-scheme: dark)');
let toastTimeout, currentRoute;

function parseRoute() {
  const [name,query='']=location.hash.replace(/^#\/?/,'').split('?');
  return {route: Object.hasOwn(pages,name) ? name:'home', params:new URLSearchParams(query)};
}

function navigate(path) {
  const clean=String(path).replace(/^#?\/?/,'');
  if (!Object.hasOwn(pages,clean.split('?')[0])) return;
  const destination=`#/${clean}`;
  if(location.hash===destination) return;
  location.hash=destination;
}

function navLink(key,route) {
  const page=pages[key];
  return `<a class="nav-link" href="#/${key}" ${key===route ? 'aria-current="page"':''}>${icon(page.icon,19)}<span>${page.title}</span></a>`;
}

function brand(classes='') {
  return `<a class="brand ${classes}" href="#/home" aria-label="My Little Home, главная"><span class="brand-mark"><img src="./assets/home.svg" width="40" height="40" alt=""></span><span><span class="brand-name">My Little Home</span><span class="brand-line">Новая жизнь начинается с дома</span></span></a>`;
}

function renderChrome(route) {
  const shown=pages[route];
  const dark=document.documentElement.dataset.theme==='dark';
  return `<aside class="desktop-rail">${brand()}
    <nav aria-label="Главное меню">${primary.map(key=>navLink(key,route)).join('')}<span class="rail-separator" aria-hidden="true"></span>${secondary.map(key=>navLink(key,route)).join('')}</nav>
    <div class="rail-footer">${icon('shield',15)} Данные на этом устройстве</div>
  </aside>
  <div class="workspace" id="workspace">
    <header class="topbar">${brand('mobile-brand')}
      <div class="topbar-where">${icon(shown.icon,17)} <span>${shown.title}</span></div>
      <div class="topbar-actions">
        <button type="button" class="btn ghost icon-only" data-theme-toggle aria-label="${dark?'Светлая':'Тёмная'} тема" title="${dark?'Светлая':'Тёмная'} тема">${icon(dark?'sun':'moon',20)}</button>
        <a class="btn topbar-export" href="#/export" aria-label="Экспорт Excel" ${route==='export'?'aria-current="page"':''}>${icon('download',18)}<span class="topbar-button-label">Excel</span></a>
      </div>
    </header>
    <div id="announcements"></div><main id="main-content" tabindex="-1"></main>
  </div>
  <nav class="mobile-nav" aria-label="Главное меню">${mobile.map(key=>navLink(key,route)).join('')}<button type="button" class="nav-link ${mobile.includes(route)?'':'is-active'}" data-more aria-haspopup="dialog">${icon('more',20)}<span>Ещё</span></button></nav>`;
}

function notify(message, undo) {
  clearTimeout(toastTimeout);
  toast.replaceChildren();
  const wrapper=document.createElement('div');
  wrapper.className='toast-message';
  const text=document.createElement('span');text.textContent=String(message);
  wrapper.append(text);
  if(typeof undo==='function') {
    const btn=document.createElement('button');btn.type='button';btn.textContent='Отменить';
    btn.addEventListener('click',()=>{undo();notify('Изменение отменено');},{once:true});
    wrapper.append(btn);
  }
  toast.append(wrapper);
  toastTimeout=setTimeout(()=>toast.replaceChildren(),undo?9500:5200);
}

function closeDialog() { if(modal.open) modal.close(); }

function openDialog({title,html,bind}) {
  modal.innerHTML=`<div class="modal-header"><h2 id="modal-title">${esc(title)}</h2><button class="btn ghost icon-only" type="button" data-dismiss aria-label="Закрыть">${icon('x',19)}</button></div><div class="modal-body">${html}</div>`;
  modal.querySelector('[data-dismiss]').addEventListener('click',closeDialog);
  if (!modal.open) modal.showModal();
  bind?.(modal.querySelector('.modal-body'));
}

function confirmAction({title,message,actionLabel='Подтвердить'}) {
  if(confirmBox.open) return Promise.resolve(false);
  confirmBox.innerHTML=`<div class="modal-header"><h2 id="confirm-title">${esc(title)}</h2></div><div class="modal-body"><p>${esc(message)}</p><form method="dialog" class="action-row"><button type="submit" value="cancel" class="btn ghost" autofocus>Отмена</button><button type="submit" value="approve" class="btn danger">${esc(actionLabel)}</button></form></div>`;
  confirmBox.returnValue='';
  confirmBox.showModal();
  return new Promise(resolve=>confirmBox.addEventListener('close',()=>resolve(confirmBox.returnValue==='approve'),{once:true}));
}

function applyTheme(mode) {
  const dark=mode==='dark'||(mode==='system'&&systemTheme.matches);
  document.documentElement.dataset.theme=dark?'dark':'light';
  document.querySelector('meta[name="theme-color"]').content=dark?'#201b20':'#faf7f2';
}

function writeNotices(store) {
  const notices=[];
  if(!navigator.onLine) notices.push('Вы офлайн. Бюджет доступен. Для ссылок на магазины нужен интернет.');
  if(store.getError()) notices.push('Браузер не смог сохранить изменения. Скачайте резервную копию в настройках.');
  shell.querySelector('#announcements').innerHTML=notices.map(message=>`<div class="notice" role="status">${icon('info',17)} ${esc(message)}</div>`).join('');
}

function preserveFocus(container) {
  const active=document.activeElement;
  const activeId=active?.id;
  const name=active?.getAttribute('name');
  if(!active||!container.contains(active)) return ()=>{};
  const candidates=[...active.attributes].filter(attr=>attr.name.startsWith('data-'));
  const target=candidates.find(attr=>attr.value.length>0) ?? candidates[0];
  const selector=activeId ? `#${CSS.escape(activeId)}` : target ? `${active.tagName.toLowerCase()}[${target.name}="${CSS.escape(target.value)}"]` : name ? `${active.tagName.toLowerCase()}[name="${CSS.escape(name)}"]` : '';
  let start,end;
  if(active instanceof HTMLInputElement||active instanceof HTMLTextAreaElement) {start=active.selectionStart;end=active.selectionEnd;}
  return ()=>{
    if(!selector) return;
    const restored=container.querySelector(selector);
    if(!restored) return;
    restored.focus({preventScroll:true});
    if(start!=null&&restored.setSelectionRange) restored.setSelectionRange(start,end);
  };
}

function freezeData(value) {
  if (value && typeof value==='object') {
    Object.values(value).forEach(freezeData);
    Object.freeze(value);
  }
  return value;
}

async function init() {
  const datasets = await Promise.all(['research','consumption','offers','behavior'].map(async name => {
    const response = await fetch(new URL('./data/' + name + '.json', import.meta.url));
    if (!response.ok) throw new Error('Не удалось загрузить ' + name);
    return response.json();
  }));
  const data = freezeData(attachConsumption(...datasets));
  if(!Array.isArray(data.items)||!data.items.length) throw new Error('Research is empty');
  const store=createStore(data);
  let painting=false;

  function render({routeChange=false}={}) {
    const state=store.get();
    const {route,params}=parseRoute();
    const changed=currentRoute!==route||routeChange;
    const restore=changed?()=>{}:preserveFocus(shell);
    if(changed) closeDialog();
    applyTheme(state.theme);
    const scenario=state.scenarios[state.activeId] ?? state.scenarios.a;
    const model=calculate(data,scenario);
    const ctx={data,state,scenario,model,store,navigate,render,openDialog,closeDialog,notify,confirm:confirmAction,params};
    if(changed||!shell.querySelector('main')) {
      shell.innerHTML=renderChrome(route);
      shell.removeAttribute('aria-busy');
      shell.querySelector('[data-theme-toggle]').addEventListener('click',()=>store.setTheme(document.documentElement.dataset.theme==='dark'?'light':'dark'));
      shell.querySelector('[data-more]').addEventListener('click',()=>{
        openDialog({title:'Разделы',html:`<nav class="mobile-links" aria-label="Все разделы">${Object.keys(pages).map(key=>navLink(key,currentRoute)).join('')}</nav>`,bind(root){root.addEventListener('click',event=>{if(event.target.closest('a')) closeDialog();});}});
      });
    } else {
      const themeButton=shell.querySelector('[data-theme-toggle]');
      const dark=document.documentElement.dataset.theme==='dark';
      const label=dark?'Светлая тема':'Тёмная тема';
      themeButton.setAttribute('aria-label',label);themeButton.title=label;themeButton.innerHTML=icon(dark?'sun':'moon',20);
    }
    writeNotices(store);
    const main=shell.querySelector('main');
    const page=pages[route].view(ctx,route);
    main.innerHTML=typeof page==='string'?page:page.html;
    if(typeof page!=='string') page.bind?.(main);
    currentRoute=route;
    document.title=`${pages[route].title} · My Little Home`;
    restore();
    if(changed && routeChange) { window.scrollTo(0,0);main.focus({preventScroll:true}); }
  }

  store.subscribe(()=>{
    if(painting) return;
    painting=true;
    queueMicrotask(()=>{painting=false;render();});
  });
  window.addEventListener('hashchange',()=>render({routeChange:true}));
  window.addEventListener('online',()=>writeNotices(store));
  window.addEventListener('offline',()=>writeNotices(store));
  systemTheme.addEventListener('change',()=>{if(store.get().theme==='system') render();});
  document.querySelector('.skip-link').addEventListener('click',event=>{event.preventDefault();shell.querySelector('main')?.focus();});
  render();
  if('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    const workerUrl=new URL('./sw.js',location.href);
    fetch(workerUrl,{method:'HEAD'}).then(revision=>{
      if(revision.ok) return navigator.serviceWorker.register(workerUrl);
    }).catch(error=>console.info('Offline cache unavailable',error));
  }
}

init().catch(error=>{
  console.error(error);
  shell.removeAttribute('aria-busy');
  shell.innerHTML=`<div class="initial-load">${emptyState('Не удалось открыть бюджет','Обновите страницу. При первом открытии нужен интернет.','<button class="btn primary" data-retry>Повторить</button>')}</div>`;
  shell.querySelector('[data-retry]').addEventListener('click',()=>location.reload());
});
