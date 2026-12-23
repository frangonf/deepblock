import {mkdirSync,writeFileSync,readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import ts from 'typescript';
import {rules} from './browser-worker.ts';

const [operation,destination,argument,id]=process.argv.slice(2);
if(!destination || !argument) throw new Error('Expected build DESTINATION RULES.json or host DESTINATION APP EXTENSION_ID');
const dir=resolve(destination);
if(operation==='build') {
  const approved=rules(JSON.parse(readFileSync(argument,'utf8')));
  const worker=ts.transpileModule(readFileSync(join(import.meta.dirname,'browser-worker.ts'),'utf8'),{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
  }).outputText;
  mkdirSync(dir,{mode:0o700});
  writeFileSync(join(dir,'worker.js'),worker+'\nstart(chrome,'+JSON.stringify(approved)+');\n',{mode:0o600,flag:'wx'});
  writeFileSync(join(dir,'manifest.json'),JSON.stringify({
    manifest_version:3,name:'DeepBlock',version:'0.1.0',
    permissions:['activeTab','nativeMessaging'],action:{},
    background:{service_worker:'worker.js',type:'module'},
  },null,2),{mode:0o600,flag:'wx'});
} else if(operation==='host' && /^[a-p]{32}$/.test(id)) {
  const quote=(s:string)=>"'"+s.replaceAll("'","'\\''")+"'";
  const file=join(dir,'host.sh');
  const args=[process.execPath,join(import.meta.dirname,'browser-host.ts'),argument,id];
  mkdirSync(dir,{mode:0o700});
  writeFileSync(file,'#!/bin/sh\nexec '+args.map(quote).join(' ')+' "$@"\n',{mode:0o700,flag:'wx'});
  writeFileSync(join(dir,'com.deepblock.context.json'),JSON.stringify({
    name:'com.deepblock.context',description:'DeepBlock',path:file,type:'stdio',
    allowed_origins:['chrome-extension://'+id+'/'],
  },null,2),{mode:0o600,flag:'wx'});
} else throw new TypeError('Expected build or host with a valid extension ID');
