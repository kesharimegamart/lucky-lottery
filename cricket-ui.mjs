const slots = ['1-6','1-10','1-15','1-20','2-6','2-10'];
const states = {ready:'Closed',open:'Open',locked:'Locked',settling:'Settling',refunding:'Refunding',cancelled:'Cancelled',result:'Result'};
const markets = {single:'Single Digit',parity:'Odd / Even',double:'Double Digit'};
const prices = {single:990,double:5000,parity:199};
const finished = s=>['result','cancelled'].includes(s);
function title(key) {
  const [innings,overs]=key.split('-');
  return (innings==='1'?'पहली':'दूसरी')+' पारी · '+overs+' ओवर'+(key==='1-20'?' / लंबी':'');
}
function outcome(key,score) {
  const digits=String(score).padStart(2,'0');
  return score+' रन · Single '+digits.slice(-1)+(key==='1-20'?' · Double '+digits.slice(-2):'')+(score%2?' · ODD':' · EVEN');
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
`;
function el(parent,tag,text,cls) {
  const node=document.createElement(tag);
  if (text!=null) node.textContent=text;
  if (cls) node.className=cls;
  parent.append(node);
  return node;
}
export function mountCricket(host,call,admin,account) {
  const root=host.attachShadow({mode:'open'});
  el(root,'style',css);
  const header=el(root,'header');
  const heading=el(header,'h3',admin?'Cricket · Manual':'');
  const notice=el(root,'output');
  notice.setAttribute('aria-live','polite');
  const content=el(root,'div');
  let amount='100',cursor=null,singleReceipt=false;
  const expanded=new Set();
  const fmt=n=>n.toLocaleString('en-IN');
  const requests=new Map();
  let game,entries=[],selected='',market='single',value='',busy=false,session=0,active=false,queued=false;
  const scores=new Map();
  function button(parent,label,fn,cls) {
    const b=el(parent,'button',label,cls);
    b.type='button'; b.onclick=()=>{if(!busy) fn()};
    return b;
  }
  const refresh=button(header,admin?'Refresh':'↻',()=>run());
  refresh.setAttribute('aria-label','Refresh');
  if(!admin) refresh.style.cssText='flex:0 0 42px;font-size:20px;padding:0';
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
          const key=['cricket',uid,entry.matchId,entry.slot,entry.market,entry.pick,entry.cost].join(':');
          let requestId=requests.get(key);
          try {requestId ||= sessionStorage.getItem(key)} catch {}
          requestId ||= crypto.randomUUID();
          requests.set(key,requestId);
          try {sessionStorage.setItem(key,requestId)} catch {}
          await call({...entry,requestId});
          requests.delete(key);
          try {sessionStorage.removeItem(key)} catch {}
          if(version!==session) return;
          success='एंट्री सेव हुई · '+fmt(entry.cost)+' Coins';
          value='';amount='100';render();
        } else {
          await call(command);
          if(version!==session) return;
          success='अपडेट सेव हुआ।';
        }
      }
      const {data}=await call({action:'view'});
      if(version!==session) return;
      const changed=singleReceipt!==!!data.singleReceipt || JSON.stringify([game,entries])!==JSON.stringify([data.match,data.entries]);
      singleReceipt=!!data.singleReceipt;
      if(game?.id!==data.match?.id) {selected='';scores.clear();value='';amount='100';market='single'}
      if(!auto || changed) {game=data.match; entries=data.entries; cursor=data.cursor;}
      if(!auto || changed) render();
      if(!auto || notice.dataset.error) notice.textContent=success;
      notice.dataset.error='';
    } catch(error) {
      if(version!==session) return;
      notice.dataset.error='1';
      notice.textContent=success+' '+(error.code==='functions/not-found'?'Cricket सेवा अभी उपलब्ध नहीं है।':error.message)+' · Refresh करें।';
    } finally {
      if(version===session) {
        busy=false;
        if(command) root.querySelectorAll('button,input,select').forEach(b=>b.disabled=false);
        if(queued) {queued=false;run(null,true)}
      }
    }
  }
  document.addEventListener('visibilitychange',()=>{if(active&&!document.hidden) run(null,true)});
  function manage(card,key,state) {
    const controls=el(card,'div',null,'actions');
    const send=(action,extra={})=>run({action,expected:state,slot:key,matchId:game.id,...extra});
    if(state==='ready') button(controls,'Open',()=>send('open'),'primary');
    if(state==='open') button(controls,'Lock',()=>send('lock'),'primary');
    if(state==='locked') {
      const input=el(controls,'input');
      input.inputMode='numeric'; input.placeholder='कुल रन'; input.maxLength=4;
      input.setAttribute('aria-label',title(key)+' कुल रन');
      input.value=scores.get(key)||'';
      input.oninput=()=>scores.set(key,input.value);
      button(controls,'Result',()=>{
        if(!/^\d{1,4}$/.test(input.value)) {notice.textContent='कुल रन अंक में डालें।';input.focus();return}
        const score=Number(input.value);
        if(confirm(game.name+' · '+title(key)+'\n'+outcome(key,score)+'\nरिज़ल्ट पक्का करें? बाद में बदलाव नहीं होगा।')) send('result',{score});
      },'primary');
    }
    if(['ready','open','locked'].includes(state)) button(controls,'Cancel',()=>{
      if(confirm(game.name+' · '+title(key)+'\nस्लॉट Cancel करके सभी एंट्री के पूरे Coins लौटाएँ? यह अंतिम होगा।')) send('cancel');
    },'warn');
    if(['settling','refunding'].includes(state)) button(controls,'हिसाब फिर चलाएँ',()=>send('resume'));
  }
  function entryForm(card,key) {
    const grid=el(card,'div',null,'grid');
    const kind=el(grid,'select');
    kind.setAttribute('aria-label','Category');
    for(const k of Object.keys(markets)) if(k!=='double'||key==='1-20') kind.add(new Option(markets[k],k));
    kind.value=market;
    kind.onchange=()=>{market=kind.value;value='';render()};
    const pick=el(grid,'select');
    pick.setAttribute('aria-label','Pick');
    pick.add(new Option('चुनें',''));
    const choices=market==='parity'?['odd','even']:Array.from({length:market==='single'?10:100},(_,n)=>String(n).padStart(market==='single'?1:2,'0'));
    choices.forEach(k=>pick.add(new Option(k.toUpperCase(),k)));
    pick.value=value;
    pick.onchange=()=>{value=pick.value};
    el(card,'strong','कितने Coins लगाएँ?');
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
      cost.textContent=valid()?fmt(Number(amount))+' कटेंगे':'';
      reward.textContent=valid()?'जीत पर '+fmt(Number(amount)/100*prices[market]):'';
      help.textContent=valid()?'':'100 के गुणक में भरें';
    }
    for(const n of [100,500,1000,2000]) {const b=button(quick,fmt(n),()=>{input.value=String(n);update()});b.dataset.n=n;b.style.padding='3px';}
    input.oninput=update;update();
    button(el(card,'div',null,'actions'),'एंट्री करें',()=>{
      if(!value) {pick.focus();notice.textContent='पहले अपना विकल्प चुनें।';return}
      if(!valid()) {input.focus();return}
      const {uid,balance}=account(),count=Number(amount)/100;
      if(count>1 && !singleReceipt){help.textContent='सर्वर अपडेट बाकी है। अभी सिर्फ 100 की एंट्री उपलब्ध है।';return}
      if(!uid||!Number.isFinite(balance)||balance<Number(amount)){help.textContent='मूल Coins पर्याप्त नहीं हैं।';return}
      if(!confirm(game.name+' · '+title(key)+'\n'+markets[market]+' · '+value.toUpperCase()+'\n'+fmt(Number(amount))+' Coins · जीत पर '+fmt(count*prices[market])+'\nपक्का करें?')) return;
      run({action:count===1?'enter':'enterAmount',matchId:game.id,slot:key,market,pick:value,cost:Number(amount),uid});
    },'primary');
  }
  function slotStrip(parent,matchId,initial,choose,all){
    const strip=el(parent,'div'),tabs=[];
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
      tab.setAttribute('aria-label',key?title(key)+(state?' · '+states[state]:''):label);
    }
    for(const side of ['1','2']){
      const row=el(strip,'div',null,'strip');
      el(row,'small',side==='1'?'पहली पारी':'दूसरी पारी');
      for(const key of slots.filter(k=>k.startsWith(side+'-'))) add(row,key,key.split('-')[1]+' OV');
      if(all && side==='2') add(row,'','सभी');
    }
  }
  function drawDirectory(out,rows,slot){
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
    if(!slot||slot==='1-20'){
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
    const date=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',second:'2-digit'});
    for(const [code,items] of clients){
      const box=el(out,'details',null,'client'),summary=el(box,'summary');
      const {client,source}=items[0];
      const name=el(summary,'strong',client||code);
      if(client && client.toUpperCase()!==code.toUpperCase())el(name,'small',code);
      el(summary,'span',items.length);el(summary,'span',fmt(sum(items,'cost')));
      box.ontoggle=()=>{
        if(!box.open||box.childElementCount>1)return;
        el(box,'small',(source==='Direct'?'Direct':'Agent · '+source)+' · क्रेडिट '+fmt(sum(items,'credited')));
        const groups=new Map();
        for(const e of items){
          const key=[e.slot,e.market,e.pick,e.status].join(':');
          if(!groups.has(key))groups.set(key,[]);
          groups.get(key).push(e);
        }
        for(const group of groups.values()){
          const e=group[0],detail=el(box,'details',null,'lines');
          const label=title(e.slot)+' · '+e.pick.toUpperCase();
          const info=el(detail,'summary',label+' · '+fmt(sum(group,'cost'))+' Coins');
          el(info,'small',markets[e.market]+' · '+group.length+' एंट्री · '+e.status+(e.score==null?'':' · '+e.score+' रन'));
          el(info,'small',(group.length>1?'आखिरी · ':'')+date.format(e.time));
          detail.ontoggle=()=>{
            if(!detail.open||detail.childElementCount>1)return;
            for(const item of group){
              const row=el(detail,'div',null,'row');
              el(row,'span',date.format(item.time));
              el(row,'strong',fmt(item.cost)+' Coins'+(item.credited?' · +'+fmt(item.credited):''));
            }
          };
        }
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
              slotStrip(body,m.id,slot,k=>{slot=k;draw()},true);
              const out=el(body,'div');
              function draw(){
                term=search.value;
                const q=term.trim().toLowerCase();
                const rows=data.entries.filter(e=>(!slot||slot===e.slot)&&
                  (!q||[e.code,e.client,e.source,e.pick].some(x=>x.toLowerCase().includes(q))));
                drawDirectory(out,rows,slot);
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
  let controlSlot='1-6';
  function render() {
    content.replaceChildren();
    if(!admin) heading.textContent=game?.name || '';
    if(admin && singleReceipt) adminReports(content);
    if(game) {
      if(admin) el(content,'h3',game.name);
      if(admin) el(content,'small','हर 100 पर Single 990 · Odd / Even 199');
      if(admin) el(content,'small','Double 5,000 सिर्फ पहली पारी के 20 ओवर में।');
      const cards=el(content,'div');
      if(admin){
        slotStrip(content,game.id,controlSlot,k=>{
          controlSlot=k;
          for(const card of cards.children)card.hidden=card.dataset.slot!==k;
        },false);
        content.append(cards);
      }
      for(const key of slots) {
        const {state,score}=game.board[key];
        const card=el(cards,'article');
        if(admin){card.dataset.slot=key;card.hidden=key!==controlSlot;}
        const row=el(card,'div',null,'row');
        el(row,'strong',title(key));
        el(row,'span',states[state],state);
        if(admin && ['ready','open'].includes(state)) el(card,'small',(Number(key.split('-')[1])-2)+' ओवर पर Manual Lock');
        if(score!=null) el(card,'p',outcome(key,score));
        if(state==='cancelled') el(card,'small','रद्द · सभी एंट्री के Coins वापस।');
        if(state==='refunding') el(card,'small','रद्द · Coins वापस हो रहे हैं।');
        if(admin&&!finished(state)) manage(card,key,state);
        if(!admin&&state==='open') {
          if(!selected && slots.filter(k=>game.board[k].state==='open').length===1) selected=key;
          if(selected===key) entryForm(card,key);
          else button(el(card,'div',null,'actions'),'विकल्प चुनें',()=>{selected=key;amount='100';market='single';value='';render()});
        }
      }
    } else el(content,'p','अभी कोई मैच नहीं है।');
    if(admin && (!game||slots.every(k=>finished(game.board[k].state)))) {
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
        for(const e of rows) {
          const item=el(box,'div',null,'receipt');
          el(item,'strong',title(e.slot)+(e.score==null?'':' · '+e.score+' रन'));
          const state={pending:'Pending',won:'Won +'+fmt(e.credited||0),lost:'Lost',refunded:'Refund +'+fmt(e.credited||0)};
          el(item,'p',(markets[e.market]||'')+' '+e.pick.toUpperCase()+' · −'+fmt(e.cost??100)+' · '+state[e.status]);
          el(item,'small',new Date(e.time).toLocaleString('en-IN',{timeZone:'Asia/Kolkata'}));
        }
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
    expanded.clear();cursor=null;session++;active=show;busy=false;queued=false;
    content.replaceChildren();notice.textContent='';game=null;entries=[];scores.clear();selected='';value='';
    if(show) run();
  };
}
