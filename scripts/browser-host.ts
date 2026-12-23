import {endianness} from 'node:os';
import {clearHint,desktopDirectory,publish} from './work-context.ts';
import type {Source} from './work-context.ts';

const owned:Source[]=['browser','github','gitlab'];

export async function forward(stream:AsyncIterable<Buffer>,app:string,directory:string) {
  let pending=Buffer.alloc(0);
  clearHint(directory,...owned);
  try {
    for await(const part of stream) {
      pending=Buffer.concat([pending,part]);
      while(pending.length>=4) {
        const size=endianness()==='LE'?pending.readUInt32LE():pending.readUInt32BE();
        if(!size || size>1024) throw new RangeError();
        if(pending.length<size+4) break;
        const {at,source,surface,alias}=JSON.parse(pending.subarray(4,size+4).toString('utf8'));
        const age=Date.now()-at;
        if(!owned.includes(source) || typeof surface!=='string'|| typeof alias!=='string' ||
           !Number.isSafeInteger(at) || age<0 || age>10000) throw new TypeError();
        publish({app,source,surface,alias},directory,at);
        pending=pending.subarray(4+size);
      }
    }
  } finally {clearHint(directory,...owned);}
}
if(import.meta.main) {
  const [app,expected,origin]=process.argv.slice(2);
  if(!app || !/^[a-p]{32}$/.test(expected) || origin!=='chrome-extension://'+expected+'/') throw new TypeError();
  await forward(process.stdin,app,desktopDirectory());
}
