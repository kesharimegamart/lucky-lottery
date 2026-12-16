import {blocked} from './cricket-sync.mjs';
import {slotKeys,keysOf,longOf,validSlot} from './cricket-formats.mjs';
import { HttpsError } from 'firebase-functions/v2/https';
import { checkEntryAccess } from './agent-wallet.mjs';

// Public change signal only. Match details and entries stay behind the callable.
function notify(db,tx) {
  tx.set(db.doc('settings/cricketNotice'),{updatedAt:new Date()});
}
export const slots = slotKeys();
const rates = {single:990, double:5000, parity:199};
const terminal = state => state === 'result' || state === 'cancelled';
const ensure = (ok, message, code='failed-precondition') => {
  if (!ok) throw new HttpsError(code, message);
};
function validId(id) {
  ensure(typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id), 'Invalid request ID', 'invalid-argument');
}
export function checkPick(slot, market, pick, match) {
  ensure(keysOf(match).includes(slot) && typeof pick === 'string' && (
    (market === 'single' && /^[0-9]$/.test(pick)) ||
    (market === 'double' && slot === longOf(match) && /^[0-9]{2}$/.test(pick)) ||
    (market === 'parity' && ['odd','even'].includes(pick))
  ), 'सही अंक या Odd / Even चुनें।', 'invalid-argument');
}
export function credit(entry, score) {
  if (score === null) return entry.cost;
  const outcome = entry.market === 'parity' ? (score % 2 ? 'odd' : 'even')
    : String(score).padStart(2,'0').slice(entry.market === 'double' ? -2 : -1);
  return outcome === entry.pick ? entry.prize : 0;
}
const walletRef = (db, uid) => db.collection('walletClients').doc(uid);
const personal = (db, uid) => db.collection('cricketUsers').doc(uid).collection('entries');
const pending = (match, slot) => match.collection('pending-' + slot);
const jobRef = (db,id,slot) => db.collection('cricketJobs').doc(id + '_' + slot);
const label = (name, slot, pick) => name + ' · ' + slot.replace('-', ' / ') + ' ov · ' + pick.toUpperCase();

function post(tx, wallet, key, delta, reason, entry, now) {
  const balance = wallet.get('principalCoins');
  ensure(Number.isSafeInteger(balance) && Number.isSafeInteger(balance + delta) && balance + delta >= 0,
    'मूल Coins पर्याप्त नहीं हैं या Wallet उपलब्ध नहीं है।');
  const record = wallet.ref.collection('transactions').doc(key);
  tx.update(wallet.ref, {principalCoins:balance + delta, lastTransactionId:key});
  tx.create(record, {createdAt:now, type:delta < 0 ? 'principal_deduct' : 'principal_add',
    amount:Math.abs(delta), reason, cricket:label(entry.name,entry.slot,entry.pick), matchId:entry.matchId});
}

function fixture(data,previous){
  const format=data.format??previous?.format??'T20';
  let keys;
  try{
    keys=previous&&data.format==null?keysOf(previous):slotKeys(format,data.overs);
  }catch(error){throw new HttpsError('invalid-argument',error.message)}
  const board=Object.fromEntries(keys.map(k=>[k,{state:'ready'}]));
  const longSlot=longOf({board});
  const text=(v,n)=>typeof v==='string'&&v.trim().length<=n?v.trim():'';
  const league=text(data.league,40), home=text(data.home,40), away=text(data.away,40);
  const start=data.start;
  ensure(league&&home&&away&&home.toLowerCase()!==away.toLowerCase(),'लीग और दोनों टीम के नाम भरें।');
  ensure(Number.isSafeInteger(start)&&start>0&&start<4102444800000,'तारीख और समय जाँचें।');
  const time=new Date(start).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'});
  return {board,format,longSlot,league,home,away,start,name:home+' vs '+away+' | '+time};
}
function done(game){return keysOf(game).every(k=>terminal(game.board[k].state))}
function listed(game,admin){
  const slots=keysOf(game);
  const result={...game,format:game.format||'T20',longSlot:longOf(game)};
  delete result.createdBy;
  result.board=Object.fromEntries(slots.map(key=>{
    const {admin:actor,...value}=game.board[key];
    return [key,value];
  }));
  result.scoreOnly=!!(game.feedId&&game.started&&!game.scoreEndedAt&&!game.paused&&!game.hidden&&Date.now()<game.start+11*3600000&&done(game)&&slots.some(k=>game.board[k].state==='result'));
  result.phase=result.scoreOnly&&!admin?'live':done(game)?'completed':game.paused?'scheduled':slots.every(k=>game.board[k].state==='ready')?'scheduled':'live';
  if(!admin)delete result.updatedBy;
  return result;
}

// A final slot no longer accepts entries. Read its receipts and recheck the
// revision in the same transaction as every wallet, receipt and audit write.
async function correctResult(db,match,actor,data){
  const {slot,score,requestId}=data;
  validId(requestId);
  ensure(Number.isInteger(score)&&score>=0&&score<=9999,'स्कोर जाँचें।');
  const users=await db.collection('cricketUsers').listDocuments();
  const audit=match.collection('corrections').doc(requestId);
  return db.runTransaction(async tx=>{
    const [game,prior]=await tx.getAll(match,audit);
    if(prior.exists){
      ensure(prior.get('slot')===slot&&prior.get('score')===score,'Request already used');
      return {ok:true};
    }
    const old=game.get('board')?.[slot];
    ensure(!old?.archived&&old?.state==='result'&&old.score===data.previous&&score!==old.score&&
      (old.revision||0)===data.revision,'रिज़ल्ट बदल गया है या स्कोर वही है। Refresh करें।');
    const plans=[];
    for(const user of users){
      const list=await tx.get(personal(db,user.id).where('matchId','==',match.id));
      const rows=list.docs.filter(d=>d.get('slot')===slot);
      if(!rows.length)continue;
      const dueRef=match.collection('adjustments-'+slot).doc(user.id);
      const [wallet,dueDoc,owner]=await tx.getAll(walletRef(db,user.id),dueRef,db.collection('walletAgentOwners').doc(user.id));
      const code=owner.get('code')||(await tx.get(db.collection('walletLoginIds').where('uid','==',user.id).limit(1))).docs[0]?.id||user.id;
      const before=dueDoc.get('due')||0;
      let diff=0;
      for(const row of rows){
        ensure(['won','lost'].includes(row.get('status'))&&row.get('score')===old.score,'रसीद का स्कोर जाँचें।');
        diff+=credit(row.data(),score)-row.get('credited');
      }
      const balance=wallet.get('principalCoins');
      ensure(Number.isSafeInteger(diff)&&Number.isSafeInteger(balance)&&balance>=0,'Wallet उपलब्ध नहीं है।');
      const delta=Math.max(-balance,diff>0?Math.max(0,diff-before):diff);
      const due=delta-diff+before;
      ensure(Number.isSafeInteger(due)&&due>=0,'Invalid adjustment');
      plans.push({rows,wallet,code,delta,due,dueRef,before,diff});
    }
    const now=new Date(),revision=(old.revision||0)+1;
    for(const {rows,wallet,code,delta,due,dueRef,before,diff} of plans){
      if(delta)post(tx,wallet,'cricket_fix_'+match.id+'_'+requestId,delta,'cricket_adjustment',
        {matchId:match.id,name:game.get('name'),slot,pick:old.score+' → '+score},now);
      if(before||due)tx.set(dueRef,{due,code,revision,updatedAt:now});
      tx.create(audit.collection('wallets').doc(wallet.id),{code,delta,due,before,diff});
      for(const row of rows){
        const credited=credit(row.data(),score);
        tx.update(row.ref,{score,credited,status:credited?'won':'lost',revision,correctedAt:now});
      }
    }
    tx.create(audit,{slot,actor,previous:old.score,score,revision,time:now.getTime(),clients:plans.length});
    tx.update(match,{['board.'+slot]:{...old,revision,score,admin:actor,declaredAt:now.getTime()}});
    notify(db,tx);
    return {ok:true};
  });
}

export async function cricketAction(db, uid, admin, data) {
  const {action, matchId, slot, market, pick, score, requestId} = data;
  const games = db.collection('cricketMatches');
  const current = db.collection('cricketConfig').doc('current');
  if(action==='publicResults'){
    const list=await games.orderBy('createdAt','desc').limit(40).get();
    const results=[];
    for(const doc of list.docs){
      if(doc.get('deletedAt')||doc.get('hidden'))continue;
      const board=doc.get('board');
      const scores=keysOf({board}).filter(k=>terminal(board[k].state)&&!board[k].archived)
        .map(k=>({slot:k,score:board[k].state==='result'?board[k].score:null}));
      if(scores.length)results.push({final:(doc.get('finalInnings')||[]).map(r=>({name:doc.get('teamIds')?.[0]===r.team?doc.get('home'):doc.get('away'),score:r.score+'/'+r.wickets+' ('+r.overs+' ov)'})),name:doc.get('name'),format:doc.get('format')||'T20',longSlot:longOf({board}),scores});
    }
    return {results};
  }
  if (action === 'view' || action === 'history') {
    const matches=action==='view'?(await games.orderBy('createdAt','desc').get()).docs.filter(d=>!d.get("deletedAt")&&(admin||!d.get("hidden"))).map(d=>listed(d.data(),admin)).filter(m=>admin||keysOf(m).some(k=>!m.board[k].archived)):[];
    const match=matches.find(m=>m.phase==='live')||matches.find(m=>m.phase==='scheduled')||matches[0]||null;
    if (admin) return {matches,match,entries:[],slotOrders:true,singleReceipt:true,canArchive:true,formats:true,canLockDouble:true,canDeleteMatch:true,canSync:true};
    await db.runTransaction(async tx => {
      await checkEntryAccess(db,tx,uid,[]);
      ensure((await tx.get(walletRef(db,uid))).get('active') === true,'Wallet लॉक है।','permission-denied');
    });
    let query = personal(db,uid).orderBy('createdAt','desc');
    if (action === 'history') {
      validId(data.cursor);
      const cursor = await personal(db,uid).doc(data.cursor).get();
      ensure(cursor.exists,'Refresh करें।');
      query=query.startAfter(cursor);
    }
    const history = await query.limit(51).get();
    return {matches, match, slotOrders:true,singleReceipt:true, cursor:history.size>50?history.docs[49].id:null, entries:history.docs.slice(0,50).map(doc => {
      const {name,matchId,market,cost,slot,pick,status,credited,createdAt,score,longSlot} = doc.data();
      return {id:doc.id,name,matchId,longSlot:longSlot||'1-20',market,cost,slot,pick,status,credited,score,time:createdAt.toMillis()};
    })};
  }
  if(action==='slotOrders'&&!admin){
    validId(matchId);ensure(validSlot(slot),'Invalid slot');
    await db.runTransaction(async tx=>{
      await checkEntryAccess(db,tx,uid,[]);
      ensure((await tx.get(walletRef(db,uid))).get('active')===true,'Wallet लॉक है।','permission-denied');
    });
    const rows=await personal(db,uid).where('matchId','==',matchId).get();
    return {entries:rows.docs.filter(d=>d.get('slot')===slot).map(d=>{
      const {market,pick,cost,status,credited,createdAt}=d.data();
      return {slot,market,pick,cost,status,credited,time:createdAt.toMillis()};
    }).sort((a,b)=>b.time-a.time)};
  }
  const entering = action === 'enter' || action === 'enterAmount';
  if (!entering) ensure(admin, 'Admin access required','permission-denied');
  if(action==='matchMode'||action==='visibility'){
    validId(matchId);
    const ref=games.doc(matchId);
    return db.runTransaction(async tx=>{
      const m=(await tx.get(ref)).data();
      ensure(m?.board&&(m.version||0)===data.version,'Refresh करें।');
      const patch={version:data.version+1};
      if(action==='visibility'){
        patch.hidden=!m.hidden;
        patch.live=null;
      }else{
        ensure(!done(m)&&typeof data.automatic==='boolean','मैच पूरा है।');
        if(data.automatic){
          ensure(['T20','ODI'].includes(m.format),'Auto के लिए T20 या ODI चुनें।');
          if(!m.feedId){
            const cal=(await tx.get(db.doc('sportsCache/calendar'))).data();
            const item=cal?.items?.find(f=>f.feedId===data.feedId);
            ensure(item&&item.format===m.format&&cal.at>Date.now()-1800000,'फिर से API मैच चुनें।');
            const link=db.doc('sportsLinks/'+item.feedId);
            ensure(!(await tx.get(link)).exists,'यह मैच पहले से जुड़ा है।');
            ensure(keysOf(m).every(k=>m.board[k].state==='ready')||
              (m.home===item.home&&m.away===item.away&&m.start===item.start),'सक्रिय मैच की टीम और समय मेल नहीं खाते।');
            const {board,longSlot,...names}=fixture(item);
            Object.assign(patch,names,{feedId:item.feedId,teamIds:item.teamIds,linked:true,live:null});
            tx.create(link,{matchId});
          }
          if(Date.now()>=(patch.start||m.start)-60000||m.started)patch['board.'+longOf(m)+'.doubleLocked']=true;
        }
        patch.automatic=data.automatic;
      }
      tx.update(ref,patch);notify(db,tx);return {ok:true};
    });
  }
  if(action==='deleteMatch')return removeBoard(db,uid,matchId,data.version);
  if(action==='audit'){
    validId(matchId);ensure(validSlot(slot),'Invalid slot');
    const ref=games.doc(matchId);
    const [changes,balances]=await Promise.all([ref.collection('corrections').where('slot','==',slot).get(),ref.collection('adjustments-'+slot).get()]);
    return {changes:changes.docs.map(d=>d.data()).sort((a,b)=>b.revision-a.revision),
      pending:balances.docs.filter(d=>d.get('due')>0).map(d=>({code:d.get('code'),due:d.get('due')}))};
  }
  if(action==='schedule'){
    validId(requestId);
    let fields=fixture(data);
    if(data.feedId){
      const cal=(await db.doc('sportsCache/calendar').get()).data();
      const f=cal?.items?.find(item=>item.feedId===data.feedId);
      ensure(f&&cal.at>Date.now()-1800000,'API सूची दोबारा खोलें।');
      fields={...fixture(f),feedId:f.feedId,teamIds:f.teamIds,linked:true,automatic:true};
      if(Date.now()>=fields.start-60000)fields.board[fields.longSlot].doubleLocked=true;
    }
    return db.runTransaction(async tx=>{
      const ref=games.doc(requestId);
      if((await tx.get(ref)).exists)return {ok:true};
      if(fields.feedId){
        const link=db.doc('sportsLinks/'+fields.feedId);
        ensure(!(await tx.get(link)).exists,'मैच पहले से जुड़ा है।');
        tx.create(link,{matchId:requestId});
      }
      tx.create(ref,{...fields,id:requestId,version:0,createdAt:Date.now(),createdBy:uid});
      tx.set(current,{id:requestId});notify(db,tx);return {ok:true};
    });
  }
  if(['editMatch','pauseMatch','activateMatch','cancelMatch'].includes(action)){
    validId(matchId);
    const ref=games.doc(matchId);
    return db.runTransaction(async tx=>{
      const game=(await tx.get(ref)).data();
      ensure(game&&!done(game)&&(game.version||0)===data.version,'मैच बदल गया है। Refresh करें।');
      const slots=keysOf(game);
      const patch={version:data.version+1,updatedBy:uid};
      if(action==='editMatch'){
        ensure(slots.every(k=>game.board[k].state==='ready'),'पहला स्लॉट खोलने से पहले ही टीमें बदलें।');
        ensure(!game.feedId,'API मैच की टीम नहीं बदल सकते।');
        Object.assign(patch,fixture(data,game));
      }else if(action==='cancelMatch'){
        ensure(!slots.some(k=>['settling','refunding'].includes(game.board[k].state)),'पहले हिसाब पूरा होने दें।');
        for(const key of slots){
          const old=game.board[key];
          if(terminal(old.state))continue;
          patch['board.'+key]={...old,state:'refunding',score:null,admin:uid,declaredAt:Date.now()};
          tx.create(jobRef(db,matchId,key),{matchId,slot:key,score:null,done:false});
        }
        patch.paused=true;
      }else patch.paused=action==='pauseMatch';
      tx.update(ref,patch);notify(db,tx);return {ok:true};
    });
  }
  if (action === 'reports') {
    let query=games.orderBy('createdAt','desc');
    if(data.cursor){
      validId(data.cursor);
      const last=await games.doc(data.cursor).get();
      ensure(last.exists,'Refresh करें।');
      query=query.startAfter(last);
    }
    const list=await query.limit(11).get();
    return {matches:list.docs.slice(0,10).map(d=>({id:d.id,name:d.get('name'),reportSlots:d.get('reportSlots')||null})),cursor:list.size>10?list.docs[9].id:null};
  }
  if (action === 'report'||action==='slotOrders') {
    if(action==='slotOrders')ensure(validSlot(slot),'Invalid slot');
    validId(matchId);
    ensure((await games.doc(matchId).get()).exists,'मैच नहीं मिला।');
    const users=await db.collection('cricketUsers').listDocuments();
    const entries=[];
    for(let i=0;i<users.length;i+=12) await Promise.all(users.slice(i,i+12).map(async user=>{
      const rows=await personal(db,user.id).where('matchId','==',matchId).get();
      if(rows.empty)return;
      const [wallet,owner]=await db.getAll(walletRef(db,user.id),db.collection('walletAgentOwners').doc(user.id));
      const agent=owner.exists?await db.collection('walletAgents').doc(owner.get('agentUid')).get():null;
      const code=owner.get('code') || (await db.collection('walletLoginIds').where('uid','==',user.id).limit(1).get()).docs[0]?.id || user.id;
      const client=owner.get('name') || wallet.get('name') || '';
      const source=agent?(agent.get('code')||owner.get('agentUid')):'Direct';
      for(const doc of rows.docs){
        const {slot,market,pick,cost,status,credited,score,createdAt}=doc.data();
        if(action==='slotOrders'&&data.slot!==slot)continue;
        entries.push({client,code,source,slot,market,pick,cost,status,credited,score,time:createdAt.toMillis()});
      }
    }));
    return {entries:entries.sort((a,b)=>b.time-a.time)};
  }
  if (action === 'create') {
    validId(requestId);
    const name = typeof data.name === 'string' ? data.name.trim() : '';
    ensure(name && name.length <= 60,'मैच का नाम डालें।');
    return db.runTransaction(async tx => {
      const previous = (await tx.get(current)).get('id');
      if (previous === requestId) return {ok:true};
      ensure((previous || null) === matchId,'मैच बदल गया है। Refresh करें।');
      if (previous) {
        const old = await tx.get(games.doc(previous));
        ensure(old.get('deletedAt')||done(old.data()), 'पहले पिछले मैच के सभी स्लॉट पूरे करें।');
      }
      const board = Object.fromEntries(slots.map(key=>[key,{state:'ready'}]));
      tx.create(games.doc(requestId), {id:requestId,name,board,createdAt:Date.now(),createdBy:uid});
      notify(db,tx); tx.set(current,{id:requestId});
      return {ok:true};
    });
  }
  validId(matchId);
  ensure(validSlot(slot), 'Invalid slot');
  const match = games.doc(matchId);
  if(action==='archiveSlot'||action==='restoreSlot'){
    const archived=action==='archiveSlot';
    return db.runTransaction(async tx=>{
      const doc=await tx.get(match),old=doc.get('board')?.[slot];
      ensure(old&&terminal(old.state)&&old.state===data.expected&&(old.revision||0)===data.revision,
        'पहले रिज़ल्ट या रिफंड पूरा होने दें और Refresh करें।');
      if(Boolean(old.archived)===archived)return {ok:true};
      ensure((doc.get('version')||0)===data.version,'मैच बदल गया है। Refresh करें।');
      tx.update(match,{['board.'+slot+'.archived']:archived,version:data.version+1});
      tx.create(match.collection('archiveLog').doc(),{slot,archived,actor:uid,time:Date.now()});
      notify(db,tx);
      return {ok:true};
    });
  }
  if(action==='correct')return correctResult(db,match,uid,data);
  if (entering) {
    const cost = action==='enterAmount' ? data.cost : 100;
    ensure(Number.isSafeInteger(cost) && cost>=100 && cost%100===0,'100 के गुणक में भरें।','invalid-argument');
    validId(requestId);
    ensure(Object.hasOwn(rates,market),'Invalid market');
    const prize = cost/100*rates[market];
    ensure(Number.isSafeInteger(prize),'Invalid amount','invalid-argument');
    ensure(!admin,'Client login required');
    const entry = personal(db,uid).doc(requestId);
    return db.runTransaction(async tx => {
      const [game, wallet, duplicate] = await tx.getAll(match,walletRef(db,uid),entry);
      if (duplicate.exists) {
        const old = duplicate.data();
        ensure(old.matchId===matchId && old.slot===slot && old.market===market && old.pick===pick && old.cost===cost,'Request already used');
        return {ok:true};
      }
      ensure(!blocked(game.data(),slot,market,Date.now()),'स्लॉट बंद है या लाइव स्कोर की प्रतीक्षा है।');
      checkPick(slot,market,pick,game.data());
      ensure(market!=='double'||!game.get('board')?.[slot]?.doubleLocked,'लंबी का Double Digit लॉक है।');
      ensure(!game.get('paused') && game.get('board')?.[slot]?.state === 'open','स्लॉट बंद है।');
      ensure(wallet.get('active') === true,'Wallet लॉक है।','permission-denied');
      await checkEntryAccess(db,tx,uid,[market === 'parity' ? pick : market]);
      const now = new Date();
      const row = {uid,name:game.get('name'),longSlot:longOf(game.data()),matchId,slot,market,pick,cost,prize,
        createdAt:now, status:'pending',credited:0,score:null};
      post(tx,wallet,'cricket_in_'+requestId,-cost,'round_entry',row,now);
      tx.create(entry,row);
      tx.create(pending(match,slot).doc(),{uid,requestId});
      return {ok:true};
    });
  }
  if (action === 'resume') return settleJob(db,jobRef(db,matchId,slot));
  return db.runTransaction(async tx => {
    const game = await tx.get(match);
    const old = game.get('board')?.[slot];
    ensure(old && old.state === data.expected, 'स्थिति बदल गई है। Refresh करें।');
    const next = {...old};
    if(action==='setDoubleLock'){
      ensure(slot===longOf(game.data()) && ['ready','open'].includes(old.state) && !old.archived,'लंबी उपलब्ध नहीं है।');
      ensure(typeof data.locked==='boolean' && (game.get('version')||0)===data.version,'स्थिति बदल गई है। Refresh करें।');
      ensure(data.locked||!blocked(game.data(),slot,'double',Date.now()),'पहले Manual मोड चुनें।');
      next.doubleLocked=data.locked;
    } else if (action === 'open' && old.state === 'ready') {
      ensure(!game.get('paused'),'मैच बंद है।');
      ensure(!blocked(game.data(),slot,'single',Date.now()),'स्लॉट बंद है या API की प्रतीक्षा है।');
      next.state='open'; next.openedAt=Date.now();
    } else if (action === 'lock' && old.state === 'open') {
      next.state='locked'; next.lockedAt=Date.now();
    } else {
      const cancel = action==='cancel' && ['ready','open','locked'].includes(old.state);
      ensure(cancel || (action==='result' && old.state==='locked' && Number.isSafeInteger(score) && score>=0 && score<=9999),
        'पहले Lock करें और सही स्कोर डालें।');
      next.state = cancel ? 'refunding' : 'settling';
      next.score = cancel ? null : score;
      next.declaredAt = Date.now();
      tx.create(jobRef(db,matchId,slot), {matchId,slot,score:next.score,done:false});
    }
    next.admin = uid;
    notify(db,tx); tx.update(match,{['board.'+slot]:next,version:(game.get('version')||0)+1});
    return {ok:true};
  });
}

// Each queue item, wallet credit and personal history change commit together.
// Concurrent retries see an empty queue item, never a second credit.
export async function settleJob(db, ref) {
  const job = await ref.get();
  ensure(job.exists,'No settlement pending');
  if (job.get('done')) return {ok:true};
  const {matchId,slot,score} = job.data();
  const match = db.collection('cricketMatches').doc(matchId);
  for (;;) {
    const batch = await pending(match,slot).limit(50).get();
    if (batch.empty) break;
    for (const doc of batch.docs) {
      await db.runTransaction(async tx => {
        const item = await tx.get(doc.ref);
        if (!item.exists) return;
        const {uid,requestId} = item.data();
        const entry = await tx.get(personal(db,uid).doc(requestId));
        const row = entry.data();
        ensure(row?.status==='pending' && row.matchId===matchId && row.slot===slot,'Invalid pending entry');
        const amount = credit(row,score);
        const status = score===null ? 'refunded' : amount ? 'won' : 'lost';
        const now = new Date();
        if (amount) post(tx,await tx.get(walletRef(db,uid)),'cricket_out_'+requestId,amount,
          score===null ? 'round_refund' : 'round_win',row,now);
        tx.update(entry.ref,{status,credited:amount,score,settledAt:now});
        tx.delete(doc.ref);
      });
    }
  }
  await db.runTransaction(async tx => {
    if ((await tx.get(ref)).get('done')) return;
    notify(db,tx); tx.update(match,{['board.'+slot+'.state']:score===null?'cancelled':'result'});
    tx.update(ref,{done:true,completedAt:Date.now()});
  });
  return {ok:true};
}


import {backup,day,held} from './cleanup-backup.mjs';
export async function removeBoard(db,uid,matchId,version,policy){
    const games=db.collection('cricketMatches'),data={version};
    validId(matchId);
    const ref=games.doc(matchId);
    return db.runTransaction(async tx=>{
      const snap=await tx.get(ref),game=snap.data();
      if(policy)await policy.check(tx);
      ensure(game,'मैच नहीं मिला।');
      if(game.deletedAt)return {ok:true,skipped:true};
      ensure(!held(game) && game.board && !Object.values(game.board).some(held) && done(game) && (game.version||0)===data.version,'मैच पूरा होने दें और Refresh करें।');
      const keys=keysOf(game);
      ensure(keys.length>0,'स्लॉट नहीं मिले।');
      const jobs=await tx.getAll(...keys.map(k=>jobRef(db,matchId,k)));
      const now=Date.now();
      for(const [i,key] of keys.entries()){
        const job=jobs[i].data();
        ensure(job?.done && job.matchId===matchId && job.slot===key && Number.isSafeInteger(job.completedAt),'हिसाब पूरा होने की पुष्टि नहीं हुई।');
        ensure(now-Math.max(job.completedAt,game.board[key].declaredAt||0)>=(policy?3:2)*day,'अंतिम हिसाब या सुधार के 48 घंटे बाद हटाएँ।');
      }
      for(const key of keys){
        ensure((await tx.get(pending(ref,key).limit(1))).empty,'एंट्री का हिसाब बाकी है।');
        ensure((await tx.get(ref.collection('adjustments-'+key).where('due','>',0).limit(1))).empty,'बकाया होने पर मैच नहीं हटेगा।');
      }
      if(policy?.preview)return {ok:true};
      backup(db,tx,[snap],now);
      // Preserve report identity, custom overs and idempotency, discard the board.
      tx.set(ref,{id:matchId,name:game.name,createdAt:game.createdAt,lastFinalAt:Math.max(...jobs.map((j,i)=>Math.max(j.data().completedAt,game.board[keys[i]].declaredAt||0))),reportSlots:keys,deletedAt:now,deletedBy:uid});
      notify(db,tx);
      return {ok:true};
    });
}

