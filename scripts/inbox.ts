// Standalone opt-in courier. It has no connection to the planning API.
import {createServer} from 'node:http';
import {randomUUID,timingSafeEqual} from 'node:crypto';
import {mkdirSync,writeFileSync,readFileSync,readdirSync,lstatSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';

const validId=/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const limit=16384;
function envelope(body:string){
  const value=JSON.parse(body);
  const bytes=(s:unknown)=>typeof s==='string' && /^[A-Za-z0-9+/]+={0,2}$/.test(s)?Buffer.from(s,'base64').length:0;
  if(value.version!==1 || value.kind!=='capture' || bytes(value.salt)!==16 ||
     bytes(value.iv)!==12 || bytes(value.payload)<16) throw new TypeError();
  return JSON.stringify({version:1,kind:'capture',salt:value.salt,iv:value.iv,payload:value.payload});
}

export function inbox(directory:string,token:string,origins:string[]) {
  if(!directory || !/^[a-f0-9]{64}$/.test(token) || !origins.length ||
      origins.some(origin => {
        const url=new URL(origin);
        return url.origin!==origin || (url.protocol!=='https:' && !(url.protocol==='http:' && ['localhost','127.0.0.1'].includes(url.hostname)));
      })) throw new TypeError('Configure a private folder, a random 32-byte hex token and exact trusted origins');
  mkdirSync(directory,{recursive:true,mode:0o700});
  if(!lstatSync(directory).isDirectory()) throw new TypeError('Expected a dedicated directory');
  const expected=Buffer.from('Bearer '+token);
  return createServer({requestTimeout:10000,headersTimeout:5000}, async(req,res)=>{
    const send=(status:number,value?:unknown)=>{
      res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
      res.end(JSON.stringify(value));
    };
    const origin=req.headers.origin;
    if(origin && !origins.includes(origin)) return send(403);
    if(origin) {
      res.setHeader('Access-Control-Allow-Origin',origin);
      res.setHeader('Vary','Origin');
      res.setHeader('Access-Control-Allow-Headers','authorization,content-type');
      res.setHeader('Access-Control-Allow-Methods','GET,POST,DELETE');
    }
    if(req.method==='OPTIONS') return send(204);
    const supplied=Buffer.from(req.headers.authorization??'');
    if(supplied.length!==expected.length || !timingSafeEqual(supplied,expected)) return send(401);
    try {
      if(req.url==='/inbox' && req.method==='POST') {
        let body='';
        req.setEncoding('utf8');
        for await(const part of req) {
          body+=part;
          if(body.length>limit) return send(413);
        }
        const data=envelope(body);
        if(readdirSync(directory).filter(name=>validId.test(name)).length>=500) return send(507);
        const id=randomUUID();
        writeFileSync(join(directory,id),data,{flag:'wx',mode:0o600});
        return send(201,{id});
      }
      const remove=req.method==='DELETE' && req.url!=='/inbox';
      if(req.method!=='GET' && !remove) return send(405);
      if(req.url==='/inbox') return send(200,readdirSync(directory).filter(name=>validId.test(name)).slice(0,500));
      const id=req.url?.startsWith('/inbox/')?req.url.slice(7):'';
      if(!validId.test(id)) return send(404);
      const file=join(directory,id);
      const stat=lstatSync(file,{throwIfNoEntry:false});
      if(!stat?.isFile() || stat.size>limit) return send(404);
      if(remove) {
        unlinkSync(file);
        return send(204);
      }
      return send(200,JSON.parse(envelope(readFileSync(file,'utf8'))));
    } catch {return send(400);}
  });
}

if(import.meta.main) {
  inbox(process.env.DEEPBLOCK_INBOX_DIR??'',process.env.DEEPBLOCK_INBOX_TOKEN??'',
    (process.env.DEEPBLOCK_INBOX_ORIGINS??'').split(',')).listen(8021,'127.0.0.1');
}
