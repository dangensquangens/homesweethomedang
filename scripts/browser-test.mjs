import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from './serve.mjs';

const project=fileURLToPath(new URL('../',import.meta.url));
const output=resolve(process.env.BROWSER_ARTIFACTS ?? join(project,'test-results'));
const program=process.env.CHROME_PATH ?? [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome','/usr/bin/chromium','/opt/google/chrome/google-chrome',
].find(existsSync);
assert.ok(program,'Set CHROME_PATH to an installed Chromium browser.');

const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function eventually(fn,label,limit=12000) {
  const end=Date.now()+limit;
  let last;
  while(Date.now()<end) {
    try {const value=await fn();if(value) return value;} catch (error) {last=error;}
    await pause(70);
  }
  throw new Error(`${label}: ${last?.message ?? 'timed out'}`);
}

class DevTools {
  constructor(url) {
    this.socket=new WebSocket(url);
    this.actions=new Map();
    this.events=[];
    this.next=0;
    this.ready=new Promise((res,rej)=>{this.socket.addEventListener('open',res,{once:true});this.socket.addEventListener('error',rej,{once:true});});
    this.socket.addEventListener('message',({data})=>{
      const event=JSON.parse(data);
      if(event.id){
        const job=this.actions.get(event.id);this.actions.delete(event.id);
        if(event.error) job?.reject(new Error(event.error.message));else job?.resolve(event.result);
      } else this.events.push(event);
    });
  }
  async send(method,params={}) {
    await this.ready;
    const id=++this.next;
    const result=new Promise((resolve,reject)=>this.actions.set(id,{resolve,reject}));
    this.socket.send(JSON.stringify({id,method,params}));
    return result;
  }
  async evaluate(expression) {
    const event=await this.send('Runtime.evaluate',{expression,returnByValue:true,awaitPromise:true});
    if(event.exceptionDetails) throw new Error(event.exceptionDetails.exception?.description ?? event.exceptionDetails.text);
    return event.result.value;
  }
  async screenshot(name) {
    const png=await this.send('Page.captureScreenshot',{format:'png',fromSurface:true});
    await writeFile(join(output,`${name}.png`),Buffer.from(png.data,'base64'));
  }
  click(selector) { return this.evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});if(!e) throw Error(${JSON.stringify(selector)});e.click();return true})()`); }
  set(selector,value) { return this.evaluate(`(() => {const e=document.querySelector(${JSON.stringify(selector)});if(!e) throw Error(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return true})()`); }
  expect(selector,label=selector) {return eventually(()=>this.evaluate(`Boolean(document.querySelector(${JSON.stringify(selector)}))`),label);}
  route(route) { return this.evaluate(`location.hash=${JSON.stringify('#/'+route)}`); }
  text(selector) {return this.evaluate(`document.querySelector(${JSON.stringify(selector)})?.textContent ?? ''`);}
  async viewport(width,height,mobile=false) {
    await this.send('Emulation.setDeviceMetricsOverride',{width,height,deviceScaleFactor:1,mobile});
    if(mobile) await this.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:1});
  }
}

await mkdir(output,{recursive:true});
const downloads=await mkdtemp(join(output,'download-'));
const profile=await mkdtemp(join(tmpdir(),'my-little-home-chrome-'));
const browser=spawn(program,['--headless=new','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','--no-default-browser-check','--disable-background-networking','--disable-gpu','about:blank'],{stdio:['ignore','ignore','pipe'],windowsHide:true});
let browserLog='';
browser.stderr.on('data',data=>{browserLog=(browserLog+String(data)).slice(-4000);});
const server=serve({dir:join(project,'dist'),prefix:'/homesweethomedang/',port:0});
let cdp, browserCdp;

async function layout(name){
  const dimensions=await cdp.evaluate('({ viewport:innerWidth, document:document.documentElement.scrollWidth })');
  assert.ok(dimensions.document<=dimensions.viewport+1,`${name}: page overflows (${dimensions.document} > ${dimensions.viewport})`);
  return dimensions;
}

async function planEquals(value) {
  await eventually(()=>cdp.evaluate(`Number(document.querySelector('[data-metric="plan"] .money')?.dataset.value)===${value}`),`Dashboard plan ${value}`);
}

async function testFile(){
  const file=await eventually(async()=>{
    const files=await readdir(downloads);
    return files.find(name=>name.startsWith('my-little-home-') && name.endsWith('.xlsx'));
  },'Browser workbook download',30000);
  const bytes=await readFile(join(downloads,file));
  assert.equal(bytes.readUInt32LE(0),0x04034b50);
  for(let i=1;i<=7;i++) assert.ok(bytes.includes(Buffer.from(`xl/charts/chart${i}.xml`)),`Native chart ${i} is present`);
  assert.ok(bytes.includes(Buffer.from('xl/tables/table1.xml')));
  await writeFile(join(output,file),bytes);
  return file;
}

try {
  const portInfo=await eventually(async()=>{
    if(browser.exitCode!==null) throw Error(`Chromium exited (${browser.exitCode})`);
    const text=await readFile(join(profile,'DevToolsActivePort'),'utf8');
    return text.split(/\r?\n/);
  },'Chromium debugging socket');
  const wsRoot=`127.0.0.1:${portInfo[0]}`;
  const targets=await (await fetch(`http://${wsRoot}/json/list`)).json();
  cdp=new DevTools(targets.find(target=>target.type==='page').webSocketDebuggerUrl);
  browserCdp=new DevTools(`ws://${wsRoot}${portInfo[1]}`);
  await browserCdp.send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloads});
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Network.enable');
  await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-color-scheme',value:'light'}]});
  await cdp.viewport(1440,900);
  const site=`http://127.0.0.1:${server.address().port}/homesweethomedang/`;
  await cdp.send('Page.navigate',{url:site});
  await cdp.expect('[data-home-profile]');
  assert.equal(await cdp.evaluate("document.querySelector('[data-home-profile]').value"),'everyday');
  await cdp.route('markets');
  await cdp.expect('[data-scope]');
  await cdp.click('[data-all]');
  await eventually(()=>cdp.evaluate("location.hash.includes('area=all')"),'Show address-independent prices');
  await cdp.click('[data-profile="economy"]');
  await cdp.expect('[data-home-profile]');
  assert.equal(await cdp.evaluate("document.querySelector('[data-home-profile]').value"),'economy');
  await cdp.route('budget');
  await cdp.expect('[data-pl-search]');
  await cdp.set('[data-pl-search]','Шампунь');
  await cdp.expect('[data-product] [data-pl-action="edit"]');
  await cdp.click('[data-product] [data-pl-action="edit"]');
  await cdp.expect('[name=annual]');
  await cdp.set('[name=annual]','6');
  await cdp.click('[data-pl-editor] button[type=submit]');
  await eventually(()=>cdp.evaluate('!document.querySelector("#modal").open'),'Edited annual demand');
  await cdp.route('home');
  await cdp.expect('[data-home-scenario="a"]');
  await cdp.click('[data-home-scenario="a"]');
  await planEquals(326388.50);
  await eventually(()=>cdp.evaluate('document.querySelector(".hero-image")?.naturalWidth>0'),'Interior image');
  await layout('desktop home');
  await cdp.screenshot('desktop-home-light');
  await cdp.click('[data-home-scenario="b"]');
  await planEquals(504933);
  await cdp.click('[data-home-scenario="a"]');
  await planEquals(326388.50);
  await cdp.route('budget');
  await cdp.expect('[data-pl-search]');
  await layout('desktop budget');
  await cdp.screenshot('desktop-budget-light');

  const toggles=await cdp.evaluate(`Array.from(document.querySelectorAll('[data-pl-toggle]:checked')).slice(0,2).map(e=>e.dataset.plToggle)`);
  assert.equal(toggles.length,2);
  for(const id of toggles) await cdp.click(`[data-pl-toggle="${id}"]`);
  await cdp.route('home');
  await eventually(()=>cdp.evaluate(`Number(document.querySelector('[data-metric="plan"] .money')?.dataset.value)<326388.5`),'Disabled purchases reduce plan');
  await cdp.route('budget');
  await cdp.expect('[data-pl-search]');
  for(const id of toggles) await cdp.click(`[data-pl-toggle="${id}"]`);

  await cdp.click('[data-pl-action="new"]');
  await cdp.expect('[data-pl-editor]');
  await cdp.set('[data-pl-editor] [name=name]','Тестовая настольная лампа');
  await cdp.set('[data-pl-editor] [name=price]','1900');
  const qtySelector='[data-pl-editor] [data-entry-qty]';
  await cdp.set(qtySelector,'2');
  await cdp.click('[data-pl-editor] button[type=submit]');
  await eventually(()=>cdp.evaluate('!document.querySelector("#modal").open'),'Item saved');
  await cdp.set('[data-pl-search]','Тестовая настольная лампа');
  await cdp.expect('[data-product] [data-pl-action="edit"]');
  await cdp.click('[data-product] [data-pl-action="edit"]');
  await cdp.expect('[data-pl-editor]');
  await cdp.set('[data-pl-editor] [name=price]','2000');
  await cdp.set(qtySelector,'3');
  await cdp.click('[data-pl-editor] button[type=submit]');
  await cdp.route('home');
  await planEquals(332388.50);
  await cdp.route('budget');
  await cdp.expect('[data-pl-search]');
  await cdp.set('[data-pl-search]','Тестовая настольная лампа');
  await cdp.expect('[data-product] [data-pl-action="edit"]');
  await cdp.click('[data-product] [data-pl-action="edit"]');
  await cdp.expect('[data-pl-editor]');
  await cdp.set('[data-pl-editor] [data-entry-month]','1');
  await cdp.click('[data-pl-editor] button[type=submit]');
  await cdp.route('home');
  await planEquals(332388.50);
  await cdp.route('budget');
  await cdp.expect('[data-pl-search]');
  await cdp.set('[data-pl-search]','Тестовая настольная лампа');
  await cdp.expect('[data-product] [data-pl-action="pay"]');
  await cdp.click('[data-product] [data-pl-action="pay"]');
  await cdp.expect('[data-pl-actual-editor]');
  await cdp.set('[data-pl-actual-editor] [name=amount]','5500');
  await cdp.set('[data-pl-actual-editor] [name=quantity]','3');
  await cdp.set('[data-pl-actual-editor] [name=date]','2027-01-15');
  await cdp.click('[data-pl-actual-editor] button[type=submit]');
  await cdp.route('home');
  await planEquals(332388.50);
  await eventually(()=>cdp.evaluate('Number(document.querySelector(\'[data-metric="actual"] .money\')?.dataset.value)===5500'),'Actual payment 5500');
  await cdp.route('actual');
  await eventually(()=>cdp.evaluate('document.querySelector("main")?.textContent.includes("Тестовая настольная лампа")'),'Actual purchase visible');

  await cdp.route('settings');
  await cdp.expect('[data-settings-main]');
  await cdp.set('[data-settings-main] [name=rent]','64000');
  await cdp.set('[data-settings-main] [name=income]','117000');
  await cdp.click('[data-settings-main] button[type=submit]');
  await cdp.route('home');
  await planEquals(335388.50);
  await cdp.click('[data-theme-toggle]');
  await eventually(()=>cdp.evaluate(`document.documentElement.dataset.theme==='dark'`),'Dark selection');
  await cdp.send('Page.reload',{ignoreCache:true});
  await planEquals(335388.50);
  assert.equal(await cdp.evaluate(`document.documentElement.dataset.theme`),'dark');
  await cdp.screenshot('desktop-home-dark');
  await cdp.route('analytics');
  await eventually(()=>cdp.evaluate(`document.querySelector('main h1')?.textContent.includes('Аналит')`),'Analytics route');
  await layout('desktop analytics');
  await cdp.screenshot('desktop-analytics-dark');

  await cdp.viewport(390,844,true);
  await cdp.route('home');
  await planEquals(335388.50);
  await layout('mobile dark');
  await cdp.screenshot('mobile-home-dark');
  await cdp.click('[data-theme-toggle]');
  await eventually(()=>cdp.evaluate(`document.documentElement.dataset.theme==='light'`),'Light selection');
  await cdp.screenshot('mobile-home-light');
  await cdp.route('shopping');
  await cdp.expect('[data-pl-search]');
  await layout('mobile shopping');
  await cdp.screenshot('mobile-shopping-light');
  await cdp.route('calendar');
  await eventually(()=>cdp.evaluate(`document.querySelector('main h1')?.textContent.includes('Календар')`),'Calendar route');
  await layout('mobile calendar');
  await cdp.screenshot('mobile-calendar-light');
  await cdp.route('export');
  await cdp.expect('[data-build-xlsx]');
  await cdp.set('[data-export-mode]','full');
  await cdp.click('[data-excel-flag="income"]');
  await cdp.click('[data-build-xlsx]');
  const file=await testFile();
  await cdp.screenshot('mobile-export-light');

  // A hard reload earlier in this test deliberately bypasses the worker for that document.
  await cdp.send('Page.reload',{ignoreCache:false});
  await cdp.expect('[data-build-xlsx]');
  await eventually(()=>cdp.evaluate('Boolean(navigator.serviceWorker.controller)'),'Service Worker controls the production site');
  await cdp.send('Network.emulateNetworkConditions',{offline:true,latency:0,downloadThroughput:0,uploadThroughput:0});
  await cdp.route('home');
  await cdp.send('Page.reload');
  await planEquals(335388.50);
  await cdp.expect('#announcements .notice','Offline notice');
  const errors=cdp.events.filter(e=>e.method==='Runtime.exceptionThrown').map(e=>e.params.exceptionDetails.text);
  assert.deepEqual(errors,[]);
  console.log(`Browser OK: 1440dektop and 390mobile, scenario state, editing, facts, settings, reload, native charts, offline. Export ${file}.`);
} catch (error) {
  if(browserLog) console.error(browserLog);
  const errors=cdp?.events.filter(e=>e.method==='Runtime.consoleAPICalled' && e.params.type==='error') ?? [];
  errors.slice(-4).forEach(e=>console.error(e.params.args.map(a=>a.description ?? a.value).join(' ')));
  if(cdp) await cdp.screenshot('last-failure').catch(()=>{});
  throw error;
} finally {
  if(browserCdp) await Promise.race([browserCdp.send('Browser.close').catch(()=>{}),pause(1000)]);
  cdp?.socket.close();browserCdp?.socket.close();
  if(browser.exitCode===null) browser.kill();
  server.close();
}
