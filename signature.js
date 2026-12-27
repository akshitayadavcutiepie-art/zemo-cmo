const bytes=hex=>Uint8Array.from(hex.match(/../g),pair=>parseInt(pair,16));
export async function verifyDiscord(request,body,publicKey,now=Date.now()){
  const stamp=request.headers.get('x-signature-timestamp');
  const signature=request.headers.get('x-signature-ed25519');
  if(!/^\d{10}$/.test(stamp)||Math.abs(now-Number(stamp)*1000)>300000)return false;
  if(!/^[a-f0-9]{128}$/i.test(signature)||!/^[a-f0-9]{64}$/i.test(publicKey))return false;
  const key=await crypto.subtle.importKey('raw',bytes(publicKey),'Ed25519',false,['verify']);
  return crypto.subtle.verify('Ed25519',key,bytes(signature),new TextEncoder().encode(stamp+body));
}
