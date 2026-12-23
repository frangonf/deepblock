import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {activeSurface,readEditor,receive} from '../editor-context.ts';

test('same terminal can switch owners by pane, remote gaps invalidate context',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'editor-'));
  const now=Date.now()-50;
  const file=join(directory,'context-nvim.json');
  const signal=()=>existsSync(file)?JSON.parse(readFileSync(file,'utf8')):null;
  const packet=(surface:string,alias:string,at:number)=>JSON.stringify({surface,alias,at})+'\n';
  try {
    assert.equal(activeSurface('%1 nvim\n%2 nvim\n'),null);
    assert.equal(activeSurface('%1 ssh\n'),null);
    writeFileSync(join(directory,'pane1.json'),JSON.stringify({alias:'home',at:now}));
    assert.equal(readEditor(directory,activeSurface('%1 nvim\n'))?.alias,'home');
    assert.equal(readEditor(directory,'pane1',now+11000),null);
    assert.equal(readEditor(directory,'../pane1'),null);
    async function* input() {
      const first=packet('pane1','home',now);
      yield first.slice(0,12);
      assert.equal(signal(),null);
      yield first.slice(12);
      assert.equal(signal().alias,'home');
      yield packet('pane2','office',now+5);
      assert.deepEqual(signal(),{surface:'pane2',source:'nvim',app:'kitty',alias:'office',at:now+5});
      yield packet('pane1','home',now);
      assert.equal(signal(),null);
      yield packet('pane3','unapproved',now+10);
      assert.equal(signal(),null);
      yield packet('pane2','office',now+20);
      assert.equal(signal().alias,'office');
    }
    await receive(input(),directory,'kitty',['home','office']);
    assert.equal(signal(),null);
  } finally {rmSync(directory,{recursive:true});}
});
