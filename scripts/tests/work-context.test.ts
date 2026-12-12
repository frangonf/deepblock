import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { match, publish } from '../work-context.ts';

test('allowlisted branch selection and minimized local payload', () => {
  const rule = {root:'/personal',branch:'design',alias:'journal'};
  assert.equal(match([rule],'/personal','design'),'journal');
  assert.equal(match([rule],'/personal','main'),undefined);
  assert.equal(match([rule,rule],'/personal','design'),undefined);
  const dir = mkdtempSync(join(tmpdir(),'deepblock-hint-'));
  try {
    publish({source:'ssh',app:'kitty',surface:'pane1',alias:rule.alias},dir);
    const data = readFileSync(join(dir,'context.json'),'utf8');
    assert.equal(JSON.parse(data).alias,'journal');
    assert.doesNotMatch(data,/personal|design/);
    assert.throws(()=>publish({source:'ssh',app:'kitty',surface:'pane2',alias:'a/b'},dir));
  } finally { rmSync(dir,{recursive:true}); }
});
