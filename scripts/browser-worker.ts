// Compiled to an unpacked MV3 service worker. Never send a URL or page title to the host.
type Rule = {prefix:string;alias:string};
type Context = {source:'browser'|'github'|'gitlab';surface:string;alias:string};
type Tab = {id?:number;url?:string;incognito?:boolean};
type Port = {
  postMessage:(value:Context & {at:number})=>void;
  disconnect:()=>void;
  onDisconnect:{addListener:(callback:()=>void)=>void};
};
type EventSource<T> = {addListener:(callback:(arg:T)=>void)=>void};
type Extension = {
  action:{onClicked:EventSource<Tab>;setBadgeText:(data:{text:string})=>void};
  tabs:{onActivated:EventSource<unknown>;onRemoved:EventSource<number>;
    onUpdated:{addListener:(fn:(id:number,change:{url?:string;status?:string})=>void)=>void}};
  windows:{onFocusChanged:EventSource<number>};
  runtime:{connectNative:(host:string)=>Port;lastError?:unknown};
};

export function rules(input:unknown):Rule[] {
  if(!Array.isArray(input) || !input.length || input.length>100) throw new RangeError();
  return input.map(({prefix,alias})=>{
    if(typeof prefix!=='string'|| typeof alias!=='string'|| !/^[\w.-]{1,48}$/.test(alias)) throw new TypeError();
    const url=new URL(prefix);
    if(url.protocol!=='https:' || url.username || url.password || url.search || url.hash ||
       !/^\/[\w./-]*$/.test(url.pathname)) throw new TypeError();
    return {prefix:url.href.replace(/\/$/,''),alias};
  });
}
export function identify(tab:Tab,allowed:Rule[]):Context|null {
  if(tab.incognito || !tab.url || !tab.id) return null;
  let url;
  try {url=new URL(tab.url);} catch {return null;}
  if(url.protocol!=='https:'||url.username||url.password) return null;
  const path=url.origin+url.pathname;
  const matches=allowed.filter(rule=>path===rule.prefix || path.startsWith(rule.prefix+'/'));
  if(matches.length!==1) return null;
  const alias=matches[0].alias;
  if(url.hostname==='github.com') {
    const kind=url.pathname.split('/')[3];
    return {source:'github',surface:kind==='pull'?'review':kind==='issues'?'issue':kind==='actions'?'ci':'repository',alias};
  }
  if(url.hostname==='gitlab.com') {
    const kind=url.pathname.split('/-/')[1]?.split('/')[0];
    return {source:'gitlab',surface:kind==='merge_requests'?'review':kind==='issues'?'issue':
      kind==='pipelines'||kind==='jobs'?'ci':'repository',alias};
  }
  return {source:'browser',surface:'reference',alias};
}

/** @public browser-addon.ts appends the call to the generated worker. */
export function start(api:Extension,allowed:Rule[]) {
  let active:{id:number;port:Port;timer:ReturnType<typeof setInterval>}|undefined;
  const badge=(text:string)=>api.action.setBadgeText({text});
  function stop(){
    const previous=active;
    active=undefined;
    if(previous) {
      clearInterval(previous.timer);
      previous.port.disconnect();
    }
    badge('');
  }
  api.tabs.onActivated.addListener(stop);
  api.windows.onFocusChanged.addListener(stop);
  api.tabs.onRemoved.addListener(id=>{if(active?.id===id) stop();});
  api.tabs.onUpdated.addListener((id,change)=>{
    if(active?.id===id && (change.url || change.status==='loading')) stop();
  });
  api.action.onClicked.addListener(tab=>{
    if(active){stop();return;}
    const context=identify(tab,allowed);
    if(!context || !tab.id){badge('–');return;}
    const port=api.runtime.connectNative('com.deepblock.context');
    const started=Date.now();
    const tick=()=>{
      if(Date.now()-started>=900000 || Date.now()<started) {stop();return;}
      try {port.postMessage({...context,at:Date.now()});} catch {stop();badge('!');}
    };
    active={id:tab.id,port,timer:setInterval(tick,4000)};
    port.onDisconnect.addListener(()=>{
      void api.runtime.lastError;
      if(active?.port===port){stop();badge('!');}
    });
    badge('●');
    tick();
  });
}
