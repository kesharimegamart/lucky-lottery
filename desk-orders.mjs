import {collection,query,where,onSnapshot} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js';
const fmt=n=>n.toLocaleString('en-IN');
const ist=()=>new Date(Date.now()+19800000).toISOString();
const slots=Array.from({length:23},(_,i)=>(10+Math.floor(i/2))+':'+(i%2?'30':'00'));
const css=`
:host{display:block;margin:10px 0;color:#18344e;font:13px/1.4 system-ui;font-variant-numeric:tabular-nums}
*{box-sizing:border-box}
section{padding:11px;background:white;border:1px solid #dbe4ec;border-radius:12px}
header,footer,.total{display:flex;align-items:center;justify-content:space-between;gap:6px}
header{font-weight:750;font-size:15px;margin-bottom:7px}small,footer{color:#536a80;font-size:11px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.grid>div{padding:8px;background:#f1f5fa;border-radius:8px;border-left:3px solid #b7c4ce}
strong{display:block;font-size:16px;overflow-wrap:anywhere}
.grid>.yes{background:#e4f7f0;border-color:#008474}
.yes strong,.yes b{color:#007260}
summary{cursor:pointer;color:#14577b;font-weight:650;padding:7px 0}
details{border-top:1px solid #dce5ec;margin-top:6px}
.list{max-height:220px;overflow:auto}
.item{display:grid;grid-template-columns:1.4fr .85fr 1fr;text-align:right;gap:4px;padding:6px 3px;border-bottom:1px solid #e8eef4}
.item>:first-child{text-align:left}.item.yes{background:#eefaf6}
.total{margin-top:6px;background:#163a54;color:white;padding:8px;border-radius:7px;flex-wrap:wrap}
footer{margin-top:5px}
:host{margin:0}section{padding:0;border:0}
header{font-size:16px;margin:0 0 4px}
summary{font-size:13px;min-height:38px}
summary.stats{display:grid;grid-template-columns:1fr 1fr 1.2fr auto;gap:4px;align-items:center;color:#15344e;font-weight:650}
summary.stats>*:nth-child(n+2){text-align:right}
summary.stats::after{content:'›';color:#018577;font-size:17px}
details[open]>summary.stats::after{transform:rotate(90deg)}
summary.stats::-webkit-details-marker{display:none}
details{margin:0;border-color:#edf1f5}
.list{overscroll-behavior:contain}
footer{display:none}
.ticket{background:#ecf8f5;border-left:3px solid #008373;border-radius:8px;padding:7px 9px;margin-bottom:6px;color:#114039}
.ticket small{display:block;font-size:12px;font-weight:650;overflow-wrap:anywhere;color:#21576b}
.ticket div{display:flex;align-items:center;flex-wrap:wrap;gap:4px 10px}
.ticket b{margin-right:auto}.ticket strong{font-size:14px;color:#006a58}
.empty{border-color:#b5c8d7;background:#f2f6fa;color:#435c70}
.empty strong{color:#435c70}
header{font-size:17px}
`;
function add(parent,t,value,cls){const n=document.createElement(t);n.textContent=value??'';n.className=cls||'';parent.append(n);return n}
function orders(n){return n+(n===1?' सौदा':' सौदे')}
function sum(items){return items.reduce((n,item)=>n+item.amount,0)}
function groupOrders(rows){
 const groups=new Map();
 for(const item of rows){
   let label,name='',key;
   if(item.cricket){
     const raw=String(item.cricket);
     const m=raw.match(/^(.*) · ([12])\s*\/\s*(\d+)\s*ov · /i);
     name=(m?m[1]:raw.split(' · ')[0]).split('|')[0].trim();
     label=m?(m[2]==='1'?'पहली':'दूसरी')+' पारी · '+m[3]+' ओवर':'Cricket';
     key='C'+(item.matchId||name)+'#'+(m?m[2]+'-'+m[3]:label);
   }else{
     label='Lottery · '+String(item.roundId).split('_').pop().replace('-',':');
     key='L'+item.roundId;
   }
   if(!groups.has(key))groups.set(key,{key,name,label,items:[]});
   groups.get(key).items.push(item);
 }
 return [...groups.values()].sort((a,b)=>b.key[0].localeCompare(a.key[0])||a.key.localeCompare(b.key,'en',{numeric:true}));
}
export function mountOrders(host,db,read,visible){
 const root=host.attachShadow({mode:'open'});add(root,'style',css);
 const box=add(root,'section'),top=add(box,'header',"आज के सौदे"),sync=add(top,'small');
 const area=add(box,'div'),matches=add(box,'div');
 let day='',stop,epoch=0,fixtureVersion=0,fixtures=[],lastMinute='',timer;
 const streams=new Map();
 function row(parent,label,items){
   const line=add(parent,'div',null,'item'+(items.length?' yes':''));
   add(line,'span',label);add(line,'b',orders(items.length));add(line,'b',fmt(sum(items)));
 }
 function render(){
   if(!visible())return;
   const open=area.querySelector('details')?.open,scroll=area.querySelector('.list')?.scrollTop||0;
   area.replaceChildren();lastMinute=ist().slice(11,16);
   if(!stop||[...streams.values()].some(s=>!s.rows)){sync.textContent='डेटा आ रहा है…';return}
   sync.textContent='लाइव · '+day.slice(8)+'/'+day.slice(5,7);
   const rows=[...streams.values()].flatMap(s=>s.rows);
   const lottery=rows.filter(r=>r.roundId&&!r.cricket),cricket=rows.filter(r=>r.cricket);
   const byTime=t=>lottery.filter(r=>r.roundId===day+'_'+t.replace(':','-'));
   const next=slots.find(t=>t>lastMinute);
   const grouped=groupOrders(rows);
   const show=(label,items,name)=>{
     const card=add(area,'div',null,items.length?'ticket':'ticket empty');
     if(name)add(card,'small',name);
     const line=add(card,'div');
     add(line,'b',label);add(line,'span',items.length?orders(items.length):'कोई सौदा नहीं');
     add(line,'strong',fmt(sum(items))+' Coins');
   };
   if(next&&!byTime(next).length)show('Lottery · '+next,[]);
   if(rows.length){
     for(const group of grouped)show(group.label,group.items,group.name);
   }else if(!next)show('आज',[]);
   function stat(name,items,expanded){
     const wrap=add(area,'details');wrap.open=!!expanded;
     const head=add(wrap,'summary',null,'stats');
     add(head,'b',name);add(head,'span',items.length+' एंट्री');add(head,'b',fmt(sum(items))+' Coins');
     return wrap;
   }
   const crOpen=area.dataset.cricket==='yes';
   const details=stat('Lottery',lottery,open);

   const list=add(details,'div',null,'list');
   for(const t of slots)row(list,t,byTime(t));
   list.scrollTop=scroll;
   const cr=stat('Cricket',cricket,crOpen);
   cr.ontoggle=()=>{if(cr.isConnected)area.dataset.cricket=cr.open?'yes':'no'};
   row(cr,'आज कुल',cricket);
   cr.append(matches);
   const total=add(area,'footer');add(total,'span','आज कुल · '+orders(rows.length));add(total,'b',fmt(sum(rows))+' Coins');
 }
 async function cricket(){
   clearTimeout(timer);
   const v=++fixtureVersion;
   if(!visible())return;
   const open=matches.querySelector('details')?.open;
   const live=fixtures.filter(m=>!m.paused&&Object.values(m.board).some(s=>!s.archived&&s.state==='open'));
   if(!live.length){matches.replaceChildren();return}
   try{
     const results=await Promise.all(live.map(m=>read({action:'report',matchId:m.id})));
     if(!visible()||v!==fixtureVersion)return;
     matches.replaceChildren();
     const details=add(matches,'details');details.open=!!open;
     const head=add(details,'summary');const list=add(details,'div',null,'list');
     let n=0,count=0;
     live.forEach((m,i)=>{
       add(list,'b',m.name.split('|')[0]);
       for(const k of Object.keys(m.board).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}))){
         if(m.board[k].state!=='open'||m.board[k].archived)continue;
         const items=results[i].data.entries.filter(r=>r.slot===k).map(r=>({amount:r.cost}));
         row(list,(k[0]==='1'?'पहली':'दूसरी')+' · '+k.slice(2)+' ओवर',items);n++;count+=items.length;
       }
     });
     head.textContent='Cricket · '+n+' खुले स्लॉट · '+orders(count);
   }catch{if(v===fixtureVersion)matches.textContent='Cricket · Refresh करें'}
 }
 function reset(){
   epoch++;fixtureVersion++;clearTimeout(timer);stop?.();stop=null;
   for(const s of streams.values())s.end();streams.clear();
   area.replaceChildren();matches.replaceChildren();area.dataset.cricket='no';sync.textContent='';fixtures=[];
 }
 function failed(token){
   if(epoch!==token)return;
   reset();sync.textContent='डेटा उपलब्ध नहीं · Refresh करें';
 }
 function start(force=false){
   if(!visible()){reset();return}
   if(!navigator.onLine){offline();return}
   if(stop&&!force&&day===ist().slice(0,10)){if(lastMinute!==ist().slice(11,16))render();return}
   const keep=fixtures;reset();fixtures=keep;day=ist().slice(0,10);
   const token=epoch,midnight=new Date(day+'T00:00:00+05:30');
   sync.textContent='•••';
   stop=onSnapshot(collection(db,'walletClients'),{includeMetadataChanges:true},snap=>{
     if(token!==epoch)return;
     if(snap.metadata.fromCache){sync.textContent='ऑफ़लाइन';return}
     for(const c of snap.docChanges()){
       const uid=c.doc.id;
       if(c.type==='removed'){streams.get(uid)?.end();streams.delete(uid);continue}
       if(streams.has(uid))continue;
       const s={};streams.set(uid,s);
       const q=query(collection(db,'walletClients',uid,'transactions'),where('createdAt','>=',midnight),where('createdAt','<',new Date(+midnight+86400000)));
       s.end=onSnapshot(q,{includeMetadataChanges:true},result=>{
         if(token!==epoch)return;
         if(result.metadata.fromCache){s.rows=null;sync.textContent='कनेक्शन जाँचें';return}
         const previous=s.rows;
         s.rows=result.docs.map(d=>d.data()).filter(r=>r.reason==='round_entry'&&r.type==='principal_deduct'&&(r.cricket||r.roundId));
         if(s.rows.some(r=>r.cricket)&&(!previous||s.rows.length!==previous.length)){
           clearTimeout(timer);timer=setTimeout(cricket,700);
         }
         render();
       },()=>failed(token));
     }
     render();
   },()=>failed(token));
   if(keep.length)cricket();
 }
 function offline(){
   const keep=fixtures;reset();fixtures=keep;
   if(visible())sync.textContent='ऑफ़लाइन';
 }
 window.addEventListener('offline',offline);
 window.addEventListener('online',()=>start(true));
 document.addEventListener('visibilitychange',()=>start());
 setInterval(()=>{if(stop)start()},5000);
 start();
 return {start,fixtures(list){fixtures=list;cricket()}};
}
