import { HttpsError } from 'firebase-functions/v2/https';
import { checkEntryAccess } from './agent-wallet.mjs';

// Public change signal only. Match details and entries stay behind the callable.
function notify(db,tx) {
  tx.set(db.doc('settings/cricketNotice'),{updatedAt:new Date()});
}
export const slots = ['1-6','1-10','1-15','1-20','2-6','2-10'];
const rates = {single:990, double:5000, parity:199};
const terminal = state => state === 'result' || state === 'cancelled';
const ensure = (ok, message, code='failed-precondition') => {
  if (!ok) throw new HttpsError(code, message);
};
function validId(id) {
  ensure(typeof id === 'string' && /^[a-f0-9-]{36}$/.test(id), 'Invalid request ID', 'invalid-argument');
}
export function checkPick(slot, market, pick) {
  ensure(slots.includes(slot) && typeof pick === 'string' && (
    (market === 'single' && /^[0-9]$/.test(pick)) ||
    (market === 'double' && slot === '1-20' && /^[0-9]{2}$/.test(pick)) ||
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

export async function cricketAction(db, uid, admin, data) {
  const {action, matchId, slot, market, pick, score, requestId} = data;
  const games = db.collection('cricketMatches');
  const current = db.collection('cricketConfig').doc('current');
  if (action === 'view' || action === 'history') {
    const id = (await current.get()).get('id');
    const match = id ? (await games.doc(id).get()).data() : null;
    if (admin) return {match, entries:[],singleReceipt:true};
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
    return {match, singleReceipt:true, cursor:history.size>50?history.docs[49].id:null, entries:history.docs.slice(0,50).map(doc => {
      const {name,matchId,market,cost,slot,pick,status,credited,createdAt,score} = doc.data();
      return {id:doc.id,name,matchId,market,cost,slot,pick,status,credited,score,time:createdAt.toMillis()};
    })};
  }
  const entering = action === 'enter' || action === 'enterAmount';
  if (!entering) ensure(admin, 'Admin access required','permission-denied');
  if (action === 'reports') {
    let query=games.orderBy('createdAt','desc');
    if(data.cursor){
      validId(data.cursor);
      const last=await games.doc(data.cursor).get();
      ensure(last.exists,'Refresh करें।');
      query=query.startAfter(last);
    }
    const list=await query.limit(11).get();
    return {matches:list.docs.slice(0,10).map(d=>({id:d.id,name:d.get('name')})),cursor:list.size>10?list.docs[9].id:null};
  }
  if (action === 'report') {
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
        ensure(slots.every(key=>terminal(old.get('board')[key].state)), 'पहले पिछले मैच के सभी स्लॉट पूरे करें।');
      }
      const board = Object.fromEntries(slots.map(key=>[key,{state:'ready'}]));
      tx.create(games.doc(requestId), {id:requestId,name,board,createdAt:Date.now(),createdBy:uid});
      notify(db,tx); tx.set(current,{id:requestId});
      return {ok:true};
    });
  }
  validId(matchId);
  ensure(slots.includes(slot), 'Invalid slot');
  const match = games.doc(matchId);
  if (entering) {
    const cost = action==='enterAmount' ? data.cost : 100;
    ensure(Number.isSafeInteger(cost) && cost>=100 && cost%100===0,'100 के गुणक में भरें।','invalid-argument');
    validId(requestId);
    checkPick(slot,market,pick);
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
      ensure(game.get('board')?.[slot]?.state === 'open','स्लॉट बंद है।');
      ensure(wallet.get('active') === true,'Wallet लॉक है।','permission-denied');
      await checkEntryAccess(db,tx,uid,[market === 'parity' ? pick : market]);
      const now = new Date();
      const row = {uid,name:game.get('name'),matchId,slot,market,pick,cost,prize,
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
    if (action === 'open' && old.state === 'ready') {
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
    notify(db,tx); tx.update(match,{['board.'+slot]:next});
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
