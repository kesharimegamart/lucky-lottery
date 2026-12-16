import { agentRefs, manageAgentWallet, manageCategoryLocks } from './agent-wallet.mjs';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { countsAsWalletActivity, touchWalletActivity, closeInactiveWallet } from './wallet-activity.mjs';
import { getFirestore } from 'firebase-admin/firestore';
import { checkLogin } from './session-check.mjs';
import { onCall as firebaseCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { configureRound, lockRoundSchedule, publishRound } from './round-admin.mjs';
import { autoLockUpcomingRound, manageDailyAutoTarget } from './round-auto.mjs';
import { placeRoundCart, placeRoundEntry, roundTimeMs } from './round-wallet.mjs';

initializeApp();
const db = getFirestore();
const adminUid = 'G88cofmUeuMxAU8zXVOeoKyjx8n1';
function onCall(config,handler){
  return firebaseCall(config,async request=>{
    if(request.auth)await checkLogin(db,request.auth);
    return handler(request);
  });
}
const options = { region: 'asia-south1', maxInstances: 5 };

function requireUser(request, admin = false) {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first');
  if (admin && uid !== adminUid) throw new HttpsError('permission-denied', 'Admin access required');
  return uid;
}

async function execute(work) {
  try {
    return await work();
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    if (error instanceof RangeError || error instanceof TypeError) {
      throw new HttpsError('invalid-argument', error.message);
    }
    if (['Round entries are closed', 'Wallet is inactive or has insufficient Mool Coins',
      'Request ID was already used for another pick', 'The round has ended',
      'The result is already locked', 'Entry time has ended'].includes(error.message)) {
      throw new HttpsError('failed-precondition', error.message);
    }
    console.error(error);
    throw new HttpsError('internal', 'The server could not complete the request');
  }
}

export const agentWallet = onCall(options, request => {
  const actor = requireUser(request);
  return execute(() => manageAgentWallet(db, getAuth(), actor, actor === adminUid, request.data || {}));
});

export const roundCategoryLocks = onCall(options, request => {
  const actor = requireUser(request);
  return execute(() => manageCategoryLocks(db, request.data || {}, actor === adminUid));
});

async function linkedAgentAccess(uid) {
  const { owners, agents } = agentRefs(db);
  const owner = await owners.doc(uid).get();
  const allowed = !owner.exists || (await agents.doc(owner.get('agentUid')).get()).get('active') === true;
  return { allowed, linked: owner.exists };
}

export const agentClientAccess = onCall(options, request => {
  const uid = requireUser(request);
  return execute(() => linkedAgentAccess(uid));
});

export const enterFunRound = onCall(options, request => {
  const uid = requireUser(request);
  return execute(() => placeRoundEntry(db, { ...request.data, uid }));
});

export const enterFunRoundCart = onCall(options, request => {
  const uid = requireUser(request);
  return execute(() => placeRoundCart(db, { ...request.data, uid }));
});

export const getMyFunRoundEntries = onCall(options, request => {
  const uid = requireUser(request);
  return execute(async () => {
    if (!(await linkedAgentAccess(uid)).allowed) throw new HttpsError('permission-denied', 'Your Agent is locked');
    const day = request.data?.day;
    if (typeof day !== 'string') throw new RangeError('Invalid day');
    roundTimeMs(day + '_10-00');
    const slots = Array.from({ length: 23 }, (_, index) => {
      const minutes = 600 + index * 30;
      const time = String(Math.floor(minutes / 60)) + '-' + String(minutes % 60).padStart(2, '0');
      return day + '_' + time;
    });
    const snapshots = await Promise.all(slots.map(roundId =>
      db.collection('coinRounds').doc(roundId).collection('customerEntries').where('uid', '==', uid).get(),
    ));
    return { entries: snapshots.flatMap(snapshot => snapshot.docs.map(doc => {
      const { roundId, category, pick, position, quantity = 1, cost, status, creditedCoins, createdAt } = doc.data();
      return { id: doc.id, roundId, category, pick, position, quantity, cost, status,
        creditedCoins: creditedCoins ?? null, createdAt: createdAt.toMillis() };
    })).sort((a, b) => b.createdAt - a.createdAt) };
  });
});

export const walletCommissionPreference = onCall(options, request => {
  const data = request.data || {};
  const self = data.action === 'self';
  const actor = requireUser(request, !self);
  const date = new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10);
  const preferences = db.collection('walletCommissionPreferences');
  return execute(async () => {
    if (data.action === 'list') {
      const ids = Array.isArray(data.uids) ? data.uids : [];
      if (ids.length > 100 || ids.some(uid => typeof uid !== 'string' || !/^[A-Za-z0-9]{20,128}$/.test(uid))) throw new RangeError('Invalid client IDs');
      if (!ids.length) return {clients:[]};
      const { owners, agents } = agentRefs(db);
      const [snapshots, accounts, ownership] = await Promise.all([
        db.getAll(...ids.map(uid => preferences.doc(uid))), getAuth().getUsers(ids.map(uid => ({uid}))),
        db.getAll(...ids.map(uid => owners.doc(uid))),
      ]);
      const names = new Map(accounts.users.map(account => [account.uid,account.displayName]));
      const agentIds = [...new Set(ownership.filter(doc => doc.exists).map(doc => doc.get('agentUid')))];
      const agentDocs = agentIds.length ? await db.getAll(...agentIds.map(uid => agents.doc(uid))) : [];
      const agentMap = new Map(agentDocs.map(doc=>[doc.id,doc]));
      return { clients: snapshots.map((doc, index) => {
        const agentUid = ownership[index].get('agentUid');
        return { uid: doc.id, enabled: agentMap.get(agentUid)?.get('commissionEnabled') ?? (doc.get('enabled') !== false), name: names.get(doc.id) || '',
          agent: agentUid ? agentMap.get(agentUid)?.get('name') || 'Agent' : null };
      }) };
    }
    const uid = self ? actor : data.uid;
    if (typeof uid !== 'string' || !/^[A-Za-z0-9]{20,128}$/.test(uid)) throw new RangeError('Invalid client ID');
    const ref = preferences.doc(uid);
    const {owners,agents}=agentRefs(db);
    const owner=await owners.doc(uid).get();
    if(self){
      const agent=owner.exists?await agents.doc(owner.get('agentUid')).get():null;
      return {enabled:agent?.get('commissionEnabled')??((await ref.get()).get('enabled')!==false)};
    }
    if(owner.exists)throw new HttpsError('failed-precondition','Use the agent commission switch');
    if (data.action !== 'save' || typeof data.enabled !== 'boolean') throw new RangeError('Invalid commission setting');
    return db.runTransaction(async tx => {
      const [wallet, current] = await tx.getAll(db.collection('walletClients').doc(uid), ref);
      if (!wallet.exists) throw new RangeError('Wallet missing');
      const changes = (current.get('changes') || []).filter(change => change.date !== date);
      changes.push({date, enabled:data.enabled});
      changes.sort((a,b) => a.date.localeCompare(b.date));
      tx.set(ref,{enabled:data.enabled,changes,updatedBy:actor,updatedAt:new Date()});
      return {enabled:data.enabled, date};
    });
  });
});

export const dailyFunRoundTarget = onCall(options, request => {
  requireUser(request, true);
  return execute(() => manageDailyAutoTarget(db, request.data || {}));
});

export const configureFunRound = onCall(options, request => {
  requireUser(request, true);
  return execute(() => configureRound(db, request.data));
});

export const saveFunRoundSchedule = onCall(options, request => {
  requireUser(request, true);
  return execute(() => lockRoundSchedule(db, request.data?.day, request.data?.slots));
});

export const getFunRoundActivity = onCall(options, request => {
  requireUser(request, true);
  return execute(async () => {
    const { roundId } = request.data;
    roundTimeMs(roundId);
    const round = db.collection('coinRounds').doc(roundId);
    const [snapshot, entries, logins] = await Promise.all([
      round.get(), round.collection('customerEntries').orderBy('createdAt', 'desc').get(),
      db.collection('walletLoginIds').select('uid').get(),
    ]);
    const customerIds = new Map(logins.docs.map(doc => [doc.get('uid'), doc.id]));
    return {
      status: snapshot.get('status') || 'unconfigured',
      locked: Boolean(snapshot.get('lockedResult')),
      entries: entries.docs.map(doc => {
        const { createdAt, ...data } = doc.data();
        return { id: doc.id, ...data, customerId: customerIds.get(data.uid) || data.uid, createdAt: createdAt.toMillis() };
      }),
    };
  });
});

export const settleFunRounds = onSchedule({
  region: options.region, schedule: '*/5 * * * *', timeZone: 'Asia/Kolkata',
  maxInstances: 1, timeoutSeconds: 240,
}, async () => {
  try { await autoLockUpcomingRound(db); } catch (error) { console.error('Auto lock failed', error); }
  const due = await db.collection('coinRounds').where('publishAt', '<=', new Date()).get();
  const outcomes = await Promise.allSettled(
    due.docs.filter(doc => doc.get('status') !== 'complete').map(doc => publishRound(db, doc.id)),
  );
  for (const outcome of outcomes) {
    if (outcome.status === 'rejected') console.error(outcome.reason);
  }
});


export const recordWalletLogin = onCall(options, async request => {
  const uid = requireUser(request);
  if ((await db.collection('walletClients').doc(uid).get()).get('active') !== true) {
    throw new HttpsError('failed-precondition', 'Wallet is inactive');
  }
  const authTime = Number(request.auth.token.auth_time) * 1000;
  await touchWalletActivity(db, uid, authTime);
  return { recorded: true };
});

export const trackWalletTransaction = onDocumentCreated({
  region: 'asia-south1', document: 'walletClients/{uid}/transactions/{transactionId}', retry: true,
}, async event => {
  const record = event.data?.data();
  if (record && countsAsWalletActivity(record)) {
    await touchWalletActivity(db, event.params.uid, record.createdAt?.toMillis());
  }
});

export const trackWalletReactivation = onDocumentUpdated({
  region: 'asia-south1', document: 'walletClients/{uid}', retry: true,
}, async event => {
  if (event.data?.before.get('active') === false && event.data.after.get('active') === true) {
    await touchWalletActivity(db, event.params.uid, event.data.after.updateTime.toMillis());
  }
});

export const closeInactiveWallets = onSchedule({
  region: options.region, schedule: '17 3 * * *', timeZone: 'Asia/Kolkata',
  maxInstances: 1, timeoutSeconds: 240,
}, async () => {
  const wallets = await db.collection('walletClients').where('active', '==', true).get();
  const now = Date.now();
  for (let i = 0; i < wallets.docs.length; i += 20) {
    await Promise.all(wallets.docs.slice(i, i + 20).map(async wallet => {
      const user = await getAuth().getUser(wallet.id).catch(error => {
        if (error.code === 'auth/user-not-found') return null;
        throw error;
      });
      const activity = await db.collection('walletActivity').doc(wallet.id).get();
      if (activity.exists) await touchWalletActivity(db, wallet.id, Date.parse(user?.metadata.lastSignInTime));
      await closeInactiveWallet(db, wallet.id, now);
    }));
  }
});

import { cricketAction, settleJob } from './cricket.mjs';
export const manualCricket = onCall({...options, timeoutSeconds:300}, request => {
  if(request.data?.action==='publicResults')return execute(()=>cricketAction(db,null,false,{action:'publicResults'}));
  const uid = requireUser(request);
  return execute(() => cricketAction(db, uid, uid === adminUid, request.data || {}));
});
export const settleCricket = onDocumentCreated({
  region:options.region, document:'cricketJobs/{jobId}', retry:true, timeoutSeconds:540,
}, event => settleJob(db,event.data.ref));


import {cleanupAdmin,nightlyCleanup} from './storage-cleanup.mjs';
export const manageStorage=onCall({...options,timeoutSeconds:540,memory:'512MiB'},request=>{
  requireUser(request,true);
  return execute(()=>cleanupAdmin(db,request.data||{}));
});
export const dailyStorageCleanup=onSchedule({
  region:options.region,schedule:'0 2 * * *',timeZone:'Asia/Kolkata',timeoutSeconds:540,memory:'512MiB',maxInstances:1
},async()=>{await nightlyCleanup(db)});

import {defineSecret} from 'firebase-functions/params';
const sportKey=defineSecret('SPORTMONKS_TOKEN');
function scoreRows(data){
  return data.filter(m=>[3,5,10].includes(Number(m.league_id))&&m.localteam?.name&&m.visitorteam?.name).slice(0,12).map(m=>({
    league:({3:'T20 International',5:'Big Bash League',10:'CSA T20 Challenge'})[m.league_id],
    status:String(m.status||'').slice(0,36),
    teams:[m.localteam,m.visitorteam].map(team=>{
      const line=(Array.isArray(m.runs)?m.runs:[]).find(r=>r.team_id!=null&&Number(r.team_id)===Number(team.id));
      const score=line&&/^\d{1,4}$/.test(line.score)&&/^\d{1,2}$/.test(line.wickets)
        ?line.score+'/'+line.wickets+(/^\d{1,3}(\.\d)?$/.test(line.overs)?' ('+line.overs+' ov)':''):'—';
      return {name:String(team.name).slice(0,60),score};
    })
  }));
}
let recentScores,readingScores;
async function readScores(){
  const ref=db.doc('sportsCache/cricket');
  const lock=await db.runTransaction(async tx=>{
    const row=(await tx.get(ref)).data()||{},now=Date.now();
    if(row.next>now)return {cached:row.at&&(!row.ok||row.at+30000>=row.next)?row:{ok:false,next:now+2000}};
    tx.set(ref,{next:now+30000},{merge:true});return {now};
  });
  if(lock.cached){
    if(lock.cached.at)return lock.cached;
    await new Promise(resolve=>setTimeout(resolve,1500));
    const latest=(await ref.get()).data();
    return latest?.at?latest:lock.cached;
  }
  const row={next:lock.now+30000,at:lock.now,matches:[],ok:false};
  try{
    const url=new URL('https://cricket.sportmonks.com/api/v2.0/livescores');
    url.searchParams.set('include','localteam,visitorteam,runs');
    url.searchParams.set('api_token',sportKey.value().trim());
    const res=await fetch(url,{signal:AbortSignal.timeout(8000),redirect:'error'});
    if(!res.ok){console.warn('Score feed HTTP',res.status);row.next=lock.now+(res.status===429?600000:120000)}
    else{
      const body=await res.json();
      if(!Array.isArray(body.data))throw Error();
      row.matches=scoreRows(body.data);row.ok=true;
    }
  }catch{row.next=lock.now+90000;console.warn('Score feed unavailable')}
  await ref.set(row);return row;
}
export const cricketLiveScore=firebaseCall({...options,secrets:[sportKey],timeoutSeconds:20},async()=>{
  if(!recentScores||recentScores.next<=Date.now()){
    readingScores??=readScores().finally(()=>{readingScores=null});
    recentScores=await readingScores;
  }
  const {ok,at,matches}=recentScores;
  return ok&&Date.now()-at<90000?{ok:true,at,matches}:{ok:false};
});
