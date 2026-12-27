import {scheduleNotice} from './purge.js';
const ranks=['Nova','Eclipse','Noble','Mythic','Legend','Hero'];
export function award(b,id,key,label){
 const k='perk:'+id+':'+key;
 if(!b.read(k))b.mark(k,JSON.stringify({id,label,at:Date.now()}));
}
export function observe(b,m,p,now){
 if(!p||m.user.bot||!m.joined_at)return;
 const id=m.user.id,k='observed:'+id;
 const days=(now-Date.parse(m.joined_at))/86400000;
 const current=ranks.filter(n=>m.roles.includes(p.roles[n]));
 for(const [n,t] of [['Orbit',30],['Zenith',180],['Everlight',365]])if(days>=t)current.push(n);
 const prev=b.read(k),next=JSON.stringify(current);
 if(prev===next)return;
 for(const n of current){
  if(!prev)b.mark('perk:'+id+':'+n,'done');
  else if(!JSON.parse(prev).includes(n))award(b,id,n,n+' badge');
 }
 b.mark(k,next);
}
export async function deliver(b,p,now=Date.now()){
 if(!p.channel||b.delivering||Number(b.read('perk-retry'))>now)return;
 b.delivering=true;
 try{
  const pending=b.repo.db.prepare("SELECT key,value FROM marks WHERE key LIKE 'perk:%' AND value!='done' ORDER BY rowid LIMIT 20").all();
  const groups=new Map();
  for(const row of pending){
   const item=JSON.parse(row.value);
   if(now-item.at>86400000){b.mark(row.key,'done');continue;}
   if(!groups.has(item.id))groups.set(item.id,[]);
   groups.get(item.id).push({...item,key:row.key});
  }
  for(const [id,items] of [...groups].slice(0,4)){
   const labels=items.map(x=>'**'+x.label+'**').join(' + ');
   try{
    const member=await b.member(id);
    if(member&&!member.user.bot){
     const msg=await b.post(p.channel,{content:'### 🎉 ZEMO  ┃  Perk unlocked\nCongratulations, <@'+id+'>!\n> '+labels+'\n-# View your progress with /bot  •  This notice clears in 1 hour.',allowedMentions:{parse:[],users:[id]}},items[0].key);
     scheduleNotice(b,p,msg,now);
    }
    for(const x of items)b.mark(x.key,'done');
    b.mark('perk-error:'+id,'');
   }catch(e){
    b.mark('perk-error:'+id,String(now));
    b.mark('perk-retry',now+Math.max(60000,e.delay||0));
    console.error('Perk delivery failed',e.status||e.name);
    break;
   }
  }
 }finally{b.delivering=false;}
}
