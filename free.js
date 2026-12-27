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
    this.bot??=new Service(this.db,config,discord(this.env.DISCORD_TOKEN),this.env.AI);
    return this.bot;
  }
  async poll(id){
    const bot=this.service(id);
    for(const task of [()=>bot.register(settings(this.env).application.id),()=>bot.advance(),()=>bot.maintenance()]){
      try{await task();}catch(e){report(e);}
    }
  }
  status(){
    const round=JSON.parse(this.db.get('SELECT data FROM election WHERE singleton=1')?.data??'null');
    if(!round)return {phase:'waiting'};
    const {phase,entryEnd,end,next}=round;
    return {phase,entryEnd,end,next};
  }
  async respond(i){
    const bot=this.service(i.guild_id);
    const seen='interaction-'+i.id;
    if(bot.read(seen))return;
    bot.mark(seen,Date.now());
    this.db.run("DELETE FROM marks WHERE key LIKE 'interaction-%' AND CAST(value AS INTEGER)<?",Date.now()-600000);
    let content;
    try{content=await bot.interact(i);}
    catch(e){report(e);content='Zemo could not finish that request. Check channel access and role order.';}
    await bot.api('/webhooks/'+settings(this.env).application.id+'/'+i.token+'/messages/@original','PATCH',{content,allowed_mentions:{parse:[]}});
  }
}
export default {
  async fetch(request,env,ctx){
    const path=new URL(request.url).pathname;
    const plasma=settings(env);
    if(path==='/' && request.method==='GET'){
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
    ctx.waitUntil(env.SERVERS.getByName(i.guild_id).respond(i).catch(report));
    return Response.json({type:5,data:{flags:64}});
  },
  async scheduled(event,env){
    if(!env.DISCORD_TOKEN)return;
    const config=settings(env);
    if(config)await env.SERVERS.getByName(config.guildId).poll(config.guildId);
  }
};
