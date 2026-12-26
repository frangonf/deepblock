import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline';
import type { components } from '../apps/desktop/ui/src/lib/contract.d.ts';
import { todayString } from '../apps/desktop/ui/src/lib/local-date.ts';
import { shiftProposal, freeSlots } from '../apps/desktop/ui/src/lib/revision-proposal.ts';

const str = { type: 'string' };
const date = { ...str, format: 'date' };
const list = { type: 'array', items: str, maxItems: 100, minItems: 1 };
const delayInputs = { date, ids: list, delay: { type: 'integer', minimum: 1, maximum: 1439 } };
function tool(name: string, description: string, properties: Record<string, unknown>) {
  return { name, description, inputSchema: { type: 'object', properties, required: Object.keys(properties), additionalProperties: false } };
}
const session = {
  type: 'object', additionalProperties: false, required: ['date', 'start', 'duration'],
  properties: { date, start: { type: 'string', pattern: '^[0-2][0-9]:[0-5][0-9]$' }, duration: { type: 'integer', minimum: 15, maximum: 480 } },
};
const definitions = [
  tool('tasks', 'List task IDs, labels, status and estimates for planning', {}),
  tool('submit_sessions', 'Send suggested task sessions for human review. Keep the same submission ID on retry. Does not schedule anything.', {
    task_id: str, submission_id: { type: 'string', minLength: 1, maxLength: 64 }, first: date, last: date,
    sessions: { type: 'array', items: session, minItems: 1, maxItems: 31 },
  }),
  tool('plan', 'Read active commitments for one day', { date }),
  tool('projects', 'Read the project catalog', {}),
  tool('capacity', 'Find gaps in saved plans between 09:00 and 17:00', { date }),
  tool('review', 'Read voluntary review totals and revision reasons', { start: date, end: date }),
  tool('search', 'Search saved journal, task and plan text', { query: str }),
  tool('propose_revision', 'Preview moving only selected flexible blocks later', delayInputs),
  tool('decompose', 'Preview a checklist from supplied steps', { label: str, steps: list }),
  tool('prepare_revision', 'Preview a delay and replace the pending proposal. Review the exact times before applying.', delayInputs),
  tool('apply_revision', 'Save the reviewed delay using its token. Retry an uncertain result with the same token.', { token: str }),
];

type Args = Record<string, unknown>;
type DayPlan = components['schemas']['DayPlan'];
type Block = DayPlan['revisions'][number]['blocks'][number];
const agent = 'deepblock-mcp';
// Only expose our own messages, never raw backend errors or the request body.
class ToolError extends Error {}

function day(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || new Date(value).toISOString().slice(0, 10) !== value) throw new RangeError();
  return value;
}
function strings(v: unknown): v is string[] {
  return Array.isArray(v) && v.length > 0 && v.length <= 100 && v.every(s => typeof s === 'string' && s.trim() && s.length <= 256);
}

function commitment({ id, start, duration, status, label, metadata }: Block) {
  // Match Block::is_fixed, including an explicit opt-out on confirmed commitments.
  const fixed = status !== 'cancelled' && (typeof metadata.fixed_time === 'boolean' ? metadata.fixed_time : status === 'confirmed');
  return { id, start, duration, status, label, fixed };
}

function shift(blocks: ReturnType<typeof commitment>[], ids: string[], delay: number) {
  if (blocks.some(b => ids.includes(b.id) && b.fixed)) throw new ToolError('A selected block has a fixed time.');
  const changes = shiftProposal(blocks, ids, delay);
  if (!changes || new Set(ids).size !== ids.length) throw new ToolError('Select flexible blocks and a delay that fits in this day.');

  // The backend applies updates in sequence and ripples overlaps. Move later blocks
  // first and require an empty destination at each intermediate step.
  const working = blocks.map(b => ({ ...b }));
  const operations = changes.toReversed().map(({ id, start }) => {
    const block = working.find(b => b.id === id)!;
    const at = Number(start.slice(0, 2)) * 60 + Number(start.slice(3));
    const slots = freeSlots(working.filter(b => b !== block), at, at + block.duration);
    if (slots[0]?.duration !== block.duration) throw new ToolError('The delay would displace another block.');
    block.start = start;
    return { op: 'update' as const, block_id: id, start };
  });
  return { changes, operations };
}

type Pending = {
  token: string;
  date: string;
  body: components['schemas']['ReplanRequest'] & { agent: string; submission_id: string };
};

export function server(grants: string[], port = 8000) {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new RangeError();
  const tools = definitions.filter(t => grants.includes(t.name) && (t.name !== 'apply_revision' || grants.includes('prepare_revision')));
  let ready = false;
  let initialized = false;
  let generation: string | undefined;
  let pending: Pending | undefined;

  async function local(path: string, body?: object) {
    const headers: Record<string, string> = {};
    if (generation) headers['x-deepblock-dataset-generation'] = generation;
    if (body) headers['content-type'] = 'application/json';
    return fetch('http://127.0.0.1:' + port + path, {
      redirect: 'error', headers, method: body ? 'POST' : 'GET', body: body && JSON.stringify(body), signal: AbortSignal.timeout(5000),
    });
  }
  async function read(path: string, body?: object) {
    const response = await local(path, body);
    if (!response.ok || response.headers.get('x-deepblock-dataset-generation') !== generation) throw new ToolError('Read failed. Check the backend and restart if the dataset changed.');
    return response.json();
  }
  async function checkStorage(writing: boolean, submitting = false) {
    if (generation && !writing && !submitting) return;
    const response = await local('/storage/status');
    if (!response.ok) throw new ToolError('Cannot read storage status.');
    const status = await response.json();
    if (status.unavailable || !status.generation || (generation && generation !== status.generation)) {
      throw new ToolError('Dataset changed or unavailable. Check storage and restart the adapter.');
    }
    if (writing && (!Array.isArray(status.capabilities) || !['replan_receipts', 'agent_attribution'].every(c => status.capabilities.includes(c)))) {
      throw new ToolError('Update the backend to support save receipts and agent attribution.');
    }
    if (submitting && (!Array.isArray(status.capabilities) || !status.capabilities.includes('session_proposals'))) {
      throw new ToolError('Update the backend to support proposals.');
    }
    generation = status.generation;
  }
  async function submit(proposal: { submission_id: string }) {
    try {
      const response = await local('/plan/proposals', proposal);
      if (response.status === 409) throw new ToolError('Submission conflict. Check the inbox and saved plans before submitting another suggestion.');
      if (response.status >= 400 && response.status < 500) throw new ToolError('Submission rejected. Check the task and proposed sessions.');
      if (!response.ok || response.headers.get('x-deepblock-dataset-generation') !== generation) throw new Error();
      const { id, status, proposal: saved } = await response.json();
      if (typeof id !== 'string' || !id || saved?.submission_id !== proposal.submission_id ||
          !['pending', 'approved', 'rejected', 'expired'].includes(status)) throw new Error();
      return { id, status, submission_id: proposal.submission_id };
    } catch (error) {
      if (error instanceof ToolError) throw error;
      throw new ToolError('Submission result unknown. Retry submit_sessions with the same submission_id and arguments.');
    }
  }
  async function apply({ date, body }: Pending) {
    if (date < todayString()) throw new ToolError('Past days are read-only.');
    await checkStorage(true);
    try {
      const response = await local('/plan/replan?date=' + date + '&active=true', body);
      if (response.status === 409) throw new ToolError('Save conflict. Check the current plan and prepare a new proposal.');
      if (response.status >= 400 && response.status < 500) throw new ToolError('Save rejected. Check the current plan.');
      const flag = response.headers.get('x-deepblock-replayed');
      if (!response.ok || response.headers.get('x-deepblock-dataset-generation') !== generation || (flag !== 'true' && flag !== 'false')) throw new Error();
      const plan: DayPlan = await response.json();
      const revision = plan.revisions.at(-1);
      if (plan.date !== date || !revision || !plan.change_log.some(e => e.details.submission_id === body.submission_id && e.details.agent === agent)) throw new Error();
      return { date, submission_id: body.submission_id, replayed: flag === 'true', active_revision: revision.id, agent };
    } catch (error) {
      if (error instanceof ToolError) throw error;
      throw new ToolError('Save result unknown. Retry apply_revision with the same token before preparing another change.');
    }
  }

  async function call(name: string, args: Args) {
    const definition = tools.find(t => t.name === name);
    if (!definition || Object.keys(args).length !== definition.inputSchema.required.length ||
        !definition.inputSchema.required.every(k => Object.hasOwn(args, k))) throw new Error();
    if (name === 'decompose' && typeof args.label === 'string' && strings(args.steps)) {
      return { proposal: true, label: args.label, steps: args.steps.map(label => ({ label, done: false })) };
    }
    if (name === 'apply_revision') {
      if (!pending || args.token !== pending.token) throw new ToolError('Unknown or superseded proposal token.');
      return apply(pending);
    }

    await checkStorage(name === 'prepare_revision', name === 'submit_sessions');
    if (name === 'tasks' || name === 'submit_sessions') {
      type Task = { id: string; label: string; status: string; details?: {estimate?: number} };
      const tasks: Task[] = await read('/backlog');
      if (name === 'tasks') return tasks.map(({ id, label, status, details }) => ({ id, label, status, estimate: details?.estimate }));
      const task = tasks.find(item => item.id === args.task_id);
      const { submission_id, sessions } = args;
      if (!task || typeof submission_id !== 'string' || !submission_id.trim() || submission_id.length > 64 ||
          !Array.isArray(sessions) || sessions.length === 0 || sessions.length > 31) throw new Error();
      const proposal = { task, agent, submission_id, sessions, first: day(args.first), last: day(args.last) };
      // The inbox endpoint validates slots and never accepts a commit flag.
      return submit(proposal);
    }
    if (name === 'projects') return (await read('/context')).projects;
    if (name === 'review') return read('/review/range?start=' + day(args.start) + '&end=' + day(args.end));
    if (name === 'search' && typeof args.query === 'string') return read('/search', { query: args.query });
    const date = day(args.date);
    const plan: DayPlan = await read('/plan/' + date + '?active=true');
    const revision = plan.revisions.at(-1);
    if (plan.date !== date || !revision) throw new Error();
    const blocks = revision.blocks.map(commitment);
    if (name === 'plan') return { revision: revision.id, blocks };
    if (name === 'capacity') return freeSlots(blocks, 540, 1020);
    if ((name === 'propose_revision' || name === 'prepare_revision') && strings(args.ids) && typeof args.delay === 'number') {
      const { changes, operations } = shift(blocks, args.ids, args.delay);
      const proposal = { proposal: true, date, base: revision.id, changes };
      if (name === 'propose_revision') return proposal;
      if (date < todayString()) throw new ToolError('Past days are read-only.');
      const submission_id = randomUUID();
      pending = {
        token: randomUUID(), date,
        body: { base_revision: revision, operations, copy_mode: 'all', submission_id, agent, reason: 'Delay selected blocks' },
      };
      return { ...proposal, submission_id, token: pending.token };
    }
    throw new Error();
  }
  return async (input:string) => {
    let request;
    try { request=JSON.parse(input); } catch { return {jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}}; }
    const {id,method,params}=request??{};
    const response={jsonrpc:'2.0',id:id??null};
    const error=(code:number,message:string)=>({...response,error:{code,message}});
    if (request?.jsonrpc!=='2.0' || typeof method!=='string') return error(-32600,'Invalid request');
    if (id===undefined) {
      if (initialized && method==='notifications/initialized') ready=true;
      return;
    }
    if (method==='initialize') {
      initialized=true;
      return {...response,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'deepblock',version:'0.1.0'}}};
    }
    if (method==='ping') return {...response,result:{}};
    if (!ready) return error(-32002,'Initialize first');
    if (method==='tools/list') return {...response,result:{tools}};
    if (method!=='tools/call') return error(-32601,'Unknown method');
    try {
      const data=await call(params.name,params.arguments??{});
      return {...response,result:{content:[{type:'text',text:JSON.stringify(data)}]}};
    } catch (error) {
      const text = error instanceof ToolError ? error.message : 'Tool unavailable, denied, or no valid proposal';
      return {...response,result:{isError:true,content:[{type:'text',text}]}};
    }
  };
}
if (import.meta.main) {
  const receive=server((process.env.DEEPBLOCK_TOOLS??'').split(','),Number(process.env.DEEPBLOCK_SERVER_PORT??8000));
  for await (const line of createInterface({input:process.stdin})) {
    const reply=await receive(line);
    if (reply) process.stdout.write(JSON.stringify(reply)+'\n');
  }
}
