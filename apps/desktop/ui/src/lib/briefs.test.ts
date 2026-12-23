import { expect,test } from 'vitest';
import { definePlugin,parsePlugin,prepare } from './briefs';

const rule={when:{contains:'Review',project:'p'},reminder:'Collect changes',resources:['https://example.test/guide']};
const file=JSON.stringify({name:'Reviews',version:1,rules:[rule]});

test('matches require the intended project and text together',()=>{
  const plugin=definePlugin(parsePlugin(file));
  const block={label:'Code review',type:'focus',metadata:{project_id:'p'}};
  expect(prepare(plugin,block)).toEqual([rule]);
  expect(prepare(plugin,{...block,metadata:{}})).toEqual([]);
  expect(prepare(plugin,{...block,label:'Lunch'})).toEqual([]);
});

test('rejects executable or ambiguous rules and unsafe destinations',()=>{
  for (const extra of [{when:{}},{command:'launch'},{search:''},{resources:['https://user@example.test']},
    {resources:['data:text/html,test']},{resources:['http://example.test']},{resources:['file:///tmp/file']}]) {
    expect(()=>parsePlugin(JSON.stringify({version:1,name:'Reviews',rules:[{...rule,...extra}]}))).toThrow();
  }
  expect(()=>parsePlugin(' '.repeat(33000))).toThrow();
});
