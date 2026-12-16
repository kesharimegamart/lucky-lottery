import {styles as scoreStyles,tile,watchScores} from './score-cards.mjs?v=1';
import {slotKeys,keysOf,longOf} from './cricket-formats.mjs';
const states = {ready:'Closed',open:'Open',locked:'Locked',settling:'Settling',refunding:'Refunding',cancelled:'Cancelled',result:'Result'};
import {picker,sendPicks} from './double-picks.mjs?v=18';
const markets = {single:'Single Digit',parity:'Odd / Even',double:'Double Digit'};
const prices = {single:990,double:5000,parity:199};
const finished = s=>['result','cancelled'].includes(s);
function title(key,match) {
  const [innings,overs]=key.split('-');
  return (innings==='1'?'पहली':'दूसरी')+' पारी · '+overs+' ओवर'+(key===longOf(match)?' / लंबी':'');
}
function outcome(key,score,match) {
  const digits=String(score).padStart(2,'0');
  return score+' रन · Single '+digits.slice(-1)+(key===longOf(match)?' · Double '+digits.slice(-2):'')+(score%2?' · ODD':' · EVEN');
}
const css = `
:host{display:block;--line:#875a4188;--accent:#ffd764;--base:#301715;--soft:#ffffff0d;--muted:#ebceba;color:#fff5dd;font:15px/1.45 system-ui,sans-serif}
:host([admin]){--base:#fff;--accent:#174b79;--line:#d5e0e9;--soft:#f3f7fa;--muted:#44617b;color:#132c45}
*{box-sizing:border-box;min-width:0}header,.row{display:flex;align-items:center;justify-content:space-between;gap:6px}
header{margin-bottom:10px}h3,p{margin:5px 0;overflow-wrap:anywhere}h3{font-size:19px}small{display:block;color:var(--muted);font-size:12px}
button,input,select{border-radius:9px;padding:8px;border:1px solid var(--line);font:inherit;color:inherit;background:var(--base);min-height:42px;max-width:100%}
input,select{width:100%;font-size:16px}button{cursor:pointer;font-size:14px;font-weight:700;touch-action:manipulation}
button:disabled{opacity:.55}button.primary{background:var(--accent);color:var(--base)}button.warn{color:#fff;background:#963545}
article,section{border:1px solid var(--line);border-radius:12px;margin:9px 0;padding:11px;background:var(--soft)}
article strong{font-size:14px}article span{border-radius:20px;font-size:12px;padding:4px 9px;background:#536377;color:white;font-weight:700}
.open,.result{background:#117250}.locked,.cancelled,.refunding{background:#a43842}
.actions{display:flex;flex-wrap:wrap;gap:6px;margin-top:9px}.actions>*{flex:1 1 70px}
.grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}
output{display:block;color:var(--accent);font-weight:600;margin:6px 0;overflow-wrap:anywhere}
.match{background:var(--soft);border:1px solid var(--line);border-radius:12px;padding:11px;overflow-wrap:anywhere}.match summary{color:#ffe29e}:host([admin]) .match summary{color:var(--accent)}.match small{margin-top:4px}.match b{display:block;margin:8px 0;font-size:13px}.receipt{border-top:1px solid var(--line);padding:9px 0;font-size:14px}.receipt p{margin:2px 0}details{margin:12px 0}summary{font-weight:bold;cursor:pointer}b{color:var(--accent)}
:host([admin]){font-variant-numeric:tabular-nums}
.reports,.reports .match{padding:7px;margin:8px 0}
.reports .match{background:white}
.reports summary{padding:6px 0;font-size:14px}
.strip{display:flex;gap:4px;align-items:center;margin:5px 0;white-space:nowrap}
.strip small{flex:none;font-weight:bold;width:48px}
.strip button{flex:1;padding:3px 0;font-size:13px;min-height:37px;border-radius:7px}
.strip i{display:inline-block;width:7px;height:7px;border-radius:50%;margin-right:3px;background-color:#94a3b8}
.strip i.open,.strip i.result{background-color:#14b887}
.strip i.locked,.strip i.cancelled{background-color:#ed6974}
.strip [aria-pressed=true]{background:#174b79;color:white}
.find{display:flex;gap:4px;margin:7px 0}
.find button{flex:none}
.find input{font-size:14px}
.totals,.summaryGrid,.pair,.client>summary,.line{display:grid;align-items:center;gap:5px}
.totals{grid-template-columns:1fr 1.3fr 1.2fr;background:#143959;color:white;border-radius:9px;margin:8px 0;padding:8px 5px;text-align:center;font-size:14px;overflow-wrap:anywhere}
.totals small{color:#cee1f4}
.summaryGrid{grid-template-columns:1fr 1fr;margin:5px 0;gap:3px 8px}
.pair{grid-template-columns:auto 1fr;background:#f0f5fb;padding:3px 7px;border-radius:5px;text-align:right;font-size:13px;overflow-wrap:anywhere}
.pair strong{background:#dbe8f7;border-radius:5px;padding:2px 6px;color:#184a78}
.pair.parity{background:#e1f5ee}.pair.parity strong{color:#11634d;background:transparent;padding:2px 0}
.client,.lines{margin:0;border-top:1px solid var(--line)}
.line,.client>summary{grid-template-columns:minmax(0,1fr) 17% 29%;font-size:13px;text-align:right;overflow-wrap:anywhere;padding:9px 2px}
.line{background:#e3edf6;font-weight:bold;border-radius:6px;margin-top:10px}
.line>:first-child,.client>summary>:first-child{text-align:left}
.client>summary::-webkit-details-marker{display:none}
.client>summary strong:before{content:'▸ ';color:#337cc2}.client[open]>summary strong:before{content:'▾ '}
.client[open]>summary{background:#eef6ff}
.lines summary{font-size:12px;list-style:none}.lines summary::-webkit-details-marker{display:none}
.lines summary:before{content:'＋ ';color:#337cc2}.lines[open] summary:before{content:'− '}
.lines .row,.lines small{font-size:12px;padding:2px 0;flex-wrap:wrap;overflow-wrap:anywhere}
.lines .row{border-top:1px dashed var(--line)}
header{margin:0 0 6px;gap:5px}header h3{font-size:16px;flex:1;margin:0}
button,header button{font-size:12px;min-height:35px;padding:5px 9px;border-radius:7px}
article,section,.match{margin:6px 0;padding:8px;border-radius:9px}
article strong,.match summary{font-size:13px}article span{font-size:11px;padding:3px 7px}
output{font-size:12px}output:empty{display:none}
.actions{margin-top:6px}.strip{margin:4px 0}.strip button{min-height:34px}
.tabs{display:flex;gap:4px;margin:7px 0}.tabs button{flex:1;white-space:nowrap;padding:4px;font-size:12px}
.fixture{margin:5px 0;border:1px solid var(--line);border-radius:9px;overflow:hidden}
.fixture.chosen{border-color:var(--accent)}
.tools .editor{flex-basis:100%}
.fixtureTitle{display:flex;align-items:center;text-align:left;gap:6px;width:100%;border:none;border-radius:0;background:var(--soft);padding:8px}
.fixtureTitle strong{font-size:13px;line-height:1.35;display:block;overflow-wrap:anywhere}
.fixtureTitle small{font-size:11px;font-weight:500;margin-top:2px;overflow-wrap:anywhere}
.fixtureTitle>div{flex:1}.fixtureTitle>i{font-style:normal;font-size:10px;border-radius:10px;padding:3px 6px;color:#fff;background:#546880}
.fixtureTitle>i.live{background:#097453}.fixtureTitle>i.paused{background:#904900}
.body{padding:5px 7px}.body article{margin-bottom:2px}
.tools{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin:4px 0 7px}
.tools button{flex:auto;padding:4px 7px;min-height:32px}
.editor input{margin:3px 0;padding:5px 8px;font-size:14px;min-height:36px}
.editor label{font-size:12px;display:block;color:var(--muted)}
.receipts{max-height:170px;overflow:auto;padding:0 4px;font-size:11px;color:var(--muted)}
.receipts .row{border-top:1px solid var(--line);padding:5px 0}
.orders{margin:7px 0 0;font-size:12px}
.orders>summary{color:var(--accent);padding:7px 0}
.orders .row{flex-wrap:wrap;margin:4px 0}
.book{border-top:1px solid var(--line);margin:4px 0;overflow-wrap:anywhere;font-variant-numeric:tabular-nums;--green:#83efbd;--red:#ffaaa1;--yellow:#ffda77}
:host([admin]) .book{--green:#006747;--red:#ad2836;--yellow:#875000}
.book>summary,.match .book>summary{display:block;padding:7px 0;font-size:12px;color:inherit;list-style:none}
.book>summary::-webkit-details-marker{display:none}
.book .cap{display:flex;justify-content:space-between;gap:5px;flex-wrap:wrap}
.book .cap strong{font-size:12px;color:var(--accent)}
.book .cap strong:before{content:'▸ '}.book[open] .cap strong:before{content:'▾ '}
.book .picks{display:flex;overflow-x:auto;gap:0;white-space:nowrap;padding:5px 0;scrollbar-width:thin}
.book .picks em{flex:1 0 auto;text-align:center;font-style:normal;padding:0 6px;border-left:1px solid var(--line)}
.book .picks em:first-child{padding-left:0;border:0}
.book .won{color:var(--green)}.book .lost{color:var(--red)}.book .pending{color:var(--yellow)}
.book .score,.book .refunded{color:var(--muted);font-weight:500}
.book .receipts{background:var(--soft);padding:0 6px}
.book .receipts .row{font-size:11px;flex-wrap:wrap}
.strip{overflow-x:auto;overscroll-behavior-x:contain}
.strip button{white-space:normal;flex:1 0 34px}
.strip.dense{gap:3px}
.strip.dense small{width:44px;font-size:11px}
.strip.dense button{min-height:38px;font-size:12px}
.strip.dense i{width:5px;height:5px;margin-right:2px}
.editor select{margin:3px 0;font-weight:700}
.editor .preview{margin:4px 0 9px;padding:7px;background:var(--soft);border:1px solid var(--line);border-radius:6px}.strip button b{display:block;font-size:10px;color:inherit}
.audit{font-size:12px;margin:5px 0}.audit summary{font-size:12px}
.audit small{padding:4px 0}.alert{color:#a12739;font-weight:bold}
`;
function el(parent,tag,text,cls) {
  const node=document.createElement(tag);
  if (text!=null) node.textContent=text;
  if (cls) node.className=cls;
  parent.append(node);
  return node;
}
export function mountCricket(host,call,admin,account,scoreApp) {
  const root=host.attachShadow({mode:'open'});
  el(root,'style',css+scoreStyles);
  const header=el(root,'header');
  const heading=el(header,'h3',admin?'Cricket':'मैच');
  const notice=el(root,'output');
  notice.setAttribute('aria-live','polite');
  const content=el(root,'div');
  let amount='100',cursor=null,singleReceipt=false;
  const expanded=new Set();
  const fmt=n=>n.toLocaleString('en-IN');
  const requests=new Map();
  let game,entries=[],market='single',value='',busy=false,session=0,active=false,queued=false;
  const scores=new Map();
  function button(parent,label,fn,cls) {
    const b=el(parent,'button',label,cls);
    b.type='button'; b.onclick=()=>{if(!busy) fn()};
    return b;
  }
  const refresh=button(header,'↻',()=>run());
  refresh.setAttribute('aria-label','Refresh');
  refresh.style.cssText='flex:0 0 36px;font-size:18px;padding:0';
  const add=admin?button(header,'+ Add Match',()=>{
    const open=content.querySelector(':scope > .editor');
    if(open){open.remove();return}
    fixtureForm(content,null);content.prepend(content.lastElementChild);
    content.firstElementChild.querySelector('input').focus();
  },'primary'):null;
  if(add)add.hidden=true;
  async function run(command,auto=false) {
    if (!active) return;
    if (busy) { if(auto) queued=true; return; }
    const version=++session;
    busy=!auto;

    if (!auto) notice.textContent=command?'सेव हो रहा है…':'लोड हो रहा है…';
    if(command) root.querySelectorAll('button,input,select').forEach(b=>b.disabled=true);
    let success='';
    try {
      if(command) {
        if(command.action==='enterAmount' || command.action==='enter') {
          const {uid,...entry}=command;
          if(account().uid!==uid) return;
          const size=entry.pick.split(',').length;
          if(entry.market==='double'){
            await sendPicks(uid,entry,call,()=>session===version&&account().uid===uid,(pick,n,total)=>{
              value=value.split(',').filter(x=>x!==pick).join(',');
              notice.textContent=n+'/'+total+' सेव';
            });
          }else{
          const key=['cricket',uid,entry.matchId,entry.slot,entry.market,entry.pick,entry.cost].join(':');
          let requestId=requests.get(key);
          try {requestId ||= sessionStorage.getItem(key)} catch {}
          requestId ||= crypto.randomUUID();
          requests.set(key,requestId);
          try {sessionStorage.setItem(key,requestId)} catch {}
          await call({...entry,requestId});
          requests.delete(key);
          try {sessionStorage.removeItem(key)} catch {}
          }
          if(version!==session) return;
          success='एंट्री सेव हुई · '+fmt(entry.cost*size)+' Coins';
          value='';amount='100';render();
        } else {
          await call(command);
          if(version!==session) return;
          if(command.action==='deleteMatch'){opened='';selectMatch(null);success='मैच हट गया। रिपोर्ट सुरक्षित है।'}
          else success='अपडेट सेव हुआ।';
        }
      }
      const {data}=await call({action:'view'});
      if(version!==session) return;
      const next=data.matches||(data.match?[data.match]:[]);
      const changed=JSON.stringify([games,entries])!==JSON.stringify([next,data.entries]);
      canSync=data.canSync===true;canDeleteMatch=data.canDeleteMatch===true;canLockDouble=data.canLockDouble===true;formats=!!data.formats;slotOrders=!!data.slotOrders;canArchive=!!data.canArchive;singleReceipt=!!data.singleReceipt;multi=Array.isArray(data.matches);
      if(!auto||changed){
        games=next;entries=data.entries;cursor=data.cursor;
        if(command?.action==='schedule')opened=command.requestId;
        if(deepLink&&!admin)opened=new URL(location.href).searchParams.get('match')||'';
        deepLink=false;
        let target=games.find(m=>m.id===opened);
        if(admin && multi && target?.phase==='completed' && tab!=='completed'){
          opened='';target=null;tab='';
        }
        if(admin && multi && !tab)tab=games.some(m=>m.phase==='live')?'live':'scheduled';
        if(target)tab=target.phase;
        else if(!tab)tab=data.match?.phase||'scheduled';
        selectMatch(multi?target:data.match);
      }
      if(!auto || changed) render();
      if(!auto || notice.dataset.error) notice.textContent=success;
      notice.dataset.error='';
    } catch(error) {
      if(version!==session) return;
      if(command?.market==='double')render();
      if(command?.action==='setDoubleLock')queued=true;
      notice.dataset.error='1';
      notice.textContent=success+' '+(error.code==='functions/not-found'?'Cricket सेवा अभी उपलब्ध नहीं है।':error.message)+' · Refresh करें।';
    } finally {
      if(version===session) {
        busy=false;
        if(command) root.querySelectorAll('button,input,select').forEach(b=>b.disabled=b.hasAttribute('data-unavailable'));
        if(queued) {queued=false;run(null,true)}
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{if(active&&!document.hidden) run(null,true)});
  function manage(card,key,state) {
    const controls=el(card,'div',null,'actions');
    const send=(action,extra={})=>run({action,expected:state,slot:key,matchId:game.id,...extra});
    if(canLockDouble && key===longOf(game) && ['ready','open'].includes(state)){
      const locked=!!game.board[key].doubleLocked;
      const row=el(card,'div',null,'row');
      card.insertBefore(row,controls);
      row.style.marginTop='8px';
      el(row,'strong',locked?'Double Digit · लॉक':'Double Digit');
      button(row,locked?'Unlock Double':'Lock Double',()=>send('setDoubleLock',{locked:!locked,version:game.version||0}),locked?'primary':'warn');
    }
    if(game.automatic&&state==='locked'&&game.live?.innings?.some(r=>r.side===Number(key.split('-')[0])&&r.overs>Number(key.split('-')[1])))el(card,'small','ओवर का स्कोर जाँचकर मैनुअल रिज़ल्ट दें।','alert');
    if(state==='ready') button(controls,'Open',()=>send('open'),'primary');
    if(state==='open') button(controls,'Lock',()=>send('lock'),'primary');
    if(state==='locked') {
      const input=el(controls,'input');
      input.inputMode='numeric'; input.placeholder='कुल रन'; input.maxLength=4;
      input.setAttribute('aria-label',title(key,game)+' कुल रन');
      input.value=scores.get(key)||'';
      input.oninput=()=>scores.set(key,input.value);
      button(controls,'Result',()=>{
        if(!/^\d{1,4}$/.test(input.value)) {notice.textContent='कुल रन अंक में डालें।';input.focus();return}
        const score=Number(input.value);
        if(confirm(game.name+' · '+title(key,game)+'\n'+outcome(key,score,game)+'\nरिज़ल्ट पक्का करें? वॉलेट का हिसाब शुरू होगा।')) send('result',{score});
      },'primary');
    }
    if(['ready','open','locked'].includes(state)) button(controls,'Cancel',()=>{
      if(confirm(game.name+' · '+title(key,game)+'\nस्लॉट Cancel करके सभी एंट्री के पूरे Coins लौटाएँ? यह अंतिम होगा।')) send('cancel');
    },'warn');
    if(['settling','refunding'].includes(state)) button(controls,'हिसाब फिर चलाएँ',()=>send('resume'));
  }
  function entryForm(card,key) {
    const doubleAllowed=key===longOf(game)&&!game.board[key].doubleLocked;
    if(!doubleAllowed&&market==='double'){market='single';value=''}
    if(key===longOf(game)&&!doubleAllowed)el(card,'small','Double Digit लॉक है।');
    const grid=el(card,'div',null,'grid');
    const kind=el(grid,'select');
    kind.setAttribute('aria-label','Category');
    for(const k of Object.keys(markets)) if(k!=='double'||doubleAllowed) kind.add(new Option(markets[k],k));
    kind.value=market;
    kind.onchange=()=>{market=kind.value;value='';render()};
    const pick=el(grid,'select');
    pick.setAttribute('aria-label','Pick');
    pick.add(new Option('चुनें',''));
    const choices=market==='parity'?['odd','even']:Array.from({length:market==='single'?10:100},(_,n)=>String(n).padStart(market==='single'?1:2,'0'));
    choices.forEach(k=>pick.add(new Option(k.toUpperCase(),k)));
    pick.value=value;
    pick.onchange=()=>{value=pick.value};
    const multi=market==='double';
    if(multi){
      pick.remove();kind.style.gridColumn='1/-1';
      picker(card,value,v=>{value=v;update()});
    }
    const size=()=>multi?value.split(',').filter(Boolean).length:1;
    el(card,'strong',multi?'Coins प्रति नंबर':'कितने Coins लगाएँ?');
    const quick=el(card,'div',null,'actions');
    quick.style.cssText='display:grid;grid-template-columns:repeat(4,1fr);gap:4px';
    const input=el(card,'input');
    input.inputMode='numeric';input.maxLength=16;input.style.marginTop='8px';
    input.setAttribute('aria-label','Coins');input.value=amount;
    const help=el(card,'small','100 के गुणक में भरें');
    const row=el(card,'div',null,'row');
    row.style.margin='10px 0';row.style.flexWrap='wrap';
    const cost=el(row,'strong'),reward=el(row,'b');
    const valid=()=>/^\d+$/.test(amount)&&Number(amount)>0&&Number(amount)%100===0&&Number.isSafeInteger(Number(amount)/100*prices[market]);
    function update(){
      amount=input.value;
      for(const btn of quick.children) {
        const checked=Number(btn.dataset.n)===Number(amount);
        btn.className=checked?'primary':'';
        btn.setAttribute('aria-pressed',String(checked));
      }
      cost.textContent=valid()?fmt(Number(amount)*size())+' कटेंगे':'';
      reward.textContent=valid()&&size()?'जीत पर '+fmt(Number(amount)/100*prices[market]):'';
      help.textContent=valid()?'':'100 के गुणक में भरें';
    }
    for(const n of [100,500,1000,2000]) {const b=button(quick,fmt(n),()=>{input.value=String(n);update()});b.dataset.n=n;b.style.padding='3px';}
    input.oninput=update;update();
    button(el(card,'div',null,'actions'),'एंट्री करें',()=>{
      if(!value) {pick.focus();notice.textContent='पहले अपना विकल्प चुनें।';return}
      if(!valid()) {input.focus();return}
      const {uid,balance}=account(),count=Number(amount)/100;
      if(count>1 && !singleReceipt){help.textContent='सर्वर अपडेट बाकी है। अभी सिर्फ 100 की एंट्री उपलब्ध है।';return}
      if(!uid||!Number.isFinite(balance)||balance<Number(amount)*size()){help.textContent='मूल Coins पर्याप्त नहीं हैं।';return}
      if(!confirm(game.name+' · '+title(key,game)+'\n'+markets[market]+' · '+value.toUpperCase()+'\n'+fmt(Number(amount)*size())+' Coins · जीत पर '+fmt(count*prices[market])+'\nपक्का करें?')) return;
      run({action:count===1?'enter':'enterAmount',matchId:game.id,slot:key,market,pick:value,cost:Number(amount),uid});
    },'primary');
  }
  function slotStrip(parent,matchId,initial,choose,all,reportSlots){
    const strip=el(parent,'div'),tabs=[];
    const match=games.find(m=>m.id===matchId)||(reportSlots?{board:Object.fromEntries(reportSlots.map(k=>[k,{}]))}:null);
    const slots=keysOf(match);
    function add(row,key,label){
      const tab=button(row,'',()=>{
        for(const [k,t] of tabs) t.setAttribute('aria-pressed',String(k===key));
        choose(key);
      });
      tabs.push([key,tab]);
      tab.setAttribute('aria-pressed',String(key===initial));
      const state=key && game?.id===matchId && game.board[key]?.state;
      if(state)el(tab,'i',null,state);
      tab.append(label);
      if(!all && state==='result')el(tab,'b',game.board[key].score+' रन');
      tab.setAttribute('aria-label',key?title(key,match)+(state?' · '+states[state]:''):label);
    }
    for(const side of ['1','2']){
      const keys=slots.filter(k=>k.startsWith(side+'-')&&(all||!game.board[k].archived));
      if(!keys.length)continue;
      const row=el(strip,'div',null,'strip');
      el(row,'small',side==='1'?'पहली पारी':'दूसरी पारी');
      if(keys.length>4)row.classList.add('dense');
      for(const key of keys) add(row,key,key.split('-')[1]+(keys.length>4?'':' OV'));
      if(all && (side==='2'||!slots.some(k=>k.startsWith('2-')))) add(row,'','सभी');
    }
  }
  function drawDirectory(out,rows,slot,matchId){
    out.replaceChildren();
    const totals=el(out,'div',null,'totals');
    function metric(name,n){const col=el(totals,'div');el(col,'small',name);el(col,'strong',fmt(n))}
    const sum=(items,k)=>items.reduce((v,e)=>v+e[k],0);
    metric('एंट्री',rows.length);metric('Coins',sum(rows,'cost'));metric('क्रेडिट',sum(rows,'credited'));
    const picks=new Map(),clients=new Map();
    for(const e of rows){
      const key=e.market+':'+e.pick;
      picks.set(key,(picks.get(key)||0)+e.cost);
      if(!clients.has(e.code))clients.set(e.code,[]);
      clients.get(e.code).push(e);
    }
    const grid=el(out,'div',null,'summaryGrid');
    function pair(parent,market,pick){
      const cell=el(parent,'div',null,'pair '+market);
      el(cell,'strong',pick.toUpperCase());el(cell,'span',fmt(picks.get(market+':'+pick)||0));
    }
    for(const n of [0,5,1,6,2,7,3,8,4,9])pair(grid,'single',String(n));
    for(const k of ['odd','even'])pair(grid,'parity',k);
    if(!slot||rows.some(e=>e.market==='double')){
      const doubles=[...picks.keys()].filter(k=>k.startsWith('double:')).sort();
      if(doubles.length){
        const box=el(out,'details');el(box,'summary','Double Digit · '+doubles.length);
        const list=el(box,'div',null,'summaryGrid');
        for(const k of doubles)pair(list,'double',k.slice(7));
      }
    }
    const head=el(out,'div',null,'line');
    for(const h of ['क्लाइंट ('+clients.size+')','एंट्री','Coins'])el(head,'span',h);
    if(!clients.size)el(out,'small','कोई एंट्री नहीं');
    for(const [code,items] of clients){
      const box=el(out,'details',null,'client'),summary=el(box,'summary');
      const {client,source}=items[0];
      const name=el(summary,'strong',client||code);
      if(client && client.toUpperCase()!==code.toUpperCase())el(name,'small',code);
      el(summary,'span',items.length);el(summary,'span',fmt(sum(items,'cost')));
      box.ontoggle=()=>{
        if(!box.open||box.childElementCount>1)return;
        el(box,'small',(source==='Direct'?'Direct':'Agent · '+source)+' · क्रेडिट '+fmt(sum(items,'credited')));
        orderBooks(box,items,games.find(m=>m.id===matchId));
      };
    }
  }
  function adminReports(parent) {
    const panel=el(parent,'details',null,'match reports');
    el(panel,'summary','मैच रिपोर्ट · सभी क्लाइंट');
    const list=el(panel,'div');
    async function load(cursor=null){
      const progress=el(list,'small','लोड हो रहा है…');
      try{
        const {data}=await call({action:'reports',cursor});
        progress.remove();
        if(!data.matches.length) el(list,'small','कोई मैच नहीं');
        for(const m of data.matches){
          const box=el(list,'details',null,'match');
          el(box,'summary',m.name);
          const body=el(box,'div');
          let slot='',term='',version=0;
          async function report(){
            const current=++version;
            body.textContent='लोड हो रहा है…';
            try{
              const {data}=await call({action:'report',matchId:m.id});
              if(current!==version)return;
              body.replaceChildren();
              const controls=el(body,'div',null,'find');
              const search=el(controls,'input');
              search.placeholder='नाम, ID, एजेंट या नंबर';search.type='search';search.value=term;
              const refresh=button(controls,'↻',report);refresh.setAttribute('aria-label','रिपोर्ट रिफ्रेश');
              slotStrip(body,m.id,slot,k=>{slot=k;draw()},true,m.reportSlots);
              const out=el(body,'div');
              function draw(){
                term=search.value;
                const q=term.trim().toLowerCase();
                const rows=data.entries.filter(e=>(!slot||slot===e.slot)&&
                  (!q||[e.code,e.client,e.source,e.pick].some(x=>x.toLowerCase().includes(q))));
                drawDirectory(out,rows,slot,m.id);
              }
              search.oninput=draw;draw();
            }catch(error){if(current===version)body.textContent=error.message}
          }
          box.ontoggle=()=>{if(box.open)report()};
        }
        if(data.cursor){const more=button(list,'पुराने मैच',()=>{more.remove();load(data.cursor)})}
      }catch(error){progress.textContent=error.message}
    }
    panel.ontoggle=()=>{if(panel.open){list.replaceChildren();load()}};
  }
  let canSync=false,canDeleteMatch=false,canLockDouble=false,formats=false,canArchive=false,slotOrders=false,games=[],multi=false,tab='',opened='',controlSlot='1-6',deepLink=true;
  function selectMatch(m){
    if(game?.id!==m?.id||keysOf(game).join()!==keysOf(m).join()){
      const slots=keysOf(m);
      scores.clear();value='';amount='100';market='single';
      controlSlot=m?slots.find(k=>m.board[k].state==='open')||slots[0]:'';
    }
    game=m;
  }
  function fixtureForm(parent,m){
    const box=el(parent,'section',null,'editor');
    if(canSync&&!m)button(box,'API से मैच चुनें',()=>calendar(box,null),'primary');
    function field(label,value,type='text'){
      const line=el(box,'label',label);
      const input=el(line,'input');
      input.type=type;input.maxLength=40;input.value=value||'';
      return input;
    }
    const label=el(box,'label','Match Format'),format=el(label,'select');
    format.setAttribute('aria-label','Match Format');
    for(const name of ['T20','ODI','Custom'])format.add(new Option(name,name));
    format.value=m?.format||'T20';
    const custom=el(box,'div');
    const inputs=['1','2'].map(side=>{
      const line=el(custom,'label',side==='1'?'पहली पारी · ओवर':'दूसरी पारी · ओवर');
      const input=el(line,'input');
      input.placeholder=side==='1'?'जैसे 5, 10, 15':'जैसे 5, 10';
      if(m)input.value=keysOf(m).filter(k=>k.startsWith(side+'-')).map(k=>k.split('-')[1]).join(', ');
      return input;
    });
    const preview=el(box,'small',null,'preview');
    function plan(){
      custom.hidden=format.value!=='Custom';
      try{
        const overs=inputs.map(input=>input.value.trim().split(/[,，\s]+/).filter(Boolean).map(v=>/^\d+$/.test(v)?Number(v):NaN));
        const keys=slotKeys(format.value,overs);
        if(!formats&&format.value!=='T20')throw Error('पहले Firebase में manualCricket अपडेट करें।');
        const first=keys.filter(k=>k.startsWith('1-')).map(k=>k.slice(2));
        const second=keys.filter(k=>k.startsWith('2-')).map(k=>k.slice(2));
        preview.textContent=keys.length+' स्लॉट · पहली '+first.join(', ')+(second.length?' · दूसरी '+second.join(', '):'')+' · लंबी '+first.at(-1)+' ओवर';
        preview.classList.remove('alert');
        return {format:format.value,...(custom.hidden?{}:{overs})};
      }catch(err){preview.textContent=err.message;preview.classList.add('alert');return null}
    }
    format.onchange=plan;custom.oninput=plan;plan();
    const league=field('लीग',m?.league),home=field('टीम A',m?.home),away=field('टीम B',m?.away);
    const start=field('तारीख और समय · IST',m?.start?new Date(m.start+19800000).toISOString().slice(0,16):'','datetime-local');
    const controls=el(box,'div',null,'actions');
    const requestId=crypto.randomUUID();
    button(controls,'सेव करें',()=>{
      const config=plan();if(!config){format.focus();return}
      const time=Date.parse(start.value+':00+05:30');
      for(const input of [league,home,away,start])if(!input.value.trim()){input.focus();return}
      if(!Number.isFinite(time)){start.focus();return}
      run({...config,action:m?'editMatch':'schedule',matchId:m?.id||null,version:m?.version||0,requestId,
        league:league.value,home:home.value,away:away.value,start:time});
    },'primary');
    button(controls,'बंद करें',()=>box.remove());
    league.focus();
  }
  async function calendar(parent,m){
    let panel=parent.querySelector('.apiPicker');
    if(panel){panel.remove();return}
    panel=el(parent,'div','मैच खोज रहे हैं…','apiPicker');
    try{
      const {data}=await call({action:'calendar'});
      panel.replaceChildren();
      const choices=data.items.filter(f=>(!m||m.format===f.format)&&!games.some(g=>g.feedId===f.feedId));
      if(!choices.length)el(panel,'small','कोई नया API मैच उपलब्ध नहीं है।');
      for(const item of choices){
        const time=new Date(item.start).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
        const label=item.home+' vs '+item.away+' · '+time+' IST';
        const b=button(panel,label,()=>{
          if(!confirm((m?m.name+' को इस मैच से जोड़ें?':'Auto में यह मैच दिखाएँ?')+'\n'+label+'\nDouble एक मिनट पहले, स्लॉट दो ओवर पहले लॉक होंगे। लंबी 8 विकेट पर भी लॉक होगी। सही ओवर के स्कोर पर Coins अपने आप सेटल होंगे।'))return;
          run(m?{action:'matchMode',automatic:true,matchId:m.id,version:m.version||0,feedId:item.feedId}:{...item,action:'schedule',requestId:crypto.randomUUID()});
        });
        b.style.cssText='width:100%;margin:4px 0;text-align:left';
      }
    }catch(e){panel.textContent=e.message}
  }
  function modeBar(parent,m){
    const row=el(parent,'div',null,'tabs');
    if(m.phase!=='completed'){
      for(const auto of [false,true])button(row,auto?'Auto':'Manual',()=>{
        if(!!m.automatic===auto)return;
        if(auto&&!m.feedId){calendar(parent,m);return}
        if(confirm(auto?'Auto Lock और Score Settlement चालू करें?':'Auto Lock और Settlement रोकें? पहले के लॉक बने रहेंगे।'))run({action:'matchMode',matchId:m.id,version:m.version||0,automatic:auto});
      },!!m.automatic===auto?'primary':'');
    }
    button(row,m.hidden?'दिखाएँ':'छिपाएँ',()=>{
      if(confirm(m.hidden?'मैच फिर से दिखाएँ?':'मैच छिपाएँ? नई एंट्री और Auto रुकेंगे। पुराने सौदे सुरक्षित रहेंगे।'))run({action:'visibility',matchId:m.id,version:m.version||0});
    });
    if(m.automatic&&!m.hidden){
      el(parent,'small','Double · 1 मिनट पहले  |  Lock · 2 ओवर पहले');
      if(m.live?.error)el(parent,'small',m.live.error,'alert');
      else if(!m.live?.ok||Date.now()-m.live.at>75000)el(parent,'small','स्कोर की प्रतीक्षा · ज़रूरत पर Manual चुनें');
      else for(const r of m.live.innings)el(parent,'small',(r.team===m.teamIds[0]?m.home:m.away)+' · '+r.score+'/'+r.wickets+' ('+r.overs+' ov)');
    }
  }
  function matchTools(parent,m){
    const slots=keysOf(m);
    const tools=el(parent,'div',null,'tools');
    const send=action=>run({action,version:m.version||0,matchId:m.id});
    if(!m.feedId&&slots.every(k=>m.board[k].state==='ready'))button(tools,'Edit Match',()=>{
      if(!parent.querySelector('.editor'))fixtureForm(tools,m);
    });
    if(m.paused||slots.some(k=>m.board[k].state==='open'))button(tools,m.paused?'Resume':'Pause',()=>{
      if(confirm(m.name+(m.paused?' · खुले स्लॉट में एंट्री फिर शुरू करें?':' · सभी नई एंट्री रोकें?')))send(m.paused?'activateMatch':'pauseMatch');
    });
    button(tools,'Cancel Match',()=>{
      if(confirm(m.name+'\nसभी अधूरे स्लॉट रद्द करके Coins लौटाएँ? घोषित नतीजे बने रहेंगे।'))send('cancelMatch');
    },'warn');
  }
  function correction(card,m,key,slot){
    const edit=el(card,'div',null,'actions');
    button(edit,'Edit Result',()=>{
      edit.replaceChildren();
      const input=el(edit,'input');
      input.type='text';input.inputMode='numeric';input.maxLength=4;input.value=slot.score;
      input.setAttribute('aria-label','सही स्कोर');
      input.focus();input.select();
      button(edit,'सेव करें',()=>{
        const score=Number(input.value);
        if(!/^\d{1,4}$/.test(input.value)||score===slot.score){input.focus();return}
        if(confirm(m.name+' · '+title(key,game)+'\n'+slot.score+' → '+outcome(key,score,game)+'\nइस स्लॉट के सभी वॉलेट का अंतर समायोजित होगा। पक्का करें?')){
          run({action:'correct',matchId:m.id,slot:key,revision:slot.revision||0,previous:slot.score,score,requestId:crypto.randomUUID()});
        }
      },'primary');
      button(edit,'वापस',render);
    });
    if(slot.revision){
      const history=el(card,'details',null,'audit');
      el(history,'summary','सुधार और बकाया ('+slot.revision+')');
      const area=el(history,'div');
      history.ontoggle=async()=>{
        if(!history.open)return;
        area.textContent='लोड हो रहा है…';
        try{
          const {data}=await call({action:'audit',matchId:m.id,slot:key});
          area.replaceChildren();
          for(const r of data.pending)el(area,'div',r.code+' · बकाया '+fmt(r.due),'alert');
          for(const r of data.changes)el(area,'small',r.previous+' → '+r.score+' · '+new Date(r.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}));
        }catch(err){area.textContent=err.message}
      };
    }
  }
  let archivePage=0;
  function directory(){
    const tabs=el(content,'div',null,'tabs');
    for(const [id,label] of [['live','Live'],['scheduled','Upcoming'],['completed','Completed']]){
      if(admin && id==='completed')continue;
      const count=games.filter(m=>m.phase===id).length;
      button(tabs,label+' '+count,()=>{tab=id;opened='';selectMatch(null);render()},tab===id?'primary':'');
    }
    let list=games.filter(m=>m.phase===tab);
    if(admin && tab==='completed'){
      const pages=Math.max(1,Math.ceil(list.length/5));
      const selected=list.findIndex(m=>m.id===opened);
      archivePage=selected<0?Math.min(archivePage,pages-1):Math.floor(selected/5);
      list=list.slice(archivePage*5,archivePage*5+5);
      const nav=el(content,'div',null,'row');
      button(nav,'बंद करें',()=>{tab=games.some(m=>m.phase==='live')?'live':'scheduled';opened='';selectMatch(null);render()});
      if(pages>1){
        const move=delta=>{archivePage+=delta;opened='';selectMatch(null);render()};
        button(nav,'पिछला',()=>move(-1)).disabled=archivePage===0;
        el(nav,'small',(archivePage+1)+' / '+pages);
        button(nav,'अगला',()=>move(1)).disabled=archivePage===pages-1;
      }
    }
    if(!list.length)el(content,'small','कोई मैच नहीं');
    for(const m of list){
      const slots=keysOf(m);
      const show=m.id===opened;
      const box=el(content,'div',null,show?'fixture chosen':'fixture');
      const btn=button(box,'',()=>{opened=show?'':m.id;selectMatch(show?null:m);render()},'fixtureTitle');
      btn.setAttribute('aria-expanded',String(show));
      const info=el(btn,'div');
      const pieces=m.name.split('|');
      const teams=m.home?m.home+' vs '+m.away:pieces[0].trim();
      el(info,'strong',teams);
      el(info,'small',[m.format||'T20',m.league,...pieces.slice(1)].filter(v=>v&&v.trim().toLowerCase()!==teams.trim().toLowerCase()).join(' · '));
      const openCount=slots.filter(k=>m.board[k].state==='open').length;
      const cancelled=slots.every(k=>m.board[k].state==='cancelled');
      el(btn,'i',m.hidden?'Hidden':cancelled?'Cancelled':m.phase==='completed'?'Final':m.paused?'Paused':openCount?openCount+' Open':m.phase==='live'?'Live':'Scheduled',m.paused?'paused':m.phase);
      el(btn,'span',show?'▴':'▾');
      if(show){
        const body=el(box,'div',null,'body');
        if(!admin&&m.phase!=='completed'){
          const liveHost=el(body,'div',null,'liveSelected');
          const cached=lastRows.find(r=>r.id===m.id&&Date.now()-r.at<75000);
          if(cached)liveHost.append(tile(cached,false));
          else if(m.live?.ok&&Date.now()-m.live.at<75000)liveHost.append(tile({league:m.league,teams:[m.home,m.away].map((name,i)=>{
            const r=m.live.innings.find(r=>r.team===m.teamIds[i]);
            return {name,score:r?r.score+'/'+r.wickets+' ('+r.overs+' ov)':'—'};
          })},false));
        }
        if(admin&&canSync)modeBar(body,m);
        if(admin&&m.phase!=='completed')matchTools(body,m);
        if(admin&&canDeleteMatch&&m.phase==='completed'){
          const row=el(body,'div',null,'row');
          const after=Math.max(...slots.map(k=>m.board[k].declaredAt||0))+48*3600000;
          if(Date.now()<after)el(row,'small','48 घंटे बाद हटा सकते हैं · '+new Date(after).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})+' IST');
          else{
            el(row,'small','रिपोर्ट और हिसाब सुरक्षित रहेंगे।');
            button(row,'Delete Match',()=>{
              if(confirm(m.name+'\nमैच और स्कोरबोर्ड हमेशा के लिए हटाएँ? रिज़ल्ट में सुधार फिर नहीं होगा। रिपोर्ट, रसीदें और Coins सुरक्षित रहेंगे।'))
                run({action:'deleteMatch',matchId:m.id,version:m.version||0});
            },'warn');
          }
        }
        slotCards(body);
      }
    }
    if(admin && tab!=='completed' && games.some(m=>m.phase==='completed')){
      const archive=button(content,'पुराने मैच देखें',()=>{
        archivePage=0;tab='completed';opened='';selectMatch(null);render();
      });
      archive.style.cssText='width:100%;margin-top:8px;color:var(--accent);font-size:13px';
    }
  }
  function groupedOrders(rows){
    const groups=new Map();
    for(const e of rows){
      const key=JSON.stringify([e.code,e.slot,e.market,e.pick,e.status,e.score]);
      if(!groups.has(key))groups.set(key,{...e,cost:0,credited:0,receipts:[]});
      const item=groups.get(key);
      item.cost+=e.cost??100;item.credited+=e.credited||0;item.receipts.push(e);
    }
    return [...groups.values()];
  }
  const receiptDate=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',second:'2-digit'});
  function pickName(e){
    return e.market==='parity'?e.pick.toUpperCase():(e.market==='double'?'डबल ':'नं. ')+e.pick;
  }
  function orderBooks(parent,rows,match,byClient=false,limit=Infinity){
    const books=new Map();
    for(const e of rows){
      const id=JSON.stringify([e.code,e.slot]);
      if(!books.has(id))books.set(id,[]);
      books.get(id).push(e);
    }
    const all=[...books.values()];
    if(!byClient)all.sort((a,b)=>a[0].slot.localeCompare(b[0].slot,'en',{numeric:true}));
    for(const items of all.slice(0,limit)){
      const first=items[0],m=match||first;
      const groups=groupedOrders(items).sort((a,b)=>a.market.localeCompare(b.market)||a.pick.localeCompare(b.pick,'en',{numeric:true}));
      const total=groups.reduce((sum,e)=>sum+e.cost,0);
      const paid=groups.reduce((sum,e)=>sum+e.credited,0);
      const pending=groups.some(e=>e.status==='pending');
      const refund=groups.every(e=>e.status==='refunded');
      const score=items.find(e=>e.score!=null)?.score??m.board?.[first.slot]?.score;
      const detail=el(parent,'details',null,'book'),summary=el(detail,'summary');
      const cap=el(summary,'div',null,'cap');
      const name=byClient?[...new Set([first.client,first.code].filter(Boolean))].join(' · '):title(first.slot,m);
      el(cap,'strong',name);el(cap,'div',fmt(total)+' Coins');
      const picks=el(summary,'div',null,'picks');
      for(const g of groups){
        const cell=el(picks,'em',null,g.status);
        el(cell,'div',pickName(g)+(g.status==='won'?' ✓':g.status==='lost'?' ✗':g.status==='refunded'?' ↩':''));
        el(cell,'div',fmt(g.cost));
      }
      if(!parent.closest('.orders')&&!pending&&!refund&&score!=null)el(summary,'div',outcome(first.slot,score,m),'score');
      const net=paid-total;
      if(pending)el(summary,'div','Pending'+(paid?' · मिले '+fmt(paid):''),'pending');
      else if(refund)el(summary,'div','रद्द · '+fmt(paid)+' वापस','refunded');
      else el(summary,'div','मिले '+fmt(paid)+' · '+(net>0?'फायदा +':net<0?'नुकसान −':'बराबर ')+fmt(Math.abs(net)),net>0?'won':net<0?'lost':'score');
      detail.ontoggle=()=>{
        if(!detail.open||detail.childElementCount>1)return;
        const list=el(detail,'div',null,'receipts');
        for(const e of items){
          const line=el(list,'div',null,'row');
          const info=el(line,'div',markets[e.market]+' · '+e.pick.toUpperCase());
          el(info,'div',receiptDate.format(e.time));
          const status={pending:'जीत पर '+fmt((e.cost??100)/100*prices[e.market]),won:'जीत +'+fmt(e.credited),lost:'हार',refunded:'वापस +'+fmt(e.credited)};
          const value=el(line,'div','−'+fmt(e.cost??100));
          el(value,'div',status[e.status]||e.status,e.status);
        }
      };
    }
    return books.size;
  }
  function orders(parent,m,key){
    const box=el(parent,'details',null,'orders');
    el(box,'summary',admin?'स्लॉट के सौदे':'मेरे सौदे');
    const area=el(box,'div');
    let seq=0;
    async function load(){
      const token=++seq;
      area.textContent='लोड हो रहा है…';
      try{
        const result=(admin||slotOrders)?(await call({action:slotOrders?'slotOrders':'report',matchId:m.id,slot:key})).data.entries:entries;
        if(token!==seq||!box.isConnected)return;
        const rows=result.filter(e=>e.slot===key&&(!e.matchId||e.matchId===m.id));
        function draw(limit=10){
          const list=rows;
          area.replaceChildren();
          const bar=el(area,'div',null,'row');
          el(bar,'strong',list.length+' एंट्री · '+fmt(list.reduce((a,e)=>a+e.cost,0))+' Coins');
          button(bar,'↻',load).setAttribute('aria-label','सौदे रिफ्रेश');
          if(!admin&&!slotOrders&&cursor)el(area,'small','हाल की एंट्री');
          if(!list.length)return;
          const count=orderBooks(area,list,m,admin,limit);
          if(count>limit)button(area,'और देखें',()=>draw(limit+10));
        }
        draw();
      }catch(err){area.textContent=err.message}
    }
    box.ontoggle=()=>{if(box.open)load()};
  }
  function slotCards(parent){
      const m=game;
      const slots=keysOf(m);
      const visible=slots.filter(k=>!m.board[k].archived);
      if(!visible.includes(controlSlot))controlSlot=visible[0];
      function archive(k,hide){
        const item=m.board[k];
        if(confirm(m.name+' · '+title(k,game)+(hide?' को सूची से हटाएँ? हिसाब और रसीदें सुरक्षित रहेंगी।':' वापस दिखाएँ?')))
          run({action:hide?'archiveSlot':'restoreSlot',matchId:m.id,slot:k,expected:item.state,revision:item.revision||0,version:m.version||0});
      }
      slotStrip(parent,m.id,controlSlot,k=>{
        if(k===controlSlot)return;
        controlSlot=k;market='single';value='';amount='100';render();
      },false);
      const cards=el(parent,'div');
      if(admin&&visible.length<slots.length){
        const bin=el(parent,'details',null,'orders');
        el(bin,'summary','हटाए गए स्लॉट ('+(slots.length-visible.length)+')');
        for(const k of slots.filter(k=>m.board[k].archived)){
          const line=el(bin,'div',null,'row');
          el(line,'strong',title(k,game));
          button(line,'Restore',()=>archive(k,false));
        }
      }
      for(const key of visible.filter(k=>k===controlSlot)){
        const {state,score}=game.board[key];
        const card=el(cards,'article');
        card.dataset.slot=key;card.hidden=key!==controlSlot;
        const row=el(card,'div',null,'row');
        el(row,'strong',title(key,game));
        el(row,'span',game.paused&&state==='open'?'Paused':states[state],game.paused&&state==='open'?'locked':state);
        if(admin && ['ready','open'].includes(state)) el(card,'small',(Number(key.split('-')[1])-2)+(game.automatic?' ओवर'+(key===longOf(game)?' या 8 विकेट':'')+' पर Auto Lock':' ओवर पर Manual Lock'));
        if(score!=null) el(card,'p',outcome(key,score,game));
        if(state==='cancelled') el(card,'small','रद्द · सभी एंट्री के Coins वापस।');
        if(state==='refunding') el(card,'small','रद्द · Coins वापस हो रहे हैं।');
        if(admin&&multi&&state==='result')correction(card,game,key,game.board[key]);
        if(admin&&finished(state)){
          const line=card.querySelector('.actions')||el(card,'div',null,'actions');
          if(canArchive)button(line,'Delete Slot',()=>archive(key,true),'warn');
          else {
            if(!multi&&state==='result'){
              const edit=button(line,'Edit Result',()=>{});
              edit.disabled=true;edit.dataset.unavailable='1';
            }
            el(card,'small','Edit / Delete के लिए Firebase में manualCricket अपडेट करें।');
          }
        }
        if(admin&&!finished(state)&&!(game.paused&&state==='ready')) manage(card,key,state);
        if(!admin&&state==='open'&&!game.paused&&controlSlot===key) {
          entryForm(card,key);
        }
        if(state!=='ready')orders(card,m,key);
      }
  }
  let lastRows=[];
  if(!admin){
    let read;
    watchScores(root,async()=>{
      if(!read){
        const {getFunctions,httpsCallable}=await import('https://www.gstatic.com/firebasejs/13.2.0/firebase-functions.js');
        read=httpsCallable(getFunctions(scoreApp,'asia-south1'),'cricketLiveScore');
      }
      return read({});
    },rows=>{
      lastRows=rows;
      const host=root.querySelector('.liveSelected');
      if(!host)return;
      const m=rows.find(r=>r.id===opened);
      host.replaceChildren(...(m?[tile(m,false)]:[]));
    },()=>active&&!!opened&&!!root.querySelector('.liveSelected'));
  }
  function render() {
    content.replaceChildren();
    if(add)add.hidden=!multi;
    if(!admin)heading.textContent=multi?'मैच':game?.name||'';
    if(multi)directory();
    else if(game){
      if(admin)el(content,'strong',game.name).style.fontSize='14px';
      slotCards(content);
    }else el(content,'small','अभी कोई मैच नहीं है।');
    if(admin && singleReceipt)adminReports(content);
    if(!multi&&admin && (!game||keysOf(game).every(k=>finished(game.board[k].state)))) {
      const box=el(content,'section');
      el(box,'h3','नया मैच');
      const input=el(box,'input');
      input.placeholder='टीम A vs टीम B · तारीख'; input.maxLength=60;
      input.setAttribute('aria-label','मैच का नाम');
      button(el(box,'div',null,'actions'),'6 स्लॉट बनाएँ',()=>{
        if(!input.value.trim()) {input.focus();return}
        run({action:'create',matchId:game?.id||null,name:input.value.trim(),requestId:crypto.randomUUID()});
      },'primary');
    }
    if(!admin) {
      el(content,'h3','मेरी क्रिकेट एंट्री');
      if(!entries.length) el(content,'p','अभी कोई एंट्री नहीं।');
      const groups=new Map();
      for(const e of entries) {
        const id=e.matchId||e.name;
        if(!groups.has(id)) groups.set(id,[]);
        groups.get(id).push(e);
      }
      for(const [id,rows] of groups) {
        const box=el(content,'details',null,'match');
        box.open=expanded.has(id);
        box.ontoggle=()=>{if(box.isConnected) box.open?expanded.add(id):expanded.delete(id)};
        const summary=el(box,'summary',rows[0].name);
        const total=rows.reduce((n,e)=>n+(e.cost??100),0);
        const paid=rows.reduce((n,e)=>n+(e.credited||0),0);
        el(summary,'small',(cursor?'लोड हुई ':'')+rows.length+' एंट्री · '+fmt(total)+' Coins');
        el(box,'b','वापस मिले '+fmt(paid)+' · बाकी '+rows.filter(e=>e.status==='pending').length+' एंट्री');
        orderBooks(box,rows,games.find(m=>m.id===id));
      }
      if(cursor) button(content,'और पुरानी एंट्री देखें',async()=>{
        const version=++session;busy=true;
        try {
          const {data}=await call({action:'history',cursor});
          if(version!==session)return;
          entries.push(...data.entries);cursor=data.cursor;render();
        } catch(err){if(version===session) notice.textContent=err.message}
        finally {if(version===session){busy=false;if(queued){queued=false;run(null,true)}}}
      });
    }
  }
  return show=>{
    if(show==='refresh') {run(null,true);return}
    if(!admin) heading.textContent='';
    games=[];multi=false;archivePage=0;tab='';opened='';deepLink=true;if(add)add.hidden=true;
    expanded.clear();cursor=null;session++;active=show;busy=false;queued=false;
    content.replaceChildren();notice.textContent='';game=null;entries=[];scores.clear();value='';
    if(show) run();
  };
}

