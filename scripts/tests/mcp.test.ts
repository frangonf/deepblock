import { test, type TestContext } from 'node:test';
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

const date = '2099-03-15';
const args = { date, ids: ['a', 'b'], delay: 30 };
const grants = ['prepare_revision', 'apply_revision'];
const generation = 'x-deepblock-dataset-generation';
const headers = { [generation]: 'dataset' };
const base = {
  id: 'B', created_at: '2099-03-13T10:00:00', reason: 'private reason',
  blocks: [
    { id: 'a', label: 'Draft', start: '09:00', duration: 30, status: 'proposed', metadata: { private: 'do not expose' } },
    { id: 'b', label: 'Edit', start: '09:30', duration: 30, status: 'confirmed', metadata: { fixed_time: false } },
    { id: 'c', label: 'Meeting', start: '10:00', duration: 30, status: 'confirmed', metadata: {} },
    { id: 'd', label: 'Break', start: '14:00', duration: 30, status: 'proposed', metadata: { fixed_time: true } },
  ],
};

async function client(allowed: string[]) {
  const receive = server(allowed);
  const send = async (method: string, params = {}, id: number | null = 1) =>
    JSON.parse(JSON.stringify(await receive(JSON.stringify({ jsonrpc: '2.0', id: id ?? undefined, method, params })) ?? null));
  await send('initialize');
  await send('notifications/initialized', {}, null);
  const names = (await send('tools/list')).result.tools.map((tool: {name: string}) => tool.name);
  async function call(name: string, inputs: object, failure?: RegExp) {
    const { result } = await send('tools/call', { name, arguments: inputs });
    const text = result.content[0].text;
    if (failure) {
      assert.equal(result.isError, true);
      assert.match(text, failure);
    } else {
      assert.ifError(result.isError);
      return JSON.parse(text);
    }
  }
  return { names, call };
}

function backend(t: TestContext) {
  const state = {
    requests: 0,
    capabilities: ['replan_receipts', 'agent_attribution'],
    generation: 'dataset',
    behavior: 'accepted',
    blocks: structuredClone(base.blocks),
    writes: [] as string[],
  };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    state.requests++;
    assert.equal(init.redirect, 'error');
    const origin = 'http://127.0.0.1:8000';
    if (url === origin + '/storage/status') return Response.json({ generation: state.generation, capabilities: state.capabilities });
    assert.equal(new Headers(init.headers).get(generation), 'dataset');
    if (url === origin + '/plan/' + date + '?active=true') {
      return Response.json({ date, revisions: [{ ...base, blocks: state.blocks }] }, { headers });
    }
    assert.equal(url, origin + '/plan/replan?date=' + date + '&active=true');
    assert.equal(init.method, 'POST');
    const body = String(init.body);
    state.writes.push(body);
    const { submission_id, agent } = JSON.parse(body);
    if (state.behavior === 'disconnect') throw new Error('private data');
    if (state.behavior === 'conflict') return new Response('private data', { status: 409 });
    const reply = new Headers(headers);
    if (state.behavior !== 'missing') reply.set('x-deepblock-replayed', String(state.writes.length > 1));
    return Response.json({ date, revisions: [{ id: 'C' }], change_log: [{ details: { submission_id, agent } }] }, { headers: reply });
  });
  return state;
}

test('saving requires both grants and a token from the same adapter', async t => {
  const state = backend(t);
  for (const allowed of [[], ['propose_revision'], ['prepare_revision'], ['apply_revision']]) {
    const { names, call } = await client(allowed);
    assert.ok(!names.includes('apply_revision'));
    await call('apply_revision', { token: 'guessed' }, /denied/);
  }
  assert.equal(state.requests, 0);
  const { call } = await client([...grants, 'propose_revision']);
  const preview = await call('propose_revision', args);
  assert.ok(!('token' in preview));
  const first = await call('prepare_revision', args);
  const next = await call('prepare_revision', args);
  assert.notEqual(first.submission_id, next.submission_id);
  await call('apply_revision', { token: first.token }, /superseded/);
  await call('apply_revision', { token: next.token, operations: [] }, /denied/);
  await (await client(grants)).call('apply_revision', { token: next.token }, /Unknown/);
  assert.equal(state.writes.length, 0);
});

test('apply submits the exact base and only reviewed start changes, moving later blocks first', async t => {
  const state = backend(t);
  const { call } = await client(grants);
  const preview = await call('prepare_revision', args);
  assert.deepEqual(preview.changes.map(({ start }: { start: string }) => start), ['09:30', '10:30']);
  assert.doesNotMatch(JSON.stringify(preview), /private/);
  assert.equal(state.writes.length, 0);
  const apply = { token: preview.token };
  const receipt = await call('apply_revision', apply);
  assert.deepEqual(receipt, { date, agent: 'deepblock-mcp', active_revision: 'C', submission_id: preview.submission_id, replayed: false });
  assert.deepEqual(JSON.parse(state.writes[0]), {
    base_revision: base, reason: 'Delay selected blocks', agent: 'deepblock-mcp', submission_id: preview.submission_id,
    copy_mode: 'all', operations: [
      { op: 'update', block_id: 'b', start: '10:30' },
      { op: 'update', block_id: 'a', start: '09:30' },
    ],
  });
  assert.deepEqual(await call('apply_revision', apply), { ...receipt, replayed: true });
  assert.equal(state.writes[0], state.writes[1]);
});

test('invalid selections, fixed time and collisions beyond midnight cannot create save tokens', async t => {
  const state = backend(t);
  const { call } = await client(grants);
  for (const id of ['c', 'd']) await call('prepare_revision', { ...args, ids: [id] }, /fixed/);
  await call('prepare_revision', { ...args, delay: 1439 }, /fits/);
  await call('prepare_revision', { ...args, ids: ['a', 'a'] }, /flexible/);
  state.blocks[0].start = '23:00';
  state.blocks[2].start = '23:30';
  await call('prepare_revision', { ...args, ids: ['a'] }, /fits/);
  assert.equal(state.writes.length, 0);
});

test('older servers, changed datasets and stale bases fail closed', async t => {
  const state = backend(t);
  const { call } = await client(grants);
  const { token } = await call('prepare_revision', args);
  state.generation = 'replacement';
  await call('apply_revision', { token }, /Dataset changed/);
  state.generation = 'dataset';
  state.capabilities = ['replan_receipts'];
  await call('apply_revision', { token }, /Update the backend/);
  state.capabilities = ['agent_attribution'];
  await call('prepare_revision', args, /Update the backend/);
  assert.equal(state.writes.length, 0);
  state.capabilities.push('replan_receipts');
  state.behavior = 'conflict';
  await call('apply_revision', { token }, /Save conflict/);
  assert.equal(state.writes.length, 1);
});

test('uncertain saves keep the same retry identity and never leak backend errors', async t => {
  const state = backend(t);
  const { call } = await client(grants);
  const { token } = await call('prepare_revision', args);
  for (const behavior of ['disconnect', 'missing']) {
    state.behavior = behavior;
    await call('apply_revision', { token }, /^Save result unknown.*same token/);
  }
  state.behavior = 'accepted';
  assert.equal((await call('apply_revision', { token })).replayed, true);
  assert.equal(new Set(state.writes).size, 1);
});

test('submission grant sends a proposal without exposing task details or granting approval', async t => {
  const calls: string[] = [];
  const task = { id: 'one', label: 'Write', status: 'todo', details: { estimate: 45, steps: ['private'] } };
  const submission = {
    task_id: 'one', submission_id: 'unique', first: date, last: date, sessions: [{ date, start: '11:00', duration: 45 }],
  };
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    calls.push(path);
    if (path === '/storage/status') return Response.json({ generation: 'dataset', capabilities: ['session_proposals'] });
    assert.equal(new Headers(init.headers).get(generation), 'dataset');
    if (path === '/backlog') return Response.json([task], { headers });
    assert.equal(path, '/plan/proposals');
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(String(init.body)), {
      task, agent: 'deepblock-mcp', first: date, last: date, submission_id: 'unique', sessions: submission.sessions,
    });
    return Response.json({ id: 'pending-id', status: 'pending', proposal: { task, submission_id: submission.submission_id } }, { headers });
  });
  const reader = await client(['tasks']);
  assert.deepEqual(await reader.call('tasks', {}), [{ id: 'one', label: 'Write', status: 'todo', estimate: 45 }]);
  await reader.call('submit_sessions', submission, /denied/);
  const writer = await client(['submit_sessions']);
  assert.deepEqual(writer.names, ['submit_sessions']);
  await writer.call('tasks', {}, /denied/);
  await writer.call('apply_revision', { token: 'wrong' }, /denied/);
  await writer.call('submit_sessions', { ...submission, mode: 'commit' }, /denied/);
  assert.deepEqual(await writer.call('submit_sessions', submission), { id: 'pending-id', status: 'pending', submission_id: 'unique' });
  assert.deepEqual(calls, ['/storage/status', '/backlog', '/storage/status', '/backlog', '/plan/proposals']);
});

test('proposal submission distinguishes rejection from a lost reply and preserves retry identity', async t => {
  const writes: string[] = [];
  let outcome = 'lost';
  t.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === '/storage/status') return Response.json({ generation: 'dataset', capabilities: ['session_proposals'] });
    if (path === '/backlog') return Response.json([{ id: 'one', label: 'private' }], { headers });
    assert.equal(path, '/plan/proposals');
    writes.push(String(init.body));
    if (outcome === 'lost') throw new Error('private');
    if (outcome === 'error') return new Response('private', { status: 500 });
    if (outcome === 'conflict') return new Response('private', { status: 409 });
    if (outcome === 'invalid') return new Response('private', { status: 400 });
    const proposal = { submission_id: outcome === 'mismatch' ? 'other' : 'same' };
    return Response.json({ id: 'saved', status: 'approved', proposal }, { headers });
  });
  const { call } = await client(['submit_sessions']);
  const input = {
    task_id: 'one', submission_id: 'same', first: date, last: date, sessions: [{ date, start: '11:00', duration: 45 }],
  };
  for (outcome of ['lost', 'error', 'mismatch']) {
    await call('submit_sessions', input, /^Submission result unknown\. Retry submit_sessions with the same submission_id and arguments\.$/);
  }
  outcome = 'saved';
  assert.deepEqual(await call('submit_sessions', input), { id: 'saved', status: 'approved', submission_id: 'same' });
  assert.equal(writes.length, 4);
  assert.equal(new Set(writes).size, 1);
  outcome = 'conflict';
  await call('submit_sessions', input, /^Submission conflict\. Check the inbox/);
  outcome = 'invalid';
  await call('submit_sessions', input, /^Submission rejected\./);
});
