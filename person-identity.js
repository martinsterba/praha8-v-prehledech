// Sdílené párování osob mezi veřejnými zdroji Prahy 8 a frontendem.
// Pouze úplná shoda jména bez titulů; nikdy první dva tokeny ani podobnost příjmení.
const TITLES=new Set(['mgr','bc','ing','arch','mga','phdr','judr','rndr','mvdr','mudr','paeddr','thdr','thlic','pharmdr','doc','prof','phd','mba','mpa','ma','msc','llm','dis','csc','drsc','dba','bca','et']);
export function personKey(name=''){
  const normalized=String(name??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/\b(?:ph\s*\.\s*d|m\s*\.\s*a|m\s*\.\s*sc|ll\s*\.\s*m|th\s*\.\s*d)\.?(?=\W|$)/g,s=>s.replace(/[^a-z]/g,''));
  const tokens=normalized.split(/[^a-z0-9]+/).filter(t=>t&&!TITLES.has(t));
  return tokens.length>=2?tokens.sort().join(' '):'';
}
export function personIndex(people=[]){
  const index=new Map();
  for(const p of people){
    const key=personKey(p.name);
    if(!key)continue;
    index.set(key,index.has(key)?null:p);
  }
  return index;
}
export function matchPerson(index,name){const key=personKey(name);return key?index.get(key)||null:null}
export function annotateBodyMember(index,member){
  if(!member)return member;
  const person=matchPerson(index,member.name);
  return {...member,club:person?.club||''};
}
export function annotateBodies(people,bodies){
  const index=personIndex(people);
  return bodies.map(b=>({...b,chair:annotateBodyMember(index,b.chair),
    members:(b.members||[]).map(m=>annotateBodyMember(index,m)),
    citizens:(b.citizens||[]).map(m=>annotateBodyMember(index,m))}));
}
export function bodyMemberships(index,person,bodies){
  const key=personKey(person.name);
  if(!key||index.get(key)!==person)return [];
  const result=[];
  for(const body of bodies){
    if(matchPerson(index,body.chair?.name)===person)result.push({body,isChair:true});
    else if([...(body.members||[]),...(body.citizens||[])].some(m=>matchPerson(index,m.name)===person))result.push({body,isChair:false});
  }
  return result;
}

export function clubChairName(lines=[]){
  const found=lines.map((x,i)=>({text:String(x).trim(),i})).filter(x=>/^Předsed(?:a|kyně)\s*:/i.test(x.text)||/^Předsed(?:a|kyně)$/i.test(x.text));
  if(found.length!==1)return '';
  const {text,i}=found[0];
  return (text.replace(/^Předsed(?:a|kyně)\s*:?\s*/i,'')||String(lines[i+1]||'')).replace(/^[-•]\s*/,'').trim();
}
