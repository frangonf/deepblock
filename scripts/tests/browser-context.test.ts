import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {endianness,tmpdir} from 'node:os';
import {join} from 'node:path';
import {rules,identify,start} from '../browser-worker.ts';
import {forward} from '../browser-host.ts';

const approved=rules([{prefix:'https://github.com/org/project',alias:'work'},
  {prefix:'https://gitlab.com/group/name',alias:'client'}]);
const tab={id:1,url:'https://github.com/org/project/pull/42?token=redacted'};

test('exact browser scope, minimized code host aliases and ambiguous matches',()=>{
  assert.deepEqual(identify(tab,approved),{source:'github',surface:'review',alias:'work'});
  assert.equal(identify({...tab,url:'https://gitlab.com/group/name/-/jobs/1'},approved)?.surface,'ci');
  assert.equal(identify({...tab,url:'https://github.com/org/project-other/pull/42'},approved),null);
  assert.equal(identify({...tab,incognito:true},approved),null);
  assert.equal(identify(tab,[...approved,...approved]),null);
  assert.throws(()=>rules([{prefix:'https://name@example.test',alias:'x'}]));
});

test('a click starts a time-limited context, navigation immediately stops it',()=>{
  let click:(value:typeof tab)=>void=()=>{};
  let navigate:(id:number,value:{url:string})=>void=()=>{};
  const posted:unknown[]=[];
  const event={addListener:()=>{}};
  let disconnected=false;
  start({
    action:{onClicked:{addListener:fn=>{click=fn;}},setBadgeText:()=>{}},
    tabs:{onActivated:event,onRemoved:event,onUpdated:{addListener:fn=>{navigate=fn;}}},
    windows:{onFocusChanged:event},
    runtime:{connectNative:()=>({postMessage:value=>posted.push(value),disconnect:()=>{disconnected=true;},onDisconnect:event})},
  },approved);
  assert.equal(posted.length,0);
  click(tab);
  navigate(tab.id,{url:'https://example.test'});
  assert.equal(posted.length,1);
  assert.equal(disconnected,true);
  assert.doesNotMatch(JSON.stringify(posted),/token|org\/project|redacted/);
});

test('framed native signals handle split messages and clear on disconnect',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'browser-signal-'));
  const file=join(dir,'context-github.json');
  const read=()=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null;
  const bytes=Buffer.from(JSON.stringify({...identify(tab,approved),at:Date.now()}));
  const size=Buffer.alloc(4);
  if(endianness()==='LE') size.writeUInt32LE(bytes.length);else size.writeUInt32BE(bytes.length);
  async function* frames(){
    yield size.subarray(0,2);
    yield size.subarray(2);
    assert.equal(read(),null);
    yield bytes;
    assert.equal(read().alias,'work');
    assert.equal(read().app,'Chromium');
  }
  try {
    await forward(frames(),'Chromium',dir);
    assert.equal(read(),null);
    await assert.rejects(forward((async function*(){yield Buffer.alloc(4,255);})(),'Chromium',dir));
  } finally {rmSync(dir,{recursive:true});}
});
