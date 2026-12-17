import {randomBytes,scryptSync,timingSafeEqual} from 'node:crypto';
import {HttpsError} from 'firebase-functions/v2/https';

const check=(ok,msg='अनुरोध सही नहीं है।')=>{if(!ok)throw new HttpsError('failed-precondition',msg)};
const coins=n=>Number.isSafeInteger(n)&&n>=0;
const digest=(pin,salt)=>scryptSync(pin,salt,32);
const code=()=> 'LL:'+randomBytes(6).toString('hex').toUpperCase();
const day=t=>new Date(t+19800000).toISOString().slice(0,10);
const validId=id=>typeof id==='string'&&/^(LL:[0-9A-F]{12}|[A-Z0-9_-]{3,32})$/.test(id);
const clean=name=>String(name||'').replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g,'').trim().slice(0,48);
export async function transfers(db,auth,identity,admin,d){
 const uid=identity.uid,a=d.action;
 const ref=(col,id)=>db.collection(col).doc(id);
 const cfg=ref('coinTransferConfig','main'),privateRef=u=>ref('coinTransferUsers',u),wallet=u=>ref('walletClients',u);
 const settings=s=>({enabled:s.get('enabled')!==false&&s.get('emergency')!==true,limit:s.get('limit')??0});
 async function resolve(id){
  check(validId(id),'Transfer ID या Client ID जाँचें।');
  const to=(await ref(id.startsWith('LL:')?'coinTransferIds':'walletLoginIds',id).get()).get('uid');
  check(typeof to==='string'&&to!==uid,to===uid?'अपने Wallet में ट्रांसफर नहीं कर सकते।':'Client नहीं मिला।');
  return to;
 }
 async function allowed(tx,u){
  const [w,owner,p]=await tx.getAll(wallet(u),ref('walletAgentOwners',u),privateRef(u));
  check(w.get('active')===true&&!w.get('deleted')&&!w.get('deletedAt'),'Wallet उपलब्ध नहीं है।');
  if(owner.exists)check((await tx.get(ref('walletAgents',owner.get('agentUid')))).get('active')===true,'Agent लॉक है।');
  check(!p.get('blocked'),'इस खाते पर ट्रांसफर बंद है।');
  return {w,p};
 }
 if(['settings','save','history','block','inspect'].includes(a)){
  if(!admin)throw new HttpsError('permission-denied','Admin only');
  if(a==='settings'){const doc=await cfg.get();return {...settings(doc),enabled:doc.get('enabled')!==false}}
  if(a==='save'){
   check(typeof d.enabled==='boolean'&&coins(d.limit));
   await cfg.set({enabled:d.enabled,limit:d.limit,by:uid,at:new Date()},{merge:true});return {ok:true};
  }
  if(a==='history'){
   let q=db.collection('coinTransfers').orderBy('createdAt','desc');
   if(d.cursor){check(typeof d.cursor==='string'&&/^[\w-]{20,180}$/.test(d.cursor));const start=await ref('coinTransfers',d.cursor).get();check(start.exists);q=q.startAfter(start)}
   const list=await q.limit(26).get();
   return {rows:list.docs.slice(0,25).map(s=>({...s.data(),createdAt:s.get('createdAt').toMillis(),id:s.id})),cursor:list.size>25?list.docs[24].id:null};
  }
  const to=await resolve(d.id);
  check((await wallet(to).get()).exists,'Client नहीं मिला।');
  if(a==='block'){
   check(typeof d.blocked==='boolean'&&to===d.to);
   await privateRef(to).set({blocked:d.blocked,by:uid,updatedAt:new Date()},{merge:true});
  }
  return {to,name:clean((await auth.getUser(to)).displayName)||d.id,blocked:(await privateRef(to).get()).get('blocked')===true};
 }
 check(!admin&&['profile','pin','lookup','send','status','discard'].includes(a));
 const me=privateRef(uid);
 const request=typeof d.requestId==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(d.requestId)?ref('coinTransfers',uid+'_'+d.requestId):null;
 if(a==='discard'){
  check(request);
  return db.runTransaction(async tx=>{
   const r=await tx.get(request);
   if(r.exists)return {done:true};
   tx.set(ref('coinTransferVoids',request.id),{createdAt:new Date()});return {done:false};
  });
 }
 if(a==='status'){
  check(request);const r=await request.get();
  return {done:r.exists,requestId:d.requestId};
 }
 if(a==='profile'){
  return db.runTransaction(async tx=>{
   const {p,w}=await allowed(tx,uid),config=settings(await tx.get(cfg));
   const id=p.get('id')||code();
   if(!p.get('id')){tx.create(ref('coinTransferIds',id),{uid});tx.set(me,{id},{merge:true})}
   return {...config,id,hasPin:!!p.get('hash'),mool:w.get('principalCoins'),commission:w.get('commissionCoins'),used:p.get('day')===day(Date.now())?p.get('used')||0:0};
  });
 }
 check(typeof d.pin==='string'&&/^\d{6}$/.test(d.pin)||a==='lookup','6 अंकों का PIN डालें।');
 if(a==='pin'){
  const age=Date.now()/1000-identity.token.auth_time;
  check(age>=-30&&age<180&&identity.token.firebase?.sign_in_provider==='password','पासवर्ड से दोबारा पुष्टि करें।');
  const salt=randomBytes(16).toString('hex'),hash=digest(d.pin,salt).toString('hex');
  return db.runTransaction(async tx=>{
   const {p}=await allowed(tx,uid);
   check(!(p.get('until')>Date.now()),'PIN लॉक है। 15 मिनट बाद कोशिश करें।');
   check(!p.get('pinAuth')||identity.token.auth_time>p.get('pinAuth'),'पासवर्ड से फिर पुष्टि करें।');
   tx.set(me,{hash,salt,pinAuth:identity.token.auth_time,fail:0,until:0},{merge:true});return {ok:true};
  });
 }
 if(a==='lookup'){
  await db.runTransaction(async tx=>{
   const {p}=await allowed(tx,uid);check(settings(await tx.get(cfg)).enabled,'ट्रांसफर बंद है।');
   const minute=Math.floor(Date.now()/60000),count=p.get('minute')===minute?p.get('count'):0;
   check(count<12,'एक मिनट बाद कोशिश करें।');tx.set(me,{minute,count:count+1},{merge:true});
  });
 }
 const to=await resolve(d.id);
 const receiver=await auth.getUser(to);
 check(!receiver.disabled,'Client उपलब्ध नहीं है।');
 const name=clean(receiver.displayName)||d.id;
 if(a==='lookup'){
  await db.runTransaction(tx=>allowed(tx,to));
  return {name,to,id:d.id};
 }
 const {mool,commission}=d,total=mool+commission;
 check(request&&to===d.to&&name===d.name&&coins(mool)&&coins(commission)&&coins(total)&&total>0,'ID और Coins फिर जाँचें।');
 const sender=await auth.getUser(uid);
 check(!sender.disabled,'Wallet उपलब्ध नहीं है।');
 const senderName=clean(sender.displayName);
 const result=await db.runTransaction(async tx=>{
  const [receipt,config,session]=await tx.getAll(request,cfg,ref('loginSessions',uid));
  if(receipt.exists){
   check(receipt.get('to')===to&&receipt.get('mool')===mool&&receipt.get('commission')===commission,'पुरानी रसीद की जानकारी अलग है।');
   return {ok:true,requestId:d.requestId};
  }
  check(!(await tx.get(ref('coinTransferVoids',request.id))).exists,'यह प्रयास बंद है। नया ट्रांसफर बनाएँ।');
  check(session.get('time')===identity.token.auth_time,'दोबारा लॉगिन करें।');
  const {enabled,limit}=settings(config);check(enabled,'Admin ने ट्रांसफर बंद किया है।');
  const {w:from,p}=await allowed(tx,uid);
  const {w:dest,p:target}=await allowed(tx,to);
  const now=Date.now(),today=day(now);
  check(p.get('id')&&p.get('hash'),'पहले अपना PIN बनाएँ।');
  check(!(p.get('until')>now),'PIN लॉक है। 15 मिनट बाद कोशिश करें।');
  if(!timingSafeEqual(digest(d.pin,p.get('salt')),Buffer.from(p.get('hash'),'hex'))){
   const fail=(p.get('fail')||0)+1;
   tx.update(me,fail>=5?{fail:0,until:now+900000}:{fail});
   return {error:fail>=5?'15 मिनट के लिए PIN लॉक हो गया।':'गलत PIN · '+(5-fail)+' प्रयास बाकी'};
  }
  const used=(p.get('day')===today?p.get('used')||0:0)+total;
  check(coins(used)&&(!limit||used<=limit),'आज की ट्रांसफर सीमा पूरी हो गई।');
  const fromId=p.get('id'),toId=target.get('id')||code(),createdAt=new Date(now);
  if(!target.get('id')){tx.create(ref('coinTransferIds',toId),{uid:to});tx.set(privateRef(to),{id:toId},{merge:true})}
  for(const [snap,sign,other] of [[from,-1,toId],[dest,1,fromId]]){
   const principalCoins=snap.get('principalCoins')+sign*mool,commissionCoins=snap.get('commissionCoins')+sign*commission;
   check(coins(principalCoins)&&coins(commissionCoins)&&coins(principalCoins+commissionCoins),'मूल या Commission बैलेंस पर्याप्त नहीं है।');
   let lastTransactionId;
   for(const [bucket,amount] of [['principal',mool],['commission',commission]])if(amount){
    const line=snap.ref.collection('transactions').doc('transfer_'+request.id+'_'+bucket);
    lastTransactionId=line.id;
    tx.create(line,{type:bucket+(sign===1?'_add':'_deduct'),amount,reason:sign===1?'transfer_in':'transfer_out',other,createdAt,transferId:d.requestId,principalAfter:principalCoins,commissionAfter:commissionCoins});
   }
   tx.update(snap.ref,{principalCoins,commissionCoins,lastTransactionId});
  }
  tx.update(me,{used,day:today,fail:0,until:0});
  tx.create(request,{from:uid,to,fromId,toId,senderName,name,mool,commission,createdAt,requestId:d.requestId});
  return {ok:true,requestId:d.requestId};
 });
 check(!result.error,result.error);return result;
}
