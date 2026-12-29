import { initialCommission, commissionStatus, agentRefs, manageAgentWallet, manageCategoryLocks } from './agent-wallet.mjs';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { onDocumentCreated, onDocumentUpdated } from 'firebase-functions/v2/firestore';
import { countsAsWalletActivity, touchWalletActivity, closeInactiveWallet } from './wallet-activity.mjs';
import { getFirestore, AggregateField } from 'firebase-admin/firestore';
import { checkLogin } from './session-check.mjs';
import { onCall as firebaseCall, HttpsError } from 'firebase-functions/v2/https';
import { onSchedule } from 'firebase-functions/v2/scheduler';
import { configureRound, lockRoundSchedule, publishRound } from './round-admin.mjs';
import { autoLockUpcomingRound, manageDailyAutoTarget } from './round-auto.mjs';
import { placeRoundCart, placeRoundEntry, roundTimeMs } from './round-wallet.mjs';

initializeApp();
const db = getFirestore();
const adminUid = 'G88cofmUeuMxAU8zXVOeoKyjx8n1';
async function requireFullSite(request) {
  if (request.auth?.uid === adminUid) return;
  const mode = await db.doc('settings/siteMode').get();
  if (mode.exists && mode.get('balanceOnly') !== false) {
    throw new HttpsError('failed-precondition', 'Balance only mode');
  }
}

function onCall(config,handler,walletAccess=false){
  return firebaseCall(config,async request=>{
    if(request.auth)await checkLogin(db,request.auth);
    if(!walletAccess) await requireFullSite(request);
    return handler(request);
  });
}
const walletCall=(config,handler)=>onCall(config,handler,true);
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

export const agentWallet = walletCall(options, async request => {
  if(request.data?.action==='gameReport')await requireFullSite(request);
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

export const agentClientAccess = walletCall(options, request => {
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

export const walletCommissionPreference = walletCall(options, request => {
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
        return { uid: doc.id, enabled: commissionStatus(doc,agentMap.get(agentUid)), name: names.get(doc.id) || '',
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
      return {enabled:commissionStatus(await ref.get(),agent)};
    }
    if(data.action==='prepareOff'){
      if(owner.exists)throw new RangeError('Existing owner');
      return db.runTransaction(async tx=>{
        const [wallet,current]=await tx.getAll(db.collection('walletClients').doc(uid),ref);
        if(wallet.exists)throw new RangeError('Wallet already exists');
        if(current.exists){
          if(current.get('optInOnly')!==true || current.get('enabled')!==false)throw new RangeError('Existing preference');
        }else tx.create(ref,initialCommission());
        return {prepared:true};
      });
    }
    if (data.action !== 'save' || typeof data.enabled !== 'boolean') throw new RangeError('Invalid commission setting');
    return db.runTransaction(async tx => {
      const [wallet, current] = await tx.getAll(db.collection('walletClients').doc(uid), ref);
      if (!wallet.exists) throw new RangeError('Wallet missing');
      if(owner.exists){
        if(current.get('optInOnly')!==true)throw new RangeError('Use the agent commission switch');
        if(data.enabled && (await tx.get(agents.doc(owner.get('agentUid')))).get('commissionEnabled')===false)throw new RangeError('पहले Agent Commission ON करें');
      }
      const changes = (current.get('changes') || []).filter(change => change.date !== date);
      changes.push({date, enabled:data.enabled});
      changes.sort((a,b) => a.date.localeCompare(b.date));
      tx.set(ref,{enabled:data.enabled,changes,updatedBy:actor,updatedAt:new Date()},{merge:true});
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


export const recordWalletLogin = walletCall(options, async request => {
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
import {defineSecret} from 'firebase-functions/params';
import {fixtures,sync,publicScores} from './cricket-sync.mjs';
const sportKey=defineSecret('SPORTMONKS_TOKEN');
export const manualCricket = onCall({...options,secrets:[sportKey], timeoutSeconds:300}, request => {
  if(request.data?.action==='calendar'){
    requireUser(request,true);
    return execute(async()=>({items:await fixtures(db,sportKey)}));
  }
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


export const cricketLiveScore=firebaseCall({...options,timeoutSeconds:20},async request=>{await requireFullSite(request);return publicScores(db)});
export const cricketSync=onSchedule({region:options.region,schedule:'* * * * *',secrets:[sportKey],maxInstances:1,timeoutSeconds:90,retryCount:0},async()=>{
  const start=Date.now();
  if(await sync(db,sportKey)){
    await new Promise(resolve=>setTimeout(resolve,Math.max(0,30000-(Date.now()-start))));
    await sync(db,sportKey);
  }
});

import { transfers } from './coin-transfer.mjs';
export const coinTransfer=walletCall({...options,concurrency:4},request=>{
 const uid=requireUser(request);
 return execute(()=>transfers(db,getAuth(),request.auth,uid===adminUid,request.data||{}));
});

export const adminClientReset=onCall(options,async request=>{
  const actor=requireUser(request,true);
  const {kind,id,uid,password}=request.data||{};
  if(!['password','pin'].includes(kind)||typeof id!=='string'||!/^[A-Z0-9_-]{3,32}$/.test(id)||
     typeof uid!=='string'||!/^[-\w]{1,128}$/.test(uid)||uid===actor)
    throw new HttpsError('invalid-argument','Client ID जाँचें।');
  if(kind==='password'&&(typeof password!=='string'||password.trim().length<8||password.length>128))
    throw new HttpsError('invalid-argument','8 से 128 अक्षर का पासवर्ड रखें।');
  const auth=getAuth();
  const token=await auth.verifyIdToken((request.rawRequest.headers.authorization||'').replace(/^Bearer /i,''),true).catch(()=>null);
  if(token?.uid!==actor||!Number.isSafeInteger(token.auth_time)||Date.now()/1000-token.auth_time>900)
    throw new HttpsError('unauthenticated','सुरक्षा के लिए Admin दोबारा लॉगिन करें।');
  const ref=(c,key)=>db.collection(c).doc(key);
  const account=await auth.getUser(uid);
  const audit=db.collection('clientResetAudit').doc();
  const session=ref('loginSessions',uid);
  await db.runTransaction(async tx=>{
    const [login,wallet,agent]=await tx.getAll(ref('walletLoginIds',id),ref('walletClients',uid),ref('walletAgents',uid));
    if(!wallet.exists||wallet.get('deleted')||wallet.get('deletedAt')||agent.exists||
       login.get('uid')!==uid||!account.email?.endsWith('@clients.lucky-lottery.invalid')||
       login.get('email')!==account.email)
      throw new HttpsError('failed-precondition','Client ID की पुष्टि नहीं हुई।');
    tx.create(audit,{actor,uid,id,kind,at:new Date(),state:kind==='pin'?'done':'requested'});
    if(kind==='pin'){
      tx.set(ref('coinTransferUsers',uid),{hash:null,salt:null,fail:0,until:0,pinAuth:Math.floor(Date.now()/1000)},{merge:true});
    }
  });
  if(kind==='password'){
    try{await auth.updateUser(uid,{password})}
    catch(e){
      await audit.update({state:'unconfirmed'});
      throw new HttpsError('failed-precondition','पासवर्ड बदलने की पुष्टि नहीं हुई। पासवर्ड और Client ID जाँचें।');
    }
    try{
      const batch=db.batch();
      batch.set(session,{time:Math.floor(Date.now()/1000)+1},{merge:true});
      batch.update(audit,{state:'done'});
      await batch.commit();
    }catch{
      throw new HttpsError('internal','पासवर्ड बदल गया। पुराने सेशन की जाँच बाकी है।');
    }
  }
  return {ok:true};
});

export const adminDailyTransfers=onCall(options,async request=>{
  requireUser(request,true);
  const {date,cursor}=request.data||{};
  const start=typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(date+'T00:00:00+05:30'):NaN;
  if(!Number.isFinite(start)||start>Date.now()||new Date(start+19800000).toISOString().slice(0,10)!==date)
    throw new HttpsError('invalid-argument','तारीख जाँचें।');
  const receipts=db.collection('coinTransfers');
  const base=receipts.where('createdAt','>=',new Date(start)).where('createdAt','<',new Date(start+86400000));
  let list=base.orderBy('createdAt','desc');
  if(cursor!=null){
    if(typeof cursor!=='string'||!/^[-\w]{20,180}$/.test(cursor))throw new HttpsError('invalid-argument','Invalid page');
    const last=await receipts.doc(cursor).get();
    if(!last.exists)throw new HttpsError('not-found','Refresh करें।');
    list=list.startAfter(last);
  }
  const [page,summary,agents]=await Promise.all([
    list.limit(26).get(),
    cursor?null:base.aggregate({count:AggregateField.count(),mool:AggregateField.sum('mool'),commission:AggregateField.sum('commission')}).get(),
    cursor?null:db.collection('walletAgents').count().get()
  ]);
  const rows=page.docs.slice(0,25).map(doc=>{
    const {from,to,fromId,toId,createdAt,mool,commission}=doc.data();
    return {from,to,fromId,toId,time:createdAt.toMillis(),mool,commission};
  });
  return {rows,summary:summary?summary.data():null,agents:agents?agents.data().count:null,cursor:page.size>25?page.docs[24].id:null};
});

import {randomUUID as friendUid} from 'node:crypto';
export const clientFriend=walletCall(options,async request=>{
 const actor=requireUser(request),d=request.data||{},auth=getAuth();
 const ref=(col,id)=>db.collection(col).doc(id);
 const cfg=ref('friendSettings','main'),audit=db.collection('friendRecords');
 const check=(ok,msg)=>{if(!ok)throw new HttpsError('failed-precondition',msg)};
 if(actor===adminUid){
   if(d.action==='toggle'){
     check(typeof d.enabled==='boolean','स्थिति जाँचें।');
     await cfg.set({enabled:d.enabled,actor,at:new Date()});
     return {enabled:d.enabled};
   }
   check(d.action==='list','Clients खोलें।');
   let q=audit.orderBy('at','desc');
   if(d.after){
     check(typeof d.after==='string'&&/^[a-f0-9]{32}$/.test(d.after),'Refresh करें।');
     const prev=await audit.doc(d.after).get();check(prev.exists,'Refresh करें।');q=q.startAfter(prev);
   }
   const [config,page]=await Promise.all([cfg.get(),q.limit(26).get()]);
   return {enabled:config.get('enabled')!==false,rows:page.docs.slice(0,25).map(doc=>({code:doc.get('code'),actor:doc.get('actor'),at:doc.get('at').toMillis()})),after:page.size>25?page.docs[24].id:null};
 }
 check(d.action==='create','अनुमति नहीं है।');
 const id=typeof d.id==='string'?d.id.trim().toUpperCase():'';
 const name=typeof d.name==='string'?d.name.trim():'';
 check(/^[A-Z0-9_-]{3,32}$/.test(id)&&!/^__.*__$/.test(id),'Client ID में 3–32 अक्षर, अंक, - या _ रखें।');
 check(name&&name.length<=40&&!/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/.test(name),'नाम जाँचें।');
 check(typeof d.password==='string'&&d.password.trim().length>=8&&d.password.length<=128,'पासवर्ड 8–128 अक्षर का रखें।');
 const token=await auth.verifyIdToken((request.rawRequest.headers.authorization||'').replace(/^Bearer /i,''),true).catch(()=>null);
 check(token?.uid===actor,'दोबारा लॉगिन करें।');
 const login=ref('walletLoginIds',id);
 async function validate(tx){
   const [config,w,owner,existing,agent,session]=await tx.getAll(cfg,ref('walletClients',actor),ref('walletAgentOwners',actor),login,ref('walletAgents',actor),ref('loginSessions',actor));
   check(config.get('enabled')!==false,'Admin ने Add Friend बंद किया है।');
   check(!agent.exists&&w.get('active')===true&&!w.get('deleted')&&!w.get('deletedAt')&&session.get('time')===token.auth_time,'सक्रिय Client से लॉगिन करें।');
   check(!existing.exists,'यह Client ID पहले से है। दूसरी ID चुनें।');
   if(!owner.exists)return null;
   const agentUid=owner.get('agentUid');
   check(typeof agentUid==='string'&&agentUid&&(await tx.get(ref('walletAgents',agentUid))).get('active')===true,'Agent लॉक है।');
   return agentUid;
 }
 await db.runTransaction(validate);
 const uid=friendUid().replaceAll('-',''),email=uid+'@clients.lucky-lottery.invalid';
 await auth.createUser({uid,email,password:d.password,displayName:name});
 try{
   await db.runTransaction(async tx=>{
     const agentUid=await validate(tx);
     tx.create(login,{email,uid});
     if(agentUid)tx.create(ref('walletAgentOwners',uid),{agentUid,code:id,name});
     tx.create(ref('walletCommissionPreferences',uid),initialCommission());
     tx.create(ref('walletClients',uid),{principalCoins:0,commissionCoins:0,active:true,lastTransactionId:''});
     tx.create(audit.doc(uid),{actor,agentUid,code:id,at:new Date()});
   });
 }catch(error){
   if((await login.get()).get('uid')!==uid){
     await auth.deleteUser(uid);
     throw error;
   }
 }
 return {id};
});

import {onDocumentWritten} from 'firebase-functions/v2/firestore';
import {scan,delta} from './wallet-audit.mjs';
import {createHash as auditHash} from 'node:crypto';
const auditReports=db.collection('walletAuditReports'),auditAlerts=db.collection('walletAuditAlerts');
const auditConfig=db.collection('coinTransferConfig').doc('main');
async function doAudit(source,id){
 const ref=auditReports.doc(id),at=Date.now();
 try{
   const result=await scan(db);
   const report={...result,source,at,ok:true};
   await ref.set(report);return report;
 }catch(e){
   console.error('Coin reconciliation failed',e.code);
   await ref.set({at,source,ok:false});
   throw new HttpsError('internal','जाँच पूरी नहीं हुई। फिर कोशिश करें।');
 }
}
export const dailyCoinAudit=onSchedule({region:options.region,schedule:'5 0 * * *',timeZone:'Asia/Kolkata',timeoutSeconds:360,memory:'1GiB',maxInstances:1},async()=>{
 await doAudit('daily',new Date(Date.now()+19800000).toISOString().slice(0,10));
});
export const watchCoinBalance=onDocumentWritten({region:options.region,document:'walletClients/{uid}',retry:true},async event=>{
 const before=event.data?.before,after=event.data?.after;
 if(!after)return;
 const uid=event.params.uid;
 const diff=k=>(after.get(k)??0)-(before.get(k)??0);
 const m=diff('principalCoins'),c=diff('commissionCoins');
 if(!m&&!c&&after.exists)return;
 const id=after.get('lastTransactionId');
 let reason=after.exists?'बदलाव का रिकॉर्ड नहीं मिला':'Wallet हटाया गया';
 if(after.exists&&typeof id==='string'&&id&&!id.includes('/')&&id!==before.get('lastTransactionId')){
   const ref=after.ref.collection('transactions');
   const item=await ref.doc(id).get();
   if(item.exists&&item.createTime.isEqual(after.updateTime)){
     const d=delta(item.data());
     if(d&&m&&c&&id.startsWith('transfer_')&&id.endsWith('_commission')){
       const other=await ref.doc(id.slice(0,-10)+'principal').get();
       const p=other.exists&&other.createTime.isEqual(after.updateTime)&&delta(other.data());
       if(p&&p[0]===m&&d[1]===c)return;
     }
     if(d&&m===d[0]&&c===d[1])return;
     reason='बदलाव और रसीद में अंतर';
   }
 }
 const key=auditHash('sha256').update(event.id).digest('hex');
 await auditAlerts.doc(key).set({uid,reason,m,c,at:Date.parse(event.time),ref:String(id||'').slice(-14)});
});
export const coinAudit=onCall({...options,timeoutSeconds:360,memory:'1GiB',concurrency:4},async request=>{
 const actor=requireUser(request,true),{action,locked}=request.data||{};
 if(action==='lock'){
   if(typeof locked!=='boolean')throw new HttpsError('invalid-argument','स्थिति जाँचें।');
   const batch=db.batch();
   batch.set(auditConfig,{emergency:locked},{merge:true});
   batch.create(db.collection('walletAuditActions').doc(),{actor,locked,at:Date.now()});
   await batch.commit();
 }else if(action==='run')await doAudit('manual',auditReports.doc().id);
 else if(action!=='status')throw new HttpsError('invalid-argument','Unknown action');
 const [state,reports,alerts]=await Promise.all([auditConfig.get(),auditReports.orderBy('at','desc').limit(7).get(),auditAlerts.orderBy('at','desc').limit(20).get()]);
 return {locked:state.get('emergency')===true,enabled:state.get('enabled')!==false,reports:reports.docs.map(x=>x.data()),alerts:alerts.docs.map(x=>x.data())};
});
