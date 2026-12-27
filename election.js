import {createHash} from 'node:crypto';
import {requireThat as check} from './policy.js';

export function renderRound(round,mention) {
  const {id,phase,candidates,entryEnd,end}=round;
  const stamp=ms=>'<t:'+Math.floor(ms/1000)+':F>';
  const ping=mention && phase==='voting';
  const payload={allowedMentions:{parse:ping?['everyone']:[]},components:[]};
  if(phase==='signup') {
    payload.content='**Server election • Global round**\nWant to stand for election? Run /register to enter! Your candidacy will be public. Up to 25 candidates.\nEntries close '+stamp(entryEnd)+'.';
    payload.components=[{type:1,components:[{type:2,label:'Enter the global round',style:1,custom_id:'enter:'+id}]}];
  } else if(phase==='voting') {
    payload.content=(ping?'@everyone ':'')+'**Server election • Voting is open**\nOne private, final vote per Discord account. Voting closes '+stamp(end)+'.\n'+
      candidates.map((x,i)=>(i+1)+'. <@'+x.id+'>').join('\n');
    payload.components=[{type:1,components:[{type:3,custom_id:'vote:'+id,placeholder:'Select your candidate • final vote',
      min_values:1,max_values:1,options:candidates.map((x,i)=>({label:(i+1)+'. '+x.name,value:x.id,description:'Discord ID '+x.id}))}]}];
  } else {
    const outcome=round.winner?'Congratulations, <@'+round.winner+'>! You won the global round.':
      round.result==='tie'?'The result is a tie. No winner was selected.':'No votes were recorded. No winner this round.';
    payload.content='**Server election • Results**\n'+outcome+(round.runner?' Runner-up <@'+round.runner+'>.':'')+'\n'+candidates.map(x=>'<@'+x.id+'> • '+x.votes+' votes').join('\n');
  }
  return payload;
}
