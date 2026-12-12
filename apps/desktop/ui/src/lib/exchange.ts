const encoder = new TextEncoder();
const limit = 10 * 1024 * 1024;
type Kind = 'capture'|'snapshot';
const header = (kind:Kind)=>encoder.encode('DeepBlock/1/'+kind);
function encode(data:Uint8Array) {
  let binary='';
  for(let i=0;i<data.length;i+=32768) binary+=String.fromCharCode(...data.subarray(i,i+32768));
  return btoa(binary);
}
const decode=(data:string)=>Uint8Array.from(atob(data),c=>c.charCodeAt(0));

async function key(secret:string,salt:Uint8Array<ArrayBuffer>) {
  if(secret.trim().length<16 || salt.length!==16) throw new RangeError();
  const base=await crypto.subtle.importKey('raw',encoder.encode(secret),'PBKDF2',false,['deriveKey']);
  return crypto.subtle.deriveKey({name:'PBKDF2',salt,hash:'SHA-256',iterations:600000},base,{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
}
export async function seal(kind:Kind,data:ArrayBuffer,secret:string) {
  if(data.byteLength>limit) throw new RangeError();
  const salt=crypto.getRandomValues(new Uint8Array(16));
  const iv=crypto.getRandomValues(new Uint8Array(12));
  const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:header(kind)},await key(secret,salt),data);
  return JSON.stringify({version:1,kind,salt:encode(salt),iv:encode(iv),payload:encode(new Uint8Array(ciphertext))});
}
export async function unseal(text:string,secret:string) {
  if (text.length>16*1024*1024) throw new RangeError();
  const box=JSON.parse(text);
  if(box.version!==1 || (box.kind!=='capture' && box.kind!=='snapshot') ||
     typeof box.payload!=='string' || box.iv?.length!==16 || box.salt?.length!==24) throw new TypeError();
  const iv=decode(box.iv);
  const bytes=decode(box.payload);
  if(iv.length!==12 || bytes.length>limit+16) throw new RangeError();
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:header(box.kind)},await key(secret,decode(box.salt)),bytes);
  if(box.kind==='snapshot') return {kind:'snapshot' as const,data};
  const {id,label}=JSON.parse(new TextDecoder().decode(data));
  if(typeof id!=='string'|| !/^[0-9a-f-]{36}$/.test(id) || typeof label!=='string' ||
      !label.trim() || encoder.encode(label).length>2048) throw new TypeError();
  return {kind:'capture' as const,id,label};
}
export function saveEnvelope(text:string) {
  const blob=new Blob([text],{type:'application/json'});
  const url=URL.createObjectURL(blob);
  const anchor=document.createElement('a');
  anchor.href=url;
  anchor.download='deepblock-'+crypto.randomUUID()+'.json';
  anchor.click();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
