import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
let state,subs=new Map();
const signal=()=>{for(const cb of subs.values())cb({metadata:{},data:()=>state})};
const source=readFileSync('session-watch.mjs','utf8').replace(/^import .*$/gm,'').replace('export function','function');
const tab=(time,key,fresh=true)=>{
 const user={uid:'abc',getIdTokenResult:async()=>({claims:{auth_time:time}})};
 const auth={currentUser:user};
 const mount=Function('window','localStorage','getFirestore','doc','onAuthStateChanged','signOut','onSnapshot','runTransaction',source+';return watchLogin')(
 {luckyLoginAttempt:fresh,addEventListener(){}},{getItem:()=>key},()=>({}),()=>1,
 (a,cb)=>cb(user),async a=>{a.currentUser=null},
 (r,o,cb)=>{subs.set(auth,cb);queueMicrotask(signal);return ()=>subs.delete(auth)},
 (db,fn)=>fn({get:async()=>({data:()=>state}),set:(r,v)=>{state=v;queueMicrotask(signal)}}));
 mount(auth);return auth
};
const wait=()=>new Promise(resolve=>setTimeout(resolve,25));
const a=tab(100,'A');await wait();const a2=tab(100,'A',false);await wait();
assert(a.currentUser&&a2.currentUser);
const b=tab(101,'B');await wait();assert(!a.currentUser&&!a2.currentUser&&b.currentUser);
const stale=tab(100,'A',false);await wait();assert(!stale.currentUser&&b.currentUser);
const c=tab(101,'C');await wait();assert(!b.currentUser&&c.currentUser);
const b2=tab(101,'B',false);await wait();assert(!b2.currentUser&&c.currentUser);
console.log('PASS same browser, newer login, offline restore and same-second device change');
