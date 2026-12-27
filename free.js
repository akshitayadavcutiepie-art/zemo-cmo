import {deliver} from './perks.js';
import {dashboard,scheduleAI,sweep,nextCleanup,publicRooms} from './purge.js';
import {gemini,checkGemini} from './gemini.js';
import {website,handle,issue} from './website.js';
import {profile,help,staffAction,upkeep,icon,greeting} from './features.js';
import {DurableObject} from 'cloudflare:workers';
import page from './page.js';

import {cloudRepository} from './database.js';
import {Service,discord} from './community.js';
import {verifyDiscord} from './signature.js';

function settings(env){
  return env.SERVER_CONFIG ? JSON.parse(env.SERVER_CONFIG) : null;
}
const privateReply=content=>Response.json({type:4,data:{content,flags:64,allowed_mentions:{parse:[]}}});
function report(e){console.error('Zemo operation failed',e.status??e.name);}
export class Community extends DurableObject {
  constructor(ctx,env){
    super(ctx,env);
    this.db=cloudRepository(ctx.storage);
  }
  service(id){
    const config=settings(this.env);
    if(!config||config.guildId!==id||!this.ctx.id.equals(this.env.SERVERS.idFromName(id)))throw Error('Guild mismatch');
    this.bot??=new Service(this.db,config,discord(this.env.DISCORD_TOKEN),this.env.GEMINI_API_KEY?gemini(this.env.GEMINI_API_KEY):this.env.AI);
    return this.bot;
  }
  async arm(bot){
    const due=nextCleanup(bot);
    if(!due)return;
    const pending=await this.ctx.storage.getAlarm();
    const at=Math.max(Date.now()+2000,due);
    if(!pending||pending>at)await this.ctx.storage.setAlarm(at);
  }
  async alarm(){
    const bot=this.service(settings(this.env).guildId);
    await sweep(bot,JSON.parse(this.env.PROFILE_CONFIG),this.env.DISCORD_TOKEN);
    await this.arm(bot);
  }
  async poll(id){
    const bot=this.service(id);
    try{await this.alarm();}catch(e){report(e);}
    for(const task of [()=>checkGemini(bot,this.env.GEMINI_API_KEY),()=>bot.register(settings(this.env).application.id),()=>bot.advance(),()=>bot.maintenance(Date.now(),JSON.parse(this.env.PROFILE_CONFIG)),()=>upkeep(bot,JSON.parse(this.env.PROFILE_CONFIG)),()=>deliver(bot,JSON.parse(this.env.PROFILE_CONFIG))]){
      try{await task();}catch(e){report(e);}
    }
    await this.arm(bot);
  }
  status(){
    const round=JSON.parse(this.db.get('SELECT data FROM election WHERE singleton=1')?.data??'null');
    if(!round)return {phase:'waiting'};
    const {phase,entryEnd,end,next}=round;
    return {phase,entryEnd,end,next};
  }
  async web(id,act,key,input){
    const b=this.service(id);
    return handle({repo:b.repo,member:b.member.bind(b),c:b.c,api:b.api,base:b.base,read:b.read.bind(b),mark:b.mark.bind(b),post:b.post.bind(b),interact:b.interact.bind(b),webConfig:this.env.PROFILE_CONFIG},act,key,input);
  }
  card(i,origin){
    if(i.data.name==='link'){
      if(i.channel_id!==JSON.parse(this.env.PROFILE_CONFIG).channel)return {content:'Use /link in the bots channel.'};
      const result=issue({uid:i.member.user.id,repo:this.db});
      result.content+='\n'+origin+'/';
      return result;
    }
    return profile(this.service(i.guild_id),i,JSON.parse(this.env.PROFILE_CONFIG),origin);
  }
  async respond(i){
    const bot=this.service(i.guild_id);
    const seen='interaction-'+i.id;
    if(bot.read(seen))return;
    bot.mark(seen,Date.now());
    this.db.run("DELETE FROM marks WHERE key LIKE 'interaction-%' AND CAST(value AS INTEGER)<?",Date.now()-600000);
    let content;
    try{
      const p=JSON.parse(this.env.PROFILE_CONFIG);
      if(i.data.name==='purge'||i.data.custom_id?.startsWith('purge:'))content=await dashboard(bot,p,i);
      else content=await staffAction(bot,i,p);
      if(content===null){
        if(i.data.name==='ask'){
          let timer;
          try{
            content=await Promise.race([bot.interact(i),new Promise(resolve=>{timer=setTimeout(()=>resolve('AI took too long. Try a shorter question.'),12000);})]);
            content=greeting(i,bot.c,p)+'\n'+content;
          }finally{clearTimeout(timer);}
        }else content=await bot.interact(i);
      }
    }
    catch(e){report(e);content=e.status===429?'Discord is busy. Please retry in a few minutes.':e.status===403&&['elder','guest'].includes(i.data.name)?'Role assignment failed. Ask staff to check Manage Roles and move Zemo above the requested role.':'Zemo could not finish that request. Check channel access and role order.';}
    const send=()=>bot.api('/webhooks/'+settings(this.env).application.id+'/'+i.token+'/messages/@original','PATCH',{...(typeof content==='string'?{content}:content),allowed_mentions:{parse:[]}});
    try{await send();}catch(e){
      if(e.status!==429||e.delay>4500)throw e;
      await new Promise(r=>setTimeout(r,e.delay+150));await send();
    }
    if(i.data.name==='ask'){
      if((await publicRooms(bot)).has(i.channel_id)){
        scheduleAI(bot,null,i,this.env.DISCORD_TOKEN);
        await this.arm(bot);
      }
    }
  }
}
export default {
  async fetch(request,env,ctx){
    const path=new URL(request.url).pathname;
    if(path.startsWith('/badges/'))return icon(path)||new Response('Not found',{status:404});
    const plasma=settings(env);
    if(plasma){
      const web=await website(request,env,plasma,new URL(request.url));
      if(web)return web;
    }
    if(path==='/elections' && request.method==='GET'){
      const url=plasma?'https://discord.com/channels/'+plasma.guildId+'/'+plasma.channels.election:'https://discord.com/app';
      return new Response(page.replace('DISCORD_CHANNEL_URL',url),{headers:{'Content-Type':'text/html; charset=utf-8'}});
    }
    if(!plasma)return new Response('Awaiting server setup',{status:503});
    const application=plasma.application;
    if(path==='/api/election' && request.method==='GET'){
      const status=await env.SERVERS.getByName(plasma.guildId).status();
      return Response.json(status,{headers:{'Cache-Control':'public, max-age=30'}});
    }
    if(path!=='/discord'||request.method!=='POST')return new Response('Not found',{status:404});
    const body=await request.text();
    if(!await verifyDiscord(request,body,application.publicKey))return new Response('Invalid signature',{status:401});
    const i=JSON.parse(body);
    if(i.application_id!==application.id)return new Response('Wrong app',{status:401});
    if(i.type===1)return Response.json({type:1});
    if(!env.DISCORD_TOKEN||i.guild_id!==plasma.guildId||!i.member?.user)return privateReply('Zemo is awaiting server setup.');
    if(![2,3].includes(i.type))return privateReply('Use a Zemo command.');
    if(i.type===2){
      if(!env.PROFILE_CONFIG)return privateReply('Member setup is incomplete.');
      const p=JSON.parse(env.PROFILE_CONFIG);
      if(i.data.name==='help')return privateReply(help(i,plasma,p));
      if(i.channel_id===p.channel&&['announce','election-start','guest','automod','ban','timeout','bump','purge'].includes(i.data.name))return privateReply('This channel is for member commands only.');
      if(['link','xp','daily','bot','badge','balance','birthday','playtime'].includes(i.data.name)){
        try{
          const card=await env.SERVERS.getByName(i.guild_id).card(i,new URL(request.url).origin);
          return Response.json({type:4,data:{...card,flags:64,allowed_mentions:{parse:[]}}});
        }catch(e){report(e);return privateReply('Profile unavailable. Please retry.');}
      }
    }
    ctx.waitUntil(env.SERVERS.getByName(i.guild_id).respond(i).catch(report));
    return Response.json({type:5,data:{flags:64}});
  },
  async scheduled(event,env){
    if(!env.DISCORD_TOKEN)return;
    const config=settings(env);
    if(config)await env.SERVERS.getByName(config.guildId).poll(config.guildId);
  }
};
