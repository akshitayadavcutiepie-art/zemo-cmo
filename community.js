import {award,observe} from './perks.js';
import {createHash} from 'node:crypto';
import {renderRound} from './election.js';
import {model,prompt} from './ai.js';
import {freeCommands} from './catalog.js';

const noPing={parse:[]};
const date=ms=>'<t:'+Math.floor(ms/1000)+':F>';
export function anniversary(joined){
  const d=new Date(joined);
  const day=d.getUTCDate();
  d.setUTCDate(1);
  d.setUTCMonth(d.getUTCMonth()+6);
  const last=new Date(Date.UTC(d.getUTCFullYear(),d.getUTCMonth()+1,0)).getUTCDate();
  d.setUTCDate(Math.min(day,last));
  return d.getTime();
}
export function discord(token,request=fetch){
  return async(path,method='GET',data,audit)=>{
    const headers={'Content-Type':'application/json'};
    if(audit)headers['X-Audit-Log-Reason']=encodeURIComponent(audit).slice(0,510).replace(/%[0-9A-F]?$/,'');
    if(!path.startsWith('/webhooks/'))headers.Authorization='Bot '+token;
    const response=await request('https://discord.com/api/v10'+path,{
      method,headers,body:JSON.stringify(data),redirect:'manual',signal:AbortSignal.timeout(10000)
    });
    if(response.status===429){
      const info=await response.json().catch(()=>null);
      const seconds=Number(info?.retry_after || response.headers.get('Retry-After'));
      const delay=Number.isFinite(seconds)&&seconds>0?Math.ceil(seconds*1000):300000;
      throw Object.assign(Error('Discord rate limit'),{status:429,delay});
    }
    if(!response.ok)throw Object.assign(Error('Discord HTTP '+response.status),{status:response.status});
    return response.status===204?null:response.json();
  };
}
export class Service {
  constructor(repo,config,api,ai){
    this.repo=repo;
    this.c=config;
    this.api=api;
    this.ai=ai;
    this.base='/guilds/'+config.guildId;
    repo.db.exec(`
      CREATE TABLE IF NOT EXISTS alerts(user TEXT PRIMARY KEY, sent TEXT DEFAULT '');
      CREATE TABLE IF NOT EXISTS guests(user TEXT PRIMARY KEY, expires INTEGER, granted INTEGER);
      CREATE TABLE IF NOT EXISTS marks(key TEXT PRIMARY KEY, value TEXT);
      CREATE TABLE IF NOT EXISTS offices(role TEXT PRIMARY KEY, user TEXT, owned INTEGER);
    `);
  }
  mark(key,value){
    this.repo.run('INSERT OR REPLACE INTO marks VALUES(?,?)',key,String(value));
  }
  read(key){return this.repo.get('SELECT value FROM marks WHERE key=?',key)?.value;}
  async register(app){
    const version=createHash('sha256').update(JSON.stringify(freeCommands)).digest('hex');
    if(this.read('commands')===version)return;
    if(Number(this.read('register-after'))>Date.now()||this.registering)return;
    this.registering=true;
    try{
      const route='/applications/'+app+this.base+'/commands';
      const existing=await this.api(route);
      const matches=(want,got)=>{
        if(Array.isArray(want))return Array.isArray(got??[])&&want.length===(got??[]).length&&want.every((v,i)=>matches(v,got[i]));
        if(want&&typeof want==='object')return Object.entries(want).every(([k,v])=>matches(v,got?.[k]));
        return want===(got??(want===false?false:undefined));
      };
      for(const command of freeCommands){
        const mark='registered-'+command.name;
        if(this.read(mark)===version)continue;
        if(!existing.some(item=>matches(command,item)))await this.api(route,'POST',command);
        this.mark(mark,version);
      }
      this.mark('commands',version);
      console.log('Guild commands synchronized',freeCommands.length);
    }catch(error){
      if(error.status===429)this.mark('register-after',Date.now()+error.delay+1000);
      console.error('Command registration failed',error.status??error.name);
      throw error;
    }finally{this.registering=false;}
  }
  async post(channel,payload,key){
    const nonce=createHash('sha256').update([this.c.guildId,channel,key].join(':')).digest('hex').slice(0,24);
    return this.api('/channels/'+channel+'/messages','POST',{
      allowed_mentions:payload.allowedMentions??noPing,content:payload.content,
      components:payload.components??[],nonce,enforce_nonce:true
    });
  }
  async member(user){
    try{return await this.api(this.base+'/members/'+user);}
    catch(e){if(e.status===404)return null;throw e;}
  }
  async role(user,id,add){
    if(!/^\d{17,20}$/.test(id)||id===this.c.guildId)throw Error('Check role configuration');
    try{await this.api(this.base+'/members/'+user+'/roles/'+id,add?'PUT':'DELETE');}
    catch(e){if(add||e.status!==404)throw e;}
  }
  async elect(round){
    const roles=this.c.election.awardRoles;
    if(!roles?.length || this.read('awarded')===round.id)return;
    const places=[round.winner,round.runner];
    // Revoke only roles this service originally granted, including when places swap.
    for(const [index,role] of roles.entries()){
      const old=this.repo.get('SELECT * FROM offices WHERE role=?',role);
      if(old && old.user!==places[index]){
        if(old.owned)await this.role(old.user,role,false);
        this.repo.run('DELETE FROM offices WHERE role=?',role);
      }
    }
    for(const [index,role] of roles.entries()){
      const user=places[index];
      if(!user)continue;
      const member=await this.member(user);
      if(!member||member.user.bot)continue;
      const owned=!member.roles.includes(role);
      this.repo.run('INSERT OR IGNORE INTO offices VALUES(?,?,?)',role,user,Number(owned));
      if(owned)await this.role(user,role,true);
    }
    this.mark('awarded',round.id);
  }
  async notify(round){
    const link='https://discord.com/channels/'+this.c.guildId+'/'+this.c.channels.election+'/'+round.postId;
    const content='Voting is open in '+this.c.name+' until '+date(round.end)+'. Vote here '+link;
    const {announcements,chitChat,gaming,election}=this.c.channels;
    for(const channel of new Set([announcements,chitChat,gaming])){
      if(!channel||channel===election||this.read('notice-'+channel)===round.id)continue;
      await this.post(channel,{content},round.id+'-notice');
      this.mark('notice-'+channel,round.id);
    }
    const recipients=this.repo.db.prepare('SELECT user FROM alerts WHERE sent<>? LIMIT 6').all(round.id);
    for(const {user} of recipients){
      try{
        if(!await this.member(user)){
          this.repo.run('DELETE FROM alerts WHERE user=?',user);
          continue;
        }
        const dm=await this.api('/users/@me/channels','POST',{recipient_id:user});
        if(this.repo.get('SELECT user FROM alerts WHERE user=?',user))
          await this.post(dm.id,{content:content+'\nUse /election-alerts enabled:False to unsubscribe.'},round.id+'-dm');
      }catch(e){if(e.status!==403)throw e;}
      this.repo.run('UPDATE alerts SET sent=? WHERE user=?',round.id,user);
    }
  }
  async advance(start=false,now=Date.now()){
    if(this.busy)return 'Election update in progress. Try again shortly.';
    this.busy=true;
    try{
      const {election,channels}=this.c;
      let {status,round}=this.repo.ballot(start?'start':'tick',election,{},now);
      if(!round)return 'No active election.';
      if(round.phase!==round.published){
        const channel=round.phase==='signup'?channels.announcements:channels.election;
        const payload=renderRound(round,election.mentionEveryone);
        if(round.phase==='signup'){
          payload.components=[];
          payload.content+='\nUse /election-alerts enabled:True to get a voting reminder by DM.';
        }
        const msg=await this.post(channel,payload,round.id+'-'+round.phase);
        const previous=round.postId;
        round=this.repo.ballot('publish',election,{round:round.id,phase:round.phase,postId:msg.id},now).round;
        if(previous && round.phase==='closed')
          await this.api('/channels/'+channels.election+'/messages/'+previous,'PATCH',{components:[]}).catch(()=>{});
      }
      if(round.phase==='voting')await this.notify(round);
      if(round.phase==='closed')await this.elect(round);
      return status==='already'?'Elections are already running.':'Registration posted in <#'+channels.announcements+'>.';
    }finally{this.busy=false;}
  }
  async maintenance(now=Date.now(),p){
    const {guest,elder}=this.c.special;
    const guests=this.repo.db.prepare('SELECT * FROM guests WHERE expires<=? OR granted=0 ORDER BY expires LIMIT 5').all(now);
    for(const row of guests){
      const expired=row.expires<=now;
      await this.role(row.user,guest,!expired);if(!expired)award(this,row.user,"guest-"+row.expires,"Chief Guest for seven days");
      if(expired)this.repo.run('DELETE FROM guests WHERE user=? AND expires=?',row.user,row.expires);
      else this.repo.run('UPDATE guests SET granted=1 WHERE user=?',row.user);
    }
    if(Number(this.read('scan')||0)>now)return;
    let members;
    try{members=await this.api(this.base+'/members?limit=100&after='+(this.read('cursor')||'0'));}
    catch(e){if(e.status===403||e.status===404)this.mark('cursor','0');throw e;}
    let grants=0;
    for(const m of members){
      observe(this,m,p,now);
      if(!m.user.bot && m.joined_at && now>anniversary(m.joined_at)&&!m.roles.includes(elder)){
        try{await this.role(m.user.id,elder,true);award(this,m.user.id,"elder","Elder role");}catch(e){if(e.status!==403)throw e;console.error('Elder role permission missing');}
        grants++;
      }
      if(grants>=5){this.mark('cursor',m.user.id);return;}
    }
    this.mark('cursor',members.length===100?members.at(-1).user.id:'0');
    if(members.length<100)this.mark('scan',now+3600000);
  }
  async interact(i,now=Date.now()){
    const c=this.c, user=i.member.user, uid=user.id, name=i.data.name;
    const values=Object.fromEntries((i.data.options??[]).map(o=>[o.name,o.value]));
    const owner=uid===c.ownerId;
    if(user.bot || i.guild_id!==c.guildId)return 'This server is unavailable.';
    if(i.type===3){
      const match=/^vote:(\d+)$/.exec(i.data.custom_id);
      if(!match||i.channel_id!==c.channels.election)return 'Use the current ballot.';
      const {status}=this.repo.ballot('vote',c.election,{user:uid,candidate:i.data.values[0],round:match[1]},now);
      if(status==='duplicate')return 'You already voted. Your first choice stands.';
      return status==='ok'?'Vote counted privately.':'This ballot has closed.';
    }
    switch(name){
      case 'register':{
        const {status}=this.repo.ballot('enter',c.election,{user:uid,name:user.username},now);
        return {ok:'You are registered! Your candidacy will be public.',entered:'Already registered.',full:'All 25 places are taken.'}[status]??'Registration is closed.';
      }
      case 'election-alerts':
        if(values.enabled)this.repo.run('INSERT OR IGNORE INTO alerts(user) VALUES(?)',uid);
        else this.repo.run('DELETE FROM alerts WHERE user=?',uid);
        return values.enabled?'You will receive voting reminders by DM.':'Voting reminders turned off.';
      case 'election-start':
        if(!owner||i.channel_id!==c.channels.control)return 'Only the owner can start elections in the staff channel.';
        return this.advance(true,now);
      case 'election':{
        const {round}=this.repo.ballot('tick',c.election,{},now);
        if(!round)return 'Waiting for the first election.';
        if(round.phase==='signup')return 'Use /register before '+date(round.entryEnd)+'.';
        if(round.phase==='voting')return 'Vote in <#'+c.channels.election+'> by '+date(round.end)+'.';
        return 'Next signup opens '+date(round.next)+'.';
      }
      case 'guest':{
        if(!owner||i.channel_id!==c.channels.control)return 'Owner only in the staff channel.';
        const member=await this.member(values.member);
        if(!member||member.user.bot)return 'Select a current member.';
        const expires=now+7*86400000;
        this.repo.run('INSERT OR REPLACE INTO guests VALUES(?,?,0)',values.member,expires);
        await this.role(values.member,c.special.guest,true);award(this,values.member,"guest-"+expires,"Chief Guest for seven days");
        this.repo.run('UPDATE guests SET granted=1 WHERE user=?',values.member);
        return 'Chief Guest expires '+date(expires)+'.';
      }
      case 'elder':{
        const due=anniversary(i.member.joined_at);
        if(!Number.isFinite(due)||now<=due)return 'Elder unlocks after six calendar months of membership.';
        await this.role(uid,c.special.elder,true);award(this,uid,"elder","Elder role");
        return 'Elder unlocked. Thanks for sticking around!';
      }
      case 'announce':
        if(i.channel_id!==c.channels.control||!(owner||i.member.roles.some(id=>c.staff.admins.includes(id))))return 'Admin only in the staff channel.';
        await this.post(c.channels.announcements,{content:[
          '## ✦  ZEMO  ┃  Server bulletin',
          '-# '+(owner?'Owner':'Server team')+'  •  <t:'+Math.floor(now/1000)+':f>',
          '',values.message,'','-# ◇  Open /help for server commands'
        ].join('\n')},i.id);
        return 'Announcement posted.';
      case 'ask':{
        if(!c.ai.enabled)return 'AI is disabled for this server.';
        const at=Date.now();
        if(!this.repo.reserveAI(uid,c.ai,at))return 'Daily AI limit reached. Allowance resets at 5:30 AM IST.';
        try{
          const reply=await this.ai.run(model,{messages:prompt(values.question,values.language),max_tokens:750,chat_template_kwargs:{enable_thinking:false}});
          return (reply.choices?.[0]?.message?.content||reply.response||'Try again later.').slice(0,1900);
        }catch(e){
          for(const k of [uid,'server'])this.repo.run('UPDATE ai_usage SET count=max(0,count-1) WHERE key=? AND day=?',k,Math.floor(at/86400000));
          console.error('AI reply failed',e.status||0,e.reason||e.name);
          if(e.status===429)return 'Gemini is at its request limit. Please try again later.';
          if([400,401,403,404].includes(e.status))return 'Gemini access failed. Ask the server owner to check the AI key and model.';
          if(e.reason==='SAFETY')return 'Please rephrase your question.';
          return 'Gemini could not reply in time. Try a shorter question. This attempt did not count toward your daily limit.';
        }
      }
      default:return 'Zemo • /register, /election, /election-alerts, /elder and /ask. Staff can use /announce. Owner commands include /guest and /election-start.';
    }
  }
}
