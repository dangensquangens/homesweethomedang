import {calculate, createScenario} from '../finance.js';
import {dateLabel, downloadBlob, escapeHTML as esc, icon, rub, sectionHeader} from '../ui.js';

const MODES = {
  personal:'Персональный бюджет',
  comparison:'Сравнительный отчёт',
  full:'Полный финансовый отчёт',
};
const FLAGS = {
  disabled:'Отключённые позиции', owned:'Имеющиеся вещи', actual:'Фактические покупки', income:'Личные доходы и стартовый капитал',
  cushion:'Финансовая подушка', sources:'Ссылки и источники', comparison:'Сравнение сценариев', charts:'Нативные диаграммы Excel',
};
const PRESETS = {
  personal:{disabled:false,owned:false,actual:true,income:false,cushion:true,sources:true,comparison:false,charts:true},
  comparison:{disabled:false,owned:false,actual:true,income:false,cushion:true,sources:false,comparison:true,charts:true},
  full:{disabled:true,owned:true,actual:true,income:false,cushion:true,sources:true,comparison:true,charts:true},
};
let mode='personal';
let choices={...PRESETS.personal};
let current=null;

function showProgress(root) {
  const panel=root.querySelector('[data-export-progress]');
  if (!panel) return;
  panel.hidden=!current;
  if (!current) return;
  const progress=panel.querySelector('progress');
  progress.value=current.progress;
  panel.querySelector('[data-export-label]').textContent=current.message;
  const button=root.querySelector('[data-build-xlsx]');
  button.disabled=current.running;
}

function workerWorkbook(input, onProgress) {
  return new Promise((resolve,reject)=>{
    let task;
    try { task=new Worker(new URL('../xlsx/worker.js',import.meta.url),{type:'module'}); }
    catch (error) { reject(error); return; }
    task.addEventListener('error',()=>{task.terminate();reject(new Error('Worker unavailable'));},{once:true});
    task.addEventListener('message',({data})=>{
      if (data.type==='progress') { onProgress(data.progress,data.message); return; }
      task.terminate();
      if (data.type==='done') resolve(data.bytes);
      else reject(new Error(data.message ?? 'Ошибка создания книги'));
    });
    task.postMessage(input);
  });
}

async function build(ctx,root) {
  if(current?.running) return;
  const name=ctx.scenario.id.replace(/[^\w-]/g,'').slice(0,35) || 'budget';
  current={running:true,progress:0,message:'Подготавливаем данные'};
  showProgress(root);
  const input={data:ctx.data,scenario:ctx.scenario,model:ctx.model,options:{mode,...choices},
    compare:[calculate(ctx.data,createScenario('a','Бюджетно-средний','a',ctx.data.checkedAt)),
      calculate(ctx.data,createScenario('b','Комфортный','b',ctx.data.checkedAt)),ctx.model]};
  const onProgress=(progress,message)=>{
    const p=Number(progress);
    current={running:true,progress:Number.isFinite(p)?Math.min(100,Math.max(0,p)):0,message:message || 'Формируем листы'};
    showProgress(root);
  };
  try {
    let bytes;
    try { bytes=await workerWorkbook(input,onProgress); }
    catch {
      await new Promise(resolve=>requestAnimationFrame(resolve));
      const {makeWorkbook}=await import('../xlsx/export.js');
      bytes=await makeWorkbook({...input,onProgress});
    }
    downloadBlob(bytes,`my-little-home-${name}-${ctx.scenario.settings.startDate}.xlsx`,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    current={running:false,progress:100,message:'Файл сформирован. Проверьте загрузки браузера.'};
    ctx.notify('Книга Excel скачивается');
  } catch (error) {
    console.error('Excel export failed',error);
    current={running:false,progress:0,message:'Файл не сформировался. Повторите экспорт или снимите флажок диаграмм.'};
    ctx.notify('Создать книгу Excel не удалось');
  }
  showProgress(root);
}

export function renderExport(ctx) {
  const html=`${sectionHeader({title:'Экспорт Excel',description:'Скачайте текущий бюджет с формулами, таблицами и редактируемыми диаграммами.'})}
  <section class="card export-layout stack">
    <div class="split"><h2>${esc(ctx.scenario.name)}</h2><strong class="money">${rub(ctx.model.totals.plan)}</strong></div>
    <p class="muted">Начало плана ${esc(dateLabel(ctx.scenario.settings.startDate))} · ${ctx.scenario.settings.months} мес.</p>
    <label class="field"><span>Состав книги</span><select data-export-mode>${Object.entries(MODES).map(([id,label])=>`<option value="${id}" ${mode===id ? 'selected':''}>${label}</option>`).join('')}</select></label>
    <fieldset class="checks"><legend>Добавить в книгу</legend>
      ${Object.entries(FLAGS).map(([key,label])=>`<label class="check-option"><input type="checkbox" data-excel-flag="${key}" ${choices[key]?'checked':''}> ${label}</label>`).join('')}
    </fieldset>
    <p class="muted">Книга создаётся на устройстве. Проверьте флажки перед тем, как делиться файлом.</p>
    <div class="action-row"><button type="button" class="btn primary" data-build-xlsx ${current?.running?'disabled':''}>${icon('download',18)} Скачать XLSX</button></div>
    <div class="export-progress" data-export-progress ${current?'':'hidden'}><progress value="${current?.progress ?? 0}" max="100" aria-label="Формирование книги"></progress><p data-export-label role="status">${esc(current?.message)}</p></div>
  </section>`;
  return {html,bind(root){
    root.querySelector('[data-export-mode]').addEventListener('change',event=>{
      mode=event.target.value; choices={...PRESETS[mode]}; ctx.render();
    });
    root.querySelectorAll('[data-excel-flag]').forEach(input=>input.addEventListener('change',()=>{choices[input.dataset.excelFlag]=input.checked;}));
    root.querySelector('[data-build-xlsx]').addEventListener('click',()=>build(ctx,root));
    showProgress(root);
  }};
}
