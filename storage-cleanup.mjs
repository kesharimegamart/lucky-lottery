import {day,digest,held,backup} from './cleanup-backup.mjs';
import {removeBoard} from './cricket.mjs';
import {randomUUID} from 'node:crypto';
import {HttpsError} from 'firebase-functions/v2/https';

const ms=x=>typeof x==='number'?x:x?.toMillis?.();
const old=(x,days,now)=>Number.isSafeInteger(ms(x))&&ms(x)>0&&ms(x)<=now-days*day;
const settled=d=>['won','lost','refunded'].includes(d.status);
const validRound=id=>/^20\d\d-\d\d-\d\d_\d\d-\d\d$/.test(id);
const fail=m=>{throw new HttpsError('failed-precondition',m)};
const key=d=>d.ref.path+'@'+d.updateTime.seconds+'.'+d.updateTime.nanoseconds;
const config=db=>db.doc('cleanupControl/settings');
const running=db=>db.doc('cleanupControl/run');
const cap=5000;
export function eligible(kind,d,now){
  if(held(d))return false;
  if(kind==='matches')return !d.deletedAt&&old(d.createdAt,3,now)&&d.board&&Object.values(d.board).length>0&&Object.values(d.board).every(s=>!held(s)&&['cancelled','result'].includes(s.state)&&old(s.declaredAt,3,now));
  if(kind==='results')return old(d.publishAt,30,now)&&/^\d{3}$/.test(d.number);
  if(kind==='rounds')return old(d.publishAt,30,now)&&d.status==='complete';
  if(kind==='orders')return old(d.createdAt,30,now)&&typeof d.signature==='string';
  if(kind==='cricket'||kind==='entries')return settled(d)&&old(d.settledAt,30,now)&&(!d.correctedAt||old(d.correctedAt,30,now));
  if(kind==='notifications')return d.read===true&&old(d.createdAt,7,now)&&d.type==='notification';
  if(kind==='logs')return ['debug','info'].includes(d.level)&&old(d.createdAt,15,now);
  return false;
}
async function plan(db,now){
  const counts={matches:0,results:0,entries:0,orders:0,cricket:0,rounds:0,notifications:0,logs:0};
  const groups=[],examples=[],ids=[];
  let more=false;
  function add(kind,docs,parent){
    const rows=docs.filter(r=>eligible(kind,r.data(),now)).slice(0,Math.max(0,cap-ids.length));
    if(!rows.length)return;
    if(examples.length<8)examples.push(kind==='matches'?rows[0].get('name'):parent?.get('name')||parent?.id||rows[0].id);
    counts[kind]+=rows.length;
    for(const r of rows)ids.push(key(r));
    for(let i=0;i<rows.length;i+=100)groups.push({kind,rows:rows.slice(i,i+100),parent});
    if(ids.length>=cap)more=true;
  }
  const games=await db.collection('cricketMatches').where('createdAt','<=',now-3*day).get();
  const archived=new Map();
  for(const m of games.docs){
    const d=m.data();
    if(d.deletedAt&&!held(d)&&old(d.lastFinalAt||d.deletedAt,30,now))archived.set(m.id,m);
    if(!eligible('matches',d,now)||more)continue;
    try{
      const test=await removeBoard(db,'preview',m.id,d.version||0,{preview:true,check:async()=>{}});
      if(!test.skipped)add('matches',[m]);
    }catch(e){if(e.code!=='failed-precondition')throw e}
  }
  const rounds=await db.collection('coinRounds').where('publishAt','<=',new Date(now-30*day)).get();
  const complete=new Map(rounds.docs.filter(d=>validRound(d.id)&&d.get('status')==='complete'&&!held(d.data())).map(d=>[d.id,d]));
  const results=await db.collection('results').where('publishAt','<=',new Date(now-30*day)).get();
  const existing=new Set(results.docs.map(d=>d.id));
  for(const r of results.docs){
    const p=complete.get(r.id);
    if(p&&p.get('lockedResult')===r.get('number'))add('results',[r],p);
  }
  for(const p of complete.values()){
    if(more)break;
    if(!eligible('rounds',p.data(),now))continue;
    const entries=await p.ref.collection('customerEntries').limit(cap+1).get();
    if(entries.docs.length){
      if(entries.docs.every(r=>r.get('roundId')===p.id&&eligible('entries',r.data(),now)))add('entries',entries.docs,p);
      continue;
    }
    const orders=await p.ref.collection('orders').limit(cap+1).get();
    if(orders.docs.length){add('orders',orders.docs,p);continue}
    if(!existing.has(p.id))add('rounds',[p]);
  }
  if(archived.size&&!more){
    const users=await db.collection('cricketUsers').listDocuments();
    for(let i=0;i<users.length&&!more;i+=15){
      const lists=await Promise.all(users.slice(i,i+15).map(u=>u.collection('entries').where('settledAt','<=',new Date(now-30*day)).limit(cap).get()));
      const byMatch=new Map();
      for(const list of lists)for(const row of list.docs){
        const id=row.get('matchId');
        if(!archived.has(id)||row.get('uid')!==row.ref.parent.parent.id)continue;
        if(!byMatch.has(id))byMatch.set(id,[]);
        byMatch.get(id).push(row);
      }
      for(const [id,rows] of byMatch)add('cricket',rows,archived.get(id));
    }
  }
  for(const [kind,path,days] of [['notifications','notifications',7],['logs','technicalLogs',15]]){
    if(!more)add(kind,(await db.collection(path).where('createdAt','<=',new Date(now-days*day)).limit(cap).get()).docs);
  }
  return {groups,summary:{counts,examples,total:ids.length,more,hash:digest(ids.sort().join('\n'))}};
}
async function apply(db,group,now,check){
  const {kind,rows,parent}=group;
  if(kind==='matches'){
    const d=rows[0];
    const out=await removeBoard(db,'cleanup',d.id,d.get('version')||0,{check});
    return out.skipped?0:1;
  }
  return db.runTransaction(async tx=>{
    await check(tx);
    if(parent){
      const p=await tx.get(parent.ref);
      if(!p.exists||key(p)!==key(parent)||held(p.data()))return 0;
    }
    const current=await tx.getAll(...rows.map(r=>r.ref));
    const versions=new Set(rows.map(key));
    const safe=current.filter(d=>d.exists&&versions.has(key(d))&&eligible(kind,d.data(),now));
    if(kind==='rounds'){
      for(const d of safe){
        if((await tx.get(db.collection('results').doc(d.id))).exists)return 0;
        for(const sub of ['customerEntries','orders'])if(!(await tx.get(d.ref.collection(sub).limit(1))).empty)return 0;
      }
    }
    backup(db,tx,safe,now);
    for(const row of safe)tx.delete(row.ref);
    return safe.length;
  });
}
async function run(db,auto,hash){
  const now=Date.now(),token=randomUUID(),ref=running(db);
  const proceed=await db.runTransaction(async tx=>{
    const [cfg,last]=await tx.getAll(config(db),ref);
    if(auto&&cfg.get('enabled')!==true)return false;
    if(last.get('until')>now)fail('सफ़ाई पहले से चल रही है।');
    tx.set(ref,{token,until:now+600000},{merge:true});return true;
  });
  if(!proceed)return {off:true};
  const check=async tx=>{
    const [cfg,lease]=await tx.getAll(config(db),ref);
    if(lease.get('token')!==token||(auto&&cfg.get('enabled')!==true))fail('सफ़ाई रोकी गई।');
  };
  const report={time:now,auto,removed:0,expired:0,counts:{},complete:false};
  try{
    const {summary,groups}=await plan(db,now);
    if(!auto&&summary.hash!==hash)fail('डेटा बदला है। फिर से Preview देखें।');
    for(const group of groups){
      if(Date.now()-now>430000)break;
      const n=await apply(db,group,now,check);
      report.removed+=n;
      report.counts[group.kind]=(report.counts[group.kind]||0)+n;
    }
    if(auto){
      const expired=await db.collection('cleanupBackups').where('expiresAt','<=',now).limit(400).get();
      if(!expired.empty)await db.runTransaction(async tx=>{
        await check(tx);
        for(const d of expired.docs)tx.delete(d.ref,{lastUpdateTime:d.updateTime});
      });
      report.expired=expired.size;
    }
    report.complete=report.removed===summary.total&&!summary.more;
    return report;
  }finally{
    await db.runTransaction(async tx=>{
      if((await tx.get(ref)).get('token')===token)tx.set(ref,{until:0,last:report});
    });
  }
}
export async function cleanupAdmin(db,data){
  const {action}=data;
  if(action==='status'){
    const [cfg,job]=await db.getAll(config(db),running(db));
    return {enabled:cfg.get('enabled')===true,last:job.get('last')||null,busy:job.get('until')>Date.now()};
  }
  if(action==='preview')return (await plan(db,Date.now())).summary;
  if(action==='toggle'&&typeof data.enabled==='boolean'){
    if(data.enabled&&(!data.hash||data.hash!==(await plan(db,Date.now())).summary.hash))fail('पहले नया Preview देखें।');
    await config(db).set({enabled:data.enabled,updatedAt:Date.now()});
    return {enabled:data.enabled};
  }
  if(action==='run'&&data.hash)return run(db,false,data.hash);
  if(action==='backup'&&/^20\d\d-\d\d$/.test(data.month)){
    let q=db.collection('cleanupBackups').where('month','==',data.month);
    if(data.cursor){
      if(!/^[\da-f-]{44}$/.test(data.cursor))fail('बैकअप फिर खोलें।');
      const d=await db.collection('cleanupBackups').doc(data.cursor).get();
      if(!d.exists||d.get('month')!==data.month)fail('बैकअप फिर खोलें।');
      q=q.startAfter(d);
    }
    const page=await q.limit(4).get();
    return {items:page.docs.map(d=>({id:d.id,sha256:d.get('sha256'),gzip:d.get('payload').toString('base64')})),cursor:page.size===4?page.docs[3].id:null};
  }
  fail('विकल्प जाँचें।');
}
export const nightlyCleanup=db=>run(db,true);
