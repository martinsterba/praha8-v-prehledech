import {personKey} from '../person-identity.js';
import {spawn} from 'node:child_process';
import {readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';

const root=resolve(import.meta.dirname,'..');
const syncScript=resolve(root,'scripts','sync-praha8.mjs');
const bodiesScript=resolve(root,'scripts','sync-bodies.mjs');
const peoplePath=resolve(root,'data','lide.json');
const statusPath=resolve(root,'data','source-status.json');

const readJson=async(path,fallback)=>{try{return JSON.parse(await readFile(path,'utf8'))}catch{return fallback}};
const runCommand=(command,args=[])=>new Promise((ok,fail)=>{
  const child=spawn(command,args,{cwd:root,stdio:'inherit',env:process.env});
  child.on('error',fail);
  child.on('exit',code=>code===0?ok():fail(new Error(`Synchronizace skončila s kódem ${code}.`)));
});
const runNode=(script,args=[])=>runCommand(process.execPath,[script,...args]);
const run=args=>runNode(syncScript,args);
const runWithRetry=async(args,{attempts=3,delayMs=5000,label='Synchronizace'}={})=>{
  let lastError;
  for(let attempt=1;attempt<=attempts;attempt++){
    try{
      if(attempt>1)console.log(`\n↻ ${label}: opakovaný pokus ${attempt}/${attempts}…`);
      await run(args);
      return;
    }catch(error){
      lastError=error;
      if(attempt===attempts)break;
      console.warn(`\n⚠️ ${label} selhala (pokus ${attempt}/${attempts}). Za ${Math.round(delayMs/1000)} s zkusím znovu.`);
      await new Promise(resolve=>setTimeout(resolve,delayMs));
    }
  }
  throw lastError;
};

console.log('\nTÝDENNÍ SYNCHRONIZACE — zachování rolí mezi datovými sadami HMP');
console.log('────────────────────────────────────────────────────────────');

// Nejprve načteme zastupitelstvo Prahy 8, HMP funkce a Parlament.
await run(['--people','--hmp-functions','--national-roles','--fast']);

// Komise, výbory a zvláštní orgány mají vlastní kompletní loader.
// Ten nejprve objeví celý aktuální seznam komisí a teprve po úspěšné kontrole všech detailů
// atomicky přepíše organy.json. Neexistuje už druhý opravný průchod.
await runNode(bodiesScript);

// Dotace jsou záměrně mimo tento workflow. Mají vlastní izolovanou synchronizaci,
// aby chyba starého grantového formátu nemohla shodit zavedenou týdenní aktualizaci.

const afterFunctions=await readJson(peoplePath,[]);
const preserved=new Map(afterFunctions.map(p=>[personKey(p.name),{
  magistrateRoles:p.magistrateRoles||[],
  otherRoles:p.otherRoles||[]
}]));
const hmpFunctionPeople=afterFunctions.filter(p=>(p.magistrateRoles||[]).length).length;
if(!hmpFunctionPeople)throw new Error('HMP funkce se nenačetly ani u jednoho člověka; týdenní dataset nepřepisuji jako úspěšný.');

// Web Prahy 8 občas odpovídá déle než 30 s. U organizací proto dovolíme
// až tři celé pokusy. Každý neúspěšný pokus zůstává bezpečný a data nepřepíše.
await runWithRetry(['--organizations','--fast'],{attempts:3,delayMs:5000,label:'Organizace a firmy Prahy 8'});

// Druhý běh načte firmy HMP. Původní synchronizátor při tomto samostatném kroku
// vytváří nový lide.json, proto po něm vrátíme funkce z předchozího úspěšného kroku.
await run(['--hmp-companies','--fast']);
let people=await readJson(peoplePath,[]);
people=people.map(p=>{
  const keep=preserved.get(personKey(p.name))||{};
  return {...p,magistrateRoles:keep.magistrateRoles||[],otherRoles:keep.otherRoles||[]};
});
await writeFile(peoplePath,JSON.stringify(people,null,2));

// Stav zdrojů odvozujeme z finálního skutečně uloženého lide.json.
const status=await readJson(statusPath,{});
const now=new Date().toISOString();
const functionCount=people.filter(p=>(p.magistrateRoles||[]).length).length;
const companyCount=people.filter(p=>(p.hmpCompanyRoles||[]).length).length;
status.hmpFunctions={status:functionCount?'data načtena':'čeká na naplnění',count:functionCount,updated:now,mode:functionCount?'aktualizováno':'nenačteno'};
status.hmpCompanies={status:companyCount?'data načtena':'čeká na naplnění',count:companyCount,updated:now,mode:companyCount?'aktualizováno':'nenačteno'};
await writeFile(statusPath,JSON.stringify(status,null,2));
console.log(`\n✅ Finální lide.json: funkce HMP u ${functionCount} lidí · firmy HMP u ${companyCount} lidí.`);
