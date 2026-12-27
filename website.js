import {createHash,randomBytes} from 'node:crypto';
import {portal} from './portal.js';
const digest=x=>createHash('sha256').update(x).digest('hex');
const token=()=>randomBytes(24).toString('base64url');
const root='__Host-zemo';
const cookie=(value,age)=>root+'='+value+'; Secure; HttpOnly; SameSite=Strict; Path=/; Max-Age='+age;
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'DENY'};
const json=(value,status=200,extra={})=>Response.json(value,{status,headers:{...headers,...extra}});
export function issue(b,now=Date.now()){
 const code=token(),uid=b.uid;
 const db=b.repo;
 db.run('CREATE TABLE IF NOT EXISTS webkeys (key TEXT PRIMARY KEY, uid TEXT, expires INTEGER, kind TEXT)');
 db.run("DELETE FROM webkeys WHERE expires<=? OR (uid=? AND kind='code')",now,uid);
 db.run("INSERT INTO webkeys VALUES(?,?,?,'code')",digest(code),uid,now+300000);
 return {content:'**Sign in to Zemo**\nOpen the server website and paste this code within five minutes. Keep it private. Never send it to a person or another bot.\n\u0060'+code+'\u0060'};
}
export function canView(guild,member,roles,channel){
 if(guild!==channel.guild_id||String(channel.type)!=='0'&&String(channel.type)!=='5')return false;
 const ids=new Set([guild,...member.roles]);
 let bits=roles.filter(r=>ids.has(r.id)).reduce((x,r)=>x|BigInt(r.permissions),0n);
 if(bits&8n)return true;
 if(!Array.isArray(channel.permission_overwrites))return false;
 for(const test of [o=>o.id===guild,o=>o.type===0&&o.id!==guild&&ids.has(o.id),o=>o.type===1&&o.id===member.user.id]){
  let allow=0n,deny=0n;
  for(const o of channel.permission_overwrites.filter(test)){allow|=BigInt(o.allow);deny|=BigInt(o.deny);}
  bits=(bits&~deny)|allow;
 }
 return (bits&66560n)===66560n;
}
export async function handle(b,act,key,input,now=Date.now()){
 const db=b.repo;
 db.run('CREATE TABLE IF NOT EXISTS webkeys (key TEXT PRIMARY KEY, uid TEXT, expires INTEGER, kind TEXT)');
 const row=db.get('SELECT * FROM webkeys WHERE key=? AND expires>? AND kind=?',digest(key),now,act==='login'?'code':'session');
 if(!row)return {error:'Session or code expired. Use /link in the bots channel.',status:401};
 const uid=row.uid;
 if(act==='logout'){db.run('DELETE FROM webkeys WHERE key=?',row.key);return {ok:true};}
 if(act==='login')db.run('DELETE FROM webkeys WHERE key=?',row.key);
 const m=await b.member(uid);
 if(!m||m.user.bot){db.run('DELETE FROM webkeys WHERE uid=?',uid);return {error:'Server membership required.',status:403};}
 const owner=uid===b.c.ownerId;
 if(act==='login'){
  const session=token();
  db.run("INSERT INTO webkeys VALUES(?,?,?,'session')",digest(session),uid,now+43200000);
  return {session};
 }
 if(act==='me'){
  const a=JSON.parse(b.read('score-'+uid)||'{}'),p=JSON.parse(b.webConfig);
  return {name:m.user.username,owner,server:b.c.name,joined:m.joined_at,xp:(a.year===new Date(now+19800000).getUTCFullYear()?a.chat||0:0)+(a.bonus||0),coins:a.coins||0,
   ranks:Object.keys(p.roles).filter(n=>m.roles.includes(p.roles[n])),channel:'https://discord.com/channels/'+b.c.guildId+'/'+p.channel};
 }
 const ch=b.c.channels.announcements;
 if(act==='news'){
  const channel=await b.api('/channels/'+ch),roles=await b.api(b.base+'/roles');
  if(!canView(b.c.guildId,m,roles,channel))return {error:'Announcement history is restricted.',status:403};
  const list=await b.api('/channels/'+ch+'/messages?limit=8');
  return {items:list.filter(x=>[0,19].includes(x.type)).map(x=>({date:x.timestamp,body:x.content||x.embeds?.[0]?.title||'Open this announcement in Discord',link:'https://discord.com/channels/'+b.c.guildId+'/'+ch+'/'+x.id}))};
 }
 if(act==='chat'){
  if(!input.trim()||input.length>1000)return {error:'Enter 1–1000 characters.',status:400};
  let timer;try{const answer=await Promise.race([b.interact({guild_id:b.c.guildId,member:m,type:2,data:{name:'ask',options:[{name:'question',value:input}]}}),new Promise(resolve=>{timer=setTimeout(()=>resolve('AI timed out. Please try again.'),15000);})]);
  return {answer};}finally{clearTimeout(timer);}
 }
 if(!owner)return {error:'Owner access required.',status:403};
 if(act==='health')return {health:b.read('health')||'Awaiting chat checks',rules:JSON.parse(b.read('rules')||'{}'),next:Number(b.read('scan'))||0};
 if(act==='sync'){b.mark('cursor','0');b.mark('scan',0);return {ok:true};}
 if(act==='post'&&input.trim()&&input.length<=1500){
  await b.post(ch,{content:input},digest(uid+input+Math.floor(now/60000)).slice(0,24));
  return {ok:true};
 }
 return {error:'Unknown request.',status:400};
}
export async function website(req,env,c,url){
 const path=url.pathname;
 if(path==='/'&&req.method==='GET'){
  const nonce=token();
  return new Response(portal.replaceAll('NONCE_VALUE',nonce),{headers:{...headers,'Content-Type':'text/html;charset=utf-8','Content-Security-Policy':"default-src 'none'; script-src 'nonce-"+nonce+"'; style-src 'nonce-"+nonce+"'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"}});
 }
 if(!path.startsWith('/member/'))return null;
 if(req.method!=='POST'||req.headers.get('Origin')!==url.origin||req.headers.get('Content-Type')!=='application/json')return json({error:'Forbidden'},403);
 const act=path.slice(8),size=Number(req.headers.get('Content-Length'));
 if(!size||size>12000)return json({error:'Invalid size'},400);
 try{
  const {input}=await req.json();
  if(typeof input!=='string'||input.length>1600)return json({error:'Invalid input'},400);
  const key=act==='login'?input.trim():req.headers.get('Cookie')?.match(/(?:^|; *)__Host-zemo=([\w-]{32})(?:;|$)/)?.[1];
  if(!key||!/^[-\w]{32}$/.test(key))return json({error:'Use a fresh /link code from the bots channel.'},401);
  const result=await env.SERVERS.getByName(c.guildId).web(c.guildId,act,key,act==='login'?'':input);
  if(result.session)return json({ok:true},200,{'Set-Cookie':cookie(result.session,43200)});
  return json(result,result.status||200,act==='logout'||result.status===401?{'Set-Cookie':cookie('',0)}:{});
 }catch(e){console.error('Portal request failed',e.status||e.name);return json({error:'Discord or Zemo is busy. Please retry shortly.'},503);}
}
