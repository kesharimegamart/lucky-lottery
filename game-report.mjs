import { HttpsError } from 'firebase-functions/v2/https';

const blank=()=>({spent:0,paid:0,pending:0,refund:0,net:0});
function record(sum,row,field){
  const cost=row.cost;
  if(!Number.isSafeInteger(cost)||cost<0)throw Error('Invalid entry cost');
  if(row.status==='pending'){sum.pending+=cost;return}
  if(row.status==='refunded'){sum.refund+=cost;return}
  const paid=row[field]??(row.status==='lost'?0:null);
  if(!['won','lost'].includes(row.status)||!Number.isSafeInteger(paid)||paid<0)throw Error('Invalid settlement');
  sum.spent+=cost;sum.paid+=paid;sum.net+=paid-cost;
}
async function pooled(items,fn){
  let i=0;
  await Promise.all(Array.from({length:Math.min(10,items.length)},async()=>{
    while(i<items.length)await fn(items[i++]);
  }));
}
// The server determines the directory. Never trust a submitted agent or client ID.
export async function gameReport(db,actor,admin){
  const agents=db.collection('walletAgents'),owners=db.collection('walletAgentOwners');
  const wallets=db.collection('walletClients');
  const who=admin?null:await agents.doc(actor).get();
  if(!admin&&who.get('active')!==true)throw new HttpsError('permission-denied','Inactive agent');
  const [links,staff,accounts,ids]=await Promise.all([
    (admin?owners:owners.where('agentUid','==',actor)).get(),
    admin?agents.select('name','code').get():null,
    admin?wallets.select().get():null,
    admin?db.collection('walletLoginIds').select('uid').get():null
  ]);
  const codes=new Map(ids?.docs.map(d=>[d.get('uid'),d.id]));
  const linked=new Map(links.docs.map(d=>[d.id,d.data()]));
  const groups=new Map(),clients=new Map(),rounds=new Map();
  function group(uid,name,code){
    const item={name,code,clients:[],cricket:blank(),lottery:blank()};
    groups.set(uid,item);return item;
  }
  for(const d of admin?staff.docs:[who])group(d.id,d.get('name')||'',d.get('code')||d.id);
  for(const d of (accounts||links).docs){
    const uid=d.id,link=linked.get(uid),owner=link?.agentUid||'';
    const team=groups.get(owner)||group(owner,owner?'पुराना एजेंट':'Direct',owner);
    const client={code:link?.code||codes.get(uid)||uid,name:link?.name||'',cricket:blank(),lottery:blank()};
    clients.set(uid,client);team.clients.push(client);
  }
  // Lottery carts debit once for multiple selections. Use the wallet only to
  // locate rounds, then count individual settled entries, including losses.
  await pooled([...clients],async([uid,client])=>{
    const [cricket,ledger]=await Promise.all([
      db.collection('cricketUsers').doc(uid).collection('entries').select('cost','credited','status').get(),
      wallets.doc(uid).collection('transactions').where('reason','==','round_entry').select('roundId').get()
    ]);
    for(const doc of cricket.docs)record(client.cricket,doc.data(),'credited');
    for(const doc of ledger.docs){
      const id=doc.get('roundId');
      if(!id)continue;
      if(!rounds.has(id))rounds.set(id,new Set());
      rounds.get(id).add(uid);
    }
  });
  const chunks=[];
  for(const [id,set] of rounds){
    const ids=[...set];
    for(let i=0;i<ids.length;i+=30)chunks.push([id,ids.slice(i,i+30)]);
  }
  await pooled(chunks,async([id,uids])=>{
    const rows=await db.collection('coinRounds').doc(id).collection('customerEntries')
      .where('uid','in',uids).select('uid','cost','creditedCoins','status').get();
    for(const d of rows.docs)record(clients.get(d.get('uid')).lottery,d.data(),'creditedCoins');
  });
  for(const team of groups.values())for(const c of team.clients)
    for(const game of ['cricket','lottery'])for(const key of Object.keys(team[game]))team[game][key]+=c[game][key];
  return {groups:[...groups.values()]};
}
