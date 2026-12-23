import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { clearHint, match, publish } from '../work-context.ts';

test('allowlisted branch selection and minimized local payload', () => {
  const rule = {root:'/personal',branch:'design',alias:'journal'};
  assert.equal(match([rule],'/personal','design'),'journal');
  assert.equal(match([rule],'/personal','main'),undefined);
  assert.equal(match([rule,rule],'/personal','design'),undefined);
  const dir = mkdtempSync(join(tmpdir(),'deepblock-hint-'));
  try {
    publish({source:'ssh',app:'kitty',surface:'pane1',alias:rule.alias},dir);
    const data = readFileSync(join(dir,'context-ssh.json'),'utf8');
    assert.equal(JSON.parse(data).alias,'journal');
    assert.doesNotMatch(data,/personal|design/);
    assert.throws(()=>publish({source:'ssh',app:'kitty',surface:'pane2',alias:'a/b'},dir));
  } finally { rmSync(dir,{recursive:true}); }
});

test('producers cannot overwrite or clear a hint from another source', () => {
  const dir = mkdtempSync(join(tmpdir(),'deepblock-hint-'));
  const alias = (source:string) => JSON.parse(readFileSync(join(dir,`context-${source}.json`),'utf8')).alias;
  try {
    clearHint(dir,'tmux');
    publish({source:'browser',app:'Chromium',surface:'reference',alias:'client'},dir);
    publish({source:'tmux',app:'kitty',surface:'pane1',alias:'journal'},dir);
    assert.equal(alias('browser'),'client');
    assert.equal(alias('tmux'),'journal');
    clearHint(dir,'tmux');
    assert.ok(!existsSync(join(dir,'context-tmux.json')));
    assert.equal(alias('browser'),'client');
    // @ts-expect-error Untyped integrations must not choose arbitrary file names.
    assert.throws(()=>publish({source:'../x',app:'kitty',surface:'pane1',alias:'journal'},dir),TypeError);
    assert.deepEqual(readdirSync(dir),['context-browser.json']);
  } finally { rmSync(dir,{recursive:true}); }
});
