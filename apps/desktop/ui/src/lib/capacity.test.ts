import { expect, test } from 'vitest';
import { availability } from './capacity';
import { readCalendar } from './feed';

test('capacity merges overlaps, protects edges and treats all-day events conservatively', () => {
  const block = {start:'08:30',duration:60};
  const event = {date:'2050-01-01',start:555,duration:60,label:'Meet'};
  expect(availability([block],[event],540,660)).toEqual({conflict:true,minutes:45,gaps:[{start:615,duration:45}]});
  expect(availability([],[{...event,start:null}],540,660).minutes).toBe(0);
  expect(availability([],[],660,540).gaps).toEqual([]);
});
test('feed requests reject plaintext or embedded credentials before fetching', async () => {
  for (const address of ['http://example.test/a','webcal://user@example.test/a']) {
    await expect(readCalendar(address, new AbortController().signal)).rejects.toThrow();
  }
});
