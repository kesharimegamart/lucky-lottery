import {strict as assert} from 'node:assert';
import {walletPage,summarize} from './cricket-history.mjs';
const tx=(id,reason,amount,pick='1',slot='1 / 6')=>({
  matchId:id,cricket:'A vs B | 12 Dec · '+slot+' ov · '+pick,reason,amount,
  type:reason==='round_entry'||reason==='cricket_adjustment'?'principal_deduct':'principal_add'
});
const rows=[...Array.from({length:56},()=>tx('one','round_entry',100)),tx('one','round_win',990),
  tx('one','round_entry',2000,'01','1 / 20'),tx('one','round_refund',2000,'01','1 / 20'),
  tx('one','cricket_adjustment',990,'56 → 57')];
const s=summarize(rows);
assert.deepEqual([s.count,s.spent,s.returned,s.adjust,s.net],[57,7600,2990,-990,-5600]);
assert.deepEqual(s.items.map(i=>i.pick),['1','56 → 57','01']);
assert.equal(s.items[0].records.length,57);
const docs=[...rows,...Array.from({length:30},()=>({})),tx('two','round_entry',200),rows[1],{roundId:'123'},{roundId:'123'}].map((row,i)=>({i,data:()=>row}));
for(const admin of [true,false]){
  const visible=[];
  let page;
  do{
    page=await walletPage(async(after,n)=>docs.slice((after?.i??-1)+1,(after?.i??-1)+1+n),admin?25:5,page,admin);
    assert.ok(page.docs.length);
    visible.push(...page.docs);
  }while(page.more);
  assert.deepEqual(visible.map(d=>d.data().matchId).filter(Boolean),['one','two']);
  assert.equal(visible.length,admin?33:34);
}
