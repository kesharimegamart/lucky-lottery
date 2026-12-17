import {picker,sendPicks} from './double-picks.mjs?v=18';
import {entriesForTransaction} from './round-history.mjs';
import {categories,exactEntryPositions,entryCutoffMs} from './round-rules.mjs';
import {keysOf,longOf} from './cricket-formats.mjs';
import {getFunctions,httpsCallable} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-functions.js';
import {getFirestore,collection,query,where,limit,orderBy,getDocs,startAfter} from 'https://www.gstatic.com/firebasejs/13.2.0/firebase-firestore.js';
import {walletPage,cricketLedger,lotteryLedger} from './cricket-history.mjs?v=18';
const css=`
:host{color-scheme:dark}
*{box-sizing:border-box;min-width:0}
dialog{position:fixed;inset:auto 0 0;margin:0 auto;border:1px solid #dbab5c;border-bottom:0;background:linear-gradient(145deg,#481416,#210c0d 77%);color:#fff2d8;width:min(100%,540px);max-width:100%;max-height:84dvh;border-radius:21px 21px 0 0;padding:0 15px calc(12px + env(safe-area-inset-bottom));font:14px/1.35 system-ui,sans-serif;overscroll-behavior:contain;box-shadow:0 -8px 35px #0006;overflow:auto}
dialog::backdrop{background:#0b040643}
@media(prefers-reduced-motion:no-preference){dialog[open]{animation:rise .18s ease-out}@keyframes rise{from{transform:translateY(35%);opacity:.5}}}
header{position:sticky;top:0;z-index:1;background:#421416;padding:16px 0 9px;border-bottom:1px solid #ffdc8533;display:flex;align-items:center;gap:8px;margin-bottom:9px}
header:before{content:'';position:absolute;top:7px;left:44%;width:12%;height:4px;border-radius:6px;background:#ac8957}
header>div{flex:1}h2{margin:0;font-size:18px;overflow-wrap:anywhere}small{display:block;font-size:12px;color:#e6cbb4;margin:2px 0}
button,input,select,a{font:inherit;color:inherit;background:#2a1011;border:1px solid #a87c4e;border-radius:9px;min-height:38px;font-weight:650;text-align:center;padding:5px;cursor:pointer;touch-action:manipulation}
input,select{font-size:16px;max-width:100%}button:disabled{opacity:.55;cursor:default}
button.active,.primary{background:linear-gradient(#ffe581,#ffc43c);border-color:#ffdb69;color:#351300}
header button{font-size:25px;padding:0;width:38px;background:transparent;border:0;color:#ffde88}
header b{font-size:11px;background:#14634d;color:#cdffdc;padding:4px 8px;border-radius:6px}
.row,.line,.grid{display:flex;align-items:center;gap:6px;margin:6px 0}
#time{flex:1;min-height:40px}.row:has(#time) label{flex-basis:auto;white-space:nowrap}.row>*{flex:1}.row>label{flex:0 0 63px;font-size:12px;font-weight:650}
.line{justify-content:space-between;flex-wrap:wrap;padding:6px 0;font-weight:650}
.line strong{color:#97edba}.line em{font-style:normal;color:#ffac9f}
.tabs{border-block:1px solid #ffdc8550;margin:10px 0;gap:0}
.tabs button{border:0;background:none;color:#fff2d8;border-radius:0;border-bottom:2px solid transparent}
.tabs .active{color:#ffdc59;border-color:#ffcf4e}
.grid{display:grid;grid-template-columns:repeat(5,1fr);gap:6px}
.grid button{font-size:17px;min-height:40px}
.primary{width:100%;min-height:44px;font-size:17px}
input{background:#200b0d;width:100%}
output{display:block;color:#ffe698;margin:6px 0;font-weight:650}
output:empty{display:none}
section{padding:7px 0;border-top:1px solid #dca76155}
a{display:block;margin-top:9px;text-decoration:none;color:#ffda78;padding:9px}
footer{color:#dabca7;font-size:11px;text-align:center;padding-top:6px}
@media(max-height:650px),(max-width:345px){dialog{padding-inline:10px;font-size:13px}h2{font-size:16px}.row{gap:4px}button,.grid button{min-height:34px;padding:4px}.tabs{margin:6px 0}}
`;
function el(p,t,value,cls){
 const n=document.createElement(t);n.textContent=value??'';n.className=cls||'';p.append(n);return n;
}
function button(p,text,fn,active){
 const n=el(p,'button',text,active?'active':'');n.type='button';n.onclick=fn;
 if(active!==undefined)n.setAttribute('aria-pressed',String(!!active));return n;
}
const fmt=x=>Number(x).toLocaleString('en-IN');
const fields=(n,len)=>{n.inputMode='numeric';n.maxLength=len;n.oninput=()=>{n.value=n.value.replace(/\D/g,'').slice(0,len)};return n};
const requests=new Map();
export function mountSheet(app,auth){
 const host=el(document.body,'div'),root=host.attachShadow({mode:'open'});
 el(root,'style',css);const d=el(root,'dialog');d.setAttribute('aria-labelledby','title');
 const head=el(d,'header'),info=el(head,'div'),title=el(info,'h2'),sub=el(info,'small'),state=el(head,'b');
 title.id='title';
 const close=button(head,'×',()=>d.close());close.setAttribute('aria-label','बंद करें');
 const body=el(d,'div'),msg=el(d,'output'),footer=el(d,'footer','Virtual Coins Only');
 const functions=getFunctions(app,'asia-south1'),db=getFirestore(app);
 const api=(name,data)=>httpsCallable(functions,name)(data).then(r=>r.data);
 let version=0,user,wallet,matches=[],focusMatch,kind='',busy=false,previous='';
 const strip=document.createElement('div');
 strip.hidden=true;strip.style.order='-150';
 document.querySelector('main.wrap').prepend(strip);
 const bar=strip.attachShadow({mode:'open'});
 bar.innerHTML=`<style>
 :host{display:block}:host([hidden]){display:none!important}
 section{display:flex;align-items:center;gap:6px;padding:8px;border:1px solid #c18b46;border-radius:15px;background:linear-gradient(115deg,#501818,#251011);color:#ffe3a0;font:600 13px system-ui}
 button{font:inherit;cursor:pointer;color:inherit;min-height:44px;padding:0 10px;background:#291011;border:1px solid #edc376;border-radius:10px}
 button:first-child{flex:1;text-align:left;padding:0 3px;border:none;background:none;min-width:0;overflow-wrap:anywhere}
 b,small{display:block}b{font-size:20px;line-height:1.2}small{color:#f4d5bc;font:500 11px/1.45 system-ui}
 .send{background:linear-gradient(#ffe7a1,#ffbd3f);color:#381409;font-weight:800}
 @media(max-width:380px){button{padding:0 6px}section{gap:4px;padding:6px;font-size:12px}b{font-size:17px}}
 section{display:grid;grid-template-columns:minmax(0,1fr) clamp(46px,14vw,70px) clamp(52px,16vw,78px) clamp(64px,19vw,92px);gap:4px;padding:6px}
 button:not(:first-child){display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px;min-height:51px;padding:3px 0;font:650 clamp(10px,2.9vw,13px)/1.2 system-ui}
 #invite{background:#ffda790d;border-color:#bd904b}
 button:active{filter:brightness(.88)}
 @media(max-width:335px){section{grid-template-columns:repeat(3,1fr)}button:first-child{grid-column:1/-1;min-height:30px;display:flex;align-items:center;justify-content:space-between;gap:8px}}
 </style><section><button type="button" aria-label="मेरा Wallet"><b></b><small></small></button><button type="button" class="send"><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 19 19 5M6 5h13v13"/></svg>Send</button><button type="button"><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M19 5 5 19M5 6v13h13"/></svg>Receive</button><button type="button" id="invite"><svg aria-hidden="true" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3a4 4 0 1 0 .01 0 M2 21v-2a7 6 0 0 1 14 0v2 M19 7v6 M16 10h6"/></svg>Add Friend</button></section><output role="status"></output>`;
 const [summary,send,receive]=bar.querySelectorAll('button');
 bar.querySelector('#invite').onclick=async()=>{
   const owner=user;
   try{const {addFriend}=await import('./friend-ui.mjs?v=2');if(owner===user&&!strip.hidden)addFriend(auth,api)}
   catch{bar.querySelector('output').textContent='पेज रिफ्रेश करें।'}
 };
 summary.onclick=()=>{open('wallet');account()};
 function refreshStrip(){
   strip.hidden=!(wallet?.active&&user&&user===auth.currentUser);
   const fmt=n=>Number(n??0).toLocaleString('en-IN');
   summary.firstChild.textContent=strip.hidden?'':fmt(wallet.principalCoins+wallet.commissionCoins);
   summary.lastChild.textContent=strip.hidden?'':'मूल '+fmt(wallet.principalCoins)+' · कमीशन '+fmt(wallet.commissionCoins);
 }
 for(const [trigger,mode] of [[send,'send'],[receive,'receive']]){
   trigger.onclick=async()=>{
     const owner=user,notice=bar.querySelector('output');
     notice.textContent='';
     try{
       const {showTransfer}=await import('./transfer-ui.mjs?v=4');
       if(!strip.hidden&&owner===user&&owner===auth.currentUser)await showTransfer(auth,api,mode);
     }catch{notice.textContent='पेज रिफ्रेश करें।'}
   };
 }
 function valid(v){return d.open&&v===version&&user===auth.currentUser}
 function reset(name,detail='',badge=''){
   title.textContent=name;sub.textContent=detail;state.textContent=badge;state.hidden=!badge;
   body.replaceChildren();msg.textContent='';d.scrollTop=0;
 }
 function error(e){msg.textContent=e.message||'फिर कोशिश करें।'}
 d.onclose=()=>{version++;focusMatch=null;kind='';document.documentElement.style.overflow=previous;body.replaceChildren();if(history.state?.quickEntry)history.back()};
 d.onclick=e=>{if(e.target===d&&e.clientY<d.getBoundingClientRect().top)d.close()};
 window.addEventListener('popstate',()=>{if(d.open)d.close()});
 function open(mode){
   if(!d.open){
     previous=document.documentElement.style.overflow;document.documentElement.style.overflow='hidden';
     history.pushState({quickEntry:true},'',location.href);d.showModal();
   }
   kind=mode;version++;reset('Lucky Wallet','•••');return version;
 }
 async function submit(name,payload,cost,label,grid){
   if(busy)return;
   if(!user||user!==auth.currentUser||!wallet?.active){msg.textContent='Wallet उपलब्ध नहीं है।';return}
   const v=version,key=JSON.stringify([user.uid,name,payload]);
   let requestId=requests.get(key);
   try{requestId||=sessionStorage.getItem(key)}catch{}
   if((grid||!requestId)&&wallet.principalCoins<cost){msg.textContent='मूल Coins कम हैं।';return}
   if(!grid){
     requestId||=crypto.randomUUID();requests.set(key,requestId);
     try{sessionStorage.setItem(key,requestId)}catch{}
   }
   busy=true;body.inert=true;msg.textContent='•••';
   try{
     if(grid)await sendPicks(user.uid,payload,data=>api(name,data),()=>valid(v),(pick,n,total)=>{
       grid.remove(pick);msg.textContent=n+'/'+total+' सेव';
     });
     else await api(name,{...payload,requestId});
     requests.delete(key);try{sessionStorage.removeItem(key)}catch{}
     if(!valid(v))return;
     reset('एंट्री सेव हुई',label,'✓');
     el(body,'div','कटे '+fmt(cost)+' Coins','line');
     button(body,'ठीक है',()=>d.close()).className='primary';
     kind='saved';focusMatch=null;
   }catch(e){if(valid(v))error(e)}
   finally{busy=false;body.inert=false}
 }
 function stake(unit,rate,send,grid){
   const bar=el(body,'div',null,'line');el(bar,'label',grid?'Coins प्रति नंबर':'Coins').htmlFor='cost';
   const input=fields(el(bar,'input'),10);input.id='cost';input.value=String(unit);input.style.width='48%';
   const choices=el(body,'div',null,'row'),btns=[];
   for(const n of [1,5,10,20]){
     const b=button(choices,fmt(n*unit),()=>{input.value=String(unit*n);update()},n===1);btns.push([b,n*unit]);
   }
   const totals=el(body,'div',null,'line'),debit=el(totals,'div'),credit=el(totals,'strong');
   const go=button(body,'एंट्री करें  →',()=>send(Number(input.value)));go.className='primary';
   function update(){
     const cost=Number(input.value);go.disabled=!cost||cost%unit!==0;
     const count=grid?grid.read().split(',').filter(Boolean).length:1;
     debit.textContent=go.disabled?unit+' के गुणक में भरें':count?'कटेंगे '+fmt(cost*count):'नंबर चुनें';
     if(!count)go.disabled=true;
     credit.textContent=go.disabled?'':'जीत पर '+fmt(cost/unit*rate);
     for(const [b,n] of btns){b.classList.toggle('active',n===cost);b.setAttribute('aria-pressed',String(n===cost))}
   }
   input.addEventListener('input',update);update();return update;
 }
 function number(len){
   if(!len)return ()=>'';
   if(len>1){
     const n=fields(el(body,'input'),len);n.placeholder=len===2?'00 – 99':'000 – 999';n.setAttribute('aria-label','नंबर');
     return ()=>n.value;
   }
   let selected='';const grid=el(body,'div',null,'grid');
   for(let i=0;i<10;i++)button(grid,String(i),()=>{
     selected=String(i);msg.textContent='';
     for(const b of grid.children){const yes=b.textContent===selected;b.classList.toggle('active',yes);b.setAttribute('aria-pressed',String(yes))}
   },false);
   return ()=>selected;
 }
 function cricket(m,key,market='single'){
   const slots=keysOf(m).filter(k=>!m.board[k].archived);
   if(!slots.includes(key))key=slots.find(k=>m.board[k].state==='open')||slots[0];
   const slot=m.board[key],active=slot?.state==='open'&&!m.paused;
   focusMatch={id:m.id,key,signature:JSON.stringify([m.paused,m.board,m.name])};
   const [name,...date]=m.name.split('|');
   reset(name.trim(),[m.format,...date].filter(Boolean).join(' · '),active?'OPEN':'');
   for(const innings of ['1','2']){
     const picks=slots.filter(k=>k.startsWith(innings+'-'));if(!picks.length)continue;
     const row=el(body,'div',null,'row');row.style.overflowX='auto';
     el(row,'label',innings==='1'?'पहली पारी':'दूसरी पारी');
     for(const k of picks){
       const b=button(row,k.split('-')[1],()=>cricket(m,k),k===key);b.style.minWidth='31px';
       if(k!==key&&m.board[k].state!=='open')b.style.opacity='.65';
     }
   }
   if(!active){
     const labels={result:'रिज़ल्ट · '+slot?.score+' रन',cancelled:'रद्द',locked:'Locked',settling:'Settling',refunding:'Refunding'};
     el(body,'div',m.paused?'Paused':labels[slot?.state]||'एंट्री बंद है','line');return;
   }
   const tabs=el(body,'div',null,'row tabs');
   const options=[['single','Single Digit'],['odd','Odd'],['even','Even']];
   if(key===longOf(m))options.push(['double','Double']);
   for(const [id,label] of options)button(tabs,label,()=>cricket(m,key,id),market===id);
   const len=market==='single'?1:market==='double'?2:0;
   if(market==='double'){
     const grid=picker(body,'',()=>refresh());
     const refresh=stake(100,5000,cost=>{
       const pick=grid.read(),total=cost*pick.split(',').length;
       if(!pick)return;
       submit('manualCricket',{action:'enterAmount',matchId:m.id,slot:key,market,pick,cost},total,name+' · Double · '+pick.replaceAll(',',', '),grid);
     },grid);
     return;
   }
   const pick=number(len);
   stake(100,len===1?990:len===2?5000:199,cost=>{
     const value=len?pick():market;
     if(len&&value.length!==len){msg.textContent=len+' अंक चुनें';return}
     submit('manualCricket',{action:'enterAmount',matchId:m.id,slot:key,market:len?market:'parity',pick:value,cost},cost,name+' · '+key+' · '+value.toUpperCase());
   });
 }
 function lottery(category){
   const rule=categories[category],position=exactEntryPositions[category]||'';
   reset(category.toUpperCase(),'Lottery · '+rule.cost+' → '+fmt(rule.credit));
   const day=new Date(Date.now()+19800000).toISOString().slice(0,10);
   const row=el(body,'div',null,'row');el(row,'label','आज का स्लॉट').htmlFor='time';
   const time=el(row,'select');time.id='time';
   for(let n=600;n<=1260;n+=30){
     const label=String(Math.floor(n/60)).padStart(2,'0')+':'+String(n%60).padStart(2,'0');
     const end=Date.parse(day+'T'+label+':00+05:30')-entryCutoffMs;
     if(end>Date.now())time.add(new Option(label,day+'_'+label.replace(':','-')));
   }
   if(!time.length){row.remove();msg.textContent='आज की एंट्री बंद है।';return}
   const pick=number(position.length);
   stake(rule.cost,rule.credit,cost=>{
     const value=pick();
     if(value.length!==position.length){msg.textContent=position.length+' अंक चुनें';return}
     const label=time.selectedOptions[0].text;
     if(Date.now()>=Date.parse(day+'T'+label+':00+05:30')-entryCutoffMs){msg.textContent='स्लॉट बंद है। दूसरा समय चुनें।';return}
     submit('enterFunRoundCart',{roundId:time.value,picks:[{category,position,pick:value,quantity:cost/rule.cost}]},cost,category.toUpperCase()+' · '+label+' '+value);
   });
   const v=version;
   api('roundCategoryLocks',{action:'get'}).then(({locked})=>{
     if(valid(v)&&kind==='lottery'&&locked.includes(category)){body.replaceChildren();msg.textContent='यह कैटेगरी अभी बंद है।'}
   }).catch(()=>{});
 }
 const profileUrl='./client.html?v=account18';
 let profilePrepared=false;
 function account(){
   if(!profilePrepared&&user&&wallet?.active){
     profilePrepared=true;
     const preload=document.createElement('link');
     preload.rel='prefetch';preload.as='document';preload.href=profileUrl;
     document.head.append(preload);
     // Warm the callable once. Client still checks fresh access before showing data.
     void api('agentClientAccess',{}).catch(()=>{});
   }
   reset(user.displayName||wallet?.name||'Wallet','मेरा Wallet');
   if(!wallet){msg.textContent='बैलेंस उपलब्ध नहीं है।';return}
   for(const [label,amount] of [['मूल Coins',wallet.principalCoins],['Commission Coins',wallet.commissionCoins],['Total Coins',wallet.principalCoins+wallet.commissionCoins]]){
     const row=el(body,'section',null,'line');el(row,'div',label);el(row,'strong',fmt(amount));
   }
   const moves=el(body,'div');
   moves.style.cssText='display:grid;grid-template-columns:1fr 1fr;gap:9px;margin:12px 0 9px';
   for(const [mode,label] of [['send','↗  Send Coins'],['receive','↙  Receive Coins']]){
     const trigger=button(moves,label,async()=>{
       const v=version;
       try{
        const {showTransfer}=await import('./transfer-ui.mjs?v=4');
        if(valid(v))await showTransfer(auth,api,mode);
       }catch{if(valid(v))msg.textContent='पेज रिफ्रेश करें।'}
     });
     trigger.style.minHeight='45px';
     if(mode==='send')trigger.className='primary';
   }
   button(body,'Transaction History',()=>historyView()).className='primary';
   el(body,'a','प्रोफाइल, पासवर्ड और पूरी रिपोर्ट ›').href=profileUrl;
 }
 async function historyView(){
   const v=open('history');reset('History','वॉलेट के सौदे');
   const tx=collection(db,'walletClients',user.uid,'transactions');
   let last={},loading=false;
   async function more(){
     if(loading||!valid(v))return;
     loading=true;msg.textContent='•••';
     try{
       const page=await walletPage(async(after,n)=>{
         const clauses=[orderBy('createdAt','desc'),limit(n)];
         if(after)clauses.push(startAfter(after));
         return (await getDocs(query(tx,...clauses))).docs;
       },10,last,true);
       if(!valid(v))return;
       last=page;msg.textContent='';body.querySelector('button.more')?.remove();
       for(const doc of page.docs){
         const t=doc.data();
         if(t.cricket&&t.matchId){
           body.append(cricketLedger(t,async id=>{
             if(!valid(v))return [];
             const res=await getDocs(query(tx,where('matchId','==',id)));
             return valid(v)?res.docs.map(x=>x.data()).filter(x=>x.cricket):[];
           }));continue;
         }
         if(t.roundId){
           body.append(lotteryLedger(t.roundId,async id=>{
             if(!valid(v))return [];
             const [res,day]=await Promise.all([getDocs(query(tx,where('roundId','==',id))),
               api('getMyFunRoundEntries',{day:id.slice(0,10)}).catch(()=>null)]);
             const entries=day?.entries?.filter(e=>e.roundId===id)||[];
             return valid(v)?res.docs.map(x=>({...x.data(),id:x.id})).filter(x=>!x.cricket)
               .map(row=>({...row,details:entriesForTransaction(row,entries)})):[];
           }));
         }else transaction(body,t);
       }
       if(!body.children.length)msg.textContent='अभी कोई सौदा नहीं है।';
       if(page.more)button(body,'और देखें',more).className='more';
     }catch(e){if(valid(v))error(e)}finally{loading=false}
   }
   await more();
 }
 function transaction(parent,t){
   const row=el(parent,'section',null,'line');
   const label=el(row,'div',({round_entry:'एंट्री',round_win:'जीत',round_refund:'रिफंड',daily_commission:'Daily commission'})[t.reason||t.type]||String(t.reason||t.type).replaceAll('_',' '));
   if(t.transferId){
    label.textContent=(t.reason==='transfer_in'?'से मिले · ':'भेजे · ')+t.other+' · '+(t.type.startsWith('principal')?'मूल':'Commission');
    el(label,'small','Ref · '+t.transferId.slice(-8));
   }
   el(label,'small',t.createdAt?.toDate?.().toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'}));
   const minus=t.type.endsWith('_deduct');el(row,minus?'em':'strong',(minus?'−':'+')+fmt(t.amount));
 }
 function updateMatches(rows){
   matches=rows;
   if(kind!=='cricket'||!focusMatch||busy)return;
   const m=matches.find(x=>x.id===focusMatch.id);
   if(!m){reset('Cricket','मैच उपलब्ध नहीं है।');return}
   if(JSON.stringify([m.paused,m.board,m.name])!==focusMatch.signature)cricket(m,focusMatch.key);
 }
 document.addEventListener('click',async e=>{
   const a=e.target.closest('a[href]');
   if(!a||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey||!user||user!==auth.currentUser)return;
   const url=new URL(a.href);
   if(url.origin!==location.origin)return;
   const historyLink=a.getAttribute('href')==='#history-section';
   if(!historyLink&&!url.pathname.endsWith('/client.html'))return;
   if(a.classList.contains('header-login'))return;
   e.preventDefault();e.stopPropagation();
   if(historyLink)return historyView();
   const pick=url.searchParams.get('pick');
   if(pick&&Object.hasOwn(categories,pick)){open('lottery');lottery(pick);return}
   if(url.hash!=='#cricketView'){open('wallet');account();return}
   const v=open('cricket'),id=url.searchParams.get('match');
   const m=matches.find(x=>x.id===id)||(!id&&matches[0]);
   if(m)cricket(m);
   else try{
     const data=await api('manualCricket',{action:'view'});
     if(!valid(v))return;
     matches=data.matches||[];const selected=id?matches.find(x=>x.id===id):data.match;
     if(selected)cricket(selected);else reset('Cricket','अभी कोई मैच नहीं है।');
   }catch(err){if(valid(v))error(err)}
 },true);
 return {
   updateMatches,
   login(u){if(u!==user){user=u;wallet=null;refreshStrip();matches=[];if(d.open)d.close()}},
   balance(w){wallet=w;refreshStrip();if(!wallet?.active&&d.open)d.close();else if(kind==='wallet'&&d.open)account()}
 };
}
