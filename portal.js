export const portal=String.raw`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Zemo · Plasma Blade Studios</title>
<style nonce="NONCE_VALUE">
*{box-sizing:border-box}body{margin:0;background:#101218;color:#f4f4fa;font:16px/1.55 system-ui,sans-serif}header,main{width:min(1130px,90%);margin:auto}header,nav,.line{display:flex;align-items:center;gap:16px;flex-wrap:wrap}header{padding:24px 0;border-bottom:1px solid #323542;justify-content:space-between}.logo{font-weight:950;font-size:24px;letter-spacing:-1px}.logo b{display:inline-block;background:#acffcf;color:#142335;padding:0 12px;border-radius:12px;transform:skew(-12deg);margin-right:10px}a{color:#befae0;text-underline-offset:5px}main{padding:7vh 0}#landing{display:grid;grid-template-columns:1fr 1fr;gap:7vw;align-items:center;min-height:53vh}h1{font-size:clamp(50px,6vw,90px);letter-spacing:-.065em;line-height:1;margin:22px 0}em{color:#aaf7d0;font-style:normal}h2{font-size:28px;letter-spacing:-1px;margin:0 0 14px}small,label{font-size:12px;text-transform:uppercase;font-weight:750;letter-spacing:1.6px;color:#afbad2}p{color:#c1c5d4;max-width:60ch}article,.card{padding:clamp(22px,3vw,38px);border:1px solid #383d50;border-radius:24px;background:#1a1d27;margin:18px 0}article{background:linear-gradient(150deg,#292c40,#191b24);box-shadow:0 20px 80px #0003}input,textarea,button{color:inherit;font:inherit;border:0;border-radius:12px;padding:14px 18px}input,textarea{display:block;background:#0e1018;border:1px solid #42465a;width:100%;margin:10px 0 16px}button{cursor:pointer;background:#aaf7d0;color:#10291e;font-weight:700}button:hover{filter:brightness(1.11)}button:disabled{opacity:.55}nav button,header button{background:#292d3d;color:#e4e6ff;padding:10px 15px}nav button.active{background:#adabff;color:#15162e}nav{gap:8px}#login button{width:100%}#medals{display:flex;gap:6px;margin-top:30px;flex-wrap:wrap}img{width:58px;height:58px}#error{color:#ffbc95;white-space:pre-wrap}.bubble,.copy{white-space:pre-wrap;overflow-wrap:anywhere}.bubble{margin:15px 0;background:#282d3e;padding:16px;border-radius:16px;max-width:85%;width:fit-content}.mine{margin-left:auto;background:#b3afff;color:#15162c}#history{max-height:44vh;overflow:auto}section{max-width:830px;margin:auto}#landing{max-width:none}[hidden]{display:none!important}@media(max-width:760px){#landing{grid-template-columns:1fr;gap:12px}main{padding:32px 0}img{width:43px;height:43px}header{gap:10px}nav button{font-size:14px}}
</style>
<header><div class="logo"><b>Z</b>Zemo</div><div class="line"><a href="/elections">Elections</a><button id="exit" hidden>Sign out</button></div></header>
<main><div id="error" role="alert"></div>
<section id="landing"><div><small>Plasma Blade Studios</small><h1>Your server.<br><em>Your Zemo.</em></h1><p>Chat in English or Hinglish, catch up on announcements and check your progress.</p><div id="medals"></div></div>
<article><h2>Sign in with Discord</h2><p>Run <strong>/link</strong> in the server’s bots channel. Paste the private code here within five minutes.</p><form id="login"><label for="code">One-time code</label><input id="code" type="password" autocomplete="off" maxlength="32" required placeholder="Paste your /link code"><button>Open my dashboard →</button></form><p>Never enter your Discord password or bot token here. Your session lasts 12 hours.</p></article></section>
<section id="home" hidden><small id="server"></small><h2 id="welcome"></h2><nav><button data-view="profile">Overview</button><button data-view="chat">Chat with Zemo</button><button data-view="news">Announcements</button><button data-view="admin" id="owner" hidden>Owner tools</button></nav>
<div class="card" id="profile"><h2 id="score"></h2><p id="since"></p><p id="ranks"></p><a id="discord">Open bots in Discord ↗</a><p>Use /daily to claim rewards and /badge to view badges privately in Discord.</p></div>
<div class="card" id="chat" hidden><h2>Ask Zemo</h2><p>Each question goes separately to Workers AI. Avoid sensitive information. This conversation clears when you leave.</p><div id="history" aria-live="polite"></div><form id="ask"><textarea id="question" maxlength="1000" required placeholder="Kya poochna hai?"></textarea><button>Send →</button></form></div>
<div id="news" hidden></div>
<div class="card" id="admin" hidden><h2>Server controls</h2><p class="copy" id="health"></p><button id="sync">Queue member check</button><form id="post"><p>Publish as Zemo in the server’s announcement channel. Mentions are silent.</p><textarea id="notice" maxlength="1500" required placeholder="Write your announcement"></textarea><button>Review and publish</button></form></div></section></main>
<script nonce="NONCE_VALUE">
const $=id=>document.getElementById(id),tabs=[...document.querySelectorAll('nav button')];
function add(parent,tag,text,cls=''){const e=document.createElement(tag);e.textContent=text;e.className=cls;parent.append(e);return e}
for(const n of ['Nova','Eclipse','Noble','Mythic','Legend','Hero']){const img=add($('medals'),'img','');img.src='/badges/'+n+'.png';img.alt=img.title=n}
async function api(a,input=''){
 const res=await fetch('/member/'+a,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({input})});
 const data=await res.json();if(!res.ok){if(res.status===401&&a!=='login'&&!$('home').hidden)location.reload();throw Error(data.error||'Please try again.')}return data
}
async function run(button,task){$('error').textContent='';button.disabled=true;try{await task()}catch(e){$('error').textContent=e.message}finally{button.disabled=false}}
async function show(view){
 for(const t of tabs){$(t.dataset.view).hidden=t.dataset.view!==view;t.classList.toggle('active',t.dataset.view===view)}
 if(view==='news'){
 const box=$('news');box.textContent='Loading announcements…';const {items}=await api('news');box.textContent=items.length?'':'No announcements yet.';
 for(const item of items){const el=add(box,'article','');add(el,'small',new Date(item.date).toLocaleDateString());add(el,'p',item.body,'copy');add(el,'a','Open in Discord ↗').href=item.link}}
 if(view==='admin'){const h=await api('health');$('health').textContent=h.health+'\nRules · '+JSON.stringify(h.rules)}
}
async function init(){
 const m=await api('me');$('landing').hidden=true;$('home').hidden=false;$('exit').hidden=false;$('owner').hidden=!m.owner;
 $('welcome').textContent='Welcome, '+m.name;$('server').textContent=m.server;$('score').textContent=m.xp+' XP  ·  '+m.coins+' coins';$('since').textContent='Member since '+new Date(m.joined).toLocaleDateString();$('ranks').textContent=m.ranks.join(' · ');$('discord').href=m.channel;await show('profile')
}
for(const t of tabs)t.onclick=()=>run(t,()=>show(t.dataset.view));
function form(id,fn){$(id).onsubmit=e=>{e.preventDefault();run($(id).querySelector('button'),fn)}}
form('login',async()=>{const code=$('code').value;$('code').value='';await api('login',code);await init()});
form('ask',async()=>{const text=$('question').value.trim();if(!text)return;$('question').value='';const h=$('history');add(h,'div',text,'bubble mine');const answer=add(h,'div','Thinking…','bubble');try{answer.textContent=(await api('chat',text)).answer}catch(e){answer.textContent=e.message}h.scrollTop=h.scrollHeight});
form('post',async()=>{const text=$('notice').value.trim();if(text&&confirm('Publish this announcement to the server?\n\n'+text)){await api('post',text);$('notice').value='';await show('news')}});
$('sync').onclick=()=>run($('sync'),async()=>{if(confirm('Queue a full membership check including eligible Elder role grants?')){await api('sync');$('sync').textContent='Member check queued'}});
$('exit').onclick=()=>run($('exit'),async()=>{await api('logout');location.replace('/')});
init().catch(e=>{if(!e.message.includes('/link'))$('error').textContent=e.message});
</script></html>`;
