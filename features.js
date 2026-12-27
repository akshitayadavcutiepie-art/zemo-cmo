import {award} from './perks.js';
import {createHash} from 'node:crypto';
import {publicRooms,scheduleNotice} from './purge.js';
import {icons} from './badges.js';
const int=(name,description,min_value,max_value)=>({name,description,type:4,required:true,min_value,max_value});
const str=(name,description,max_length=80)=>({name,description,type:3,required:true,min_length:1,max_length});
const sub=(name,description,...options)=>({type:1,name,description,options});
const group=(name,...options)=>({type:2,name,description:'Configure '+name,options});
const flag={type:5,name:'enabled',description:'Enable the rule',required:true};
const member={name:'member',type:6,description:'Choose a server member'};
const target={...member,required:true},reason=str('reason','Reason for this action',250);
const action={...str('action','Action for new messages'),choices:['report','delete','timeout'].map(value=>({name:value,value}))};
const staff=(name,description,perm,...options)=>({...sub(name,description,...options),default_member_permissions:String(perm)});
export const additions=[
 sub('link','Get a private five-minute sign-in code for the Zemo website'),
 sub('bot','Your private member card and guide'),sub('xp','See your XP and next milestone'),
 sub('badge','View your badges or pick another member',member),sub('daily','Claim your daily XP and coins'),
 sub('balance','Check your coins and tokens'),
 sub('birthday','Private birthday wishes',sub('set','Opt in to a yearly birthday DM',int('month','Month',1,12),int('day','Day',1,31)),sub('remove','Forget my birthday'),sub('show','Check my saved month and day')),
 sub('playtime','Personal game timer',sub('start','Start a manual timer',str('game','Game title',48)),sub('stop','Finish this session'),sub('list','Your recorded hours by game'),sub('clear','Forget my timers and totals')),
 staff('timeout','Timeout a lower-ranked member',1099511627776,target,int('minutes','Minutes',1,40320),reason),
 staff('ban','Ban a lower-ranked member',4,target,reason,str('confirm','Type the selected member ID to confirm',20)),
 staff('bump','Optional reminder in the staff channel',32,sub('config','Set reminder interval or zero to disable',int('hours','0 disables reminders',0,168))),
 staff('automod','Manage AutoMod and review public channel coverage',32,
 group('caps',sub('limit','Uppercase percentage, 0 disables',int('percent','Minimum 12 letters',0,100)),sub('punishment','Report, delete or timeout for five minutes',action)),
 group('attachment',sub('config','Attachment filter',flag,action)),
 group('censor',sub('add','Block a literal phrase',str('phrase','Literal phrase')),sub('display','Show current phrases'),sub('clear','Clear Zemo phrases')),
 group('spam',sub('config','Flag rapid messages and repeated mentions',flag,action)),
 group('invites',sub('config','Discord invitation links',flag,action)),
 group('duplicates',sub('config','Three matching posts in 30 seconds',flag,action)),
 group('mentions',sub('limit','Unique mentions per message. Zero disables',int('count','Default 5. Zero disables',0,50),action)),
 sub('test','Preview one message privately without taking action',str('sample','Sample text',500)),
 sub('status','Review rules and polling health'))];

const profiles=['bot','xp','badge','balance','daily','birthday','playtime'];
const controls=['automod','bump','ban','timeout'];
const day=86400000,shift=19800000;
const levels=[100,300,500,1000,2000,5000];
const names=['Nova','Eclipse','Noble','Mythic','Legend','Hero'];
const tenure=['Spark','Orbit','Zenith','Everlight'];
const escape=s=>String(s).replace(/[^\p{L}\p{N} .+-]/gu,'').slice(0,48);
const load=(b,k)=>JSON.parse(b.read(k)||'{}');
const save=(b,k,v)=>b.mark(k,JSON.stringify(v));
const has=(m,ids)=>m.roles.some(r=>ids?.includes(r));
export function greeting(i,c,p){
 return i.member.user.id===c.ownerId?'Welcome back, Invader.':has(i.member,p.admins)?'Reclaimer, your update is ready.':has(i.member,p.mods)?'Forerunner, good to see you.':'Namaste! Kya haal hai?';
}
export function help(i,c,p){
 return greeting(i,c,p)+'\n**Member commands** in <#'+p.channel+'>\n/bot · /xp · /daily · /balance · /badge [member]\n/birthday · /playtime · /link\n**Server**  /ask · /election · /register · /election-alerts · /elder'+(i.channel_id===c.channels.control&&(i.member.user.id===c.ownerId||has(i.member,[...p.admins,...p.mods]))?'\n**Staff**  /purge · /automod · /timeout · /ban · /bump config · /announce':'');
}
export function icon(path){
 const name=/^\/badges\/([A-Za-z]+)\.png$/.exec(path)?.[1];
 if(name&&Object.hasOwn(icons,name))return new Response(Uint8Array.from(atob(icons[name]),x=>x.charCodeAt(0)),{headers:{'Content-Type':'image/png','Cache-Control':'public, max-age=86400'}});
}
function args(data){
 let path=[data.name],opts=data.options||[];
 while(opts[0]?.type<=2){path.push(opts[0].name);opts=opts[0].options||[];}
 return [path.join(' '),Object.fromEntries(opts.map(x=>[x.name,x.value]))];
}
export function profile(b,i,p,origin,now=Date.now()){
 const name=i.data.name,uid=i.member.user.id,c=b.c;
 if(!profiles.includes(name))return null;
 if(i.channel_id!==p.channel)return {content:'Use <#'+p.channel+'> for private member commands.'};
 const [cmd,v]=args(i.data),id=name==='badge'&&v.member||uid;
 const self=id===uid,m=self?i.member:i.data.resolved?.members?.[id];
 if(!m||(!self&&i.data.resolved?.users?.[id]?.bot))return {content:'Choose a current human member.'};
 const dayId=Math.floor((now+shift)/day),year=new Date(now+shift).getUTCFullYear();
 const k='score-'+id,a=load(b,k);
 if(a.year!==year){a.year=year;a.messages=0;a.chat=0;}
 let note='';
 if(name==='daily'){
  if(a.claim===dayId)note='Already claimed. Come back <t:'+Math.floor(((dayId+1)*day-shift)/1000)+':R>.';
  else {a.claim=dayId;a.bonus=(a.bonus||0)+25;a.coins=(a.coins||0)+10;save(b,k,a);note='Daily claimed! +25 XP · +10 coins';}
 }
 if(name==='birthday'){
  const key='birthday-'+uid;
  if(cmd==='birthday remove'){b.repo.run('DELETE FROM marks WHERE key=?',key);return {content:'Birthday removed.'};}
  if(cmd==='birthday set'){
   if(new Date(Date.UTC(2000,v.month-1,v.day)).getUTCMonth()!==v.month-1)return {content:'Choose a valid calendar date.'};
   b.mark(key,v.month+'-'+v.day);
  }
  return {content:b.read(key)?'Birthday DM enabled · month-day '+b.read(key)+' · IST. Use /birthday remove to opt out.':'No date saved. Use /birthday set to opt in.'};
 }
 if(name==='playtime'){
  const key='timer-'+id,t=load(b,key);t.games??=[];
  if(cmd==='playtime clear'){b.repo.run('DELETE FROM marks WHERE key=?',key);return {content:'Timers and totals removed.'};}
  if(cmd==='playtime start'){
   if(t.start)return {content:'Run /playtime stop first.'};
   t.game=escape(v.game).trim();if(!t.game)return {content:'Use a game title with letters or numbers.'};
   if(t.games.length>=50&&!t.games.some(g=>g.name===t.game))return {content:'50 titles saved. Clear your list before adding a new one.'};
   t.start=now;save(b,key,t);
  }
  if(cmd==='playtime stop'&&t.start){
   let g=t.games.find(g=>g.name===t.game);if(!g){g={name:t.game,ms:0};t.games.push(g);}
   g.ms+=Math.min(now-t.start,12*3600000);delete t.start;save(b,key,t);
  }
  return {content:('**Manual playtime** · sessions capped at 12 hours\n'+(t.start?t.game+' started <t:'+Math.floor(t.start/1000)+':R> · /playtime stop\n':'')+t.games.sort((x,y)=>y.ms-x.ms).map(g=>g.name+' · '+(g.ms/3600000).toFixed(2)+' h').join('\n')).slice(0,1900)};
 }
 const xp=(a.chat||0)+(a.bonus||0),next=levels.find(x=>x>a.messages);
 const days=Math.max(0,Math.floor((now-Date.parse(m.joined_at))/day))||0;
 const time=tenure[[30,180,365].filter(x=>days>=x).length];
 const ranks=names.filter(n=>m.roles.includes(p.roles[n]));
 const awards=levels.filter(x=>a.messages>=x).map(x=>x+' messages');
 const balance=(a.coins||0)+' coins · '+(a.tokens||0)+' tokens';
 const progress=xp+' XP · '+a.messages+' qualifying messages this year'+(next?' · '+(next-a.messages)+' to '+next:' · annual goal reached!');
 const title=self?greeting(i,c,p):'Badges for <@'+id+'>';
 const tip=name==='bot'?[Number(b.read('perk-error:'+uid))>now-day?'Your perk notice could not be delivered. Ask staff to check Zemo’s access to the bots channel.':'',
  'Missing progress? /badge shows rank and membership badges. Chat XP counts one message per minute in Chit Chat and Gaming Only. Allow five minutes for updates. Use /elder after six months.'].filter(Boolean).join('\n'):'';
 const content=[title,note,tip,name==='badge'?'':name==='balance'?balance:progress+'\n'+balance,name==='bot'?'/daily · /badge [member] · /birthday · /playtime · /link · /help':''].filter(Boolean).join('\n');
 const embeds=['bot','badge'].includes(name)?[...ranks,time].map(n=>({title:n,color:0x7464fa,description:n===time?'Membership · '+[0,30,180,365][tenure.indexOf(n)]+'+ days'+(awards.length?'\n'+awards.join(' · '):''):'Server rank',thumbnail:{url:origin+'/badges/'+n+'.png'}})):[];
 return {content,embeds};
}
const actionPerm={timeout:1n<<40n,ban:4n,automod:32n,bump:32n};
const allowed=(bits,perm)=>(BigInt(bits||0)&(perm|8n))!==0n;
export async function staffAction(b,i,p,now=Date.now()){
 const name=i.data.name;
 if(!controls.includes(name))return null;
 const c=b.c,uid=i.member.user.id,owner=uid===c.ownerId;
 const admin=owner||has(i.member,p.admins);
 if(i.channel_id!==c.channels.control||i.channel_id===p.channel)return 'Use the staff command channel.';
 if(!owner&&(!(admin||has(i.member,p.mods))||!allowed(i.member.permissions,actionPerm[name])))return 'Missing staff role or Discord permission.';
 const [cmd,v]=args(i.data);
 if(name==='bump'){
  save(b,'bump',{hours:v.hours,next:now+v.hours*3600000});
  return v.hours?'Staff reminder every '+v.hours+' hours. No automatic bumps.':'Reminder disabled.';
 }
 if(name==='automod'){
  const r=rulesFor(b);
  switch(cmd){
   case 'automod caps limit':r.percent=v.percent;break;
   case 'automod caps punishment':r.caps=v.action;break;
   case 'automod attachment config':r.attachment=v.enabled?v.action:null;break;
   case 'automod spam config':r.spam=v.enabled?v.action:null;break;
   case 'automod invites config':r.invites=v.enabled?v.action:null;break;
   case 'automod duplicates config':r.duplicates=v.enabled?v.action:null;break;
   case 'automod mentions limit':r.limit=v.count;r.mentions=v.action;break;
   case 'automod test':{
    const hit=detect(r,{content:v.sample},1);
    return 'Private preview • '+(hit?hit.join(' → '):'No single-message rule matched.')+'\nNo action taken. Rate and repeat checks require multiple posts.';
   }
   case 'automod censor clear':r.words=[];break;
   case 'automod censor display':return r.words.join(' · ')||'No censored phrases.';
   case 'automod censor add':{
    const phrase=normalize(v.phrase);
    if(!phrase||r.words.length>=20)return 'Provide a phrase. Maximum 20.';
    if(!r.words.includes(phrase))r.words.push(phrase);
    break;
   }
  }
  save(b,'rules',r);
  return '**🛡️ ZEMO  /  AutoMod**\nChit Chat + Gaming Only every 5 min. Other public chats rotate in report-only mode.\nCaps '+(r.percent?r.percent+'% · '+(r.caps||'report'):'off')+' · attachments '+(r.attachment||'off')+' · spam '+(r.spam||'off')+' · censor reports '+r.words.length+'\nInvites '+(r.invites||'off')+' · duplicates '+(r.duplicates||'off')+' · mentions '+(r.limit?r.limit+'+ '+r.mentions:'off')+'\n'+(b.read('health')||'Waiting for scan.');
 }
 if(!allowed(i.app_permissions,actionPerm[name]))return 'Zemo lacks the required Discord permission.';
 if(name==='ban'&&v.confirm!==v.member)return 'Confirmation did not match the member ID.';
 const m=await b.member(v.member);
 if(!m||m.user.bot||[uid,c.ownerId].includes(v.member)||has(m,[...p.mods,...p.admins]))return 'Protected or unavailable member.';
 const roles=await b.api(b.base+'/roles');
 const top=m=>Math.max(0,...roles.filter(r=>m.roles.includes(r.id)).map(r=>r.position));
 if(roles.some(r=>m.roles.includes(r.id)&&allowed(r.permissions,8n))||(!owner&&top(i.member)<=top(m)))return 'Target is protected by role hierarchy.';
 const reason=v.reason;
 if(name==='ban')await b.api(b.base+'/bans/'+v.member,'PUT',{delete_message_seconds:0},reason);
 else await b.api(b.base+'/members/'+v.member,'PATCH',{communication_disabled_until:new Date(now+v.minutes*60000).toISOString()},reason);
 return 'Completed '+name+' for <@'+v.member+'>.';
}
const normalize=text=>text.normalize('NFKC').replace(/[\u200b-\u200f\ufeff]/g,'').trim().toLowerCase().replace(/\s+/g,' ');
const rulesFor=b=>({invites:'report',duplicates:'report',limit:5,mentions:'report',words:[],...load(b,'rules')});
export function detect(r,m,count,repeats=1){
 const text=m.content||'',letters=text.match(/\p{L}/gu)||[];
 if(r.spam&&(count>=6||(m.mentions?.length||0)+(m.mention_roles?.length||0)>=5))return ['spam',r.spam];
 if(r.attachment&&m.attachments?.length)return ['attachment',r.attachment];
 if(r.percent&&letters.length>=12&&(text.match(/\p{Lu}/gu)||[]).length*100>=r.percent*letters.length)return ['caps',r.caps||'report'];
 const clean=normalize(text);
 const ids=new Set([...(m.mentions||[]).map(u=>u.id),...(m.mention_roles||[]),...Array.from(clean.matchAll(/<@[!&]?(\d{17,20})>/g),x=>x[1])]);
 if(r.limit&&ids.size>=r.limit)return ['mentions',r.mentions||'report'];
 if(r.duplicates&&repeats>=3)return ['duplicates',r.duplicates];
 if(r.invites&&/(?:^|[^a-z0-9.-])(?:www\.)?(?:discord\.gg\/|discord(?:app)?\.com\/invite\/)[\w-]+/i.test(clean))return ['invites',r.invites];
 if(r.words?.some(w=>clean.includes(normalize(w))))return ['censor','report'];
}
export function credit(b,id,t){
 const k='score-'+id,a=load(b,k),year=new Date(t+shift).getUTCFullYear();
 if(a.year>year||t-(a.last||0)<60000)return;
 if(a.year!==year){a.year=year;a.chat=0;a.messages=0;}
 if(a.messages>=5000)return;
 a.last=t;a.chat+=[10,8,6,4,2,1][levels.findIndex(x=>a.messages<x)];a.messages++;a.coins=(a.coins||0)+1;save(b,k,a);
 if(levels.includes(a.messages))award(b,id,year+'-'+a.messages,a.messages+' messages badge');
}
async function scan(b,p,channel,now,primary=true){
 const k='last-'+channel,after=b.read(k),route='/channels/'+channel+'/messages';
 const list=await b.api(route+(after?'?limit=100&after='+after:'?limit=25'));
 if(!after){
  b.mark(k,list[0]?.id||String((BigInt(now)-1420070400000n)<<22n));
  if(b.c.application)for(const m of list)if(m.author?.id===b.c.application.id&&Date.parse(m.timestamp)>now-3600000)scheduleNotice(b,{channel},m,Date.parse(m.timestamp));
  return 'ready';
 }
 const rules=rulesFor(b),windowKey='recent-'+channel,recent=load(b,windowKey).events||[],reports=[];
 let actions=0,contentSeen=false;
 for(const m of list.reverse()){
  if(BigInt(m.id)<=BigInt(b.read(k)))continue;
  b.mark(k,m.id);
  if(b.c.application&&m.author.id===b.c.application.id){
   if(!b.read('clean:'+m.id)&&Date.parse(m.timestamp)>now-86400000)scheduleNotice(b,{channel},m,Date.parse(m.timestamp));
   continue;
  }
  if(!primary&&channel===p.channel)continue;
  if(m.author.bot||m.webhook_id||![0,19].includes(m.type))continue;
  const uid=m.author.id,t=Date.parse(m.timestamp);
  if(!Number.isFinite(t))continue;
  if(m.content||m.attachments?.length)contentSeen=true;
  const clean=normalize(m.content||'');
  const digest=clean.length>=6?createHash('sha256').update(clean).digest('hex').slice(0,24):null;
  recent.push([uid,t,digest]);
  const own=recent.filter(([u,at])=>u===uid&&at<=t&&t-at<30000);
  const hit=detect(rules,m,own.filter(([,at])=>t-at<10000).length,digest?own.filter(([, ,h])=>digest===h).length:0);
  if(primary&&(!hit||hit[1]==='report'&&['invites','duplicates','mentions'].includes(hit[0])))credit(b,uid,t);
  if(!hit)continue;
  if(uid===b.c.ownerId||actions>=4||now-t>600000)continue;
  actions++;
  const [kind,action]=primary?hit:[hit[0],'report'];
  try{
   const member=await b.member(uid);
   if(!member||has(member,[...p.mods,...p.admins]))continue;
   if(action==='delete')await b.api(route+'/'+m.id,'DELETE',undefined,'Zemo '+kind);
   const active=action==='timeout'&&Date.parse(member.communication_disabled_until)>now;
   if(action==='timeout'&&!active)await b.api(b.base+'/members/'+uid,'PATCH',{communication_disabled_until:new Date(now+300000).toISOString()},'Zemo '+kind);
   reports.push('**'+kind+'** · '+(active?'already timed out':action)+' · <@'+uid+'> · [message](https://discord.com/channels/'+b.c.guildId+'/'+channel+'/'+m.id+')');
  }catch(e){reports.push(kind+' · failed '+(e.status||e.name)+' · '+m.id);}
 }
 const last=recent.at(-1)?.[1]||now;
 save(b,windowKey,{events:recent.filter(([,at])=>(list.length===100?last:now)-at<30000).slice(-200)});
 if(reports.length)await b.post(b.c.channels.control,{content:'### 🛡️ ZEMO  /  AutoMod\n<#'+channel+'> · <t:'+Math.floor(now/1000)+':R>\n'+reports.join('\n')},'mod-'+channel+'-'+b.read(k));
 return list.length&&!contentSeen?'No visible text. Check Message Content intent.':'OK';
}
export async function upkeep(b,p,now=Date.now()){
 if(b.scanning)return;
 b.scanning=true;
 try{
  const health=[];
  const original=new Set([b.c.channels.chitChat,b.c.channels.gaming].filter(x=>x&&x!==p.channel&&x!==b.c.channels.control));
  const rooms=b.c.application?await publicRooms(b):original;
  const primary=[...original].filter(ch=>rooms.has(ch));
  const others=[...rooms].filter(ch=>!original.has(ch)&&ch!==b.c.channels.control).sort();
  const offset=Number(b.read('room-offset')||0)%Math.max(1,others.length);
  const batch=others.slice(offset).concat(others.slice(0,offset)).slice(0,6);
  b.mark('room-offset',(offset+batch.length)%Math.max(1,others.length));
  health.push(rooms.size+' public rooms · '+batch.length+' additional rooms this pass');
  for(const ch of [...primary,...batch]){
   try{health.push('<#'+ch+'> '+await scan(b,p,ch,now,original.has(ch)));}
   catch(e){health.push('<#'+ch+'> failed '+(e.status||e.name));console.error('Chat scan failed',e.status||e.name);}
  }
  b.mark('health',health.join('\n'));
  const reminder=load(b,'bump');
  if(reminder.hours&&now>=reminder.next){
   await b.post(b.c.channels.control,{content:'Bump reminder · run your listing service’s bump command when ready.'},'bump-'+reminder.next);
   save(b,'bump',{hours:reminder.hours,next:now+reminder.hours*3600000});
  }
  const d=new Date(now+shift),date=(d.getUTCMonth()+1)+'-'+d.getUTCDate();
  if(d.getUTCHours()<9)return;
  const due=b.repo.db.prepare("SELECT key FROM marks WHERE key LIKE 'birthday-%' AND value=?").all(date);
  let sent=0;
  for(const row of due){
   const uid=row.key.slice(9),k='greeted-'+uid;
   if(b.read(k)===String(d.getUTCFullYear()))continue;
   if(++sent>5)break;
   try{
    const member=await b.member(uid);
    if(!member){b.repo.run('DELETE FROM marks WHERE key=?',row.key);continue;}
    const dm=await b.api('/users/@me/channels','POST',{recipient_id:uid});
    if(b.read(row.key)===date)await b.post(dm.id,{content:'Happy birthday! 🎂 Aaj ka mission: cake, good company, and zero stress. — Zemo'},'birthday-'+uid+'-'+d.getUTCFullYear());
   }catch(e){if(e.status!==403)throw e;}
   b.mark(k,d.getUTCFullYear());
  }
 }finally{b.scanning=false;}
}
