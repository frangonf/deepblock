// Public, data-only rule contract. No code loading or access to the planner API.
export type BriefRule = {
  when: { contains?:string; project?:string; type?:'focus'|'shallow'|'urgent'|'break' };
  reminder:string;
  resources?:string[];
  search?:string;
};
export type BriefPlugin = {version:1; name:string; rules:BriefRule[]};
function object(value:unknown,keys:string[]):value is Record<string,unknown> {
  return typeof value==='object' && value!==null && !Array.isArray(value) &&
    Object.keys(value).every(key=>keys.includes(key));
}
function text(value:unknown):value is string {
  return typeof value==='string' && value.trim().length>0 && value.length<=256;
}
function link(address:unknown) {
  if(!text(address)) return false;
  const url=new URL(address);
  return url.protocol==='https:' && !url.username && !url.password;
}
export function parsePlugin(raw:string):BriefPlugin {
  if(raw.length>32768) throw new RangeError();
  const data:unknown=JSON.parse(raw);
  if(!object(data,['version','name','rules']) || data.version!==1 || !text(data.name) ||
     !Array.isArray(data.rules) || !data.rules.length || data.rules.length>20) throw new TypeError();
  for(const rule of data.rules) {
    if(!object(rule,['when','reminder','resources','search']) || !text(rule.reminder) ||
       !object(rule.when,['contains','project','type']) || !Object.keys(rule.when).length ||
       !Object.values(rule.when).every(text) ||
       ('type' in rule.when && !['focus','shallow','urgent','break'].includes(String(rule.when.type))) ||
       ('resources' in rule && (!Array.isArray(rule.resources) || rule.resources.length>5 || !rule.resources.every(link))) ||
       ('search' in rule && !text(rule.search))) throw new TypeError();
  }
  return data as BriefPlugin;
}
/** @public Documented for people who write preparation rules. */
export function definePlugin(plugin:BriefPlugin) {
  return parsePlugin(JSON.stringify(plugin));
}
export function prepare(plugin:BriefPlugin,block:{label:string;type:string;metadata:Record<string,unknown>}) {
  return plugin.rules.filter(({when})=>
    (!when.type || when.type===block.type) &&
    (!when.project || when.project===block.metadata.project_id) &&
    (!when.contains || block.label.toLowerCase().includes(when.contains.toLowerCase())));
}
