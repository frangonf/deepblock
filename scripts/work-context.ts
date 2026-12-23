import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, writeFileSync, renameSync, readFileSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

// Keep in step with SOURCES in the desktop recorder.
const sources = ['git','tmux','ssh','nvim','vscode','browser','github','gitlab','agent'] as const;
export type Source = typeof sources[number];
export type Signal = {
  source: Source;
  app: string; surface: string; alias: string;
};

// One file per source, so producers cannot overwrite or clear each other's hints.
function hintFile(directory: string, source: Source) {
  if (!sources.includes(source)) throw new TypeError('Unknown source');
  return join(directory,`context-${source}.json`);
}

export function publish(signal: Signal, directory: string, at=Date.now()) {
  const {source,app,surface,alias} = signal;
  if (!app || app.length>256 || ![surface,alias].every(s => /^[a-zA-Z0-9._-]{1,48}$/.test(s))) {
    throw new TypeError('Expected an app identifier and short aliases');
  }
  const file = hintFile(directory,source);
  mkdirSync(directory,{recursive:true,mode:0o700});
  const tmp = join(directory,randomUUID());
  writeFileSync(tmp,JSON.stringify({at,source,app,surface,alias}),{flag:'wx',mode:0o600});
  renameSync(tmp,file);
}

export function clearHint(directory:string, ...owned:Source[]) {
  for (const source of owned) rmSync(hintFile(directory,source),{force:true});
}

type Rule = { root:string; branch?:string; alias:string };
export function match(rules:Rule[],root:string,branch:string) {
  const matches = rules.filter(rule=>rule.root===root && (rule.branch===undefined || rule.branch===branch));
  return matches.length===1 ? matches[0].alias : undefined;
}

// Run only from a trusted checkout. Pane paths are compared as data and never executed.
export function current(source:'git'|'tmux', rules:Rule[]) {
  const run = (binary:string,args:string[])=>execFileSync(binary,args,{encoding:'utf8',timeout:1500,maxBuffer:8192,stdio:['ignore','pipe','ignore']}).trimEnd();
  if (source==='tmux') {
    const [id,root,...extra] = run('tmux',['display-message','-p','#{pane_id}\t#{pane_current_path}']).split('\t');
    if (!/^%\d+$/.test(id) || !root || extra.length || root.includes('\n')) return;
    return { surface:'pane'+id.slice(1),alias:match(rules.filter(rule=>rule.branch===undefined),root,'') };
  }
  return {surface:'checkout', alias:match(rules,run('git',['rev-parse','--show-toplevel']),run('git',['branch','--show-current']))};
}

export function desktopDirectory() {
  const data = process.platform==='darwin' ? join(homedir(),'Library/Application Support') :
    process.env.XDG_DATA_HOME || join(homedir(),'.local/share');
  return join(data,'com.deepblock.desktop');
}

if (import.meta.main) {
  const [app,source,path] = process.argv.slice(2);
  if (!app || !path || (source!=='git' && source!=='tmux')) throw new Error('Expected APP git|tmux RULES.json');
  const rules = JSON.parse(readFileSync(path,'utf8')) as Rule[];
  mkdirSync(desktopDirectory(),{recursive:true,mode:0o700});
  const poll = () => {
    let currentView;
    try { currentView = current(source,rules); } catch { currentView = undefined; }
    // A missing match immediately invalidates this producer's last hint.
    if (!currentView?.alias) {
      clearHint(desktopDirectory(),source);
      return;
    }
    publish({source,app,surface:currentView.surface,alias:currentView.alias},desktopDirectory());
  };
  poll();
  setInterval(poll,4000);
}
