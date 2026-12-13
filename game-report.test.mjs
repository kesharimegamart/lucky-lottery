import assert from 'node:assert/strict';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { manageAgentWallet } from './agent-wallet.mjs';
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^127\.0\.0\.1:/);
const db=getFirestore(initializeApp({projectId:'demo-report-'+Date.now()}));
const read=(actor,admin=false)=>manageAgentWallet(db,null,actor,admin,{action:'gameReport',agentUid:'b',clientUid:'z'});
const set=(path,data)=>db.doc(path).set(data);
try{
 for(const uid of ['a','b'])await set('walletAgents/'+uid,{name:uid,code:uid,active:true});
 for(const uid of ['x','y','z','direct']){
  await set('walletClients/'+uid,{principalCoins:123});
  if(uid!=='direct')await set('walletAgentOwners/'+uid,{code:uid,agentUid:uid==='z'?'b':'a'});
  await set('walletClients/'+uid+'/transactions/cart',{reason:'round_entry',roundId:'r'});
  await set('coinRounds/r/customerEntries/'+uid,{uid,status:'lost',cost:100,creditedCoins:0});
 }
 await set('coinRounds/r/customerEntries/w',{uid:'x',status:'won',cost:100,creditedCoins:900});
 const add=(uid,k,status,cost,credited)=>set('cricketUsers/'+uid+'/entries/'+k,{status,cost,credited});
 await add('x',1,'won',1000,9900);await add('x',2,'pending',300,0);await add('x',3,'refunded',400,400);
 await add('y',1,'lost',3000,0);await add('z',1,'won',100,990);
 const {groups}=await read('a');
 assert.equal(groups.length,1);assert.equal(groups[0].clients.length,2);
 assert.deepEqual(groups[0].cricket,{net:5900,spent:4000,paid:9900,pending:300,refund:400});
 assert.equal(groups[0].lottery.net,600);
 await add('x',1,'lost',1000,0);
 assert.equal((await read('a')).groups[0].cricket.net,-4000);
 await set('walletAgents/a',{active:false,code:'a'});
 for(const uid of ['a','x','no'])await assert.rejects(read(uid),e=>e.code==='permission-denied');
 const all=(await read('admin',true)).groups;
 assert.equal(all.length,3);assert.equal(all.find(g=>g.code==='b').cricket.net,890);
 assert.equal(all.find(g=>g.name==='Direct').lottery.net,-100);
 console.log('PASS game report: agent scope, admin, direct, carts, pending, refunds, correction, locked');
}finally{await db.terminate()}
