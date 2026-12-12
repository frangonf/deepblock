import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomBytes} from 'node:crypto';
import {once} from 'node:events';
import {inbox} from '../inbox.ts';
import {seal,unseal} from '../../apps/desktop/ui/src/lib/exchange.ts';

test('a courier can replicate a capture without holding the passphrase',async()=>{
  const directory=mkdtempSync(join(tmpdir(),'deepblock-inbox-'));
  const token=randomBytes(32).toString('hex');
  const origin='https://example.test';
  const server=inbox(directory,token,[origin]);
  try {
    server.listen(0,'127.0.0.1');
    await once(server,'listening');
    const address=server.address();
    assert.ok(address && typeof address!=='string');
    const url='http://127.0.0.1:'+address.port+'/inbox';
    const headers={authorization:'Bearer '+token,origin};
    assert.equal((await fetch(url)).status,401);
    assert.equal((await fetch(url,{headers:{...headers,origin:'https://other.example.test'}})).status,403);
    assert.equal((await fetch(url,{headers,method:'POST',body:'plaintext'})).status,400);
    const secret='unique long fixture passphrase';
    const capture={id:crypto.randomUUID(),label:'Buy oranges'};
    const body=await seal('capture',new TextEncoder().encode(JSON.stringify(capture)).buffer,secret);
    const send=await fetch(url,{headers,method:'POST',body});
    assert.equal(send.status,201);
    const {id}=await send.json();
    assert.deepEqual(await (await fetch(url,{headers})).json(),[id]);
    const file=readFileSync(join(directory,id),'utf8');
    assert.ok(!file.includes(capture.label));
    const received=await (await fetch(url+'/'+id,{headers})).text();
    assert.deepEqual(await unseal(received,secret),{kind:'capture',...capture});
    await assert.rejects(unseal(received,secret+'x'));
  } finally {server.close();server.closeAllConnections();rmSync(directory,{recursive:true});}
});
