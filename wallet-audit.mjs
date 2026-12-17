// Reconcile from a consistent snapshot. No balance writes.
const valid=n=>Number.isSafeInteger(n)&&n>=0;
const kinds={principal_add:[1,0],principal_deduct:[-1,0],commission_add:[0,1],commission_deduct:[0,-1],daily_commission:[0,1]};
export function delta(t){
 const factors=Object.hasOwn(kinds,t.type)&&kinds[t.type];
 return factors&&valid(t.amount)&&t.amount>0?factors.map(n=>n*t.amount):null;
}
export function reconcile(){
 const clients=new Map(),agents=new Map(),links=new Map(),issues=[];
 let issueCount=0,transfers=0,lines=0,totalM=0,totalC=0,totalA=0;
 function flag(uid,reason,ref='',m=null,c=null){
   issueCount++;
   if(issues.length<100)issues.push({uid,reason,ref:String(ref).slice(-14),m,c});
 }
 function wallet(id,w,agent=false){
   const m=w.principalCoins,c=agent?0:w.commissionCoins;
   if(!valid(m)||!valid(c))flag(id,'अमान्य बैलेंस');
   (agent?agents:clients).set(id,{m,c,p:0,q:0,last:agent?'':w.lastTransactionId,found:false});
   if(agent)totalA+=valid(m)?m:0;
   else{totalM+=valid(m)?m:0;totalC+=valid(c)?c:0}
 }
 function pair(uid,id,type,amount,side,extra){
   const k=JSON.stringify([uid,id]),v=JSON.stringify([type,amount,extra]);
   const prev=links.get(k);
   if(!prev)links.set(k,{uid,id,v,side});
   else{
     if(prev.side===side||prev.v!==v)flag(uid,'रसीद और एंट्री अलग हैं',id);
     links.delete(k);
   }
 }
 function receipt(id,r){
   transfers++;
   if(!valid(r.mool)||!valid(r.commission)||!(r.mool+r.commission)||r.from===r.to||id!==r.from+'_'+r.requestId)flag(r.from||'?','ट्रांसफर जाँचें',id);
   for(const [bucket,n] of [['principal',r.mool],['commission',r.commission]])if(n){
     const key='transfer_'+id+'_'+bucket;
     pair(r.from,key,bucket+'_deduct',n,1,['transfer_out',r.requestId,r.toId]);
     pair(r.to,key,bucket+'_add',n,1,['transfer_in',r.requestId,r.fromId]);
   }
 }
 function line(uid,id,t,agent=false){
   lines++;
   const w=(agent?agents:clients).get(uid);
   if(!w)return flag(uid,'Wallet नहीं मिला',id);
   if(agent){
     if(!valid(t.amount)||!t.amount||!['deposit','withdraw'].includes(t.direction))return flag(uid,'Agent रिकॉर्ड जाँचें',id);
     const n=t.direction==='deposit'?t.amount:-t.amount;
     w.p+=t.clientUid?-n:n;
     if(t.clientUid)pair(t.clientUid,'agent_'+id,n>0?'principal_add':'principal_deduct',t.amount,1,uid);
     return;
   }
   const d=delta(t);
   if(!d)return flag(uid,'अमान्य लेनदेन',id);
   w.p+=d[0];w.q+=d[1];if(w.last===id)w.found=true;
   if(id.startsWith('transfer_')||t.transferId)pair(uid,id,t.type,t.amount,2,[t.reason,t.transferId,t.other]);
   else if(id.startsWith('agent_')||t.agentUid)pair(uid,id,t.type,t.amount,2,t.agentUid);
 }
 function finish(){
   for(const [uid,w] of [...clients,...agents]){
     if(w.last&&!w.found)flag(uid,'आखिरी रिकॉर्ड नहीं मिला',w.last);
     if(![w.p,w.q].every(Number.isSafeInteger))flag(uid,'हिसाब सीमा से अधिक');
     else if(valid(w.m)&&valid(w.c)&&(w.m!==w.p||w.c!==w.q))flag(uid,'बैलेंस और रिकॉर्ड में अंतर','',w.m-w.p,w.c-w.q);
   }
   for(const x of links.values())flag(x.uid,x.side===1?'ट्रांसफर एंट्री नहीं मिली':'रसीद नहीं मिली',x.id);
   return {clients:clients.size,agents:agents.size,totalM,totalC,totalA,lines,transfers,issueCount,issues};
 }
 return {wallet,receipt,line,finish};
}
export async function scan(db){
 return db.runTransaction(async tx=>{
   const book=reconcile();
   async function each(q,handle){
     let after;
     for(;;){
       const batch=await tx.get((after?q.startAfter(after):q).limit(400));
       for(const doc of batch.docs)handle(doc);
       if(batch.size<400)break;
       after=batch.docs.at(-1);
     }
   }
   for(const name of ['walletClients','walletAgents'])await each(db.collection(name),d=>book.wallet(d.id,d.data(),name==='walletAgents'));
   await each(db.collection('coinTransfers'),d=>book.receipt(d.id,d.data()));
   await each(db.collectionGroup('transactions'),d=>{
     const [col,uid,,id,...rest]=d.ref.path.split('/');
     if(!rest.length&&['walletClients','walletAgents'].includes(col))book.line(uid,id,d.data(),col==='walletAgents');
   });
   return book.finish();
 },{readOnly:true});
}
