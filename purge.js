import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
const minute=60000;
const opts=(...values)=>values.map(value=>({name:value,value}));
export const purgeCommand={name:'purge',type:1,description:'Preview and clean Zemo posts in a public channel',default_member_permissions:'8192',options:[
 {type:7,name:'channel',description:'Public text or announcement channel (defaults to bots)',channel_types:[0,5]},
 {type:3,name:'filter',description:'Public posts to preview',choices:opts('all','perks','greetings')},
 {type:4,name:'limit',description:'Maximum posts to preview (default 5)',min_value:1,max_value:10},
 {type:4,name:'age',description:'Minimum age in minutes (default 60)',min_value:0,max_value:10080}
]};
const remove=(b,key)=>b.repo.run('DELETE FROM marks WHERE key=?',key);
const route=(p,id)=>'/channels/'+p.channel+'/messages/'+id;
const keyFor=secret=>createHash('sha256').update('zemo/cleanup/v1/'+secret).digest();
export function scheduleAI(b,p,i,secret,now=Date.now()){
 if(i.guild_id!==b.c.guildId||i.data.name!=='ask')return;
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',keyFor(secret),iv);
 const data=Buffer.concat([cipher.update(i.token,'utf8'),cipher.final()]);
 const sealed=Buffer.concat([iv,cipher.getAuthTag(),data]).toString('base64');
 b.mark('clean:'+i.id,JSON.stringify({sealed,due:now+5*minute,expires:now+14*minute}));
}
export function scheduleNotice(b,p,msg,now=Date.now()){
 if(!msg?.id||msg.channel_id!==p.channel)return;
 const kind=category(b,p,msg);
 if(kind)b.mark('clean:'+msg.id,JSON.stringify({channel:p.channel,kind,due:now+60*minute,expires:now+86400000}));
}
export async function publicRooms(b){
 const [roles,channels]=await Promise.all([b.api(b.base+'/roles'),b.api(b.base+'/channels')]);
 const base=roles.find(r=>r.id===b.c.guildId);
 if(!base)throw Error('Missing everyone role');
 return new Set(channels.filter(c=>{
  if(c.guild_id!==b.c.guildId||![0,5].includes(c.type)||!Array.isArray(c.permission_overwrites))return false;
  const o=c.permission_overwrites.find(r=>r.id===b.c.guildId&&r.type===0);
  return Boolean(((BigInt(base.permissions)&~BigInt(o?.deny||0))|BigInt(o?.allow||0))&1024n);
 }).map(c=>c.id));
}
export function category(b,p,m){
 if(!m||m.pinned||m.webhook_id||m.channel_id!==p.channel||m.author?.id!==b.c.application.id)return;
 if(/^🎉 Congratulations, <@!?\d+>! You unlocked /u.test(m.content))return 'perks';
 if(/^### (?:🎉|✨) ZEMO  ┃  (?:Perk unlocked|Welcome|Greetings)\n/u.test(m.content))return m.content.startsWith('### 🎉')?'perks':'greetings';
}
async function deletePublic(b,p,id,kind){
 const path=route(p,id),msg=await b.api(path);
 if(msg.id!==id||category(b,p,msg)!==kind)return false;
 await b.api(path,'DELETE',undefined,'Zemo cleanup: '+kind);
 return true;
}
export async function sweep(b,p,secret,now=Date.now()){
 if(b.cleaning)return;
 b.cleaning=true;
 try{
  b.repo.run("DELETE FROM marks WHERE key LIKE 'preview:%' AND json_extract(value,'$.expires')<=?",now);
  b.repo.run("DELETE FROM marks WHERE key LIKE 'clean:%' AND json_extract(value,'$.expires')<=?",now);
  const jobs=b.repo.db.prepare("SELECT key,value FROM marks WHERE key LIKE 'clean:%' AND json_extract(value,'$.due')<=? ORDER BY json_extract(value,'$.expires') LIMIT 8").all(now);
  let rooms;
  for(const row of jobs){
   const j=JSON.parse(row.value),id=row.key.slice(6);
   try{
    if(j.sealed){
     const buf=Buffer.from(j.sealed,'base64'),dec=createDecipheriv('aes-256-gcm',keyFor(secret),buf.subarray(0,12));
     dec.setAuthTag(buf.subarray(12,28));
     const token=Buffer.concat([dec.update(buf.subarray(28)),dec.final()]).toString('utf8');
     await b.api('/webhooks/'+b.c.application.id+'/'+token+'/messages/@original','DELETE');
    }else{
     rooms??=await publicRooms(b);
     if(rooms.has(j.channel))await deletePublic(b,{channel:j.channel},id,j.kind);
    }
    remove(b,row.key);
   }catch(e){
    if(e.status===404)remove(b,row.key);
    else{
     b.mark('cleanup-health','Last issue: '+(e.status||'unavailable')+' at <t:'+Math.floor(now/1000)+':R>');
     j.due=now+Math.max(minute,e.delay||0);b.mark(row.key,JSON.stringify(j));
     if(e.status===429)break;
    }
   }
  }
 }finally{b.cleaning=false;}
}
export function nextCleanup(b){
 return b.repo.get("SELECT min(json_extract(value,'$.due')) AS due FROM marks WHERE key LIKE 'clean:%'")?.due;
}
export async function dashboard(b,p,i,now=Date.now()){
 const uid=i.member.user.id,bits=BigInt(i.member.permissions||0);
 if(i.guild_id!==b.c.guildId||i.channel_id!==b.c.channels.control||!p.channel||p.channel===i.channel_id||
  (uid!==b.c.ownerId&&(!(bits&8200n)||!i.member.roles.some(id=>[...p.admins,...p.mods].includes(id)))))return {content:'Staff only. Open /purge in the staff channel with Manage Messages.'};
 if(i.type===3){
  const [,choice,key]=i.data.custom_id.split(':');
  const k='preview:'+key,preview=JSON.parse(b.read(k)||'null');
  if(!preview||preview.uid!==uid||preview.expires<=now)return {content:'Preview expired or belongs to someone else. Run /purge again.'};
  remove(b,k);
  if(choice!=='confirm')return {content:'Cancelled. No posts removed.'};
  if(!(await publicRooms(b)).has(preview.channel))return {content:'That room is no longer public.'};
  p={channel:preview.channel};
  let n=0;
  for(const [id,kind] of preview.items){
   try{if(await deletePublic(b,p,id,kind)){remove(b,'clean:'+id);n++;}}
   catch(e){if(e.status===429)break;}
  }
  return {content:'Removed '+n+' of '+preview.items.length+' reviewed posts. Pinned, missing or inaccessible posts were skipped.'};
 }
 const {filter='all',limit=5,age=60,channel=p.channel}=Object.fromEntries((i.data.options||[]).map(o=>[o.name,o.value]));
 if(!(await publicRooms(b)).has(channel))return {content:'Choose a public text or announcement channel.'};
 p={channel};
 const recent=await b.api('/channels/'+p.channel+'/messages?limit=100');
 const items=recent.filter(m=>Date.parse(m.timestamp)<=now-age*minute).map(m=>[m.id,category(b,p,m)])
  .filter(([,kind])=>kind&&(filter==='all'||filter===kind)).slice(0,Math.min(limit,10));
 const key=i.id;
 if(items.length)b.mark('preview:'+key,JSON.stringify({uid,channel:p.channel,items,expires:now+2*minute}));
 const button=(action,label,style)=>({type:2,custom_id:'purge:'+action+':'+key,label,style});
 return {embeds:[{color:0x7562ff,title:'✦ ZEMO  ┃  Message cleaner',description:[
  '<#'+p.channel+'>  •  Last 100 posts  •  '+age+'+ minutes old',
  'Private /ask replies expire after 5 min. New perk and greeting notices expire after 1 hour.',
  b.read('cleanup-health')||'',items.length?'**Review these posts • 2 minutes to confirm**':'No matching Zemo posts.',
  ...items.map(([id,kind])=>'[View '+kind+' · '+id+'](https://discord.com/channels/'+b.c.guildId+'/'+p.channel+'/'+id+')')
 ].filter(Boolean).join('\n'),footer:{text:'Pinned posts, members and other bots are excluded.'}}],
 components:items.length?[{type:1,components:[button('confirm','Delete '+items.length,4),button('cancel','Cancel',2)]}]:[]};
}
