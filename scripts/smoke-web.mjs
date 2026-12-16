import {personKey,personIndex,bodyMemberships} from '../person-identity.js';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createReadStream} from 'node:fs';
import {readFile,stat} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import puppeteer from 'puppeteer-core';
const root=resolve(import.meta.dirname,'..');
const headerFile=await readFile(resolve(root,'_headers'),'utf8');
const headers=Object.fromEntries(headerFile.split('\n').filter(l=>/^\s+[\w-]+:/.test(l)).map(l=>{const i=l.indexOf(':');return [l.slice(0,i).trim(),l.slice(i+1).trim()]}));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.jpg':'image/jpeg','.ico':'image/x-icon','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const server=createServer(async(req,res)=>{
 try{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname);
  const file=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));
  if(!file.startsWith(root+sep)||!(await stat(file)).isFile())throw Error('not found');
  res.writeHead(200,{...headers,'Content-Type':mime[extname(file)]||'application/octet-stream'});
  createReadStream(file).pipe(res);
 }catch{res.writeHead(404);res.end('Not found')}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
let browser;
try{
 browser=await puppeteer.launch({headless:true,executablePath:process.env.PUPPETEER_EXECUTABLE_PATH,args:['--no-sandbox']});
 const page=await browser.newPage();
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.setRequestInterception(true);
 page.on('request',r=>{if(r.url().startsWith(base+'/')||r.url().startsWith('data:'))void r.continue();else void r.abort()});
 await page.evaluateOnNewDocument(()=>{window.__cspViolations=[];document.addEventListener('securitypolicyviolation',e=>window.__cspViolations.push({directive:e.effectiveDirective,blocked:e.blockedURI}))});
 await page.goto(base+'/',{waitUntil:'domcontentloaded',timeout:60000});
 const waitHeading=async expected=>{
  await page.waitForFunction(t=>document.querySelector('#app h1')?.textContent.includes(t),{timeout:60000},expected);
  assert.equal(await page.$('.error-notice[role="alert"]'),null);
  console.log('OK:',expected);
 };
 await waitHeading('Radnice zveřejňuje');
 await page.click('[data-open-search]');
 assert.equal(await page.$eval('#searchDialog',d=>d.open),true);
 await page.$eval('#searchDialog',d=>d.close());
 const routes=[
  ['usneseni','Usnesení a hlasování'],['lide','Kdo rozhoduje na Praze 8'],
  ['organy','Výbory a další orgány'],['skoly','Mateřské a základní školy Prahy 8'],
  ['organizace','Organizace a městské firmy'],['volby','Volby'],['info106','Informace podle zákona'],
  ['uredni-deska','Úřední deska'],['novinky','Novinky z městské části'],
  ['penize','Rozpočty a veřejné finance'],['smlouvy','Kam tečou peníze Prahy 8'],
  ['smlouvy-organizace','Smlouvy organizací Prahy 8'],['smlouvy-firmy','Smlouvy městských firem'],
  ['dotace','Dotace a granty'],['scitani-2021','Praha 8 podle Sčítání 2021'],
  ['zdroje','Jak to funguje a odkud jsou data']
 ];
 for(const [route,expected] of routes){await page.evaluate(r=>{location.hash='#/'+r},route);await waitHeading(expected)}
 // Ověřit skutečné vykreslení členství a klubů, ne jen existenci stránek.
 const people=JSON.parse(await readFile(resolve(root,'data/lide.json'),'utf8'));
 const bodies=JSON.parse(await readFile(resolve(root,'data/organy.json'),'utf8'));
 const peopleIndex=personIndex(people);
 await page.evaluate(()=>{location.hash='#/lide'});
 await waitHeading('Kdo rozhoduje na Praze 8');
 const cards=await page.$$eval('.person-card',cards=>cards.map(c=>({name:c.querySelector('h3')?.textContent||'',chair:!!c.querySelector('.chair-badge'),memberships:[...c.querySelectorAll('.function-group')].filter(g=>g.querySelector('.areas-label')?.textContent==='MČ Praha 8').flatMap(g=>[...g.querySelectorAll('.membership-row')].map(r=>r.textContent.trim()))})));
 for(const p of people){
  const found=cards.filter(c=>personKey(c.name)===personKey(p.name));
  assert.ok(found.length,'Karta zastupitele chybí: '+p.name);
  assert.equal(found.some(c=>c.chair),!!p.isClubChair,'Předseda klubu: '+p.name);
  const rendered=new Set(found.flatMap(c=>c.memberships).map(s=>s.split(' · ').slice(1).join(' · ').trim()));
  const expected=bodyMemberships(peopleIndex,p,bodies).map(m=>m.body.name);
  for(const name of expected)assert.ok(rendered.has(name),'Chybí členství na kartě '+p.name+' / '+name);
  for(const b of bodies)assert.equal(rendered.has(b.name),expected.includes(b.name),'Nesouhlasí členství '+p.name+' / '+b.name);
 }
 await page.evaluate(()=>{location.hash='#/organy'});
 await waitHeading('Výbory a další orgány');
 const bodyCards=await page.$$eval('.body-card',cards=>cards.map(c=>({name:c.querySelector('h3')?.textContent||'',members:[...c.querySelectorAll('.body-members:not(.citizen-members) li,.body-chair .person-line')].map(r=>({name:r.querySelector('b')?.textContent||'',club:r.querySelector('.member-club')?.textContent||''}))})));
 for(const b of bodies){
  const card=bodyCards.find(c=>c.name===b.name.replace(/\s+MČ Praha 8$/i,''));
  assert.ok(card,'Chybí karta orgánu '+b.name);
  const expected=[b.chair,...(b.members||[])].filter(Boolean);
  assert.deepEqual(card.members.map(m=>m.club),expected.map(m=>m.club||''),'Nesouhlasí kluby na kartě orgánu '+b.name);
 }
 const engagement=JSON.parse(await readFile(resolve(root,'data/angazma-obcanu.json'),'utf8'));
 const exact=s=>String(s||'').normalize('NFC').replace(/\s+/g,' ').trim();
 const citizenCards=await page.$$eval('.body-card',cards=>cards.map(c=>({name:c.querySelector('h3')?.textContent||'',rows:[...c.querySelectorAll('.citizen-members li')].map(r=>({label:r.querySelector('.citizen-engagement')?.textContent||'',url:r.querySelector('.citizen-engagement')?.href||''}))})));
 let annotated=0;
 for(const e of engagement){
  assert.equal(e.kind,'candidacy');
  assert.ok(Number.isInteger(e.year)&&e.year>=1990);
  assert.equal(new URL(e.source).origin,'https://volby.gov.cz');
 }
 for(const b of bodies){
  const card=citizenCards.find(c=>c.name===b.name.replace(/\s+MČ Praha 8$/i,''));
  assert.ok(card,'Chybí karta orgánu '+b.name);
  assert.equal(card.rows.length,(b.citizens||[]).length);
  for(const [i,p] of (b.citizens||[]).entries()){
   const matches=engagement.filter(e=>e.memberships.some(m=>exact(m.name)===exact(p.name)&&exact(m.body)===exact(b.name)));
   const e=matches.length===1&&!p.club?matches[0]:null;
   const expectedLabel=e?(e.list==='Starostové a TOP 09'?'STAN + TOP 09 - Společně pro Prahu 8':e.list):'';
   if(e)assert.ok(people.some(p=>p.club===expectedLabel),'Označení musí odpovídat názvu zastupitelského klubu');
   assert.equal(card.rows[i].label,expectedLabel,'Nesouhlasí označení kandidatury '+p.name+' / '+b.name);
   if(e){assert.equal(card.rows[i].url,new URL(e.source).href);annotated++}
  }
 }
 console.log('OK: '+annotated+' zobrazených doložených kandidatur; ostatní členové bez označení.');
 console.log('OK: všech '+people.length+' karet zastupitelů a '+bodies.length+' orgánů, členství a klubová příslušnost.');
 const csp=await page.evaluate(()=>window.__cspViolations.filter(x=>x.directive.startsWith('script-src')&&x.blocked==='inline'));
 assert.deepEqual(csp,[],'CSP zablokovala interní inline skript');
 assert.deepEqual(errors,[],'Chyba JavaScriptu');
 console.log('Prošlo '+(routes.length+1)+' pohledů, vyhledávání a CSP.');
}finally{await browser?.close();await new Promise(r=>server.close(r))}
