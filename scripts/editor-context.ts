import {execFileSync} from 'node:child_process';
import {lstatSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {clearHint,desktopDirectory,publish} from './work-context.ts';

type Hint = { surface:string; alias:string; at:number };
function validate(hint:Hint, now:number) {
  return typeof hint?.surface==='string' && /^(editor|pane\d{1,15})$/.test(hint.surface) &&
    typeof hint.alias==='string' && /^[a-zA-Z0-9._-]{1,48}$/.test(hint.alias) &&
    Number.isSafeInteger(hint.at) && now>=hint.at && now-hint.at<10000;
}

// Only the one active full-screen editor of a dedicated client can supply a hint.
export function activeSurface(clients:string) {
  const match=/^%(\d{1,15}) nvim$/.exec(clients.trimEnd());
  return match && 'pane'+match[1];
}

export function readEditor(directory:string,surface:string|null,now=Date.now()):Hint|null {
  if(!surface || !/^(editor|pane\d{1,15})$/.test(surface)) return null;
  try {
    const file=join(directory,surface+'.json');
    const info=lstatSync(file);
    if(!info.isFile() || info.size>512) return null;
    const {alias,at}=JSON.parse(readFileSync(file,'utf8'));
    const signal={surface,alias,at};
    return validate(signal,now)?signal:null;
  } catch {return null;}
}

export async function receive(stream:AsyncIterable<Buffer|string>,directory:string,app:string,aliases:string[]) {
  let partial='';
  let latest=0;
  clearHint(directory,'nvim');
  try {
    for await(const chunk of stream) {
      partial+=chunk.toString();
      if(partial.length>4096) throw new RangeError();
      const lines=partial.split('\n');
      partial=lines.pop()!;
      for(const line of lines) {
        const hint:Hint=JSON.parse(line);
        if(!validate(hint,Date.now()) || hint.at<latest || !aliases.includes(hint.alias)) {
          clearHint(directory,'nvim');
          continue;
        }
        latest=hint.at;
        publish({source:'nvim',app,surface:hint.surface,alias:hint.alias},directory,hint.at);
      }
    }
  } finally {clearHint(directory,'nvim');}
}

if(import.meta.main) {
  const [action,value,...args]=process.argv.slice(2);
  if(action==='receive' && value && args.length) {
    await receive(process.stdin,desktopDirectory(),value,args);
  } else if(action==='emit' && value && ['tmux','direct'].includes(args[0])) {
    const emit=()=>{
      let surface:string|null='editor';
      if(args[0]==='tmux') {
        try {
          surface=activeSurface(execFileSync('tmux',['list-clients','-F','#{pane_id} #{pane_current_command}'],
            {encoding:'utf8',timeout:1500,maxBuffer:2048,stdio:['ignore','pipe','ignore']}));
        } catch {surface=null;}
      }
      process.stdout.write(JSON.stringify(readEditor(value,surface))+'\n');
    };
    emit();
    setInterval(emit,3000);
  } else throw new Error('Expected emit DIRECTORY tmux|direct or receive APP ALIAS...');
}
