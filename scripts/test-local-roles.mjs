import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {personKey,personIndex,matchPerson,annotateBodies,bodyMemberships,clubChairName} from '../person-identity.js';

for(const [a,b] of [
 ['MgA. Karolína Gattermayerová','Gattermayerová Karolína MgA.'],
 ['Ing. arch. Tomáš Musil','Musil Tomáš Ing. arch.'],
 ['MUDr. Jana Pavlíčková, Ph.D.','Pavlíčková Jana MUDr., Ph.D.'],
 ['Mgr. et Mgr. Jana Solomonová, BcA.','Solomonová Jana Mgr. et Mgr. BcA.'],
 ['Michal Trník, M.A.','Trník Michal M.A.']
])assert.equal(personKey(a),personKey(b));
assert.notEqual(personKey('Tomáš Musil'),personKey('Barbora Musilová'));
assert.notEqual(personKey('Jan Novák'),personKey('Jan Pavel Novák'));
assert.equal(personKey('Ing. Novák'),'');
const ambiguous=personIndex([{name:'Jan Novák',club:'A'},{name:'Novák Jan',club:'B'}]);
assert.equal(matchPerson(ambiguous,'Jan Novák'),null);
assert.equal(clubChairName(['Předsedkyně:','Mgr. Jana Solomonová','Členové:']),'Mgr. Jana Solomonová');
assert.equal(clubChairName(['Předseda: Jan Novák','Členové:']),'Jan Novák');
assert.equal(clubChairName(['Předseda: Jan Novák','Předsedkyně: Jana Nováková']),'');
const people=JSON.parse(await readFile(new URL('../data/lide.json',import.meta.url)));
const bodies=JSON.parse(await readFile(new URL('../data/organy.json',import.meta.url)));
assert.equal(people.length,45);
const index=personIndex(people);
assert.equal(index.size,people.length);
for(const p of people)assert.equal(matchPerson(index,p.name),p,'Nejednoznačná identita '+p.name);
const clubs=new Set(people.map(p=>p.club).filter(c=>c&&c!=='Bez klubu'));
for(const club of clubs)assert.equal(people.filter(p=>p.club===club&&p.isClubChair).length,1,'Předseda klubu '+club);
let total=0;
for(const b of bodies){
 for(const m of b.members||[])assert.ok(matchPerson(index,m.name),'Člen z řad zastupitelů bez shody: '+b.name+' / '+m.name);
 for(const m of [b.chair,...(b.members||[]),...(b.citizens||[])].filter(Boolean)){
  const p=matchPerson(index,m.name);
  assert.equal(m.club||'',p?.club||'','Klub nesouhlasí: '+b.name+' / '+m.name);
  if(p){
   assert.ok(bodyMemberships(index,p,bodies).some(x=>x.body===b),'Chybí zpětné členství '+p.name);
   total++;
  }
 }
}
assert.deepEqual(annotateBodies(people,bodies),bodies,'Uložené klubové příslušnosti nesouhlasí');
console.log('OK: '+people.length+' zastupitelů, '+clubs.size+' klubů, '+bodies.length+' orgánů, '+total+' přiřazení.');
