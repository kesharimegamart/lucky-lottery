import assert from 'node:assert/strict';
import {initializeApp} from 'firebase-admin/app';
import {getFirestore} from 'firebase-admin/firestore';
import {manageAgentWallet} from './agent-wallet.mjs';
import {checkLogin} from './session-check.mjs';
import commission from './wallet-daily-commission.cjs';
assert.match(process.env.FIRESTORE_EMULATOR_HOST||'',/^127\.0\.0\.1:/);
const db=getFirestore(initializeApp({projectId:'demo-access-'+Date.now()}));
const agentUid='a'.repeat(32),a=db.doc('walletAgents/'+agentUid);
const call=(enabled,admin=true)=>manageAgentWallet(db,null,admin?'admin':agentUid,admin,{action:'agentCommission',agentUid,enabled});
const list=async()=>(await manageAgentWallet(db,null,'admin',true,{action:'list'})).agents[0];
const wallet=id=>db.doc('walletClients/'+id);
const add=async(id,linked=true)=>{
  await wallet(id).set({active:true,principalCoins:31000,commissionCoins:5});
  if(linked)await db.doc('walletAgentOwners/'+id).set({agentUid});
};
try{
 const login=time=>checkLogin(db,{uid:agentUid,token:{auth_time:time}});
 await login(100);await login(100);await login(101);
 await assert.rejects(login(100),e=>e.code==='unauthenticated');
 await login(101);
 await a.set({name:'Agent',active:true,code:'AAA'});
 await add('one');await add('two');await add('direct',false);
 await db.doc('walletCommissionPreferences/one').set({enabled:false,changes:[{date:'2000-01-01',enabled:false}]});
 assert.equal((await list()).commissionEnabled,null);
 await assert.rejects(call(false,false),e=>e.code==='permission-denied');
 const {date}=await call(false);
 await add('new');
 assert.equal((await list()).commissionEnabled,false);
 const plus=n=>commission.istDate(commission.midnight(date)+n*86400000);
 const settle=async id=>{
   await commission.settleWallet(db,wallet(id),date,plus(1),()=>new Date());
   return (await wallet(id).get()).get('commissionCoins');
 };
 for(const id of ['one','two','new'])assert.equal(await settle(id),5);
 assert.ok(await settle('direct')>5);
 await call(true);assert.equal((await list()).commissionEnabled,true);
 await add('next');assert.ok(await settle('next')>5);
 await add('old');await db.doc('walletCommissionPreferences/old').set({enabled:false,changes:[{date:'2000-01-01',enabled:false}]});
 assert.ok(await settle('old')>5);
 assert.equal(await settle('one'),5);
 console.log('PASS older sessions denied, group override, no backfill, admin only, direct isolated, new clients');
}finally{await db.terminate()}
