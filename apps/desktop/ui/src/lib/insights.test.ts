import {test, expect} from 'vitest';
import {insights} from './insights';

test('counts moves, preserves zero reports and needs three reports for a median',()=>{
  const entry={id:'a',start:'09:00',type:'focus' as const,duration:40,actual_duration:null,status:'confirmed' as const,metadata:{project_id:'p'}};
  const day=(actual_duration:number|null)=>({revisions:[
    {blocks:[entry,{...entry,id:'b'}]},
    {blocks:[{...entry,start:'10:00',actual_duration}]},
  ]});
  expect(insights([day(0),day(null),day(80)]).categories[0].factor).toBeNull();
  const result=insights([day(0),day(null),day(80),day(60)]);
  expect(result.categories[0]).toMatchObject({factor:1.5,count:3});
  expect(result.allocation).toEqual([['p',160]]);
  expect([result.moved,result.dropped,result.daysPlanned]).toEqual([4,4,4]);
});
