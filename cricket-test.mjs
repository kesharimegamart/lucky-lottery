import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { cricketAction, settleJob, slots, credit } from './cricket.mjs';

assert.match(process.env.FIRESTORE_EMULATOR_HOST || '',/^127\.0\.0\.1:\d+$/);
const db=getFirestore(initializeApp({projectId:'demo-t20-'+randomUUID().slice(0,8)}));
const wallet=db.doc('walletClients/testUser');
const agent=db.doc('walletAgents/agent');
const id=randomUUID();
const send=(data,isAdmin=true)=>cricketAction(db,isAdmin?'admin':'testUser',isAdmin,{matchId:id,...data});
const balance=async()=> (await wallet.get()).get('principalCoins');
const action=(slot,action,expected,score)=>send({slot,action,expected,score});
const enter=(slot,market,pick,requestId=randomUUID())=>send({slot,market,pick,requestId,action:'enter'},false);
const settle=slot=>settleJob(db,db.doc('cricketJobs/'+id+'_'+slot));
try {
  await wallet.set({active:true,principalCoins:1000,commissionCoins:17,lastTransactionId:''});
  await db.doc('walletAgentOwners/testUser').set({agentUid:'agent'});
  await agent.set({active:true});
  await assert.rejects(send({action:'create'},false),/Admin/);
  await send({action:'create',name:'A vs B',requestId:id,matchId:null});
  assert.deepEqual(Object.keys((await send({action:'view'})).match.board).sort(),[...slots].sort());
  await assert.rejects(send({action:'create',requestId:randomUUID(),name:'C vs D'}));
  await assert.rejects(enter('1-6','single','7'));
  for (const s of slots) {
    await action(s,'open','ready');
    if (s!=='1-20') await assert.rejects(enter(s,'double','57'));
  }
  assert.ok((await db.doc('settings/cricketNotice').get()).exists);
  await db.doc('walletClients/direct').set({active:true,principalCoins:99,commissionCoins:0});
  const direct=()=>cricketAction(db,'direct',false,{action:'enter',slot:'1-6',matchId:id,requestId:randomUUID(),market:'single',pick:'0'});
  await assert.rejects(direct(),/Coins/);
  await db.doc('walletClients/direct').update({principalCoins:100});
  await direct();
  assert.equal((await db.doc('walletClients/direct').get()).get('principalCoins'),0);
  await agent.update({active:false});
  await assert.rejects(enter('1-6','single','7'),/Agent/);
  await agent.update({active:true});
  await wallet.update({active:false});
  await assert.rejects(enter('1-6','single','7'),/Wallet/);
  await wallet.update({active:true});
  await db.doc('roundEntryConfig/categories').set({single:true});
  await assert.rejects(enter('1-6','single','7'),/locked/);
  await db.doc('roundEntryConfig/categories').set({single:false});
  await assert.rejects(enter('1-20','double','7'));
  await assert.rejects(action('1-20','result','open',157));
  await assert.rejects(send({action:'cancel',slot:'1-20',expected:'open'},false));
  const requestId=randomUUID();
  await Promise.all([1,2].map(()=>enter('1-20','double','57',requestId)));
  assert.equal(await balance(),900);
  await assert.rejects(enter('1-20','single','7',requestId));
  await enter('1-20','single','7');
  await enter('1-20','parity','odd');
  await enter('1-20','parity','even');
  await action('1-20','lock','open');
  await assert.rejects(enter('1-20','single','7'));
  await assert.rejects(action('1-20','result','locked',-1));
  await action('1-20','result','locked',157);
  await assert.rejects(action('1-20','cancel','locked'));
  await Promise.all([settle('1-20'),settle('1-20')]);
  await settle('1-20');
  assert.equal(await balance(),600+5000+990+199);
  await assert.rejects(action('1-20','cancel','result'));
  await enter('1-15','parity','even');
  await enter('1-15','single','0');
  await wallet.update({active:false});
  await action('1-15','cancel','open');
  await settle('1-15'); await settle('1-15');
  assert.equal(await balance(),6789);
  assert.equal((await wallet.get()).get('commissionCoins'),17);
  await wallet.update({active:true});
  const view=await send({action:'view'},false);
  assert.equal(view.entries.filter(e=>e.status==='refunded').length,2);
  assert.equal(view.entries.filter(e=>e.status==='won').length,3);
  assert.equal(view.entries.filter(e=>e.status==='lost').length,1);
  assert.equal(view.match.board['1-15'].state,'cancelled');
  assert.equal(view.match.board['1-20'].state,'result');
  assert.equal((await wallet.collection('transactions').get()).size,11);
  for(const s of ['1-6','1-10','2-6','2-10']) {
    await action(s,'lock','open'); await action(s,'cancel','locked'); await settle(s);
  }
  assert.equal((await db.doc('walletClients/direct').get()).get('principalCoins'),100);
  await send({action:'create',name:'Next',requestId:randomUUID()});
  await assert.rejects(enter('1-6','single','1'));
  for(const score of [0,7,10,100,157,200]) {
    assert.equal(credit({market:'double',pick:String(score%100).padStart(2,'0'),prize:5000},score),5000);
    assert.equal(credit({market:'parity',pick:score%2?'odd':'even',prize:199},score),199);
  }
  console.log('PASS six slots, permissions, locks, payouts, history, refunds, concurrency, next match');
} finally {await db.terminate()}
