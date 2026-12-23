import { test } from 'node:test';
import assert from 'node:assert/strict';
import { server } from '../deepblock-mcp.ts';
import { shiftProposal,freeSlots } from '../../apps/desktop/ui/src/lib/revision-proposal.ts';

test('capabilities require explicit grants after initialization',async()=>{
  const receive=server(['decompose']);
  const send=async(method:string,params={},id:number|null=1)=>JSON.parse(JSON.stringify(await receive(JSON.stringify({jsonrpc:'2.0',id:id??undefined,method,params}))??null));
  assert.ok((await send('tools/list')).error);
  await send('initialize');
  await send('notifications/initialized',{},null);
  assert.equal((await send('tools/list')).result.tools.length,1);
  assert.equal((await send('tools/call',{name:'plan'})).result.isError,true);
  const proposal=await send('tools/call',{name:'decompose',arguments:{label:'Plan',steps:['Choose']}});
  assert.equal(JSON.parse(proposal.result.content[0].text).steps[0].done,false);
});

test('delay preview protects personal time and refuses overflow',()=>{
  const work={id:'a',label:'Plan',start:'15:00',duration:60,status:'confirmed'};
  const gym={...work,id:'b',label:'Gym',start:'16:00'};
  assert.deepEqual(freeSlots([work,gym],840,1020),[{start:'14:00',duration:60}]);
  assert.equal(shiftProposal([work,gym],['a'],50)?.[0].start,'17:00');
  assert.equal(shiftProposal([work,gym],['a'],600),null);
  assert.equal(work.start,'15:00');
});
