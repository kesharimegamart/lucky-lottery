import {HttpsError} from 'firebase-functions/v2/https';
const leagues={3:'T20 International',5:'Big Bash League',10:'CSA T20 Challenge'};
const finished=s=>['cancelled','result','settling','refunding'].includes(s.state);
const active=m=>m?.board&&!m.hidden&&!m.deletedAt&&!m.paused&&m.feedId&&!m.scoreEndedAt&&Object.values(m.board).some(s=>!['cancelled','refunding'].includes(s.state));
const ended=f=>/^(finished|abandoned|cancelled|canceled|no result|postponed)$/i.test(String(f?.status||'').trim());
const invalid=message=>{throw new HttpsError('failed-precondition',message)};
async function get(path,params,key){
  const url=new URL('https://cricket.sportmonks.com/api/v2.0/'+path);
  for(const [k,v] of Object.entries(params))url.searchParams.set(k,v);
  url.searchParams.set('api_token',key.value().trim());
  let res;
  try{res=await fetch(url,{signal:AbortSignal.timeout(9000),redirect:'error'})}catch{invalid('Sportmonks कनेक्शन जाँचें।')}
  if(!res.ok)invalid('Sportmonks HTTP '+res.status);
  const body=await res.json().catch(()=>null);
  if(path.startsWith('fixtures/')&&body?.data?.id)return body.data;
  if(!Array.isArray(body?.data))invalid('Sportmonks डेटा उपलब्ध नहीं है।');
  return body.data;
}
export async function fixtures(db,key){
  const ref=db.doc('sportsCache/calendar'),now=Date.now(),prev=(await ref.get()).data();
  if(prev?.at>now-300000)return prev.items;
  const date=n=>new Date(now+n*86400000).toISOString().slice(0,10);
  const rows=await get('fixtures',{'filter[starts_between]':date(-1)+','+date(4),include:'localteam,visitorteam'},key);
  const items=rows.filter(f=>(leagues[f.league_id]||f.type==='ODI')&&f.localteam?.name&&f.visitorteam?.name&&Number.isSafeInteger(f.id)&&Date.parse(f.starting_at)>now-10*3600000&&!/finished|abandon|cancel/i.test(f.status)).map(f=>({
    feedId:f.id,league:leagues[f.league_id]||'ODI',home:f.localteam.name,away:f.visitorteam.name,start:Date.parse(f.starting_at),
    teamIds:[f.localteam.id,f.visitorteam.id],format:f.type==='ODI'?'ODI':'T20'
  })).sort((a,b)=>a.start-b.start);
  await ref.set({at:now,items});return items;
}
function cutoff(m,slot,live){
  const [side,n]=slot.split('-').map(Number);
  return live.innings.some(r=>r.side>side||(r.side===side&&(r.overs>=n-2||(slot===m.longSlot&&r.wickets>=8))));
}
export function blocked(m,slot,market,now){
  if(m.hidden||m.scoreEndedAt)return true;
  if(!m.automatic)return false;
  if(market==='double'&&(now>=m.start-60000||m.started))return true;
  if(now<m.start-60000&&!m.started)return false;
  if(!m.live?.ok||now-m.live.at>75000||m.live.at<m.start-120000)return true;
  return cutoff(m,slot,m.live);
}
function parse(m,f,at){
  if(!f||f.id!==m.feedId||!Array.isArray(f.runs)||!m.teamIds?.every(id=>[f.localteam_id,f.visitorteam_id].includes(id)))return {at,ok:false};
  const innings=f.runs.map(r=>({side:Number(String(r.inning).replace(/^S/,'')),team:r.team_id,score:r.score,wickets:r.wickets,overs:Number(r.overs)}));
  const limit=m.format==='ODI'?50:20;
  const status=String(f.status||'');
  if(!innings.length||innings.length>2||/abandon|cancel|postpon|interrupt|rain|delay|super|reduc/i.test(status)||(Number(f.rpc_overs)>0&&Number(f.rpc_overs)<limit)||f.runs.some(r=>!/^S?[12]$/.test(String(r.inning))||r.overs==null||r.overs==='')||
    new Set(innings.map(r=>r.team)).size!==innings.length||
    innings.some(r=>![1,2].includes(r.side)||!m.teamIds.includes(r.team)||!Number.isSafeInteger(r.score)||r.score<0||r.score>999||!Number.isInteger(r.wickets)||r.wickets<0||r.wickets>10||!/^\d+(\.[0-5])?$/.test(String(r.overs))||r.overs>limit)||
    !innings.some(r=>r.side===1)||new Set(innings.map(r=>r.side)).size!==innings.length)return {at,ok:false};
  const batting=innings.find(r=>r.side===2)||innings[0];
  const balls=Array.isArray(f.balls)?f.balls.filter(b=>b&&b.team_id===batting.team&&Number.isSafeInteger(b.id)).sort((a,b)=>a.id-b.id).slice(-6):[];
  const last=balls.map(b=>{
    const s=b.score;
    if(!s||typeof s!=='object')return null;
    if(s.is_wicket||s.out||s.wicket||b.batsmanout_id||/wicket|caught|bowled|run out|lbw|stumped/i.test(s.name||''))return 'W';
    if(s.wide||s.is_wide||/wide/i.test(s.name||''))return 'Wd';
    if(s.noball||s.noball_runs||/no.?ball/i.test(s.name||''))return 'Nb';
    if(s.leg_bye||s.legbye)return 'Lb';
    if(s.bye)return 'B';
    return Number.isInteger(s.runs)&&s.runs>=0&&s.runs<=9?String(s.runs):null;
  });
  return {at,ok:true,status,innings,last:last.every(Boolean)?last:[],revised:!!f.rpc_target||/DLS|Duckworth|revised/i.test(status)};
}
export function advance(m,f,now){
  const live=parse(m,f,now),patch={live},jobs=[];
  if(!m.automatic)return {patch,jobs};
  if(live.ok)patch.started=true;
  for(const [slot,s] of Object.entries(m.board)){
    if(finished(s))continue;
    const [side,n]=slot.split('-').map(Number),next={...s};
    const row=live.innings?.find(r=>r.side===side);
    if(slot===m.longSlot&&(m.started||now>=m.start-60000||live.ok))next.doubleLocked=true;
    if(live.ok&&cutoff(m,slot,live)&&['ready','open'].includes(s.state)){
      next.state='locked';next.lockedAt=now;
    }
    if(next.state==='locked'&&row?.overs===n&&s.state==='locked'&&s.lockedAt<now){
      next.state='settling';next.score=row.score;next.declaredAt=now;next.admin='auto';
      jobs.push({matchId:m.id,slot,score:row.score,done:false});
    }
    if(JSON.stringify(next)!==JSON.stringify(s))patch['board.'+slot]=next;
  }
  return {patch,jobs};
}
export async function sync(db,key){
  const now=Date.now();
  const matches=(await db.collection('cricketMatches').where('start','>=',now-11*3600000).get()).docs.filter(d=>{
    const m=d.data();return active(m)&&now>=m.start-10*60000&&now<m.start+11*3600000
  });
  if(!matches.length)return false;
  const cache=db.doc('sportsCache/clock');
  if(!await db.runTransaction(async tx=>{
    if((await tx.get(cache)).get('next')>now)return false;
    tx.set(cache,{next:now+29000},{merge:true});return true;
  }))return true;
  let feed=[],error='';
  try{
    if((await cache.get()).get('basicUntil')>now)feed=await get('livescores',{include:'runs'},key);
    else try{feed=await get('livescores',{include:'runs,balls.score'},key)}
    catch(e){
      if(/401|429/.test(e.message))throw e;
      await cache.set({basicUntil:now+3600000},{merge:true});
      feed=await get('livescores',{include:'runs'},key);
    }
  }
  catch(e){error=e instanceof HttpsError?e.message:'API error';await cache.set({next:now+(error.includes('429')?600000:120000)})}
  // A fixture can disappear from livescores immediately after the winning ball.
  const checked=new Set();
  if(!error)for(const d of matches){
    const m=d.data();
    if(now<m.start||feed.some(f=>f.id===m.feedId)||now-(m.fixtureCheckAt||0)<180000||checked.size>=2)continue;
    checked.add(m.feedId);
    try{
      const detail=await get('fixtures/'+m.feedId,{include:'runs'},key);
      if(detail.id===m.feedId)feed.push(detail);
    }catch(e){if(e.message.includes('429')){await cache.set({next:now+600000},{merge:true});break}}
  }
  await Promise.all(matches.map(d=>db.runTransaction(async tx=>{
    const m=(await tx.get(d.ref)).data();
    if(!active(m)||m.feedId!==d.get('feedId')||m.live?.at>=now)return;
    const fixture=feed.find(f=>f.id===m.feedId);
    const {patch,jobs}=advance(m,fixture,now);
    if(checked.has(m.feedId))patch.fixtureCheckAt=now;
    if(ended(fixture)&&(!/^finished$/i.test(fixture.status)||patch.live.ok)){
      patch.scoreEndedAt=now;
      patch.linked=false;
      if(patch.live.ok)patch.finalInnings=patch.live.innings;
    }else if(!m.linked)patch.linked=true;
    if(error)patch.live.error=error;
    for(const job of jobs)tx.create(db.collection('cricketJobs').doc(m.id+'_'+job.slot),job);
    const changed=Object.keys(patch).length>1&&Object.keys(patch).some(k=>k.startsWith('board.'));
    if(changed)patch.version=(m.version||0)+1;
    if(patch.scoreEndedAt||changed||!!m.live?.ok!==patch.live.ok||m.live?.error!==error&&error)tx.set(db.doc('settings/cricketNotice'),{updatedAt:new Date()});
    tx.update(d.ref,patch);
  })));
  return true;
}
export async function publicScores(db){
  const matches=[],now=Date.now();
  const dbMatches=db.collection('cricketMatches');
  const [linked,scheduled]=await Promise.all([dbMatches.where('linked','==',true).get(),dbMatches.where('start','>=',now-11*3600000).get()]);
  for(const d of new Map([...linked.docs,...scheduled.docs].map(d=>[d.id,d])).values()){
    const m=d.data(),live=m.live;
    if(!m.board||m.hidden||m.deletedAt||m.paused||!m.home||!m.away||!Number.isFinite(m.start)||(m.feedId?!active(m):!Object.values(m.board).some(s=>!s.archived&&!finished(s))))continue;
    if(m.start<now-11*3600000)continue;
    const upcoming=m.start>now&&!m.started;
    const fresh=!upcoming&&m.feedId&&live?.ok&&now-live.at<=75000;
    matches.push({id:d.id,start:m.start,slotsDone:Object.values(m.board).every(finished),upcoming,waiting:!upcoming&&!fresh,format:m.format||'T20',league:m.league||m.format||'Cricket',at:fresh?live.at:now,
      last:fresh?live.last||[]:[],revised:fresh?!!live.revised:false,status:fresh?live.status||'':'',
      teams:[m.home,m.away].map((name,i)=>{
        const r=fresh&&live.innings.find(r=>r.team===m.teamIds[i]);
        return r?{name,side:r.side,runs:r.score,wickets:r.wickets,overs:r.overs,score:r.score+'/'+r.wickets+' ('+r.overs+' ov)'}:{name,score:'—'};
      })});
  }
  matches.sort((a,b)=>Number(a.upcoming)-Number(b.upcoming)||a.start-b.start);
  return {ok:true,at:matches.length?Math.min(...matches.map(m=>m.at)):Date.now(),matches};
}
