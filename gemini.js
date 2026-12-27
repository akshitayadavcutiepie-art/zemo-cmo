const url='https://generativelanguage.googleapis.com/v1beta/models';
const legacy='gemini-2.5-flash';
export function gemini(key,request=fetch){
 const headers={'Content-Type':'application/json','x-goog-api-key':key.trim()};
 let chosen;
 async function call(path,init,signal){
  const r=await request(url+(path.startsWith("?")?"":"/")+path,{...init,headers,signal,redirect:'manual'});
  const data=await r.json().catch(()=>({}));
  if(!r.ok){
   const reason=data.error?.details?.find(x=>x.reason)?.reason||data.error?.status;
   throw Object.assign(Error('Gemini request failed'),{status:r.status,reason:/^[A-Z_]{2,60}$/.test(reason)?reason:'HTTP_ERROR'});
  }
  return data;
 }
 async function generate(model,messages,limit,signal){
  const [system,user]=messages;
  const data=await call(model+':generateContent',{method:'POST',body:JSON.stringify({
   systemInstruction:{parts:[{text:system.content}]},contents:[{role:'user',parts:[{text:user.content}]}],
   generationConfig:{maxOutputTokens:limit,temperature:0.65,...(model.startsWith('gemini-2.5')?{thinkingConfig:{thinkingBudget:0}}:{})}
  })},signal);
  const content=data.candidates?.[0]?.content?.parts?.filter(x=>!x.thought&&x.text).map(x=>x.text).join('\n').trim();
  if(!content)throw Object.assign(Error('Empty Gemini reply'),{reason:data.candidates?.[0]?.finishReason||'EMPTY'});
  return {choices:[{message:{content}}]};
 }
 return {async run(_, {messages,max_tokens=650}){
  const signal=AbortSignal.timeout(10500);
  if(!chosen){
   const list=await call('?pageSize=1000',{},signal);
   const names=list.models?.filter(m=>m.supportedGenerationMethods?.includes('generateContent')).map(m=>m.name.slice(7))||[];
   chosen=names.filter(n=>/^gemini-\d+(\.\d+)?-flash-lite$/.test(n)).sort((a,b)=>parseFloat(b.slice(7))-parseFloat(a.slice(7)))[0]||'gemini-flash-lite-latest';
  }
  try{return await generate(chosen,messages,max_tokens,signal);}
  catch(e){
   if(![403,404].includes(e.status)||chosen===legacy)throw e;
   chosen=legacy;
   return generate(chosen,messages,max_tokens,signal);
  }
 },modelName:()=>chosen};
}
export async function checkGemini(bot,key){
 const mark='gemini-probe-v2';
 if(bot.read(mark))return;
 bot.mark(mark,Date.now());
 if(!key){console.error('Gemini probe missing secret');return;}
 try{
  const result=await bot.ai.run(null,{messages:[{content:'Reply briefly.'},{content:'Say hello in Hinglish.'}],max_tokens:256});
  console.log('Gemini probe',bot.ai.modelName(),result.choices[0].message.content.length,bot.c.ai.enabled);
 }catch(e){console.error('Gemini probe failed',e.status||0,e.reason||e.name);}
}
