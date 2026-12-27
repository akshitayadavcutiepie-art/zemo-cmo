export function gemini(key,request=fetch){
  return {async run(_model,{messages,max_tokens=450}){
    if(!key)throw Error('Gemini secret missing');
    const [system,...turns]=messages;
    const endpoint='https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent';
    const response=await request(endpoint,{
      method:'POST',headers:{'Content-Type':'application/json','x-goog-api-key':key},
      body:JSON.stringify({systemInstruction:{parts:[{text:system.content}]},
        contents:turns.map(m=>({role:m.role==='assistant'?'model':'user',parts:[{text:m.content}]})),
        generationConfig:{maxOutputTokens:max_tokens,temperature:0.65}}),
      signal:AbortSignal.timeout(18000)
    });
    if(!response.ok)throw Object.assign(Error('Gemini request failed'),{status:response.status});
    const data=await response.json();
    const content=(data.candidates?.[0]?.content?.parts||[]).filter(p=>typeof p.text==='string'&&!p.thought).map(p=>p.text).join('\n');
    return {choices:[{message:{content:content||'I could not generate a reply. Please try again.'}}]};
  }};
}
