import { createInterface } from 'node:readline';
import { shiftProposal,freeSlots } from '../apps/desktop/ui/src/lib/revision-proposal.ts';

const str = {type:'string'};
const date = {...str,format:'date'};
const list = {type:'array',items:str,maxItems:100,minItems:1};
function tool(name:string,description:string,properties:Record<string,unknown>) {
  return {name,description,inputSchema:{type:'object',properties,required:Object.keys(properties),additionalProperties:false}};
}
const definitions = [
  tool('plan','Read active commitments for one day',{date}),
  tool('projects','Read the project catalog',{}),
  tool('capacity','Find gaps in saved plans between 09:00 and 17:00',{date}),
  tool('review','Read voluntary review totals and revision reasons',{start:date,end:date}),
  tool('search','Search saved journal, task and plan text',{query:str}),
  tool('propose_revision','Preview moving only selected IDs later, preserving other blocks',{date,ids:list,delay:{type:'integer',minimum:1,maximum:1439}}),
  tool('decompose','Preview a checklist from supplied steps',{label:str,steps:list}),
];

function day(value:unknown){
  if (typeof value !== 'string'|| !/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(value).toISOString().slice(0,10)!==value) throw new RangeError();
  return value;
}
type Args = Record<string,unknown>;
function strings(v:unknown): v is string[] {
  return Array.isArray(v) && v.length>0 && v.length<=100 && v.every(s=>typeof s==='string' && s.trim() && s.length<=256);
}
export function server(grants:string[],port=8000) {
  if (!Number.isInteger(port) || port<1 || port>65535) throw new RangeError();
  const tools=definitions.filter(t=>grants.includes(t.name));
  let ready=false;
  let initialized=false;
  let generation:string|undefined;
  async function local(path:string,body?:object) {
    const headers:Record<string,string> = {};
    if (generation) headers['x-deepblock-dataset-generation']=generation;
    if (body) headers['content-type']='application/json';
    const response=await fetch('http://127.0.0.1:'+port+path,{
      redirect:'error',headers,method:body?'POST':'GET',body:body && JSON.stringify(body),signal:AbortSignal.timeout(5000),
    });
    if (!response.ok || (generation && response.headers.get('x-deepblock-dataset-generation')!==generation)) throw new Error();
    return response.json();
  }
  async function call(name:string,args:Args) {
    const definition=tools.find(t=>t.name===name);
    if (!definition || Object.keys(args).length!==definition.inputSchema.required.length ||
        !definition.inputSchema.required.every(k=>Object.hasOwn(args,k))) throw new Error();
    if (name==='decompose' && typeof args.label==='string' && strings(args.steps)) {
      return {proposal:true,label:args.label,steps:args.steps.map(label=>({label,done:false}))};
    }
    generation ??= (await local('/storage/status')).generation;
    if (!generation) throw new Error();
    if (name==='projects') return (await local('/context')).projects;
    if (name==='review') return local('/review/range?start='+day(args.start)+'&end='+day(args.end));
    if (name==='search' && typeof args.query==='string') return local('/search',{query:args.query});
    const plan=await local('/plan/'+day(args.date));
    const revision=plan.revisions.at(-1);
    const blocks:Parameters<typeof shiftProposal>[0]=revision.blocks.map(({id,start,duration,status,label}:Parameters<typeof shiftProposal>[0][number])=>({id,start,duration,status,label}));
    if (name==='plan') return {revision:revision.id,blocks};
    if (name==='capacity') return freeSlots(blocks,540,1020);
    if (name==='propose_revision' && strings(args.ids) && typeof args.delay==='number') {
      const changes=shiftProposal(blocks,args.ids,args.delay);
      if (changes) return {proposal:true,date:args.date,base:revision.id,changes};
    }
    throw new Error();
  }
  return async (input:string) => {
    let request;
    try { request=JSON.parse(input); } catch { return {jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}; }
    const {id,method,params}=request??{};
    const response={jsonrpc:'2.0',id:id??null};
    const error=(code:number,message:string)=>({...response,error:{code,message}});
    if (request?.jsonrpc!=='2.0' || typeof method!=='string') return error(-32600,'Invalid request');
    if (id===undefined) {
      if (initialized && method==='notifications/initialized') ready=true;
      return;
    }
    if (method==='initialize') {
      initialized=true;
      return {...response,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'deepblock',version:'0.1.0'}}};
    }
    if (method==='ping') return {...response,result:{}};
    if (!ready) return error(-32002,'Initialize first');
    if (method==='tools/list') return {...response,result:{tools}};
    if (method!=='tools/call') return error(-32601,'Unknown method');
    try {
      const data=await call(params.name,params.arguments??{});
      return {...response,result:{content:[{type:'text',text:JSON.stringify(data)}]}};
    } catch {
      return {...response,result:{isError:true,content:[{type:'text',text:'Tool unavailable, denied, or no valid proposal'}]}};
    }
  };
}
if (import.meta.main) {
  const receive=server((process.env.DEEPBLOCK_TOOLS??'').split(','),Number(process.env.DEEPBLOCK_SERVER_PORT??8000));
  for await (const line of createInterface({input:process.stdin})) {
    const reply=await receive(line);
    if (reply) process.stdout.write(JSON.stringify(reply)+'\n');
  }
}
